import { assertNoEviction, QUEUE_NAME } from '@pipeline/integrations';
import { writeFile } from 'node:fs/promises';
import { Worker } from 'bullmq';
import { loadWorkerConfig } from './config';
import { createContainer } from './container';
import { wrapProcessor, type JobData } from './jobs/run-job';
import { logger } from './logger';
import { createProcessors } from './processors';
import { startOutboxRelay } from './processors/outbox-relay';

const cfg = loadWorkerConfig();
const c = createContainer(cfg);
await c.prisma.$queryRaw`SELECT 1`;
await assertNoEviction(c.redis);

const processors = createProcessors(c);
const handlers = Object.fromEntries(
  Object.entries(processors).map(([name, spec]) => [
    name,
    wrapProcessor(spec, {
      redis: c.redis,
      log: logger,
      onFailed: (job, err) =>
        c.uow.run((r) =>
          r.jobs.recordFailure({
            name: job.name,
            jobId: job.id ?? `${job.name}:${job.data.aggregateId}`,
            input: {
              aggregateId: job.data.aggregateId,
              payload: (job.data.payload ?? {}) as never,
              correlationId: job.data.correlationId,
              jobId: job.id,
            },
            error: err instanceof Error ? err.message : String(err),
            correlationId: job.data.correlationId,
          }),
        ),
    }),
  ]),
);

const worker = new Worker<JobData>(
  QUEUE_NAME,
  async (job, token) => {
    const handler = handlers[job.name];
    if (!handler) throw new Error(`no processor for job "${job.name}"`);
    return handler(job, token);
  },
  {
    connection: c.redis,
    concurrency: cfg.concurrency,
    lockDuration: cfg.lockMs,
    stalledInterval: cfg.lockMs,
    autorun: true,
  },
);
worker.on('error', (err) => logger.error({ err }, 'worker error'));
const stopRelay = startOutboxRelay(c, { pollMs: cfg.outboxPollMs, log: logger });
logger.info(
  {
    processors: Object.keys(processors),
    ai: cfg.integrations.ai.provider,
    email: cfg.integrations.email.provider,
  },
  'worker started',
);

// Liveness for the container HEALTHCHECK and the deploy script: touched only while Postgres and Redis answer.
const HEARTBEAT_FILE = '/tmp/worker-heartbeat';
const heartbeat = setInterval(() => {
  Promise.all([c.redis.ping(), c.prisma.$queryRaw`SELECT 1`])
    .then(() => writeFile(HEARTBEAT_FILE, new Date().toISOString()))
    .catch((err: unknown) => logger.warn({ err }, 'heartbeat failed'));
}, 10_000);

// shortcut: an in-process timer, so each worker replica reconciles; harmless because resyncs dedupe per repo per day. Move to a BullMQ job scheduler when running several replicas.
const RECONCILE_MS = 6 * 3600 * 1000;
const reconcile = setInterval(() => {
  c.services.github
    .reconcile()
    .then((r) => logger.info(r, 'github reconciled'))
    .catch((err: unknown) => logger.error({ err }, 'github reconcile failed'));
}, RECONCILE_MS);

// shortcut: in-process daily timer (each replica runs it; digests are idempotent per user and window). Move to a BullMQ job scheduler with several replicas.
const DAY_MS = 86400_000;
const daily = setInterval(() => {
  const jobs = [
    c.services.notifications.digest('DAILY'),
    ...(new Date().getUTCDay() === 1 ? [c.services.notifications.digest('WEEKLY')] : []),
    c.uow.run((r) => r.rateLimits.prune(new Date(Date.now() - 2 * DAY_MS))),
    c.services.assistant.purgeExpired(),
    c.services.retention.purge(),
  ];
  Promise.all(jobs)
    .then((r) => logger.info({ r }, 'daily jobs done'))
    .catch((err: unknown) => logger.error({ err }, 'daily jobs failed'));
}, DAY_MS);

// Milestone reminders (#193). Deploys restart the worker more often than once a day, so this runs shortly after
// start and every six hours; each reminder is sent once however often it runs.
const remind = () => {
  void c.services.notifications
    .remindDue()
    .then((r) => logger.info(r, 'milestone reminders sent'))
    .catch((err: unknown) => logger.error({ err }, 'milestone reminders failed'));
  // Quiet-company nudges (#116) share the schedule: each is keyed, so reruns send nothing new.
  void c.services.notifications
    .nudgeQuiet()
    .then((r) => logger.info(r, 'quiet nudges sent'))
    .catch((err: unknown) => logger.error({ err }, 'quiet nudges failed'));
  // Check-ins on claimed tasks with no progress (#114), keyed the same way.
  void c.services.notifications
    .checkInClaims()
    .then((r) => logger.info(r, 'claim check-ins sent'))
    .catch((err: unknown) => logger.error({ err }, 'claim check-ins failed'));
  // Overdue answers to contributors (#115), keyed the same way.
  void c.services.notifications
    .remindOverdue()
    .then((r) => logger.info(r, 'overdue reminders sent'))
    .catch((err: unknown) => logger.error({ err }, 'overdue reminders failed'));
};
const firstReminder = setTimeout(remind, 60_000);
const reminders = setInterval(remind, RECONCILE_MS);

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'shutting down');
  const timer = setTimeout(() => {
    logger.error('shutdown timed out');
    process.exit(1);
  }, 30_000);
  clearInterval(heartbeat);
  clearInterval(reconcile);
  clearTimeout(firstReminder);
  clearInterval(reminders);
  clearInterval(daily);
  await stopRelay();
  await worker.close(); // waits for active jobs to finish
  await c.close();
  clearTimeout(timer);
  logger.info('stopped');
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
