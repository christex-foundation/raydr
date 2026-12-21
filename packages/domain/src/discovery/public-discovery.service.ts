import type { PublicSort, UnitOfWork } from '@pipeline/db';
import { CURRENT_STANDARD } from '@pipeline/dpg-standard';
import { systemClock, type Clock } from '../ports/clock';
import type { GitHubActivity } from '../ports/github';
import { NotFoundError } from '../shared/errors';

export const PUBLIC_PAGE_SIZE = 24;
/** "Recent" activity on cards and for the most-active sort. */
export const ACTIVITY_DAYS = 30;

/**
 * Public reads (no actor): approved + public projects only, through whitelisted projections. A hidden project and
 * a missing one give the same 404.
 */
export function createPublicDiscoveryService({
  uow,
  clock = systemClock,
}: {
  uow: Pick<UnitOfWork, 'read'>;
  clock?: Clock;
}) {
  // Readiness is Pipeline's internal assessment; official DPG Registry status is separate (P3.8) and never inferred.
  // Only a project whose owner plans to apply is measured against the standard in public: no score on its page,
  // in Explore, in the public API or in the open datasets.
  const assessmentOf = (
    runs: { readiness: number | null; metCount: number | null; completedAt: Date | null }[],
    dpgIntent: boolean | null,
  ) => {
    const r = runs[0];
    return dpgIntent && r && r.readiness !== null
      ? {
          readiness: r.readiness,
          metCount: r.metCount ?? 0,
          outOf: 9,
          assessedAt: r.completedAt,
          kind: 'internal' as const,
        }
      : null;
  };
  // A wide image makes a better card cover than a tall phone screen; fall back to whatever comes first.
  const showcaseOf = (media: { id: string; kind: string }[]) => ({
    count: media.length,
    cover: media.find((m) => m.kind !== 'MOBILE') ?? media[0] ?? null,
  });
  return {
    async list(f: {
      q?: string;
      sdgId?: number;
      category?: string;
      readinessMin?: number;
      readinessMax?: number;
      support?: string;
      ownerUserId?: string;
      ownerOrgId?: string;
      sort?: PublicSort;
      page?: number;
    }) {
      const page = Math.max(1, Math.min(f.page ?? 1, 500));
      const q = f.q?.trim().slice(0, 200) || undefined;
      const { total, items } = await uow.read.publicProjects.list({
        ...f,
        q,
        page,
        pageSize: PUBLIC_PAGE_SIZE,
        activeSince: new Date(clock.now().getTime() - ACTIVITY_DAYS * 86_400_000),
      });
      return {
        page,
        pageSize: PUBLIC_PAGE_SIZE,
        total,
        items: items.map(({ assessmentRuns, sdgs, media, _count, dpgIntent, ...p }) => ({
          ...p,
          dpg: dpgIntent === true,
          comments: _count.comments,
          recentContributions: _count.contributions,
          sdgs: sdgs.map((s) => ({ id: s.sdgId, code: s.sdg.code, title: s.sdg.title })),
          assessment: assessmentOf(assessmentRuns, dpgIntent),
          showcase: showcaseOf(media),
        })),
      };
    },

    /** The public repository behind a project and its recent GitHub work; null when there is none to show. */
    async github(slug: string) {
      const r = await uow.read.publicProjects.repositoryBySlug(slug);
      if (!r) return null;
      return {
        fullName: r.fullName,
        url: `https://github.com/${r.fullName}`,
        defaultBranch: r.defaultBranch,
        activity: r.activity as GitHubActivity | null,
        activityAt: r.activityAt,
      };
    },

    async getBySlug(slug: string) {
      const p = await uow.read.publicProjects.findBySlug(slug);
      if (!p) throw new NotFoundError('project.not_found');
      const { assessmentRuns, sdgs, media, _count, dpgIntent, ...rest } = p;
      const run = assessmentRuns[0];
      const assessment = assessmentOf(assessmentRuns, dpgIntent);
      // Per indicator, what is missing and what is left (#90). Never owner answers (human attestations), never
      // Raydr's own checks (they aren't part of the standard shown here), never which file looks like a secret.
      const findings = (run?.rules ?? []).flatMap((r) => {
        const rule = CURRENT_STANDARD.rules.find((x) => x.id === r.ruleId);
        if (!rule || rule.raydr || r.ruleType === 'human_attestation' || r.ruleId === 'I8.no_secret_files')
          return [];
        if (!r.gaps.length && !r.recommendedActions.length) return [];
        return [{ indicator: r.indicator, gaps: r.gaps, actions: r.recommendedActions }];
      });
      return {
        ...rest,
        /** Plans to apply to the DPG Registry; only then is there a readiness score. */
        dpg: dpgIntent === true,
        sdgs: sdgs.map((s) => ({ id: s.sdgId, code: s.sdg.code, title: s.sdg.title })),
        assessment: assessment && {
          ...assessment,
          standardVersion: run!.standardVersion,
          indicators: run!.indicators,
          findings,
        },
        /** A check is queued or running; only shown where the score is (#91). */
        checking: dpgIntent === true && _count.assessmentRuns > 0,
        dpgRegistryStatus: null,
        showcase: showcaseOf(media),
      };
    },
  };
}
export type PublicDiscoveryService = ReturnType<typeof createPublicDiscoveryService>;
