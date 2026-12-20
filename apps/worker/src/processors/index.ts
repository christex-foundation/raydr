import {
  ASSESSMENT_REQUESTED,
  ASSESSMENT_UPDATED,
  ASSISTANT_REQUESTED,
  APPEAL_DECIDED,
  ORG_VERIFICATION_DECIDED,
  FUNDING_UPDATED,
  FUNDING_DRAFT_REQUESTED,
  MILESTONE_APPROVED,
  MILESTONE_EVIDENCE_SUBMITTED,
  MODERATION_ACTION,
  ASSIGNMENT_DECIDED,
  ASSIGNMENT_REQUESTED,
  CONTRIBUTION_VERIFIED,
  EMAIL_SEND,
  REVIEW_REQUESTED,
  EXTENSION_REQUESTED,
  EXTENSION_DECIDED,
  FOLLOWER_NEWS,
  SECURITY_EVENT,
  GITHUB_WEBHOOK,
  REPOSITORY_SYNC,
  PROJECT_APPROVED,
  ROADMAP_SUGGESTIONS_REQUESTED,
  MILESTONE_VERIFICATION_DECIDED,
  PROJECT_CHANGES_REQUESTED,
  PROJECT_MODERATED,
  PROJECT_REJECTED,
  PROJECT_SUBMITTED,
  PRELIMINARY,
  SUMMARY_REQUESTED,
  SUMMARY_RESUME,
  TASK_ACCEPTED,
  MATCHES_EXPLAIN_REQUESTED,
  TASK_PUBLISH_ISSUE,
} from '@pipeline/domain';
import type { Container } from '../container';
import type { ProcessorSpec } from '../jobs/run-job';

/** Job name (= outbox event type) → processor. Processors only parse and call one service method. */
export function createProcessors(c: Container): Record<string, ProcessorSpec> {
  const failSummary: ProcessorSpec['onFinalFailure'] = (job, err) =>
    c.services.summaries.fail(job.data.aggregateId, String(err));
  const notify: ProcessorSpec = {
    timeoutMs: 60_000,
    run: (job) =>
      c.services.notifications.projectDecision(
        job.data.aggregateId,
        job.name,
        (job.data.payload ?? {}) as never,
        job.id, // the outbox dedupe key: retries never notify twice
      ),
  };
  // Domain events whose only consumer is notifications.
  const notice: ProcessorSpec = {
    timeoutMs: 60_000,
    run: (job) =>
      c.services.notifications.handle(job.name, job.data.aggregateId, (job.data.payload ?? {}) as never),
  };
  return {
    // Submission: screen, then queue a preliminary readiness check so the admin has a score before deciding.
    // Both are idempotent on retry: screening checks the state, and the run is keyed to this outbox event.
    [PROJECT_SUBMITTED]: {
      timeoutMs: 180_000,
      run: async (job) => {
        const screened = await c.services.admission.processScreening(job.data.aggregateId, {
          correlationId: job.data.correlationId,
        });
        await c.services.assessment.requestSystemRun(
          job.data.aggregateId,
          PRELIMINARY,
          String(job.id ?? job.data.correlationId),
          job.data.correlationId,
        );
        return screened;
      },
    },
    [GITHUB_WEBHOOK]: {
      timeoutMs: 60_000,
      run: (job) => c.services.github.processWebhook(job.data.aggregateId),
    },
    [REPOSITORY_SYNC]: {
      timeoutMs: 300_000,
      run: (job) => c.services.github.syncRepository(job.data.aggregateId),
    },
    [ASSESSMENT_REQUESTED]: {
      timeoutMs: 600_000,
      run: (job) =>
        c.services.assessment.execute(job.data.aggregateId, { correlationId: job.data.correlationId }),
    },
    // Engineering Agent proposes tasks for open gaps (notifications hook in here in P2.7).
    [ASSESSMENT_UPDATED]: {
      timeoutMs: 420_000,
      // All steps are idempotent (task dedupe, notification keys, unchanged answers skipped), so a retry repeats them safely.
      // Accepted tasks reach the application this way too: task.accepted → targeted run → assessment.updated.
      run: async (job) => {
        const payload = job.data.payload as { runId: string };
        const tasks = await c.services.engineering.proposeFromRun(payload.runId, {
          correlationId: job.data.correlationId,
        });
        const notices = await c.services.notifications.handle(job.name, job.data.aggregateId, payload);
        const application = await c.services.applicationPopulation.populate(job.data.aggregateId, {
          correlationId: job.data.correlationId,
        });
        return { ...tasks, ...notices, application };
      },
    },
    [TASK_PUBLISH_ISSUE]: {
      timeoutMs: 60_000,
      // Two jobs for one task (double click, a retry while the first is still running) must not both create an issue.
      concurrencyKey: (job) => `task-issue:${job.data.aggregateId}`,
      run: (job) => c.services.github.publishTaskIssue(job.data.aggregateId),
    },
    // Accepted work: reassess the linked rules. The run decides the status, never the acceptance itself.
    [MATCHES_EXPLAIN_REQUESTED]: {
      timeoutMs: 90_000,
      run: (job) =>
        c.services.discovery.explainMatches(job.data.aggregateId, { correlationId: job.data.correlationId }),
    },
    [TASK_ACCEPTED]: {
      timeoutMs: 30_000,
      run: (job) => {
        const p = job.data.payload as { projectId: string; ruleIds: string[] };
        return c.services.assessment.requestRulesRun(
          p.projectId,
          p.ruleIds,
          'task.accepted',
          job.data.aggregateId,
          job.data.correlationId,
        );
      },
    },
    // Approval: queue the baseline assessment, then tell the owners. Both are idempotent on retry.
    [PROJECT_APPROVED]: {
      timeoutMs: 60_000,
      run: async (job, ctx) => {
        await c.services.assessment.requestSystemRun(
          job.data.aggregateId,
          'baseline',
          'approved',
          job.data.correlationId,
        );
        // An accepted company starts with a roadmap for its stage (#190). Does nothing if it has one.
        await c.services.business.startForProject(job.data.aggregateId);
        return notify.run(job, ctx);
      },
    },
    // Business Agent: fits the playbook's suggestions to the company. AI off or failing leaves them as they are.
    [ROADMAP_SUGGESTIONS_REQUESTED]: {
      timeoutMs: 240_000,
      concurrencyKey: (job) => `roadmap-suggest:${job.data.aggregateId}`,
      run: (job) =>
        c.services.business.advise(job.data.aggregateId, { correlationId: job.data.correlationId }),
    },
    [PROJECT_CHANGES_REQUESTED]: notify,
    [ASSIGNMENT_REQUESTED]: notice,
    [ASSIGNMENT_DECIDED]: notice,
    [REVIEW_REQUESTED]: notice,
    [EXTENSION_REQUESTED]: notice,
    [EXTENSION_DECIDED]: notice,
    [FOLLOWER_NEWS]: notice,
    [CONTRIBUTION_VERIFIED]: notice,
    [SECURITY_EVENT]: notice,
    [MODERATION_ACTION]: notice,
    [APPEAL_DECIDED]: notice,
    [ORG_VERIFICATION_DECIDED]: notice,
    [MILESTONE_VERIFICATION_DECIDED]: notice,
    [FUNDING_UPDATED]: notice,
    [FUNDING_DRAFT_REQUESTED]: {
      timeoutMs: 240_000,
      run: (job) =>
        c.services.funding.processDraft(job.data.aggregateId, { correlationId: job.data.correlationId }),
    },
    [MILESTONE_EVIDENCE_SUBMITTED]: {
      timeoutMs: 180_000,
      run: (job) =>
        c.services.milestones.processEvidence(job.data.aggregateId, {
          correlationId: job.data.correlationId,
        }),
    },
    // An approved milestone is new verified evidence: refresh the application draft.
    [MILESTONE_APPROVED]: {
      timeoutMs: 240_000,
      run: (job) =>
        c.services.applicationPopulation.populate((job.data.payload as { projectId: string }).projectId, {
          correlationId: job.data.correlationId,
        }),
    },
    [ASSISTANT_REQUESTED]: {
      timeoutMs: 120_000,
      run: (job, ctx) =>
        c.services.assistant.process(job.data.aggregateId, {
          correlationId: job.data.correlationId,
          finalAttempt: ctx.finalAttempt,
        }),
    },
    [EMAIL_SEND]: {
      timeoutMs: 60_000,
      run: (job) => c.services.notifications.sendEmail(job.data.aggregateId),
    },
    [PROJECT_REJECTED]: notify,
    [PROJECT_MODERATED]: notify,
    [SUMMARY_REQUESTED]: {
      timeoutMs: 120_000,
      run: (job, ctx) =>
        c.services.summaries.process(job.data.aggregateId, { finalAttempt: ctx.finalAttempt }),
      onFinalFailure: failSummary,
    },
    [SUMMARY_RESUME]: {
      timeoutMs: 120_000,
      run: (job, ctx) => {
        const { approved } = job.data.payload as { approved: boolean };
        return c.services.summaries.processResume(job.data.aggregateId, approved, {
          finalAttempt: ctx.finalAttempt,
        });
      },
      onFinalFailure: failSummary,
    },
  };
}
