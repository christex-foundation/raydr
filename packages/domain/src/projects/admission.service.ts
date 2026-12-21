import type { Repositories, UnitOfWork } from '@pipeline/db';
import { authorize } from '../authz/guard';
import type { Clock } from '../ports/clock';
import type { EligibilityScreener } from '../ports/eligibility-screener';
import type { Actor } from '../shared/actor';
import { ConflictError, NotFoundError, ValidationError } from '../shared/errors';
import { auditActor, auditMeta, type RequestMeta } from '../shared/request-meta';
import { assertTransition } from '../shared/state-machine';
import { companyStage } from '../company/company-profile.service';
import { loadProjectForAuthz, OWNER_ATTESTATION } from './project.service';
import { projectStateMachine, type ProjectState } from './state';

export const PROJECT_SUBMITTED = 'project.submitted';
export const PROJECT_APPROVED = 'project.approved';
export const PROJECT_CHANGES_REQUESTED = 'project.changes_requested';
export const PROJECT_REJECTED = 'project.rejected';
export const PROJECT_MODERATED = 'project.moderated';

export type Decision = 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES' | 'ESCALATE';
/** User-facing label for approval. Never "DPG", "certified" or "recognized" (P1.5). */
export const APPROVAL_LABEL = 'Accepted into Raydr';

const NEXT_STATE: Record<Exclude<Decision, 'ESCALATE'>, ProjectState> = {
  APPROVE: 'APPROVED',
  REJECT: 'REJECTED',
  REQUEST_CHANGES: 'CHANGES_REQUESTED',
};
const EVENT: Record<Exclude<Decision, 'ESCALATE'>, string> = {
  APPROVE: PROJECT_APPROVED,
  REJECT: PROJECT_REJECTED,
  REQUEST_CHANGES: PROJECT_CHANGES_REQUESTED,
};

type Deps = { uow: UnitOfWork; clock: Clock; screener?: EligibilityScreener };

export function createAdmissionService({ uow, clock, screener }: Deps) {
  const record = (
    r: Repositories,
    actor: Actor,
    action: string,
    projectId: string,
    meta?: RequestMeta,
    summary?: object,
    reason?: string,
  ) =>
    r.audit.record({
      ...auditActor(actor),
      ...auditMeta(meta),
      action,
      targetType: 'project',
      targetId: projectId,
      summary,
      reason,
    });

  /** Primary (or first healthy) linked repository: file list and README excerpt, if one has been synced. */
  const repositoryEvidence = async (projectId: string) => {
    const repo = (await uow.read.github.listForProject(projectId)).find(
      (r) => r.connectionHealth === 'HEALTHY' && r.lastSyncedAt,
    );
    if (!repo) return undefined;
    const files = (await uow.read.github.listInventory(repo.id)).filter(
      (f) => f.classification !== 'secret_file',
    );
    const readme =
      files.find((f) => f.classification === 'readme' && !f.path.includes('/'))?.content ?? undefined;
    return {
      fullName: repo.fullName,
      files: files.map((f) => f.path),
      readmeExcerpt: readme?.slice(0, 6000),
    };
  };

  return {
    /** Owner submits (or resubmits). Writes the state change, the outbox event and the audit event together. */
    async submit(actor: Actor, projectId: string, meta?: RequestMeta) {
      return uow.run(async (r) => {
        const { project, ctx } = await loadProjectForAuthz(r, actor, projectId, clock.now());
        authorize(actor, 'project.submit', ctx, { hideAs: 'not_found', notFoundCode: 'project.not_found' });
        assertTransition(projectStateMachine, project.state, 'SUBMITTED');
        const missing = [
          !project.summary && 'summary',
          !project.problem && 'problem',
          !project.category && 'category',
          project.dpgIntent && !project.sdgs.length && 'sdgs',
        ].filter(Boolean);
        if (missing.length) throw new ValidationError('project.incomplete', { missing });
        const attestation = await r.projects.latestAttestation(projectId);
        if (attestation?.textVersion !== OWNER_ATTESTATION.version)
          throw new ValidationError('project.attestation_required');
        if (
          !(await r.projects.transitionState(project.id, project.state, 'SUBMITTED', {
            submittedAt: clock.now(),
          }))
        ) {
          throw new ConflictError('project.state_changed');
        }
        await r.outbox.add({
          type: PROJECT_SUBMITTED,
          aggregateId: project.id,
          dedupeKey: `${PROJECT_SUBMITTED}:${project.id}:${project.revision + 1}`,
          correlationId: meta?.correlationId,
        });
        await record(r, actor, 'project.submit', project.id, meta, { from: project.state });
        return { state: 'SUBMITTED' as const };
      });
    },

    /**
     * Worker: SUBMITTED → SCREENING → (screen) → UNDER_REVIEW. A screening failure still moves the project to review,
     * flagged "screening unavailable"; it never rejects. Idempotent: a redelivered message for a project past
     * SUBMITTED/SCREENING does nothing.
     */
    async processScreening(
      projectId: string,
      opts: { correlationId?: string } = {},
    ): Promise<'screened' | 'unavailable' | 'skipped'> {
      const system: Actor = { kind: 'system', name: 'eligibility-screening' };
      const project = await uow.read.projects.findById(projectId);
      if (!project || (project.state !== 'SUBMITTED' && project.state !== 'SCREENING')) return 'skipped';
      if (project.state === 'SUBMITTED') {
        await uow.run(async (r) => {
          if (await r.projects.transitionState(projectId, 'SUBMITTED', 'SCREENING'))
            await record(r, system, 'project.screening.start', projectId, opts);
        });
      }
      let outcome:
        | { status: 'COMPLETED'; findings: object; harmConcern: boolean; agentRunId?: string }
        | { status: 'UNAVAILABLE'; error: string };
      try {
        if (!screener) throw new Error('AI screening is turned off');
        const { report, agentRunId } = await screener.screen(
          {
            projectId,
            name: project.name,
            summary: project.summary,
            problem: project.problem,
            intendedUsers: project.intendedUsers,
            category: project.category,
            maturity: project.maturity,
            license: project.license,
            sdgs: project.sdgs,
            dpgIntent: project.dpgIntent,
            repository: await repositoryEvidence(projectId),
          },
          { correlationId: opts.correlationId },
        );
        outcome = {
          status: 'COMPLETED',
          findings: report,
          harmConcern: report.harmfulUseConcerns.concern,
          agentRunId,
        };
      } catch (e) {
        outcome = { status: 'UNAVAILABLE', error: String((e as Error)?.message ?? e).slice(0, 500) };
      }
      await uow.run(async (r) => {
        const current = await r.projects.findById(projectId);
        if (current?.state !== 'SCREENING') return; // another delivery finished first
        await r.admission.createScreeningReport({
          projectId,
          projectRevision: current.revision,
          status: outcome.status,
          findings: outcome.status === 'COMPLETED' ? (outcome.findings as never) : undefined,
          harmConcern: outcome.status === 'COMPLETED' ? outcome.harmConcern : false,
          agentRunId: outcome.status === 'COMPLETED' ? outcome.agentRunId : undefined,
          error: outcome.status === 'UNAVAILABLE' ? outcome.error : undefined,
        });
        await r.projects.transitionState(projectId, 'SCREENING', 'UNDER_REVIEW');
        await record(r, system, 'project.screening.finish', projectId, opts, { status: outcome.status });
      });
      return outcome.status === 'COMPLETED' ? 'screened' : 'unavailable';
    },

    /** Admin decision (step-up required). Rationale is required except for approval. */
    async decide(
      actor: Actor,
      projectId: string,
      decision: Decision,
      rationale: string | undefined,
      meta?: RequestMeta,
    ) {
      authorize(actor, 'admission.decide', { now: clock.now() });
      const why = rationale?.trim() || undefined;
      if (decision !== 'APPROVE' && (!why || why.length < 10))
        throw new ValidationError('admission.rationale_required');
      return uow.run(async (r) => {
        const project = await r.projects.findById(projectId);
        if (!project) throw new NotFoundError('project.not_found');
        if (project.state !== 'UNDER_REVIEW') throw new ConflictError('admission.not_under_review');
        const report = await r.admission.latestScreeningReport(projectId);
        const { members: _m, ...snapshot } = project;
        await r.admission.createReview({
          projectId,
          screeningReportId: report?.id,
          reviewerId: actor.kind === 'user' ? actor.userId : 'system',
          decision,
          rationale: why,
          evidenceSnapshot: JSON.parse(
            JSON.stringify({ project: snapshot, screeningStatus: report?.status ?? null }),
          ),
        });
        if (decision !== 'ESCALATE') {
          const to = NEXT_STATE[decision];
          const ok = await r.projects.transitionState(
            projectId,
            'UNDER_REVIEW',
            to,
            to === 'APPROVED' ? { approvedAt: clock.now() } : {},
          );
          if (!ok) throw new ConflictError('project.state_changed');
          await r.outbox.add({
            type: EVENT[decision],
            aggregateId: projectId,
            dedupeKey: `${EVENT[decision]}:${projectId}:${project.revision + 1}`,
            payload: { rationale: why ?? null },
            correlationId: meta?.correlationId,
          });
        }
        await record(r, actor, `admission.${decision.toLowerCase()}`, projectId, meta, undefined, why);
        return { decision, state: decision === 'ESCALATE' ? project.state : NEXT_STATE[decision] };
      });
    },

    /** Review history for the project's members and scoped admins. */
    async history(actor: Actor, projectId: string) {
      const { ctx } = await loadProjectForAuthz(uow.read, actor, projectId, clock.now());
      authorize(actor, 'project.viewPrivate', ctx, {
        hideAs: 'not_found',
        notFoundCode: 'project.not_found',
      });
      const [reviews, screening] = await Promise.all([
        uow.read.admission.listReviews(projectId),
        uow.read.admission.latestScreeningReport(projectId),
      ]);
      // Reviewer identities and internal snapshots stay with admins.
      return {
        reviews: reviews.map(({ decision, rationale, createdAt }) => ({ decision, rationale, createdAt })),
        screening: screening && { status: screening.status, createdAt: screening.createdAt },
      };
    },

    /** Admin queue (P1.8). */
    queue(
      actor: Actor,
      f: { states?: ProjectState[]; harmOnly?: boolean; olderThanDays?: number; limit?: number },
    ) {
      authorize(actor, 'admission.decide', { now: clock.now() });
      const olderThan = f.olderThanDays
        ? new Date(clock.now().getTime() - f.olderThanDays * 864e5)
        : undefined;
      return uow.read.admission.queue({
        states: f.states ?? ['UNDER_REVIEW', 'SCREENING', 'SUBMITTED'],
        harmOnly: f.harmOnly,
        olderThan,
        limit: Math.min(f.limit ?? 50, 200),
      });
    },

    /** Full detail for a reviewer: project, latest screening report, history. */
    async reviewDetail(actor: Actor, projectId: string) {
      authorize(actor, 'admission.decide', { now: clock.now() });
      const project = await uow.read.projects.findById(projectId);
      if (!project) throw new NotFoundError('project.not_found');
      const [screening, reviews, attestation, profile, roadmap] = await Promise.all([
        uow.read.admission.latestScreeningReport(projectId),
        uow.read.admission.listReviews(projectId),
        uow.read.projects.latestAttestation(projectId),
        uow.read.companyProfiles.find(projectId),
        uow.read.roadmaps.current(projectId),
      ]);
      // Reviewers judge an idea as an idea (#180): the stage is the one company answer they see.
      const stage = companyStage({
        roadmapStage: roadmap?.stage,
        profileStage: profile?.stage,
        maturity: project.maturity,
      });
      return { project, screening, reviews, attestation, stage };
    },

    /**
     * Suspend, reinstate or archive an approved project, with a reason (audited; owners are notified). Reinstating
     * also undoes an admin's archive; an owner's own archive is the owner's to restore.
     */
    async moderate(
      actor: Actor,
      projectId: string,
      to: 'SUSPENDED' | 'APPROVED' | 'ARCHIVED',
      reason: string,
      meta?: RequestMeta,
    ) {
      authorize(actor, 'project.moderate', { now: clock.now() });
      const why = reason.trim();
      if (why.length < 10) throw new ValidationError('moderation.reason_required');
      return uow.run(async (r) => {
        const project = await r.projects.findById(projectId);
        if (!project) throw new NotFoundError('project.not_found');
        const unarchive = project.state === 'ARCHIVED' && project.archivedByAdmin && to === 'APPROVED';
        if (project.state !== 'APPROVED' && project.state !== 'SUSPENDED' && !unarchive)
          throw new ConflictError('moderation.not_moderatable');
        assertTransition(projectStateMachine, project.state, to);
        const archive =
          to === 'ARCHIVED'
            ? { archivedAt: clock.now(), archivedFrom: project.state, archivedByAdmin: true }
            : { archivedAt: null, archivedFrom: null, archivedByAdmin: false };
        if (!(await r.projects.transitionState(projectId, project.state, to, archive)))
          throw new ConflictError('project.state_changed');
        await r.outbox.add({
          type: PROJECT_MODERATED,
          aggregateId: projectId,
          dedupeKey: `${PROJECT_MODERATED}:${projectId}:${project.revision + 1}`,
          payload: { from: project.state, to, reason: why },
          correlationId: meta?.correlationId,
        });
        await record(r, actor, 'project.moderate', projectId, meta, { from: project.state, to }, why);
        return { state: to };
      });
    },
  };
}
export type AdmissionService = ReturnType<typeof createAdmissionService>;
