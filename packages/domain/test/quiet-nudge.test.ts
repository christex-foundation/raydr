import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNotificationService, createRoadmapService, startOfDay, type Actor } from '../src';
import { startHarness, type Harness } from './harness';

let h: Harness;
let owner: Actor;
const DAY = 86400_000;
const id = (a: Actor) => (a as { userId: string }).userId;

/** An approved company whose last activity is "now" on the test clock (Prisma stamps updatedAt with real time). */
async function company(slug: string, milestone?: { title: string; dueInDays?: number }) {
  const { id: projectId } = await h.prisma.project.create({
    data: {
      slug,
      name: slug,
      state: 'APPROVED',
      approvedAt: h.clock.now(),
      ownerUserId: id(owner),
      members: { create: { userId: id(owner), role: 'OWNER' } },
    },
  });
  if (milestone) {
    const svc = createRoadmapService({ uow: h.uow, clock: h.clock });
    const { id: roadmapId } = await svc.create(owner, projectId, { stage: 'MVP', title: 'MVP' });
    await svc.addMilestone(owner, roadmapId, {
      title: milestone.title,
      area: 'PRODUCT',
      dueDate:
        milestone.dueInDays === undefined
          ? null
          : new Date(startOfDay(h.clock.now()).getTime() + milestone.dueInDays * DAY),
    } as never);
    const at = h.clock.now();
    await h.prisma.roadmap.updateMany({ where: { projectId }, data: { updatedAt: at } });
    await h.prisma.roadmapMilestone.updateMany({
      where: { roadmap: { projectId } },
      data: { updatedAt: at },
    });
  }
  return projectId;
}
const notes = () =>
  createNotificationService({ uow: h.uow, email: h.email, clock: h.clock, appUrl: 'https://pipeline.test' });
const nudges = async (projectId: string) =>
  (
    await h.prisma.notification.findMany({
      where: { type: 'project.quiet', link: { contains: projectId } },
      orderBy: { createdAt: 'asc' },
    })
  ).map((n) => `${n.title} | ${n.body}`);

beforeAll(async () => {
  h = await startHarness();
  owner = await h.user('quiet-owner@example.org');
});
afterAll(() => h?.stop());

describe('quiet company nudge (#116)', () => {
  it('nudges at 14 and 28 quiet days, once each, then stops', async () => {
    const p = await company('quiet-one', { title: 'Five people testing it' });
    const none = await company('quiet-no-roadmap');
    const n = notes();
    h.advance(13 * DAY);
    await n.nudgeQuiet();
    expect(await nudges(p)).toEqual([]);
    h.advance(DAY);
    await n.nudgeQuiet();
    await n.nudgeQuiet();
    expect(await nudges(p)).toEqual([
      'quiet-one has been quiet for 2 weeks | Next up: Five people testing it (MVP).',
    ]);
    expect(await nudges(none)).toEqual([
      'quiet-no-roadmap has been quiet for 2 weeks | Next up: set up your roadmap, so Raydr can suggest milestones for your stage.',
    ]);
    h.advance(14 * DAY);
    await n.nudgeQuiet();
    h.advance(14 * DAY);
    await n.nudgeQuiet();
    expect(await nudges(p)).toHaveLength(2);
    expect((await nudges(p))[1]).toMatch(/^quiet-one has been quiet for 4 weeks/);
  });

  it('leaves it to the due-date reminder when the next milestone is due within a week', async () => {
    const p = await company('quiet-dated', { title: 'Launch', dueInDays: 20 });
    h.advance(14 * DAY);
    await notes().nudgeQuiet();
    expect(await nudges(p)).toEqual([]);
  });
});
