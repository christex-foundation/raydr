import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/server/actor';
import { getContainer } from '@/server/container';
import { Remove } from './remove';

const link =
  'font-medium underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current';

/** The companies you follow and the tasks you saved for later (#111). */
export default async function FollowingPage() {
  const actor = await requireUser('/workspace/following');
  const t = await getTranslations('Following');
  const tt = await getTranslations('Profile');
  const { projects, tasks } = await getContainer().services.contributors.following(actor);
  return (
    <main className="max-w-3xl space-y-12">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold sm:text-3xl">{t('title')}</h1>
        <p className="text-muted-foreground">{t('help')}</p>
      </header>

      <section aria-labelledby="saved-h" className="space-y-4 text-sm">
        <h2 id="saved-h" className="text-lg font-semibold">
          {t('saved')}
        </h2>
        {tasks.length === 0 ? (
          <p className="text-muted-foreground">
            {t('noSaved')}{' '}
            <Link href="/tasks" className={link}>
              {t('findTasks')}
            </Link>
          </p>
        ) : (
          <ul className="divide-y divide-border border-y border-border">
            {tasks.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-4 py-3">
                <p className="min-w-0">
                  <Link href={`/tasks/${x.id}`} className={link}>
                    {x.title}
                  </Link>
                  <span className="block text-muted-foreground">
                    {x.project.name} · {tt(`taskStates.${x.state}`)}
                  </span>
                </p>
                <Remove url={`/api/v1/tasks/${x.id}/save`} label={t('unsave')} name={x.title} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="follows-h" className="space-y-4 text-sm">
        <h2 id="follows-h" className="text-lg font-semibold">
          {t('companies')}
        </h2>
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
              <li key={p.slug} className="flex items-center justify-between gap-4 py-3">
                <p className="min-w-0">
                  <Link href={`/projects/${p.slug}`} className={link}>
                    {p.name}
                  </Link>
                  {p.summary && <span className="line-clamp-1 text-muted-foreground">{p.summary}</span>}
                </p>
                <Remove
                  url={`/api/v1/public/projects/${p.slug}/follow`}
                  label={t('unfollow')}
                  name={p.name}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
