import { ArrowRight, ArrowUpRight, BadgeCheck, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { AvatarStack } from '@/components/avatar-stack';
import { NavLinks } from '@/components/nav-links';
import { FollowButton } from '@/components/follow-button';
import { ShareLink } from '@/components/share-link';
import { Readiness } from '@/components/readiness';
import { buttonVariants } from '@/components/ui/button';
import { currentActor } from '@/server/actor';
import { getContainer } from '@/server/container';
import { loadProject, loadShowcase } from './_data';

/** Header and section tabs shared by a project's Overview and Showcase. */
export default async function ProjectLayout({
  params,
  children,
}: {
  params: Promise<{ slug: string }>;
  children: React.ReactNode;
}) {
  const { slug } = await params;
  const [p, showcase, contributors, owner] = await Promise.all([
    loadProject(slug),
    loadShowcase(slug),
    // A missing or unpublished project must still 404 through loadProject, not fail here first.
    getContainer()
      .services.activity.publicContributors(slug)
      .catch(() => ({ people: [], others: 0 })),
    getContainer()
      .services.owners.ofProject(slug)
      .catch(() => null),
  ]);
  const t = await getTranslations('Public');
  const actor = await currentActor();
  const following = await getContainer().services.contributors.isFollowing(actor, slug);
  const links = Object.entries((p.links ?? {}) as Record<string, string>).filter(([, v]) =>
    /^https?:\/\//.test(v),
  );
  const hasShowcase = !!showcase && (showcase.media.length > 0 || !!showcase.demoVideoUrl);
  const meta = [
    owner &&
      t.rich('by', {
        org: owner.kind === 'org' ? owner.name : (owner.name ?? `@${owner.handle}`),
        link: (chunks) => (
          <Link
            href={owner.kind === 'org' ? `/orgs/${owner.slug}` : `/contributors/${owner.handle}`}
            className="text-foreground underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
          >
            {chunks}
          </Link>
        ),
      }),
    p.category && t(`categories.${p.category}`),
    p.license,
  ].filter(Boolean);
  return (
    <main>
      <header className="border-b border-border">
        <div className="mx-auto max-w-7xl px-5 pt-8 pb-10 sm:px-8 sm:pb-14">
          <nav aria-label={t('breadcrumb')} className="text-sm text-muted-foreground">
            <Link href="/explore" className="inline-flex min-h-11 items-center hover:text-foreground">
              {t('exploreTitle')}
            </Link>
            <ChevronRight aria-hidden className="mx-1.5 inline size-3.5" />
            <span aria-current="page" className="text-foreground">
              {p.name}
            </span>
          </nav>
          <div className="mt-10 grid gap-10 lg:grid-cols-12 lg:items-end">
            {/* Who and what: name, one line on what it does, who runs it, then the ways in. */}
            <div className="min-w-0 animate-rise lg:col-span-7">
              <h1 className="text-[length:var(--text-display-s)] leading-[1.05]">{p.name}</h1>
              {p.summary && <p className="lead mt-5 max-w-[60ch] text-ink-2">{p.summary}</p>}
              <p className="mt-5 flex flex-wrap items-center gap-y-2 text-sm text-muted-foreground">
                <span className="mr-3 inline-flex items-center gap-1.5 text-signal-text">
                  <BadgeCheck aria-hidden className="size-4" />
                  {t('acceptedLabel')}
                </span>
                {meta.map((x, i) => (
                  <span key={i} className="border-l border-border px-3">
                    {x}
                  </span>
                ))}
              </p>
              <div className="mt-8 grid gap-2 sm:flex sm:flex-wrap sm:items-center">
                <Link href={`/tasks?project=${p.slug}`} className={buttonVariants({ size: 'lg' })}>
                  {t('contribute')}
                  <ArrowRight aria-hidden />
                </Link>
                {links.map(([k, v]) => (
                  <a
                    key={k}
                    href={v}
                    rel="noopener noreferrer nofollow"
                    target="_blank"
                    className={buttonVariants({ size: 'lg', variant: 'outline' })}
                  >
                    {t(`links.${k}`)}
                    <ArrowUpRight aria-hidden />
                  </a>
                ))}
                <FollowButton slug={p.slug} signedIn={actor.kind === 'user'} following={following} />
                <ShareLink path={`/projects/${p.slug}`} title={p.name} />
              </div>
              <div className="mt-6">
                <AvatarStack people={contributors.people} others={contributors.others} />
              </div>
            </div>
            {/* The centrepiece: where the project stands against the nine checks, if it is applying to be a DPG. */}
            {p.dpg && (
              <div className="min-w-0 animate-rise [animation-delay:120ms] lg:col-span-5">
                <div className="rounded-card border border-border bg-card p-6 sm:p-7">
                  <h2 className="text-sm font-normal text-muted-foreground">{t('readinessTitle')}</h2>
                  <div className="mt-5">
                    {p.assessment ? (
                      <Readiness metCount={p.assessment.metCount} readiness={p.assessment.readiness} />
                    ) : (
                      <p className="text-sm text-muted-foreground">{t('notAssessed')}</p>
                    )}
                  </div>
                  {p.assessment && (
                    <Link
                      href={`/projects/${slug}#checks`}
                      className="mt-6 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
                    >
                      {t('seeChecks')}
                      <ArrowRight aria-hidden className="size-4" />
                    </Link>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>
      {hasShowcase && (
        <div className="border-b border-border">
          <nav aria-label={t('tabsLabel')} className="mx-auto max-w-7xl px-5 sm:px-8">
            <NavLinks
              offset={-1}
              items={[
                { href: `/projects/${slug}`, label: t('overview'), exact: true },
                {
                  href: `/projects/${slug}/showcase`,
                  label: showcase.media.length
                    ? `${t('showcaseTab')} (${showcase.media.length})`
                    : t('showcaseTab'),
                },
              ]}
            />
          </nav>
        </div>
      )}
      {children}
    </main>
  );
}
