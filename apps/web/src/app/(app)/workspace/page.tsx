import { ArrowRight, ChevronRight, Plus } from 'lucide-react';
import { ReadinessSignal } from '@/components/brand/readiness-signal';
import { Dit } from '@/components/brand/dit';
import Link from 'next/link';
import { Reveal } from '@/components/motion';
import { getTranslations } from 'next-intl/server';
import { ProjectState } from '@/components/project-state';
import { buttonVariants } from '@/components/ui/button';
import { requireUser } from '@/server/actor';
import { getContainer } from '@/server/container';
import { EmptyState } from '@/components/empty-state';
import { projectHref } from '@/lib/project-href';
import { WorkspaceTour } from './workspace-tour';
import { SkipSetup } from './skip-setup';

export default async function Workspace({ searchParams }: { searchParams: Promise<{ joined?: string }> }) {
  const actor = await requireUser('/workspace');
  const { joined: joinedId } = await searchParams;
  const t = await getTranslations('Workspace');
  const s = getContainer().services;
  const [projects, orgs, nudge, offerTour, setup] = await Promise.all([
    s.projects.listMine(actor),
    s.organizations.listMine(actor),
    s.owners.profileNudge(actor),
    s.identity.hasPendingWorkspaceTour(actor),
    s.contributors.needsSetup(actor),
  ]);
  // Readiness for the live projects this person can manage; anything else (or a failed read) shows no signal.
  const readiness = new Map(
    await Promise.all(
      projects
        .filter(
          (p) =>
            (p.state === 'APPROVED' || p.state === 'SUSPENDED') &&
            (p.members[0]?.role === 'OWNER' || p.members[0]?.role === 'MAINTAINER'),
        )
        .map(async (p) => {
          const d = await s.assessment.dashboard(actor, p.id).catch(() => null);
          return [p.id, d?.current?.readiness != null ? (d.current.metCount ?? 0) : null] as const;
        }),
    ),
  );
  const tr = await getTranslations('Readiness');
  const td = await getTranslations('Dashboard');
  const row = 'group flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4';
  // Arriving from an accepted invitation: only ever names a project this person is really a member of.
  const joined = projects.find((p) => p.id === joinedId);
  const joinedHref = joined && projectHref(joined);
  return (
    <main className="space-y-10">
      <header className="animate-rise flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-medium tracking-[-0.02em] sm:text-3xl">{t('title')}</h1>
          <p className="mt-2 text-muted-foreground">{t('lede')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <WorkspaceTour offerTour={offerTour} />
          <Link href="/workspace/projects/new" className={buttonVariants({ size: 'lg' })}>
            <Plus aria-hidden />
            {t('newProject')}
          </Link>
        </div>
      </header>
      {joined && (
        <aside
          role="status"
          className="animate-rise flex flex-col gap-5 rounded-card border border-primary/25 bg-primary/[0.04] p-5 sm:flex-row sm:items-center sm:p-6"
        >
          <Dit mood="happy" className="size-14 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="font-medium text-balance">
              {t('joinedTitle', {
                name: joined.name,
                role: t(`roles.${joined.members[0]?.role ?? 'COLLABORATOR'}`),
              })}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t(joinedHref ? 'joinedPublic' : 'joinedPrivate')}
            </p>
          </div>
          {joinedHref && (
            <Link href={joinedHref} className={`${buttonVariants({ size: 'lg' })} shrink-0`}>
              {t('joinedOpen')}
              <ArrowRight aria-hidden />
            </Link>
          )}
        </aside>
      )}
      {setup && !nudge && (
        <aside
          aria-labelledby="setup-h"
          className="flex flex-col gap-5 rounded-card border border-primary/25 bg-primary/[0.04] p-5 sm:flex-row sm:items-center sm:p-6"
        >
          <Dit mood="happy" className="size-14 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1">
            <h2 id="setup-h" className="font-medium text-balance">
              {t('setupTitle')}
            </h2>
            <p className="text-sm text-muted-foreground">{t('setupBody')}</p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <SkipSetup label={t('setupSkip')} />
            <Link href="/workspace/welcome" className={buttonVariants({ size: 'lg' })}>
              {t('setupAction')}
              <ArrowRight aria-hidden />
            </Link>
          </div>
        </aside>
      )}
      {nudge && (
        // Stays until the profile can show their accepted projects; the inbox notice is the one-time ping.
        <aside
          aria-labelledby="share-h"
          className="flex flex-col gap-5 rounded-card border border-primary/25 bg-primary/[0.04] p-5 sm:flex-row sm:items-center sm:p-6"
        >
          <Dit mood="happy" className="size-14 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1">
            <h2 id="share-h" className="font-medium text-balance">
              {t(nudge.kind === 'create' ? 'shareCreateTitle' : 'shareProjectsTitle', {
                count: nudge.projects,
              })}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t(nudge.kind === 'create' ? 'shareCreateBody' : 'shareProjectsBody')}
            </p>
          </div>
          <Link href="/workspace/profile" className={`${buttonVariants({ size: 'lg' })} shrink-0`}>
            {t(nudge.kind === 'create' ? 'shareCreateAction' : 'shareProjectsAction')}
            <ArrowRight aria-hidden />
          </Link>
        </aside>
      )}
      <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <section data-workspace-tour="projects" aria-labelledby="projects-h" className="min-w-0 space-y-4">
          <h2 id="projects-h" className="text-lg font-medium">
            {t('projects')}
          </h2>
          {projects.length === 0 ? (
            <EmptyState
              seed={11}
              title={t('noProjectsTitle')}
              body={t('noProjectsBody')}
              action={
                <Link href="/workspace/projects/new" className={buttonVariants()}>
                  {t('newProject')}
                </Link>
              }
            />
          ) : (
            <ul className="divide-y divide-border rounded-card border border-border bg-card">
              {projects.map((p, i) => {
                const met = readiness.get(p.id);
                return (
                  <Reveal as="li" key={p.id} delay={i * 0.04}>
                    <ProjectRow
                      href={projectHref(p)}
                      className={row}
                      name={p.name}
                      note={t(`roles.${p.members[0]?.role ?? 'COLLABORATOR'}`)}
                      notLinked={t('notPublicYet')}
                      state={p.state}
                      signal={
                        met === undefined || !p.dpgIntent ? null : (
                          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                            <ReadinessSignal met={met ?? 0} className="h-2 gap-1" />
                            {met === null ? td('notAssessed') : tr('count', { met, total: 9 })}
                          </span>
                        )
                      }
                    />
                  </Reveal>
                );
              })}
            </ul>
          )}
        </section>
        <div className="space-y-8 lg:border-l lg:border-border lg:pl-8">
          <section data-workspace-tour="organizations" aria-labelledby="orgs-h" className="space-y-4">
            <h2 id="orgs-h" className="text-lg font-medium">
              {t('orgs')}
            </h2>
            {orgs.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('noOrgs')}</p>
            ) : (
              <ul className="divide-y divide-border border-y border-border">
                {orgs.map((m) => (
                  <li key={m.org.id}>
                    <Link
                      href={`/workspace/orgs/${m.org.id}`}
                      className="flex items-center justify-between gap-3 py-3 text-sm hover:text-signal-text"
                    >
                      <span className="truncate font-medium">{m.org.name}</span>
                      <span className="shrink-0 text-muted-foreground">{t(`orgRoles.${m.role}`)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/workspace/orgs/new" className={buttonVariants({ variant: 'outline' })}>
              {t('newOrg')}
            </Link>
          </section>
          <section
            data-workspace-tour="funding"
            aria-labelledby="funding-h"
            className="space-y-3 border-t border-border pt-6"
          >
            <h2 id="funding-h" className="text-lg font-medium">
              {t('fundingTitle')}
            </h2>
            <p className="text-sm text-muted-foreground">{t('fundingHelp')}</p>
            <Link
              href="/explore"
              className="inline-flex items-center gap-2 text-sm font-medium text-signal-text hover:underline"
            >
              {t('exploreProjects')}
              <ArrowRight aria-hidden className="size-4" />
            </Link>
          </section>
        </div>
      </div>
    </main>
  );
}

/** A project in the list. Without somewhere to go it is a plain row that says why, not a link to a 404. */
function ProjectRow({
  href,
  className,
  name,
  note,
  notLinked,
  state,
  signal,
}: {
  href: string | null;
  className: string;
  name: string;
  note: string;
  notLinked: string;
  state: Parameters<typeof ProjectState>[0]['state'];
  signal: React.ReactNode;
}) {
  const body = (
    <>
      <span className="min-w-0 space-y-1.5">
        <span className="block truncate font-heading text-base font-medium">{name}</span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <ProjectState state={state} />
          {href ? note : `${note} · ${notLinked}`}
        </span>
      </span>
      <span className="flex min-w-0 items-center gap-4">
        {signal}
        {href && (
          <ChevronRight
            aria-hidden
            className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          />
        )}
      </span>
    </>
  );
  return href ? (
    <Link href={href} className={`${className} transition-colors hover:bg-accent/50`}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}
