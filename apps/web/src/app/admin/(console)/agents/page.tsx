import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';
import { currentActor } from '@/server/actor';
import { getContainer } from '@/server/container';
import { AdminPage, Empty, guarded, Panel, Pill, STEP_UP, StepUpPage, tbl } from '../ui';

/** Every registered agent (packages/agents registry), so idle ones still show. */
const AGENTS = [
  'compliance-eligibility',
  'compliance-assessment',
  'engineering-guidance',
  'business-roadmap',
  'application-drafter',
  'project-assistant',
  'community-matching',
  'funding-milestones',
  'funding-evidence-review',
  'summarizer',
] as const;
const STATUSES = ['succeeded', 'failed'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AgentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const t = await getTranslations('AdminAgents');
  const title = (await getTranslations('AdminShell'))('agents');
  const format = await getFormatter();
  const raw = await searchParams;
  const before = raw.before ? new Date(raw.before) : undefined;
  const filter = {
    agentName: (AGENTS as readonly string[]).includes(raw.agent ?? '') ? raw.agent : undefined,
    status: (STATUSES as readonly string[]).includes(raw.status ?? '') ? raw.status : undefined,
    projectId: UUID.test(raw.project ?? '') ? raw.project : undefined,
    before: before && !Number.isNaN(before.getTime()) ? before : undefined,
  };
  const d = await guarded(async () =>
    getContainer().services.jobMonitor.agents(await currentActor(), filter),
  );
  if (d === STEP_UP) return <StepUpPage title={title} lede={t('lede')} />;
  const stats = new Map(d.agents.map((a) => [a.name, a]));
  const names = [
    ...AGENTS,
    ...d.agents.map((a) => a.name).filter((n) => !(AGENTS as readonly string[]).includes(n)),
  ];
  const label = (n: string) => (t.has(`agent.${n}.name`) ? t(`agent.${n}.name`) : n);
  const seconds = (ms: number) => format.number(ms / 1000, { maximumFractionDigits: 1 });

  return (
    <AdminPage title={title} lede={t('lede')}>
      <Panel id="agents-h" title={t('agentsTitle', { days: d.windowDays })}>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-labelledby="agents-h">
          <table className={`${tbl.table} min-w-[52rem]`}>
            <thead className={tbl.head}>
              <tr className={`${tbl.headRow} border-t`}>
                <th scope="col" className={tbl.th}>
                  {t('agentCol')}
                </th>
                <th scope="col" className={`${tbl.th} text-right`}>
                  {t('runs')}
                </th>
                <th scope="col" className={`${tbl.th} text-right`}>
                  {t('failed')}
                </th>
                <th scope="col" className={`${tbl.th} text-right`}>
                  {t('tokens')}
                </th>
                <th scope="col" className={`${tbl.th} text-right`}>
                  {t('avgTime')}
                </th>
                <th scope="col" className={`${tbl.th} text-right`}>
                  {t('lastRun')}
                </th>
              </tr>
            </thead>
            <tbody className={tbl.body}>
              {names.map((n) => {
                const a = stats.get(n);
                const rate = a?.runs ? a.failed / a.runs : 0;
                return (
                  <tr key={n} className={tbl.row}>
                    <td className={tbl.td}>
                      <Link href={`?agent=${n}`} className="font-medium hover:underline">
                        {label(n)}
                      </Link>
                      {t.has(`agent.${n}.purpose`) && (
                        <p className="mt-0.5 max-w-[48ch] text-xs text-muted-foreground">
                          {t(`agent.${n}.purpose`)}
                        </p>
                      )}
                    </td>
                    <td className={`${tbl.td} text-right`} data-num>
                      {format.number(a?.runs ?? 0)}
                    </td>
                    <td className={`${tbl.td} text-right`}>
                      {a?.failed ? (
                        <Pill tone={rate >= 0.25 ? 'danger' : 'amber'}>
                          {format.number(a.failed)} · {format.number(rate, { style: 'percent' })}
                        </Pill>
                      ) : (
                        <span className="text-muted-foreground">0</span>
                      )}
                    </td>
                    <td className={`${tbl.td} text-right`} data-num>
                      {format.number(a?.tokens ?? 0)}
                    </td>
                    <td className={`${tbl.td} text-right text-muted-foreground`} data-num>
                      {a ? t('seconds', { s: seconds(a.avgLatencyMs) }) : ''}
                    </td>
                    <td className={`${tbl.td} text-right whitespace-nowrap text-muted-foreground`}>
                      {a?.lastRunAt ? format.relativeTime(a.lastRunAt) : t('never')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <section aria-labelledby="runs-h" className="space-y-4">
        <h2 id="runs-h" className="max-w-none text-lg">
          {t('runsTitle')}
        </h2>
        <form className="grid gap-3 rounded-card border border-border bg-card p-4 sm:grid-cols-2 xl:grid-cols-[repeat(3,minmax(0,1fr))_auto] xl:items-end">
          <label className="flex flex-col gap-2 text-sm font-medium">
            {t('agentCol')}
            <select name="agent" defaultValue={filter.agentName ?? ''} className="field w-full font-normal">
              <option value="">{t('all')}</option>
              {names.map((n) => (
                <option key={n} value={n}>
                  {label(n)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2 text-sm font-medium">
            {t('status')}
            <select name="status" defaultValue={filter.status ?? ''} className="field w-full font-normal">
              <option value="">{t('all')}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`statusName.${s}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2 text-sm font-medium">
            {t('projectId')}
            <input
              name="project"
              defaultValue={filter.projectId ?? ''}
              className="field w-full font-normal"
            />
          </label>
          <Button type="submit">{t('apply')}</Button>
        </form>

        {d.runs.length === 0 ? (
          <Empty>{t('empty')}</Empty>
        ) : (
          <Panel>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-labelledby="runs-h">
              <table className={`${tbl.table} min-w-[64rem]`}>
                <thead className={tbl.head}>
                  <tr className={tbl.headRow}>
                    <th scope="col" className={`${tbl.th} pt-4`}>
                      {t('when')}
                    </th>
                    <th scope="col" className={`${tbl.th} pt-4`}>
                      {t('agentCol')}
                    </th>
                    <th scope="col" className={`${tbl.th} pt-4`}>
                      {t('project')}
                    </th>
                    <th scope="col" className={`${tbl.th} pt-4`}>
                      {t('status')}
                    </th>
                    <th scope="col" className={`${tbl.th} pt-4`}>
                      {t('model')}
                    </th>
                    <th scope="col" className={`${tbl.th} pt-4 text-right`}>
                      {t('tokens')}
                    </th>
                    <th scope="col" className={`${tbl.th} pt-4 text-right`}>
                      {t('time')}
                    </th>
                  </tr>
                </thead>
                <tbody className={tbl.body}>
                  {d.runs.map((r) => (
                    <tr key={r.id} className={tbl.row}>
                      <td className={`${tbl.td} whitespace-nowrap text-muted-foreground`}>
                        {format.dateTime(r.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}
                      </td>
                      <td className={tbl.td}>
                        <span className="block whitespace-nowrap">{label(r.agentName)}</span>
                        <code className="text-xs text-muted-foreground">{r.trigger}</code>
                      </td>
                      <td className={`${tbl.td} max-w-[16rem]`}>
                        {r.projectId ? (
                          <Link href={`/admin/admissions/${r.projectId}`} className="hover:underline">
                            {r.project ?? t('deleted')}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">{t('platform')}</span>
                        )}
                      </td>
                      <td className={`${tbl.td} max-w-[24rem]`}>
                        <Pill tone={r.status === 'failed' ? 'danger' : 'neutral'}>
                          {t.has(`statusName.${r.status}`) ? t(`statusName.${r.status}`) : r.status}
                        </Pill>
                        {r.error && (
                          <details className="mt-2 text-xs text-muted-foreground">
                            <summary className="cursor-pointer hover:text-foreground">{t('error')}</summary>
                            <p className="mt-1 font-mono break-words whitespace-pre-wrap">
                              {r.error.slice(0, 600)}
                            </p>
                          </details>
                        )}
                      </td>
                      <td className={tbl.td}>
                        <code className="text-xs">
                          {r.provider}/{r.model}
                        </code>
                      </td>
                      <td className={`${tbl.td} text-right`} data-num>
                        {format.number(r.tokens)}
                      </td>
                      <td className={`${tbl.td} text-right whitespace-nowrap text-muted-foreground`} data-num>
                        {t('seconds', { s: seconds(r.latencyMs) })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
        {d.nextBefore && (
          <Link
            className="inline-flex text-sm underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
            href={`?${new URLSearchParams({ ...raw, before: d.nextBefore.toISOString() })}`}
          >
            {t('older')}
          </Link>
        )}
      </section>
    </AdminPage>
  );
}
