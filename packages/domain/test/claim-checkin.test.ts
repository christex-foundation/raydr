import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createContributionService,
  createContributorService,
  createNotificationService,
  createTaskService,
  type Actor,
} from '../src';
import { startHarness, type Harness } from './harness';

let h: Harness;
let owner: Actor & { userId: string };
let dev: Actor & { userId: string };
const DAY = 86400_000;

const notes = () =>
  createNotificationService({ uow: h.uow, email: h.email, clock: h.clock, appUrl: 'https://pipeline.test' });
const sent = async (type: string, userId: string) =>
  (
    await h.prisma.notification.findMany({
      where: { type, recipientUserId: userId },
      orderBy: { createdAt: 'asc' },
    })
  ).map((n) => n.title);
/** Task events take the database's time; put them on the test clock. */
const stampEvents = (taskId: string) =>
  h.prisma.taskEvent.updateMany({ where: { taskId }, data: { createdAt: h.clock.now() } });

beforeAll(async () => {
  h = await startHarness();
  owner = (await h.user('claim-owner@example.org')) as typeof owner;
  dev = (await h.user('claim-dev@example.org')) as typeof dev;
});
afterAll(() => h?.stop());

describe('check-ins on claimed tasks (#114)', () => {
  it('checks in at 7 and 14 quiet days, tells the team at 14, never unassigns, and "still on it" resets it', async () => {
    const { id: projectId } = await h.prisma.project.create({
      data: {
        slug: 'claims',
        name: 'Claims',
        state: 'APPROVED',
        ownerUserId: owner.userId,
        members: { create: { userId: owner.userId, role: 'OWNER' } },
      },
    });
    const tasks = createTaskService({ uow: h.uow, clock: h.clock });
    const work = createContributionService({ uow: h.uow, clock: h.clock });
    const me = createContributorService({ uow: h.uow, clock: h.clock });
    const t = await tasks.create(owner, projectId, { title: 'Add a README' });
    const a = await work.requestAssignment(dev, t.id, undefined);
    await work.decideAssignment(owner, a.id, true);
    await stampEvents(t.id);
    const n = notes();

    h.advance(6 * DAY);
    await n.checkInClaims();
    expect(await sent('task.checkin', dev.userId)).toEqual([]);
    expect((await me.getMine(dev)).checkInDue).toEqual([]);

    h.advance(DAY);
    await n.checkInClaims();
    await n.checkInClaims();
    expect(await sent('task.checkin', dev.userId)).toEqual(['How is “Add a README” going?']);
    expect(await sent('task.stalled', owner.userId)).toEqual([]);
    expect((await me.getMine(dev)).checkInDue).toEqual([a.id]);

    h.advance(7 * DAY);
    await n.checkInClaims();
    expect(await sent('task.checkin', dev.userId)).toHaveLength(2);
    expect(await sent('task.stalled', owner.userId)).toEqual(['No update on “Add a README” for 2 weeks']);
    // Nudge, never penalise: the claim stands.
    expect((await h.prisma.taskAssignment.findUniqueOrThrow({ where: { id: a.id } })).status).toBe(
      'APPROVED',
    );

    await work.stillOnIt(dev, t.id);
    await stampEvents(t.id);
    expect((await me.getMine(dev)).checkInDue).toEqual([]);
    h.advance(6 * DAY);
    await n.checkInClaims();
    expect(await sent('task.checkin', dev.userId)).toHaveLength(2);
    h.advance(DAY);
    await n.checkInClaims();
    expect(await sent('task.checkin', dev.userId)).toHaveLength(3);

    await expect(work.stillOnIt(owner, t.id)).rejects.toMatchObject({ code: 'task.not_found' });
  });
});
