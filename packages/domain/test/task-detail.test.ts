import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTaskDiscoveryService } from '../src';
import { startHarness, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(() => h?.stop());

let n = 0;
async function setup(opts: { private?: boolean; visibility?: string; state?: string } = {}) {
  n++;
  const project = await h.prisma.project.create({
    data: {
      slug: `td-${n}`,
      name: `TD ${n}`,
      state: 'APPROVED',
      visibility: (opts.visibility ?? 'PUBLIC') as never,
    },
  });
  const inst = await h.prisma.gitHubInstallation.create({
    data: { installationId: BigInt(900 + n), accountLogin: 'org', accountType: 'Organization' },
  });
  const repo = await h.prisma.repository.create({
    data: {
      githubRepoId: BigInt(9000 + n),
      installationRowId: inst.id,
      projectId: project.id,
      fullName: `org/repo-${n}`,
      defaultBranch: 'main',
      private: opts.private ?? false,
    },
  });
  return h.prisma.task.create({
    data: {
      projectId: project.id,
      title: 'Add a data export',
      description: 'Let users take their data with them.',
      state: (opts.state ?? 'OPEN') as never,
      source: 'AI',
      guidance: {
        why: 'Indicator 6 asks for exportable data',
        proposedChange: 'Add CSV and JSON export',
        affectedFiles: ['src/export.ts', 42],
        acceptanceCriteria: ['CSV downloads'],
        evidenceNeeded: ['CSV downloads', 'Export docs'],
        aiWritten: true,
      },
      githubIssueNumber: 12,
      githubIssueRepositoryId: repo.id,
      githubPrNumbers: [15],
    },
  });
}

describe('public task page', () => {
  it('shows the full brief with GitHub issue and PR links for a public repository', async () => {
    const t = await setup();
    const d = await createTaskDiscoveryService({ uow: h.uow }).detail(t.id);
    expect(d.guidance).toMatchObject({
      why: 'Indicator 6 asks for exportable data',
      affectedFiles: ['src/export.ts'], // non-strings dropped
      acceptanceCriteria: ['CSV downloads'],
      evidenceNeeded: ['Export docs'], // not repeated from the acceptance criteria
      aiWritten: true,
    });
    expect(d.github).toEqual({
      repo: `org/repo-${n}`,
      issue: { number: 12, url: `https://github.com/org/repo-${n}/issues/12` },
      pulls: [{ number: 15, url: `https://github.com/org/repo-${n}/pull/15` }],
    });
    expect(d.open).toBe(true);
  });

  it('never links a private repository', async () => {
    const t = await setup({ private: true });
    expect((await createTaskDiscoveryService({ uow: h.uow }).detail(t.id)).github).toBeNull();
  });

  it('404s for hidden projects and unpublished tasks', async () => {
    const svc = createTaskDiscoveryService({ uow: h.uow });
    for (const t of [await setup({ visibility: 'UNLISTED' }), await setup({ state: 'PROPOSED' })])
      await expect(svc.detail(t.id)).rejects.toMatchObject({ code: 'task.not_found' });
  });
});

describe('the milestone a task serves (#245)', () => {
  it('shows its goal and done-when on the public page, but never a private milestone', async () => {
    const t = await setup();
    const entry = await h.prisma.playbookEntry.create({
      data: {
        key: 'one-job',
        stage: 'MVP',
        area: 'PRODUCT',
        title: 'Build the one thing',
        why: 'One job done well gets used.',
        doneWhen: 'A new user can do that job end to end.',
      },
    });
    const roadmap = await h.prisma.roadmap.create({
      data: { projectId: t.projectId, stage: 'MVP', title: 'MVP', position: 0 },
    });
    const milestone = await h.prisma.roadmapMilestone.create({
      data: {
        roadmapId: roadmap.id,
        title: 'Build the one thing',
        why: 'One job done well gets used.',
        area: 'PRODUCT',
        position: 0,
        playbookEntryId: entry.id,
      },
    });
    await h.prisma.task.update({ where: { id: t.id }, data: { roadmapMilestoneId: milestone.id } });
    const discovery = createTaskDiscoveryService({ uow: h.uow });
    expect((await discovery.detail(t.id)).milestone).toEqual({
      title: 'Build the one thing',
      why: 'One job done well gets used.',
      doneWhen: 'A new user can do that job end to end.',
    });
    await h.prisma.roadmapMilestone.update({ where: { id: milestone.id }, data: { isPrivate: true } });
    expect((await discovery.detail(t.id)).milestone).toBeNull();
  });
});
