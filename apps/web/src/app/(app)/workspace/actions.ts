'use server';

import { projectTourKeys } from '@/lib/tour-steps';
import { currentActor } from '@/server/actor';
import { getContainer } from '@/server/container';

export async function claimWorkspaceTour() {
  const actor = await currentActor();
  return actor.kind === 'user' && getContainer().services.identity.claimWorkspaceTour(actor);
}

export async function claimProjectTour(projectId: string, tourKey: string) {
  if (tourKey === 'project.first') {
    const actor = await currentActor();
    return actor.kind === 'user' && getContainer().services.projects.claimFirstProjectTour(actor, projectId);
  }
  if (!projectTourKeys.has(tourKey)) return false;
  const actor = await currentActor();
  return actor.kind === 'user' && getContainer().services.identity.claimTour(actor, tourKey);
}

/** The first-session contributor setup (#120) is offered once: saving or skipping it both count. */
export async function finishContributorSetup() {
  const actor = await currentActor();
  return actor.kind === 'user' && getContainer().services.identity.claimTour(actor, 'contributor.setup');
}
