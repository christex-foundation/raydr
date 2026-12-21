import { CURRENT_STANDARD } from '@pipeline/dpg-standard';
import { ArrowRight, ChevronDown } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations as metaT } from 'next-intl/server';
import { pageMeta, siteUrl } from '@/lib/seo';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ActivityFeed } from '@/components/activity-feed';
import { Discussion } from '@/components/discussion/discussion';
import { ProjectUpdates } from '@/components/updates/project-updates';
import { JsonLd } from '@/components/json-ld';
import { FundingInterest } from '@/components/funding-interest';
import { currentActor } from '@/server/actor';
import { buttonVariants } from '@/components/ui/button';
import { Report } from '@/components/report';
import { Reveal } from '@/components/motion';
import { SdgTile } from '@/components/sdg-tile';
import { StatusBadge } from '@/components/status';
import { getContainer } from '@/server/container';
import { loadProject, loadShowcase } from './_data';
import { GitHubActivitySection } from './_github';

// Reads the database on every request (CDN caching is on the public API); never prerendered at build time.
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = await loadProject((await params).slug);
  const t = await metaT('Meta.project');
  return pageMeta(`/projects/${p.slug}`, p.name, p.summary || t('fallback', { name: p.name }));
}

export default async function ProjectProfile({ params }: { params: Promise<{ slug: string }> }) {
  const p = await loadProject((await params).slug);
  const t = await getTranslations('Public');
  const format = await getFormatter();
  const tm = await getTranslations('Milestones');
  const reached = await getContainer().services.roadmaps.publicDone(p.slug);
  const publicMilestones = await getContainer().services.milestones.publicMilestones(p.slug);
  const recognition = await getContainer().services.externalApplication.recognition(p.slug);
  const actor = await currentActor();
  const showcase = await loadShowcase(p.slug);
  const repo = await getContainer().services.publicDiscovery.github(p.slug);
  const ts = await getTranslations('Showcase.public');
  const funderOrgs =
    actor.kind === 'user'
      ? (await getContainer().services.organizations.listMine(actor))
          .filter(
            (m) => m.org.type === 'FUNDER' && m.org.verificationStatus === 'VERIFIED' && m.role !== 'MEMBER',
          )
          .map((m) => ({ id: m.org.id, name: m.org.name }))
      : [];
  const name = (id: string) => CURRENT_STANDARD.indicators.find((i) => i.id === id)?.name ?? id;
  const top = p.assessment?.indicators.filter((i) => !['9a', '9b', '9c'].includes(i.indicator)) ?? [];
  // The checks grouped by where they stand: what is met first, then what still needs work.
  const groups = (
    ['MET', 'PARTIAL', 'NOT_MET', 'HUMAN_VERIFICATION_REQUIRED', 'NOT_ASSESSED', 'NOT_APPLICABLE'] as const
  )
    .map((key) => ({ key, items: top.filter((i) => i.status === key) }))
    .filter((g) => g.items.length > 0);
  // What is missing and what would fix it, per indicator (#90), merged across its rules.
  const findingsOf = (id: string) => {
    const fs = p.assessment?.findings.filter((f) => f.indicator === id) ?? [];
    return {
      gaps: [...new Set(fs.flatMap((f) => f.gaps))],
      actions: [...new Set(fs.flatMap((f) => f.actions))],
    };
  };
  const hasFindings = top.some((i) => i.status !== 'MET' && findingsOf(i.indicator).gaps.length > 0);
  const section = 'border-t border-border pt-10';
  const source = (p.links as { source?: string } | null)?.source;
  return (
    <>
      <JsonLd
        data={{
          '@type': 'SoftwareSourceCode',
          name: p.name,
          description: p.summary ?? undefined,
          url: new URL(`/projects/${p.slug}`, siteUrl()).href,
          codeRepository: repo?.url ?? (source && /^https:\/\//i.test(source) ? source : undefined),
          license: p.license ?? undefined,
          ...(p.ownerOrg && { author: { '@type': 'Organization', name: p.ownerOrg.name } }),
        }}
      />
      <div className="mx-auto grid max-w-7xl gap-x-16 gap-y-12 px-5 py-12 sm:px-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-14">
          {/* What the project is comes first; then how ready it is, how to help, and what's happening. */}
          {(p.problem || p.intendedUsers) && (
            <section aria-labelledby="about-h">
              <h2 id="about-h" className="text-lg">
                {t('aboutProject')}
              </h2>
              <div className="mt-6 grid gap-8 md:grid-cols-2">
                {p.problem && (
                  <div>
                    <h3 className="font-sans text-sm font-semibold text-muted-foreground">{t('problem')}</h3>
                    <p className="mt-2 max-w-[65ch] whitespace-pre-wrap">{p.problem}</p>
                  </div>
                )}
                {p.intendedUsers && (
                  <div>
                    <h3 className="font-sans text-sm font-semibold text-muted-foreground">
                      {t('intendedUsers')}
                    </h3>
                    <p className="mt-2 max-w-[65ch] whitespace-pre-wrap">{p.intendedUsers}</p>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Only a project applying to be a DPG is measured against the standard in public. */}
          {p.dpg && (
            <section
              id="checks"
              aria-labelledby="readiness-h"
              className={`scroll-mt-24 ${p.problem || p.intendedUsers ? section : ''}`}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                <h2 id="readiness-h" className="text-lg">
                  {t('checksTitle')}
                </h2>
                {p.assessment?.assessedAt && (
                  <p className="text-sm text-muted-foreground">
                    {t('assessedOn', {
                      date: format.dateTime(p.assessment.assessedAt, { dateStyle: 'medium' }),
                      version: p.assessment.standardVersion,
                    })}
                  </p>
                )}
              </div>
              {/* A check is queued or running (#91): say so, so a visitor knows these results are about to change. */}
              {p.checking && (
                <p role="status" className="mt-3 flex items-center gap-2.5 text-sm text-ink-2">
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-full bg-signal motion-safe:animate-pulse"
                  />
                  {p.assessment ? t('checkingNow') : t('checkingFirst')}
                </p>
              )}
              {hasFindings && (
                <p className={`${p.checking ? 'mt-1' : 'mt-3'} max-w-[65ch] text-sm text-muted-foreground`}>
                  {t('findingsHint')}
                </p>
              )}
              {p.assessment ? (
                // Fixed columns, not CSS columns: opening a check must never move groups between columns.
                <div className="mt-6 grid items-start gap-x-10 gap-y-8 sm:grid-cols-2">
                  {[
                    groups.filter((g) => g.key === 'MET' || g.key === 'NOT_APPLICABLE'),
                    groups.filter((g) => g.key !== 'MET' && g.key !== 'NOT_APPLICABLE'),
                  ]
                    .filter((col) => col.length > 0)
                    .map((col, n) => (
                      <div key={n} className="grid gap-8">
                        {col.map((g) => (
                          <div key={g.key} className="min-w-0">
                            <h3 className="flex max-w-none items-center justify-between gap-3 border-b border-foreground pb-2 font-sans text-base">
                              <StatusBadge status={g.key} />
                              <span className="font-display text-sm text-muted-foreground" data-num>
                                {g.items.length}
                              </span>
                            </h3>
                            <ol className="divide-y divide-border">
                              {g.items.map((i) => {
                                const f = g.key === 'MET' ? null : findingsOf(i.indicator);
                                const num = (
                                  <span
                                    className="w-4 shrink-0 text-right font-display text-muted-foreground"
                                    data-num
                                  >
                                    {i.indicator}
                                  </span>
                                );
                                if (!f || (!f.gaps.length && !f.actions.length))
                                  return (
                                    <li
                                      key={i.indicator}
                                      className="flex min-h-11 items-center gap-3 py-2.5 text-sm"
                                    >
                                      {num}
                                      <span className="min-w-0">{name(i.indicator)}</span>
                                    </li>
                                  );
                                const list = (label: string, items: string[]) =>
                                  items.length > 0 && (
                                    <div>
                                      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
                                      <ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink-2 marker:text-muted-foreground">
                                        {items.map((x) => (
                                          <li key={x}>{x}</li>
                                        ))}
                                      </ul>
                                    </div>
                                  );
                                return (
                                  <li key={i.indicator}>
                                    <details className="faq group/f">
                                      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 py-2.5 text-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
                                        {num}
                                        <span className="min-w-0 flex-1 underline decoration-muted-foreground/50 decoration-dotted underline-offset-4 group-open/f:font-medium group-open/f:text-foreground group-open/f:no-underline">
                                          {name(i.indicator)}
                                        </span>
                                        <ChevronDown
                                          aria-hidden
                                          className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open/f:rotate-180"
                                        />
                                      </summary>
                                      <div className="mb-3 ml-2 space-y-3 border-l border-border pt-1 pb-1 pl-[1.25rem] text-sm">
                                        {list(t('findingsMissing'), f.gaps)}
                                        {list(t('findingsFix'), f.actions)}
                                      </div>
                                    </details>
                                  </li>
                                );
                              })}
                            </ol>
                          </div>
                        ))}
                      </div>
                    ))}
                </div>
              ) : (
                !p.checking && <p className="mt-4 text-muted-foreground">{t('notAssessed')}</p>
              )}
            </section>
          )}

          {/* Gaps turn into tasks: the way to help sits right under them. */}
          <section
            aria-labelledby="help-h"
            className="flex flex-wrap items-center justify-between gap-6 rounded-card border border-border bg-secondary p-6 sm:p-8"
          >
            <div className="max-w-[52ch]">
              <h2 id="help-h" className="text-lg">
                {t('helpTitle')}
              </h2>
              <p className="mt-2 text-ink-2">{t('helpBody')}</p>
              {/* The owner's own ask (#94): what kind of help, in their words. */}
              {p.supportNeeds.length > 0 && (
                <div className="mt-5 space-y-2 border-l-2 border-primary pl-4">
                  <p className="font-medium">
                    {t('supportAsked', {
                      kinds: format.list(p.supportNeeds.map((k) => t(`supportKinds.${k}`))),
                    })}
                  </p>
                  {p.supportNote && <p className="whitespace-pre-wrap text-ink-2">{p.supportNote}</p>}
                </div>
              )}
            </div>
            <Link href={`/tasks?project=${p.slug}`} className={buttonVariants({ size: 'lg' })}>
              {t('helpCta')}
              <ArrowRight aria-hidden />
            </Link>
          </section>

          {showcase && showcase.media.length > 0 && (
            <section aria-labelledby="showcase-h" className={`${section} space-y-5`}>
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 id="showcase-h" className="text-lg">
                  {ts('title')}
                </h2>
                <Link
                  href={`/projects/${p.slug}/showcase`}
                  className="group inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
                >
                  {t('seeAllImages', { n: showcase.media.length })}
                  <ArrowRight
                    aria-hidden
                    className="size-4 transition-transform group-hover:translate-x-0.5"
                  />
                </Link>
              </div>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {showcase.media.slice(0, 4).map((m, n) => (
                  <Reveal as="li" key={m.id} delay={n * 0.05}>
                    <Link
                      href={`/projects/${p.slug}/showcase`}
                      className="card-fx group block aspect-[16/10] overflow-hidden rounded-card border border-border bg-card hover:border-field"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- re-encoded and sized by our own route */}
                      <img
                        src={`/api/v1/public/media/${m.id}?size=thumb`}
                        alt={m.caption || ts('alt', { project: p.name, n: n + 1 })}
                        loading="lazy"
                        decoding="async"
                        className={`h-full w-full transition-transform duration-700 ease-(--ease-out) group-hover:scale-[1.03] ${
                          m.kind === 'MOBILE' ? 'object-contain py-2' : 'object-cover object-top'
                        }`}
                      />
                    </Link>
                  </Reveal>
                ))}
              </ul>
            </section>
          )}

          {/* GitHub is the lead progress signal (PRD v2 FR 15): right after readiness, above other updates. */}
          {repo && (
            <Reveal className={section}>
              <GitHubActivitySection repo={repo} />
            </Reveal>
          )}

          {/* Its work on Raydr, in the same three boxes as the GitHub activity above. */}
          <Reveal className={section}>
            <ActivityFeed feed={await getContainer().services.activity.publicFeed(p.slug)} />
          </Reveal>

          {/* The team's own updates rank below GitHub activity (PRD v2). Renders nothing while there are none. */}
          <ProjectUpdates slug={p.slug} className={section} />

          <Reveal className={section}>
            <Discussion slug={p.slug} />
          </Reveal>
        </div>

        <aside className="space-y-8 lg:sticky lg:top-24 lg:self-start">
          {funderOrgs.length > 0 ? (
            <FundingInterest slug={p.slug} orgs={funderOrgs} />
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('fundingHow')}{' '}
              <Link
                href="/workspace/orgs/new"
                className="text-foreground underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
              >
                {t('fundingHowLink')}
              </Link>
            </p>
          )}
          {recognition && (
            <p role="status" className="rounded-card border border-border bg-card p-5 text-sm">
              {t('recognized')}{' '}
              <a
                href={recognition.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
              >
                {t('registryEntry')}
              </a>
            </p>
          )}
          {/* Official DPG Registry status is a separate field, shown only once verified (P3.8). */}
          {p.dpgRegistryStatus && (
            <section aria-labelledby="registry-h">
              <h2 id="registry-h" className="font-sans text-sm text-muted-foreground">
                {t('registryTitle')}
              </h2>
              <p className="mt-1">{String(p.dpgRegistryStatus)}</p>
            </section>
          )}
          <section aria-labelledby="glance-h">
            <h2 id="glance-h" className="text-base">
              {t('atAGlance')}
            </h2>
            <dl className="mt-3 divide-y divide-border border-y border-border text-sm">
              {(
                [
                  [t('owner'), p.ownerOrg?.name],
                  [t('category'), p.category && t(`categories.${p.category}`)],
                  [t('license'), p.license],
                ] as const
              )
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 py-2.5">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="text-right">{v}</dd>
                  </div>
                ))}
            </dl>
            {p.sdgs.length > 0 && (
              <ul aria-label={t('sdgs')} className="mt-4 space-y-2 text-sm">
                {p.sdgs.map((s) => (
                  <li key={s.id} className="flex items-start gap-2">
                    <SdgTile id={s.id} title={s.title} size="sm" />
                    <span className="pt-0.5 text-ink-2">{s.title}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {reached.length > 0 && (
            <section aria-labelledby="reached-h">
              <h2 id="reached-h" className="text-base">
                {t('reached')}
              </h2>
              <ol className="mt-3 divide-y divide-border border-y border-border">
                {reached.map((m) => (
                  <li key={m.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                    <span>{m.title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {m.verification === 'VERIFIED' && m.verifiedAt
                        ? t('reachedVerified', {
                            date: format.dateTime(m.verifiedAt, { dateStyle: 'medium' }),
                          })
                        : t('reachedSelf')}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="mt-3 text-xs text-muted-foreground">{t('reachedNote')}</p>
            </section>
          )}
          {publicMilestones.length > 0 && (
            <section aria-labelledby="ms-h">
              <h2 id="ms-h" className="text-base">
                {t('fundedMilestones')}
              </h2>
              <ol className="mt-3 divide-y divide-border border-y border-border">
                {publicMilestones.map((m) => (
                  <li key={m.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                    <span>{m.title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{tm(`state.${m.state}`)}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-3 text-xs text-muted-foreground">{t('fundedNote')}</p>
            </section>
          )}
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Report targetType="PROJECT" targetId={p.slug} />
          </div>
        </aside>
      </div>
    </>
  );
}
