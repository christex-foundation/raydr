import { ANONYMOUS, DomainError } from '@pipeline/domain';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { buttonVariants } from '@/components/ui/button';
import { requireUser } from '@/server/actor';
import { getContainer } from '@/server/container';
import { Dashboard } from './dashboard';
import { Lifecycle } from './lifecycle';
import { Repositories } from './repositories';
import { Wizard } from './wizard';
import { ProjectActivity } from './activity';
import { FirstSteps } from './first-steps';
import { FundingList } from '@/components/funding-list';

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ indicator?: string }>;
}) {
  const { id } = await params;
  const { indicator } = await searchParams;
  const actor = await requireUser(`/workspace/projects/${id}`);
  const s = getContainer().services;
  const t = await getTranslations('Project');
  const tc = await getTranslations('Company');
  let project;
  try {
    project = await s.projects.getForOwner(actor, id);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'project.not_found') notFound();
    throw e;
  }
  const [admission, sdgs, repos, activity, funding, requested, company, plan] = await Promise.all([
    s.admission.history(actor, id),
    s.sdgs.list(ANONYMOUS),
    s.github.listRepositories(actor, id).catch(() => []),
    s.activity.projectFeed(actor, id).catch(() => null),
    s.funding.listForProject(actor, id).catch(() => []),
    s.github.installRequested(actor, id).catch(() => false),
    s.companyProfile.get(actor, id).catch(() => null),
    s.roadmaps.list(actor, id).catch(() => null),
  ]);
  const stageNow = plan?.roadmaps.find((r) => r.status === 'CURRENT');
  const onRoadmap = (stageNow?.milestones ?? []).filter((m) => m.state === 'PLANNED' || m.state === 'DONE');
  const me = actor.kind === 'user' ? project.members.find((m) => m.userId === actor.userId)?.role : undefined;
  const editable = project.state === 'DRAFT' || project.state === 'CHANGES_REQUESTED';
  const canEdit = me === 'OWNER' || me === 'MAINTAINER';
  const lastReview = admission.reviews.at(-1);

  const live = project.state === 'APPROVED' || project.state === 'SUSPENDED';
  const history =
    funding.length > 0 || (activity && project.state !== 'DRAFT') ? (
      <>
        <FundingList rows={funding} />
        {activity && project.state !== 'DRAFT' && <ProjectActivity feed={activity} />}
      </>
    ) : null;

  return (
    // A live project reads as work on the left and its history beside it; every other state is one column.
    <div className={live ? 'grid gap-12 lg:grid-cols-[minmax(0,1fr)_20rem]' : 'space-y-10'}>
      <div className="min-w-0 space-y-10">
        {/* Asked once: the prompt goes away after the first save, even a blank one. */}
        {canEdit && company && !company.profile && project.state !== 'ARCHIVED' && (
          <section
            aria-labelledby="company-prompt-h"
            className="rounded-card border border-border bg-card p-5"
          >
            <h2 id="company-prompt-h" className="text-lg font-medium">
              {tc('promptTitle')}
            </h2>
            <p className="mt-1 max-w-[70ch] text-sm text-muted-foreground">{tc('promptBody')}</p>
            <Link
              href={`/workspace/projects/${id}/settings#company-h`}
              className={buttonVariants({ variant: 'outline', className: 'mt-4' })}
            >
              {tc('promptAction')}
            </Link>
          </section>
        )}
        {/* Stays until the owner closes it once their first task exists, so they see every step done (#253). */}
        {stageNow &&
        project.state === 'APPROVED' &&
        canEdit &&
        (!onRoadmap.some((m) => m.tasks.length) || !(await cookies()).has(`first-steps-${id}`)) ? (
          <FirstSteps projectId={id} stage={stageNow.stage} milestones={stageNow.milestones} />
        ) : (
          stageNow && (
            <Link
              href={`/workspace/projects/${id}/roadmap`}
              className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 rounded-card border border-border bg-card p-5 hover:bg-accent/50"
            >
              <span>
                <span className="block text-xs text-muted-foreground">{tc('stageNow')}</span>
                <span className="text-lg font-medium">{tc(`stages.${stageNow.stage}`)}</span>
              </span>
              <span className="text-sm text-muted-foreground">
                {tc('milestonesDone', {
                  done: onRoadmap.filter((m) => m.state === 'DONE').length,
                  total: onRoadmap.length,
                })}
              </span>
            </Link>
          )
        )}
        {project.state === 'ARCHIVED' && me === 'OWNER' && (
          <Lifecycle
            projectId={project.id}
            projectName={project.name}
            state={project.state}
            archivedByAdmin={project.archivedByAdmin}
            deletable={false}
          />
        )}

        {project.state === 'CHANGES_REQUESTED' && lastReview?.rationale && (
          <section role="status" className="rounded-card border border-warn/40 bg-warn/8 p-5">
            <h2 className="text-lg font-medium">{t('changesRequested')}</h2>
            <p className="mt-1 max-w-[70ch] text-sm whitespace-pre-wrap">{lastReview.rationale}</p>
          </section>
        )}

        {editable && canEdit ? (
          <div data-project-tour="overview-summary">
            <Wizard
              project={{
                id: project.id,
                revision: project.revision,
                name: project.name,
                summary: project.summary,
                problem: project.problem,
                intendedUsers: project.intendedUsers,
                category: project.category,
                maturity: project.maturity,
                license: project.license,
                dpgIntent: project.dpgIntent,
                links: (project.links ?? {}) as Record<string, string>,
                sdgs: project.sdgs,
              }}
              sdgOptions={sdgs.map((x) => ({ id: x.id, label: `${x.code} ${x.title}` }))}
              attested={project.attestation?.textVersion === project.attestationRequired.version}
              attestation={project.attestationRequired}
              isOwner={me === 'OWNER'}
              hasRepository={repos.length > 0}
              repositories={
                <Repositories
                  projectId={project.id}
                  repos={repos}
                  canManage={me === 'OWNER' || me === 'MAINTAINER'}
                  requested={requested}
                />
              }
            />
          </div>
        ) : ['SUBMITTED', 'SCREENING', 'UNDER_REVIEW'].includes(project.state) ? (
          <section className="rounded-card border border-field bg-paper-3 p-5">
            <h2 className="text-lg font-medium">{t('inReview')}</h2>
            <p className="mt-1 max-w-[70ch] text-sm text-muted-foreground">{t('inReviewHelp')}</p>
          </section>
        ) : project.state === 'REJECTED' ? (
          <section className="rounded-card border border-border bg-card p-5">
            <h2 className="text-lg font-medium">{t('rejected')}</h2>
            {lastReview?.rationale && (
              <p className="mt-1 max-w-[70ch] text-sm whitespace-pre-wrap">{lastReview.rationale}</p>
            )}
          </section>
        ) : project.state === 'APPROVED' || project.state === 'SUSPENDED' ? (
          <Dashboard
            data={await s.assessment.dashboard(actor, id)}
            canEdit={canEdit}
            openIndicator={indicator}
          />
        ) : null}
      </div>
      {history && (
        <aside className={live ? 'space-y-10 lg:border-l lg:border-border lg:pl-8' : 'space-y-10'}>
          {history}
        </aside>
      )}
    </div>
  );
}
