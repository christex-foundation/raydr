import type { DbClient } from '../client';
import type { Prisma, ProjectRole, ProjectState, SupportKind } from '../generated/prisma/client';

const full = {
  id: true,
  slug: true,
  name: true,
  summary: true,
  problem: true,
  intendedUsers: true,
  category: true,
  maturity: true,
  license: true,
  dpgIntent: true,
  supportNeeds: true,
  supportNote: true,
  links: true,
  contactPreferences: true,
  state: true,
  visibility: true,
  ownerUserId: true,
  ownerOrgId: true,
  sponsorshipEnabled: true,
  revision: true,
  submittedAt: true,
  approvedAt: true,
  archivedAt: true,
  archivedFrom: true,
  archivedByAdmin: true,
  createdAt: true,
  updatedAt: true,
  members: { select: { userId: true, role: true } },
  sdgs: { select: { sdgId: true, rationale: true }, orderBy: { sdgId: 'asc' } },
} satisfies Prisma.ProjectSelect;
export type ProjectRow = Prisma.ProjectGetPayload<{ select: typeof full }>;

export type ProjectDraftFields = Partial<
  Pick<
    Prisma.ProjectUncheckedUpdateInput,
    | 'name'
    | 'summary'
    | 'problem'
    | 'intendedUsers'
    | 'category'
    | 'maturity'
    | 'license'
    | 'dpgIntent'
    | 'links'
    | 'contactPreferences'
    | 'visibility'
  >
>;

export function createProjectRepository(db: DbClient) {
  return {
    createDraft: (
      p: { slug: string; name: string; ownerUserId?: string; ownerOrgId?: string },
      creatorId: string,
    ) =>
      db.project.create({
        data: { ...p, members: { create: { userId: creatorId, role: 'OWNER' } } },
        select: full,
      }),
    findById: (id: string) => db.project.findUnique({ where: { id }, select: full }),
    slugTaken: async (slug: string) => (await db.project.count({ where: { slug } })) > 0,
    /** Optimistic: applies only to the revision the caller read and only while editable. */
    updateDraft: async (id: string, revision: number, data: ProjectDraftFields) =>
      (
        await db.project.updateMany({
          where: { id, revision, state: { in: ['DRAFT', 'CHANGES_REQUESTED'] } },
          data: { ...data, revision: { increment: 1 } },
        })
      ).count === 1,
    setSupport: (id: string, supportNeeds: SupportKind[], supportNote: string | null) =>
      db.project.update({ where: { id }, data: { supportNeeds, supportNote }, select: { id: true } }),
    setDpgIntent: (id: string, dpgIntent: boolean) =>
      db.project.update({ where: { id }, data: { dpgIntent }, select: { id: true } }),
    replaceSdgs: async (projectId: string, sdgs: { sdgId: number; rationale?: string | null }[]) => {
      await db.projectSdg.deleteMany({ where: { projectId } });
      if (sdgs.length) await db.projectSdg.createMany({ data: sdgs.map((s) => ({ projectId, ...s })) });
    },
    /** Optimistic state guard: the transition applies only if the state has not changed underneath us. */
    transitionState: async (
      id: string,
      from: ProjectState,
      to: ProjectState,
      extra: {
        submittedAt?: Date;
        approvedAt?: Date;
        archivedAt?: Date | null;
        archivedFrom?: ProjectState | null;
        archivedByAdmin?: boolean;
      } = {},
    ) =>
      (
        await db.project.updateMany({
          where: { id, state: from },
          data: { state: to, ...extra, revision: { increment: 1 } },
        })
      ).count === 1,
    /** Hard delete, only of a never-submitted draft; anything with records is archived instead. */
    deleteDraft: async (id: string) =>
      (await db.project.deleteMany({ where: { id, state: 'DRAFT', submittedAt: null } })).count === 1,
    listForUser: (userId: string) =>
      db.project.findMany({
        where: { members: { some: { userId } } },
        select: {
          id: true,
          slug: true,
          name: true,
          state: true,
          visibility: true,
          category: true,
          dpgIntent: true,
          updatedAt: true,
          members: { where: { userId }, select: { role: true } },
        },
        orderBy: { updatedAt: 'desc' },
      }),
    addAttestation: (projectId: string, userId: string, textVersion: string) =>
      db.ownerAttestation.create({
        data: { projectId, userId, textVersion },
        select: { id: true, acceptedAt: true },
      }),
    latestAttestation: (projectId: string) =>
      db.ownerAttestation.findFirst({
        where: { projectId },
        orderBy: { acceptedAt: 'desc' },
        select: { textVersion: true, acceptedAt: true, userId: true },
      }),
    addMember: (projectId: string, userId: string, role: ProjectRole) =>
      db.projectMembership.create({ data: { projectId, userId, role }, select: { id: true } }),
    setMemberRole: (projectId: string, userId: string, role: ProjectRole) =>
      db.projectMembership.update({
        where: { projectId_userId: { projectId, userId } },
        data: { role },
        select: { id: true },
      }),
    removeMember: async (projectId: string, userId: string) =>
      (await db.projectMembership.deleteMany({ where: { projectId, userId } })).count,
    countOwners: (projectId: string) => db.projectMembership.count({ where: { projectId, role: 'OWNER' } }),
    lock: (projectId: string) =>
      db.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`,
    /** Team view for members: who is on the project, by name. */
    membersWithUsers: (projectId: string) =>
      db.projectMembership.findMany({
        where: { projectId },
        select: {
          userId: true,
          role: true,
          createdAt: true,
          user: {
            select: { name: true, email: true, image: true, profile: { select: { displayName: true } } },
          },
        },
        orderBy: { createdAt: 'asc' },
      }),
    /** Notification recipients; emails never leave the worker. */
    memberEmails: async (projectId: string, roles: ProjectRole[]) =>
      (
        await db.projectMembership.findMany({
          where: { projectId, role: { in: roles }, user: { email: { not: null }, status: 'ACTIVE' } },
          select: { user: { select: { email: true } } },
        })
      ).map((m) => m.user.email!),
    sdgIdsExist: async (ids: number[]) =>
      (await db.sdg.count({ where: { id: { in: ids } } })) === new Set(ids).size,
  };
}
export type ProjectRepository = ReturnType<typeof createProjectRepository>;
