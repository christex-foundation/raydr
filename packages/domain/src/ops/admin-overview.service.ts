import type { UnitOfWork } from '@pipeline/db';
import { authorize } from '../authz/guard';
import type { Clock } from '../ports/clock';
import type { Actor } from '../shared/actor';

/**
 * The admin dashboard: what waits for a decision, how live projects score on the DPG Standard, and recent audited
 * activity. Every figure is a count from the database; nothing is estimated. Funding is agreed commitments, not
 * money paid out.
 */
export function createAdminOverviewService({ uow, clock }: { uow: UnitOfWork; clock: Clock }) {
  return {
    /**
     * Retention (#125). North star: people with an accepted contribution each month. Return rates only count people
     * who joined after day tracking started, so the first weeks show no figure rather than a false zero.
     */
    async retention(actor: Actor) {
      const now = clock.now();
      authorize(actor, 'admin.audit.view', { now });
      const DAY = 86400_000;
      const ago = (d: number) => new Date(now.getTime() - d * DAY);
      const months = Array.from({ length: 6 }, (_, i) =>
        new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + i, 1)).toISOString().slice(0, 7),
      );
      const r = await uow.read.adminOverview.retention(ago(180), ago(30));
      const share = (n: number, total: number) => ({ n, total });
      const accepted = r.contributions;
      const acceptedBy = (userId: string, before: Date) =>
        accepted.some((c) => c.contributorUserId === userId && c.verifiedAt <= before);
      const plus = (d: Date, days: number) => new Date(d.getTime() + days * DAY);
      // Activation: joined at least 30 days ago, so both windows have closed.
      const settled = r.profiles.filter((p) => p.createdAt <= ago(30));
      const days = new Map<string, number[]>();
      for (const a of r.activeDays) days.set(a.userId, [...(days.get(a.userId) ?? []), a.day.getTime()]);
      const back = (from: number, to: number) => {
        const cohort = r.trackingSince
          ? r.profiles.filter((p) => p.createdAt >= r.trackingSince! && p.createdAt <= ago(to))
          : [];
        const returned = cohort.filter((p) =>
          (days.get(p.userId) ?? []).some(
            (d) => d >= plus(p.createdAt, from).getTime() && d < plus(p.createdAt, to).getTime(),
          ),
        );
        return share(returned.length, cohort.length);
      };
      const perPerson = new Map<string, number>();
      for (const c of accepted)
        perPerson.set(c.contributorUserId!, (perPerson.get(c.contributorUserId!) ?? 0) + 1);
      // Review turnaround: from handing in the work to its acceptance, in hours.
      const hours = r.assignments
        .flatMap((a) => {
          const c =
            a.submittedAt && accepted.find((x) => x.taskId === a.taskId && x.contributorUserId === a.userId);
          return c ? [Math.max(0, c.verifiedAt.getTime() - a.submittedAt!.getTime()) / 3600_000] : [];
        })
        .sort((a, b) => a - b);
      const pct = (p: number) => (hours.length ? Math.round(hours[Math.ceil(p * hours.length) - 1]!) : null);
      const started = r.assignments.filter((a) => a.status === 'APPROVED' && a.createdAt <= ago(30));
      const count = (status: string) => r.emails.find((e) => e.status === status)?._count._all ?? 0;
      return {
        northStar: months.map((month) => ({
          month,
          n: new Set(
            accepted
              .filter((c) => c.verifiedAt.toISOString().startsWith(month))
              .map((c) => c.contributorUserId),
          ).size,
        })),
        submittedIn14: share(
          settled.filter((p) =>
            r.assignments.some(
              (a) => a.userId === p.userId && a.submittedAt && a.submittedAt <= plus(p.createdAt, 14),
            ),
          ).length,
          settled.length,
        ),
        acceptedIn30: share(
          settled.filter((p) => acceptedBy(p.userId, plus(p.createdAt, 30))).length,
          settled.length,
        ),
        trackingSince: r.trackingSince,
        day7: back(7, 14),
        day30: back(30, 37),
        repeat: share([...perPerson.values()].filter((n) => n > 1).length, perPerson.size),
        reviewHours: { median: pct(0.5), p90: pct(0.9), n: hours.length },
        completion: share(
          started.filter((a) =>
            accepted.some((c) => c.taskId === a.taskId && c.contributorUserId === a.userId),
          ).length,
          started.length,
        ),
        activeProjects: share(r.activeProjects, r.live),
        email: {
          sent: count('SENT'),
          bounced: count('BOUNCED'),
          complained: count('COMPLAINED'),
          failed: count('FAILED'),
          optedOut: r.optOuts,
        },
      };
    },
    /** The success measures (#99): every figure is a count from the database, trends by month for six months. */
    async measures(actor: Actor) {
      const now = clock.now();
      authorize(actor, 'admin.audit.view', { now });
      const months = Array.from({ length: 6 }, (_, i) => {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + i, 1));
        return d.toISOString().slice(0, 7);
      });
      const m = await uow.read.adminOverview.measures(new Date(`${months[0]}-01T00:00:00Z`));
      const byMonth = (dates: (Date | null | undefined)[]) =>
        months.map((month) => ({ month, n: dates.filter((d) => d?.toISOString().startsWith(month)).length }));
      const checked = m.products.filter((p) => p.assessmentRuns.length);
      const days = checked
        // Imported or seeded companies can have a check older than the company row: count that as day 0.
        .map(
          (p) => Math.max(0, p.assessmentRuns[0]!.completedAt!.getTime() - p.createdAt.getTime()) / 86400_000,
        )
        .sort((a, b) => a - b);
      const done = m.milestones.reduce((a, x) => a + x._count._all, 0);
      return {
        stages: Object.fromEntries(m.stages.map((x) => [x.stage, x._count._all])),
        milestonesDone: done,
        milestonesVerified: m.milestones.find((x) => x.verification === 'VERIFIED')?._count._all ?? 0,
        stageMoves: byMonth(m.stageMoves.map((x) => x.completedAt)),
        withSuggestion: m.suggested,
        products: m.products.length,
        connectedRepo: m.products.filter((p) => p.repositories.length).length,
        checked: checked.length,
        medianDaysToFirstCheck: days.length ? Math.round(days[Math.floor((days.length - 1) / 2)]!) : null,
        improved: checked.filter((p) => {
          const r = p.assessmentRuns;
          return r.length > 1 && (r.at(-1)!.readiness ?? 0) > (r.at(-2)!.readiness ?? 0);
        }).length,
        rechecksAfterChange: m.rechecks,
        comments: byMonth(m.comments.map((x) => x.createdAt)),
        mergedPrs: m.prs,
        issueClaims: m.issueClaims,
        // The month each product first had all nine indicators met.
        dpgReady: byMonth(checked.map((p) => p.assessmentRuns.find((r) => r.metCount === 9)?.completedAt)),
      };
    },
    async overview(actor: Actor) {
      const now = clock.now();
      authorize(actor, 'admin.audit.view', { now });
      const [snap, queue, recent] = await Promise.all([
        uow.read.adminOverview.snapshot(now),
        uow.read.adminOverview.queue(6),
        uow.read.audit.list({ limit: 8 }),
      ]);
      const names = await uow.read.adminOverview.names(
        [...new Set(recent.flatMap((r) => (r.actorUserId ? [r.actorUserId] : [])))],
        [...new Set(recent.filter((r) => r.targetType === 'project').map((r) => r.targetId))],
      );
      // Projects by DPG indicators met (0..9): the shape of the live catalogue.
      const byMet = Array.from(
        { length: 10 },
        (_, met) => snap.readiness.filter((r) => r.metCount === met).length,
      );
      const scored = snap.readiness.length;
      return {
        stats: {
          inReview: snap.inReview,
          submittedThisWeek: snap.submittedThisWeek,
          live: snap.live,
          approvedThisMonth: snap.approvedThisMonth,
          contributors: snap.contributors,
          contributorsThisMonth: snap.contributorsThisMonth,
          activeContributors: snap.activeContributors,
          committed: snap.committed,
          inDiscussion: snap.inDiscussion,
        },
        readiness: {
          scored,
          ready: byMet[9]!,
          average: scored ? Math.round(snap.readiness.reduce((a, r) => a + r.readiness, 0) / scored) : null,
          byMet,
        },
        attention: snap.attention,
        queue: queue.map((p) => ({
          id: p.id,
          name: p.name,
          org: p.ownerOrg?.name ?? null,
          state: p.state,
          submittedAt: p.submittedAt,
          harm: p.screeningReports[0]?.harmConcern ?? false,
        })),
        recent: recent.map((r) => ({
          id: r.id,
          action: r.action,
          actor: r.actorUserId
            ? (names.users.get(r.actorUserId) ?? null)
            : r.actorKind === 'AGENT'
              ? (r.agentName ?? 'agent')
              : null,
          actorKind: r.actorKind,
          target: r.targetType === 'project' ? (names.projects.get(r.targetId) ?? null) : null,
          targetType: r.targetType,
          targetId: r.targetId,
          createdAt: r.createdAt,
        })),
      };
    },
  };
}
export type AdminOverviewService = ReturnType<typeof createAdminOverviewService>;
