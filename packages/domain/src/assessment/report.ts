import { CURRENT_STANDARD } from '@pipeline/dpg-standard';
import type { AssessmentService } from './assessment.service';

type Dashboard = Awaited<ReturnType<AssessmentService['dashboard']>>;

const STATUS: Record<string, string> = {
  MET: 'In place',
  PARTIAL: 'Partly in place',
  NOT_MET: 'Missing',
  HUMAN_VERIFICATION_REQUIRED: 'Needs a person to check',
  NOT_ASSESSED: 'Not checked',
};
const ruleLabel = new Map(CURRENT_STANDARD.rules.map((r) => [r.id, r.evidence.join('; ')]));
// Indicator 9 holds 9a to 9c.
const top = (indicator: string) => (indicator.startsWith('9') ? '9' : indicator);

/**
 * A readable report of the current run (#97), built from its stored results each time it is asked for,
 * so it always matches the checks page, overrides included. `areaName` names a top-level area.
 */
export function assessmentReport(d: Dashboard, areaName: (id: string) => string) {
  const run = d.current;
  const title = `# ${d.project.name}: ${d.dpg ? 'digital public good readiness' : 'product checks'}`;
  if (!run || run.status !== 'COMPLETED') return `${title}\n\nNo completed check yet.\n`;
  const checked = run.rules.filter((r) => r.applicability === 'APPLICABLE');
  const lines = [
    title,
    '',
    `Checked ${run.completedAt?.toISOString().slice(0, 16).replace('T', ' ')} UTC against DPG Standard ${run.standardVersion}${run.commitSha ? `, commit ${run.commitSha.slice(0, 7)}` : ''}.`,
    '',
    d.dpg
      ? `Readiness: ${run.readiness ?? 0}%, ${run.metCount ?? 0} of 9 indicators met.`
      : `${checked.filter((r) => r.status === 'MET').length} of ${checked.length} checks in place.`,
    '',
    'This is Raydr’s own estimate, not a certification.',
  ];
  const areas = [...new Set(run.rules.map((r) => top(r.indicator)))].sort((a, b) => Number(a) - Number(b));
  for (const area of areas) {
    lines.push('', `## ${areaName(area)}`);
    for (const r of run.rules.filter((x) => top(x.indicator) === area)) {
      lines.push('', `### ${ruleLabel.get(r.ruleId) ?? r.ruleId}`, '');
      if (r.applicability !== 'APPLICABLE') {
        lines.push(`Does not apply${r.applicabilityRationale ? `: ${r.applicabilityRationale}` : '.'}`);
        continue;
      }
      lines.push(`Status: ${STATUS[r.status] ?? r.status}${r.overrideId ? ' (set by a reviewer)' : ''}`);
      if (r.findings) lines.push('', r.findings);
      if (r.gaps.length) lines.push('', 'Gaps:', ...r.gaps.map((g) => `- ${g}`));
      if (r.recommendedActions.length)
        lines.push('', 'What to do:', ...r.recommendedActions.map((a) => `- ${a}`));
      const evidence = r.evidence.map(({ evidence: e }) =>
        e.path
          ? `- ${e.path}${e.lineStart ? `:${e.lineStart}${e.lineEnd && e.lineEnd !== e.lineStart ? `-${e.lineEnd}` : ''}` : ''}${e.commitSha ? ` at ${e.commitSha.slice(0, 7)}` : ''}`
          : `- ${e.ref}`,
      );
      if (evidence.length) lines.push('', 'Evidence:', ...evidence);
    }
  }
  return `${lines.join('\n')}\n`;
}
