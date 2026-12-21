import type { Repositories, UnitOfWork } from '@pipeline/db';
import { authorize } from '../authz/guard';
import type { Clock } from '../ports/clock';
import type { AdmissionService } from '../projects/admission.service';
import type { Actor } from '../shared/actor';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
} from '../shared/errors';
import { enforceLimit } from '../shared/rate-limit';
import { auditActor, auditMeta, type RequestMeta } from '../shared/request-meta';

export const MODERATION_ACTION = 'moderation.action';
export const APPEAL_DECIDED = 'moderation.appeal_decided';
export const REPORT_REASONS = ['spam', 'harassment', 'misleading', 'illegal', 'privacy', 'other'] as const;
type Target = 'PROJECT' | 'CONTRIBUTOR' | 'COMMENT' | 'TASK';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Moderation (P2.9): reports from signed-in users, a moderator queue, actions with a stated reason,
 * and one appeal per action decided by a different moderator. Policy: docs/policies/moderation-policy.md.
 * Projects, contributor profiles, project comments and public tasks (#123) can be reported.
 */
export function createModerationService({
  uow,
  clock,
  admission,
}: {
  uow: UnitOfWork;
  clock: Clock;
  admission: AdmissionService;
}) {
  const userId = (actor: Actor) => {
    if (actor.kind !== 'user') throw new UnauthenticatedError();
    return actor.userId;
  };
  const audit = (
    r: Repositories,
    actor: Actor,
    action: string,
    targetType: string,
    targetId: string,
    meta?: RequestMeta,
    reason?: string,
  ) => r.audit.record({ ...auditActor(actor), ...auditMeta(meta), action, targetType, targetId, reason });
  const decide = (actor: Actor) => authorize(actor, 'moderation.decide', { now: clock.now() });

  /** Who is affected by an action on this target (project owner or the contributor). */
  async function affected(r: Repositories, type: Target, id: string) {
    if (type === 'PROJECT') {
      const p = await r.projects.findById(id);
      const owner = p?.ownerUserId ?? p?.members.find((m) => m.role === 'OWNER')?.userId;
      return p && owner && p.state !== 'DRAFT' && p.visibility === 'PUBLIC'
        ? { userId: owner, label: p.name }
        : null;
    }
    if (type === 'COMMENT') {
      const c = await r.comments.findById(id);
      return c && !c.removedAt && c.project.state === 'APPROVED' && c.project.visibility === 'PUBLIC'
        ? { userId: c.authorUserId, label: `Comment on ${c.project.name}: "${c.body.slice(0, 80)}"` }
        : null;
    }
    if (type === 'TASK') {
      const t = await r.contributors.publicTask(id);
      const p = t && (await r.projects.findById(t.projectId));
      const owner = p?.ownerUserId ?? p?.members.find((m) => m.role === 'OWNER')?.userId;
      return t && owner
        ? { userId: owner, label: `Task on ${t.project.name}: "${t.title.slice(0, 80)}"` }
        : null;
    }
    const c = await r.contributors.findProfile(id);
    return c ? { userId: c.userId, label: `@${c.handle}` } : null;
  }

  return {
    async report(
      actor: Actor,
      input: { targetType: Target; targetId: string; reason: string; details?: string },
      meta?: RequestMeta,
    ) {
      const by = userId(actor);
      if (!(REPORT_REASONS as readonly string[]).includes(input.reason))
        throw new ValidationError('report.bad_reason');
      return uow.run(async (r) => {
        await enforceLimit(r, 'report', by, clock.now());
        const targetId =
          input.targetType === 'CONTRIBUTOR'
            ? (await r.contributors.findProfileByHandle(input.targetId.toLowerCase()))?.userId
            : input.targetType === 'COMMENT' || input.targetType === 'TASK'
              ? UUID.test(input.targetId)
                ? input.targetId
                : null
              : await r.publicProjects.idBySlug(input.targetId);
        if (!targetId || !(await affected(r, input.targetType, targetId)))
          throw new NotFoundError('report.target_not_found');
        const rep = await r.moderation.createReport({
          ...input,
          targetId,
          details: (input.details ?? '').slice(0, 2000),
          reporterUserId: by,
        });
        await audit(r, actor, 'report.create', input.targetType.toLowerCase(), targetId, meta);
        return rep;
      });
    },

    async queue(actor: Actor) {
      decide(actor);
      const [reports, appeals] = await Promise.all([
        uow.read.moderation.queue(),
        uow.read.moderation.appeals(),
      ]);
      const labels = new Map<string, string>();
      for (const x of reports) {
        const k = `${x.targetType}:${x.targetId}`;
        if (!labels.has(k))
          labels.set(k, (await affected(uow.read, x.targetType, x.targetId))?.label ?? '(removed)');
      }
      return {
        reports: reports.map((x) => ({ ...x, target: labels.get(`${x.targetType}:${x.targetId}`)! })),
        appeals,
      };
    },

    /** Act on (or dismiss) a report; closes every open report on the same target. */
    async decideReport(
      actor: Actor,
      reportId: string,
      input: { act: boolean; reason: string },
      meta?: RequestMeta,
    ) {
      const by = userId(actor);
      decide(actor);
      const reason = input.reason.trim();
      if (reason.length < 10) throw new ValidationError('moderation.reason_required');
      const report = await uow.read.moderation.findReport(reportId);
      if (!report) throw new NotFoundError('report.not_found');
      if (report.status !== 'OPEN') throw new ConflictError('report.already_decided');
      const target = await affected(uow.read, report.targetType, report.targetId);
      // Project suspension reuses admission moderation (state change + owner notice) before recording the action.
      if (input.act && report.targetType === 'PROJECT' && target)
        await admission.moderate(actor, report.targetId, 'SUSPENDED', reason, meta);
      return uow.run(async (r) => {
        const now = clock.now();
        if (!input.act || !target) {
          await r.moderation.closeReports(report.targetType, report.targetId, {
            status: 'DISMISSED',
            decidedById: by,
            decidedAt: now,
          });
          await audit(r, actor, 'report.dismiss', 'report', reportId, meta, reason);
          return { status: 'DISMISSED' as const };
        }
        const action = await r.moderation.createAction({
          targetType: report.targetType,
          targetId: report.targetId,
          action: {
            PROJECT: 'suspend_project',
            CONTRIBUTOR: 'hide_profile',
            COMMENT: 'hide_comment',
            TASK: 'hide_task',
          }[report.targetType],
          reason,
          affectedUserId: target.userId,
          decidedById: by,
        });
        if (report.targetType === 'CONTRIBUTOR') await r.moderation.setProfileHidden(report.targetId, now);
        if (report.targetType === 'COMMENT') await r.comments.remove(report.targetId, 'moderator', now);
        if (report.targetType === 'TASK') await r.moderation.setTaskHidden(report.targetId, true);
        await r.moderation.closeReports(report.targetType, report.targetId, {
          status: 'ACTIONED',
          actionId: action.id,
          decidedById: by,
          decidedAt: now,
        });
        await r.outbox.add({
          type: MODERATION_ACTION,
          aggregateId: action.id,
          dedupeKey: `${MODERATION_ACTION}:${action.id}`,
          payload: { userId: target.userId, reason },
        });
        await audit(
          r,
          actor,
          `moderation.${action.action}`,
          report.targetType.toLowerCase(),
          report.targetId,
          meta,
          reason,
        );
        return { status: 'ACTIONED' as const, actionId: action.id };
      });
    },

    /** The affected user's view of an action (the appeal page). */
    async action(actor: Actor, actionId: string) {
      const uid = userId(actor);
      const a = await uow.read.moderation.findAction(actionId);
      if (!a || a.affectedUserId !== uid) throw new NotFoundError('moderation.not_found');
      const { decidedById: _d, ...rest } = a; // moderators stay anonymous to the affected user
      return rest;
    },

    async appeal(actor: Actor, actionId: string, text: string, meta?: RequestMeta) {
      const uid = userId(actor);
      return uow.run(async (r) => {
        const a = await r.moderation.findAction(actionId);
        if (!a || a.affectedUserId !== uid) throw new NotFoundError('moderation.not_found');
        if (a.appeal) throw new ConflictError('appeal.exists');
        if (a.reversedAt) throw new ConflictError('appeal.already_reversed');
        const appeal = await r.moderation.createAppeal({ actionId, userId: uid, text: text.slice(0, 4000) });
        await audit(r, actor, 'appeal.create', 'moderation_action', actionId, meta);
        return { id: appeal.id };
      });
    },

    async decideAppeal(
      actor: Actor,
      appealId: string,
      input: { reverse: boolean; note: string },
      meta?: RequestMeta,
    ) {
      const by = userId(actor);
      decide(actor);
      const note = input.note.trim();
      if (note.length < 10) throw new ValidationError('moderation.reason_required');
      const appeal = (await uow.read.moderation.appeals()).find((x) => x.id === appealId);
      if (!appeal) throw new NotFoundError('appeal.not_found');
      if (appeal.action.decidedById === by) throw new ForbiddenError('appeal.self_review');
      if (input.reverse && appeal.action.targetType === 'PROJECT')
        await admission.moderate(actor, appeal.action.targetId, 'APPROVED', note, meta);
      return uow.run(async (r) => {
        const now = clock.now();
        const status = input.reverse ? 'REVERSED' : 'UPHELD';
        if (
          (await r.moderation.decideAppeal(appealId, { status, note, decidedById: by, decidedAt: now }))
            .count !== 1
        )
          throw new ConflictError('appeal.already_decided');
        if (input.reverse) {
          await r.moderation.reverseAction(appeal.actionId, now);
          if (appeal.action.targetType === 'CONTRIBUTOR')
            await r.moderation.setProfileHidden(appeal.action.targetId, null);
          if (appeal.action.targetType === 'COMMENT') await r.comments.restore(appeal.action.targetId);
          if (appeal.action.targetType === 'TASK')
            await r.moderation.setTaskHidden(appeal.action.targetId, false);
        }
        await r.outbox.add({
          type: APPEAL_DECIDED,
          aggregateId: appealId,
          dedupeKey: `${APPEAL_DECIDED}:${appealId}`,
          payload: {
            userId: appeal.userId,
            actionId: appeal.actionId,
            reversed: input.reverse,
            reason: note,
          },
        });
        await audit(r, actor, `appeal.${status.toLowerCase()}`, 'appeal', appealId, meta, note);
        return { status };
      });
    },
  };
}
export type ModerationService = ReturnType<typeof createModerationService>;
