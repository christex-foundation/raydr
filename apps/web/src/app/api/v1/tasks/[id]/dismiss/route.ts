import { IdParams } from '@pipeline/contracts';
import { apiHandler } from '@/server/apiHandler';

export const runtime = 'nodejs';

/** "Not for me": stop recommending a task to the signed-in person (#123). DELETE undoes it. */
export const PUT = apiHandler({ params: IdParams }, async ({ actor, params, services }) => ({
  body: await services.contributors.dismissTask(actor, params.id, true),
}));

export const DELETE = apiHandler({ params: IdParams }, async ({ actor, params, services }) => ({
  body: await services.contributors.dismissTask(actor, params.id, false),
}));
