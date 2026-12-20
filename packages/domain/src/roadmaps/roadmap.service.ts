import { followerNews } from '../contributors/follow-news';
import type {
  NewRoadmap,
  NewRoadmapMilestone,
  Repositories,
  RoadmapEditable,
  RoadmapMilestoneEditable,
  UnitOfWork,
} from '@pipeline/db';
import { authorize } from '../authz/guard';
import type { Clock } from '../ports/clock';
import { companyForPlaybook, playbookApplies } from '../playbook/playbook.service';
import { loadProjectForAuthz } from '../projects/project.service';
import type { Actor } from '../shared/actor';
import { firstDue, nextDue, startOfDay } from './repeat';
import {
  ConflictError,
  NotFoundError,
  PreconditionFailedError,
  UnauthenticatedError,
  ValidationError,
} from '../shared/errors';
import { auditActor, auditMeta, type RequestMeta } from '../shared/request-meta';
import { assertTransition, defineStateMachine } from '../shared/state-machine';

export type RoadmapMilestoneState = 'PROPOSED' | 'PLANNED' | 'DONE' | 'DISMISSED';

/** A suggestion (PROPOSED) only reaches the roadmap when a person accepts it. Finished and dismissed ones can be reopened. */
export const roadmapMilestoneStateMachine = defineStateMachine<RoadmapMilestoneState>('roadmap.milestone', {
  PROPOSED: ['PLANNED', 'DISMISSED'],
  PLANNED: ['DONE', 'DISMISSED'],
  DONE: ['PLANNED'],
  DISMISSED: ['PLANNED'],
});

type Progress = {
  completion: 'TASKS' | 'DOCUMENT' | 'METRIC';
  evidenceUrl: string | null;
  metricTarget: number | null;
  metricCurrent: number | null;
  tasks: readonly { state: string }[];
};

/**
 * Whether a milestone can be marked done: every task still in play is accepted (at least one), a document
 * link is there, or the number has reached its target. Closed and deferred tasks don't count either way.
 */
export function milestoneReady(m: Progress): boolean {
  if (m.completion === 'DOCUMENT') return !!m.evidenceUrl;
  if (m.completion === 'METRIC') return m.metricTarget != null && (m.metricCurrent ?? 0) >= m.metricTarget;
  const live = m.tasks.filter((t) => t.state !== 'CLOSED' && t.state !== 'DEFERRED');
  return live.length > 0 && live.every((t) => t.state === 'ACCEPTED');
}

/** A reviewer verified a finished milestone or asked for more: the team is notified (worker). */
export const MILESTONE_VERIFICATION_DECIDED = 'roadmap.milestone_verification_decided';
/** Asks the Business Agent to look at a roadmap's suggestions (worker). */
export const ROADMAP_SUGGESTIONS_REQUESTED = 'roadmap.suggestions_requested';

/**
 * Proposes the published playbook entries that fit the company and this stage (#188). Each entry is shown
 * to a project once, so a dismissed suggestion doesn't come back. Returns how many were proposed.
 */
export async function suggestFromPlaybook(
  r: Repositories,
  roadmap: { id: string; projectId: string; stage: NewRoadmap['stage'] },
  now: Date,
) {
  const profile = await r.companyProfiles.find(roadmap.projectId);
  const company = companyForPlaybook(profile);
  const entries = (await r.playbook.list({ status: 'PUBLISHED', stage: roadmap.stage }))
    .filter((e) => playbookApplies(e, company, now))
    // In the order the entries were written.
    .sort((a, b) => a.id.localeCompare(b.id));
  const used = new Set(await r.roadmaps.usedPlaybookKeys(roadmap.projectId));
  const fresh = entries.filter((e) => !used.has(e.key));
  for (const e of fresh)
    await r.roadmaps.addMilestone({
      roadmapId: roadmap.id,
      title: e.title,
      why: e.why,
      area: e.area,
      completion: e.completion,
      metricLabel: e.metricLabel,
      metricTarget: e.metricTarget,
      // A recurring entry arrives with its next due date; the founder can change it.
      repeatEvery: e.repeatEvery,
      dueDate: e.repeatEvery && e.dueDay ? firstDue(e.repeatEvery, e.dueDay, e.dueMonth, now) : null,
      isPrivate: e.area !== 'PRODUCT',
      source: 'PLAYBOOK',
      state: 'PROPOSED',
      playbookEntryId: e.id,
      suggestedTasks: e.suggestedTasks,
    });
  return fresh.length;
}

type MilestoneInput = Omit<NewRoadmapMilestone, 'roadmapId' | 'source' | 'state'>;
/** Business, legal, money, customer and team work is private unless the founder says otherwise (#185). */
const privateByDefault = (m: MilestoneInput) => m.isPrivate ?? m.area !== 'PRODUCT';

/**
 * Roadmaps by stage (#184): a project has one roadmap per stage of its path, each with milestones, and tasks
 * can sit under a milestone. Exactly one roadmap is current. The project team sees all of it; owners and
 * maintainers change it. These are not funding milestones (funding/milestone.service.ts).
 */
export function createRoadmapService({ uow, clock }: { uow: UnitOfWork; clock: Clock }) {
  const userId = (actor: Actor) => {
    if (actor.kind !== 'user') throw new UnauthenticatedError();
    return actor.userId;
  };
  /** Authorizes on the project. Hidden projects look missing, as `code`. */
  async function guard(
    r: Pick<Repositories, 'projects' | 'accessGrants'>,
    actor: Actor,
    projectId: string,
    capability: 'project.viewPrivate' | 'task.manage',
    code = 'project.not_found',
  ) {
    const { ctx } = await loadProjectForAuthz(r, actor, projectId, clock.now()).catch((e) => {
      throw e instanceof NotFoundError ? new NotFoundError(code) : e;
    });
    authorize(actor, capability, ctx, { hideAs: 'not_found', notFoundCode: code });
  }
  async function loadRoadmap(r: Repositories, actor: Actor, id: string) {
    const roadmap = await r.roadmaps.find(id);
    if (!roadmap) throw new NotFoundError('roadmap.not_found');
    await guard(r, actor, roadmap.projectId, 'task.manage', 'roadmap.not_found');
    return roadmap;
  }
  async function loadMilestone(r: Repositories, actor: Actor, id: string) {
    const m = await r.roadmaps.findMilestone(id);
    if (!m) throw new NotFoundError('roadmap.milestone_not_found');
    await guard(r, actor, m.roadmap.projectId, 'task.manage', 'roadmap.milestone_not_found');
    return m;
  }
  /** A number milestone needs its label and target; the body schema can't see the stored half on an edit. */
  const checkMetric = (m: {
    completion?: string;
    metricLabel?: string | null;
    metricTarget?: number | null;
  }) => {
    if (m.completion === 'METRIC' && !(m.metricLabel && m.metricTarget))
      throw new ValidationError('roadmap.metric_required');
  };
  /** Queues the Business Agent for a roadmap. `occasion` keeps one request per occasion. */
  const askAgent = (r: Repositories, roadmapId: string, occasion: string) =>
    r.outbox.addOnce({
      type: ROADMAP_SUGGESTIONS_REQUESTED,
      aggregateId: roadmapId,
      dedupeKey: `${ROADMAP_SUGGESTIONS_REQUESTED}:${roadmapId}:${occasion}`,
    });
  const audit = (
    r: Repositories,
    actor: Actor,
    action: string,
    targetType: 'roadmap' | 'roadmap_milestone',
    targetId: string,
    meta?: RequestMeta,
    summary?: object,
  ) => r.audit.record({ ...auditActor(actor), ...auditMeta(meta), action, targetType, targetId, summary });

  return {
    /** Every roadmap of the project in order, with milestones, their tasks and whether each can be marked done. */
    async list(actor: Actor, projectId: string) {
      await guard(uow.read, actor, projectId, 'project.viewPrivate');
      const roadmaps = await uow.read.roadmaps.list(projectId);
      const company = companyForPlaybook(await uow.read.companyProfiles.find(projectId));
      const legal = (await uow.read.playbook.list({ status: 'PUBLISHED' })).filter(
        (e) => e.area === 'LEGAL' && e.countries.length > 0 && playbookApplies(e, company, clock.now()),
      );
      return {
        /** False when there is no reviewed legal or tax guidance for the company's country: the page says so. */
        legalGuidance: legal.length > 0,
        roadmaps: roadmaps.map((x) => ({
          ...x,
          milestones: x.milestones.map((m) => ({ ...m, ready: milestoneReady(m) })),
        })),
      };
    },

    /** A project's first roadmap becomes its current stage; later ones wait as planned. */
    async create(actor: Actor, projectId: string, input: Omit<NewRoadmap, 'projectId'>, meta?: RequestMeta) {
      userId(actor);
      return uow.run(async (r) => {
        await guard(r, actor, projectId, 'task.manage');
        await r.projects.lock(projectId);
        const first = !(await r.roadmaps.current(projectId));
        const roadmap = await r.roadmaps.create({
          ...input,
          projectId,
          status: first ? 'CURRENT' : 'PLANNED',
          startedAt: first ? clock.now() : undefined,
        });
        const suggested = await suggestFromPlaybook(
          r,
          { id: roadmap.id, projectId, stage: input.stage },
          clock.now(),
        );
        await askAgent(r, roadmap.id, 'create');
        await audit(r, actor, 'roadmap.create', 'roadmap', roadmap.id, meta, {
          projectId,
          stage: input.stage,
          suggested,
        });
        return { id: roadmap.id, status: first ? ('CURRENT' as const) : ('PLANNED' as const), suggested };
      });
    },

    async update(actor: Actor, id: string, revision: number, input: RoadmapEditable, meta?: RequestMeta) {
      userId(actor);
      return uow.run(async (r) => {
        await loadRoadmap(r, actor, id);
        if (!(await r.roadmaps.update(id, revision, input))) throw new ConflictError('roadmap.changed');
        await audit(r, actor, 'roadmap.update', 'roadmap', id, meta);
        return { revision: revision + 1 };
      });
    },

    /**
     * Move the project to this stage. Never blocked: the result lists what the stage being left still had
     * open, and `carryOver` brings those milestones (and their tasks) along.
     */
    async activate(actor: Actor, id: string, opts: { carryOver?: boolean } = {}, meta?: RequestMeta) {
      userId(actor);
      return uow.run(async (r) => {
        const { projectId } = await loadRoadmap(r, actor, id);
        await r.projects.lock(projectId);
        // Re-read under the lock: two stage changes at once must not leave two current roadmaps.
        const target = await r.roadmaps.find(id);
        const previous = await r.roadmaps.current(projectId); // one at a time: a transaction is one connection
        if (!target) throw new NotFoundError('roadmap.not_found');
        if (previous?.id === id) return { unfinished: [], carriedOver: false };
        const now = clock.now();
        const unfinished = (previous?.milestones ?? []).filter(
          (m) => m.state === 'PLANNED' || m.state === 'PROPOSED',
        );
        const carriedOver = !!opts.carryOver && unfinished.length > 0;
        if (previous) await r.roadmaps.setStatus(previous.id, 'DONE', { completedAt: now });
        if (carriedOver)
          await r.roadmaps.moveMilestones(
            unfinished.map((m) => m.id),
            id,
          );
        await r.roadmaps.setStatus(id, 'CURRENT', { startedAt: target.startedAt ?? now, completedAt: null });
        // A stage change is one of the moments the agent looks at the roadmap (#190).
        await suggestFromPlaybook(r, { id, projectId, stage: target.stage }, now);
        await askAgent(r, id, `activate:${now.getTime()}`);
        await audit(r, actor, 'roadmap.activate', 'roadmap', id, meta, {
          from: previous?.id ?? null,
          unfinished: unfinished.length,
          carriedOver,
        });
        return { unfinished: unfinished.map(({ id, title }) => ({ id, title })), carriedOver };
      });
    },

    /**
     * The founder asks for suggestions: any playbook entries published since arrive at once, and the agent is
     * queued, at most once an hour per roadmap.
     */
    async requestSuggestions(actor: Actor, id: string, meta?: RequestMeta) {
      userId(actor);
      return uow.run(async (r) => {
        const roadmap = await loadRoadmap(r, actor, id);
        const now = clock.now();
        const suggested = await suggestFromPlaybook(r, roadmap, now);
        const queued = await askAgent(r, id, `ask:${Math.floor(now.getTime() / 3_600_000)}`);
        await audit(r, actor, 'roadmap.suggest', 'roadmap', id, meta, { suggested, queued });
        return { suggested, queued };
      });
    },

    /**
     * The founder sends evidence for a finished milestone and asks Raydr to check it (#191). Reviewers then see
     * the milestone and the evidence, private or not.
     */
    async requestVerification(
      actor: Actor,
      id: string,
      evidence: { evidenceUrl?: string | null; evidenceNote?: string | null },
      meta?: RequestMeta,
    ) {
      userId(actor);
      return uow.run(async (r) => {
        const m = await loadMilestone(r, actor, id);
        const evidenceUrl = evidence.evidenceUrl === undefined ? m.evidenceUrl : evidence.evidenceUrl;
        const evidenceNote = evidence.evidenceNote === undefined ? m.evidenceNote : evidence.evidenceNote;
        if (m.state !== 'DONE') throw new PreconditionFailedError('roadmap.milestone_not_done');
        if (!evidenceUrl && !evidenceNote) throw new ValidationError('roadmap.evidence_required');
        const sent = await r.roadmaps.setVerification(id, ['NONE', 'CHANGES_REQUESTED'], {
          evidenceUrl,
          evidenceNote,
          verification: 'REQUESTED',
          verificationRequestedAt: clock.now(),
          verificationReason: null,
        });
        if (!sent) throw new ConflictError('roadmap.verification_in_progress');
        await audit(r, actor, 'roadmap.milestone.verification_request', 'roadmap_milestone', id, meta);
        return { verification: 'REQUESTED' as const };
      });
    },

    /** Reviewer: finished milestones waiting for a check, oldest first. */
    async verificationQueue(actor: Actor) {
      authorize(actor, 'admin.milestones.verify', { now: clock.now() });
      return uow.read.roadmaps.verificationQueue();
    },

    /** Reviewer: confirm the evidence, or ask for more with a reason the founder sees. */
    async decideVerification(
      actor: Actor,
      id: string,
      decision: 'VERIFIED' | 'CHANGES_REQUESTED',
      reason: string | undefined,
      meta?: RequestMeta,
    ) {
      authorize(actor, 'admin.milestones.verify', { now: clock.now() });
      const by = userId(actor);
      if (decision === 'CHANGES_REQUESTED' && !reason?.trim())
        throw new ValidationError('roadmap.verification_reason_required');
      return uow.run(async (r) => {
        const m = await r.roadmaps.findMilestone(id);
        if (!m) throw new NotFoundError('roadmap.milestone_not_found');
        const decided = await r.roadmaps.setVerification(id, ['REQUESTED'], {
          verification: decision,
          verificationReason: reason?.trim() || null,
          verifiedAt: decision === 'VERIFIED' ? clock.now() : null,
          verifiedById: decision === 'VERIFIED' ? by : null,
        });
        // Also the answer when the founder edited or reopened it while it was in the queue.
        if (!decided) throw new ConflictError('roadmap.verification_not_waiting');
        await audit(r, actor, 'roadmap.milestone.verification_decide', 'roadmap_milestone', id, meta, {
          decision,
        });
        // Tells the project's owners and maintainers, in the inbox and by email (their settings apply).
        // One decision per request, so the request's time keys the event and the notice.
        const at = (m.verificationRequestedAt ?? clock.now()).getTime();
        await r.outbox.add({
          type: MILESTONE_VERIFICATION_DECIDED,
          aggregateId: id,
          dedupeKey: `${MILESTONE_VERIFICATION_DECIDED}:${id}:${at}`,
          payload: {
            projectId: m.roadmap.projectId,
            title: m.title,
            decision,
            reason: reason?.trim() || null,
            at,
          },
        });
        return { verification: decision };
      });
    },

    /** Finished public milestones of a public project, with whether Raydr verified each. No sign-in needed. */
    async publicDone(slug: string) {
      const projectId = await uow.read.publicProjects.idBySlug(slug);
      return projectId ? uow.read.roadmaps.publicDone(projectId) : [];
    },

    /** A milestone a person adds goes straight onto the roadmap. */
    async addMilestone(actor: Actor, roadmapId: string, input: MilestoneInput, meta?: RequestMeta) {
      userId(actor);
      checkMetric(input);
      return uow.run(async (r) => {
        await loadRoadmap(r, actor, roadmapId);
        const m = await r.roadmaps.addMilestone({
          ...input,
          isPrivate: privateByDefault(input),
          roadmapId,
          source: 'FOUNDER',
          state: 'PLANNED',
        });
        await audit(r, actor, 'roadmap.milestone.create', 'roadmap_milestone', m.id, meta, { roadmapId });
        return m;
      });
    },

    /** Worker (playbook, Business Agent): suggestions arrive as proposals; only a person adds them to the roadmap. */
    async proposeMilestones(roadmapId: string, source: 'PLAYBOOK' | 'AGENT', items: MilestoneInput[]) {
      return uow.run(async (r) => {
        if (!(await r.roadmaps.find(roadmapId))) throw new NotFoundError('roadmap.not_found');
        const ids: string[] = [];
        for (const item of items) {
          checkMetric(item);
          ids.push(
            (
              await r.roadmaps.addMilestone({
                ...item,
                isPrivate: privateByDefault(item),
                roadmapId,
                source,
                state: 'PROPOSED',
              })
            ).id,
          );
        }
        return { ids };
      });
    },

    /** Edit a milestone, including its document link or its current number. Optimistic on `revision`. */
    async updateMilestone(
      actor: Actor,
      id: string,
      revision: number,
      input: RoadmapMilestoneEditable,
      meta?: RequestMeta,
    ) {
      userId(actor);
      return uow.run(async (r) => {
        const m = await loadMilestone(r, actor, id);
        checkMetric({
          completion: input.completion ?? m.completion,
          metricLabel: input.metricLabel === undefined ? m.metricLabel : input.metricLabel,
          metricTarget: input.metricTarget === undefined ? m.metricTarget : input.metricTarget,
        });
        if (!(await r.roadmaps.updateMilestone(id, revision, input)))
          throw new ConflictError('roadmap.milestone_changed');
        await audit(r, actor, 'roadmap.milestone.update', 'roadmap_milestone', id, meta);
        return { revision: revision + 1 };
      });
    },

    /**
     * Accept a suggestion or reopen (→ PLANNED), mark done, or dismiss. Done is the founder's own report, and
     * only allowed once the milestone's tasks, document or number say it is ready.
     */
    async transitionMilestone(
      actor: Actor,
      id: string,
      to: Exclude<RoadmapMilestoneState, 'PROPOSED'>,
      reason?: string,
      meta?: RequestMeta,
    ) {
      const by = userId(actor);
      return uow.run(async (r) => {
        const m = await loadMilestone(r, actor, id);
        assertTransition(roadmapMilestoneStateMachine, m.state, to);
        if (to === 'DONE' && !milestoneReady(m))
          throw new PreconditionFailedError('roadmap.milestone_not_ready');
        const moved = await r.roadmaps.setMilestoneState(id, m.state, to, {
          completedAt: to === 'DONE' ? clock.now() : null,
          completedById: to === 'DONE' ? by : null,
          dismissReason: to === 'DISMISSED' ? reason?.trim() || null : null,
        });
        if (!moved) throw new ConflictError('roadmap.milestone_changed');
        // Accepting a playbook suggestion brings its suggested tasks, as private as the milestone.
        if (m.state === 'PROPOSED' && to === 'PLANNED' && m.tasks.length === 0)
          for (const title of m.suggestedTasks.length
            ? m.suggestedTasks
            : (m.playbookEntry?.suggestedTasks ?? [])) {
            const task = await r.tasks.create({
              projectId: m.roadmap.projectId,
              title,
              state: 'OPEN',
              source: 'MAINTAINER',
              createdByUserId: by,
              roadmapMilestoneId: id,
              isPrivate: m.isPrivate,
              rules: [],
            });
            if (task)
              await r.tasks.addEvent({ taskId: task.id, actorUserId: by, kind: 'created', toState: 'OPEN' });
          }
        // Followers hear about public work only (#109): a suggestion's tasks once accepted, and a milestone reached.
        const suggested = m.suggestedTasks.length
          ? m.suggestedTasks
          : (m.playbookEntry?.suggestedTasks ?? []);
        if (
          !m.isPrivate &&
          m.state === 'PROPOSED' &&
          to === 'PLANNED' &&
          m.tasks.length === 0 &&
          suggested.length
        )
          await followerNews(r, clock.now(), {
            projectId: m.roadmap.projectId,
            kind: 'tasks',
            title: m.title,
          });
        if (!m.isPrivate && to === 'DONE')
          await followerNews(r, clock.now(), {
            projectId: m.roadmap.projectId,
            kind: 'milestone',
            title: m.title,
            milestoneId: id,
          });
        // A repeating milestone that is finished brings the next one, with the same tasks to do again (#193).
        // Reopening and finishing it again must not add a second copy.
        const waiting = (await r.roadmaps.find(m.roadmapId))?.milestones.some(
          (x) => x.id !== id && x.state === 'PLANNED' && x.title === m.title,
        );
        if (to === 'DONE' && m.repeatEvery && !waiting) {
          const next = await r.roadmaps.addMilestone({
            roadmapId: m.roadmapId,
            title: m.title,
            why: m.why,
            area: m.area,
            completion: m.completion,
            metricLabel: m.metricLabel,
            metricTarget: m.metricTarget,
            isPrivate: m.isPrivate,
            repeatEvery: m.repeatEvery,
            dueDate: nextDue(m.dueDate ?? startOfDay(clock.now()), m.repeatEvery),
            source: m.source,
            state: 'PLANNED',
            playbookEntryId: m.playbookEntryId ?? undefined,
          });
          for (const t of m.tasks) {
            const task = await r.tasks.create({
              projectId: m.roadmap.projectId,
              title: t.title,
              state: 'OPEN',
              source: 'MAINTAINER',
              createdByUserId: by,
              roadmapMilestoneId: next.id,
              isPrivate: m.isPrivate,
              rules: [],
            });
            if (task)
              await r.tasks.addEvent({ taskId: task.id, actorUserId: by, kind: 'created', toState: 'OPEN' });
          }
        }
        await audit(r, actor, 'roadmap.milestone.transition', 'roadmap_milestone', id, meta, {
          from: m.state,
          to,
        });
        return { state: to };
      });
    },
  };
}
export type RoadmapService = ReturnType<typeof createRoadmapService>;
