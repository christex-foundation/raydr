import type { Repositories, TaskEditable, TaskFilter, UnitOfWork } from '@pipeline/db';
import { followerNews } from '../contributors/follow-news';
import { CURRENT_STANDARD, type StandardVersion } from '@pipeline/dpg-standard';
import { inScope } from '../assessment/engine';
import { authorize } from '../authz/guard';
import type { Clock } from '../ports/clock';
import { loadProjectForAuthz } from '../projects/project.service';
import type { Actor } from '../shared/actor';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PreconditionFailedError,
  UnauthenticatedError,
  ValidationError,
} from '../shared/errors';
import { auditActor, auditMeta, type RequestMeta } from '../shared/request-meta';
import { assertTransition } from '../shared/state-machine';
import { taskStateMachine, type TaskState } from './state';

export const TASK_ACCEPTED = 'task.accepted';
export const TASK_PUBLISH_ISSUE = 'task.publish_issue';
export const CONTRIBUTION_VERIFIED = 'contribution.verified';
export type ContributionKind =
  'CODE' | 'DOCS' | 'DESIGN' | 'TRANSLATION' | 'RESEARCH' | 'COMMUNITY' | 'OTHER';
const PUBLISHABLE: readonly TaskState[] = [
  'OPEN',
  'ASSIGNED',
  'IN_PROGRESS',
  'IN_REVIEW',
  'CHANGES_REQUESTED',
];

type Deps = { uow: UnitOfWork; clock: Clock; standard?: StandardVersion };
export type TaskInput = TaskEditable & { title: string; ruleIds?: string[] };

export function createTaskService({ uow, clock, standard = CURRENT_STANDARD }: Deps) {
  const userId = (actor: Actor) => {
    if (actor.kind !== 'user') throw new UnauthenticatedError();
    return actor.userId;
  };
  const rulesFor = (ruleIds: string[]) =>
    ruleIds.map((id) => {
      const rule = standard.rules.find((r) => r.id === id);
      if (!rule) throw new ValidationError('task.unknown_rule', { ruleId: id });
      return { ruleId: id, indicator: rule.indicator };
    });

  /** A task can only sit under a milestone of its own project. Returns that milestone, if one was given. */
  async function checkMilestone(r: Repositories, projectId: string, milestoneId?: string | null) {
    if (!milestoneId) return null;
    const m = await r.roadmaps.findMilestone(milestoneId);
    if (m?.roadmap.projectId !== projectId) throw new ValidationError('task.unknown_milestone');
    return m;
  }
  /** Loads a task and authorizes the capability on its project. Hidden projects and tasks look missing. */
  async function load(
    r: Repositories,
    actor: Actor,
    taskId: string,
    capability: 'project.viewPrivate' | 'task.manage',
  ) {
    const task = await r.tasks.find(taskId);
    if (!task) throw new NotFoundError('task.not_found');
    const { ctx } = await loadProjectForAuthz(r, actor, task.projectId, clock.now());
    authorize(actor, capability, ctx, { hideAs: 'not_found', notFoundCode: 'task.not_found' });
    return { task, ctx };
  }
  /**
   * Queue a GitHub issue for a task. The event lets the roadmap show "publishing" across reloads until the
   * worker records the issue or a blocked reason.
   */
  async function queuePublish(r: Repositories, taskId: string, by: string | undefined, meta?: RequestMeta) {
    await r.outbox.add({
      type: TASK_PUBLISH_ISSUE,
      aggregateId: taskId,
      dedupeKey: `${TASK_PUBLISH_ISSUE}:${taskId}:${clock.now().getTime()}`,
      correlationId: meta?.correlationId,
    });
    await r.tasks.addEvent({ taskId, actorUserId: by, kind: 'github.publish_requested' });
  }
  const publishingOn = async (r: Repositories, projectId: string) =>
    !!(await r.tasks.getSetting(projectId))?.issuePublishingAuthorizedAt;

  const audit = (
    r: Repositories,
    actor: Actor,
    action: string,
    taskId: string,
    meta?: RequestMeta,
    summary?: object,
  ) =>
    r.audit.record({
      ...auditActor(actor),
      ...auditMeta(meta),
      action,
      targetType: 'task',
      targetId: taskId,
      summary,
    });

  return {
    /** Roadmap: the project's tasks (private to the project team for now; public discovery comes in P2.6). */
    async list(actor: Actor, projectId: string, filter: TaskFilter = {}) {
      const { project, ctx } = await loadProjectForAuthz(uow.read, actor, projectId, clock.now());
      authorize(actor, 'project.viewPrivate', ctx, {
        hideAs: 'not_found',
        notFoundCode: 'project.not_found',
      });
      let canManage = true;
      try {
        authorize(actor, 'task.manage', ctx);
      } catch {
        canManage = false;
      }
      // Proposals from DPG-only checks wait out of sight until the owner plans to apply. Accepted work always shows.
      const outOfScope = new Set(CURRENT_STANDARD.rules.filter((x) => !inScope(x, project)).map((x) => x.id));
      const tasks = (await uow.read.tasks.list(projectId, filter)).filter(
        (x) =>
          x.state !== 'PROPOSED' ||
          !x.indicators.length ||
          x.indicators.some((i) => !outOfScope.has(i.ruleId)),
      );
      return { tasks, canManage };
    },

    async get(actor: Actor, taskId: string) {
      return (await load(uow.read, actor, taskId, 'project.viewPrivate')).task;
    },

    /** A maintainer-written task starts OPEN. */
    async create(actor: Actor, projectId: string, input: TaskInput, meta?: RequestMeta) {
      const by = userId(actor);
      return uow.run(async (r) => {
        const { ctx } = await loadProjectForAuthz(r, actor, projectId, clock.now());
        authorize(actor, 'task.manage', ctx, { hideAs: 'not_found', notFoundCode: 'project.not_found' });
        const { ruleIds = [], ...fields } = input;
        const milestone = await checkMilestone(r, projectId, fields.roadmapMilestoneId);
        // Unless the caller says otherwise, a task is as private as the milestone it sits under.
        const isPrivate = fields.isPrivate ?? milestone?.isPrivate ?? false;
        const task = (await r.tasks.create({
          ...fields,
          isPrivate,
          projectId,
          state: 'OPEN',
          source: 'MAINTAINER',
          createdByUserId: by,
          rules: rulesFor(ruleIds),
        }))!;
        await r.tasks.addEvent({ taskId: task.id, actorUserId: by, kind: 'created', toState: 'OPEN' });
        // Once the owner has opted in, a task on the roadmap goes to GitHub without a second click.
        if (!isPrivate && (await publishingOn(r, projectId))) await queuePublish(r, task.id, by, meta);
        if (!isPrivate) await followerNews(r, clock.now(), { projectId, kind: 'tasks', title: fields.title });
        await audit(r, actor, 'task.create', task.id, meta, { projectId });
        return task;
      });
    },

    /** Edit fields and rule links; optimistic on `revision`. */
    async update(
      actor: Actor,
      taskId: string,
      revision: number,
      input: Partial<TaskInput>,
      meta?: RequestMeta,
      opts: { confirmPublic?: boolean } = {},
    ) {
      const by = userId(actor);
      return uow.run(async (r) => {
        const { task } = await load(r, actor, taskId, 'task.manage');
        const { ruleIds, ...fields } = input;
        const milestone = await checkMilestone(r, task.projectId, fields.roadmapMilestoneId);
        // Moving a task under a private milestone makes it private too, unless the caller decides.
        if (fields.isPrivate === undefined && milestone?.isPrivate && !task.isPrivate)
          fields.isPrivate = true;
        if (fields.isPrivate && !task.isPrivate) {
          // Neither can be taken back: the issue is already public, and the contributor has seen the task.
          if (task.githubIssueNumber) throw new ConflictError('task.private_already_published');
          if (await r.contributors.hasActiveAssignment(task.id))
            throw new ConflictError('task.private_has_request');
        }
        if (fields.isPrivate === false && task.isPrivate && !opts.confirmPublic)
          throw new ValidationError('task.confirm_public_required');
        if ((await r.tasks.update(task.id, revision, fields)).count !== 1)
          throw new ConflictError('task.revision_conflict');
        if (ruleIds) await r.tasks.setRules(task.id, rulesFor(ruleIds));
        await r.tasks.addEvent({ taskId, actorUserId: by, kind: 'edited' });
        await audit(r, actor, 'task.update', taskId, meta);
        return { revision: revision + 1 };
      });
    },

    /**
     * Maintainer state change: accept a proposal (PROPOSED → OPEN), reject (→ CLOSED), defer, reopen, or
     * review work. Accepting work queues a reassessment of the linked rules; it never marks a rule met itself.
     */
    async transition(
      actor: Actor,
      taskId: string,
      to: TaskState,
      note?: string,
      meta?: RequestMeta,
      opts: { contributionType?: ContributionKind } = {},
    ) {
      const by = userId(actor);
      return uow.run(async (r) => {
        const { task } = await load(r, actor, taskId, 'task.manage');
        assertTransition(taskStateMachine, task.state, to);
        if ((await r.tasks.setState(task.id, task.state, to)).count !== 1)
          throw new ConflictError('task.state_changed');
        await r.tasks.addEvent({
          taskId,
          actorUserId: by,
          kind: 'state',
          fromState: task.state,
          toState: to,
          note,
        });
        // Accepted work by an assignee becomes exactly one verified contribution (unique task + person).
        // A private task never becomes a contribution: those appear on public profiles and feeds.
        const assignment =
          to === 'ACCEPTED' && !task.isPrivate ? await r.contributors.approvedAssignment(task.id) : null;
        if (assignment) {
          const c = await r.contributors.createContribution({
            projectId: task.projectId,
            taskId: task.id,
            contributorUserId: assignment.userId,
            type: opts.contributionType ?? (task.githubPrNumbers.length ? 'CODE' : 'OTHER'),
            title: task.title,
            evidence: [
              ...task.githubPrNumbers.map((n) => ({ kind: 'pr', ref: `#${n}` })),
              ...(assignment.submissionUrl ? [{ kind: 'url', ref: assignment.submissionUrl }] : []),
            ],
            status: 'VERIFIED',
            verifiedById: by,
            verifiedAt: clock.now(),
          });
          if (c)
            await r.outbox.add({
              type: CONTRIBUTION_VERIFIED,
              aggregateId: c.id,
              dedupeKey: `${CONTRIBUTION_VERIFIED}:${c.id}`,
              payload: { projectId: task.projectId, userId: assignment.userId, taskId: task.id },
            });
        }
        if (to === 'ACCEPTED' && task.indicators.length)
          await r.outbox.add({
            type: TASK_ACCEPTED,
            aggregateId: task.id,
            dedupeKey: `${TASK_ACCEPTED}:${task.id}`,
            correlationId: meta?.correlationId,
            payload: { projectId: task.projectId, ruleIds: task.indicators.map((i) => i.ruleId) },
          });
        // A suggested task the team approves is new open work for followers; reopening one is not.
        if (to === 'OPEN' && task.state === 'PROPOSED' && !task.isPrivate)
          await followerNews(r, clock.now(), { projectId: task.projectId, kind: 'tasks', title: task.title });
        if (
          to === 'OPEN' &&
          !task.isPrivate &&
          !task.githubIssueNumber &&
          (await publishingOn(r, task.projectId))
        )
          await queuePublish(r, task.id, by, meta);
        await audit(r, actor, 'task.transition', taskId, meta, { from: task.state, to });
        return { state: to };
      });
    },

    /** Owner opt-in (or out) to publishing tasks as GitHub issues. Recorded with the actor and time. */
    async setIssuePublishing(actor: Actor, projectId: string, enabled: boolean, meta?: RequestMeta) {
      const by = userId(actor);
      return uow.run(async (r) => {
        const { project, ctx } = await loadProjectForAuthz(r, actor, projectId, clock.now());
        authorize(actor, 'project.authorizeGitHub', ctx, {
          hideAs: 'not_found',
          notFoundCode: 'project.not_found',
        });
        if (!project.members.some((m) => m.userId === by && m.role === 'OWNER'))
          throw new ForbiddenError('project.owner_only');
        await r.tasks.setIssuePublishing(projectId, enabled ? by : null, enabled ? clock.now() : null);
        await r.audit.record({
          ...auditActor(actor),
          ...auditMeta(meta),
          action: enabled ? 'project.issue_publishing.enable' : 'project.issue_publishing.disable',
          targetType: 'project',
          targetId: projectId,
        });
        return { enabled };
      });
    },

    async issuePublishing(actor: Actor, projectId: string) {
      const { ctx } = await loadProjectForAuthz(uow.read, actor, projectId, clock.now());
      authorize(actor, 'project.viewPrivate', ctx, {
        hideAs: 'not_found',
        notFoundCode: 'project.not_found',
      });
      const s = await uow.read.tasks.getSetting(projectId);
      return {
        enabled: !!s?.issuePublishingAuthorizedAt,
        authorizedAt: s?.issuePublishingAuthorizedAt ?? null,
      };
    },

    /** Queue publishing a task as a GitHub issue. Forbidden until the owner opts in. Idempotent in the worker. */
    async publishIssue(actor: Actor, taskId: string, meta?: RequestMeta) {
      const by = userId(actor);
      return uow.run(async (r) => {
        const { task } = await load(r, actor, taskId, 'task.manage');
        if (task.githubIssueNumber)
          return { status: 'published' as const, issueNumber: task.githubIssueNumber };
        if (task.isPrivate) throw new PreconditionFailedError('task.private_not_publishable');
        if (!(await publishingOn(r, task.projectId)))
          throw new ForbiddenError('task.issue_publishing_not_authorized');
        if (!PUBLISHABLE.includes(task.state)) throw new PreconditionFailedError('task.not_publishable');
        await queuePublish(r, task.id, by, meta);
        await audit(r, actor, 'task.publish_issue', taskId, meta);
        return { status: 'queued' as const };
      });
    },

    /** Merge a duplicate into another task of the same project: it closes, and its rule links move over. */
    async merge(actor: Actor, taskId: string, intoTaskId: string, meta?: RequestMeta) {
      const by = userId(actor);
      if (taskId === intoTaskId) throw new ValidationError('task.merge_self');
      return uow.run(async (r) => {
        const { task } = await load(r, actor, taskId, 'task.manage');
        const into = await r.tasks.find(intoTaskId);
        if (!into || into.projectId !== task.projectId || into.duplicateOfId)
          throw new NotFoundError('task.not_found');
        if (task.state === 'ACCEPTED') throw new ConflictError('task.invalid_transition');
        if ((await r.tasks.setState(task.id, task.state, 'CLOSED', { duplicateOfId: into.id })).count !== 1)
          throw new ConflictError('task.state_changed');
        await r.tasks.addRules(
          into.id,
          task.indicators.map(({ ruleId, indicator }) => ({ ruleId, indicator })),
        );
        await r.tasks.addEvent({
          taskId,
          actorUserId: by,
          kind: 'merged',
          fromState: task.state,
          toState: 'CLOSED',
          note: into.id,
        });
        await r.tasks.addEvent({ taskId: into.id, actorUserId: by, kind: 'merged_in', note: task.id });
        await audit(r, actor, 'task.merge', taskId, meta, { into: into.id });
        return { mergedInto: into.id };
      });
    },
  };
}
export type TaskService = ReturnType<typeof createTaskService>;
