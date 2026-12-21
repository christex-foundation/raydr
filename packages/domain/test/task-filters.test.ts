import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTaskDiscoveryService, type Actor } from '../src';
import { startHarness, type Harness } from './harness';

let h: Harness;
const discovery = () => createTaskDiscoveryService({ uow: h.uow });
const titles = async (f: Parameters<ReturnType<typeof discovery>['list']>[0]) =>
  (await discovery().list(f)).map((t) => t.title).sort();

beforeAll(async () => {
  h = await startHarness();
  const owner = (await h.user('filters-owner@example.org')) as Actor & { userId: string };
  const p = await h.prisma.project.create({
    data: {
      slug: 'filters',
      name: 'Filters',
      summary: 's',
      state: 'APPROVED',
      ownerUserId: owner.userId,
      members: { create: { userId: owner.userId, role: 'OWNER' } },
    },
  });
  const task = (title: string, skills: string[], complexity: number, updatedAt = new Date()) =>
    h.prisma.task.create({
      data: { projectId: p.id, title, skills, complexity, state: 'OPEN', source: 'MAINTAINER', updatedAt },
    });
  await task('Fix the API', ['typescript', 'backend'], 2);
  await task('Translate the menu', ['translation'], 1);
  await task('Write the privacy notice', ['technical-writing', 'privacy'], 4);
  await task('Forgotten', ['typescript'], 2, new Date(Date.now() - 120 * 86400_000));
});
afterAll(() => h?.stop());

describe('task feed filters (#122)', () => {
  it('filters by type of work and size, and hides stale tasks', async () => {
    expect(await titles({})).toEqual(['Fix the API', 'Translate the menu', 'Write the privacy notice']);
    expect(await titles({ type: 'documentation' })).toEqual([
      'Translate the menu',
      'Write the privacy notice',
    ]);
    expect(await titles({ type: 'engineering' })).toEqual(['Fix the API']);
    expect(await titles({ size: 'small' })).toEqual(['Fix the API', 'Translate the menu']);
    expect(await titles({ size: 'large', type: 'documentation' })).toEqual(['Write the privacy notice']);
    expect(await titles({ type: 'documentation', skill: 'privacy' })).toEqual(['Write the privacy notice']);
  });
});
