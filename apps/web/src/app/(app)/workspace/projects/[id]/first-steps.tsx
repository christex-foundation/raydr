import { Check } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { FirstStepsDone } from './first-steps-done';

type Milestone = {
  id: string;
  title: string;
  state: string;
  tasks: { isPrivate: boolean }[];
};

/**
 * The owner's first screen after approval (#124): the stage and what it is for, then accept a
 * milestone, add a task, and optionally let outsiders help. Stays until the owner closes it after the first two.
 */
export async function FirstSteps({
  projectId,
  stage,
  milestones,
}: {
  projectId: string;
  stage: string;
  milestones: Milestone[];
}) {
  const t = await getTranslations('Company.firstSteps');
  const tc = await getTranslations('Company');
  const th = await getTranslations('Home');
  const roadmap = `/workspace/projects/${projectId}/roadmap`;
  const accepted = milestones.filter((m) => m.state === 'PLANNED' || m.state === 'DONE');
  const suggested = milestones.find((m) => m.state === 'PROPOSED');
  const target = accepted.find((m) => m.state === 'PLANNED') ?? accepted[0];
  const tasks = accepted.flatMap((m) => m.tasks);
  const steps = [
    {
      key: 'accept',
      done: accepted.length > 0,
      href: suggested ? `${roadmap}#m-${suggested.id}` : roadmap,
      body: suggested ? t('acceptBody', { title: suggested.title }) : t('acceptNone'),
    },
    {
      key: 'task',
      done: tasks.length > 0,
      href: target ? `${roadmap}#m-${target.id}` : roadmap,
      body: target ? t('taskBody', { title: target.title }) : t('taskBodyLater'),
    },
    {
      key: 'help',
      done: tasks.some((x) => !x.isPrivate),
      href: target ? `${roadmap}#m-${target.id}` : roadmap,
      body: t('helpBody'),
    },
  ];
  const next = steps.find((s) => !s.done);
  return (
    <section aria-labelledby="first-steps-h" className="rounded-card border border-border bg-card p-5 sm:p-6">
      <p className="text-xs text-muted-foreground">{tc('stageNow')}</p>
      <h2 id="first-steps-h" className="mt-1 font-heading text-xl">
        {tc(`stages.${stage}`)}
      </h2>
      <p className="mt-1 max-w-[65ch] text-sm text-muted-foreground">
        {th.has(`path.${stage}.body`) ? th(`path.${stage}.body`) : null}
      </p>
      <h3 className="mt-6 text-sm font-medium">{t('title')}</h3>
      <ol className="mt-3 space-y-3">
        {steps.map((s, i) => (
          <li key={s.key} className="flex items-start gap-3">
            <span
              aria-hidden
              className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border text-xs ${s.done ? 'border-signal bg-signal text-background' : s === next ? 'border-signal text-foreground' : 'border-line text-muted-foreground'}`}
              data-num
            >
              {s.done ? <Check className="size-3.5" /> : i + 1}
            </span>
            <span className="min-w-0 text-sm">
              <span className="font-medium">
                {t(`${s.key}Title`)}
                {s.done && <span className="sr-only"> ({t('done')})</span>}
                {s.key === 'help' && !s.done && (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">{t('optional')}</span>
                )}
              </span>
              {!s.done && (
                <span className="mt-0.5 block text-muted-foreground">
                  {s.body}{' '}
                  {s === next && (
                    <Link href={s.href} className="text-foreground underline underline-offset-4">
                      {t('go')}
                    </Link>
                  )}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
      {steps[1]!.done && (
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-4 text-sm">
          {steps[2]!.done && (
            <p className="text-muted-foreground">
              {t('listed')}{' '}
              <Link href="/tasks" className="text-foreground underline underline-offset-4">
                {t('listedLink')}
              </Link>
            </p>
          )}
          <FirstStepsDone projectId={projectId} label={t('gotIt')} />
        </div>
      )}
    </section>
  );
}
