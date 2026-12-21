import { describe, expect, it } from 'vitest';
import { assessmentReport } from '../src';

const rule = (o: Record<string, unknown>) => ({
  ruleId: 'x',
  indicator: '5',
  applicability: 'APPLICABLE',
  applicabilityRationale: null,
  status: 'MET',
  overrideId: null,
  findings: null,
  gaps: [],
  recommendedActions: [],
  evidence: [],
  ...o,
});
const data = (dpg: boolean, rules: unknown[]) =>
  ({
    dpg,
    project: { name: 'Clinic', slug: 'clinic' },
    current: {
      status: 'COMPLETED',
      completedAt: new Date('2026-12-21T09:30:00Z'),
      standardVersion: '1.1.7',
      commitSha: 'abcdef1234',
      readiness: 40,
      metCount: 4,
      rules,
    },
  }) as never;

describe('assessment report (#97)', () => {
  it('lists each check by area with status, gaps, actions and evidence', () => {
    const md = assessmentReport(
      data(false, [
        rule({}),
        rule({
          ruleId: 'y',
          indicator: '9b',
          status: 'NOT_MET',
          gaps: ['No privacy policy'],
          recommendedActions: ['Add PRIVACY.md'],
          evidence: [
            { evidence: { path: 'README.md', lineStart: 3, lineEnd: 9, commitSha: 'abcdef1', ref: 'r' } },
          ],
        }),
        rule({ ruleId: 'z', applicability: 'NOT_APPLICABLE', applicabilityRationale: 'No user data' }),
      ]),
      (id) => `Area ${id}`,
    );
    expect(md).toContain('# Clinic: product checks');
    expect(md).toContain('1 of 2 checks in place.');
    expect(md).toContain('commit abcdef1');
    expect(md).toContain('## Area 5');
    expect(md).toContain('## Area 9');
    expect(md).toContain('Status: Missing');
    expect(md).toContain('- No privacy policy');
    expect(md).toContain('- Add PRIVACY.md');
    expect(md).toContain('- README.md:3-9 at abcdef1');
    expect(md).toContain('Does not apply: No user data');
  });

  it('shows DPG readiness when the company plans to apply, and says when nothing is checked yet', () => {
    expect(assessmentReport(data(true, [rule({})]), String)).toContain(
      'Readiness: 40%, 4 of 9 indicators met.',
    );
    expect(
      assessmentReport({ dpg: false, project: { name: 'C' }, current: null } as never, String),
    ).toContain('No completed check yet.');
  });
});
