import { COUNTRY_CODES } from '@pipeline/contracts';
import { Download } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { getFormatter, getLocale, getMessages, getTranslations } from 'next-intl/server';
import { requireUser } from '@/server/actor';
import { getContainer } from '@/server/container';
import { CompanyProfileForm } from '../company-profile';
import { DpgIntent } from '../dpg-intent';
import { Lifecycle } from '../lifecycle';
import { Members } from '../members';
import { Repositories } from '../repositories';
import { Runs } from '../runs';
import { SettingsRow } from '../settings-row';
import { Support } from '../support';

/** Everything an owner sets up once or rarely: team, repositories, history, data and the project's lifecycle. */
export default async function ProjectSettings({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireUser(`/workspace/projects/${id}/settings`);
  const s = getContainer().services;
  const t = await getTranslations('Project');
  const tc = await getTranslations('Company');
  const tg = await getTranslations('DpgIntent');
  const ts = await getTranslations('Support');
  const format = await getFormatter();
  // The layout already 404s for non-members, so this cannot fail on access.
  const project = await s.projects.getForOwner(actor, id);
  const live = project.state === 'APPROVED' || project.state === 'SUSPENDED';
  const [team, history, repos, runs, requested, company] = await Promise.all([
    s.projects.listMembers(actor, id),
    s.admission.history(actor, id),
    s.github.listRepositories(actor, id).catch(() => []),
    live ? s.assessment.dashboard(actor, id).then((d) => d.runs) : Promise.resolve([]),
    s.github.installRequested(actor, id).catch(() => false),
    s.companyProfile.get(actor, id),
  ]);
  const me = actor.kind === 'user' ? project.members.find((m) => m.userId === actor.userId)?.role : undefined;
  const canEdit = me === 'OWNER' || me === 'MAINTAINER';
  const editable = project.state === 'DRAFT' || project.state === 'CHANGES_REQUESTED';

  return (
    <div className="space-y-10 [&>:first-child]:border-t-0 [&>:first-child]:pt-0">
      <div data-project-tour="settings-repositories">
        <SettingsRow id="repos-h" title={t('repositories')}>
          {editable && canEdit ? (
            <p className="max-w-[70ch] text-sm text-muted-foreground">{t('reposInSetup')}</p>
          ) : (
            <Repositories
              projectId={project.id}
              repos={repos}
              canManage={canEdit}
              requested={requested}
              locked={['SUBMITTED', 'SCREENING', 'UNDER_REVIEW'].includes(project.state)}
            />
          )}
        </SettingsRow>
      </div>

      <SettingsRow id="company-h" title={tc('title')} help={tc('settingsHelp')}>
        <CompanyProfileForm
          projectId={project.id}
          canEdit={canEdit}
          messages={(await getMessages()).Company as Record<string, unknown>}
          countries={await countryList()}
          roadmapStage={company.stage?.source === 'roadmap' ? company.stage.stage : null}
          initial={{
            // Until the founder answers, the stage starts from the maturity given at sign-up.
            stage: company.profile?.stage ?? company.stage?.stage ?? null,
            country: company.profile?.country ?? null,
            expansionCountries: company.profile?.expansionCountries ?? [],
            sector: company.profile?.sector ?? null,
            registration: company.profile?.registration ?? null,
            path: company.profile?.path ?? null,
          }}
        />
      </SettingsRow>

      <SettingsRow id="support-h" title={ts('title')} help={ts('help')}>
        <Support
          projectId={project.id}
          canEdit={canEdit}
          initial={{ kinds: project.supportNeeds, note: project.supportNote }}
          messages={(await getMessages()).Support as Record<string, unknown>}
        />
      </SettingsRow>

      {!editable && (
        <div data-project-tour="settings-dpg">
          <SettingsRow id="dpg-h" title={tg('title')} help={tg('question')}>
            <DpgIntent
              projectId={project.id}
              intent={project.dpgIntent}
              canEdit={canEdit}
              messages={(await getMessages()).DpgIntent as Record<string, unknown>}
            />
          </SettingsRow>
        </div>
      )}

      <div data-project-tour="settings-team">
        <Members projectId={project.id} team={team} myRole={me ?? null} />
      </div>

      {runs.length > 0 && <Runs runs={runs} />}

      {history.reviews.length > 0 && (
        <SettingsRow id="hist-h" title={t('history')}>
          <ol className="divide-y divide-border border-y border-border text-sm">
            {history.reviews.map((r, i) => (
              <li key={i} className="py-3">
                <span className="font-medium">{t(`decision.${r.decision}`)}</span>
                <span className="text-muted-foreground">
                  {' '}
                  · {format.dateTime(r.createdAt, { dateStyle: 'medium' })}
                </span>
                {r.rationale && <p className="mt-1 max-w-[70ch] whitespace-pre-wrap">{r.rationale}</p>}
              </li>
            ))}
          </ol>
        </SettingsRow>
      )}

      {me === 'OWNER' && (
        <SettingsRow id="data-h" title={t('dataTitle')} help={t('dataHelp')}>
          <a
            href={`/api/v1/projects/${id}/export`}
            download
            className={buttonVariants({ variant: 'outline' })}
          >
            <Download aria-hidden className="size-4" />
            {t('exportProject')}
          </a>
        </SettingsRow>
      )}

      {me === 'OWNER' && project.state !== 'SUBMITTED' && project.state !== 'SCREENING' && (
        <div className="border-t border-border pt-8 md:pl-[17rem]">
          <Lifecycle
            projectId={project.id}
            projectName={project.name}
            state={project.state}
            archivedByAdmin={project.archivedByAdmin}
            deletable={project.state === 'DRAFT' && !project.attestation}
          />
        </div>
      )}
    </div>
  );
}

async function countryList() {
  const locale = await getLocale();
  const names = new Intl.DisplayNames([locale], { type: 'region' });
  return COUNTRY_CODES.map((code) => ({ code, name: names.of(code) ?? code })).sort((a, b) =>
    a.name.localeCompare(b.name, locale),
  );
}
