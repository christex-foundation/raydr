import { projectInviteEmail } from '../notifications/email-templates';
import type { SupportKind } from '@pipeline/contracts';
import type { ProjectDraftFields, ProjectRow, Repositories, UnitOfWork } from '@pipeline/db';
import { authorize } from '../authz/guard';
import type { AuthzContext } from '../authz/resolve';
import type { Clock } from '../ports/clock';
import type { EmailProvider } from '../ports/email';
import type { Tokens } from '../ports/security';
import type { Actor } from '../shared/actor';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PreconditionFailedError,
  UnauthenticatedError,
  ValidationError,
} from '../shared/errors';
import { securityEvent } from '../notifications/notification.service';
import { auditActor, auditMeta, type RequestMeta } from '../shared/request-meta';
import { uniqueSlug } from '../shared/slug';
import { assertTransition } from '../shared/state-machine';
import { projectStateMachine } from './state';

/** Shown to the owner at submission; bump the version when the text changes. */
export const OWNER_ATTESTATION = {
  version: '2026-12-v2',
  text:
    'I am authorized to register this project on behalf of its owner. The information provided is accurate to the best of my ' +
    'knowledge. I understand that acceptance into Raydr is not DPG recognition or certification, and that assessments are ' +
    'internal and may be reviewed by people and AI.',
};
const INVITE_TTL_MS = 7 * 24 * 3600 * 1000;
export type ProjectMemberRole = 'OWNER' | 'MAINTAINER' | 'COLLABORATOR';

type Deps = { uow: UnitOfWork; clock: Clock; tokens: Tokens; email: EmailProvider; appUrl: string };

const requireUser = (actor: Actor) => {
  if (actor.kind !== 'user') throw new UnauthenticatedError();
  return actor;
};

/** Loads a project with what authorization needs. Admins get their live access grant, if any. */
export async function loadProjectForAuthz(
  r: Pick<Repositories, 'projects' | 'accessGrants'>,
  actor: Actor,
  projectId: string,
  now: Date,
) {
  const project = await r.projects.findById(projectId);
  if (!project) throw new NotFoundError('project.not_found');
  const ctx: AuthzContext = { project: { members: project.members }, now };
  if (actor.kind === 'user' && actor.platformRoles.includes('ADMIN')) {
    ctx.accessGrant = (await r.accessGrants.findLive(actor.userId, 'project', projectId, now)) ?? undefined;
  }
  return { project, ctx };
}

const view = (p: ProjectRow) => p;

/** The project, if the actor is its OWNER; maintainers and admins cannot archive, restore or delete. */
async function ownerProject(r: Repositories, actor: Actor, projectId: string, now: Date) {
  const { project, ctx } = await loadProjectForAuthz(r, actor, projectId, now);
  authorize(actor, 'project.submit', ctx, { hideAs: 'not_found', notFoundCode: 'project.not_found' });
  if (actor.kind !== 'user' || project.members.find((m) => m.userId === actor.userId)?.role !== 'OWNER')
    throw new ForbiddenError('project.owner_only');
  return project;
}

export function createProjectService({ uow, clock, tokens, email, appUrl }: Deps) {
  const record = (
    r: Repositories,
    actor: Actor,
    action: string,
    projectId: string,
    meta?: RequestMeta,
    summary?: object,
    reason?: string,
  ) =>
    r.audit.record({
      ...auditActor(actor),
      ...auditMeta(meta),
      action,
      targetType: 'project',
      targetId: projectId,
      summary,
      reason,
    });

  return {
    async createDraft(actor: Actor, input: { name: string; ownerOrgId?: string }, meta?: RequestMeta) {
      const { userId } = requireUser(actor);
      authorize(actor, 'project.register');
      const name = input.name.trim();
      if (name.length < 2 || name.length > 120) throw new ValidationError('project.name');
      return uow.run(async (r) => {
        if (input.ownerOrgId) {
          // Registering for an organization requires being its owner or admin.
          const org = await r.organizations.findById(input.ownerOrgId);
          const role = org?.memberships.find((m) => m.userId === userId)?.role;
          if (!org || (role !== 'OWNER' && role !== 'ADMIN'))
            throw new ForbiddenError('project.org_owner_required');
        }
        const slug = await uniqueSlug(name, r.projects.slugTaken);
        const project = await r.projects.createDraft(
          { slug, name, ownerOrgId: input.ownerOrgId, ownerUserId: input.ownerOrgId ? undefined : userId },
          userId,
        );
        await record(r, actor, 'project.create', project.id, meta);
        return view(project);
      });
    },

    async claimFirstProjectTour(actor: Actor, projectId: string) {
      const { userId } = requireUser(actor);
      const first = await uow.read.audit.firstProjectCreatedBy(userId);
      if (!first || first.targetId !== projectId) return false;
      return uow.read.users.claimTour(userId, 'project.first');
    },

    /** Drafts and private data: members and scoped admins only. Everyone else gets 404. */
    async getForOwner(actor: Actor, projectId: string) {
      const { project, ctx } = await loadProjectForAuthz(uow.read, actor, projectId, clock.now());
      authorize(actor, 'project.viewPrivate', ctx, {
        hideAs: 'not_found',
        notFoundCode: 'project.not_found',
      });
      const attestation = await uow.read.projects.latestAttestation(projectId);
      return { ...view(project), attestation, attestationRequired: OWNER_ATTESTATION };
    },

    /** Members and open invitations, for project members (managers also see invitations). */
    async listMembers(actor: Actor, projectId: string) {
      const { ctx } = await loadProjectForAuthz(uow.read, actor, projectId, clock.now());
      authorize(actor, 'project.viewPrivate', ctx, {
        hideAs: 'not_found',
        notFoundCode: 'project.not_found',
      });
      const members = (await uow.read.projects.membersWithUsers(projectId)).map((m) => ({
        userId: m.userId,
        role: m.role,
        name: m.user.profile?.displayName ?? m.user.name ?? m.user.email,
        email: m.user.email,
      }));
      let canManage = true;
      try {
        authorize(actor, 'project.manageMembers', ctx);
      } catch {
        canManage = false;
      }
      const invitations = canManage
        ? await uow.read.invitations.listOpen('PROJECT', projectId, clock.now())
        : [];
      return { members, invitations, canManage };
    },

    listMine: (actor: Actor) => uow.read.projects.listForUser(requireUser(actor).userId),

    async updateDraft(
      actor: Actor,
      projectId: string,
      revision: number,
      patch: ProjectDraftFields & { sdgs?: { sdgId: number; rationale?: string | null }[] },
      meta?: RequestMeta,
    ) {
      return uow.run(async (r) => {
        const { project, ctx } = await loadProjectForAuthz(r, actor, projectId, clock.now());
        authorize(actor, 'project.edit', ctx, { hideAs: 'not_found', notFoundCode: 'project.not_found' });
        if (project.state !== 'DRAFT' && project.state !== 'CHANGES_REQUESTED')
          throw new ConflictError('project.not_editable');
        const { sdgs, ...fields } = patch;
        if (sdgs) {
          if (sdgs.length > 5) throw new ValidationError('project.too_many_sdgs');
          if (!(await r.projects.sdgIdsExist(sdgs.map((s) => s.sdgId))))
            throw new ValidationError('project.unknown_sdg');
          await r.projects.replaceSdgs(projectId, sdgs);
        }
        if (!(await r.projects.updateDraft(projectId, revision, fields)))
          throw new ConflictError('project.revision_conflict');
        await record(r, actor, 'project.update', projectId, meta, {
          fields: [...Object.keys(fields), ...(sdgs ? ['sdgs'] : [])],
        });
        return view((await r.projects.findById(projectId))!);
      });
    },

    async attest(actor: Actor, projectId: string, textVersion: string, meta?: RequestMeta) {
      const { userId } = requireUser(actor);
      if (textVersion !== OWNER_ATTESTATION.version)
        throw new ValidationError('project.attestation_outdated');
      return uow.run(async (r) => {
        const { project, ctx } = await loadProjectForAuthz(r, actor, projectId, clock.now());
        authorize(actor, 'project.submit', ctx, { hideAs: 'not_found', notFoundCode: 'project.not_found' });
        if (project.members.find((m) => m.userId === userId)?.role !== 'OWNER')
          throw new ForbiddenError('project.owner_only');
        const a = await r.projects.addAttestation(projectId, userId, textVersion);
        await record(r, actor, 'project.attest', projectId, meta, { textVersion });
        return a;
      });
    },

    /** Owners and maintainers say what help the project needs; no kinds turns the ask off (#93). */
    async setSupport(
      actor: Actor,
      projectId: string,
      input: { kinds: SupportKind[]; note?: string | null },
      meta?: RequestMeta,
    ) {
      const kinds = [...new Set(input.kinds)];
      // A note only means something next to an ask.
      const note = (kinds.length && input.note?.trim()) || null;
      return uow.run(async (r) => {
        const { ctx } = await loadProjectForAuthz(r, actor, projectId, clock.now());
        authorize(actor, 'project.edit', ctx, { hideAs: 'not_found', notFoundCode: 'project.not_found' });
        await r.projects.setSupport(projectId, kinds, note);
        await record(r, actor, 'project.support', projectId, meta, { kinds });
        return { kinds, note };
      });
    },

    // ---- lifecycle (owner only) ----

    /** Hides and freezes the project, keeping its history. Refused while funding is agreed or active. */
    async archive(actor: Actor, projectId: string, meta?: RequestMeta) {
      return uow.run(async (r) => {
        const project = await ownerProject(r, actor, projectId, clock.now());
        assertTransition(projectStateMachine, project.state, 'ARCHIVED');
        const funding = await r.funding.forProject(projectId);
        if (funding.some((f) => f.state === 'AGREED' || f.state === 'ACTIVE'))
          throw new ConflictError('project.funding_active');
        const ok = await r.projects.transitionState(projectId, project.state, 'ARCHIVED', {
          archivedAt: clock.now(),
          archivedFrom: project.state,
          archivedByAdmin: false,
        });
        if (!ok) throw new ConflictError('project.state_changed');
        await record(r, actor, 'project.archive', projectId, meta, { from: project.state });
        return { state: 'ARCHIVED' as const };
      });
    },

    /** Returns an owner-archived project to the state it was archived from. An admin's archive is theirs to undo. */
    async restore(actor: Actor, projectId: string, meta?: RequestMeta) {
      return uow.run(async (r) => {
        const project = await ownerProject(r, actor, projectId, clock.now());
        if (project.state !== 'ARCHIVED') throw new ConflictError('project.not_archived');
        if (project.archivedByAdmin || !project.archivedFrom)
          throw new ForbiddenError('project.archived_by_admin');
        const to = project.archivedFrom;
        assertTransition(projectStateMachine, 'ARCHIVED', to);
        const ok = await r.projects.transitionState(projectId, 'ARCHIVED', to, {
          archivedAt: null,
          archivedFrom: null,
        });
        if (!ok) throw new ConflictError('project.state_changed');
        await record(r, actor, 'project.restore', projectId, meta, { to });
        return { state: to };
      });
    },

    /** Permanently deletes a draft that was never submitted or attested. Anything else must be archived. */
    async deleteDraft(actor: Actor, projectId: string, meta?: RequestMeta) {
      return uow.run(async (r) => {
        const project = await ownerProject(r, actor, projectId, clock.now());
        if (project.state !== 'DRAFT' || (await r.projects.latestAttestation(projectId)))
          throw new ConflictError('project.not_deletable');
        // The audit row has no foreign key to the project, so it outlives the delete.
        await record(r, actor, 'project.delete', projectId, meta, { name: project.name, slug: project.slug });
        if (!(await r.projects.deleteDraft(projectId))) throw new ConflictError('project.state_changed');
        return { deleted: true as const };
      });
    },

    // ---- members ----

    async inviteMember(
      actor: Actor,
      projectId: string,
      inviteeEmail: string,
      role: 'MAINTAINER' | 'COLLABORATOR',
      meta?: RequestMeta,
    ) {
      const user = requireUser(actor);
      const to = inviteeEmail.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$/.test(to)) throw new ValidationError('invitation.email');
      const token = tokens.random();
      const { project, invitation, inviter } = await uow.run(async (r) => {
        const { project, ctx } = await loadProjectForAuthz(r, actor, projectId, clock.now());
        authorize(actor, 'project.manageMembers', ctx, {
          hideAs: 'not_found',
          notFoundCode: 'project.not_found',
        });
        const invitation = await r.invitations.create({
          targetType: 'PROJECT',
          targetId: projectId,
          email: to,
          role,
          tokenHash: tokens.hash(token),
          invitedById: user.userId,
          expiresAt: new Date(clock.now().getTime() + INVITE_TTL_MS),
        });
        await record(r, actor, 'project.invite', projectId, meta, { role, invitationId: invitation.id });
        const me = await r.users.findMe(user.userId);
        return { project, invitation, inviter: me?.profile?.displayName ?? me?.name ?? undefined };
      });
      let emailSent = true;
      try {
        await email.send({
          to,
          subject: `You're invited to ${project.name} on Raydr`,
          ...projectInviteEmail(appUrl, project.name, role, token, inviter),
        });
      } catch {
        emailSent = false;
      }
      return { ...invitation, emailSent };
    },

    async acceptInvitation(actor: Actor, token: string, meta?: RequestMeta) {
      const { userId } = requireUser(actor);
      const now = clock.now();
      return uow.run(async (r) => {
        const inv = await r.invitations.findByTokenHash(tokens.hash(token));
        if (!inv || inv.targetType !== 'PROJECT' || inv.revokedAt || inv.acceptedAt || inv.expiresAt <= now)
          throw new NotFoundError('invitation.not_found');
        const me = await r.users.findMe(userId);
        if (!me?.email || me.email.toLowerCase() !== inv.email)
          throw new ForbiddenError('invitation.wrong_account');
        await r.projects.lock(inv.targetId);
        const project = await r.projects.findById(inv.targetId);
        if (!project) throw new NotFoundError('invitation.not_found');
        if (project.members.some((m) => m.userId === userId))
          throw new ConflictError('project.already_member');
        if (!(await r.invitations.accept(inv.id, userId, now)))
          throw new NotFoundError('invitation.not_found');
        await r.projects.addMember(project.id, userId, inv.role as ProjectMemberRole);
        await record(r, actor, 'project.member.join', project.id, meta, { role: inv.role });
        return { projectId: project.id, role: inv.role as ProjectMemberRole };
      });
    },

    async changeMemberRole(
      actor: Actor,
      projectId: string,
      userId: string,
      role: ProjectMemberRole,
      meta?: RequestMeta,
    ) {
      const me = requireUser(actor);
      await uow.run(async (r) => {
        await r.projects.lock(projectId);
        const { project, ctx } = await loadProjectForAuthz(r, actor, projectId, clock.now());
        authorize(actor, 'project.manageMembers', ctx, {
          hideAs: 'not_found',
          notFoundCode: 'project.not_found',
        });
        const target = project.members.find((m) => m.userId === userId);
        if (!target) throw new NotFoundError('membership.not_found');
        const myRole = project.members.find((m) => m.userId === me.userId)?.role;
        if ((role === 'OWNER' || target.role === 'OWNER') && myRole !== 'OWNER')
          throw new ForbiddenError('project.owner_only');
        await r.projects.setMemberRole(projectId, userId, role);
        if ((await r.projects.countOwners(projectId)) < 1)
          throw new PreconditionFailedError('project.owner_required');
        await securityEvent(r, userId, 'role_changed', clock.now(), { scope: project.name });
        await record(r, actor, 'project.member.role_change', projectId, meta, {
          userId,
          from: target.role,
          to: role,
        });
      });
    },

    async revokeInvitation(actor: Actor, projectId: string, invitationId: string, meta?: RequestMeta) {
      await uow.run(async (r) => {
        const { ctx } = await loadProjectForAuthz(r, actor, projectId, clock.now());
        authorize(actor, 'project.manageMembers', ctx, {
          hideAs: 'not_found',
          notFoundCode: 'project.not_found',
        });
        if (!(await r.invitations.revoke(invitationId, 'PROJECT', projectId, clock.now())))
          throw new NotFoundError('invitation.not_found');
        await record(r, actor, 'project.invitation.revoke', projectId, meta, { invitationId });
      });
    },

    async removeMember(actor: Actor, projectId: string, userId: string, meta?: RequestMeta) {
      const me = requireUser(actor);
      await uow.run(async (r) => {
        await r.projects.lock(projectId);
        const { project, ctx } = await loadProjectForAuthz(r, actor, projectId, clock.now());
        const self = userId === me.userId;
        if (!self)
          authorize(actor, 'project.manageMembers', ctx, {
            hideAs: 'not_found',
            notFoundCode: 'project.not_found',
          });
        const target = project.members.find((m) => m.userId === userId);
        if (!target) throw new NotFoundError('membership.not_found');
        if (
          !self &&
          target.role === 'OWNER' &&
          project.members.find((m) => m.userId === me.userId)?.role !== 'OWNER'
        ) {
          throw new ForbiddenError('project.owner_only');
        }
        await r.projects.removeMember(projectId, userId);
        if ((await r.projects.countOwners(projectId)) < 1)
          throw new PreconditionFailedError('project.owner_required');
        await record(r, actor, self ? 'project.member.leave' : 'project.member.remove', projectId, meta, {
          userId,
          role: target.role,
        });
      });
    },
  };
}
export type ProjectService = ReturnType<typeof createProjectService>;
