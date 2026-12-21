import type { ProjectState } from '../generated/prisma/client';
import type { DbClient } from '../client';
import { DEAD_LETTER } from './job-record.repository';

const IN_REVIEW: ProjectState[] = ['SUBMITTED', 'SCREENING', 'UNDER_REVIEW'];
const LIVE: ProjectState[] = ['APPROVED'];
const COMMITTED = ['AGREED', 'ACTIVE', 'COMPLETED'] as const;
const day = 86400_000;

/** Platform-wide counts for the admin dashboard. Read-only; never returns emails or storage keys. */
export function createAdminOverviewRepository(db: DbClient) {
  return {
    /** Raw rows for the retention measures (#125). Ids and dates only, no names or emails. */
    async retention(since: Date, month: Date) {
      const [
        profiles,
        assignments,
        contributions,
        firstDay,
        live,
        busyTasks,
        busyContributions,
        emails,
        optOuts,
      ] = await Promise.all([
        db.contributorProfile.findMany({
          where: { createdAt: { gte: since } },
          select: { userId: true, createdAt: true },
        }),
        db.taskAssignment.findMany({
          where: { createdAt: { gte: since } },
          select: { userId: true, taskId: true, status: true, createdAt: true, submittedAt: true },
        }),
        // shortcut: reads every accepted contribution; move to SQL aggregates past tens of thousands.
        db.contribution.findMany({
          where: { status: 'VERIFIED', contributorUserId: { not: null } },
          select: { contributorUserId: true, taskId: true, verifiedAt: true },
        }),
        db.activeDay.findFirst({ orderBy: { day: 'asc' }, select: { day: true } }),
        db.project.count({ where: { state: 'APPROVED' } }),
        db.task.findMany({
          where: { updatedAt: { gte: month }, project: { state: 'APPROVED' } },
          distinct: ['projectId'],
          select: { projectId: true },
        }),
        db.contribution.findMany({
          where: { verifiedAt: { gte: month }, project: { state: 'APPROVED' } },
          distinct: ['projectId'],
          select: { projectId: true },
        }),
        db.emailDelivery.groupBy({
          by: ['status'],
          where: { createdAt: { gte: month } },
          _count: { _all: true },
        }),
        db.notificationPreference.findMany({
          where: { email: 'NEVER' },
          distinct: ['userId'],
          select: { userId: true },
        }),
      ]);
      const activeDays = await db.activeDay.findMany({
        where: { day: { gte: since }, userId: { in: profiles.map((p) => p.userId) } },
        select: { userId: true, day: true },
      });
      return {
        profiles,
        assignments,
        contributions,
        trackingSince: firstDay?.day ?? null,
        activeDays,
        live,
        activeProjects: new Set([...busyTasks, ...busyContributions].map((x) => x.projectId)).size,
        emails,
        optOuts: optOuts.length,
      };
    },
    /** Raw rows for the success measures (#99); the service turns them into numbers and monthly trends. */
    async measures(since: Date) {
      const [products, stages, milestones, stageMoves, suggested, rechecks, comments, prs, issueTasks] =
        await Promise.all([
          // Live open-source products: the only ones the repository and check measures count.
          db.project.findMany({
            where: {
              state: 'APPROVED',
              OR: [{ category: null }, { category: { notIn: ['CLOSED_PRODUCT', 'NOT_BUILT'] } }],
            },
            select: {
              createdAt: true,
              repositories: { where: { connectionHealth: 'HEALTHY' }, select: { id: true }, take: 1 },
              assessmentRuns: {
                where: { status: 'COMPLETED', completedAt: { not: null } },
                orderBy: { completedAt: 'asc' },
                select: { completedAt: true, readiness: true, metCount: true },
              },
            },
          }),
          db.roadmap.groupBy({
            by: ['stage'],
            where: { status: 'CURRENT', project: { state: 'APPROVED' } },
            _count: { _all: true },
          }),
          db.roadmapMilestone.groupBy({
            by: ['verification'],
            where: { state: 'DONE' },
            _count: { _all: true },
          }),
          // A finished stage is a move to the next one.
          db.roadmap.findMany({ where: { completedAt: { gte: since } }, select: { completedAt: true } }),
          db.project.count({
            where: {
              state: 'APPROVED',
              roadmaps: {
                some: {
                  milestones: {
                    some: { source: { in: ['PLAYBOOK', 'AGENT'] }, state: { in: ['PLANNED', 'DONE'] } },
                  },
                },
              },
            },
          }),
          db.assessmentRun.count({
            where: { trigger: { in: ['push', 'repository.changed'] }, status: 'COMPLETED' },
          }),
          db.projectComment.findMany({
            where: { createdAt: { gte: since }, removedAt: null },
            select: { createdAt: true },
          }),
          db.contribution.count({
            where: { githubPrId: { not: null }, taskId: { not: null }, status: 'VERIFIED' },
          }),
          db.task.findMany({ where: { githubIssueNumber: { not: null } }, select: { id: true } }),
        ]);
      const issueClaims = await db.taskAssignment.count({
        where: { status: 'APPROVED', taskId: { in: issueTasks.map((t) => t.id) } },
      });
      return { products, stages, milestones, stageMoves, suggested, rechecks, comments, prs, issueClaims };
    },
    async snapshot(now: Date) {
      const week = new Date(now.getTime() - 7 * day);
      const month = new Date(now.getTime() - 30 * day);
      const [
        inReview,
        submittedThisWeek,
        live,
        approvedThisMonth,
        contributors,
        contributorsThisMonth,
        activeContributors,
        committed,
        inDiscussion,
        readiness,
        harmFlags,
        orgVerifications,
        privacyRequests,
        reports,
        failedJobs,
      ] = await Promise.all([
        db.project.count({ where: { state: { in: IN_REVIEW } } }),
        db.project.count({ where: { state: { in: IN_REVIEW }, submittedAt: { gte: week } } }),
        db.project.count({ where: { state: { in: LIVE } } }),
        db.project.count({ where: { state: { in: LIVE }, approvedAt: { gte: month } } }),
        db.contributorProfile.count(),
        db.contributorProfile.count({ where: { createdAt: { gte: month } } }),
        db.taskAssignment.findMany({
          where: { status: 'APPROVED', createdAt: { gte: month } },
          distinct: ['userId'],
          select: { userId: true },
        }),
        db.fundingProposal.groupBy({
          by: ['currency'],
          where: { state: { in: [...COMMITTED] } },
          _sum: { proposedTotalMinor: true },
          _count: { _all: true },
        }),
        db.fundingProposal.count({ where: { state: { in: ['INTEREST', 'PROPOSED', 'NEGOTIATING'] } } }),
        db.assessmentRun.findMany({
          where: {
            isCurrent: true,
            readiness: { not: null },
            project: { state: { in: LIVE }, dpgIntent: true },
          },
          select: { metCount: true, readiness: true },
        }),
        db.project.count({
          where: {
            state: { in: IN_REVIEW },
            screeningReports: { some: { harmConcern: true } },
          },
        }),
        db.orgVerification.count({ where: { state: { in: ['PENDING', 'INFO_REQUESTED'] } } }),
        db.dataRequest.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
        db.abuseReport.count({ where: { status: 'OPEN' } }),
        db.jobRecord.count({ where: { queue: DEAD_LETTER, status: 'FAILED' } }),
      ]);
      return {
        inReview,
        submittedThisWeek,
        live,
        approvedThisMonth,
        contributors,
        contributorsThisMonth,
        activeContributors: activeContributors.length,
        committed: committed
          .filter((c) => c.currency)
          .map((c) => ({
            currency: c.currency!,
            totalMinor: c._sum.proposedTotalMinor ?? 0n,
            count: c._count._all,
          })),
        inDiscussion,
        readiness: readiness.map((r) => ({ metCount: r.metCount ?? 0, readiness: r.readiness ?? 0 })),
        attention: { harmFlags, orgVerifications, privacyRequests, reports, failedJobs },
      };
    },

    /** The review queue, oldest submission first, with the latest screening outcome and the owner's organization. */
    queue: (limit: number) =>
      db.project.findMany({
        where: { state: { in: IN_REVIEW } },
        orderBy: [{ submittedAt: 'asc' }, { createdAt: 'asc' }],
        take: limit,
        select: {
          id: true,
          name: true,
          state: true,
          submittedAt: true,
          ownerOrg: { select: { name: true } },
          screeningReports: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { status: true, harmConcern: true },
          },
        },
      }),

    /** Display names for audit actors and project targets (names only). */
    names: async (userIds: string[], projectIds: string[]) => {
      const [users, projects] = await Promise.all([
        db.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true, contributorProfile: { select: { handle: true } } },
        }),
        db.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, name: true } }),
      ]);
      return {
        // No name set: the public handle, so a person never reads as "System" (#252).
        users: new Map(
          users.map((u) => [
            u.id,
            u.name ?? (u.contributorProfile ? `@${u.contributorProfile.handle}` : null),
          ]),
        ),
        projects: new Map(projects.map((p) => [p.id, p.name])),
      };
    },
  };
}
export type AdminOverviewRepository = ReturnType<typeof createAdminOverviewRepository>;
