import type { DbClient } from '../client';
import { rolesOf, staffSelect } from './platform-admin';

const DAY = 24 * 3600 * 1000;

export function createSessionRepository(db: DbClient) {
  return {
    /** The API's session lookup: one query for session, user status and roles. */
    findActive: async (sessionToken: string, now: Date) => {
      const s = await db.session.findFirst({
        where: { sessionToken, expires: { gt: now } },
        select: {
          id: true,
          expires: true,
          updatedAt: true,
          elevatedUntil: true,
          user: { select: { id: true, status: true, ...staffSelect } },
        },
      });
      if (!s) return null;
      const { platformAdmin: _a, ...user } = s.user;
      return { ...s, user: { ...user, platformRoles: rolesOf(s.user) } };
    },
    /** The first request of a UTC day (#126): note the day once, and bump the session so later requests skip this. */
    markActive: (sessionId: string, userId: string, now: Date) =>
      Promise.all([
        db.session.update({ where: { id: sessionId }, data: { updatedAt: now }, select: { id: true } }),
        db.activeDay.createMany({ data: [{ userId, day: now }], skipDuplicates: true }),
      ]),
    /** Sliding expiry, matching Auth.js `updateAge` (1 day) and `maxAge`. */
    touch: (id: string, expires: Date, now: Date, maxAgeMs: number) =>
      expires.getTime() - now.getTime() < maxAgeMs - DAY
        ? db.session.update({
            where: { id },
            data: { expires: new Date(now.getTime() + maxAgeMs) },
            select: { id: true },
          })
        : null,
    listForUser: (userId: string) =>
      db.session.findMany({
        where: { userId },
        select: { id: true, createdAt: true, expires: true, userAgent: true, elevatedUntil: true },
        orderBy: { createdAt: 'desc' },
      }),
    deleteForUser: async (userId: string, id: string) =>
      (await db.session.deleteMany({ where: { id, userId } })).count,
    /** Server-side revocation: deleting the rows invalidates the cookies immediately (database sessions). */
    deleteAllForUser: async (userId: string) => (await db.session.deleteMany({ where: { userId } })).count,
    setElevatedUntil: (id: string, until: Date | null) =>
      db.session.update({ where: { id }, data: { elevatedUntil: until }, select: { id: true } }),
  };
}
export type SessionRepository = ReturnType<typeof createSessionRepository>;
