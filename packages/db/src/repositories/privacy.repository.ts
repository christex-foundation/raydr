import type { DbClient } from '../client';
import { Prisma, type DataRequestStatus, type DataRequestType } from '../generated/prisma/client';

/** P4.3: data-subject requests, the personal-data bundle, anonymization and retention purges. */
export function createPrivacyRepository(db: DbClient) {
  return {
    createRequest: (d: { userId: string; type: DataRequestType; note?: string; dueAt: Date }) =>
      db.dataRequest.create({ data: d, select: { id: true, status: true, createdAt: true, dueAt: true } }),
    openRequest: (userId: string, type: DataRequestType) =>
      db.dataRequest.findFirst({
        where: { userId, type, status: { in: ['OPEN', 'IN_PROGRESS'] } },
        select: { id: true },
      }),
    findRequest: (id: string) => db.dataRequest.findUnique({ where: { id } }),
    myRequests: (userId: string) =>
      db.dataRequest.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }),
    queue: () =>
      db.dataRequest.findMany({
        where: { status: { in: ['OPEN', 'IN_PROGRESS'] } },
        orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }],
        take: 200,
      }),
    setRequest: async (
      id: string,
      from: DataRequestStatus[],
      data: { status: DataRequestStatus; handledById: string; resolution?: string; completedAt?: Date },
    ) => (await db.dataRequest.updateMany({ where: { id, status: { in: from } }, data })).count === 1,

    /** Everything Pipeline holds about a person, without secrets (OAuth tokens, TOTP secret, session tokens). */
    async exportUser(userId: string) {
      const [
        user,
        accounts,
        sessions,
        apiTokens,
        totp,
        profile,
        contributor,
        memberships,
        projectMemberships,
        contributions,
        assignments,
        notifications,
        preferences,
        assistant,
        requests,
        audit,
        matchExplanations,
        comments,
        projectUpdates,
        follows,
        savedTasks,
        dismissedTasks,
        activeDays,
      ] = await Promise.all([
        db.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            name: true,
            email: true,
            emailVerified: true,
            image: true,
            platformAdmin: { select: { role: true, grantedAt: true, revokedAt: true } },
            status: true,
            createdAt: true,
          },
        }),
        db.account.findMany({
          where: { userId },
          select: { provider: true, providerAccountId: true, createdAt: true },
        }),
        db.session.findMany({
          where: { userId },
          select: { createdAt: true, expires: true, userAgent: true },
        }),
        db.apiToken.findMany({
          where: { userId },
          select: {
            name: true,
            prefix: true,
            scopes: true,
            createdAt: true,
            expiresAt: true,
            lastUsedAt: true,
          },
        }),
        db.totpCredential.findUnique({ where: { userId }, select: { confirmedAt: true } }),
        db.userProfile.findUnique({ where: { userId } }),
        db.contributorProfile.findUnique({ where: { userId } }),
        db.membership.findMany({
          where: { userId },
          select: { role: true, createdAt: true, org: { select: { name: true, slug: true } } },
        }),
        db.projectMembership.findMany({
          where: { userId },
          select: { role: true, createdAt: true, project: { select: { name: true, slug: true } } },
        }),
        db.contribution.findMany({ where: { contributorUserId: userId } }),
        db.taskAssignment.findMany({ where: { userId } }),
        db.notification.findMany({
          where: { recipientUserId: userId },
          take: 5000,
          orderBy: { createdAt: 'desc' },
        }),
        db.notificationPreference.findMany({ where: { userId } }),
        db.assistantMessage.findMany({ where: { userId } }),
        db.dataRequest.findMany({ where: { userId } }),
        db.auditEvent.findMany({
          where: { actorUserId: userId },
          select: { action: true, targetType: true, targetId: true, reason: true, createdAt: true },
          take: 10000,
        }),
        db.matchExplanation.findMany({
          where: { userId },
          select: { taskId: true, text: true, createdAt: true },
        }),
        db.projectComment.findMany({
          where: { authorUserId: userId },
          select: { body: true, createdAt: true, removedAt: true, project: { select: { slug: true } } },
        }),
        db.projectUpdate.findMany({
          where: { authorUserId: userId },
          select: {
            title: true,
            body: true,
            createdAt: true,
            removedAt: true,
            project: { select: { slug: true } },
          },
        }),
        db.projectFollow.findMany({
          where: { userId },
          select: { createdAt: true, project: { select: { slug: true } } },
        }),
        db.savedTask.findMany({
          where: { userId },
          select: { createdAt: true, task: { select: { id: true, title: true } } },
        }),
        db.dismissedTask.findMany({
          where: { userId },
          select: { createdAt: true, task: { select: { id: true, title: true } } },
        }),
        db.activeDay.findMany({ where: { userId }, select: { day: true }, orderBy: { day: 'asc' } }),
      ]);
      return {
        user,
        accounts,
        sessions,
        apiTokens,
        totp,
        profile,
        contributor,
        memberships,
        projectMemberships,
        contributions,
        assignments,
        notifications,
        preferences,
        assistant,
        requests,
        audit,
        matchExplanations,
        comments,
        projectUpdates,
        follows,
        savedTasks,
        dismissedTasks,
        activeDays,
      };
    },

    /** Projects and orgs where this person is the only owner: deletion must wait for a handover. */
    async soleOwnerships(userId: string) {
      const [projects, orgs] = await Promise.all([
        db.project.findMany({
          where: { members: { some: { userId, role: 'OWNER' } }, state: { notIn: ['ARCHIVED'] } },
          select: { slug: true, members: { where: { role: 'OWNER' }, select: { userId: true } } },
        }),
        db.organization.findMany({
          where: { memberships: { some: { userId, role: 'OWNER' } } },
          select: { slug: true, memberships: { where: { role: 'OWNER' }, select: { userId: true } } },
        }),
      ]);
      return [
        ...projects.filter((p) => p.members.length === 1).map((p) => `project:${p.slug}`),
        ...orgs.filter((o) => o.memberships.length === 1).map((o) => `org:${o.slug}`),
      ];
    },

    /**
     * Deletion: remove personal data and access; keep records others rely on (contributions, decisions, audit) under a
     * pseudonymous id with no name, email or GitHub identity attached. See docs/compliance/privacy/data-inventory.md.
     */
    async anonymizeUser(userId: string) {
      await db.account.deleteMany({ where: { userId } });
      await db.session.deleteMany({ where: { userId } });
      await db.apiToken.deleteMany({ where: { userId } });
      await db.totpCredential.deleteMany({ where: { userId } });
      // A deleted person keeps no staff role; the row stays (pseudonymous) as the record of past grants.
      await db.platformAdmin.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date(), revokeReason: 'Account deleted' },
      });
      await db.userProfile.deleteMany({ where: { userId } });
      await db.contributorProfile.deleteMany({ where: { userId } });
      await db.notificationPreference.deleteMany({ where: { userId } });
      await db.notification.deleteMany({ where: { recipientUserId: userId } });
      await db.assistantMessage.deleteMany({ where: { userId } });
      await db.matchExplanation.deleteMany({ where: { userId } });
      await db.projectFollow.deleteMany({ where: { userId } });
      await db.savedTask.deleteMany({ where: { userId } });
      await db.dismissedTask.deleteMany({ where: { userId } });
      await db.activeDay.deleteMany({ where: { userId } });
      // What they wrote in public goes with them.
      await db.projectComment.deleteMany({ where: { authorUserId: userId } });
      // Project updates speak for the project, not the person: they stay, without an author.
      await db.projectUpdate.updateMany({ where: { authorUserId: userId }, data: { authorUserId: null } });
      await db.membership.deleteMany({ where: { userId } });
      await db.projectMembership.deleteMany({ where: { userId } });
      await db.taskAssignment.updateMany({
        where: { userId, status: { in: ['REQUESTED', 'APPROVED'] } },
        data: { status: 'WITHDRAWN' },
      });
      await db.contribution.updateMany({
        where: { contributorUserId: userId },
        data: { githubUserId: null, githubLogin: null },
      });
      await db.user.update({
        where: { id: userId },
        data: {
          name: null,
          email: null,
          emailVerified: null,
          image: null,
          status: 'DELETED',
          revision: { increment: 1 },
        },
      });
    },

    // ---- retention (daily) ----
    purgeExpiredSessions: async (now: Date) =>
      (await db.session.deleteMany({ where: { expires: { lt: now } } })).count,
    purgeExpiredApiTokens: async (now: Date) =>
      (await db.apiToken.deleteMany({ where: { expiresAt: { lt: now } } })).count,
    purgeExpiredTokens: async (now: Date) =>
      (await db.verificationToken.deleteMany({ where: { expires: { lt: now } } })).count,
    /** Keep the delivery row (dedupe) but drop the payload once processed and older than the cutoff. */
    purgeWebhookPayloads: async (before: Date) =>
      (
        await db.webhookDelivery.updateMany({
          where: { processedAt: { lt: before }, payload: { not: Prisma.DbNull } },
          data: { payload: Prisma.DbNull },
        })
      ).count,
    purgeRateLimitBuckets: async (before: Date) =>
      (await db.rateLimitBucket.deleteMany({ where: { windowStart: { lt: before } } })).count,
  };
}
