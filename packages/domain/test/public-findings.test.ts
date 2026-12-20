import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPublicDiscoveryService } from '../src';
import { startHarness, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(() => h?.stop());

const rule = (ruleId: string, indicator: string, ruleType: string, gaps: string[]) => ({
  ruleId,
  indicator,
  ruleType,
  mandatory: true,
  status: 'NOT_MET' as const,
  gaps,
  recommendedActions: [`Fix ${ruleId}`],
  evidenceFingerprint: ruleId,
});

async function company(slug: string, dpgIntent: boolean, queued = false) {
  const owner = await h.user(`${slug}@example.org`);
  const p = await h.prisma.project.create({
    data: {
      slug,
      name: slug,
      state: 'APPROVED',
      visibility: 'PUBLIC',
      dpgIntent,
      ownerUserId: (owner as { userId: string }).userId,
    },
  });
  await h.prisma.assessmentRun.create({
    data: {
      projectId: p.id,
      standardVersion: '1.1.7',
      assessorVersion: 'test',
      trigger: 'MANUAL',
      status: 'COMPLETED',
      isCurrent: true,
      readiness: 40,
      metCount: 4,
      completedAt: h.clock.now(),
      indicators: { create: [{ indicator: '5', status: 'NOT_MET' }] },
      rules: {
        create: [
          rule('I5.readme_present', '5', 'deterministic', ['A README in the repository root']),
          rule('I8.no_secret_files', '8', 'deterministic', ['.env committed']),
          rule('I8.locked_versions', '8', 'deterministic', ['No lockfile']),
          rule('I3.owner_declared', '3', 'human_attestation', ['Owner answer']),
        ],
      },
    },
  });
  if (queued)
    await h.prisma.assessmentRun.create({
      data: { projectId: p.id, standardVersion: '1.1.7', assessorVersion: 'test', trigger: 'MANUAL' },
    });
}

describe('public findings (#90, #91)', () => {
  it('shows what is missing per check, but never secrets, owner answers or Raydr’s own checks', async () => {
    await company('findings-dpg', true, true);
    const p = await createPublicDiscoveryService({ uow: h.uow, clock: h.clock }).getBySlug('findings-dpg');
    expect(p.assessment?.findings).toEqual([
      { indicator: '5', gaps: ['A README in the repository root'], actions: ['Fix I5.readme_present'] },
    ]);
    expect(p.checking).toBe(true);
    expect(JSON.stringify(p)).not.toContain('.env');
  });

  it('shows nothing for a company not applying to the DPG Registry', async () => {
    await company('findings-closed', false, true);
    const p = await createPublicDiscoveryService({ uow: h.uow, clock: h.clock }).getBySlug('findings-closed');
    expect(p.assessment).toBeNull();
    expect(p.checking).toBe(false);
  });
});
