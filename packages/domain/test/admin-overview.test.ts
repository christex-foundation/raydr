import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAdminOverviewService } from '../src';
import { startHarness, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(() => h?.stop());

describe('admin overview', () => {
  it('counts real records, names actors without emails, and needs a stepped-up admin', async () => {
    const owner = await h.user('owner@example.org');
    await h.prisma.user.update({ where: { id: owner.userId }, data: { name: 'Owner Name' } });
    const mk = (slug: string, state: string, extra = {}) =>
      h.prisma.project.create({
        data: { slug, name: `P ${slug}`, state: state as never, ownerUserId: owner.userId, ...extra },
      });
    const waiting = await mk('waiting', 'UNDER_REVIEW', { submittedAt: h.clock.now() });
    await h.prisma.screeningReport.create({
      data: { projectId: waiting.id, projectRevision: 0, status: 'COMPLETED', harmConcern: true },
    });
    const live = await mk('live', 'APPROVED', { approvedAt: h.clock.now(), dpgIntent: true });
    await mk('draft', 'DRAFT');
    await h.prisma.assessmentRun.create({
      data: {
        projectId: live.id,
        standardVersion: '1',
        assessorVersion: '1',
        trigger: 'baseline',
        status: 'COMPLETED',
        isCurrent: true,
        metCount: 9,
        readiness: 100,
      },
    });
    await h.prisma.auditEvent.create({
      data: {
        actorKind: 'USER',
        actorUserId: owner.userId,
        action: 'project.submit',
        targetType: 'project',
        targetId: waiting.id,
      },
    });

    const svc = createAdminOverviewService({ uow: h.uow, clock: h.clock });
    const admin = await h.user('admin@example.org', ['ADMIN']);
    await expect(svc.overview(admin)).rejects.toMatchObject({ code: 'auth.step_up_required' });
    await expect(svc.overview(owner)).rejects.toMatchObject({ kind: 'FORBIDDEN' });

    const o = await svc.overview({ ...admin, elevatedUntil: new Date(h.clock.now().getTime() + 600_000) });
    expect(o.stats).toMatchObject({ inReview: 1, submittedThisWeek: 1, live: 1, approvedThisMonth: 1 });
    expect(o.readiness).toMatchObject({ scored: 1, ready: 1, average: 100 });
    expect(o.attention.harmFlags).toBe(1);
    expect(o.queue).toEqual([expect.objectContaining({ name: 'P waiting', harm: true, org: null })]);
    expect(o.recent[0]).toMatchObject({ actor: 'Owner Name', target: 'P waiting', action: 'project.submit' });
    expect(JSON.stringify(o)).not.toContain('@example.org');
  });

  it('names a person without a display name by their handle, never as the system (#252)', async () => {
    const dev = await h.user('unnamed@example.org');
    await h.prisma.contributorProfile.create({ data: { userId: dev.userId, handle: 'kofi-builder' } });
    const quiet = await h.user('quiet@example.org');
    for (const actorUserId of [dev.userId, quiet.userId])
      await h.prisma.auditEvent.create({
        data: {
          actorKind: 'USER',
          actorUserId,
          action: 'task.request',
          targetType: 'task',
          targetId: actorUserId,
        },
      });
    const admin = await h.user('admin2@example.org', ['ADMIN']);
    const o = await createAdminOverviewService({ uow: h.uow, clock: h.clock }).overview({
      ...admin,
      elevatedUntil: new Date(h.clock.now().getTime() + 600_000),
    });
    const byTarget = (id: string) => o.recent.find((r) => r.targetId === id);
    expect(byTarget(dev.userId)).toMatchObject({ actor: '@kofi-builder', actorKind: 'USER' });
    // No name and no profile: null, which the page shows as "A member" because the actor is a USER.
    expect(byTarget(quiet.userId)).toMatchObject({ actor: null, actorKind: 'USER' });
  });

  it('measures stages, milestones and open-source products only, with monthly trends (#99)', async () => {
    const owner = await h.user('m-owner@example.org');
    const now = h.clock.now();
    const open = await h.prisma.project.create({
      data: {
        slug: 'm-open',
        name: 'Open',
        state: 'APPROVED',
        ownerUserId: owner.userId,
        createdAt: new Date(now.getTime() - 4 * 86400_000),
      },
    });
    await h.prisma.project.create({
      data: {
        slug: 'm-closed',
        name: 'Closed',
        state: 'APPROVED',
        ownerUserId: owner.userId,
        category: 'CLOSED_PRODUCT',
      },
    });
    const run = (readiness: number, metCount: number, completedAt: Date) =>
      h.prisma.assessmentRun.create({
        data: {
          projectId: open.id,
          standardVersion: '1',
          assessorVersion: '1',
          trigger: 'push',
          status: 'COMPLETED',
          readiness,
          metCount,
          completedAt,
        },
      });
    await run(40, 4, new Date(now.getTime() - 86400_000));
    await run(100, 9, now);
    await h.prisma.roadmap.create({
      data: {
        projectId: open.id,
        stage: 'MVP',
        title: 'MVP',
        position: 0,
        status: 'CURRENT',
        milestones: {
          create: {
            title: 'Ship',
            area: 'PRODUCT',
            position: 0,
            source: 'PLAYBOOK',
            state: 'DONE',
            verification: 'VERIFIED',
          },
        },
      },
    });
    const svc = createAdminOverviewService({ uow: h.uow, clock: h.clock });
    const admin = await h.user('m-admin@example.org', ['ADMIN']);
    await expect(svc.measures(owner)).rejects.toMatchObject({ kind: 'FORBIDDEN' });
    const m = await svc.measures({ ...admin, elevatedUntil: new Date(now.getTime() + 600_000) });
    const month = now.toISOString().slice(0, 7);
    // The first test's live project is open source too, but its run has no finish time, so it isn't counted as checked.
    expect(m.stages).toMatchObject({ MVP: 1 });
    expect(m).toMatchObject({ milestonesDone: 1, milestonesVerified: 1, withSuggestion: 1, improved: 1 });
    expect(m.products).toBe(2);
    expect(m.checked).toBe(1);
    expect(m.rechecksAfterChange).toBe(2);
    expect(m.dpgReady.find((x) => x.month === month)?.n).toBeGreaterThanOrEqual(1);
    expect(m.dpgReady).toHaveLength(6);
  });

  it('retention: accepted work by month, activation, return rates since tracking began, reviews and email (#125)', async () => {
    const now = h.clock.now();
    const DAY = 86400_000;
    const ago = (d: number) => new Date(now.getTime() - d * DAY);
    const owner = await h.user('r-owner@example.org');
    const dev = await h.user('r-dev@example.org');
    const project = await h.prisma.project.create({
      data: { slug: 'r-live', name: 'R', state: 'APPROVED', ownerUserId: owner.userId },
    });
    await h.prisma.contributorProfile.create({
      data: { userId: dev.userId, handle: 'r-dev', createdAt: ago(40) },
    });
    // Tracking began before the developer joined; they came back on day 8 but not a month later.
    await h.prisma.activeDay.createMany({
      data: [
        { userId: owner.userId, day: ago(60) },
        { userId: dev.userId, day: ago(32) },
      ],
    });
    const task = (title: string) =>
      h.prisma.task.create({
        data: { projectId: project.id, title, state: 'ACCEPTED', source: 'MAINTAINER' },
      });
    const t1 = await task('One');
    const t2 = await task('Two');
    for (const [t, submitted, verified] of [
      [t1, ago(35), ago(34)],
      [t2, ago(10), ago(9)],
    ] as const) {
      await h.prisma.taskAssignment.create({
        data: {
          taskId: t.id,
          userId: dev.userId,
          status: 'APPROVED',
          createdAt: ago(38),
          submittedAt: submitted,
        },
      });
      await h.prisma.contribution.create({
        data: {
          projectId: project.id,
          taskId: t.id,
          contributorUserId: dev.userId,
          type: 'DOCS',
          title: t.title,
          status: 'VERIFIED',
          verifiedAt: verified,
        },
      });
    }
    await h.prisma.emailDelivery.createMany({
      data: [
        { key: 'r1', toAddress: 'x@example.org', subject: 's', status: 'SENT', createdAt: ago(1) },
        { key: 'r2', toAddress: 'y@example.org', subject: 's', status: 'BOUNCED', createdAt: ago(1) },
      ],
    });
    await h.prisma.notificationPreference.create({
      data: { userId: dev.userId, type: 'task.update', email: 'NEVER' },
    });

    const svc = createAdminOverviewService({ uow: h.uow, clock: h.clock });
    const admin = await h.user('r-admin@example.org', ['ADMIN']);
    await expect(svc.retention(owner)).rejects.toMatchObject({ kind: 'FORBIDDEN' });
    const r = await svc.retention({ ...admin, elevatedUntil: new Date(now.getTime() + 600_000) });
    expect(r.northStar).toHaveLength(6);
    expect(r.northStar.reduce((a, m) => a + m.n, 0)).toBe(2); // one person, in two different months
    expect(r.submittedIn14).toEqual({ n: 1, total: 1 });
    expect(r.acceptedIn30).toEqual({ n: 1, total: 1 });
    expect(r.day7).toEqual({ n: 1, total: 1 });
    expect(r.day30).toEqual({ n: 0, total: 1 });
    expect(r.repeat).toEqual({ n: 1, total: 1 });
    expect(r.reviewHours).toEqual({ median: 24, p90: 24, n: 2 });
    expect(r.completion).toEqual({ n: 2, total: 2 });
    expect(r.activeProjects.n).toBeGreaterThanOrEqual(1);
    expect(r.email).toMatchObject({ sent: 1, bounced: 1, optedOut: 1 });
    expect(JSON.stringify(r)).not.toContain('@example.org');
  });
});
