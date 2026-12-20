import type { DbClient } from '../client';
import type { PlatformRole } from '../generated/prisma/client';

/** Select fragment and mapper: services keep seeing `platformRoles`, now read from the PlatformAdmin table. */
export const staffSelect = { platformAdmin: { select: { role: true, revokedAt: true } } } as const;
export const rolesOf = (u: {
  platformAdmin: { role: PlatformRole; revokedAt: Date | null } | null;
}): PlatformRole[] => (u.platformAdmin && !u.platformAdmin.revokedAt ? [u.platformAdmin.role] : []);

/** Platform staff records. Grants and revocations are audited by the caller. */
export function createPlatformAdminRepository(db: DbClient) {
  return {
    find: (userId: string) => db.platformAdmin.findUnique({ where: { userId } }),
    /** User ids of active admins (not moderators). */
    activeAdminIds: async () =>
      (
        await db.platformAdmin.findMany({
          where: { role: 'ADMIN', revokedAt: null },
          select: { userId: true },
        })
      ).map((a) => a.userId),
    list: () =>
      db.platformAdmin.findMany({
        orderBy: { grantedAt: 'asc' },
        include: { user: { select: { email: true, name: true } } },
      }),
    /** Grants or re-grants (clears an earlier revocation). */
    grant: (userId: string, role: PlatformRole, grantedById: string | null, reason: string) =>
      db.platformAdmin.upsert({
        where: { userId },
        create: { userId, role, grantedById, grantReason: reason },
        update: {
          role,
          grantedById,
          grantReason: reason,
          grantedAt: new Date(),
          revokedAt: null,
          revokedById: null,
          revokeReason: null,
        },
      }),
    revoke: async (userId: string, revokedById: string | null, reason: string, at: Date) =>
      (
        await db.platformAdmin.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: at, revokedById, revokeReason: reason },
        })
      ).count,
  };
}
