import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createAdmissionService,
  createProjectService,
  OWNER_ATTESTATION,
  type Actor,
  type EligibilityReport,
  type EligibilityScreener,
} from '../src';
import { startHarness, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
  await h.prisma.sdg.createMany({
    data: [3, 4, 9].map((id) => ({ id, code: `SDG${id}`, title: `Goal ${id}` })),
  });
});
afterAll(() => h?.stop());

const item = {
  finding: 'ok',
  evidenceRefs: ['form:summary'],
  confidence: 'medium' as const,
  missingEvidence: [],
};
const report: EligibilityReport = {
  publicPurpose: item,
  sdgRelevance: item,
  maturity: item,
  openSourceIntent: item,
  ownershipSignals: item,
  harmfulUseConcerns: { ...item, concern: false },
  dpgPathway: item,
};
const okScreener: EligibilityScreener = { screen: async () => ({ report }) };
const brokenScreener: EligibilityScreener = {
  screen: async () => {
    throw new Error('model timeout');
  },
};

const projects = () => createProjectService({ ...h, appUrl: 'http://app.test' });
const admission = (screener?: EligibilityScreener) => createAdmissionService({ ...h, screener });
const elevated = (a: Actor & { kind: 'user' }): Actor => ({
  ...a,
  elevatedUntil: new Date(h.clock.now().getTime() + 600_000),
});

async function readyProject(owner: Actor & { kind: 'user' }, name: string) {
  const p = await projects().createDraft(owner, { name });
  const updated = await projects().updateDraft(owner, p.id, p.revision, {
    summary: 'Open tool for clinics',
    problem: 'Paper records get lost',
    category: 'OPEN_SOFTWARE',
    sdgs: [{ sdgId: 3, rationale: 'Better health records' }],
  });
  await projects().attest(owner, p.id, OWNER_ATTESTATION.version);
  return updated;
}

describe('projects', () => {
  it('drafts are visible only to members and admins with a live access grant', async () => {
    const owner = await h.user('p-owner@example.org');
    const stranger = await h.user('p-stranger@example.org');
    const admin = await h.user('p-admin@example.org', ['ADMIN']);
    const p = await projects().createDraft(owner, { name: 'Clinic Records' });
    expect((await projects().getForOwner(owner, p.id)).state).toBe('DRAFT');
    await expect(projects().getForOwner(stranger, p.id)).rejects.toThrow('project.not_found');
    await expect(projects().getForOwner({ kind: 'anonymous' }, p.id)).rejects.toThrow('project.not_found');
    await expect(projects().getForOwner(elevated(admin), p.id)).rejects.toThrow('auth.access_grant_required');
    await h.prisma.adminAccessGrant.create({
      data: {
        adminUserId: admin.userId,
        targetType: 'project',
        targetId: p.id,
        reason: 'support ticket 42',
        expiresAt: new Date(h.clock.now().getTime() + 600_000),
      },
    });
    expect((await projects().getForOwner(elevated(admin), p.id)).id).toBe(p.id);
  });

  it('rejects stale revisions and unknown SDGs', async () => {
    const owner = await h.user('p-rev@example.org');
    const p = await projects().createDraft(owner, { name: 'Revisions' });
    await projects().updateDraft(owner, p.id, p.revision, { summary: 'first' });
    await expect(projects().updateDraft(owner, p.id, p.revision, { summary: 'stale' })).rejects.toThrow(
      'project.revision_conflict',
    );
    await expect(
      projects().updateDraft(owner, p.id, p.revision + 1, { sdgs: [{ sdgId: 99 }] }),
    ).rejects.toThrow('project.unknown_sdg');
  });

  it('collaborators cannot edit; maintainers can', async () => {
    const owner = await h.user('p-o2@example.org');
    const collab = await h.user('p-c2@example.org');
    const maint = await h.user('p-m2@example.org');
    const p = await projects().createDraft(owner, { name: 'Team Project' });
    await h.prisma.projectMembership.createMany({
      data: [
        { projectId: p.id, userId: collab.userId, role: 'COLLABORATOR' },
        { projectId: p.id, userId: maint.userId, role: 'MAINTAINER' },
      ],
    });
    await expect(projects().updateDraft(collab, p.id, p.revision, { summary: 'x' })).rejects.toThrow(
      'project.not_found',
    );
    await projects().updateDraft(maint, p.id, p.revision, { summary: 'by maintainer' });
  });
});

describe('admission', () => {
  it('requires a complete form and the current attestation before submitting', async () => {
    const owner = await h.user('a-incomplete@example.org');
    const p = await projects().createDraft(owner, { name: 'Incomplete' });
    await expect(admission().submit(owner, p.id)).rejects.toThrow('project.incomplete');
    await projects().updateDraft(owner, p.id, p.revision, {
      summary: 's',
      problem: 'p',
      category: 'OPEN_DATA',
      sdgs: [{ sdgId: 4 }],
    });
    await expect(admission().submit(owner, p.id)).rejects.toThrow('project.attestation_required');
  });

  it('needs at least one SDG only when the company plans to apply as a digital public good', async () => {
    const owner = await h.user('a-dpg-sdg@example.org');
    const p = await projects().createDraft(owner, { name: 'DPG hopeful' });
    const d = await projects().updateDraft(owner, p.id, p.revision, {
      summary: 's',
      problem: 'p',
      category: 'OPEN_DATA',
      dpgIntent: true,
    });
    await projects().attest(owner, p.id, OWNER_ATTESTATION.version);
    await expect(admission().submit(owner, p.id)).rejects.toThrow('project.incomplete');
    await projects().updateDraft(owner, p.id, d.revision, { sdgs: [{ sdgId: 4 }] });
    await expect(admission().submit(owner, p.id)).resolves.toEqual({ state: 'SUBMITTED' });
  });

  it('accepts an idea with no SDGs and nothing built, and shows reviewers its stage (#180)', async () => {
    const owner = await h.user('a-idea@example.org');
    const admin = await h.user('a-idea-admin@example.org', ['ADMIN']);
    const p = await projects().createDraft(owner, { name: 'Just an idea' });
    await projects().updateDraft(owner, p.id, p.revision, {
      summary: 'A delivery service for market traders',
      problem: 'Traders lose a day each week fetching stock',
      category: 'NOT_BUILT',
      maturity: 'IDEA',
    });
    await projects().attest(owner, p.id, OWNER_ATTESTATION.version);
    await expect(admission().submit(owner, p.id)).resolves.toEqual({ state: 'SUBMITTED' });
    const detail = await admission().reviewDetail(elevated(admin), p.id);
    expect(detail.stage).toEqual({ stage: 'IDEA', source: 'maturity' });
  });

  it('submit → screening → review → approve, with outbox and history', async () => {
    const owner = await h.user('a-owner@example.org');
    const admin = await h.user('a-admin@example.org', ['ADMIN']);
    const p = await readyProject(owner, 'Approved Project');
    await admission().submit(owner, p.id);
    expect(
      await h.prisma.outboxEvent.count({ where: { type: 'project.submitted', aggregateId: p.id } }),
    ).toBe(1);

    expect(await admission(okScreener).processScreening(p.id)).toBe('screened');
    expect(await admission(okScreener).processScreening(p.id)).toBe('skipped'); // redelivery
    expect((await h.prisma.project.findUniqueOrThrow({ where: { id: p.id } })).state).toBe('UNDER_REVIEW');

    await expect(admission().decide(admin, p.id, 'APPROVE', undefined)).rejects.toThrow(
      'auth.step_up_required',
    );
    await expect(admission().decide(owner, p.id, 'APPROVE', undefined)).rejects.toThrow(
      'admission.decide.forbidden',
    );
    await admission().decide(elevated(admin), p.id, 'APPROVE', undefined);
    const saved = await h.prisma.project.findUniqueOrThrow({ where: { id: p.id } });
    expect(saved.state).toBe('APPROVED');
    expect(saved.approvedAt).not.toBeNull();
    expect(await h.prisma.outboxEvent.count({ where: { type: 'project.approved', aggregateId: p.id } })).toBe(
      1,
    );
    expect((await admission().history(owner, p.id)).reviews).toEqual([
      expect.objectContaining({ decision: 'APPROVE' }),
    ]);
  });

  it('a screening failure still reaches review, flagged unavailable, never rejected', async () => {
    const owner = await h.user('a-broken@example.org');
    const p = await readyProject(owner, 'Screening Down');
    await admission().submit(owner, p.id);
    expect(await admission(brokenScreener).processScreening(p.id)).toBe('unavailable');
    expect((await h.prisma.project.findUniqueOrThrow({ where: { id: p.id } })).state).toBe('UNDER_REVIEW');
    const rep = await h.prisma.screeningReport.findFirstOrThrow({ where: { projectId: p.id } });
    expect(rep).toMatchObject({ status: 'UNAVAILABLE', error: 'model timeout' });
  });

  it('request changes → resubmit keeps the full review history; rationale is required', async () => {
    const owner = await h.user('a-changes@example.org');
    const admin = elevated(await h.user('a-admin2@example.org', ['ADMIN']));
    const p = await readyProject(owner, 'Needs Work');
    await admission().submit(owner, p.id);
    await admission(okScreener).processScreening(p.id);
    await expect(admission().decide(admin, p.id, 'REQUEST_CHANGES', 'no')).rejects.toThrow(
      'admission.rationale_required',
    );
    await admission().decide(admin, p.id, 'REQUEST_CHANGES', 'Please describe the intended users.');
    const fresh = await h.prisma.project.findUniqueOrThrow({ where: { id: p.id } });
    await projects().updateDraft(owner, p.id, fresh.revision, { intendedUsers: 'Rural clinics' });
    await admission().submit(owner, p.id);
    await admission(okScreener).processScreening(p.id);
    await admission().decide(admin, p.id, 'REJECT', 'Out of scope for Pipeline at this time.');
    const history = await admission().history(owner, p.id);
    expect(history.reviews.map((r) => r.decision)).toEqual(['REQUEST_CHANGES', 'REJECT']);
    await expect(admission().submit(owner, p.id)).rejects.toMatchObject({
      code: 'project.invalid_transition',
    });
  });

  it('moderation suspends and reinstates approved projects with a reason', async () => {
    const owner = await h.user('a-mod@example.org');
    const admin = elevated(await h.user('a-admin3@example.org', ['ADMIN']));
    const p = await readyProject(owner, 'Moderated');
    await admission().submit(owner, p.id);
    await admission(okScreener).processScreening(p.id);
    await admission().decide(admin, p.id, 'APPROVE', undefined);
    await expect(admission().moderate(admin, p.id, 'SUSPENDED', 'bad')).rejects.toThrow(
      'moderation.reason_required',
    );
    await admission().moderate(admin, p.id, 'SUSPENDED', 'Reported for spam links in profile');
    await admission().moderate(admin, p.id, 'APPROVED', 'Spam links removed by the owner');
    expect(await h.prisma.auditEvent.count({ where: { targetId: p.id, action: 'project.moderate' } })).toBe(
      2,
    );
  });
});
