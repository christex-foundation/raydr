import type { ProjectState } from '@pipeline/domain';
import { TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { buttonVariants } from '@/components/ui/button';
import { currentActor } from '@/server/actor';
import { getContainer } from '@/server/container';
import { AdminPage, Empty, guarded, Panel, Pill, STEP_UP, StatePill, StepUpPage, tbl } from '../ui';

const FILTERS: { key: string; states?: ProjectState[]; harmOnly?: boolean }[] = [
  { key: 'pending' },
  { key: 'review', states: ['UNDER_REVIEW'] },
  { key: 'harm', harmOnly: true },
  { key: 'approved', states: ['APPROVED', 'SUSPENDED'] },
];

export default async function AdmissionsPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const t = await getTranslations('Admin');
  const tp = await getTranslations('AdminPages');
  const title = (await getTranslations('AdminShell'))('admissions');
  const format = await getFormatter();
  const { f = 'pending' } = await searchParams;
  const filter = FILTERS.find((x) => x.key === f) ?? FILTERS[0]!;
  const rows = await guarded(async () =>
    getContainer().services.admission.queue(await currentActor(), filter),
  );
  if (rows === STEP_UP) return <StepUpPage title={title} lede={tp('admissionsLede')} />;

  return (
    <AdminPage title={title} lede={tp('admissionsLede')}>
      <nav aria-label={t('filters')}>
        <ul className="-mt-2 flex flex-wrap gap-x-6 border-b border-border">
          {FILTERS.map((x) => (
            <li key={x.key}>
              <Link
                href={`?f=${x.key}`}
                aria-current={x.key === filter.key ? 'page' : undefined}
                className="-mb-px block border-b-2 border-transparent py-2.5 text-sm text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:border-signal aria-[current=page]:font-medium aria-[current=page]:text-foreground"
              >
                {t(`filter.${x.key}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {rows.length === 0 ? (
        <Empty>{tp('admissionsEmpty')}</Empty>
      ) : (
        <Panel>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={title}>
            <table className={`${tbl.table} min-w-[40rem]`}>
              <thead className={tbl.head}>
                <tr className={tbl.headRow}>
                  <th scope="col" className={`${tbl.th} pt-4`}>
                    {t('colProject')}
                  </th>
                  <th scope="col" className={`${tbl.th} pt-4`}>
                    {t('colState')}
                  </th>
                  <th scope="col" className={`${tbl.th} pt-4`}>
                    {t('colScreening')}
                  </th>
                  <th scope="col" className={`${tbl.th} pt-4`}>
                    {t('colSubmitted')}
                  </th>
                  <th scope="col" className={`${tbl.th} pt-4`}>
                    <span className="sr-only">{tp('review')}</span>
                  </th>
                </tr>
              </thead>
              <tbody className={tbl.body}>
                {rows.map((p) => {
                  const s = p.screeningReports[0];
                  return (
                    <tr key={p.id} className={tbl.row}>
                      <td className={tbl.td}>
                        <Link
                          href={`/admin/admissions/${p.id}`}
                          className="font-medium hover:text-signal-text"
                        >
                          {p.name}
                        </Link>
                      </td>
                      <td className={tbl.td}>
                        <StatePill state={p.state} />
                      </td>
                      <td className={tbl.td}>
                        <span className="flex flex-wrap gap-1.5">
                          {s ? (
                            <Pill tone={s.status === 'COMPLETED' ? 'neutral' : 'amber'}>
                              {t(`screening.${s.status}`)}
                            </Pill>
                          ) : (
                            <span className="text-muted-foreground">{t('screeningPending')}</span>
                          )}
                          {s?.harmConcern && (
                            <Pill tone="danger">
                              <TriangleAlert aria-hidden className="size-3" />
                              {t('harmFlag')}
                            </Pill>
                          )}
                        </span>
                      </td>
                      <td className={`${tbl.td} whitespace-nowrap text-muted-foreground`}>
                        {p.submittedAt ? format.relativeTime(p.submittedAt) : tp('none')}
                      </td>
                      <td className={`${tbl.td} text-right`}>
                        <Link
                          href={`/admin/admissions/${p.id}`}
                          tabIndex={-1}
                          aria-hidden
                          className={buttonVariants({ variant: 'outline', size: 'sm' })}
                        >
                          {tp('review')}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </AdminPage>
  );
}
