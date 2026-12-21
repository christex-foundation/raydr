import type { DbClient } from '../client';
import type { ContributionType, ExperienceLevel, Prisma } from '../generated/prisma/client';

export type ProfileInput = {
  handle: string;
  headline?: string | null;
  skills?: string[];
  interests?: string[];
  sdgInterests?: number[];
  experience?: ExperienceLevel | null;
  availabilityHours?: number | null;
  portfolioLinks?: { label: string; url: string }[];
  publicFields?: string[];
  publicAttribution?: boolean;
};
export type OpenTaskFilter = {
  skill?: string;
  sdg?: number;
  indicator?: string;
  projectSlug?: string;
  size?: 'small' | 'medium' | 'large';
  /** A skill category: tasks needing any skill in it. */
  type?: string;
};

const SIZE = { small: { gte: 1, lte: 2 }, medium: { equals: 3 }, large: { gte: 4, lte: 5 } } as const;
/** Open tasks untouched this long drop out of the feed and matches (#122). */
const STALE_DAYS = 90;

const PUBLIC_PROJECT = { state: 'APPROVED', visibility: 'PUBLIC' } satisfies Prisma.ProjectWhereInput;

export function createContributorRepository(db: DbClient) {
  return {
    // ── profiles and skills
    findProfile: (userId: string) => db.contributorProfile.findUnique({ where: { userId } }),
    /** Community Agent explanations (P2.6) for these tasks. */
    matchExplanations: (userId: string, taskIds: string[]) =>
      db.matchExplanation.findMany({
        where: { userId, taskId: { in: taskIds } },
        select: { taskId: true, text: true },
      }),
    /** Replaces this contributor's explanations with a fresh set. */
    replaceMatchExplanations: async (userId: string, rows: { taskId: string; text: string }[]) => {
      await db.matchExplanation.deleteMany({ where: { userId } });
      if (rows.length) await db.matchExplanation.createMany({ data: rows.map((r) => ({ ...r, userId })) });
    },
    findProfileByHandle: (handle: string) =>
      db.contributorProfile.findUnique({
        where: { handle },
        include: {
          user: {
            select: {
              status: true,
              image: true,
              profile: { select: { displayName: true, bio: true, avatarUrl: true, showAvatar: true } },
            },
          },
        },
      }),
    handleTaken: async (handle: string, exceptUserId: string) =>
      !!(await db.contributorProfile.findFirst({
        where: { handle, userId: { not: exceptUserId } },
        select: { userId: true },
      })),
    upsertProfile: (userId: string, { portfolioLinks, ...p }: ProfileInput) =>
      db.contributorProfile.upsert({
        where: { userId },
        create: { userId, ...p, portfolioLinks: portfolioLinks ?? [] },
        update: { ...p, ...(portfolioLinks ? { portfolioLinks } : {}) },
      }),
    /** Public handles (and display names) for showing who asked; never emails. */
    handles: async (userIds: string[]) =>
      new Map(
        (
          await db.user.findMany({
            where: { id: { in: userIds } },
            select: {
              id: true,
              contributorProfile: { select: { handle: true } },
              profile: { select: { displayName: true } },
            },
          })
        ).map((u) => [
          u.id,
          { handle: u.contributorProfile?.handle ?? null, name: u.profile?.displayName ?? null },
        ]),
      ),
    listSkills: () => db.skill.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }] }),
    existingSkills: async (slugs: string[]) =>
      new Set(
        (await db.skill.findMany({ where: { slug: { in: slugs } }, select: { slug: true } })).map(
          (s) => s.slug,
        ),
      ),
    addSkill: (s: { slug: string; name: string; category?: string }) =>
      db.skill.upsert({ where: { slug: s.slug }, create: s, update: {} }),
    /** The GitHub numeric user id from a linked OAuth account (Auth.js stores it as providerAccountId). */
    githubUserId: async (userId: string) => {
      const a = await db.account.findFirst({
        where: { userId, provider: 'github' },
        select: { providerAccountId: true },
      });
      return a ? BigInt(a.providerAccountId) : null;
    },
    userByGitHubId: async (githubUserId: bigint) =>
      (
        await db.account.findFirst({
          where: { provider: 'github', providerAccountId: githubUserId.toString() },
          select: { userId: true },
        })
      )?.userId ?? null,

    // ── assignments
    createAssignment: (a: { taskId: string; userId: string; message?: string }) =>
      db.taskAssignment.create({ data: a, select: { id: true } }),
    findAssignment: (id: string) => db.taskAssignment.findUnique({ where: { id } }),
    activeAssignment: (taskId: string, userId: string) =>
      db.taskAssignment.findFirst({ where: { taskId, userId, status: { in: ['REQUESTED', 'APPROVED'] } } }),
    hasActiveAssignment: async (taskId: string) =>
      (await db.taskAssignment.count({ where: { taskId, status: { in: ['REQUESTED', 'APPROVED'] } } })) > 0,
    approvedAssignment: (taskId: string) =>
      db.taskAssignment.findFirst({ where: { taskId, status: 'APPROVED' } }),
    listAssignments: (taskIds: string[]) =>
      db.taskAssignment.findMany({
        where: { taskId: { in: taskIds }, status: { in: ['REQUESTED', 'APPROVED'] } },
        orderBy: { createdAt: 'asc' },
      }),
    myAssignments: (userId: string) =>
      db.taskAssignment.findMany({
        where: { userId, status: { in: ['REQUESTED', 'APPROVED'] } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    /**
     * Approved claims on tasks still being worked, each with its last progress: the approval, a submission, or a
     * task event by the contributor or by GitHub (actor null), whichever is latest (#114).
     * shortcut: reads the last 50 events per task and at most 2000 claims; move to one SQL query past that.
     */
    activeClaims: async (userId?: string) => {
      const claims = await db.taskAssignment.findMany({
        where: { status: 'APPROVED', ...(userId ? { userId } : {}) },
        take: 2000,
      });
      const tasks = await db.task.findMany({
        where: {
          id: { in: claims.map((a) => a.taskId) },
          state: { in: ['ASSIGNED', 'IN_PROGRESS', 'CHANGES_REQUESTED'] },
        },
        select: {
          id: true,
          title: true,
          projectId: true,
          project: { select: { name: true } },
          events: {
            select: { createdAt: true, actorUserId: true },
            orderBy: { createdAt: 'desc' },
            take: 50,
          },
        },
      });
      const byId = new Map(tasks.map((t) => [t.id, t]));
      return claims.flatMap((a) => {
        const t = byId.get(a.taskId);
        if (!t) return [];
        const event = t.events.find((e) => e.actorUserId === a.userId || e.actorUserId === null);
        // More time given (#118): check-ins come back when it runs out, so it counts as progress a week before.
        const extension = a.extendedUntil && new Date(a.extendedUntil.getTime() - 7 * 86400_000);
        const times = [a.decidedAt ?? a.createdAt, a.submittedAt, event?.createdAt, extension]
          .filter((d): d is Date => !!d)
          .map((d) => d.getTime());
        return [
          {
            assignmentId: a.id,
            userId: a.userId,
            taskId: t.id,
            title: t.title,
            projectId: t.projectId,
            projectName: t.project.name,
            lastProgress: new Date(Math.max(...times)),
          },
        ];
      });
    },
    /**
     * What a company team still owes a contributor (#115): requests to work on an open task, and submitted work
     * waiting in review, each with when the wait started.
     * shortcut: reads at most 4000 waits; move to paging past that.
     */
    awaitingTeam: async () => {
      const waits = await db.taskAssignment.findMany({
        where: {
          OR: [{ status: 'REQUESTED' }, { status: 'APPROVED', submittedAt: { not: null } }],
        },
        take: 4000,
      });
      const tasks = await db.task.findMany({
        where: { id: { in: waits.map((a) => a.taskId) }, state: { in: ['OPEN', 'IN_REVIEW'] } },
        select: {
          id: true,
          title: true,
          state: true,
          projectId: true,
          project: { select: { name: true } },
        },
      });
      const byId = new Map(tasks.map((t) => [t.id, t]));
      return waits.flatMap((a) => {
        const t = byId.get(a.taskId);
        const kind = a.status === 'REQUESTED' ? 'request' : 'review';
        if (!t || t.state !== (kind === 'request' ? 'OPEN' : 'IN_REVIEW')) return [];
        return [
          {
            kind: kind as 'request' | 'review',
            assignmentId: a.id,
            userId: a.userId,
            since: kind === 'request' ? a.createdAt : a.submittedAt!,
            title: t.title,
            projectId: t.projectId,
            projectName: t.project.name,
          },
        ];
      });
    },
    setAssignmentStatus: (
      id: string,
      from: string[],
      status: 'APPROVED' | 'DECLINED' | 'WITHDRAWN',
      by?: string,
      at?: Date,
    ) =>
      db.taskAssignment.updateMany({
        where: { id, status: { in: from as never } },
        data: { status, decidedById: by, decidedAt: at },
      }),
    declineOthers: (taskId: string, keepId: string, by: string, at: Date) =>
      db.taskAssignment.updateMany({
        where: { taskId, id: { not: keepId }, status: 'REQUESTED' },
        data: { status: 'DECLINED', decidedById: by, decidedAt: at },
      }),
    // ── follows (#109)
    follow: (userId: string, projectId: string) =>
      db.projectFollow.createMany({ data: [{ userId, projectId }], skipDuplicates: true }),
    unfollow: (userId: string, projectId: string) =>
      db.projectFollow.deleteMany({ where: { userId, projectId } }),
    isFollowing: async (userId: string, projectId: string) =>
      (await db.projectFollow.count({ where: { userId, projectId } })) > 0,
    /** shortcut: at most 5000 followers per project; page past that. */
    followerIds: async (projectId: string) =>
      (await db.projectFollow.findMany({ where: { projectId }, select: { userId: true }, take: 5000 })).map(
        (f) => f.userId,
      ),
    /** What someone follows and saved (#111), while still public; newest first. */
    myFollows: (userId: string) =>
      db.projectFollow.findMany({
        where: { userId, project: PUBLIC_PROJECT },
        select: {
          project: {
            select: {
              slug: true,
              name: true,
              summary: true,
              // What a follower can pick up now.
              _count: {
                select: { tasks: { where: { state: 'OPEN', isPrivate: false, duplicateOfId: null } } },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    mySaved: (userId: string) =>
      db.savedTask.findMany({
        where: {
          userId,
          // Same rule as a public task page (publicTask), so every row links somewhere and Undo can save it again.
          task: {
            state: { notIn: ['PROPOSED', 'DEFERRED'] },
            isPrivate: false,
            duplicateOfId: null,
            project: PUBLIC_PROJECT,
          },
        },
        select: {
          task: {
            select: { id: true, title: true, state: true, project: { select: { slug: true, name: true } } },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    // ── saved tasks (#110)
    saveTask: (userId: string, taskId: string) =>
      db.savedTask.createMany({ data: [{ userId, taskId }], skipDuplicates: true }),
    unsaveTask: (userId: string, taskId: string) => db.savedTask.deleteMany({ where: { userId, taskId } }),
    dismissTask: (userId: string, taskId: string) =>
      db.dismissedTask.createMany({ data: [{ userId, taskId }], skipDuplicates: true }),
    undismissTask: (userId: string, taskId: string) =>
      db.dismissedTask.deleteMany({ where: { userId, taskId } }),
    dismissedTaskIds: async (userId: string) =>
      new Set(
        (await db.dismissedTask.findMany({ where: { userId }, select: { taskId: true } })).map(
          (d) => d.taskId,
        ),
      ),
    isSaved: async (userId: string, taskId: string) =>
      (await db.savedTask.count({ where: { userId, taskId } })) > 0,
    /** One open ask at a time, on an approved claim (#118). */
    askExtension: (id: string, weeks: number, note: string) =>
      db.taskAssignment.updateMany({
        where: { id, status: 'APPROVED', extensionWeeks: null },
        data: { extensionWeeks: weeks, extensionNote: note },
      }),
    /** The team answers: `until` when accepted, nothing when declined. Either way the ask is closed. */
    answerExtension: (id: string, until: Date | null) =>
      db.taskAssignment.updateMany({
        where: { id, status: 'APPROVED', extensionWeeks: { not: null } },
        data: { extensionWeeks: null, extensionNote: null, ...(until ? { extendedUntil: until } : {}) },
      }),
    submit: (id: string, s: { submissionUrl?: string; submissionNote?: string; submittedAt: Date }) =>
      db.taskAssignment.update({ where: { id }, data: s }),

    // ── contributions
    /** Insert unless a unique (project+PR, task+person) already holds it. Returns null for a duplicate. */
    async createContribution(c: {
      projectId: string;
      taskId?: string;
      contributorUserId?: string | null;
      githubUserId?: bigint;
      githubLogin?: string;
      githubPrId?: bigint;
      type: ContributionType;
      title: string;
      evidence: Prisma.InputJsonValue;
      status: 'VERIFIED' | 'UNCLAIMED';
      verifiedById?: string;
      verifiedAt: Date;
    }) {
      const rows = await db.contribution.createManyAndReturn({
        data: [c],
        skipDuplicates: true,
        select: { id: true },
      });
      return rows[0] ?? null;
    },
    findContribution: (id: string) => db.contribution.findUnique({ where: { id } }),
    myContributions: (userId: string) =>
      db.contribution.findMany({
        where: { contributorUserId: userId },
        include: {
          project: { select: { name: true, slug: true } },
          corrections: { orderBy: { createdAt: 'desc' } },
        },
        orderBy: { verifiedAt: 'desc' },
        take: 200,
      }),
    publicContributions: (userId: string) =>
      db.contribution.findMany({
        where: {
          contributorUserId: userId,
          status: 'VERIFIED',
          publicAttribution: true,
          project: PUBLIC_PROJECT,
        },
        select: {
          id: true,
          type: true,
          title: true,
          githubPrId: true,
          verifiedAt: true,
          project: {
            select: {
              name: true,
              slug: true,
              repositories: { where: { private: true }, select: { id: true }, take: 1 },
            },
          },
        },
        orderBy: { verifiedAt: 'desc' },
        take: 200,
      }),
    claim: (githubUserId: bigint, userId: string) =>
      db.contribution.updateMany({
        where: { githubUserId, status: 'UNCLAIMED', contributorUserId: null },
        data: { contributorUserId: userId, status: 'VERIFIED' },
      }),
    countClaimable: (githubUserId: bigint) =>
      db.contribution.count({ where: { githubUserId, status: 'UNCLAIMED', contributorUserId: null } }),
    updateContribution: (
      id: string,
      data: { status?: 'VERIFIED' | 'REVOKED'; type?: ContributionType; publicAttribution?: boolean },
    ) => db.contribution.update({ where: { id }, data }),

    // ── corrections
    createCorrection: (c: {
      contributionId: string;
      requestedById: string;
      kind: string;
      reason: string;
      proposal: Prisma.InputJsonValue;
    }) => db.contributionCorrection.create({ data: c, select: { id: true } }),
    findCorrection: (id: string) =>
      db.contributionCorrection.findUnique({ where: { id }, include: { contribution: true } }),
    openCorrection: (contributionId: string) =>
      db.contributionCorrection.findFirst({ where: { contributionId, status: 'OPEN' } }),
    projectCorrections: (projectId: string) =>
      db.contributionCorrection.findMany({
        where: { status: 'OPEN', contribution: { projectId } },
        include: { contribution: true },
        orderBy: { createdAt: 'asc' },
      }),
    decideCorrection: (id: string, status: 'APPROVED' | 'REJECTED', by: string, at: Date, note?: string) =>
      db.contributionCorrection.updateMany({
        where: { id, status: 'OPEN' },
        data: { status, decidedById: by, decidedAt: at, decisionNote: note },
      }),

    // ── public task discovery (P2.6)
    openTasks: async (f: OpenTaskFilter = {}) => {
      const typeSkills = f.type
        ? (await db.skill.findMany({ where: { category: f.type }, select: { slug: true } })).map(
            (s) => s.slug,
          )
        : null;
      return db.task.findMany({
        where: {
          state: 'OPEN',
          duplicateOfId: null,
          isPrivate: false,
          updatedAt: { gte: new Date(Date.now() - STALE_DAYS * 86400_000) },
          complexity: f.size ? SIZE[f.size] : undefined,
          AND: [
            f.skill ? { skills: { has: f.skill } } : {},
            typeSkills ? { skills: { hasSome: typeSkills } } : {},
          ],
          indicators: f.indicator ? { some: { indicator: f.indicator } } : undefined,
          project: {
            ...PUBLIC_PROJECT,
            ...(f.projectSlug ? { slug: f.projectSlug } : {}),
            ...(f.sdg ? { sdgs: { some: { sdgId: f.sdg } } } : {}),
          },
        },
        select: {
          id: true,
          title: true,
          description: true,
          priority: true,
          skills: true,
          complexity: true,
          labels: true,
          createdAt: true,
          indicators: { select: { ruleId: true, indicator: true } },
          project: { select: { id: true, name: true, slug: true, sdgs: { select: { sdgId: true } } } },
        },
        orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
        take: 300,
      });
    },

    /** One published task of a public project, for its public page. `repo` only when the issue's repository is public. */
    publicTask: async (id: string) => {
      const task = await db.task.findFirst({
        where: {
          id,
          state: { notIn: ['PROPOSED', 'DEFERRED'] },
          duplicateOfId: null,
          isPrivate: false,
          project: PUBLIC_PROJECT,
        },
        select: {
          id: true,
          title: true,
          description: true,
          guidance: true,
          state: true,
          priority: true,
          skills: true,
          complexity: true,
          createdAt: true,
          projectId: true,
          githubIssueNumber: true,
          githubIssueRepositoryId: true,
          githubPrNumbers: true,
          indicators: { select: { ruleId: true, indicator: true } },
          roadmapMilestone: {
            select: {
              title: true,
              why: true,
              isPrivate: true,
              playbookEntry: { select: { doneWhen: true } },
            },
          },
          project: {
            select: {
              name: true,
              slug: true,
              // File paths in a task's brief come from the repository: not for visitors when it is private (#178).
              repositories: { where: { private: true }, select: { id: true }, take: 1 },
            },
          },
        },
      });
      if (!task) return null;
      const repo = task.githubIssueRepositoryId
        ? await db.repository.findFirst({
            where: { id: task.githubIssueRepositoryId, projectId: task.projectId, private: false },
            select: { fullName: true },
          })
        : null;
      const { repositories, ...project } = task.project;
      return { ...task, project, hasPrivateRepo: repositories.length > 0, repo: repo?.fullName ?? null };
    },
  };
}
