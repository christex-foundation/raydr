import { AuditQuery } from '@pipeline/contracts';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';
import { currentActor } from '@/server/actor';
import { getContainer } from '@/server/container';
import { AdminPage, Empty, guarded, Panel, Pill, STEP_UP, StepUpPage, tbl } from '../ui';

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const t = await getTranslations('Audit');
  const tp = await getTranslations('AdminPages');
  const format = await getFormatter();
  const raw = await searchParams;
  const parsed = AuditQuery.safeParse(Object.fromEntries(Object.entries(raw).filter(([, v]) => v)));
  const f = parsed.success ? parsed.data : {};
  const rows = await guarded(async () =>
    getContainer().services.audit.list(await currentActor(), { ...f, limit: 100 }),
  );
  if (rows === STEP_UP) return <StepUpPage title={t('title')} lede={tp('auditLede')} />;
  const last = rows.at(-1);

  return (
    <AdminPage title={t('title')} lede={tp('auditLede')}>
      <form className="grid gap-3 rounded-card border border-border bg-card p-4 sm:grid-cols-2 xl:grid-cols-[repeat(4,minmax(0,1fr))_auto] xl:items-end">
        {(['action', 'targetType', 'targetId', 'actorUserId'] as const).map((k) => (
          <label key={k} className="flex flex-col gap-2 text-sm font-medium">
            {t(`filters.${k}`)}
            <input name={k} defaultValue={raw[k] ?? ''} className="field w-full font-normal" />
          </label>
        ))}
        <Button type="submit">{t('apply')}</Button>
      </form>

      {rows.length === 0 ? (
        <Empty>{tp('auditEmpty')}</Empty>
      ) : (
        <Panel>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t('title')}>
            <table className={`${tbl.table} min-w-[64rem]`}>
              <thead className={tbl.head}>
                <tr className={tbl.headRow}>
                  <th scope="col" className={`${tbl.th} pt-4`}>
                    {t('when')}
                  </th>
                  <th scope="col" className={`${tbl.th} pt-4`}>
                    {t('actor')}
                  </th>
                  <th scope="col" className={`${tbl.th} pt-4`}>
                    {t('action')}
                  </th>
                  <th scope="col" className={`${tbl.th} pt-4`}>
                    {t('target')}
                  </th>
                  <th scope="col" className={`${tbl.th} pt-4`}>
                    {t('reason')}
                  </th>
                </tr>
              </thead>
              <tbody className={tbl.body}>
                {rows.map((r) => (
                  <tr key={r.id} className={tbl.row}>
                    <td className={`${tbl.td} whitespace-nowrap text-muted-foreground`}>
                      {format.dateTime(r.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}
                    </td>
                    <td className={tbl.td}>
                      <span className="flex flex-col items-start gap-1">
                        <Pill tone={r.actorKind === 'USER' ? 'ink' : 'neutral'}>{r.actorKind}</Pill>
                        <code className="text-xs text-muted-foreground">
                          {r.actorUserId ?? r.agentName ?? tp('none')}
                        </code>
                      </span>
                    </td>
                    <td className={`${tbl.td} pr-6 whitespace-nowrap`}>
                      <code className="text-xs">{r.action}</code>
                    </td>
                    <td className={tbl.td}>
                      <span className="flex flex-col gap-1">
                        <span className="text-xs">{r.targetType}</span>
                        <code className="text-xs text-muted-foreground">{r.targetId}</code>
                      </span>
                    </td>
                    <td className={`${tbl.td} max-w-[24rem] text-xs`}>{r.reason ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      {last && rows.length === 100 && (
        <Link
          className="inline-flex text-sm underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
          href={`?${new URLSearchParams({ ...raw, before: last.createdAt.toISOString() })}`}
        >
          {t('older')}
        </Link>
      )}
    </AdminPage>
  );
}
