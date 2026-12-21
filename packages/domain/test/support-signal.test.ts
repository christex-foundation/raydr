import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProjectService, type Actor } from '../src';
import { startHarness, type Harness } from './harness';

/** Owners and maintainers say what help their project needs (#93). */
let h: Harness;
let owner: Actor & { kind: 'user' };
let maintainer: Actor & { kind: 'user' };
let stranger: Actor & { kind: 'user' };
let projectId: string;
const projects = () => createProjectService({ ...h, appUrl: 'http://app.test' });
const row = () =>
  h.prisma.project.findUniqueOrThrow({
    where: { id: projectId },
    select: { supportNeeds: true, supportNote: true },
  });

beforeAll(async () => {
  h = await startHarness();
  owner = await h.user('owner@example.org');
  maintainer = await h.user('maint@example.org');
  stranger = await h.user('stranger@example.org');
  projectId = (
    await h.prisma.project.create({
      data: {
        slug: 'needs-help',
        name: 'Needs help',
        state: 'APPROVED',
        ownerUserId: owner.userId,
        members: {
          create: [
            { userId: owner.userId, role: 'OWNER' },
            { userId: maintainer.userId, role: 'MAINTAINER' },
          ],
        },
      },
    })
  ).id;
}, 120_000);
afterAll(() => h?.stop());

describe('asking for support', () => {
  it('owners and maintainers set it; others cannot see the project to change it', async () => {
    expect(
      await projects().setSupport(owner, projectId, {
        kinds: ['DESIGN', 'TRANSLATION', 'DESIGN'],
        note: '  French and Krio  ',
      }),
    ).toEqual({ kinds: ['DESIGN', 'TRANSLATION'], note: 'French and Krio' });
    expect(await row()).toEqual({ supportNeeds: ['DESIGN', 'TRANSLATION'], supportNote: 'French and Krio' });

    await projects().setSupport(maintainer, projectId, { kinds: ['FUNDING'], note: 'Hosting costs' });
    expect(await row()).toEqual({ supportNeeds: ['FUNDING'], supportNote: 'Hosting costs' });

    await expect(projects().setSupport(stranger, projectId, { kinds: ['OTHER'] })).rejects.toMatchObject({
      code: 'project.not_found',
    });
  });

  it('no kinds turns the ask off and drops the note', async () => {
    await projects().setSupport(owner, projectId, { kinds: [], note: 'left over' });
    expect(await row()).toEqual({ supportNeeds: [], supportNote: null });
  });
});
