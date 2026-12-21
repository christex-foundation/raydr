import { getFormatter, getTranslations } from 'next-intl/server';
import { currentActor } from '@/server/actor';
import { getContainer } from '@/server/container';
import { Panel } from './ui';

const STAGES = ['IDEA', 'MVP', 'FIRST_CUSTOMERS', 'PRODUCT_FIT', 'GROWTH', 'NEW_COUNTRY', 'MATURITY'];

/** Success measures (#99), below the overview: counts only, trends by month. Admin step-up is checked by the page. */
export async function Measures() {
  const actor = await currentActor();
  const [m, r] = await Promise.all([
    getContainer().services.adminOverview.measures(actor),
    getContainer().services.adminOverview.retention(actor),
  ]);
  const t = await getTranslations('AdminHome.measures');
  const tc = await getTranslations('Company');
  const format = await getFormatter();
  const of = (n: number) => t('ofProducts', { n, total: m.products });
  const part = (s: { n: number; total: number }) => (s.total ? `${Math.round((s.n / s.total) * 100)}%` : '–');
  const outOf = (s: { n: number; total: number }) => t('outOf', { n: s.n, total: s.total });
  const hours = (h: number | null) =>
    h === null ? '–' : h < 48 ? t('hours', { n: h }) : t('days', { n: Math.round(h / 24) });
  const row = (label: string, value: string | number, note?: string) => (
    <div key={label} className="flex items-baseline justify-between gap-4 px-5 py-2.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right" data-num>
        {value}
        {note && <span className="block text-xs text-muted-foreground">{note}</span>}
      </dd>
    </div>
  );
  const trend = (label: string, points: { month: string; n: number }[]) => (
    <div className="px-5 py-3 text-sm">
      <p className="text-muted-foreground">{label}</p>
      <table className="mt-2 w-full table-fixed text-center text-xs">
        <thead className="text-muted-foreground">
          <tr>
            {points.map((p) => (
              <th key={p.month} scope="col" className="font-normal">
                {format.dateTime(new Date(`${p.month}-01T00:00:00Z`), { month: 'short', timeZone: 'UTC' })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {points.map((p) => (
              <td key={p.month} className="pt-1 text-sm" data-num>
                {p.n}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <Panel title={t('contributors')} id="measures-contributors-h" className="lg:col-span-2">
        <div className="grid border-t border-border lg:grid-cols-2 lg:divide-x lg:divide-border">
          <div className="divide-y divide-border">
            {trend(t('northStar'), r.northStar)}
            <dl className="divide-y divide-border">
              {row(t('submittedIn14'), part(r.submittedIn14), outOf(r.submittedIn14))}
              {row(t('acceptedIn30'), part(r.acceptedIn30), outOf(r.acceptedIn30))}
              {row(t('day7'), part(r.day7), outOf(r.day7))}
              {row(t('day30'), part(r.day30), outOf(r.day30))}
              {row(t('repeat'), part(r.repeat), outOf(r.repeat))}
            </dl>
            <p className="px-5 py-3 text-xs text-muted-foreground">
              {r.trackingSince
                ? t('trackingSince', { date: format.dateTime(r.trackingSince, { dateStyle: 'medium' }) })
                : t('trackingNone')}
            </p>
          </div>
          <dl className="divide-y divide-border border-t border-border lg:border-t-0">
            {row(t('reviewMedian'), hours(r.reviewHours.median), t('reviewed', { n: r.reviewHours.n }))}
            {row(t('reviewP90'), hours(r.reviewHours.p90))}
            {row(t('completion'), part(r.completion), outOf(r.completion))}
            {row(t('activeProjects'), part(r.activeProjects), outOf(r.activeProjects))}
            {row(t('emailsSent'), r.email.sent)}
            {row(t('emailsBounced'), r.email.bounced)}
            {row(t('emailsComplained'), r.email.complained)}
            {row(t('emailsFailed'), r.email.failed)}
            {row(t('optedOut'), r.email.optedOut)}
          </dl>
        </div>
      </Panel>
      <Panel title={t('companies')} id="measures-companies-h">
        <dl className="divide-y divide-border border-t border-border">
          {STAGES.map((s) => row(tc(`stages.${s}`), m.stages[s] ?? 0))}
          {row(t('milestones'), m.milestonesDone, t('verified', { n: m.milestonesVerified }))}
          {row(t('withSuggestion'), m.withSuggestion)}
        </dl>
        <div className="border-t border-border">{trend(t('stageMoves'), m.stageMoves)}</div>
      </Panel>
      <Panel title={t('products')} id="measures-products-h">
        <p className="border-t border-border px-5 pt-3 text-xs text-muted-foreground">
          {t('productsNote', { n: m.products })}
        </p>
        <dl className="divide-y divide-border">
          {row(t('connectedRepo'), m.connectedRepo, of(m.connectedRepo))}
          {row(t('checked'), m.checked, of(m.checked))}
          {row(
            t('daysToFirstCheck'),
            m.medianDaysToFirstCheck === null ? '–' : t('days', { n: m.medianDaysToFirstCheck }),
          )}
          {row(t('improved'), m.improved, of(m.improved))}
          {row(t('rechecks'), m.rechecksAfterChange)}
          {row(t('mergedPrs'), m.mergedPrs)}
          {row(t('issueClaims'), m.issueClaims)}
        </dl>
        <div className="divide-y divide-border border-t border-border">
          {trend(t('dpgReady'), m.dpgReady)}
          {trend(t('comments'), m.comments)}
        </div>
      </Panel>
    </div>
  );
}
