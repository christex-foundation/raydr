import { ArrowUpRight, Building2, Search, UserRound } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { currentActor } from '@/server/actor';
import { getContainer } from '@/server/container';
import { AdminPage, Empty, guarded, Panel, Pill, STEP_UP, StatePill, StepUpPage, tbl } from '../ui';

export default async function OwnersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const tp = await getTranslations('AdminPages');
  const title = (await getTranslations('AdminShell'))('owners');
  const { q = '' } = await searchParams;
  const rows = await guarded(async () => getContainer().services.owners.directory(await currentActor(), q));
  if (rows === STEP_UP) return <StepUpPage title={title} lede={tp('ownersLede')} />;
  // Public pages live on the main site, not the admin host.
  const site = (process.env.APP_URL ?? '').replace(/\/$/, '');
  const col = (k: string) => tp(`ownersCols.${k}`);

  return (
    <AdminPage title={title} lede={tp('ownersLede')}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <form
          role="search"
          className="flex w-full max-w-md items-center gap-2 rounded-control border border-field bg-card px-3 focus-within:border-primary has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-ring"
        >
          <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <label htmlFor="owners-q" className="sr-only">
            {tp('ownersSearch')}
          </label>
          <input
            id="owners-q"
            name="q"
            type="search"
            defaultValue={q}
            placeholder={tp('ownersSearch')}
            className="h-9 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </form>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {tp('ownersCount', { count: rows.length })}
        </p>
      </div>
      {rows.length === 0 ? (
        <Empty>{tp('ownersEmpty')}</Empty>
      ) : (
        <Panel>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={title}>
            <table className={`${tbl.table} min-w-[48rem]`}>
              <thead className={tbl.head}>
                <tr className={tbl.headRow}>
                  <th scope="col" className={`${tbl.th} pt-4`}>
                    {col('owner')}
                  </th>
                  <th scope="col" className={`${tbl.th} pt-4`}>
                    {col('projects')}
                  </th>
                  {(['live', 'review', 'draft', 'other'] as const).map((k) => (
                    <th key={k} scope="col" className={`${tbl.th} pt-4 text-right`}>
                      {col(k)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className={tbl.body}>
                {rows.map((r) => (
                  <tr key={r.key} className={`${tbl.row} align-top`}>
                    <td className={tbl.td}>
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-muted-foreground">
                          {r.kind === 'org' ? (
                            <Building2 aria-hidden className="size-4" />
                          ) : (
                            <UserRound aria-hidden className="size-4" />
                          )}
                        </span>
                        <div className="min-w-0 space-y-1">
                          {r.href ? (
                            <a
                              href={`${site}${r.href}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium hover:text-signal-text"
                            >
                              {r.name}
                              <ArrowUpRight aria-hidden className="size-3.5 text-muted-foreground" />
                            </a>
                          ) : (
                            <span className="font-medium">{r.name}</span>
                          )}
                          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <span>{r.kind === 'org' ? tp('ownersOrg') : tp('ownersPerson')}</span>
                            {r.detail && <span>· {r.detail}</span>}
                            {r.verified && <Pill tone="signal">{tp('ownersVerified')}</Pill>}
                            {!r.href && <Pill>{tp('ownersNoProfile')}</Pill>}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className={tbl.td}>
                      <ul className="space-y-1.5">
                        {r.projects.map((p) => (
                          <li key={p.id} className="flex flex-wrap items-center gap-2">
                            <Link href={`/admin/admissions/${p.id}`} className="hover:text-signal-text">
                              {p.name}
                            </Link>
                            <StatePill state={p.state} />
                          </li>
                        ))}
                      </ul>
                    </td>
                    {(['live', 'review', 'draft', 'other'] as const).map((k) => (
                      <td
                        key={k}
                        className={`${tbl.td} text-right tabular-nums ${r.counts[k] ? '' : 'text-muted-foreground'}`}
                      >
                        {r.counts[k]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </AdminPage>
  );
}
