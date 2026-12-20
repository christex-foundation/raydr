import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createContributionService,
  createNotificationService,
  createTaskService,
  workingDaysBetween,
  type Actor,
} from '../src';
import { startHarness, type Harness } from './harness';

let h: Harness;
type U = Actor & { userId: string };
let owner: U, maintainer: U, dev: U, admin: U;
const DAY = 86400_000;

const notes = () =>
  createNotificationService({ uow: h.uow, email: h.email, clock: h.clock, appUrl: 'https://pipeline.test' });
const sent = async (type: string, u: U) =>
  (
    await h.prisma.notification.findMany({
      where: { type, recipientUserId: u.userId },
      orderBy: { createdAt: 'asc' },
    })
  ).map((n) => n.title);

beforeAll(async () => {
  h = await startHarness();
  owner = (await h.user('od-owner@example.org')) as U;
  maintainer = (await h.user('od-maint@example.org')) as U;
  dev = (await h.user('od-dev@example.org')) as U;
  admin = (await h.user('od-admin@example.org')) as U;
  await h.prisma.platformAdmin.create({ data: { userId: admin.userId, grantReason: 'test' } });
});
afterAll(() => h?.stop());

describe('overdue answers to contributors (#115)', () => {
  it('counts weekdays only', () => {
    // 2026-12-04 is a Friday.
    expect(workingDaysBetween(new Date('2026-12-04T12:00Z'), new Date('2026-12-07T09:00Z'))).toBe(1);
    expect(workingDaysBetween(new Date('2026-12-04T12:00Z'), new Date('2026-12-06T09:00Z'))).toBe(0);
  });

  it('reminds the team, then the owner, then admins and tells the contributor, once each', async () => {
    const { id: projectId } = await h.prisma.project.create({
      data: {
        slug: 'overdue',
        name: 'Overdue',
        state: 'APPROVED',
        ownerUserId: owner.userId,
        members: {
          create: [
            { userId: owner.userId, role: 'OWNER' },
            { userId: maintainer.userId, role: 'MAINTAINER' },
          ],
        },
      },
    });
    const t = await createTaskService({ uow: h.uow, clock: h.clock }).create(owner, projectId, {
      title: 'Add a README',
    });
    const a = await createContributionService({ uow: h.uow, clock: h.clock }).requestAssignment(
      dev,
      t.id,
      undefined,
    );
    // The request is stamped with database time; put it on the test clock (Friday).
    await h.prisma.taskAssignment.update({ where: { id: a.id }, data: { createdAt: h.clock.now() } });
    const n = notes();

    h.advance(4 * DAY); // Tuesday: 2 working days, still on target
    await n.remindOverdue();
    expect(await sent('task.overdue', maintainer)).toEqual([]);

    h.advance(DAY); // Wednesday: 3 working days
    await n.remindOverdue();
    await n.remindOverdue();
    const title = 'A request to work on “Add a README” has waited 3 working days for an answer';
    expect(await sent('task.overdue', maintainer)).toEqual([title]);
    expect(await sent('task.overdue', owner)).toEqual([title]);

    h.advance(5 * DAY); // Monday: 6 working days, the owner hears again
    await n.remindOverdue();
    expect(await sent('task.overdue', maintainer)).toHaveLength(1);
    expect(await sent('task.overdue', owner)).toHaveLength(2);
    expect(await sent('task.escalated', admin)).toEqual([]);

    h.advance(9 * DAY); // Wednesday a week later: 13 working days
    await n.remindOverdue();
    await n.remindOverdue();
    expect(await sent('task.escalated', admin)).toEqual([
      'Overdue: a request to work on “Add a README” has waited 13 working days for an answer',
    ]);
    expect(await sent('task.assignment', dev)).toEqual([
      'We’ve reminded the Overdue team about your request',
    ]);
  });
});
