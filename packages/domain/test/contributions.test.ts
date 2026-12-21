import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createContributionService,
  createContributorService,
  createGitHubService,
  createTaskDiscoveryService,
  createTaskService,
  type Actor,
  type GitHubClient,
} from '../src';
import { startHarness, type Harness } from './harness';

let h: Harness;
let projectId: string;
let owner: Actor & { userId: string };
let dev: Actor & { userId: string };
let tasks: ReturnType<typeof createTaskService>;
let contributions: ReturnType<typeof createContributionService>;
let contributors: ReturnType<typeof createContributorService>;
const github = () =>
  createGitHubService({
    uow: h.uow,
    clock: h.clock,
    github: {} as GitHubClient,
    signer: { sign: () => '', verify: () => null },
    verifier: { verify: () => true },
  });
const deliver = async (id: string, payload: object) => {
  await github().receiveWebhook(JSON.stringify(payload), {
    signature: 'x',
    event: 'pull_request',
    deliveryId: id,
  });
  const d = await h.prisma.webhookDelivery.findFirstOrThrow({ where: { deliveryId: id } });
  await github().processWebhook(d.id);
};
const mergedPr = (prId: number, userId: number, body = '') => ({
  action: 'closed',
  repository: { id: 800, full_name: 'org/maps', default_branch: 'main', private: false },
  pull_request: {
    id: prId,
    number: prId % 1000,
    title: 'Fix map tiles',
    merged: true,
    body,
    user: { id: userId, login: `gh${userId}` },
  },
});

beforeAll(async () => {
  h = await startHarness();
  await h.prisma.sdg.create({ data: { id: 11, code: 'SDG11', title: 'Cities' } });
  owner = (await h.user('owner@example.org')) as typeof owner;
  dev = (await h.user('dev@example.org')) as typeof dev;
  const p = await h.prisma.project.create({
    data: {
      slug: 'maps',
      name: 'Maps',
      summary: 'Open city maps',
      problem: 'No maps',
      state: 'APPROVED',
      ownerUserId: owner.userId,
      sdgs: { create: { sdgId: 11 } },
      members: { create: { userId: owner.userId, role: 'OWNER' } },
    },
  });
  projectId = p.id;
  const inst = await h.prisma.gitHubInstallation.create({
    data: { installationId: 8n, accountLogin: 'org', accountType: 'Organization' },
  });
  await h.prisma.repository.create({
    data: {
      githubRepoId: 800n,
      installationRowId: inst.id,
      projectId,
      fullName: 'org/maps',
      defaultBranch: 'main',
      isPrimary: true,
    },
  });
  tasks = createTaskService({ uow: h.uow, clock: h.clock });
  contributions = createContributionService({ uow: h.uow, clock: h.clock });
  contributors = createContributorService({ uow: h.uow, clock: h.clock });
}, 120_000);
afterAll(() => h?.stop());

describe('assignments and verified contributions (P2.5)', () => {
  it('non-code work is credited once, with its evidence, when the maintainer accepts it', async () => {
    const t = await tasks.create(owner, projectId, {
      title: 'Translate the guide to French',
      skills: ['translation'],
    });
    expect(await contributors.myRequest(dev, t.id)).toBeNull();
    const a = await contributions.requestAssignment(dev, t.id, 'I am a translator');
    // The task page tells the requester where they stand (#251).
    expect(await contributors.myRequest(dev, t.id)).toBe('REQUESTED');
    expect(await contributors.myRequest(owner, t.id)).toBeNull();
    await expect(contributions.requestAssignment(dev, t.id, undefined)).rejects.toMatchObject({
      code: 'assignment.already_requested',
    });
    await expect(contributions.decideAssignment(dev, a.id, true)).rejects.toMatchObject({
      code: 'task.not_found',
    });
    await contributions.decideAssignment(owner, a.id, true);
    expect(await contributors.myRequest(dev, t.id)).toBe('APPROVED');
    await contributions.start(dev, t.id);
    await expect(contributions.submit(dev, t.id, {})).rejects.toMatchObject({
      code: 'task.submission_evidence_required',
    });
    await contributions.submit(dev, t.id, { url: 'https://docs.example.org/fr' });
    await tasks.transition(owner, t.id, 'ACCEPTED', undefined, undefined, {
      contributionType: 'TRANSLATION',
    });

    const rows = await h.prisma.contribution.findMany({ where: { taskId: t.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      contributorUserId: dev.userId,
      type: 'TRANSLATION',
      status: 'VERIFIED',
      verifiedById: owner.userId,
    });
    expect(rows[0]!.evidence).toEqual([{ kind: 'url', ref: 'https://docs.example.org/fr' }]);
  });

  it('duplicate merged-PR webhooks never inflate; unmatched authors can claim after linking GitHub', async () => {
    await deliver('pr-a', mergedPr(5001, 777));
    await deliver('pr-a-redelivered', mergedPr(5001, 777)); // a different delivery id for the same PR
    const recs = await h.prisma.contribution.findMany({ where: { githubPrId: 5001n } });
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({ status: 'UNCLAIMED', contributorUserId: null, githubLogin: 'gh777' });

    await h.prisma.account.create({
      data: { userId: dev.userId, type: 'oauth', provider: 'github', providerAccountId: '777' },
    });
    expect((await contributors.getMine(dev)).claimable).toBe(1);
    expect(await contributors.claim(dev)).toEqual({ claimed: 1 });
    expect(
      (await h.prisma.contribution.findFirstOrThrow({ where: { githubPrId: 5001n } })).contributorUserId,
    ).toBe(dev.userId);

    await deliver('pr-b', mergedPr(5002, 777));
    expect((await h.prisma.contribution.findFirstOrThrow({ where: { githubPrId: 5002n } })).status).toBe(
      'VERIFIED',
    );
  });

  it('public portfolio shows only opted-in fields and never an email', async () => {
    await contributors.updateMine(dev, {
      handle: 'dev-one',
      headline: 'Translator',
      skills: ['translation'],
      publicFields: ['headline'],
      publicAttribution: true,
    });
    const pub = await contributors.publicPortfolio('dev-one');
    expect(pub.headline).toBe('Translator');
    expect(pub.skills).toEqual([]);
    expect(pub.contributions.length).toBe(3);
    expect(JSON.stringify(pub)).not.toContain('@example.org');
    await expect(contributors.updateMine(owner, { handle: 'dev-one' })).rejects.toMatchObject({
      code: 'contributor.handle_taken',
    });
  });

  it('corrections: owner revokes, contributor appeals, someone else decides the appeal', async () => {
    const c = await h.prisma.contribution.findFirstOrThrow({ where: { githubPrId: 5002n } });
    const req = await contributions.requestCorrection(owner, c.id, 'Not a real contribution, reverted', {
      action: 'revoke',
    });
    await contributions.decideCorrection(owner, req.id, true, 'Reverted upstream');
    expect((await h.prisma.contribution.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('REVOKED');
    const appeal = await contributions.requestCorrection(dev, c.id, 'It was merged and still in main', {
      action: 'restore',
    });
    expect(appeal.kind).toBe('APPEAL');
    await expect(contributions.decideCorrection(dev, appeal.id, true, 'self')).rejects.toMatchObject({
      code: 'correction.not_found',
    });
    await contributions.decideCorrection(owner, appeal.id, true, 'Confirmed still in main');
    expect((await h.prisma.contribution.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('VERIFIED');
  });

  it('recommends open tasks that match the profile, with an explanation', async () => {
    const t = await tasks.create(owner, projectId, {
      title: 'Translate the README',
      skills: ['translation'],
    });
    const recs = await createTaskDiscoveryService({ uow: h.uow }).recommended(dev);
    const m = recs.find((x) => x.task.id === t.id)!;
    expect(m.explanation).toContain('Translation and localization');
  });
});
