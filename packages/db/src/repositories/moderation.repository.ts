import type { DbClient } from '../client';
import type { AppealStatus, ReportStatus, ReportTarget } from '../generated/prisma/client';

export function createModerationRepository(db: DbClient) {
  return {
    createReport: (r: {
      targetType: ReportTarget;
      targetId: string;
      reason: string;
      details: string;
      reporterUserId: string;
    }) => db.abuseReport.create({ data: r, select: { id: true } }),
    findReport: (id: string) => db.abuseReport.findUnique({ where: { id } }),
    queue: (status: ReportStatus = 'OPEN') =>
      db.abuseReport.findMany({ where: { status }, orderBy: { createdAt: 'asc' }, take: 100 }),
    /** Close every open report on the same target in one decision. */
    closeReports: (
      targetType: ReportTarget,
      targetId: string,
      data: { status: ReportStatus; actionId?: string; decidedById: string; decidedAt: Date },
    ) => db.abuseReport.updateMany({ where: { targetType, targetId, status: 'OPEN' }, data }),

    createAction: (a: {
      targetType: ReportTarget;
      targetId: string;
      action: string;
      reason: string;
      affectedUserId: string;
      decidedById: string;
    }) => db.moderationAction.create({ data: a }),
    findAction: (id: string) => db.moderationAction.findUnique({ where: { id }, include: { appeal: true } }),
    reverseAction: (id: string, at: Date) =>
      db.moderationAction.updateMany({ where: { id, reversedAt: null }, data: { reversedAt: at } }),

    createAppeal: (a: { actionId: string; userId: string; text: string }) => db.appeal.create({ data: a }),
    appeals: (status: AppealStatus = 'OPEN') =>
      db.appeal.findMany({
        where: { status },
        include: { action: true },
        orderBy: { createdAt: 'asc' },
        take: 100,
      }),
    decideAppeal: (
      id: string,
      data: { status: AppealStatus; note: string; decidedById: string; decidedAt: Date },
    ) => db.appeal.updateMany({ where: { id, status: 'OPEN' }, data }),

    setProfileHidden: (userId: string, hiddenAt: Date | null) =>
      db.contributorProfile.updateMany({ where: { userId }, data: { hiddenAt } }),
    /** A reported task taken off the public feed (#123): team-only, as if the team had made it private. */
    setTaskHidden: (taskId: string, hidden: boolean) =>
      db.task.updateMany({ where: { id: taskId }, data: { isPrivate: hidden } }),
  };
}
