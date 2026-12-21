import type { AssessmentService } from '@pipeline/domain';
import { CURRENT_STANDARD } from '@pipeline/dpg-standard';
import { ArrowRight, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ReadinessSignal } from '@/components/brand/readiness-signal';
import { CountUp } from '@/components/motion';
import { StatusBadge } from '@/components/status';
import { buttonVariants } from '@/components/ui/button';
import { IndicatorAnswers } from './answers';
import { Reassess } from './reassess';

type Data = Awaited<ReturnType<AssessmentService['dashboard']>>;
const TOP = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const DONE = new Set(['MET', 'NOT_APPLICABLE']);
const RAYDR_RULES = new Set(CURRENT_STANDARD.rules.filter((r) => r.raydr).map((r) => r.id));
const ruleLabel = new Map(CURRENT_STANDARD.rules.map((r) => [r.id, r.evidence.join('; ')]));

/**
 * Owner dashboard (P1.10): where the project stands, the one thing to do next, then each indicator with its
 * findings and the owner's own answers. Statuses are icon + text.
 */
export async function Dashboard({
  data,
  canEdit,
  openIndicator,
}: {
  data: Data;
  canEdit: boolean;
  openIndicator?: string;
}) {
  const t = await getTranslations('Dashboard');
  const tr = await getTranslations('Readiness');
  const format = await getFormatter();
  const { current, previous, dpg } = data;
  const top = dpg ? TOP : data.areas;
  const base = `/workspace/projects/${data.project.id}`;
  const primary = data.repositories.find((r) => r.isPrimary) ?? data.repositories[0];
  const unhealthy = data.repositories.some((r) => r.connectionHealth !== 'HEALTHY');
  const lastRun = data.runs[0];
  const pending = lastRun?.status === 'QUEUED' || lastRun?.status === 'RUNNING';
  const indicatorName = (id: string) =>
    !dpg ? t(`areas.${id}`) : (data.standard.indicators.find((i) => i.id === id)?.name ?? id);
  const overrideById = new Map(data.overrides.map((o) => [o.id, o]));
  const evidenceHref = (e: { path: string | null; commitSha: string | null }) =>
    primary && e.path && e.commitSha
      ? `https://github.com/${primary.fullName}/blob/${e.commitSha}/${e.path}`
      : null;
  // Indicator 9 holds 9a to 9c.
  const under = (indicator: string | null, id: string) =>
    indicator === id || (id === '9' && !!indicator?.startsWith('9'));
  const ownerQuestions = data.standard.questions.filter(
    (q) => q.section === 'indicator' && q.sources.includes('owner_input'),
  );
  const answered = new Set(data.answers.map((a) => a.questionId));
  // A follow-up is only a question once the answer it depends on calls for it.
  const asked = (q: (typeof ownerQuestions)[number]) =>
    !q.askedWhen ||
    q.askedWhen.in.includes(
      String(data.answers.find((a) => a.questionId === q.askedWhen!.question)?.value ?? ''),
    );
  const openQuestions = (id: string) =>
    ownerQuestions.filter((q) => under(q.indicator, id) && !answered.has(q.id) && asked(q));
  const statusOf = (id: string) =>
    current?.indicators.find((i) => i.indicator === id)?.status ?? 'NOT_ASSESSED';

  // The one next step, in the order that unblocks the most: a broken repository, no check yet, the first
  // unfinished indicator (its own questions first, then its tasks), and finally the application.
  const gap = top.find((id) => !DONE.has(statusOf(id)) && statusOf(id) !== 'HUMAN_VERIFICATION_REQUIRED');
  const next = unhealthy
    ? {
        title: t('next.reconnect'),
        body: t('next.reconnectHelp'),
        href: `${base}/settings`,
        cta: t('next.reconnectCta'),
      }
    : !current
      ? null
      : gap && openQuestions(gap).length > 0
        ? {
            title: t('next.answer', { n: openQuestions(gap).length, name: indicatorName(gap) }),
            body: t('next.answerHelp'),
            href: `${base}?indicator=${gap}#indicator-${gap}`,
            cta: t('next.answerCta'),
          }
        : gap
          ? {
              title: t('next.tasks', { name: indicatorName(gap) }),
              body: t('next.tasksHelp'),
              href: `${base}/roadmap`,
              cta: t('next.tasksCta'),
            }
          : !dpg
            ? {
                title: t('next.quality'),
                body: t('next.qualityHelp'),
                href: `${base}/roadmap`,
                cta: t('next.tasksCta'),
              }
            : {
                title: t('next.apply'),
                body: t('next.applyHelp'),
                href: `${base}/application`,
                cta: t('next.applyCta'),
              };

  const met = current?.metCount ?? 0;
  const assessed = current?.readiness != null;
  const checked = (current?.rules ?? []).filter((r) => r.applicability === 'APPLICABLE');
  const inPlace = checked.filter((r) => r.status === 'MET').length;

  return (
    <div className="space-y-12">
      <section
        aria-labelledby="overview-h"
        className={`grid overflow-hidden rounded-card border border-border bg-card ${next || canEdit ? 'md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]' : ''}`}
      >
        <h2 id="overview-h" className="sr-only">
          {t('overview')}
        </h2>
        {/* Next step first in reading order on small screens: it is what the owner came to do. */}
        {(next || canEdit) && (
          <div
            data-project-tour="overview-next"
            className="flex flex-col justify-between gap-6 border-b border-border p-5 sm:p-7 md:order-2 md:border-b-0 md:border-l"
          >
            {next ? (
              <div className="space-y-2">
                <h3 className="font-sans text-sm font-normal text-muted-foreground">{t('next.label')}</h3>
                <p className="font-heading text-lg font-medium text-balance">{next.title}</p>
                <p className="max-w-[48ch] text-sm text-muted-foreground">{next.body}</p>
                <Link href={next.href} className={`${buttonVariants({ size: 'lg' })} mt-3`}>
                  {next.cta}
                  <ArrowRight aria-hidden data-icon="inline-end" className="size-4" />
                </Link>
              </div>
            ) : (
              <div className="space-y-2">
                <h3 className="font-sans text-sm font-normal text-muted-foreground">{t('next.label')}</h3>
                <p className="font-heading text-lg font-medium text-balance">
                  {pending ? t('firstRunning') : t('next.first')}
                </p>
                <p className="max-w-[48ch] text-sm text-muted-foreground">
                  {t(dpg ? 'next.firstHelp' : 'next.firstHelpQuality')}
                </p>
              </div>
            )}
            {canEdit && (
              <div className={next ? 'border-t border-border pt-5' : ''}>
                <Reassess
                  projectId={data.project.id}
                  cooldownUntil={data.reassess.cooldownUntil?.toISOString() ?? null}
                  running={data.reassess.running}
                  primary={!next}
                />
              </div>
            )}
          </div>
        )}

        <div data-project-tour="overview-summary" className="flex flex-col gap-5 p-5 sm:p-7 md:order-1">
          {!dpg && current ? (
            <div className="space-y-1">
              <p className="font-heading text-5xl font-medium tracking-tight text-signal-text" data-num>
                {inPlace}
                <span className="text-2xl text-muted-foreground"> / {checked.length}</span>
              </p>
              <p className="text-sm">{t('inPlace')}</p>
            </div>
          ) : assessed ? (
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <p className="font-heading text-5xl font-medium tracking-tight text-signal-text" data-num>
                <CountUp value={current!.readiness!} suffix="%" />
              </p>
              <p className="text-sm">{tr('count', { met, total: 9 })}</p>
            </div>
          ) : (
            <p className="font-heading text-xl font-medium text-muted-foreground">
              {pending ? t('firstRunning') : t('notAssessed')}
            </p>
          )}
          {dpg && <ReadinessSignal met={met} className="h-2.5 gap-2" />}
          <div className="mt-auto space-y-1 pt-2 text-xs text-muted-foreground">
            <p>{dpg ? tr('label') : t('qualityLabel')}</p>
            {current?.completedAt && (
              <p>
                {t(dpg ? 'assessedOn' : 'checkedOn', {
                  date: format.dateTime(current.completedAt, { dateStyle: 'medium', timeStyle: 'short' }),
                  version: current.standardVersion,
                })}
              </p>
            )}
            {previous && current && (
              <p>{t('compare', { before: previous.readiness ?? 0, after: current.readiness ?? 0 })}</p>
            )}
            {current?.completedAt && (
              <p>
                {/* A file download, not a page: a plain link. */}
                <a
                  href={`/api/v1/projects/${data.project.id}/assessment/report`}
                  download
                  className="text-foreground underline underline-offset-4"
                >
                  {t('downloadReport')}
                </a>
              </p>
            )}
          </div>
          {data.dpgIntent === null && canEdit && (
            <p className="text-xs text-muted-foreground">
              {t.rich('askIntent', {
                link: (chunks) => (
                  <Link
                    href={`${base}/settings#dpg-h`}
                    className="text-foreground underline underline-offset-4"
                  >
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          )}
          {unhealthy && <p className="text-sm font-medium text-warn">{t('stale')}</p>}
          {current?.aiAvailable === false && <p className="text-xs">{t('aiUnavailable')}</p>}
          {lastRun?.status === 'FAILED' && (
            <p role="status" className="max-w-[60ch] text-sm text-destructive">
              {current ? t('lastFailedKept') : t('lastFailed')}
            </p>
          )}
        </div>
      </section>

      <section aria-labelledby="ind-h" className="space-y-4">
        <div data-project-tour="overview-indicators" className="space-y-1">
          <h2 id="ind-h" className="text-lg font-medium">
            {t(dpg ? 'indicators' : 'qualityTitle')}
          </h2>
          <p className="max-w-[70ch] text-sm text-muted-foreground">
            {!current ? t('noIndicators') : t(dpg ? 'indicatorsHelp' : 'qualityHelp')}
          </p>
        </div>
        {!current ? (
          // Before the first check the nine indicators still show, so the owner sees what will be assessed.
          <ol className="divide-y divide-border rounded-card border border-border bg-card">
            {top.map((id) => (
              <li
                key={id}
                className="grid grid-cols-[1rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-4 py-3 sm:grid-cols-[1rem_minmax(0,1fr)_auto]"
              >
                <span className="text-right text-sm text-muted-foreground tabular-nums">{dpg && id}</span>
                <span>{indicatorName(id)}</span>
                <span className="col-start-2 sm:col-start-auto">
                  <StatusBadge status="NOT_ASSESSED" />
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <div className="divide-y divide-border rounded-card border border-border bg-card">
            {top.map((id) => {
              const status = statusOf(id);
              const before = previous?.indicators.find((i) => i.indicator === id)?.status;
              const rules = current.rules.filter(
                (r) => r.indicator === id || (id === '9' && r.indicator.startsWith('9')),
              );
              const questions = ownerQuestions.filter((q) => under(q.indicator, id));
              const toAnswer = openQuestions(id).length;
              return (
                <details
                  key={id}
                  id={`indicator-${id}`}
                  open={openIndicator === id}
                  className="faq group scroll-mt-28"
                >
                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3.5 transition-colors hover:bg-accent/50 [&::-webkit-details-marker]:hidden">
                    <span className="flex min-w-0 items-center gap-3 font-medium">
                      <ChevronRight
                        aria-hidden
                        className="size-4 shrink-0 text-muted-foreground transition-transform duration-300 group-open:rotate-90"
                      />
                      {dpg && (
                        <span className="w-4 shrink-0 text-right text-sm text-muted-foreground tabular-nums">
                          {id}
                        </span>
                      )}
                      {indicatorName(id)}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-11 sm:pl-0">
                      {canEdit && toAnswer > 0 && (
                        <span className="text-xs text-muted-foreground">
                          {t('toAnswer', { n: toAnswer })}
                        </span>
                      )}
                      {before && before !== status && (
                        <span className="text-xs text-muted-foreground">
                          {t('changedFrom', { status: t(`status.${before}`) })}
                        </span>
                      )}
                      <StatusBadge status={status} />
                    </span>
                  </summary>
                  <div className="space-y-6 px-4 pb-6 sm:pl-15">
                    {questions.length > 0 && (
                      <IndicatorAnswers
                        projectId={data.project.id}
                        indicator={id}
                        canEdit={canEdit}
                        questions={questions}
                        answers={data.answers
                          .filter((a) => questions.some((q) => q.id === a.questionId))
                          .map((a) => ({ questionId: a.questionId, value: a.value, verified: a.verified }))}
                      />
                    )}
                    {rules.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-sm font-medium">{t('checks')}</h3>
                        <ul className="divide-y divide-border border-y border-border">
                          {rules.map((r) => {
                            const ov = r.overrideId ? overrideById.get(r.overrideId) : undefined;
                            return (
                              <li key={r.id} className="space-y-1.5 py-4 text-sm">
                                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                                  <span className="max-w-[60ch]" title={r.ruleId}>
                                    {ruleLabel.get(r.ruleId) ?? r.ruleId}
                                    {dpg && RAYDR_RULES.has(r.ruleId) && (
                                      <span className="text-muted-foreground"> · {t('raydrCheck')}</span>
                                    )}
                                    {!r.mandatory && (
                                      <span className="text-muted-foreground"> · {t('optional')}</span>
                                    )}
                                  </span>
                                  <StatusBadge
                                    status={
                                      r.applicability === 'NOT_APPLICABLE' ? 'NOT_APPLICABLE' : r.status
                                    }
                                  />
                                </div>
                                {r.applicabilityRationale && (
                                  <p className="max-w-[70ch] text-xs text-muted-foreground">
                                    {r.applicabilityRationale}
                                  </p>
                                )}
                                {r.findings && <p className="max-w-[70ch]">{r.findings}</p>}
                                {r.gaps.length > 0 && (
                                  <p className="max-w-[70ch] text-xs">
                                    {t('gaps', { items: r.gaps.join('; ') })}
                                  </p>
                                )}
                                {r.recommendedActions.length > 0 && (
                                  <ul className="max-w-[70ch] list-disc space-y-0.5 pl-5 text-xs">
                                    {r.recommendedActions.map((a) => (
                                      <li key={a}>{a}</li>
                                    ))}
                                  </ul>
                                )}
                                {r.evidence.length > 0 && (
                                  <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                    {r.evidence.map(({ evidence: e }) => {
                                      const href = evidenceHref(e);
                                      return (
                                        <li key={e.id} className="break-all">
                                          {href ? (
                                            <a
                                              href={href}
                                              className="underline underline-offset-2 hover:text-foreground"
                                              rel="noopener noreferrer"
                                              target="_blank"
                                            >
                                              {e.ref}
                                            </a>
                                          ) : (
                                            e.ref
                                          )}
                                          {e.validity !== 'CURRENT' && ` (${t(`validity.${e.validity}`)})`}
                                        </li>
                                      );
                                    })}
                                  </ul>
                                )}
                                {ov && (
                                  <p className="max-w-[70ch] text-xs text-muted-foreground">
                                    {t('override', { rationale: ov.rationale })}
                                  </p>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
