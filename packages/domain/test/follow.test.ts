import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createContributorService,
  createNotificationService,
  createRoadmapService,
  createTaskService,
  FOLLOWER_NEWS,
  type Actor,
} from '../src';
import { startHarness, type Harness } from './harness';

let h: Harness;
let owner: Actor & { userId: string };
let fan: Actor & { userId: string };

beforeAll(async () => {
  h = await startHarness();
  owner = (await h.user('follow-owner@example.org')) as typeof owner;
  fan = (await h.user('follow-fan@example.org')) as typeof fan;
});
afterAll(() => h?.stop());

/** Runs queued follower news through the notifications, as the worker would. */
async function deliver() {
  const n = createNotificationService({
    uow: h.uow,
    email: h.email,
    clock: h.clock,
    appUrl: 'https://x.test',
  });
  const events = await h.prisma.outboxEvent.findMany({ where: { type: FOLLOWER_NEWS, publishedAt: null } });
  for (const e of events) {
    await n.handle(e.type, e.aggregateId, e.payload as never);
    await h.prisma.outboxEvent.update({ where: { id: e.id }, data: { publishedAt: new Date() } });
  }
}
const heard = async (userId: string) =>
  (
    await h.prisma.notification.findMany({
      where: { type: 'project.followed', recipientUserId: userId },
      orderBy: { createdAt: 'asc' },
    })
  ).map((x) => x.title);

describe('following a project (#109)', () => {
  it('tells followers about public tasks and milestones, once a day for tasks, never private work', async () => {
    const { id: projectId } = await h.prisma.project.create({
      data: {
        slug: 'followed',
        name: 'Followed',
        state: 'APPROVED',
        visibility: 'PUBLIC',
        ownerUserId: owner.userId,
        members: { create: { userId: owner.userId, role: 'OWNER' } },
      },
    });
    await h.prisma.project.create({
      data: { slug: 'draft-co', name: 'Draft', state: 'DRAFT', ownerUserId: owner.userId },
    });
    const people = createContributorService({ uow: h.uow, clock: h.clock });
    const tasks = createTaskService({ uow: h.uow, clock: h.clock });
    const roadmaps = createRoadmapService({ uow: h.uow, clock: h.clock });

    await expect(people.follow(fan, 'draft-co', true)).rejects.toMatchObject({ code: 'project.not_found' });
    expect(await people.isFollowing(fan, 'followed')).toBe(false);
    await people.follow(fan, 'followed', true);
    await people.follow(fan, 'followed', true);
    expect(await people.isFollowing(fan, 'followed')).toBe(true);
    // The owner follows too, but hears nothing as a follower: they're on the team.
    await people.follow(owner, 'followed', true);

    await tasks.create(owner, projectId, { title: 'Secret plan', isPrivate: true });
    await deliver();
    expect(await heard(fan.userId)).toEqual([]);

    await tasks.create(owner, projectId, { title: 'Translate the guide' });
    await tasks.create(owner, projectId, { title: 'Fix the footer' });
    await deliver();
    expect(await heard(fan.userId)).toEqual(['Followed has new tasks you could help with']);
    expect(await heard(owner.userId)).toEqual([]);

    const { id: roadmapId } = await roadmaps.create(owner, projectId, { stage: 'IDEA', title: 'Idea' });
    const m = await roadmaps.addMilestone(owner, roadmapId, {
      title: 'Ship the first version',
      area: 'PRODUCT',
      completion: 'DOCUMENT',
    } as never);
    await h.prisma.roadmapMilestone.update({
      where: { id: m.id },
      data: { evidenceUrl: 'https://x.test/notes' },
    });
    await roadmaps.transitionMilestone(owner, m.id, 'DONE');
    await deliver();
    expect(await heard(fan.userId)).toEqual([
      'Followed has new tasks you could help with',
      'Followed reached a milestone: Ship the first version',
    ]);

    await people.follow(fan, 'followed', false);
    h.advance(86400_000);
    await tasks.create(owner, projectId, { title: 'After unfollowing' });
    await deliver();
    expect(await heard(fan.userId)).toHaveLength(2);
  });

  it('saves public tasks only, and unsaves (#110)', async () => {
    const people = createContributorService({ uow: h.uow, clock: h.clock });
    const tasks = createTaskService({ uow: h.uow, clock: h.clock });
    const { id: projectId } = await h.prisma.project.findUniqueOrThrow({ where: { slug: 'followed' } });
    const open = await tasks.create(owner, projectId, { title: 'Write the FAQ' });
    const hidden = await tasks.create(owner, projectId, { title: 'Payroll', isPrivate: true });

    await expect(people.saveTask(fan, hidden.id, true)).rejects.toMatchObject({ code: 'task.not_found' });
    expect(await people.isSaved(fan, open.id)).toBe(false);
    await people.saveTask(fan, open.id, true);
    await people.saveTask(fan, open.id, true);
    expect(await people.isSaved(fan, open.id)).toBe(true);
    expect(await people.isSaved(owner, open.id)).toBe(false);
    await people.saveTask(fan, open.id, false);
    expect(await people.isSaved(fan, open.id)).toBe(false);
  });

  it('lists what someone follows and saved, while still public (#111)', async () => {
    const people = createContributorService({ uow: h.uow, clock: h.clock });
    const tasks = createTaskService({ uow: h.uow, clock: h.clock });
    const { id: projectId } = await h.prisma.project.findUniqueOrThrow({ where: { slug: 'followed' } });
    const t = await tasks.create(owner, projectId, { title: 'Draw the logo' });
    await people.follow(fan, 'followed', true);
    await people.saveTask(fan, t.id, true);
    const openTasks = await h.prisma.task.count({
      where: { projectId, state: 'OPEN', isPrivate: false, duplicateOfId: null },
    });
    expect(await people.following(fan)).toMatchObject({
      projects: [{ slug: 'followed', name: 'Followed', openTasks }],
      tasks: [{ id: t.id, title: 'Draw the logo', project: { slug: 'followed' } }],
    });
    expect(await people.following(owner)).toMatchObject({ tasks: [] });
    // A task sent back to Proposed drops off too: its page is no longer public.
    await h.prisma.task.update({ where: { id: t.id }, data: { state: 'PROPOSED' } });
    expect(await people.following(fan)).toMatchObject({ tasks: [] });
    await h.prisma.task.update({ where: { id: t.id }, data: { state: 'OPEN' } });
    // A company that stops being public drops off the lists, and so do its tasks.
    await h.prisma.project.update({ where: { id: projectId }, data: { visibility: 'UNLISTED' } });
    expect(await people.following(fan)).toEqual({ projects: [], tasks: [] });
    await h.prisma.project.update({ where: { id: projectId }, data: { visibility: 'PUBLIC' } });
  });
});
