import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Dit } from '@/components/brand/dit';
import { buttonVariants } from '@/components/ui/button';
import { requireUser } from '@/server/actor';
import { getContainer } from '@/server/container';
import { Row } from './remove';

const link =
  'font-medium underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current';

/** The companies you follow and the tasks you saved for later (#111). */
export default async function FollowingPage() {
  const actor = await requireUser('/workspace/following');
  const t = await getTranslations('Following');
  const tt = await getTranslations('Profile');
  const { projects, tasks } = await getContainer().services.contributors.following(actor);
  const empty = !tasks.length && !projects.length;

  return (
    <main className="max-w-3xl space-y-12">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold sm:text-3xl">{t('title')}</h1>
        <p className="max-w-[65ch] text-muted-foreground">{t('help')}</p>
      </header>

      {empty ? (
        // Nothing on either list: one empty state, one next step.
        <section className="flex flex-col gap-5 rounded-card border border-border bg-card p-5 sm:flex-row sm:items-center sm:p-6">
          <Dit mood="idle" className="size-14 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="font-medium text-balance">{t('emptyTitle')}</h2>
            <p className="text-sm text-muted-foreground">
              {t('emptyBody')}{' '}
              <Link href="/explore" className={link}>
                {t('explore')}
              </Link>
            </p>
          </div>
          <Link href="/tasks" className={`${buttonVariants({ size: 'lg' })} shrink-0`}>
            {t('findTasks')}
          </Link>
        </section>
      ) : (
        <>
          <section aria-labelledby="saved-h" className="space-y-3 text-sm">
            <Heading id="saved-h" text={t('saved')} count={tasks.length} />
            {tasks.length === 0 ? (
              <p className="text-muted-foreground">
                {t('noSaved')}{' '}
                <Link href="/tasks" className={link}>
                  {t('findTasks')}
                </Link>
              </p>
            ) : (
              <ul className="divide-y divide-border border-y border-border">
                {tasks.map((x) => {
                  const open = x.state === 'OPEN';
                  return (
                    <Row
                      undo={t('undo')}
                      removed={t('removed')}
                      key={x.id}
                      url={`/api/v1/tasks/${x.id}/save`}
                      label={t('unsave')}
                      name={x.title}
                    >
                      <Link href={`/tasks/${x.id}`} className={`${link} ${open ? '' : 'text-ink-2'}`}>
                        {x.title}
                      </Link>
                      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                        <Link href={`/projects/${x.project.slug}`} className="hover:text-foreground">
                          {x.project.name}
                        </Link>
                        <span
                          className={`rounded-control border px-1.5 py-0.5 text-xs ${open ? 'border-primary/40 text-foreground' : 'border-border'}`}
                        >
                          {tt(`taskStates.${x.state}`)}
                        </span>
                      </p>
                    </Row>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="follows-h" className="space-y-3 text-sm">
            <Heading id="follows-h" text={t('companies')} count={projects.length} />
            {projects.length === 0 ? (
              <p className="text-muted-foreground">
                {t('noCompanies')}{' '}
                <Link href="/explore" className={link}>
                  {t('explore')}
                </Link>
              </p>
            ) : (
              <ul className="divide-y divide-border border-y border-border">
                {projects.map((p) => (
                  <Row
                    key={p.slug}
                    undo={t('undo')}
                    removed={t('removed')}
                    url={`/api/v1/public/projects/${p.slug}/follow`}
                    label={t('unfollow')}
                    name={p.name}
                  >
                    <Link href={`/projects/${p.slug}`} className={link}>
                      {p.name}
                    </Link>
                    {p.summary && <p className="line-clamp-1 text-muted-foreground">{p.summary}</p>}
                    <p className={p.openTasks ? 'text-ink-2' : 'text-muted-foreground'}>
                      {p.openTasks ? (
                        <Link href={`/tasks?project=${p.slug}`} className="hover:text-foreground">
                          {t('openTasks', { count: p.openTasks })}
                        </Link>
                      ) : (
                        t('openTasks', { count: 0 })
                      )}
                    </p>
                  </Row>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}

function Heading({ id, text, count }: { id: string; text: string; count: number }) {
  return (
    <h2 id={id} className="flex items-baseline gap-2 text-lg font-semibold">
      {text}
      {count > 0 && (
        <span data-num className="text-sm font-normal text-muted-foreground">
          {count}
        </span>
      )}
    </h2>
  );
}
