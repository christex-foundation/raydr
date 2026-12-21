import type { ProfileInput, UnitOfWork } from '@pipeline/db';
import { authorize } from '../authz/guard';
import { publicAvatar } from '../identity/avatar.service';
import type { Clock } from '../ports/clock';
import type { Actor } from '../shared/actor';
import { ConflictError, NotFoundError, UnauthenticatedError, ValidationError } from '../shared/errors';
import { auditActor, auditMeta, type RequestMeta } from '../shared/request-meta';
import { spamSignals } from '../shared/spam';

export const PUBLIC_PROFILE_FIELDS = [
  'name',
  /** Their bio, written on the public profile. */
  'about',
  'headline',
  'skills',
  'interests',
  'sdgInterests',
  'portfolioLinks',
  /** Projects they own, listed on their profile and linked from each project's page. */
  'projects',
] as const;
const HANDLE = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;
const RESERVED = new Set([
  'admin',
  'api',
  'pipeline',
  'support',
  'help',
  'me',
  'new',
  'settings',
  'moderator',
]);

/** Contributor profiles (P2.4). Public portfolios show only opted-in fields and verified work; never an email. */
/** Stands in for a pull request's title when its repository is private. */
export const PRIVATE_PR_TITLE = 'Merged pull request';

export function createContributorService({ uow, clock }: { uow: UnitOfWork; clock: Clock }) {
  const userId = (actor: Actor) => {
    if (actor.kind !== 'user') throw new UnauthenticatedError();
    return actor.userId;
  };

  return {
    /** Follow or stop following a public project (#109). */
    async follow(actor: Actor, slug: string, on: boolean) {
      const by = userId(actor);
      return uow.run(async (r) => {
        const projectId = await r.publicProjects.idBySlug(slug);
        if (!projectId) throw new NotFoundError('project.not_found');
        await (on ? r.contributors.follow(by, projectId) : r.contributors.unfollow(by, projectId));
        return { following: on };
      });
    },
    async isFollowing(actor: Actor, slug: string) {
      if (actor.kind !== 'user') return false;
      const projectId = await uow.read.publicProjects.idBySlug(slug);
      return !!projectId && uow.read.contributors.isFollowing(actor.userId, projectId);
    },

    /** Save a public task for later, or take it off the list (#110). */
    async saveTask(actor: Actor, taskId: string, on: boolean) {
      const by = userId(actor);
      return uow.run(async (r) => {
        if (on && !(await r.contributors.publicTask(taskId))) throw new NotFoundError('task.not_found');
        await (on ? r.contributors.saveTask(by, taskId) : r.contributors.unsaveTask(by, taskId));
        return { saved: on };
      });
    },
    /** "Not for me" on a recommended task (#123): it stops being recommended to this person. */
    async dismissTask(actor: Actor, taskId: string, on: boolean) {
      const by = userId(actor);
      return uow.run(async (r) => {
        if (on && !(await r.contributors.publicTask(taskId))) throw new NotFoundError('task.not_found');
        await (on ? r.contributors.dismissTask(by, taskId) : r.contributors.undismissTask(by, taskId));
        return { dismissed: on };
      });
    },
    /** The companies someone follows and the tasks they saved (#111). */
    async following(actor: Actor) {
      const by = userId(actor);
      const [follows, saved] = await Promise.all([
        uow.read.contributors.myFollows(by),
        uow.read.contributors.mySaved(by),
      ]);
      return {
        projects: follows.map(({ project: { _count, ...p } }) => ({ ...p, openTasks: _count.tasks })),
        // Tasks still open to pick up come first; the sort is stable, so newest-saved order holds within each.
        tasks: saved.map((x) => x.task).sort((a, b) => +(b.state === 'OPEN') - +(a.state === 'OPEN')),
      };
    },
    async isSaved(actor: Actor, taskId: string) {
      return actor.kind === 'user' && uow.read.contributors.isSaved(actor.userId, taskId);
    },

    /** The signed-in person's open request or claim on a task, so its page can say "yours" (#251). */
    async myRequest(actor: Actor, taskId: string) {
      if (actor.kind !== 'user') return null;
      const a = (await uow.read.contributors.myAssignments(actor.userId)).find((x) => x.taskId === taskId);
      return a ? (a.status as 'REQUESTED' | 'APPROVED') : null;
    },

    async getMine(actor: Actor) {
      const id = userId(actor);
      const [profile, skills, githubUserId, contributions, assignments] = await Promise.all([
        uow.read.contributors.findProfile(id),
        uow.read.contributors.listSkills(),
        uow.read.contributors.githubUserId(id),
        uow.read.contributors.myContributions(id),
        uow.read.contributors.myAssignments(id),
      ]);
      const [tasks, claims] = await Promise.all([
        uow.read.tasks.byIds(assignments.map((a) => a.taskId)),
        uow.read.contributors.activeClaims(id),
      ]);
      // A week without progress: the check-in (#114) is due, so the work list offers "I'm still on it".
      const weekAgo = clock.now().getTime() - 7 * 86400_000;
      return {
        checkInDue: claims.filter((c) => c.lastProgress.getTime() <= weekAgo).map((c) => c.assignmentId),
        profile,
        skills,
        tasks,
        githubLinked: githubUserId !== null,
        claimable: githubUserId === null ? 0 : await uow.read.contributors.countClaimable(githubUserId),
        contributions,
        assignments,
      };
    },

    /** The first-session setup (#120) is offered until it is saved or skipped, and never to someone with a profile. */
    async needsSetup(actor: Actor) {
      if (actor.kind !== 'user') return false;
      const [seen, profile] = await Promise.all([
        uow.read.users.hasTour(actor.userId, 'contributor.setup'),
        uow.read.contributors.findProfile(actor.userId),
      ]);
      return !seen && !profile;
    },

    async updateMine(actor: Actor, input: ProfileInput, meta?: RequestMeta) {
      const id = userId(actor);
      const handle = input.handle.toLowerCase();
      if (!HANDLE.test(handle) || RESERVED.has(handle))
        throw new ValidationError('contributor.invalid_handle');
      if (spamSignals(input.headline).length)
        throw new ValidationError('contributor.headline_looks_like_spam');
      if (input.publicFields?.some((f) => !(PUBLIC_PROFILE_FIELDS as readonly string[]).includes(f)))
        throw new ValidationError('contributor.invalid_public_field');
      if (input.sdgInterests?.some((n) => n < 1 || n > 17))
        throw new ValidationError('contributor.invalid_sdg');
      return uow.run(async (r) => {
        if (await r.contributors.handleTaken(handle, id)) throw new ConflictError('contributor.handle_taken');
        if (input.skills?.length) {
          const known = await r.contributors.existingSkills(input.skills);
          const unknown = input.skills.filter((s) => !known.has(s));
          if (unknown.length) throw new ValidationError('contributor.unknown_skill', { unknown });
        }
        const p = await r.contributors.upsertProfile(id, { ...input, handle });
        await r.audit.record({
          ...auditActor(actor),
          ...auditMeta(meta),
          action: 'contributor.profile.update',
          targetType: 'user',
          targetId: id,
        });
        return p;
      });
    },

    /** Public portfolio: opted-in fields only, plus verified contributions if the contributor opted in. */
    async publicPortfolio(handle: string) {
      const p = await uow.read.contributors.findProfileByHandle(handle.toLowerCase());
      if (!p || p.user.status !== 'ACTIVE' || p.hiddenAt) throw new NotFoundError('contributor.not_found');
      const show = new Set(p.publicFields);
      return {
        handle: p.handle,
        name: show.has('name') ? (p.user.profile?.displayName ?? null) : null,
        avatar: publicAvatar(p.user),
        about: show.has('about') ? (p.user.profile?.bio ?? null) : null,
        headline: show.has('headline') ? p.headline : null,
        skills: show.has('skills') ? p.skills : [],
        interests: show.has('interests') ? p.interests : [],
        sdgInterests: show.has('sdgInterests') ? p.sdgInterests : [],
        portfolioLinks: show.has('portfolioLinks')
          ? (p.portfolioLinks as { label: string; url: string }[])
          : [],
        contributions: p.publicAttribution
          ? (await uow.read.contributors.publicContributions(p.userId)).map(
              ({ githubPrId, project: { repositories, ...project }, ...c }) => ({
                ...c,
                // A merged pull request's title comes from the repository: not shown when it is private (#178).
                title: githubPrId !== null && repositories.length ? PRIVATE_PR_TITLE : c.title,
                project,
              }),
            )
          : [],
      };
    },

    /** Attach unclaimed merged-PR records to the signed-in user via their linked GitHub account. */
    async claim(actor: Actor, meta?: RequestMeta) {
      const id = userId(actor);
      const gh = await uow.read.contributors.githubUserId(id);
      if (gh === null) throw new ValidationError('contributor.github_not_linked');
      return uow.run(async (r) => {
        const { count } = await r.contributors.claim(gh, id);
        if (count)
          await r.audit.record({
            ...auditActor(actor),
            ...auditMeta(meta),
            action: 'contribution.claim',
            targetType: 'user',
            targetId: id,
            summary: { count },
          });
        return { claimed: count };
      });
    },

    listSkills: () => uow.read.contributors.listSkills(),

    async addSkill(actor: Actor, s: { slug: string; name: string; category?: string }, meta?: RequestMeta) {
      authorize(actor, 'admin.skills.manage', { now: clock.now() });
      return uow.run(async (r) => {
        const skill = await r.contributors.addSkill(s);
        await r.audit.record({
          ...auditActor(actor),
          ...auditMeta(meta),
          action: 'skill.add',
          targetType: 'skill',
          targetId: s.slug,
        });
        return skill;
      });
    },
  };
}
export type ContributorService = ReturnType<typeof createContributorService>;
