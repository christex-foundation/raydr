import type { Repositories, UnitOfWork } from '@pipeline/db';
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
import { enforceLimit } from '../shared/rate-limit';
import { auditActor, auditMeta, type RequestMeta } from '../shared/request-meta';
import { ANSWER_TARGET, workingDaysBetween } from '../notifications/notification.service';
import { startOfDay } from '../roadmaps/repeat';
import { assertTransition } from '../shared/state-machine';
import { taskStateMachine, type TaskState } from '../tasks/state';

export const ASSIGNMENT_REQUESTED = 'task.assignment_requested';
export const ASSIGNMENT_DECIDED = 'task.assignment_decided';
export const REVIEW_REQUESTED = 'task.review_requested';
export const EXTENSION_REQUESTED = 'task.extension_requested';
export const EXTENSION_DECIDED = 'task.extension_decided';
export type CorrectionProposal =
  | { action: 'revoke' | 'restore' | 'hide' | 'show' }
  | {
      action: 'change_type';
      type: 'CODE' | 'DOCS' | 'DESIGN' | 'TRANSLATION' | 'RESEARCH' | 'COMMUNITY' | 'OTHER';
    };

/** Assignments, submissions and corrections (P2.5). Verification itself happens when a maintainer accepts work. */
export function createContributionService({ uow, clock }: { uow: UnitOfWork; clock: Clock }) {
  const userId = (actor: Actor) => {
    if (actor.kind !== 'user') throw new UnauthenticatedError();
    return actor.userId;
  };
  async function loadTask(
    r: Repositories,
    actor: Actor,
    taskId: string,
    cap: 'task.request' | 'task.manage',
  ) {
    const task = await r.tasks.find(taskId);
    if (!task) throw new NotFoundError('task.not_found');
    const { project, ctx } = await loadProjectForAuthz(r, actor, task.projectId, clock.now());
    // Contributors only see open work on approved, public projects; the team sees everything.
    const visible = project.state === 'APPROVED' && project.visibility === 'PUBLIC';
    // Private tasks take no requests, from the team either: accepted requests become public contributions.
    if (cap === 'task.request' && (!visible || task.isPrivate)) throw new NotFoundError('task.not_found');
    authorize(actor, cap, ctx, { hideAs: 'not_found', notFoundCode: 'task.not_found' });
    return task;
  }
  async function move(
    r: Repositories,
    task: { id: string; state: TaskState },
    to: TaskState,
    by: string,
    note?: string,
  ) {
    assertTransition(taskStateMachine, task.state, to);
    if ((await r.tasks.setState(task.id, task.state, to)).count !== 1)
      throw new ConflictError('task.state_changed');
    await r.tasks.addEvent({
      taskId: task.id,
      actorUserId: by,
      kind: 'state',
      fromState: task.state,
      toState: to,
      note,
    });
  }
  const audit = (
    r: Repositories,
    actor: Actor,
    action: string,
    targetType: string,
    targetId: string,
    meta?: RequestMeta,
    summary?: object,
  ) => r.audit.record({ ...auditActor(actor), ...auditMeta(meta), action, targetType, targetId, summary });
  async function assignee(r: Repositories, actor: Actor, taskId: string) {
    const by = userId(actor);
    const task = await r.tasks.find(taskId);
    const a = task && (await r.contributors.approvedAssignment(task.id));
    if (!task || !a || a.userId !== by) throw new NotFoundError('task.not_found');
    return { task, assignment: a, by };
  }

  return {
    async requestAssignment(actor: Actor, taskId: string, message: string | undefined, meta?: RequestMeta) {
      const by = userId(actor);
      return uow.run(async (r) => {
        await enforceLimit(r, 'assignmentRequest', by, clock.now());
        const task = await loadTask(r, actor, taskId, 'task.request');
        if (task.state !== 'OPEN') throw new PreconditionFailedError('task.not_open');
        if (await r.contributors.activeAssignment(task.id, by))
          throw new ConflictError('assignment.already_requested');
        const a = await r.contributors.createAssignment({ taskId: task.id, userId: by, message });
        await r.tasks.addEvent({ taskId: task.id, actorUserId: by, kind: 'assignment_requested' });
        await audit(r, actor, 'assignment.request', 'task', task.id, meta);
        await r.outbox.add({
          type: ASSIGNMENT_REQUESTED,
          aggregateId: a.id,
          dedupeKey: `${ASSIGNMENT_REQUESTED}:${a.id}`,
          payload: { taskId: task.id, projectId: task.projectId, userId: by },
        });
        return a;
      });
    },

    /** Maintainer: approve one request (the task becomes ASSIGNED, other requests are declined) or decline it. */
    async decideAssignment(actor: Actor, assignmentId: string, approve: boolean, meta?: RequestMeta) {
      const by = userId(actor);
      return uow.run(async (r) => {
        const a = await r.contributors.findAssignment(assignmentId);
        if (!a) throw new NotFoundError('assignment.not_found');
        const task = await loadTask(r, actor, a.taskId, 'task.manage');
        const now = clock.now();
        if (
          (
            await r.contributors.setAssignmentStatus(
              a.id,
              ['REQUESTED'],
              approve ? 'APPROVED' : 'DECLINED',
              by,
              now,
            )
          ).count !== 1
        )
          throw new ConflictError('assignment.already_decided');
        if (approve) {
          await move(r, task, 'ASSIGNED', by);
          await r.contributors.declineOthers(task.id, a.id, by, now);
        }
        await r.outbox.add({
          type: ASSIGNMENT_DECIDED,
          aggregateId: a.id,
          dedupeKey: `${ASSIGNMENT_DECIDED}:${a.id}`,
          payload: { taskId: task.id, projectId: task.projectId, userId: a.userId, approved: approve },
        });
        await audit(r, actor, approve ? 'assignment.approve' : 'assignment.decline', 'task', task.id, meta, {
          assignmentId,
        });
        return { status: approve ? 'APPROVED' : 'DECLINED' };
      });
    },

    /** The contributor steps back. An assigned task returns to OPEN. */
    async withdraw(actor: Actor, assignmentId: string) {
      const by = userId(actor);
      return uow.run(async (r) => {
        const a = await r.contributors.findAssignment(assignmentId);
        if (!a || a.userId !== by) throw new NotFoundError('assignment.not_found');
        if (
          (
            await r.contributors.setAssignmentStatus(
              a.id,
              ['REQUESTED', 'APPROVED'],
              'WITHDRAWN',
              by,
              clock.now(),
            )
          ).count !== 1
        )
          throw new ConflictError('assignment.already_decided');
        const task = await r.tasks.find(a.taskId);
        if (a.status === 'APPROVED' && task && ['ASSIGNED', 'IN_PROGRESS'].includes(task.state))
          await move(r, task, 'OPEN', by, 'assignee withdrew');
        return { status: 'WITHDRAWN' };
      });
    },

    async start(actor: Actor, taskId: string) {
      return uow.run(async (r) => {
        const { task, by } = await assignee(r, actor, taskId);
        await move(r, task, 'IN_PROGRESS', by);
        return { state: 'IN_PROGRESS' };
      });
    },

    /** The contributor answers a check-in (#114): it counts as progress, so the check-ins start over. */
    async stillOnIt(actor: Actor, taskId: string) {
      return uow.run(async (r) => {
        const { task, by } = await assignee(r, actor, taskId);
        if (!['ASSIGNED', 'IN_PROGRESS', 'CHANGES_REQUESTED'].includes(task.state))
          throw new PreconditionFailedError('task.not_in_progress');
        await r.tasks.addEvent({ taskId: task.id, actorUserId: by, kind: 'checkin' });
        return { ok: true };
      });
    },

    /** The contributor asks the team for more time, with a short note (#118). Asking counts as progress. */
    async askForTime(actor: Actor, assignmentId: string, weeks: number, note: string, meta?: RequestMeta) {
      const by = userId(actor);
      return uow.run(async (r) => {
        const a = await r.contributors.findAssignment(assignmentId);
        if (!a || a.userId !== by) throw new NotFoundError('assignment.not_found');
        const task = await r.tasks.find(a.taskId);
        if (!task || !['ASSIGNED', 'IN_PROGRESS', 'CHANGES_REQUESTED'].includes(task.state))
          throw new PreconditionFailedError('task.not_in_progress');
        if ((await r.contributors.askExtension(a.id, weeks, note)).count !== 1)
          throw new ConflictError('extension.already_asked');
        await r.tasks.addEvent({ taskId: task.id, actorUserId: by, kind: 'extension_requested', note });
        await audit(r, actor, 'assignment.extension_request', 'task', task.id, meta, { assignmentId, weeks });
        await r.outbox.add({
          type: EXTENSION_REQUESTED,
          aggregateId: a.id,
          dedupeKey: `${EXTENSION_REQUESTED}:${a.id}:${clock.now().toISOString()}`,
          payload: {
            taskId: task.id,
            projectId: task.projectId,
            userId: by,
            weeks,
            note,
            at: clock.now().toISOString(),
          },
        });
        return { ok: true };
      });
    },

    /** Maintainer: give the time asked for, or say no. The claim stands either way. */
    async answerTime(actor: Actor, assignmentId: string, approve: boolean, meta?: RequestMeta) {
      const by = userId(actor);
      return uow.run(async (r) => {
        const a = await r.contributors.findAssignment(assignmentId);
        if (!a) throw new NotFoundError('assignment.not_found');
        const task = await loadTask(r, actor, a.taskId, 'task.manage');
        const weeks = a.extensionWeeks;
        const until = approve && weeks ? new Date(clock.now().getTime() + weeks * 7 * 86400_000) : null;
        if (!weeks || (await r.contributors.answerExtension(a.id, until)).count !== 1)
          throw new ConflictError('extension.already_answered');
        await r.tasks.addEvent({
          taskId: task.id,
          actorUserId: by,
          kind: approve ? 'extension_given' : 'extension_declined',
        });
        await audit(
          r,
          actor,
          approve ? 'assignment.extension_give' : 'assignment.extension_decline',
          'task',
          task.id,
          meta,
          {
            assignmentId,
            weeks,
          },
        );
        await r.outbox.add({
          type: EXTENSION_DECIDED,
          aggregateId: a.id,
          dedupeKey: `${EXTENSION_DECIDED}:${a.id}:${clock.now().toISOString()}`,
          payload: {
            taskId: task.id,
            projectId: task.projectId,
            userId: a.userId,
            approved: approve,
            until:
              until?.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }) ?? null,
            at: clock.now().toISOString(),
          },
        });
        return { extendedUntil: until };
      });
    },

    /** Hand in work for review: a merged PR linked to the task, or a link to a non-code deliverable. */
    async submit(actor: Actor, taskId: string, s: { url?: string; note?: string }) {
      return uow.run(async (r) => {
        const { task, assignment, by } = await assignee(r, actor, taskId);
        if (!s.url && !task.githubPrNumbers.length)
          throw new ValidationError('task.submission_evidence_required');
        await r.contributors.submit(assignment.id, {
          submissionUrl: s.url,
          submissionNote: s.note,
          submittedAt: clock.now(),
        });
        await move(r, task, 'IN_REVIEW', by);
        await r.outbox.add({
          type: REVIEW_REQUESTED,
          aggregateId: task.id,
          dedupeKey: `${REVIEW_REQUESTED}:${task.id}:${clock.now().getTime()}`,
          payload: { taskId: task.id, projectId: task.projectId, userId: by, at: clock.now().getTime() },
        });
        return { state: 'IN_REVIEW' };
      });
    },

    /** Maintainer view: open requests and active assignees for the given tasks, plus open correction requests. */
    async teamView(actor: Actor, projectId: string) {
      const { ctx } = await loadProjectForAuthz(uow.read, actor, projectId, clock.now());
      authorize(actor, 'task.manage', ctx, { hideAs: 'not_found', notFoundCode: 'project.not_found' });
      const tasks = await uow.read.tasks.list(projectId);
      const [assignments, corrections] = await Promise.all([
        uow.read.contributors.listAssignments(tasks.map((t) => t.id)),
        uow.read.contributors.projectCorrections(projectId),
      ]);
      const people = await uow.read.contributors.handles([...new Set(assignments.map((a) => a.userId))]);
      return {
        assignments: assignments.map((a) => ({
          ...a,
          person: people.get(a.userId) ?? { handle: null, name: null },
        })),
        corrections,
      };
    },

    /**
     * Admin list of work going stale (#117): claimed tasks with no progress for 14+ days (the team was told),
     * contributors waiting past the answer target, and approved companies quiet for 30+ days. Longest first.
     */
    async stuckWork(actor: Actor) {
      authorize(actor, 'admin.stuck.view', { now: clock.now() });
      const now = clock.now();
      const days = (d: Date) => Math.floor((startOfDay(now).getTime() - startOfDay(d).getTime()) / 86400_000);
      const [claims, waits, companies] = await Promise.all([
        uow.read.contributors.activeClaims(),
        uow.read.contributors.awaitingTeam(),
        uow.read.roadmaps.quietCandidates(),
      ]);
      const people = await uow.read.contributors.handles([
        ...new Set([...claims, ...waits].map((x) => x.userId)),
      ]);
      const who = (id: string) => people.get(id) ?? { handle: null, name: null };
      const longest = <T extends { days: number }>(xs: T[]) => xs.sort((a, b) => b.days - a.days);
      return {
        tasks: longest(
          claims
            .map((c) => ({ ...c, days: days(c.lastProgress), person: who(c.userId) }))
            .filter((c) => c.days >= 14),
        ),
        waits: longest(
          waits
            .map((w) => ({ ...w, days: workingDaysBetween(w.since, now), person: who(w.userId) }))
            .filter((w) => w.days > ANSWER_TARGET[w.kind]),
        ),
        quiet: longest(
          companies.flatMap((p) =>
            p.lastActivity && days(p.lastActivity) >= 30
              ? [{ id: p.id, name: p.name, days: days(p.lastActivity) }]
              : [],
          ),
        ),
      };
    },

    /** Contributor (own record) or project maintainer asks for a correction; contributors appeal revocations. */
    async requestCorrection(
      actor: Actor,
      contributionId: string,
      reason: string,
      proposal: CorrectionProposal,
      meta?: RequestMeta,
    ) {
      const by = userId(actor);
      return uow.run(async (r) => {
        const c = await r.contributors.findContribution(contributionId);
        if (!c) throw new NotFoundError('contribution.not_found');
        if (c.contributorUserId !== by) {
          const { ctx } = await loadProjectForAuthz(r, actor, c.projectId, clock.now());
          authorize(actor, 'task.manage', ctx, {
            hideAs: 'not_found',
            notFoundCode: 'contribution.not_found',
          });
        }
        if (await r.contributors.openCorrection(c.id)) throw new ConflictError('correction.already_open');
        const kind = c.status === 'REVOKED' && c.contributorUserId === by ? 'APPEAL' : 'CORRECTION';
        const row = await r.contributors.createCorrection({
          contributionId: c.id,
          requestedById: by,
          kind,
          reason,
          proposal,
        });
        await audit(r, actor, 'contribution.correction.request', 'contribution', c.id, meta, { kind });
        return { id: row.id, kind };
      });
    },

    /** Project owner/maintainer or platform admin decides; approved proposals are applied. Audited. */
    async decideCorrection(
      actor: Actor,
      correctionId: string,
      approve: boolean,
      note: string,
      meta?: RequestMeta,
    ) {
      const by = userId(actor);
      return uow.run(async (r) => {
        const corr = await r.contributors.findCorrection(correctionId);
        if (!corr) throw new NotFoundError('correction.not_found');
        const isAdmin = actor.kind === 'user' && actor.platformRoles.includes('ADMIN');
        if (!isAdmin) {
          const { ctx } = await loadProjectForAuthz(r, actor, corr.contribution.projectId, clock.now());
          authorize(actor, 'task.manage', ctx, { hideAs: 'not_found', notFoundCode: 'correction.not_found' });
          // Nobody rules on their own appeal.
          if (corr.kind === 'APPEAL' && corr.requestedById === by)
            throw new ForbiddenError('correction.own_appeal');
        }
        if (
          (
            await r.contributors.decideCorrection(
              corr.id,
              approve ? 'APPROVED' : 'REJECTED',
              by,
              clock.now(),
              note,
            )
          ).count !== 1
        )
          throw new ConflictError('correction.already_decided');
        if (approve) {
          const p = corr.proposal as CorrectionProposal;
          const id = corr.contributionId;
          if (p.action === 'revoke') await r.contributors.updateContribution(id, { status: 'REVOKED' });
          else if (p.action === 'restore')
            await r.contributors.updateContribution(id, { status: 'VERIFIED' });
          else if (p.action === 'hide')
            await r.contributors.updateContribution(id, { publicAttribution: false });
          else if (p.action === 'show')
            await r.contributors.updateContribution(id, { publicAttribution: true });
          else if (p.action === 'change_type') await r.contributors.updateContribution(id, { type: p.type });
        }
        await audit(
          r,
          actor,
          approve ? 'contribution.correction.approve' : 'contribution.correction.reject',
          'contribution',
          corr.contributionId,
          meta,
          { correctionId },
        );
        return { status: approve ? 'APPROVED' : 'REJECTED' };
      });
    },
  };
}
export type ContributionService = ReturnType<typeof createContributionService>;
