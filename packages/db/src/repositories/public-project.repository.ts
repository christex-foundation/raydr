import type { DbClient } from '../client';
import type { Prisma } from '../generated/prisma/client';

/** The only projects the public may ever see. */
const PUBLIC_WHERE = { state: 'APPROVED', visibility: 'PUBLIC' } satisfies Prisma.ProjectWhereInput;

const currentRun = {
  where: { isCurrent: true },
  take: 1,
  select: {
    readiness: true,
    metCount: true,
    standardVersion: true,
    completedAt: true,
    indicators: { select: { indicator: true, status: true }, orderBy: { indicator: 'asc' } },
  },
} satisfies Prisma.Project$assessmentRunsArgs;

/** Whitelisted public projection: adding a field here makes it public, so keep it short and deliberate. */
const publicCard = {
  slug: true,
  name: true,
  summary: true,
  category: true,
  dpgIntent: true,
  maturity: true,
  // What help the owner asked for (#94, #95); empty when not asking.
  supportNeeds: true,
  approvedAt: true,
  sdgs: { select: { sdgId: true, sdg: { select: { code: true, title: true } } }, orderBy: { sdgId: 'asc' } },
  assessmentRuns: { ...currentRun, select: { readiness: true, metCount: true, completedAt: true } },
  // Showcase ids and kinds only (images are served by id); never the storage key. At most 12 per project.
  media: { select: { id: true, kind: true }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
  // Discussion size for cards (Explore shows the count, never the conversation).
  _count: {
    select: {
      comments: {
        where: {
          removedAt: null,
          author: { status: 'ACTIVE', contributorProfile: { is: { hiddenAt: null } } },
        },
      },
    },
  },
} satisfies Prisma.ProjectSelect;

const publicProfile = {
  ...publicCard,
  problem: true,
  intendedUsers: true,
  license: true,
  links: true,
  supportNote: true,
  ownerOrg: { select: { name: true, slug: true } },
  assessmentRuns: {
    ...currentRun,
    select: {
      ...currentRun.select,
      // What is still missing per rule (#90). Gap and action text is already public through tasks; the service
      // drops owner answers, Raydr's own checks and the secret-file check before anything is shown.
      rules: {
        where: {
          applicability: 'APPLICABLE',
          status: { in: ['NOT_MET', 'PARTIAL', 'HUMAN_VERIFICATION_REQUIRED'] },
        },
        select: { ruleId: true, indicator: true, ruleType: true, gaps: true, recommendedActions: true },
        orderBy: { ruleId: 'asc' },
      },
    },
  },
  // A check queued or running right now (#91): a count, so nothing about the run itself is exposed.
  _count: {
    select: {
      ...publicCard._count.select,
      assessmentRuns: { where: { status: { in: ['QUEUED', 'RUNNING'] } } },
    },
  },
} satisfies Prisma.ProjectSelect;

export type PublicSort = 'recent' | 'readiness' | 'active';

export type PublicFilters = {
  /** Unset: best search match when there is a query, otherwise newest accepted first. */
  sort?: PublicSort;
  /** Start of the window that counts as recent activity on cards and for the "active" sort. */
  activeSince: Date;
  sdgId?: number;
  category?: string;
  readinessMin?: number;
  readinessMax?: number;
  /** Projects asking for help: any kind, or one kind. */
  support?: string;
  q?: string;
  /** A profile's or organization's own projects. */
  ownerUserId?: string;
  ownerOrgId?: string;
  page: number;
  pageSize: number;
};

/** Recent activity is verified contributions (merged PRs and accepted tasks); a count reveals no one's identity. */
const recentWork = (since: Date) =>
  ({ where: { status: 'VERIFIED', verifiedAt: { gte: since } } }) satisfies Prisma.Project$contributionsArgs;

// shortcut: sorting by readiness or activity ranks up to 2000 matches in memory; move it into SQL past that.
const RANKED_MAX = 2000;

export function createPublicProjectRepository(db: DbClient) {
  /** Full-text match ids, best first (bounded). */
  const searchIds = async (q: string) =>
    (
      await db.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Project"
        WHERE state = 'APPROVED' AND visibility = 'PUBLIC' AND "searchVector" @@ websearch_to_tsquery('english', ${q})
        ORDER BY ts_rank("searchVector", websearch_to_tsquery('english', ${q})) DESC
        LIMIT 500`
    ).map((r) => r.id);

  return {
    async list(f: PublicFilters) {
      const ids = f.q ? await searchIds(f.q) : undefined;
      const readiness = f.readinessMin !== undefined || f.readinessMax !== undefined;
      const where: Prisma.ProjectWhereInput = {
        ...PUBLIC_WHERE,
        ...(ids ? { id: { in: ids } } : {}),
        ...(f.category ? { category: f.category as never } : {}),
        ...(f.ownerUserId ? { ownerUserId: f.ownerUserId, ownerOrgId: null } : {}),
        ...(f.ownerOrgId ? { ownerOrgId: f.ownerOrgId } : {}),
        ...(f.sdgId ? { sdgs: { some: { sdgId: f.sdgId } } } : {}),
        ...(f.support
          ? { supportNeeds: f.support === 'ANY' ? { isEmpty: false } : { has: f.support as never } }
          : {}),
        ...(readiness
          ? {
              dpgIntent: true,
              assessmentRuns: {
                some: { isCurrent: true, readiness: { gte: f.readinessMin, lte: f.readinessMax } },
              },
            }
          : {}),
      };
      const select = {
        id: true,
        ...publicCard,
        _count: { select: { ...publicCard._count.select, contributions: recentWork(f.activeSince) } },
      } satisfies Prisma.ProjectSelect;
      const sort = f.sort ?? (ids ? undefined : 'recent');
      if (sort === 'recent' && !ids) {
        const [total, rows] = await Promise.all([
          db.project.count({ where }),
          db.project.findMany({
            where,
            select,
            orderBy: [{ approvedAt: 'desc' }, { id: 'asc' }],
            skip: (f.page - 1) * f.pageSize,
            take: f.pageSize,
          }),
        ]);
        return { total, items: rows.map(({ id: _id, ...r }) => r) };
      }
      // Ranked: order the matching ids first (search rank, readiness or activity), then load one page of cards.
      const keys = await db.project.findMany({
        where,
        select: {
          id: true,
          approvedAt: true,
          dpgIntent: true,
          assessmentRuns: { where: { isCurrent: true }, take: 1, select: { readiness: true } },
          _count: { select: { contributions: recentWork(f.activeSince) } },
        },
        take: RANKED_MAX,
      });
      const newest = (a: (typeof keys)[number], b: (typeof keys)[number]) =>
        (b.approvedAt?.getTime() ?? 0) - (a.approvedAt?.getTime() ?? 0) || a.id.localeCompare(b.id);
      const scoreOf = (k: (typeof keys)[number]) =>
        (k.dpgIntent ? k.assessmentRuns[0]?.readiness : null) ?? -1; // unassessed last
      const by = {
        recent: newest,
        readiness: (a: (typeof keys)[number], b: (typeof keys)[number]) =>
          scoreOf(b) - scoreOf(a) || newest(a, b),
        active: (a: (typeof keys)[number], b: (typeof keys)[number]) =>
          b._count.contributions - a._count.contributions || newest(a, b),
        relevance: (a: (typeof keys)[number], b: (typeof keys)[number]) =>
          ids!.indexOf(a.id) - ids!.indexOf(b.id),
      }[sort ?? 'relevance'];
      const pageIds = keys
        .sort(by)
        .slice((f.page - 1) * f.pageSize, f.page * f.pageSize)
        .map((k) => k.id);
      const rows = await db.project.findMany({ where: { id: { in: pageIds } }, select });
      return {
        total: keys.length,
        items: rows
          .sort((a, b) => pageIds.indexOf(a.id) - pageIds.indexOf(b.id))
          .map(({ id: _id, ...r }) => r),
      };
    },
    /** Open-data export (P4.4): every public project, same whitelisted projection as the profile page. */
    dataset: () =>
      db.project.findMany({
        where: PUBLIC_WHERE,
        select: publicProfile,
        orderBy: { slug: 'asc' },
        take: 10_000,
      }),
    findBySlug: (slug: string) =>
      db.project.findFirst({ where: { ...PUBLIC_WHERE, slug }, select: publicProfile }),
    /** Slugs for sitemaps and cache revalidation. */
    /** Reports target a public page by slug; ids stay internal. */
    idBySlug: async (slug: string) =>
      (await db.project.findFirst({ where: { ...PUBLIC_WHERE, slug }, select: { id: true } }))?.id ?? null,
    /** The slug of a project while it is public, else null. */
    slugById: async (id: string) =>
      (await db.project.findFirst({ where: { ...PUBLIC_WHERE, id }, select: { slug: true } }))?.slug ?? null,
    /** Who owns a public project, for the owner link on its page. */
    ownerBySlug: (slug: string) =>
      db.project.findFirst({
        where: { ...PUBLIC_WHERE, slug },
        select: { ownerUserId: true, ownerOrgId: true },
      }),
    /** The project's main repository, only while it is public and connected; its snapshot of recent work. */
    repositoryBySlug: (slug: string) =>
      db.repository.findFirst({
        where: { project: { ...PUBLIC_WHERE, slug }, private: false, connectionHealth: 'HEALTHY' },
        orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
        select: { fullName: true, defaultBranch: true, activity: true, activityAt: true },
      }),
    listSlugs: () => db.project.findMany({ where: PUBLIC_WHERE, select: { slug: true, updatedAt: true } }),
  };
}
export type PublicProjectRepository = ReturnType<typeof createPublicProjectRepository>;
