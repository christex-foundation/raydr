import { OpenTasksQuery } from '@pipeline/contracts';
import { CURRENT_STANDARD } from '@pipeline/dpg-standard';
import { ANONYMOUS } from '@pipeline/domain';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { currentActor } from '@/server/actor';
import { getContainer } from '@/server/container';
import { ArrowRight, Sparkles } from 'lucide-react';
import { Reveal } from '@/components/motion';
import { Button, buttonVariants } from '@/components/ui/button';
import { RequestTask } from './request';
import { NotForMe } from './not-for-me';
import { Report } from '@/components/report';
import { TaskSize } from './task-size';
import { EmptyState } from '@/components/empty-state';
import { staticMeta } from '@/lib/seo';

export const generateMetadata = () => staticMeta('tasks', '/tasks');

export const dynamic = 'force-dynamic';

type Card = Awaited<ReturnType<ReturnType<typeof getContainer>['services']['discovery']['list']>>[number];
type T = (k: string, v?: Record<string, string | number>) => string;

const shell = 'mx-auto max-w-7xl px-5 sm:px-8';
const indicatorName = (id: string) => CURRENT_STANDARD.indicators.find((i) => i.id === id)?.name ?? id;

/** One open task as a board row: what it is, the indicator it moves, how big it is, and the ask. */
function TaskRow({ task, signedIn, t }: { task: Card; signedIn: boolean; t: T }) {
  return (
    // The whole row opens the task (the title link stretches over it); the ask button sits above that layer.
    <article className="group relative grid gap-x-8 gap-y-3 py-6 lg:grid-cols-[minmax(0,1fr)_14rem_9rem_13rem] lg:items-start">
      <div className="min-w-0">
        <h4 className="font-display text-base leading-snug">
          <Link
            href={`/tasks/${task.id}`}
            className="underline decoration-transparent decoration-2 underline-offset-4 transition-colors group-hover:decoration-signal after:absolute after:inset-0"
          >
            {task.title}
            <ArrowRight
              aria-hidden
              className="ml-1.5 inline size-4 align-[-2px] text-muted-foreground transition-transform group-hover:translate-x-0.5"
            />
          </Link>
        </h4>
        {task.description && (
          <p className="mt-1.5 line-clamp-2 max-w-[65ch] text-sm text-muted-foreground">{task.description}</p>
        )}
        {task.skills.length > 0 && (
          <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label={t('skill')}>
            {task.skills.map((s) => (
              <li key={s} className="rounded-control bg-secondary px-1.5 py-0.5 text-xs text-ink-2">
                {s}
              </li>
            ))}
          </ul>
        )}
      </div>
      <ul className="space-y-1 text-sm">
        {task.indicators.map((i) => (
          <li key={i.ruleId} className="flex gap-2">
            <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-signal" />
            <span className="min-w-0">
              <span className="text-signal-text">{t('indicator', { n: i.indicator })}</span>{' '}
              <span className="text-muted-foreground">{indicatorName(i.indicator)}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 lg:flex-col lg:items-start">
        {task.complexity && <TaskSize n={task.complexity} label={t('size', { n: task.complexity })} />}
        <span className="text-xs text-muted-foreground">{t(`detail.priority.${task.priority}`)}</span>
      </div>
      <div className="relative lg:justify-self-end">
        {signedIn && <RequestTask taskId={task.id} title={task.title} />}
      </div>
    </article>
  );
}

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const parsed = OpenTasksQuery.safeParse(await searchParams);
  const q = parsed.success ? parsed.data : {};
  const t = await getTranslations('Tasks');
  const actor = await currentActor();
  const s = getContainer().services;
  const [tasks, skills, sdgs, recommended] = await Promise.all([
    s.discovery.list({ ...q, projectSlug: q.project }),
    s.contributors.listSkills(),
    s.sdgs.list(ANONYMOUS),
    s.discovery.recommended(actor, 5),
    // Community Agent explanations refresh in the background, at most daily; the plain reasons show meanwhile.
    s.discovery.requestExplanations(actor),
  ]);
  const signedIn = actor.kind === 'user';
  const filtered = Boolean(q.skill || q.sdg || q.indicator || q.project || q.size || q.type);
  const types = [...new Set(skills.map((k) => k.category).filter((c): c is string => !!c))].filter(
    // An admin-added category without a label is left out rather than shown as a raw key.
    (c) => t.has(`types.${c}`),
  );
  // The board reads project by project, in the order the server ranked them.
  const groups = new Map<string, { project: Card['project']; tasks: Card[] }>();
  for (const task of tasks) {
    const g = groups.get(task.project.slug) ?? { project: task.project, tasks: [] };
    g.tasks.push(task);
    groups.set(task.project.slug, g);
  }

  return (
    <main>
      <header className={`${shell} pt-14 sm:pt-20`}>
        <h1 className="animate-rise text-[length:var(--text-display-s)] leading-[1.04]">{t('title')}</h1>
        <p className="lead mt-5 animate-rise text-muted-foreground [animation-delay:60ms]">{t('lead')}</p>

        {/* One compact bar: every filter, the submit, and a way back to everything. */}
        <form
          role="search"
          aria-label={t('filters')}
          className="mt-10 flex animate-rise flex-wrap items-end gap-x-4 gap-y-3 rounded-card border border-border bg-card p-4 [animation-delay:120ms]"
        >
          {q.project && <input type="hidden" name="project" value={q.project} />}
          {(
            [
              ['type', t('typeFilter'), q.type, types.map((c) => [c, t(`types.${c}`)])],
              ['skill', t('skill'), q.skill, skills.map((k) => [k.slug, k.name])],
              [
                'size',
                t('sizeFilter'),
                q.size,
                (['small', 'medium', 'large'] as const).map((z) => [z, t(`sizes.${z}`)]),
              ],
              ['sdg', t('sdg'), q.sdg, sdgs.map((g) => [g.id, `${g.id}. ${g.title}`])],
              [
                'indicator',
                t('indicatorFilter'),
                q.indicator,
                CURRENT_STANDARD.indicators.map((i) => [i.id, `${i.id}. ${i.name}`]),
              ],
            ] as const
          ).map(([name, label, value, options]) => (
            <label
              key={name}
              className="flex min-w-0 flex-1 basis-48 flex-col gap-1.5 text-sm text-muted-foreground"
            >
              {label}
              <select name={name} defaultValue={value ?? ''} className="field w-full">
                <option value="">{t('any')}</option>
                {options.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <div className="flex items-center gap-4">
            <Button type="submit" size="lg">
              {t('apply')}
            </Button>
            {filtered && (
              <Link
                href="/tasks"
                className="text-sm underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
              >
                {t('clearFilters')}
              </Link>
            )}
          </div>
        </form>
      </header>

      {recommended.length > 0 && (
        <section aria-labelledby="rec-h" className={`${shell} mt-14`}>
          <h2 id="rec-h" className="text-lg">
            {t('recommended')}
          </h2>
          <ol className="mt-4 divide-y divide-border border-y border-border">
            {recommended.map((m, n) => (
              <li
                key={m.task.id}
                className="grid gap-x-6 gap-y-3 py-5 sm:grid-cols-[2.5rem_minmax(0,1fr)] lg:grid-cols-[2.5rem_minmax(0,1fr)_13rem]"
              >
                <span data-num className="font-display text-2xl leading-none text-signal-text">
                  {n + 1}
                </span>
                <div className="min-w-0">
                  <h3 className="font-display text-base leading-snug">
                    <Link
                      href={`/tasks/${m.task.id}`}
                      className="underline decoration-transparent decoration-2 underline-offset-4 hover:decoration-signal"
                    >
                      {m.task.title}
                    </Link>
                  </h3>
                  <Link
                    href={`/projects/${m.task.project.slug}`}
                    className="text-sm text-muted-foreground hover:text-foreground"
                  >
                    {m.task.project.name}
                  </Link>
                  {m.aiExplanation && (
                    <p className="mt-2 max-w-[65ch] text-sm">
                      <span className="mr-1.5 inline-flex items-center gap-1 rounded-control border border-field px-1.5 py-px text-[11px] font-medium text-ink-2">
                        <Sparkles aria-hidden className="size-3" />
                        {t('aiLabel')}
                      </span>
                      {m.aiExplanation}
                    </p>
                  )}
                  {m.explanation && (
                    <p
                      className={`mt-1.5 max-w-[65ch] ${m.aiExplanation ? 'text-xs text-muted-foreground' : 'text-sm text-ink-2'}`}
                    >
                      {m.explanation}
                    </p>
                  )}
                </div>
                <div className="flex flex-col items-start gap-1 sm:col-start-2 lg:col-start-3 lg:items-end lg:justify-self-end">
                  <RequestTask taskId={m.task.id} title={m.task.title} />
                  <NotForMe taskId={m.task.id} />
                  <Report targetType="TASK" targetId={m.task.id} />
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section aria-labelledby="all-h" className={`${shell} pt-14 pb-[var(--section-gap)]`}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3 border-b border-foreground pb-4">
          <h2 id="all-h" className="text-lg">
            {t('all', { n: tasks.length })}
          </h2>
          {signedIn && recommended.length === 0 && (
            <Link
              href="/workspace/profile"
              className="text-sm underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
            >
              {t('addProfile')}
            </Link>
          )}
          {!signedIn && (
            <p className="text-sm text-muted-foreground">
              {t('signInLead')}{' '}
              <Link
                href={`/signin?callbackUrl=/tasks`}
                className="font-medium text-foreground underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
              >
                {t('signInToHelp')}
              </Link>
            </p>
          )}
        </div>

        {tasks.length === 0 ? (
          <EmptyState
            className="mt-8"
            seed={5}
            mood="concerned"
            title={t(filtered ? 'empty' : 'emptyNone')}
            body={t(filtered ? 'emptyBody' : 'emptyNoneBody')}
            action={
              filtered && (
                <Link href="/tasks" className={buttonVariants({ variant: 'outline' })}>
                  {t('clearFilters')}
                </Link>
              )
            }
          />
        ) : (
          <div className="divide-y divide-foreground/20">
            {[...groups.values()].map((g) => (
              <Reveal as="section" key={g.project.slug} className="pt-8 pb-2">
                <h3 className="text-base">
                  <Link
                    href={`/projects/${g.project.slug}`}
                    className="inline-flex min-h-11 items-center font-display underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
                  >
                    {g.project.name}
                  </Link>
                </h3>
                <div className="mt-2 divide-y divide-border">
                  {g.tasks.map((task) => (
                    <TaskRow key={task.id} task={task} signedIn={signedIn} t={t} />
                  ))}
                </div>
              </Reveal>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
