import { PROJECT_CATEGORIES } from '@pipeline/contracts';
import { PublicProjectsQuery, SupportKindEnum } from '@pipeline/contracts';
import { ANONYMOUS } from '@pipeline/domain';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ProjectCard } from '@/components/project-card';
import { Search } from 'lucide-react';
import { Reveal } from '@/components/motion';
import { Button, buttonVariants } from '@/components/ui/button';
import { getContainer } from '@/server/container';
import { contributorsBySlug } from '@/server/contributors';
import { ReadinessSignal } from '@/components/brand/readiness-signal';
import { EmptyState } from '@/components/empty-state';
import { staticMeta } from '@/lib/seo';

export const generateMetadata = () => staticMeta('explore', '/explore');

const CATEGORIES = PROJECT_CATEGORIES;
const READINESS = {
  any: {},
  '50': { readinessMin: 50 },
  '78': { readinessMin: 78 },
  '100': { readinessMin: 100 },
} as const;

const SUPPORT_KINDS = SupportKindEnum.options;

export default async function Explore({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const t = await getTranslations('Public');
  const te = await getTranslations('Explore');
  const format = await getFormatter();
  const raw = await searchParams;
  const parsed = PublicProjectsQuery.safeParse(raw);
  const q = parsed.success ? parsed.data : {};
  const ready = (raw.ready ?? 'any') as keyof typeof READINESS;
  const c = getContainer().services;
  const [res, sdgs] = await Promise.all([
    c.publicDiscovery.list({ ...q, sdgId: q.sdg, ...(READINESS[ready] ?? {}) }),
    c.sdgs.list(ANONYMOUS),
  ]);
  const people = await contributorsBySlug(res.items.map((p) => p.slug));
  const pulse = (p: (typeof res.items)[number]) => ({
    accepted: p.approvedAt ? te('accepted', { when: format.relativeTime(p.approvedAt) }) : undefined,
    active: p.recentContributions ? te('recentContributions', { count: p.recentContributions }) : undefined,
  });
  const pages = Math.max(1, Math.ceil(res.total / res.pageSize));
  const pageHref = (n: number) => `?${new URLSearchParams({ ...raw, page: String(n) })}`;
  // Readiness chips are links: each keeps the other filters and starts again at page 1.
  const readyHref = (k: string) => {
    const next = new URLSearchParams(raw);
    next.delete('page');
    if (k === 'any') next.delete('ready');
    else next.set('ready', k);
    const qs = next.toString();
    return qs ? `/explore?${qs}` : '/explore';
  };
  const filtered = Object.keys(raw).some((k) => k !== 'page');
  // Phones: labels above full-width fields, as on /tasks. Wider screens: one row, labels beside.
  const label = 'grid min-w-0 gap-1.5 text-sm text-muted-foreground sm:flex sm:items-center sm:gap-2';
  return (
    <main>
      <header className="mx-auto max-w-7xl px-5 pt-14 pb-8 sm:px-8 sm:pt-20">
        <h1 className="animate-rise text-[length:var(--text-display-s)] leading-[1.05]">
          {t('exploreTitle')}
        </h1>
        <p className="mt-5 max-w-[60ch] animate-rise text-lg text-muted-foreground [animation-delay:60ms]">
          {t('exploreLede')}
        </p>
      </header>

      {/* One filter bar: search, goal, type and order in a row; readiness as signal chips under it. */}
      <div className="z-30 border-y border-border lg:sticky lg:top-16 bg-background/95 backdrop-blur-sm">
        <form
          role="search"
          action="/explore"
          className="mx-auto grid max-w-7xl gap-3 px-5 py-4 sm:flex sm:flex-wrap sm:items-center sm:px-8 sm:py-3"
        >
          <label className="relative min-w-0 flex-[1_1_18rem]">
            <span className="sr-only">{t('search')}</span>
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              name="q"
              type="search"
              defaultValue={q.q ?? ''}
              placeholder={t('searchPlaceholder')}
              className="field w-full pl-9"
            />
          </label>
          <label className={label}>
            {t('sdg')}
            <select name="sdg" defaultValue={q.sdg ?? ''} className="field w-full min-w-0 sm:max-w-56">
              <option value="">{t('any')}</option>
              {sdgs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} {s.title}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            {t('category')}
            <select name="category" defaultValue={q.category ?? ''} className="field w-full sm:w-auto">
              <option value="">{t('any')}</option>
              {CATEGORIES.map((k) => (
                <option key={k} value={k}>
                  {t(`categories.${k}`)}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            {te('sortBy')}
            {/* Unset means best match for a search, newest otherwise. */}
            <select name="sort" defaultValue={q.sort ?? ''} className="field w-full sm:w-auto">
              <option value="">{te(q.q ? 'sort.relevance' : 'sort.recent')}</option>
              {(q.q ? (['recent', 'readiness', 'active'] as const) : (['readiness', 'active'] as const)).map(
                (k) => (
                  <option key={k} value={k}>
                    {te(`sort.${k}`)}
                  </option>
                ),
              )}
            </select>
          </label>
          <label className={label}>
            {t('supportFilter')}
            <select name="support" defaultValue={q.support ?? ''} className="field w-full sm:w-auto">
              <option value="">{t('any')}</option>
              <option value="ANY">{t('supportAnyKind')}</option>
              {SUPPORT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`supportKinds.${k}`)}
                </option>
              ))}
            </select>
          </label>
          {ready !== 'any' && ready in READINESS && <input type="hidden" name="ready" value={ready} />}
          <Button type="submit" className="w-full sm:w-auto">
            {t('apply')}
          </Button>
          {filtered && (
            <Link
              href="/explore"
              className="inline-flex min-h-11 items-center justify-center px-1 text-sm text-muted-foreground underline decoration-signal decoration-2 underline-offset-4 hover:text-foreground"
            >
              {t('clear')}
            </Link>
          )}
        </form>
      </div>

      <div className="mx-auto max-w-7xl px-5 pt-8 pb-[var(--section-gap-s)] sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
          <nav aria-label={t('readiness')} className="min-w-0">
            <p className="text-sm text-muted-foreground">{t('readiness')}</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {(['any', '50', '78', '100'] as const).map((k) => {
                const on = k === ready;
                return (
                  <li key={k}>
                    <Link
                      href={readyHref(k)}
                      aria-current={on ? 'true' : undefined}
                      className={`inline-flex h-9 items-center gap-2.5 rounded-control border px-3 text-sm transition-colors duration-(--dur-micro) pointer-coarse:h-11 ${
                        on
                          ? 'border-foreground bg-foreground text-background'
                          : 'border-field text-ink-2 hover:border-foreground hover:text-foreground'
                      }`}
                    >
                      {k !== 'any' && (
                        <ReadinessSignal met={Math.round((Number(k) * 9) / 100)} className="h-1.5 gap-0.5" />
                      )}
                      {t(`readinessFilter.${k}`)}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <h2 id="results-h" className="font-display text-sm font-normal">
            {t('results', { count: res.total })}
          </h2>
        </div>
        {res.items.length === 0 ? (
          <EmptyState
            className="mt-8"
            seed={3}
            mood="concerned"
            title={t('emptyTitle')}
            body={t('emptyBody')}
            action={
              <Link href="/explore" className={buttonVariants({ variant: 'outline' })}>
                {t('clearFilters')}
              </Link>
            }
          />
        ) : (
          <ul aria-labelledby="results-h" className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {res.items.map((p, i) => (
              <Reveal as="li" key={p.slug} delay={(i % 3) * 0.05}>
                <ProjectCard p={p} contributors={people[p.slug]} pulse={pulse(p)} />
              </Reveal>
            ))}
          </ul>
        )}
        {pages > 1 && (
          <nav aria-label={t('pagination')} className="mt-12 flex items-center justify-center gap-2 text-sm">
            {res.page > 1 && (
              <Link href={pageHref(res.page - 1)} className={buttonVariants({ variant: 'outline' })}>
                {t('prev')}
              </Link>
            )}
            <span className="px-3 text-muted-foreground">{t('pageOf', { page: res.page, pages })}</span>
            {res.page < pages && (
              <Link href={pageHref(res.page + 1)} className={buttonVariants({ variant: 'outline' })}>
                {t('next')}
              </Link>
            )}
          </nav>
        )}
      </div>
    </main>
  );
}
