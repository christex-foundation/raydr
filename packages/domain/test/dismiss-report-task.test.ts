import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createAdmissionService,
  createContributorService,
  createModerationService,
  createTaskDiscoveryService,
  type Actor,
} from '../src';
import { startHarness, type Harness } from './harness';

let h: Harness;
let owner: Actor & { kind: 'user'; userId: string };
let dev: Actor & { kind: 'user'; userId: string };
let taskId: string;
const elevated = (a: Actor & { kind: 'user' }): Actor => ({
  ...a,
  elevatedUntil: new Date(h.clock.now().getTime() + 3600_000),
});

beforeAll(async () => {
  h = await startHarness();
  owner = (await h.user('dr-owner@example.org')) as typeof owner;
  dev = (await h.user('dr-dev@example.org')) as typeof dev;
  const p = await h.prisma.project.create({
    data: {
      slug: 'dr',
      name: 'Dismiss Report',
      summary: 's',
      state: 'APPROVED',
      ownerUserId: owner.userId,
      members: { create: { userId: owner.userId, role: 'OWNER' } },
    },
  });
  const t = await h.prisma.task.create({
    data: {
      projectId: p.id,
      title: 'Translate the menu',
      skills: ['translation'],
      state: 'OPEN',
      source: 'MAINTAINER',
    },
  });
  taskId = t.id;
  await createContributorService({ uow: h.uow, clock: h.clock }).updateMine(dev, {
    handle: 'dr-dev',
    skills: ['translation'],
  });
}, 120_000);
afterAll(() => h?.stop());

describe('dismiss or report a recommended task (#123)', () => {
  it('"not for me" stops the recommendation and undo brings it back; the feed still lists it', async () => {
    const contributors = createContributorService({ uow: h.uow, clock: h.clock });
    const discovery = createTaskDiscoveryService({ uow: h.uow });
    const ids = async () => (await discovery.recommended(dev)).map((m) => m.task.id);
    expect(await ids()).toContain(taskId);
    await contributors.dismissTask(dev, taskId, true);
    expect(await ids()).not.toContain(taskId);
    expect((await discovery.list()).map((t) => t.id)).toContain(taskId);
    await contributors.dismissTask(dev, taskId, false);
    expect(await ids()).toContain(taskId);
  });

  it('a moderator acting on a task report hides it from the public; a reversed appeal restores it', async () => {
    const mod = createModerationService({
      uow: h.uow,
      clock: h.clock,
      admission: createAdmissionService({ uow: h.uow, clock: h.clock }),
    });
    const discovery = createTaskDiscoveryService({ uow: h.uow });
    const modA = elevated(await h.user('dr-moda@example.org', ['ADMIN']));
    const modB = elevated(await h.user('dr-modb@example.org', ['ADMIN']));
    const report = await mod.report(dev, { targetType: 'TASK', targetId: taskId, reason: 'spam' });
    const { actionId } = (await mod.decideReport(modA, report.id, {
      act: true,
      reason: 'Advertising, not a real task',
    })) as { actionId: string };
    expect((await discovery.list()).map((t) => t.id)).not.toContain(taskId);
    await expect(mod.report(dev, { targetType: 'TASK', targetId: taskId, reason: 'spam' })).rejects.toThrow(
      'report.target_not_found',
    );
    const appeal = await mod.appeal(owner, actionId, 'It is a real task for our translators.');
    await mod.decideAppeal(modB, appeal.id, { reverse: true, note: 'Looks like a genuine task' });
    expect((await discovery.list()).map((t) => t.id)).toContain(taskId);
  });
});
