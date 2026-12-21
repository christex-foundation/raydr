import { CURRENT_STANDARD } from '@pipeline/dpg-standard';
import { DomainError } from '@pipeline/domain';
import { ArrowUpRight, ChevronRight, GitPullRequest, Sparkles } from 'lucide-react';
import type { Metadata } from 'next';
import { pageMeta } from '@/lib/seo';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { cache } from 'react';
import { currentActor } from '@/server/actor';
import { getContainer } from '@/server/container';
import { buttonVariants } from '@/components/ui/button';
import { RequestTask } from '../request';
import { SaveTask } from '../save';
import { Report } from '@/components/report';
import { TaskSize } from '../task-size';

export const dynamic = 'force-dynamic';

const load = cache(async (id: string) => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try {
    return await getContainer().services.discovery.detail(id);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'task.not_found') notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const task = await load(id);
  return pageMeta(`/tasks/${id}`, `${task.title} · ${task.project.name}`, task.description.slice(0, 160));
}

/** One task in full: why it matters, what to change, how it will be checked, and where it lives on GitHub. */
export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const task = await load((await params).id);
  const [t, td, actor, format] = await Promise.all([
    getTranslations('Tasks'),
    getTranslations('Tasks.detail'),
    currentActor(),
    getFormatter(),
  ]);
  const [saved, mine] = await Promise.all([
    getContainer().services.contributors.isSaved(actor, task.id),
    getContainer().services.contributors.myRequest(actor, task.id),
  ]);
  const g = task.guidance;
  const name = (id: string) => CURRENT_STANDARD.indicators.find((i) => i.id === id)?.name ?? id;
  const chip = 'rounded-control bg-secondary px-1.5 py-0.5 text-xs text-ink-2';
  const list = (items: string[], mono = false) => (
    <ul className={`mt-4 space-y-2.5 first:mt-0 ${mono ? 'font-mono text-[13px]' : 'text-[15px]'}`}>
      {items.map((x) => (
        <li key={x} className="flex gap-3">
          <span aria-hidden className="mt-2.5 h-px w-3 shrink-0 bg-signal" />
          <span className="min-w-0 break-words">{x}</span>
        </li>
      ))}
    </ul>
  );
  const section = 'grid gap-x-8 gap-y-3 py-8 sm:grid-cols-[11rem_minmax(0,1fr)]';
  const fact = 'grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 py-3 text-sm';
  return (
    <main className="mx-auto max-w-7xl px-5 pt-10 pb-[var(--section-gap)] sm:px-8 sm:pt-14">
      <nav aria-label={td('breadcrumb')} className="text-sm text-muted-foreground">
        <Link href="/tasks" className="hover:text-foreground">
          {t('title')}
        </Link>
        <ChevronRight aria-hidden className="mx-1.5 inline size-3.5" />
        <Link href={`/projects/${task.project.slug}`} className="hover:text-foreground">
          {task.project.name}
        </Link>
      </nav>

      <div className="mt-10 grid gap-x-16 gap-y-10 lg:grid-cols-12">
        {/* What to do, first. */}
        <header className="animate-rise lg:col-span-8">
          <h1 className="max-w-[24ch] text-3xl leading-[1.1] sm:text-[length:var(--text-display-s)]">
            {task.title}
          </h1>
          {task.description && (
            <p className="lead mt-6 max-w-[60ch] whitespace-pre-wrap text-ink-2">{task.description}</p>
          )}
          {g.aiWritten && (
            <p className="mt-4 flex max-w-[60ch] items-start gap-1.5 text-xs text-muted-foreground">
              <Sparkles aria-hidden className="mt-px size-3.5 shrink-0 text-ink-2" />
              {td('aiNote')}
            </p>
          )}
          {task.milestone && (
            <div className="mt-6 max-w-[60ch] border-l-2 border-signal pl-4 text-sm">
              <p className="text-muted-foreground">
                {td('milestone')}: <span className="font-medium text-foreground">{task.milestone.title}</span>
              </p>
              {task.milestone.why && <p className="mt-2 text-ink-2">{task.milestone.why}</p>}
              {task.milestone.doneWhen && (
                <p className="mt-2 text-ink-2">
                  <span className="text-muted-foreground">{td('milestoneDone')}:</span>{' '}
                  {task.milestone.doneWhen}
                </p>
              )}
            </div>
          )}
        </header>

        {/* The one action, with the facts a contributor weighs before asking. */}
        <aside className="lg:col-span-4 lg:row-span-2">
          <div className="rounded-card border border-border bg-card p-6 lg:sticky lg:top-24">
            <section aria-labelledby="help-h">
              <h2 id="help-h" className="text-lg">
                {td('help')}
              </h2>
              <div className="mt-4">
                {mine === 'APPROVED' ? (
                  <p className="text-sm">
                    {td('yours')}{' '}
                    <Link
                      href="/workspace/profile"
                      className="font-medium underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
                    >
                      {td('yoursLink')}
                    </Link>
                  </p>
                ) : mine === 'REQUESTED' ? (
                  <p className="text-sm text-muted-foreground">{t('requested')}</p>
                ) : !task.open ? (
                  <p className="text-sm text-muted-foreground">{td('notOpen')}</p>
                ) : actor.kind === 'user' ? (
                  <RequestTask taskId={task.id} prominent />
                ) : (
                  <Link
                    href={`/signin?callbackUrl=/tasks/${task.id}`}
                    className={buttonVariants({ size: 'lg', className: 'w-full' })}
                  >
                    {t('signInToHelp')}
                  </Link>
                )}
              </div>
              {actor.kind === 'user' && (
                <div className="mt-3">
                  <SaveTask taskId={task.id} saved={saved} />
                </div>
              )}
            </section>

            <dl className="mt-6 divide-y divide-border border-t border-border">
              <div className={fact}>
                <dt className="text-muted-foreground">{td('project')}</dt>
                <dd>
                  <Link
                    href={`/projects/${task.project.slug}`}
                    className="font-medium underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
                  >
                    {task.project.name}
                  </Link>
                </dd>
              </div>
              {task.indicators.length > 0 && (
                <div className={fact}>
                  <dt className="text-muted-foreground">{t('indicatorFilter')}</dt>
                  <dd>
                    <ul className="space-y-1">
                      {task.indicators.map((i) => (
                        <li key={i.ruleId} className="flex gap-2">
                          <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-signal" />
                          <span>
                            <span className="text-signal-text">{t('indicator', { n: i.indicator })}</span>{' '}
                            {name(i.indicator)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              )}
              <div className={fact}>
                <dt className="text-muted-foreground">{td('priorityLabel')}</dt>
                <dd>{td(`priority.${task.priority}`)}</dd>
              </div>
              {task.complexity && (
                <div className={fact}>
                  <dt className="text-muted-foreground">{td('sizeLabel')}</dt>
                  <dd>
                    <TaskSize n={task.complexity} label={t('size', { n: task.complexity })} />
                  </dd>
                </div>
              )}
              {task.skills.length > 0 && (
                <div className={fact}>
                  <dt className="text-muted-foreground">{td('skills')}</dt>
                  <dd>
                    <ul className="flex flex-wrap gap-1.5">
                      {task.skills.map((s) => (
                        <li key={s} className={chip}>
                          {s}
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              )}
              <div className={fact}>
                <dt className="text-muted-foreground">{td('postedLabel')}</dt>
                <dd>{format.dateTime(task.createdAt, { dateStyle: 'medium' })}</dd>
              </div>
            </dl>

            <section aria-labelledby="gh-h" className="border-t border-border pt-5">
              <h2 id="gh-h" className="text-sm font-sans font-semibold">
                {td('github')}
              </h2>
              {task.github?.issue || task.github?.pulls.length ? (
                <ul className="mt-3 space-y-2 text-sm">
                  {task.github.issue && (
                    <li>
                      <a
                        href={task.github.issue.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-medium underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
                      >
                        {td('issue', { repo: task.github.repo, n: task.github.issue.number })}
                        <ArrowUpRight aria-hidden className="size-4" />
                      </a>
                    </li>
                  )}
                  {task.github.pulls.map((pr) => (
                    <li key={pr.number}>
                      <a
                        href={pr.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground"
                      >
                        <GitPullRequest aria-hidden className="size-4" />
                        {td('pull', { n: pr.number })}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">
                  {td(task.privateCode ? 'privateCode' : 'noGithub')}
                </p>
              )}
            </section>
            <Report targetType="TASK" targetId={task.id} />
          </div>
        </aside>

        {/* The brief, read top to bottom: why, what, and how it will be checked. */}
        {(g.why ||
          g.proposedChange ||
          g.affectedFiles.length > 0 ||
          g.acceptanceCriteria.length > 0 ||
          g.evidenceNeeded.length > 0) && (
          <div className="divide-y divide-border border-t border-foreground lg:col-span-8">
            {g.why && (
              <section className={section} aria-labelledby="why-h">
                <h2 id="why-h" className="text-base">
                  {td('why')}
                </h2>
                <div className="min-w-0">
                  <p className="max-w-[65ch] whitespace-pre-wrap">{g.why}</p>
                  {g.requirementRef &&
                    (/^https:\/\//.test(g.requirementRef) ? (
                      <a
                        href={g.requirementRef}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-4 inline-flex items-center gap-1.5 text-sm underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
                      >
                        {td('referenceLink')}
                        <ArrowUpRight aria-hidden className="size-4" />
                      </a>
                    ) : (
                      <p className="mt-4 text-sm text-muted-foreground">
                        {td('reference', { ref: g.requirementRef })}
                      </p>
                    ))}
                </div>
              </section>
            )}
            {(g.proposedChange || g.affectedFiles.length > 0) && (
              <section className={section} aria-labelledby="change-h">
                <h2 id="change-h" className="text-base">
                  {td('change')}
                </h2>
                <div className="min-w-0">
                  {g.proposedChange && <p className="max-w-[65ch] whitespace-pre-wrap">{g.proposedChange}</p>}
                  {g.affectedFiles.length > 0 && (
                    <div className={`rounded-card bg-secondary p-4 ${g.proposedChange ? 'mt-6' : ''}`}>
                      <h3 className="font-sans text-sm font-semibold">{td('files')}</h3>
                      {list(g.affectedFiles, true)}
                    </div>
                  )}
                </div>
              </section>
            )}
            {(g.acceptanceCriteria.length > 0 || g.evidenceNeeded.length > 0) && (
              <section className={section} aria-labelledby="done-h">
                <h2 id="done-h" className="text-base">
                  {td('done')}
                </h2>
                <div className="min-w-0">
                  {g.acceptanceCriteria.length > 0 && list(g.acceptanceCriteria)}
                  {g.evidenceNeeded.length > 0 && (
                    <>
                      <h3 className="mt-8 font-sans text-sm font-semibold">{td('evidence')}</h3>
                      {list(g.evidenceNeeded)}
                    </>
                  )}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
