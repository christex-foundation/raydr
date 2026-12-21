import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createAccessService,
  createIdentityService,
  createInvitationService,
  createOrganizationService,
  type Actor,
} from '../src';
import { startHarness, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(() => h?.stop());

const identity = () => createIdentityService(h);
const orgs = () => createOrganizationService({ ...h, appUrl: 'http://app.test' });

describe('identity', () => {
  it('resolves a session to an actor, and a revoked session to anonymous', async () => {
    const u = await h.user('rev@example.org');
    const token = `st-${u.userId}`;
    expect(await identity().actorForSessionToken(token)).toMatchObject({ kind: 'user', userId: u.userId });
    await identity().revokeSession(u, u.sessionId!);
    expect(await identity().actorForSessionToken(token)).toEqual({ kind: 'anonymous' });
  });

  it('notes each day a person uses Raydr once, the date only (#126)', async () => {
    const u = await h.user('days@example.org');
    const token = `st-${u.userId}`;
    await identity().actorForSessionToken(token);
    await identity().actorForSessionToken(token);
    const nextDay = new Date(h.clock.now().getTime() + 86400_000);
    await createIdentityService({ ...h, clock: { now: () => nextDay } }).actorForSessionToken(token);
    const days = await h.prisma.activeDay.findMany({ where: { userId: u.userId }, orderBy: { day: 'asc' } });
    expect(days.map((d) => d.day.toISOString().slice(0, 10))).toEqual([
      h.clock.now().toISOString().slice(0, 10),
      nextDay.toISOString().slice(0, 10),
    ]);
  });

  it('treats suspended users as signed out', async () => {
    const u = await h.user('sus@example.org');
    await h.prisma.user.update({ where: { id: u.userId }, data: { status: 'SUSPENDED' } });
    expect(await identity().actorForSessionToken(`st-${u.userId}`)).toEqual({ kind: 'anonymous' });
  });

  it('ADMIN_STEP_UP=off: staff sessions count as elevated, everyone else is unchanged', async () => {
    const admin = await h.user('nostep@example.org', ['ADMIN']);
    const plain = await h.user('nostep-plain@example.org');
    const off = createIdentityService({ ...h, stepUpRequired: false });
    const a = await off.actorForSessionToken(`st-${admin.userId}`);
    expect(a.kind === 'user' && a.elevatedUntil && a.elevatedUntil > h.clock.now()).toBe(true);
    expect(await off.actorForSessionToken(`st-${plain.userId}`)).toMatchObject({ elevatedUntil: undefined });
    expect(await identity().actorForSessionToken(`st-${admin.userId}`)).toMatchObject({
      elevatedUntil: undefined,
    });
  });

  it('cannot revoke someone else’s session', async () => {
    const a = await h.user('a1@example.org');
    const b = await h.user('b1@example.org');
    await expect(identity().revokeSession(a, b.sessionId!)).rejects.toThrow('session.not_found');
  });

  it('admin step-up: enrol, elevate the session for 10 minutes, reject a replayed code', async () => {
    const admin = await h.user('admin@example.org', ['ADMIN']);
    await expect(identity().stepUp(admin, h.currentCode())).rejects.toThrow('totp.not_enrolled');
    await identity().beginTotpEnrollment(admin, 'admin@example.org');
    await identity().confirmTotpEnrollment(admin, h.currentCode());
    const stored = await h.prisma.totpCredential.findUniqueOrThrow({ where: { userId: admin.userId } });
    expect(stored.secretEncrypted).toMatch(/^sealed:/);

    h.advance(30_000); // the enrolment code's step is used up
    const code = h.currentCode();
    const { elevatedUntil } = await identity().stepUp(admin, code);
    await expect(identity().stepUp(admin, code)).rejects.toThrow('totp.invalid_code'); // replay
    const actor = await identity().actorForSessionToken(`st-${admin.userId}`);
    expect(actor).toMatchObject({ elevatedUntil });
  });

  it('non-admins cannot step up', async () => {
    const u = await h.user('plain@example.org');
    await expect(identity().stepUp(u, h.currentCode())).rejects.toThrow('auth.step_up.not_admin');
  });

  it('scoped access grants need step-up and a reason, and are audited', async () => {
    const admin = await h.user('admin2@example.org', ['ADMIN']);
    const access = createAccessService(h);
    const target = { type: 'project' as const, id: '01a24288-d6c5-738b-b432-715a87466d37' };
    await expect(access.grant(admin, target, 'reviewing a report', 15)).rejects.toThrow(
      'auth.step_up_required',
    );
    const elevated: Actor = { ...admin, elevatedUntil: new Date(h.clock.now().getTime() + 60_000) };
    await expect(access.grant(elevated, target, 'short', 15)).rejects.toThrow('access_grant.reason_required');
    await access.grant(elevated, target, 'reviewing abuse report #12', 15);
    expect(await access.liveGrant(elevated, target)).toBeDefined();
    h.advance(16 * 60_000);
    expect(await access.liveGrant(elevated, target)).toBeUndefined();
    expect(
      await h.prisma.auditEvent.count({ where: { action: 'admin.access_grant', targetId: target.id } }),
    ).toBe(1);
  });
});

describe('organizations', () => {
  it('invites by email, and only the invited account can accept, once', async () => {
    const owner = await h.user('owner@example.org');
    const invitee = await h.user('invitee@example.org');
    const stranger = await h.user('stranger@example.org');
    const org = await orgs().create(owner, { name: 'Open Health', type: 'NGO' });
    expect(org.slug).toBe('open-health');

    const inv = await orgs().invite(owner, org.id, 'Invitee@Example.org', 'MEMBER');
    expect(inv.emailSent).toBe(true);
    const token = h.sent.at(-1)!.text.match(/invitations\/(\S+)/)![1]!;
    await expect(orgs().acceptInvitation(stranger, token)).rejects.toThrow('invitation.wrong_account');
    const invitations = createInvitationService({
      ...h,
      organizations: orgs(),
      projects: undefined as never,
    });
    expect(await invitations.preview(token)).toEqual({
      kind: 'organization',
      name: 'Open Health',
      email: 'invitee@example.org',
      role: 'MEMBER',
      invitedBy: null,
      hasAccount: true,
    });
    await orgs().acceptInvitation(invitee, token);
    expect(await invitations.preview(token)).toBeNull(); // used invitations show nothing
    await expect(orgs().acceptInvitation(invitee, token)).rejects.toThrow('invitation.not_found');
    expect((await orgs().get(invitee, org.id)).memberships).toHaveLength(2);
    expect(await h.prisma.invitation.count({ where: { tokenHash: token } })).toBe(0); // only the hash is stored
  });

  it('members cannot manage members; non-members see public fields only', async () => {
    const owner = await h.user('o2@example.org');
    const member = await h.user('m2@example.org');
    const outsider = await h.user('x2@example.org');
    const org = await orgs().create(owner, { name: 'Gov Data', type: 'GOVERNMENT' });
    await h.prisma.membership.create({ data: { orgId: org.id, userId: member.userId, role: 'MEMBER' } });
    await expect(orgs().invite(member, org.id, 'new@example.org', 'MEMBER')).rejects.toThrow(
      'org.manageMembers.forbidden',
    );
    expect((await orgs().get(outsider, org.id)).memberships).toBeUndefined();
  });

  it('never leaves an organization without an owner', async () => {
    const owner = await h.user('o3@example.org');
    const org = await orgs().create(owner, { name: 'Solo', type: 'OTHER' });
    await expect(orgs().removeMember(owner, org.id, owner.userId)).rejects.toThrow(
      'organization.owner_required',
    );
    await expect(orgs().changeRole(owner, org.id, owner.userId, 'ADMIN')).rejects.toThrow(
      'organization.owner_required',
    );
  });

  it('transfers ownership in two steps', async () => {
    const owner = await h.user('o4@example.org');
    const next = await h.user('n4@example.org');
    const org = await orgs().create(owner, { name: 'Handover', type: 'COMPANY' });
    await h.prisma.membership.create({ data: { orgId: org.id, userId: next.userId, role: 'ADMIN' } });
    await orgs().startOwnershipTransfer(owner, org.id, next.userId);
    let roles = await h.prisma.membership.findMany({ where: { orgId: org.id }, orderBy: { userId: 'asc' } });
    expect(roles.find((m) => m.userId === owner.userId)?.role).toBe('OWNER'); // nothing changes until accepted
    const token = h.sent.at(-1)!.text.match(/invitations\/(\S+)/)![1]!;
    await orgs().acceptInvitation(next, token);
    roles = await h.prisma.membership.findMany({ where: { orgId: org.id } });
    expect(Object.fromEntries(roles.map((m) => [m.userId, m.role]))).toEqual({
      [owner.userId]: 'ADMIN',
      [next.userId]: 'OWNER',
    });
    expect(
      await h.prisma.auditEvent.count({
        where: { targetId: org.id, action: 'organization.ownership_transferred' },
      }),
    ).toBe(1);
  });
});
