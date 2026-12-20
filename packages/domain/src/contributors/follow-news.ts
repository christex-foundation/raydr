import type { Repositories } from '@pipeline/db';

export const FOLLOWER_NEWS = 'project.follower_news';

/**
 * Something a project's followers hear about (#109): public open tasks (one event per project per day, named
 * after the first), or a public milestone reached (once per milestone). Callers pass only public work; the
 * notification checks the project is still public before sending.
 */
export const followerNews = (
  r: Repositories,
  now: Date,
  n: { projectId: string; kind: 'tasks' | 'milestone'; title: string; milestoneId?: string },
) => {
  const day = now.toISOString().slice(0, 10);
  return r.outbox.addOnce({
    type: FOLLOWER_NEWS,
    aggregateId: n.projectId,
    dedupeKey: `${FOLLOWER_NEWS}:${n.kind === 'milestone' ? n.milestoneId : `${n.projectId}:${day}`}`,
    payload: { ...n, day },
  });
};
