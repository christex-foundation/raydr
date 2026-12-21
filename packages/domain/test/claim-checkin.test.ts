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

  it('lets the contributor ask for more time, the team answer, and pauses check-ins until it runs out (#118)', async () => {
    const { id: projectId } = await h.prisma.project.create({
      data: {
        slug: 'more-time',
        name: 'More Time',
        state: 'APPROVED',
        ownerUserId: owner.userId,
        members: { create: { userId: owner.userId, role: 'OWNER' } },
      },
    });
    const tasks = createTaskService({ uow: h.uow, clock: h.clock });
    const work = createContributionService({ uow: h.uow, clock: h.clock });
    const t = await tasks.create(owner, projectId, { title: 'Write the guide' });
    const a = await work.requestAssignment(dev, t.id, undefined);
    await work.decideAssignment(owner, a.id, true);
    await stampEvents(t.id);
    const n = notes();
    const checkins = async () =>
      await h.prisma.notification.count({
        where: { type: 'task.checkin', recipientUserId: dev.userId, title: { contains: 'Write the guide' } },
      });

    await expect(work.askForTime(owner, a.id, 2, 'not mine')).rejects.toMatchObject({
      code: 'assignment.not_found',
    });
    await expect(work.answerTime(owner, a.id, true)).rejects.toMatchObject({
      code: 'extension.already_answered',
    });
    await work.askForTime(dev, a.id, 2, 'Exams this week');
    await expect(work.askForTime(dev, a.id, 1, 'again')).rejects.toMatchObject({
      code: 'extension.already_asked',
    });
    await expect(work.answerTime(dev, a.id, true)).rejects.toMatchObject({ code: 'task.not_found' });
    await stampEvents(t.id);

    const { extendedUntil } = await work.answerTime(owner, a.id, true);
    expect(extendedUntil?.getTime()).toBe(h.clock.now().getTime() + 14 * DAY);
    const row = await h.prisma.taskAssignment.findUniqueOrThrow({ where: { id: a.id } });
    expect(row).toMatchObject({ status: 'APPROVED', extensionWeeks: null, extensionNote: null });

    // Quiet for 13 days, but the team gave 2 weeks: no check-in yet. On day 14 it comes back.
    h.advance(13 * DAY);
    await n.checkInClaims();
    expect(await checkins()).toBe(0);
    h.advance(DAY);
    await n.checkInClaims();
    expect(await checkins()).toBe(1);

    // Declining closes the ask and leaves the claim and the earlier date alone.
    await work.askForTime(dev, a.id, 1, 'One more week please');
    await work.answerTime(owner, a.id, false);
    expect(await h.prisma.taskAssignment.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({
      status: 'APPROVED',
      extensionWeeks: null,
      extendedUntil,
    });
  });

  it('lists stuck tasks, overdue answers and quiet companies for admins only (#117)', async () => {
    const { id: projectId } = await h.prisma.project.create({
      data: {
        slug: 'stuck',
        name: 'Stuck Co',
        state: 'APPROVED',
        approvedAt: h.clock.now(),
        ownerUserId: owner.userId,
        members: { create: { userId: owner.userId, role: 'OWNER' } },
      },
    });
    const tasks = createTaskService({ uow: h.uow, clock: h.clock });
    const work = createContributionService({ uow: h.uow, clock: h.clock });
    const claimed = await tasks.create(owner, projectId, { title: 'Claimed and stuck' });
    const a = await work.requestAssignment(dev, claimed.id, undefined);
    await work.decideAssignment(owner, a.id, true);
    await tasks
      .create(owner, projectId, { title: 'Asked for' })
      .then((x) => work.requestAssignment(dev, x.id, undefined));
    await h.prisma.taskEvent.updateMany({
      where: { task: { projectId } },
      data: { createdAt: h.clock.now() },
    });
    const ids = (await h.prisma.task.findMany({ where: { projectId }, select: { id: true } })).map(
      (x) => x.id,
    );
    await h.prisma.taskAssignment.updateMany({
      where: { taskId: { in: ids } },
      data: { createdAt: h.clock.now() },
    });

    const admin = { ...owner, platformRoles: ['ADMIN'] } as Actor;
    await expect(work.stuckWork(dev)).rejects.toMatchObject({ kind: 'FORBIDDEN' });
    const mine = async () => {
      const r = await work.stuckWork(admin);
      return {
        tasks: r.tasks.filter((x) => x.projectId === projectId).map((x) => x.title),
        waits: r.waits.filter((x) => x.projectId === projectId).map((x) => `${x.kind}:${x.title}`),
        quiet: r.quiet.some((p) => p.id === projectId),
      };
    };
    expect(await mine()).toEqual({ tasks: [], waits: [], quiet: false });

    h.advance(31 * DAY);
    expect(await mine()).toEqual({
      tasks: ['Claimed and stuck'],
      waits: ['request:Asked for'],
      quiet: true,
    });
  });
});

describe('task notices for the team (#255)', () => {
  it('link straight to the task row on the roadmap', async () => {
    const { id: projectId } = await h.prisma.project.create({
      data: {
        slug: 'notice-link',
        name: 'Notice Link',
        state: 'APPROVED',
        ownerUserId: owner.userId,
        members: { create: { userId: owner.userId, role: 'OWNER' } },
      },
    });
    const t = await createTaskService({ uow: h.uow, clock: h.clock }).create(owner, projectId, {
      title: 'Fix it',
    });
    await notes().handle('task.assignment_requested', 'req-1', {
      taskId: t.id,
      projectId,
      userId: dev.userId,
    });
    const n = await h.prisma.notification.findFirstOrThrow({
      where: { type: 'task.assignment_requested', recipientUserId: owner.userId },
    });
    expect(n.link).toBe(`/workspace/projects/${projectId}/roadmap#t-${t.id}`);
  });
});
