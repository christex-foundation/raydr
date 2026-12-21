import type { OpenTaskFilter, UnitOfWork } from '@pipeline/db';
import type { Clock } from '../ports/clock';
import type { MatchExplainer } from '../ports/match-explainer';
import type { Actor } from '../shared/actor';
import { NotFoundError } from '../shared/errors';
import { matchTask } from './matching';

export const MATCHES_EXPLAIN_REQUESTED = 'matches.explain_requested';
const MAX_TEXT = 300;

/** Public task discovery and "Recommended for you" (P2.6). Works the same with AI turned off. */
export function createTaskDiscoveryService({
  uow,
  clock,
  explainer,
}: {
  uow: UnitOfWork;
  clock?: Clock;
  explainer?: MatchExplainer;
}) {
  const shape = (t: Awaited<ReturnType<UnitOfWork['read']['contributors']['openTasks']>>[number]) => ({
    id: t.id,
    title: t.title,
    description: t.description.slice(0, 600),
    priority: t.priority,
    skills: t.skills,
    complexity: t.complexity,
    indicators: t.indicators,
    project: { name: t.project.name, slug: t.project.slug, sdgs: t.project.sdgs.map((s) => s.sdgId) },
  });

  /** Deterministic matches, best first; `reasons` feed both the plain explanation and the agent. */
  async function matches(userId: string, limit: number) {
    const profile = await uow.read.contributors.findProfile(userId);
    if (!profile) return { profile: null, rows: [] };
    const [tasks, skills, mine, dismissed] = await Promise.all([
      uow.read.contributors.openTasks(),
      uow.read.contributors.listSkills(),
      uow.read.contributors.myAssignments(userId),
      uow.read.contributors.dismissedTaskIds(userId),
    ]);
    const names = new Map(skills.map((s) => [s.slug, s.name]));
    const requested = new Set(mine.map((a) => a.taskId));
    const rows = tasks
      .filter((t) => !requested.has(t.id) && !dismissed.has(t.id))
      .map((t) => ({
        task: shape(t),
        ...matchTask(
          profile,
          {
            title: t.title,
            labels: t.labels,
            skills: t.skills,
            complexity: t.complexity,
            sdgs: t.project.sdgs.map((s) => s.sdgId),
          },
          (s) => names.get(s) ?? s,
        ),
      }))
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
    return { profile, rows };
  }

  const strings = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 20) : [];
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);

  return {
    /** A task's public page: the full brief and, when its repository is public, links to the GitHub issue and PRs. */
    async detail(id: string) {
      const t = await uow.read.contributors.publicTask(id);
      if (!t) throw new NotFoundError('task.not_found');
      const g = (t.guidance ?? {}) as Record<string, unknown>;
      // Without AI the brief repeats the Standard's text; show each piece once.
      const proposedChange = text(g.proposedChange);
      const acceptanceCriteria = strings(g.acceptanceCriteria);
      const gh = t.repo ? `https://github.com/${t.repo}` : null;
      return {
        id: t.id,
        title: t.title,
        description: t.description,
        state: t.state,
        open: t.state === 'OPEN',
        priority: t.priority,
        skills: t.skills,
        complexity: t.complexity,
        createdAt: t.createdAt,
        indicators: t.indicators,
        // The goal a task serves: the context a title-only task otherwise lacks (#245).
        milestone:
          t.roadmapMilestone && !t.roadmapMilestone.isPrivate
            ? {
                title: t.roadmapMilestone.title,
                why: text(t.roadmapMilestone.why),
                doneWhen: text(t.roadmapMilestone.playbookEntry?.doneWhen),
              }
            : null,
        project: t.project,
        // Outsiders can't see a private repository: the team invites whoever they approve (#179).
        privateCode: t.hasPrivateRepo,
        guidance: {
          why: text(g.why),
          requirementRef: text(g.requirementRef),
          proposedChange: proposedChange?.trim() === t.description.trim() ? null : proposedChange,
          affectedFiles: t.hasPrivateRepo ? [] : strings(g.affectedFiles),
          acceptanceCriteria,
          evidenceNeeded: strings(g.evidenceNeeded).filter((e) => !acceptanceCriteria.includes(e)),
          aiWritten: g.aiWritten === true,
        },
        github: gh
          ? {
              repo: t.repo!,
              issue: t.githubIssueNumber
                ? { number: t.githubIssueNumber, url: `${gh}/issues/${t.githubIssueNumber}` }
                : null,
              pulls: t.githubPrNumbers.map((n) => ({ number: n, url: `${gh}/pull/${n}` })),
            }
          : null,
      };
    },

    async list(filter: OpenTaskFilter = {}) {
      return (await uow.read.contributors.openTasks(filter)).map(shape);
    },

    /** Top matches for the signed-in contributor; empty without a profile. `aiExplanation` when the agent wrote one. */
    async recommended(actor: Actor, limit = 10) {
      if (actor.kind !== 'user') return [];
      const { rows } = await matches(actor.userId, limit);
      if (!rows.length) return [];
      const ai = new Map(
        (
          await uow.read.contributors.matchExplanations(
            actor.userId,
            rows.map((r) => r.task.id),
          )
        ).map((e) => [e.taskId, e.text]),
      );
      return rows.map(({ reasons: _r, ...m }) => ({ ...m, aiExplanation: ai.get(m.task.id) ?? null }));
    },

    /** Asks the Community Agent for fresh explanations, at most once per contributor per day. */
    async requestExplanations(actor: Actor) {
      if (actor.kind !== 'user' || !clock) return false;
      if (!(await uow.read.contributors.findProfile(actor.userId))) return false;
      const day = clock.now().toISOString().slice(0, 10);
      return uow.read.outbox.addOnce({
        type: MATCHES_EXPLAIN_REQUESTED,
        aggregateId: actor.userId,
        dedupeKey: `${MATCHES_EXPLAIN_REQUESTED}:${actor.userId}:${day}`,
      });
    },

    /** Worker: runs the Community Agent on the current top matches and stores its text, dropping unknown tasks. */
    async explainMatches(userId: string, ctx: { correlationId?: string } = {}) {
      if (!explainer) return { explained: 0 };
      const { profile, rows } = await matches(userId, 10);
      if (!profile || !rows.length) return { explained: 0 };
      const out = await explainer
        .explain(
          {
            profile: {
              skills: profile.skills,
              interests: profile.interests,
              sdgInterests: profile.sdgInterests,
              experience: profile.experience,
            },
            matches: rows.map((r) => ({
              taskId: r.task.id,
              title: r.task.title,
              project: r.task.project.name,
              skills: r.task.skills,
              reasons: r.reasons,
            })),
          },
          ctx,
        )
        .catch(() => null); // AI off or failing: keep yesterday's text; the deterministic explanation still shows
      if (!out) return { explained: 0 };
      const known = new Set(rows.map((r) => r.task.id));
      const seen = new Set<string>();
      const keep = out
        .filter((e) => known.has(e.taskId) && !seen.has(e.taskId) && seen.add(e.taskId))
        .map((e) => ({ taskId: e.taskId, text: e.text.trim().slice(0, MAX_TEXT) }))
        .filter((e) => e.text);
      await uow.run((r) => r.contributors.replaceMatchExplanations(userId, keep));
      return { explained: keep.length };
    },
  };
}
export type TaskDiscoveryService = ReturnType<typeof createTaskDiscoveryService>;
