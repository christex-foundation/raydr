import { startOfDay } from '../roadmaps/repeat';
import type { UnitOfWork } from '@pipeline/db';
import type { Clock } from '../ports/clock';
import type { EmailProvider } from '../ports/email';
import { renderEmail, type DitMood } from './email-layout';
import type { Signer } from '../ports/security';
import type { Actor } from '../shared/actor';
import { UnauthenticatedError, ValidationError } from '../shared/errors';
import {
  PROJECT_APPROVED,
  PROJECT_CHANGES_REQUESTED,
  PROJECT_MODERATED,
  PROJECT_REJECTED,
} from '../projects/admission.service';

export const EMAIL_SEND = 'notification.email';
export const SECURITY_EVENT = 'security.event';
type Frequency = 'IMMEDIATE' | 'DAILY' | 'WEEKLY' | 'NEVER';

/** Every notification type, with its email default. Essential types always email and can't be turned off. */
export const NOTIFICATION_TYPES = {
  'project.decision': { email: 'IMMEDIATE', essential: false },
  'assessment.completed': { email: 'DAILY', essential: false },
  'assessment.readiness_changed': { email: 'IMMEDIATE', essential: false },
  'task.assignment_requested': { email: 'IMMEDIATE', essential: false },
  'task.assignment': { email: 'IMMEDIATE', essential: false },
  'task.review_requested': { email: 'IMMEDIATE', essential: false },
  'task.checkin': { email: 'IMMEDIATE', essential: false },
  'task.extension_requested': { email: 'IMMEDIATE', essential: false },
  'task.extension': { email: 'IMMEDIATE', essential: false },
  // Followers (#109): in the daily summary, not one email per task.
  'project.followed': { email: 'DAILY', essential: false },
  'task.stalled': { email: 'IMMEDIATE', essential: false },
  'task.overdue': { email: 'IMMEDIATE', essential: false },
  'task.escalated': { email: 'IMMEDIATE', essential: false },
  'contribution.verified': { email: 'IMMEDIATE', essential: false },
  'org.verification': { email: 'IMMEDIATE', essential: false },
  'milestone.verification': { email: 'IMMEDIATE', essential: false },
  'milestone.due': { email: 'IMMEDIATE', essential: false },
  'project.quiet': { email: 'IMMEDIATE', essential: false },
  'funding.update': { email: 'IMMEDIATE', essential: false },
  'profile.share': { email: 'IMMEDIATE', essential: false },
  'moderation.action': { email: 'IMMEDIATE', essential: true },
  'security.event': { email: 'IMMEDIATE', essential: true },
} as const satisfies Record<string, { email: Frequency; essential: boolean }>;
export type NotificationType = keyof typeof NOTIFICATION_TYPES;

/** Targets for answering contributors (#115), in working days: a task request, and a first review. */
export const ANSWER_TARGET = { request: 2, review: 5 } as const;
/** Weekdays (UTC) after `from`'s day, up to and including `to`'s day. */
export function workingDaysBetween(from: Date, to: Date) {
  let n = 0;
  for (let d = startOfDay(from).getTime() + 86400_000; d <= startOfDay(to).getTime(); d += 86400_000) {
    const day = new Date(d).getUTCDay();
    if (day !== 0 && day !== 6) n++;
  }
  return n;
}
export const isNotificationType = (t: string): t is NotificationType => t in NOTIFICATION_TYPES;

/** Queue a security notice for a user (call inside the unit of work that made the change). */
export const securityEvent = (
  r: Pick<import('@pipeline/db').Repositories, 'outbox'>,
  userId: string,
  kind: 'sign_in' | 'session_revoked' | 'role_changed',
  at: Date,
  extra: Record<string, string> = {},
) => {
  const id = `${kind}:${userId}:${at.getTime()}`;
  return r.outbox.add({
    type: SECURITY_EVENT,
    aggregateId: id,
    dedupeKey: `${SECURITY_EVENT}:${id}`,
    payload: { userId, kind, ...extra },
  });
};

type Payload = Record<string, unknown> & {
  rationale?: string | null;
  from?: string;
  to?: string;
  reason?: string;
};
export type Notice = {
  type: NotificationType;
  userIds: string[];
  title: string;
  body?: string;
  link: string;
  key: string;
};

const OWNER = 'You’re getting this because you own or help run this company on Raydr.';
const SECURITY = 'We always send security notices, so you hear about every change to your account.';
const MODERATION = 'We always send moderation notices, so you can respond to them.';
/** Per type: the button, why it arrived, and Dit's mood (happy only for good news). */
const EMAIL_COPY: Record<
  NotificationType,
  { action: string; reason: string; mood?: (title: string) => DitMood }
> = {
  'project.decision': {
    action: 'Open your company',
    reason: OWNER,
    mood: (t) => (t.endsWith('accepted into Raydr') ? 'happy' : 'idle'),
  },
  'assessment.completed': { action: 'See the assessment', reason: OWNER },
  'assessment.readiness_changed': { action: 'See what changed', reason: OWNER },
  'task.assignment_requested': { action: 'Review the request', reason: OWNER },
  'task.assignment': {
    action: 'Open your contributions',
    reason: 'You’re getting this because you asked to work on this task.',
    mood: (t) => (t.startsWith('You can start') ? 'happy' : 'idle'),
  },
  'task.review_requested': { action: 'Review the work', reason: OWNER },
  'task.checkin': {
    action: 'Open my work',
    reason: 'You’re getting this because you’re working on this task.',
  },
  'task.stalled': { action: 'Open the roadmap', reason: OWNER },
  'task.extension_requested': { action: 'Answer on the roadmap', reason: OWNER },
  'project.followed': {
    action: 'See the company',
    reason: 'You’re getting this because you follow this company on Raydr.',
  },
  'task.extension': {
    action: 'Open my work',
    reason: 'You’re getting this because you asked for more time on this task.',
  },
  'task.overdue': { action: 'Open the roadmap', reason: OWNER },
  'task.escalated': {
    action: 'Open the admin console',
    reason: 'You’re getting this because you’re a Raydr admin.',
  },
  'contribution.verified': {
    action: 'See your record',
    reason: 'You’re getting this because you contributed to this company.',
    mood: () => 'happy',
  },
  'org.verification': {
    action: 'Open the organization',
    reason: 'You’re getting this because you administer this organization on Raydr.',
    mood: (t) => (t.endsWith('is now verified') ? 'happy' : 'idle'),
  },
  'milestone.verification': {
    action: 'Open your roadmap',
    reason: OWNER,
    mood: (t) => (t.startsWith('Raydr verified') ? 'happy' : 'idle'),
  },
  'milestone.due': { action: 'Open your roadmap', reason: OWNER },
  'project.quiet': { action: 'Open your roadmap', reason: OWNER },
  'funding.update': {
    action: 'Review the agreement',
    reason: 'You’re getting this because you’re part of this funding agreement.',
  },
  'profile.share': {
    action: 'Set up your profile',
    reason: 'You’re getting this once, because a company you own was just accepted into Raydr.',
    mood: () => 'happy',
  },
  'moderation.action': { action: 'See the details', reason: MODERATION },
  'security.event': { action: 'Review your sessions', reason: SECURITY },
};
/** "Reason: …", "Moderator note: …": someone else's words, shown set apart in the email. */
const QUOTED = /^(Reason|Moderator note|A reviewer asked for changes): ([\s\S]+)$/;
const splitBody = (body: string) => {
  const m = body.match(QUOTED);
  if (!m) return { paragraphs: body ? [body] : [] };
  const [, label, text] = m;
  const rest = text!.replace(/\. You can appeal from the link below\.$/, '');
  return {
    paragraphs: rest !== text ? ['You can appeal this decision from the link below.'] : [],
    quote: {
      label:
        label === 'Moderator note'
          ? 'Moderator’s note'
          : label === 'Reason'
            ? 'Reason given'
            : 'What the reviewer asked for',
      text: rest,
    },
  };
};

/** One notification as an email (also used by the template preview, so the preview is what gets sent). */
export function renderNotificationEmail(
  n: { type: string; title: string; body?: string | null; link: string },
  appUrl: string,
  unsubscribeUrl?: string,
) {
  const copy = EMAIL_COPY[n.type as NotificationType] ?? { action: 'Open Raydr', reason: SECURITY };
  const body = splitBody(n.body ?? '');
  return renderEmail(
    {
      preheader: body.quote?.text ?? body.paragraphs[0] ?? copy.action,
      heading: n.title,
      ...body,
      action: { label: copy.action, url: `${appUrl}${n.link}` },
      mood: copy.mood?.(n.title),
      footer: { reason: copy.reason, manageUrl: `${appUrl}/account/notifications`, unsubscribeUrl },
    },
    appUrl,
  );
}

/**
 * Notifications (P2.7): in-app rows plus email by preference, deduped per event and recipient.
 * Text must be safe to email: callers pass titles and links, never private evidence or credentials.
 */
export function createNotificationService({
  uow,
  email,
  appUrl,
  clock,
  signer,
  readinessThreshold = 10,
}: {
  uow: UnitOfWork;
  email?: EmailProvider;
  appUrl: string;
  clock: Clock;
  signer?: Signer;
  readinessThreshold?: number;
}) {
  const userId = (actor: Actor) => {
    if (actor.kind !== 'user') throw new UnauthenticatedError();
    return actor.userId;
  };
  const maintainers = async (projectId: string) => {
    const p = await uow.read.projects.findById(projectId);
    return {
      project: p,
      ids: p
        ? p.members.filter((m) => m.role === 'OWNER' || m.role === 'MAINTAINER').map((m) => m.userId)
        : [],
    };
  };
  /** Body link opens a confirm page; the List-Unsubscribe header URL takes RFC 8058 one-click POSTs. */
  const unsubscribeUrls = (uid: string, type: string) => {
    if (!signer)
      return { page: `${appUrl}/account/notifications`, oneClick: `${appUrl}/account/notifications` };
    const token = encodeURIComponent(signer.sign({ u: uid, t: type }, 90 * 86400));
    return {
      page: `${appUrl}/unsubscribe?token=${token}`,
      oneClick: `${appUrl}/api/v1/unsubscribe?token=${token}`,
    };
  };

  async function notify(n: Notice) {
    const def = NOTIFICATION_TYPES[n.type];
    const now = clock.now();
    return uow.run(async (r) => {
      const prefs = new Map(
        (await r.notifications.preferencesFor(n.userIds, n.type)).map((p) => [p.userId, p]),
      );
      let created = 0;
      for (const uid of new Set(n.userIds)) {
        const pref = prefs.get(uid);
        const mail: Frequency = def.essential ? 'IMMEDIATE' : (pref?.email ?? def.email);
        const inApp = def.essential || (pref?.inApp ?? true);
        if (!inApp && mail === 'NEVER') continue;
        const row = await r.notifications.create({
          recipientUserId: uid,
          type: n.type,
          title: n.title.slice(0, 200),
          body: (n.body ?? '').slice(0, 2000),
          link: n.link,
          dedupeKey: `${n.key}:${uid}`,
        });
        if (!row) continue; // already notified for this event
        created++;
        if (!inApp) await r.notifications.markRead(uid, [row.id], now); // email-only: keep it out of the unread count
        if (mail === 'IMMEDIATE')
          await r.outbox.add({ type: EMAIL_SEND, aggregateId: row.id, dedupeKey: `${EMAIL_SEND}:${row.id}` });
      }
      return { created };
    });
  }

  const decisionText = (event: string, name: string, p: Payload) => {
    switch (event) {
      case PROJECT_APPROVED:
        return {
          title: `${name} was accepted into Raydr`,
          body: `We’re running its first checks now, and they’ll be on your dashboard in a few minutes. Being accepted into Raydr isn’t DPG recognition or certification.`,
        };
      case PROJECT_CHANGES_REQUESTED:
        return {
          title: `Changes requested for ${name}`,
          body: `A reviewer asked for changes: ${p.rationale ?? ''}`,
        };
      case PROJECT_REJECTED:
        return { title: `${name} wasn’t accepted into Raydr`, body: `Reason: ${p.rationale ?? ''}` };
      case PROJECT_MODERATED:
        return {
          title:
            (
              {
                SUSPENDED: `${name} was suspended`,
                APPROVED: `${name} was reinstated`,
                ARCHIVED: `${name} was archived`,
              } as Record<string, string>
            )[p.to ?? ''] ?? `${name} has a new status`,
          body: `Reason: ${p.reason ?? ''}`,
        };
      default:
        return null;
    }
  };

  return {
    notify,

    /** Admission and moderation decisions → project owners and maintainers. */
    async projectDecision(
      projectId: string,
      event: string,
      payload: Payload,
      key = `${event}:${projectId}:${clock.now().getTime()}`,
    ) {
      const { project, ids } = await maintainers(projectId);
      const text = project && decisionText(event, project.name, payload);
      if (!project || !text) return { created: 0 };
      const decision = await notify({
        type: 'project.decision',
        userIds: ids,
        ...text,
        link: `/workspace/projects/${projectId}`,
        key,
      });
      if (event !== PROJECT_APPROVED || !project.ownerUserId) return decision;
      // Accepted: the moment an owner has something to show. Nudge once if their profile can't show it yet.
      const owner = await uow.read.owners.person(project.ownerUserId);
      const profile = owner?.contributorProfile;
      if (!owner || (profile && !profile.hiddenAt && profile.publicFields.includes('projects')))
        return decision;
      const nudge = await notify({
        type: 'profile.share',
        userIds: [project.ownerUserId],
        title: `Share ${project.name} from your Raydr profile`,
        body: profile
          ? 'Your public profile doesn’t list your companies yet. Tick “Companies I own”, then share one link that shows everything you run on Raydr.'
          : 'Set up a public profile to get one link that shows the companies you run on Raydr. You choose what it shows, and your email never appears.',
        link: '/workspace/profile',
        key: `profile.share:${project.ownerUserId}:${projectId}`,
      });
      return { created: decision.created + nudge.created };
    },

    /**
     * Reminders for dated milestones (#193): a week before, the day before or on the day, and once when it is
     * missed. Safe to run as often as you like: each reminder is keyed to the milestone, its date and the step.
     */
    async remindDue() {
      const today = startOfDay(clock.now());
      const days = (d: Date) => Math.round((d.getTime() - today.getTime()) / 86400_000);
      const due = await uow.read.roadmaps.dueBy(new Date(today.getTime() + 7 * 86400_000));
      let created = 0;
      for (const m of due) {
        const left = days(m.dueDate!);
        // Missed long ago (or dated in the past when it was added): don't start nagging now.
        if (left < -3) continue;
        const [step, lead] =
          left < 0
            ? ['overdue', 'Overdue']
            : left === 0
              ? ['day', 'Due today']
              : left === 1
                ? ['day', 'Due tomorrow']
                : ['week', `Due in ${left} days`];
        const team = await maintainers(m.roadmap.projectId);
        created += (
          await notify({
            type: 'milestone.due',
            userIds: team.ids,
            title: `${lead}: ${m.title} (${m.roadmap.project.name})`,
            link: `/workspace/projects/${m.roadmap.projectId}/roadmap`,
            key: `milestone-due:${m.id}:${m.dueDate!.toISOString().slice(0, 10)}:${step}`,
          })
        ).created;
      }
      return { created };
    },

    /**
     * Nudge a company's team after 14 quiet days, and once more at 28, then stop (#116). Keyed to the last
     * activity, so any activity starts a fresh quiet period. Skipped while a due-date reminder covers the next
     * milestone or its evidence waits for a Raydr reviewer.
     */
    async nudgeQuiet() {
      const today = startOfDay(clock.now()).getTime();
      let created = 0;
      for (const p of await uow.read.roadmaps.quietCandidates()) {
        if (!p.lastActivity) continue;
        const quiet = Math.floor((today - startOfDay(p.lastActivity).getTime()) / 86400_000);
        // Quiet long before this shipped: leave them to the admin list (#117) rather than nag on deploy.
        if (quiet < 14 || quiet > 35) continue;
        const n = p.next;
        if (n?.verification === 'REQUESTED') continue;
        if (n?.dueDate) {
          const left = Math.round((n.dueDate.getTime() - today) / 86400_000);
          if (left <= 7 && left >= -3) continue; // remindDue is already writing about it
        }
        const step = quiet >= 28 ? 'second' : 'first';
        const team = await maintainers(p.id);
        created += (
          await notify({
            type: 'project.quiet',
            userIds: team.ids,
            title: `${p.name} has been quiet for ${Math.floor(quiet / 7)} weeks`,
            body: !p.roadmap
              ? 'Next up: set up your roadmap, so Raydr can suggest milestones for your stage.'
              : n
                ? `Next up: ${n.title} (${p.roadmap.title}).` +
                  (n.openTasks ? ` ${n.openTasks} task${n.openTasks === 1 ? '' : 's'} left.` : '')
                : `Next up: add a milestone to ${p.roadmap.title}.`,
            link: `/workspace/projects/${p.id}/roadmap`,
            key: `project-quiet:${p.id}:${p.lastActivity.toISOString().slice(0, 10)}:${step}`,
          })
        ).created;
      }
      return { created };
    },

    /**
     * Check in with a contributor after 7 days with no progress on a claimed task, again at 14 (when the team
     * hears too), then stop (#114). Keyed to the last progress, so any progress starts a fresh count. It never
     * takes the task away.
     */
    async checkInClaims() {
      const today = startOfDay(clock.now()).getTime();
      let created = 0;
      for (const c of await uow.read.contributors.activeClaims()) {
        const quiet = Math.floor((today - startOfDay(c.lastProgress).getTime()) / 86400_000);
        // Quiet long before this shipped: don't start nagging on deploy.
        if (quiet < 7 || quiet > 21) continue;
        const step = quiet >= 14 ? 'second' : 'first';
        const since = c.lastProgress.toISOString().slice(0, 10);
        const weeks = Math.floor(quiet / 7);
        const span = weeks === 1 ? 'a week' : `${weeks} weeks`;
        created += (
          await notify({
            type: 'task.checkin',
            userIds: [c.userId],
            title: `How is “${c.title}” going?`,
            body:
              `It’s been ${span} since the last update on your ${c.projectName} task. ` +
              'If you’re still on it, tap “I’m still on it” in your work list so the team knows. ' +
              'If you’re stuck or short on time, you can hand it back there too. The task stays yours until you do.',
            link: '/workspace/profile',
            key: `claim-checkin:${c.assignmentId}:${since}:${step}`,
          })
        ).created;
        if (step !== 'second') continue;
        const team = await maintainers(c.projectId);
        created += (
          await notify({
            type: 'task.stalled',
            userIds: team.ids.filter((id) => id !== c.userId),
            title: `No update on “${c.title}” for 2 weeks`,
            body:
              'Raydr has checked in with the contributor twice. The task is still theirs: ' +
              'if you need it moving, reach out to them.',
            link: `/workspace/projects/${c.projectId}/roadmap`,
            key: `claim-stalled:${c.assignmentId}:${since}`,
          })
        ).created;
      }
      return { created };
    },

    /**
     * Remind a company team when a contributor is still waiting past the target (#115): the team once it's
     * missed, the owner 3 working days later, then Raydr admins (and the contributor hears it was passed on)
     * 7 more working days later. Each step is keyed, so reruns send nothing new. At most 3 of these per person
     * per run; the rest wait for the next run.
     */
    async remindOverdue() {
      const now = clock.now();
      const sent = new Map<string, number>();
      const capped = (ids: (string | null | undefined)[]) =>
        [...new Set(ids.filter((id): id is string => !!id))].filter((id) => (sent.get(id) ?? 0) < 3);
      const send = async (n: Notice) => {
        const ids = capped(n.userIds);
        if (!ids.length) return 0;
        const { created } = await notify({ ...n, userIds: ids });
        for (const id of ids) sent.set(id, (sent.get(id) ?? 0) + 1);
        return created;
      };
      let admins: string[] | null = null;
      let created = 0;
      for (const w of await uow.read.contributors.awaitingTeam()) {
        const target = ANSWER_TARGET[w.kind];
        const days = workingDaysBetween(w.since, now);
        // Long overdue before this shipped: leave it to the admin list (#117) rather than nag on deploy.
        if (days <= target || days > target + 15) continue;
        const step = days >= target + 11 ? 'admins' : days >= target + 4 ? 'owner' : 'team';
        const key = `overdue:${w.kind}:${w.assignmentId}:${w.since.toISOString().slice(0, 10)}:${step}`;
        const what =
          w.kind === 'request'
            ? `A request to work on “${w.title}” has waited ${days} working days for an answer`
            : `Work on “${w.title}” has waited ${days} working days for a first review`;
        const ask =
          w.kind === 'request'
            ? 'Accept or decline it so they know where they stand.'
            : 'Accept it or ask for changes, so they know where they stand.';
        const link = `/workspace/projects/${w.projectId}/roadmap`;
        if (step === 'team') {
          const team = await maintainers(w.projectId);
          created += await send({
            type: 'task.overdue',
            userIds: team.ids,
            title: what,
            body: ask,
            link,
            key,
          });
        } else if (step === 'owner') {
          const team = await maintainers(w.projectId);
          created += await send({
            type: 'task.overdue',
            userIds: (team.project?.members ?? []).filter((m) => m.role === 'OWNER').map((m) => m.userId),
            title: what,
            body: `Your team was reminded ${days - target - 1} working days ago and it’s still waiting. ${ask}`,
            link,
            key,
          });
        } else {
          admins ??= await uow.read.platformAdmins.activeAdminIds();
          created += await send({
            type: 'task.escalated',
            userIds: admins,
            title: `${w.projectName}: ${what.charAt(0).toLowerCase()}${what.slice(1)}`,
            body: 'The team and the owner were both reminded and haven’t answered yet.',
            link: '/admin',
            key,
          });
          created += await send({
            type: 'task.assignment',
            userIds: [w.userId],
            title: `We’ve reminded the ${w.projectName} team about your ${w.kind === 'request' ? 'request' : 'work'}`,
            body: 'It’s taking longer than it should. The team, the owner and Raydr’s admins have all been reminded.',
            link: '/workspace/profile',
            key: `${key}:contributor`,
          });
        }
      }
      return { created };
    },

    /** Domain events → notifications (worker). Keys are derived from the event so retries never duplicate. */
    async handle(event: string, aggregateId: string, p: Payload) {
      const projectId = p.projectId as string | undefined;
      const team = projectId ? await maintainers(projectId) : null;
      const name = team?.project?.name ?? 'Your company';
      // Straight to the task's row, where the request or hand-in waits (#255).
      const taskLink = projectId
        ? `/workspace/projects/${projectId}/roadmap${p.taskId ? `#t-${p.taskId as string}` : ''}`
        : '/workspace';
      switch (event) {
        case 'assessment.updated': {
          const { readiness, previousReadiness, targetRules, runId } = p as {
            /** Null: the project isn't scored against the DPG Standard. */
            readiness: number | null;
            previousReadiness: number | null;
            targetRules: string[];
            runId: string;
          };
          const link = `/workspace/projects/${aggregateId}`;
          const owners = await maintainers(aggregateId);
          const pname = owners.project?.name ?? 'Your company';
          let created = 0;
          if (
            readiness !== null &&
            previousReadiness !== null &&
            Math.abs(readiness - previousReadiness) >= readinessThreshold
          )
            created += (
              await notify({
                type: 'assessment.readiness_changed',
                userIds: owners.ids,
                title: `${pname} readiness went from ${previousReadiness}% to ${readiness}%`,
                link,
                key: `readiness:${runId}`,
              })
            ).created;
          if (!targetRules.length)
            created += (
              await notify({
                type: 'assessment.completed',
                userIds: owners.ids,
                title:
                  readiness === null
                    ? `New product check for ${pname}`
                    : `New assessment for ${pname}: ${readiness}% ready`,
                link,
                key: `assessed:${runId}`,
              })
            ).created;
          return { created };
        }
        case 'task.assignment_requested':
          return notify({
            type: 'task.assignment_requested',
            userIds: team?.ids ?? [],
            title: `Someone wants to work on a ${name} task`,
            link: taskLink,
            key: `assign-req:${aggregateId}`,
          });
        case 'task.assignment_decided':
          return notify({
            type: 'task.assignment',
            userIds: [p.userId as string],
            title: p.approved
              ? // The code is private: nobody outside can open a pull request until the team invites them (#179).
                projectId && (await uow.read.activity.hasPrivateRepo(projectId))
                ? `You can start on your ${name} task once the team invites you to their private repository`
                : `You can start on your ${name} task`
              : `Your request to work on a ${name} task was declined`,
            link: '/workspace/profile',
            key: `assign-dec:${aggregateId}`,
          });
        case 'project.follower_news': {
          // Only while the project is still public; its own team already knows.
          const slug = await uow.read.publicProjects.slugById(aggregateId);
          if (!slug) return { created: 0 };
          const followers = await uow.read.contributors.followerIds(aggregateId);
          const ids = followers.filter((id) => !team?.ids.includes(id));
          return p.kind === 'milestone'
            ? notify({
                type: 'project.followed',
                userIds: ids,
                title: `${name} reached a milestone: ${p.title as string}`,
                link: `/projects/${slug}`,
                key: `follow-milestone:${p.milestoneId as string}`,
              })
            : notify({
                type: 'project.followed',
                userIds: ids,
                title: `${name} has new tasks you could help with`,
                body: `Including “${p.title as string}”.`,
                link: `/projects/${slug}`,
                key: `follow-tasks:${aggregateId}:${p.day as string}`,
              });
        }
        case 'task.extension_requested':
          return notify({
            type: 'task.extension_requested',
            userIds: team?.ids ?? [],
            title: `A contributor on ${name} asks for ${p.weeks === 1 ? '1 more week' : `${p.weeks} more weeks`}`,
            body: `Their note: “${p.note as string}”. Accept or decline it on the roadmap.`,
            link: taskLink,
            key: `ext-req:${aggregateId}:${p.at as string}`,
          });
        case 'task.extension_decided':
          return notify({
            type: 'task.extension',
            userIds: [p.userId as string],
            title: p.approved
              ? `You have until ${p.until as string} for your ${name} task`
              : `The ${name} team couldn’t give more time on your task`,
            body: p.approved
              ? 'Raydr won’t check in on it before then.'
              : 'The task is still yours. If you can’t finish it, you can hand it back from your work list.',
            link: '/workspace/profile',
            key: `ext-dec:${aggregateId}:${p.at as string}`,
          });
        case 'task.review_requested':
          return notify({
            type: 'task.review_requested',
            userIds: team?.ids ?? [],
            title: `Work is ready for review in ${name}`,
            link: taskLink,
            key: `review:${aggregateId}:${p.at ?? ''}`,
          });
        case 'contribution.verified':
          return notify({
            type: 'contribution.verified',
            userIds: [p.userId as string],
            title: `Your work on ${name} was verified`,
            link: '/workspace/profile',
            key: `verified:${aggregateId}`,
          });
        case SECURITY_EVENT: {
          const titles: Record<string, string> = {
            sign_in: 'New sign-in to your Raydr account',
            session_revoked: 'One of your Raydr sessions was signed out',
            role_changed: `Your role changed${p.scope ? ` in ${p.scope}` : ''}`,
          };
          return notify({
            type: 'security.event',
            userIds: [p.userId as string],
            title: titles[p.kind as string] ?? 'Security notice',
            body: 'If this wasn’t you, sign out everywhere from your account page.',
            link: '/account',
            key: `security:${aggregateId}`,
          });
        }
        case 'moderation.action':
          return notify({
            type: 'moderation.action',
            userIds: [p.userId as string],
            title: 'A moderator took action on your content',
            body: `Reason: ${p.reason ?? ''}. You can appeal from the link below.`,
            link: `/appeals/${aggregateId}`,
            key: `moderation:${aggregateId}`,
          });
        case 'roadmap.milestone_verification_decided':
          return notify({
            type: 'milestone.verification',
            userIds: team?.ids ?? [],
            title:
              p.decision === 'VERIFIED'
                ? `Raydr verified a ${name} milestone: ${p.title as string}`
                : `Raydr needs more to verify a ${name} milestone: ${p.title as string}`,
            body: p.reason ? `Reason: ${p.reason}` : '',
            link: taskLink,
            key: `milestone-verification:${aggregateId}:${p.at as number}`,
          });
        case 'org.verification_decided': {
          const org = await uow.read.organizations.findById(aggregateId);
          const admins = (org?.memberships ?? [])
            .filter((m) => m.role === 'OWNER' || m.role === 'ADMIN')
            .map((m) => m.userId);
          const orgName = org?.name ?? 'your organization';
          const titles: Record<string, string> = {
            VERIFIED: `${org?.name ?? 'Your organization'} is now verified`,
            REJECTED: `Verification for ${orgName} wasn’t approved`,
            INFO_REQUESTED: `Verification for ${orgName} needs more information`,
            REVOKED: `Verification for ${orgName} was revoked`,
          };
          return notify({
            type: 'org.verification',
            userIds: admins,
            title: titles[p.state as string] ?? `Verification for ${orgName} was updated`,
            body: p.reason ? `Reason: ${p.reason}` : '',
            link: `/workspace/orgs/${aggregateId}`,
            key: `org-verification:${p.verificationId as string}:${p.state as string}`,
          });
        }
        case 'funding.updated': {
          const f = await uow.read.funding.find(aggregateId);
          if (!f) return { created: 0 };
          // Tell the other side.
          const funders = f.funderOrg.memberships.filter((m) => m.role !== 'MEMBER').map((m) => m.userId);
          const owners = f.project.members
            .filter((m) => m.role === 'OWNER' || m.role === 'MAINTAINER')
            .map((m) => m.userId);
          return notify({
            type: 'funding.update',
            userIds: p.by === 'FUNDER' ? owners : funders,
            title: `Funding for ${f.project.name} from ${f.funderOrg.name}: ${String(p.kind).replace(/_/g, ' ')}`,
            body: 'This is a funding commitment, not a payment.',
            link: `/workspace/funding/${aggregateId}`,
            key: `funding:${aggregateId}:${f.revision}:${String(p.kind)}`,
          });
        }
        case 'moderation.appeal_decided':
          return notify({
            type: 'moderation.action',
            userIds: [p.userId as string],
            title: p.reversed
              ? 'Your appeal was accepted'
              : 'We reviewed your appeal and the decision stands',
            body: `Moderator note: ${p.reason ?? ''}`,
            link: `/appeals/${p.actionId as string}`,
            key: `appeal:${aggregateId}`,
          });
        default:
          return { created: 0 };
      }
    },

    /** Worker: email one notification. Idempotent per notification; suppressed addresses are skipped. */
    async sendEmail(notificationId: string) {
      const key = `n:${notificationId}`;
      if ((await uow.read.notifications.findDelivery(key))?.status === 'SENT') return 'already';
      const n = await uow.read.notifications.find(notificationId);
      const user = n && (await uow.read.notifications.recipientEmail(n.recipientUserId));
      if (!n || !user?.email || user.status !== 'ACTIVE' || !email) return 'skipped';
      const essential = NOTIFICATION_TYPES[n.type as NotificationType]?.essential ?? false;
      if (await uow.read.notifications.isSuppressed(user.email)) {
        await uow.run((r) =>
          r.notifications.recordDelivery(key, {
            toAddress: user.email!,
            subject: n.title,
            status: 'SUPPRESSED',
          }),
        );
        return 'suppressed';
      }
      const unsub = unsubscribeUrls(n.recipientUserId, n.type);
      const { html, text } = renderNotificationEmail(
        { type: n.type, title: n.title, body: n.body, link: n.link },
        appUrl,
        essential ? undefined : unsub.page,
      );
      try {
        const { messageId } = await email.send({
          to: user.email,
          subject: n.title,
          text,
          html,
          headers: essential
            ? undefined
            : {
                'List-Unsubscribe': `<${unsub.oneClick}>`,
                'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
              },
        });
        await uow.run(async (r) => {
          await r.notifications.recordDelivery(key, {
            toAddress: user.email!,
            subject: n.title,
            status: 'SENT',
            providerMessageId: messageId,
          });
          await r.notifications.markEmailed([n.id], clock.now());
        });
        return 'sent';
      } catch (e) {
        await uow.run((r) =>
          r.notifications.recordDelivery(key, {
            toAddress: user.email!,
            subject: n.title,
            status: 'FAILED',
            lastError: String(e).slice(0, 1000),
          }),
        );
        throw e; // the job retries
      }
    },

    /** Worker cron: one email per user listing unread notifications they chose to get as a digest. */
    async digest(frequency: 'DAILY' | 'WEEKLY') {
      if (!email) return { sent: 0 };
      const now = clock.now();
      const windowMs = (frequency === 'DAILY' ? 1 : 7) * 86400_000;
      const pending = await uow.read.notifications.pendingSince(new Date(now.getTime() - windowMs));
      const byUser = new Map<string, typeof pending>();
      for (const n of pending) byUser.set(n.recipientUserId, [...(byUser.get(n.recipientUserId) ?? []), n]);
      let sent = 0;
      for (const [uid, items] of byUser) {
        const prefs = new Map((await uow.read.notifications.preferences(uid)).map((p) => [p.type, p.email]));
        const mine = items.filter(
          (n) => (prefs.get(n.type) ?? NOTIFICATION_TYPES[n.type as NotificationType]?.email) === frequency,
        );
        if (!mine.length) continue;
        const user = await uow.read.notifications.recipientEmail(uid);
        if (
          !user?.email ||
          user.status !== 'ACTIVE' ||
          (await uow.read.notifications.isSuppressed(user.email))
        )
          continue;
        const key = `digest:${frequency}:${uid}:${Math.floor(now.getTime() / windowMs)}`;
        if ((await uow.read.notifications.findDelivery(key))?.status === 'SENT') continue;
        const subject = `${mine.length} update${mine.length === 1 ? '' : 's'} on Raydr`;
        const { html, text } = renderEmail(
          {
            preheader: mine[0]!.title,
            heading: `${mine.length} update${mine.length === 1 ? '' : 's'} since your last ${frequency === 'DAILY' ? 'daily' : 'weekly'} summary`,
            // News from followed companies gets its own section, after the person's own updates (#112).
            items: mine
              .filter((n) => n.type !== 'project.followed')
              .map((n) => ({ title: n.title, url: `${appUrl}${n.link}` })),
            sections: [
              {
                heading: 'From companies you follow',
                items: mine
                  .filter((n) => n.type === 'project.followed')
                  .map((n) => ({ title: n.title, url: `${appUrl}${n.link}` })),
              },
            ],
            action: { label: 'Open your inbox', url: `${appUrl}/inbox` },
            footer: {
              reason: `You chose a ${frequency === 'DAILY' ? 'daily' : 'weekly'} summary for these updates.`,
              manageUrl: `${appUrl}/account/notifications`,
            },
          },
          appUrl,
        );
        const { messageId } = await email.send({
          to: user.email,
          subject,
          text,
          html,
          headers: { 'List-Unsubscribe': `<${appUrl}/account/notifications>` },
        });
        await uow.run(async (r) => {
          await r.notifications.recordDelivery(key, {
            toAddress: user.email!,
            subject,
            status: 'SENT',
            providerMessageId: messageId,
          });
          await r.notifications.markEmailed(
            mine.map((n) => n.id),
            now,
          );
        });
        sent++;
      }
      return { sent };
    },

    // ── inbox and preferences (web)
    async inbox(actor: Actor, before?: Date) {
      const uid = userId(actor);
      const [items, unread] = await Promise.all([
        uow.read.notifications.list(uid, before),
        uow.read.notifications.unreadCount(uid),
      ]);
      return { items, unread };
    },
    unreadCount: (actor: Actor) =>
      actor.kind === 'user' ? uow.read.notifications.unreadCount(actor.userId) : Promise.resolve(0),
    async markRead(actor: Actor, ids: string[] | 'all') {
      const uid = userId(actor);
      return { updated: (await uow.run((r) => r.notifications.markRead(uid, ids, clock.now()))).count };
    },
    async preferences(actor: Actor) {
      const uid = userId(actor);
      const [rows, user] = await Promise.all([
        uow.read.notifications.preferences(uid),
        uow.read.notifications.recipientEmail(uid),
      ]);
      const byType = new Map(rows.map((p) => [p.type, p]));
      return {
        suppressed: user?.email ? await uow.read.notifications.suppression(user.email) : null,
        types: Object.entries(NOTIFICATION_TYPES)
          // Only Raydr admins get escalations, so only they see the switch.
          .filter(
            ([type]) =>
              type !== 'task.escalated' || (actor.kind === 'user' && actor.platformRoles.includes('ADMIN')),
          )
          .map(([type, d]) => ({
            type,
            essential: d.essential,
            inApp: d.essential || (byType.get(type)?.inApp ?? true),
            email: d.essential ? 'IMMEDIATE' : (byType.get(type)?.email ?? d.email),
          })),
      };
    },
    async setPreference(actor: Actor, type: string, p: { inApp?: boolean; email?: Frequency }) {
      const uid = userId(actor);
      if (!isNotificationType(type)) throw new ValidationError('notification.unknown_type');
      if (NOTIFICATION_TYPES[type].essential) throw new ValidationError('notification.essential');
      await uow.run((r) => r.notifications.setPreference(uid, type, p));
      return { type, ...p };
    },
    /** One-click unsubscribe from an email link (signed, no sign-in needed). */
    async unsubscribe(token: string) {
      const t = signer?.verify<{ u: string; t: string }>(token);
      if (!t || !isNotificationType(t.t) || NOTIFICATION_TYPES[t.t].essential)
        throw new ValidationError('notification.bad_token');
      await uow.run((r) => r.notifications.setPreference(t.u, t.t, { email: 'NEVER' }));
      return { type: t.t };
    },
    /** The user fixed their address and wants email again. */
    async clearSuppression(actor: Actor) {
      const user = await uow.read.notifications.recipientEmail(userId(actor));
      if (user?.email) await uow.run((r) => r.notifications.unsuppress(user.email!));
      return { ok: true };
    },
    /** Provider bounce/complaint webhook: suppress the address. */
    async recordBounce(e: { type: 'bounce' | 'complaint'; email: string; messageId?: string }) {
      await uow.run(async (r) => {
        await r.notifications.suppress(e.email, e.type.toUpperCase());
        if (e.messageId)
          await r.notifications.markDeliveryByMessageId(
            e.messageId,
            e.type === 'bounce' ? 'BOUNCED' : 'COMPLAINED',
          );
      });
      return { suppressed: true };
    },
  };
}
export type NotificationService = ReturnType<typeof createNotificationService>;
