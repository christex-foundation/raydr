import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { currentActor } from '@/server/actor';
import { getContainer } from '@/server/container';
import { AdminPage, Empty, guarded, SectionHead, STEP_UP, StepUpPage } from '../ui';

type Row = { key: string; main: ReactNode; sub: ReactNode; days: string };

function List({ id, title, empty, rows }: { id: string; title: string; empty: string; rows: Row[] }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <SectionHead id={id} title={title} count={rows.length} />
      {rows.length === 0 ? (
        <Empty>{empty}</Empty>
      ) : (
        <ul className="divide-y divide-border rounded-card border border-border bg-card text-sm">
          {rows.map((r) => (
            <li
              key={r.key}
              className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-3"
            >
              <div className="min-w-0">
                <p className="font-medium">{r.main}</p>
                <p className="text-muted-foreground">{r.sub}</p>
              </div>
              <span data-num className="whitespace-nowrap text-muted-foreground">
                {r.days}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Work going stale (#117): stuck tasks, contributors waiting on a team, and quiet companies. */
export default async function StuckPage() {
  const t = await getTranslations('AdminStuck');
  const title = (await getTranslations('AdminShell'))('stuck');
  const data = await guarded(async () =>
    getContainer().services.contributions.stuckWork(await currentActor()),
  );
  if (data === STEP_UP) return <StepUpPage title={title} lede={t('lede')} />;
  const company = (id: string, name: string) => (
    <Link
      href={`/admin/admissions/${id}`}
      className="underline decoration-signal decoration-2 underline-offset-4"
    >
      {name}
    </Link>
  );
  const person = (p: { handle: string | null; name: string | null }) =>
    p.name ?? (p.handle ? `@${p.handle}` : t('someone'));

  return (
    <AdminPage title={title} lede={t('lede')}>
      <List
        id="stuck-tasks"
        title={t('tasks')}
        empty={t('tasksEmpty')}
        rows={data.tasks.map((c) => ({
          key: c.assignmentId,
          main: c.title,
          sub: (
            <>
              {company(c.projectId, c.projectName)} · {person(c.person)}
            </>
          ),
          days: t('days', { n: c.days }),
        }))}
      />
      <List
        id="stuck-waits"
        title={t('waits')}
        empty={t('waitsEmpty')}
        rows={data.waits.map((w) => ({
          key: w.assignmentId,
          main: w.title,
          sub: (
            <>
              {company(w.projectId, w.projectName)} · {t(`kind.${w.kind}`, { who: person(w.person) })}
            </>
          ),
          days: t('workingDays', { n: w.days }),
        }))}
      />
      <List
        id="stuck-quiet"
        title={t('quiet')}
        empty={t('quietEmpty')}
        rows={data.quiet.map((p) => ({
          key: p.id,
          main: company(p.id, p.name),
          sub: t('quietSub'),
          days: t('days', { n: p.days }),
        }))}
      />
    </AdminPage>
  );
}
