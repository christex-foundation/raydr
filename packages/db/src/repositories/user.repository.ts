import type { DbClient } from '../client';
import type { Prisma } from '../generated/prisma/client';
import { rolesOf, staffSelect } from './platform-admin';

export type ProfilePatch = Partial<
  Pick<
    Prisma.UserProfileUncheckedCreateInput,
    'displayName' | 'avatarUrl' | 'bio' | 'locale' | 'timezone' | 'showName' | 'showAvatar' | 'showBio'
  >
>;

export function createUserRepository(db: DbClient) {
  return {
    findActorFields: async (id: string) => {
      const u = await db.user.findUnique({
        where: { id },
        select: { id: true, status: true, ...staffSelect },
      });
      return u && { id: u.id, status: u.status, platformRoles: rolesOf(u) };
    },
    findMe: async (id: string) => {
      const u = await db.user.findUnique({
        where: { id },
        select: {
          id: true,
          email: true,
          name: true,
          image: true,
          status: true,
          ...staffSelect,
          createdAt: true,
          profile: true,
          totp: { select: { confirmedAt: true } },
        },
      });
      if (!u) return null;
      const { platformAdmin: _a, ...rest } = u;
      return { ...rest, platformRoles: rolesOf(u) };
    },
    findByEmail: (email: string) =>
      db.user.findUnique({ where: { email }, select: { id: true, email: true } }),
    findPendingWorkspaceTour: (id: string) =>
      db.user.findFirst({ where: { id, workspaceTourPending: true }, select: { id: true } }),
    claimWorkspaceTour: async (id: string) =>
      (
        await db.user.updateMany({
          where: { id, workspaceTourPending: true },
          data: { workspaceTourPending: false },
        })
      ).count === 1,
    hasTour: async (userId: string, tourKey: string) =>
      !!(await db.userTour.findUnique({
        where: { userId_tourKey: { userId, tourKey } },
        select: { userId: true },
      })),
    claimTour: async (userId: string, tourKey: string) =>
      (await db.userTour.createMany({ data: [{ userId, tourKey }], skipDuplicates: true })).count === 1,
    upsertProfile: (userId: string, patch: ProfilePatch) =>
      db.userProfile.upsert({
        where: { userId },
        create: { userId, ...patch },
        update: { ...patch, revision: { increment: 1 } },
      }),
    setStatus: (id: string, status: 'ACTIVE' | 'SUSPENDED' | 'PENDING_DELETION') =>
      db.user.update({ where: { id }, data: { status, revision: { increment: 1 } }, select: { id: true } }),
    /** Provider names and ids only; OAuth tokens never leave this repository. */
    listAccounts: (userId: string) =>
      db.account.findMany({ where: { userId }, select: { id: true, provider: true, createdAt: true } }),
    // ---- TOTP ----
    findTotp: (userId: string) => db.totpCredential.findUnique({ where: { userId } }),
    upsertPendingTotp: (userId: string, secretEncrypted: string) =>
      db.totpCredential.upsert({
        where: { userId },
        create: { userId, secretEncrypted },
        update: { secretEncrypted, confirmedAt: null, lastUsedStep: null },
      }),
    confirmTotp: (userId: string, at: Date, step: bigint) =>
      db.totpCredential.update({ where: { userId }, data: { confirmedAt: at, lastUsedStep: step } }),
    /** Replay guard: only moves forward, so a code can be used once. */
    useTotpStep: async (userId: string, step: bigint) =>
      (
        await db.totpCredential.updateMany({
          where: { userId, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: step } }] },
          data: { lastUsedStep: step },
        })
      ).count === 1,
  };
}
export type UserRepository = ReturnType<typeof createUserRepository>;
