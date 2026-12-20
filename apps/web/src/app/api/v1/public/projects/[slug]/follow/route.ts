import { SlugParams } from '@pipeline/contracts';
import { apiHandler } from '@/server/apiHandler';

export const runtime = 'nodejs';

/** Follow a public project (#109). Signed-in people only. */
export const PUT = apiHandler({ params: SlugParams }, async ({ actor, params, services }) => ({
  body: await services.contributors.follow(actor, params.slug, true),
}));

export const DELETE = apiHandler({ params: SlugParams }, async ({ actor, params, services }) => ({
  body: await services.contributors.follow(actor, params.slug, false),
}));
