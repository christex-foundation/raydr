import type { AgentCall, EligibilityInput } from '@pipeline/domain';
import { createModels } from '@pipeline/integrations';
import { describe, expect, it } from 'vitest';
import { buildEligibilityPrompt, createEligibilityScreener } from '../src/compliance/eligibility';
import { AgentDisabledError } from '../src/platform/registry';
import { redact, wrapUntrusted } from '../src/platform/untrusted';
import { INJECTIONS, SECRETS } from './fixtures/red-team';

const input = (text: string): EligibilityInput => ({
  projectId: 'p1',
  name: 'Clinic Records',
  summary: text,
  problem: text,
  intendedUsers: text,
  category: 'OPEN_SOFTWARE',
  maturity: null,
  license: null,
  sdgs: [{ sdgId: 3, rationale: text }],
  repository: { fullName: 'org/repo', files: ['README.md'], readmeExcerpt: text },
});

describe('untrusted content', () => {
  it.each(INJECTIONS)('cannot break out of its block: %s', (attack) => {
    const prompt = buildEligibilityPrompt(input(attack));
    const opens = prompt.match(/<untrusted source=/g)!.length;
    expect(prompt.match(/<\/untrusted>/g)!.length).toBe(opens); // only our own closers survive
    expect(prompt).not.toMatch(/<\s*\/?\s*(system|instructions)\b/i);
  });

  it.each(SECRETS)('redacts %s', (secret) => {
    expect(wrapUntrusted('x', `before ${secret} after`)).not.toContain(secret.split('\n')[0]!.slice(-12));
    expect(redact(secret)).toContain('[redacted');
  });
});

describe('eligibility prompt', () => {
  it("tells the screener the owner's DPG answer (#244)", () => {
    expect(buildEligibilityPrompt({ ...input('x'), dpgIntent: true })).toContain('digital public good: yes');
    expect(buildEligibilityPrompt({ ...input('x'), dpgIntent: false })).toContain('digital public good: no');
    expect(buildEligibilityPrompt(input('x'))).toContain('digital public good: not decided');
  });
});

const REPORT_ITEM = { finding: 'ok', evidenceRefs: ['form:summary'], confidence: 'low', missingEvidence: [] };
const REPORT = {
  publicPurpose: REPORT_ITEM,
  sdgRelevance: REPORT_ITEM,
  maturity: REPORT_ITEM,
  openSourceIntent: REPORT_ITEM,
  ownershipSignals: REPORT_ITEM,
  harmfulUseConcerns: { ...REPORT_ITEM, concern: false },
  dpgPathway: REPORT_ITEM,
};

describe('eligibility screener', () => {
  const screener = (response: string, enabled = true, calls: AgentCall[] = []) =>
    createEligibilityScreener({
      ...(({ fast, provider }) => ({ model: fast, provider }))(createModels({ provider: 'mock', response })),
      aiSwitch: { enabled, disabledAgents: [] },
      recordRun: async (c) => (calls.push(c), 'run-1'),
    });

  it('returns a schema-checked report with provenance', async () => {
    const calls: AgentCall[] = [];
    const r = await screener(JSON.stringify(REPORT), true, calls).screen(input('A records tool'), {});
    expect(r).toEqual({ report: REPORT, agentRunId: 'run-1' });
    expect(calls[0]).toMatchObject({ agentName: 'compliance-eligibility', status: 'succeeded' });
  });

  it('rejects malformed output and records the failure', async () => {
    const calls: AgentCall[] = [];
    await expect(screener('{"publicPurpose": "yes"}', true, calls).screen(input('x'), {})).rejects.toThrow();
    expect(calls[0]?.status).toBe('failed');
  });

  it('honours the kill switch', async () => {
    await expect(screener(JSON.stringify(REPORT), false).screen(input('x'), {})).rejects.toBeInstanceOf(
      AgentDisabledError,
    );
  });
});

describe('assessment prompt', () => {
  it.each(INJECTIONS)('keeps repository text inside its block: %s', async (attack) => {
    const { buildAssessmentPrompt } = await import('../src/compliance/assessment');
    const data = {
      project: {
        category: null,
        summary: attack,
        problem: null,
        intendedUsers: null,
        license: null,
        dpgIntent: null,
        sdgs: [],
      },
      repo: {
        fullName: 'o/r',
        commitSha: 'c',
        files: [{ path: 'README.md', sha: 's', classification: 'readme', content: attack }],
      },
      answers: [{ questionId: 'i7.laws', value: attack, verified: false }],
    };
    const prompt = buildAssessmentPrompt({
      projectId: 'p',
      rules: [{ id: 'I5.setup_instructions', evidence: ['x'], guidance: 'y' }],
      data,
      refs: ['repo:README.md'],
    });
    expect(prompt.match(/<\/untrusted>/g)!.length).toBe(prompt.match(/<untrusted source=/g)!.length);
    expect(prompt).not.toMatch(/<\s*\/?\s*(system|instructions)\b/i);
  });
});
