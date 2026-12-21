import { ArrowRight, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { getFormatter, getNow, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { CountUp } from '@/components/motion';
import { Measures } from './measures';
import { loadOverview } from './overview';
import { AdminPage, guarded, Panel, SectionHead, STEP_UP, StepUpPage, tbl } from './ui';

type Overview = Awaited<ReturnType<typeof loadOverview>>;

const ATTENTION: { key: keyof Overview['attention']; href: string }[] = [
  { key: 'harmFlags', href: '/admin/admissions?f=harm' },
  { key: 'orgVerifications', href: '/admin/verifications' },
  { key: 'reports', href: '/admin/moderation' },
  { key: 'privacyRequests', href: '/admin/privacy' },
  { key: 'failedJobs', href: '/admin/jobs' },
];

export default async function AdminHome() {
  const t = await getTranslations('AdminHome');
  const tp = await getTranslations('AdminPages');
  const format = await getFormatter();
  const o = await guarded(loadOverview);
  if (o === STEP_UP) return <StepUpPage title={t('title')} lede={t('lede')} />;
  const { stats } = o;
  const money = stats.committed.map((c) =>
    // shortcut: assumes 2-decimal minor units (true for USD, EUR, SLE); use Intl's currency digits if JPY-style funders arrive.
    format.number(Number(c.totalMinor) / 100, {
      style: 'currency',
      currency: c.currency,
      maximumFractionDigits: 0,
    }),
  );
  const agreements = stats.committed.reduce((a, c) => a + c.count, 0);
  // Reviews first, then every other queue; anything with work in it moves ahead of the clear ones.
  const decide = [
    { key: 'inReview', n: stats.inReview, href: '/admin/admissions', label: t('inReview') },
    ...ATTENTION.map(({ key, href }) => ({ key, n: o.attention[key], href, label: t(`att.${key}`) })),
  ].sort((a, b) => Number(!a.n) - Number(!b.n));
  const open = decide.filter((d) => d.n).length;

  return (
    <AdminPage
      title={t('title')}
      lede={t('lede')}
      meta={
        <p className="text-sm text-muted-foreground">
          {format.dateTime(await getNow(), { dateStyle: 'full' })}
        </p>
      }
    >
      <section aria-labelledby="decide-h" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <SectionHead id="decide-h" title={tp('decideNow')} count={open} />
          {open === 0 && <p className="text-sm text-muted-foreground">{tp('decideNowClear')}</p>}
        </div>
        <ul className="grid gap-px overflow-hidden rounded-card border border-border bg-border sm:grid-cols-2 xl:grid-cols-3">
          {decide.map((d) => (
            <li key={d.key} className="bg-card">
              <Link
                href={d.href}
                className="group flex h-full items-center gap-4 px-5 py-4 transition-colors hover:bg-secondary/50"
              >
                <span
                  data-num
                  className={`w-10 shrink-0 font-display text-2xl ${d.n ? 'text-foreground' : 'text-muted-foreground'}`}
                >
                  {d.n}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm ${d.n ? 'font-medium' : 'text-muted-foreground'}`}>
                    {d.label}
                  </span>
                  {d.key === 'inReview' && (
                    <span className="block text-xs text-muted-foreground">
                      {t('submittedThisWeek', { n: stats.submittedThisWeek })}
                    </span>
                  )}
                  {!d.n && d.key !== 'inReview' && (
                    <span className="block text-xs text-muted-foreground">{t('attentionClear')}</span>
                  )}
                </span>
                {!!d.n && <span aria-hidden className="size-2 shrink-0 rounded-full bg-signal" />}
                <ArrowRight
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground transition-transform duration-(--dur-micro) group-hover:translate-x-0.5"
                />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel title={t('queue')} id="queue-h" more={{ href: '/admin/admissions', label: t('queueAll') }}>
          {o.queue.length === 0 ? (
            <p className="border-t border-border px-5 py-5 text-sm text-muted-foreground">
              {t('queueEmpty')}
            </p>
          ) : (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t('queue')}>
              <table className={`${tbl.table} min-w-[36rem]`}>
                <thead className={tbl.head}>
                  <tr className={`${tbl.headRow} border-t`}>
                    <th scope="col" className={tbl.th}>
                      {t('colProject')}
                    </th>
                    <th scope="col" className={tbl.th}>
                      {t('colOrg')}
                    </th>
                    <th scope="col" className={tbl.th}>
                      {t('colSubmitted')}
                    </th>
                    <th scope="col" className={tbl.th}>
                      {t('colState')}
                    </th>
                  </tr>
                </thead>
                <tbody className={tbl.body}>
                  {o.queue.map((p) => (
                    <tr key={p.id} className={tbl.row}>
                      <td className={tbl.td}>
                        <Link
                          href={`/admin/admissions/${p.id}`}
                          className="font-medium hover:text-signal-text"
                        >
                          {p.name}
                        </Link>
                        {p.harm && (
                          <span className="mt-1 flex items-center gap-1 text-xs text-destructive">
                            <TriangleAlert aria-hidden className="size-3.5" />
                            {t('harm')}
                          </span>
                        )}
                      </td>
                      <td className={`${tbl.td} text-muted-foreground`}>{p.org ?? t('noOrg')}</td>
                      <td className={`${tbl.td} whitespace-nowrap text-muted-foreground`}>
                        {p.submittedAt ? format.relativeTime(p.submittedAt) : t('notSubmitted')}
                      </td>
                      <td className={tbl.td}>
                        <StagePill state={p.state} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <section aria-label={t('stats')} className="rounded-card border border-border bg-card">
          <dl className="divide-y divide-border">
            <Figure
              label={t('live')}
              value={<CountUp value={stats.live} />}
              note={t('approvedThisMonth', { n: stats.approvedThisMonth })}
            />
            <Figure
              label={t('contributors')}
              value={<CountUp value={stats.contributors} />}
              note={t('activeContributors', { n: stats.activeContributors })}
            />
            <Figure
              label={t('funding')}
              title={t('fundingNote')}
              value={
                money.length ? (
                  <span data-num>{money.join(', ')}</span>
                ) : (
                  <span className="font-sans text-base text-muted-foreground">{t('fundingNone')}</span>
                )
              }
              note={
                agreements
                  ? `${t('fundingAgreements', { n: agreements })}, ${t('inDiscussion', { n: stats.inDiscussion }).toLowerCase()}`
                  : t('inDiscussion', { n: stats.inDiscussion })
              }
            />
          </dl>
        </section>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel title={t('activity')} id="act-h" more={{ href: '/admin/audit', label: t('activityAll') }}>
          {o.recent.length === 0 ? (
            <p className="border-t border-border px-5 py-5 text-sm text-muted-foreground">
              {t('activityEmpty')}
            </p>
          ) : (
            <ol className="divide-y divide-border border-t border-border">
              {o.recent.map((r) => (
                <li key={r.id} className="flex items-baseline gap-4 px-5 py-2.5 text-sm">
                  <span className="w-24 shrink-0 text-xs text-muted-foreground">
                    {format.relativeTime(r.createdAt)}
                  </span>
                  <p className="min-w-0 flex-1">
                    <span className="font-medium">
                      {r.actor ?? (r.actorKind === 'USER' ? t('someone') : t('system'))}
                    </span>{' '}
                    {t.has(`actions.${r.action.replaceAll('.', '_')}`) ? (
                      <span className="text-muted-foreground">
                        {t(`actions.${r.action.replaceAll('.', '_')}`)}
                      </span>
                    ) : (
                      <code className="text-xs text-muted-foreground">{r.action}</code>
                    )}{' '}
                    {r.target && (
                      <Link href={`/admin/admissions/${r.targetId}`} className="hover:text-signal-text">
                        {r.target}
                      </Link>
                    )}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </Panel>

        <Panel title={t('readiness')} id="ready-h">
          <ReadinessChart r={o.readiness} />
        </Panel>
      </div>

      <Measures />
    </AdminPage>
  );
}

function Figure({
  label,
  value,
  note,
  title,
}: {
  label: string;
  value: ReactNode;
  note: string;
  title?: string;
}) {
  return (
    <div className="px-5 py-4">
      <dt className="text-sm text-muted-foreground" title={title}>
        {label}
      </dt>
      <dd className="mt-1 font-display text-2xl">{value}</dd>
      <dd className="mt-1 text-xs text-muted-foreground">{note}</dd>
    </div>
  );
}

async function StagePill({ state }: { state: string }) {
  const t = await getTranslations('Admin.state');
  const ready = state === 'UNDER_REVIEW';
  return (
    <span
      className={`inline-flex items-center rounded-control border px-1.5 py-px text-xs whitespace-nowrap ${ready ? 'border-field bg-paper-3 text-ink-2' : 'border-line text-muted-foreground'}`}
    >
      {t(state)}
    </span>
  );
}

/** Live projects by how many of the nine DPG indicators they meet. 9 of 9 is the one bar in marigold. */
async function ReadinessChart({ r }: { r: Overview['readiness'] }) {
  const t = await getTranslations('AdminHome');
  if (r.scored === 0)
    return (
      <p className="border-t border-border px-5 py-5 text-sm text-muted-foreground">{t('readinessNone')}</p>
    );
  const max = Math.max(...r.byMet, 1);
  return (
    <div className="border-t border-border px-5 py-5">
      <p className="text-sm font-medium" data-num>
        {t('readinessReady', { ready: r.ready, scored: r.scored })}
      </p>
      {r.average !== null && (
        <p className="mt-1 text-sm text-muted-foreground" data-num>
          {t('readinessAvg', { n: r.average })}
        </p>
      )}
      <ol aria-label={t('readinessAxis')} className="mt-5 grid h-28 grid-cols-10 items-end gap-1.5">
        {r.byMet.map((count, met) => (
          <li key={met} className="flex h-full flex-col justify-end">
            <span className="sr-only">{t('readinessBar', { count, met })}</span>
            <span aria-hidden className="mb-1 text-center text-[11px] text-muted-foreground" data-num>
              {count || ''}
            </span>
            <span
              aria-hidden
              className={`animate-bar block origin-bottom rounded-t-[2px] ${met === 9 ? 'bg-primary' : count ? 'bg-field' : 'bg-paper-3'}`}
              style={{
                height: `${count ? Math.max((count / max) * 86, 6) : 2}%`,
                animationDelay: `${met * 40}ms`,
              }}
            />
          </li>
        ))}
      </ol>
      <div
        aria-hidden
        className="mt-2 grid grid-cols-10 gap-1.5 text-center text-[11px] text-muted-foreground"
      >
        {r.byMet.map((_, met) => (
          <span key={met} data-num className={met === 9 ? 'text-signal-text' : ''}>
            {met}
          </span>
        ))}
      </div>
      <p aria-hidden className="mt-1 text-center text-xs text-muted-foreground">
        {t('readinessAxis')}
      </p>
    </div>
  );
}
