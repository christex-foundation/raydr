import { IdParams } from '@pipeline/contracts';
import { apiHandler } from '@/server/apiHandler';

export const runtime = 'nodejs';

/** Save a public task for later (#110). */
export const PUT = apiHandler({ params: IdParams }, async ({ actor, params, services }) => ({
  body: await services.contributors.saveTask(actor, params.id, true),
}));

export const DELETE = apiHandler({ params: IdParams }, async ({ actor, params, services }) => ({
  body: await services.contributors.saveTask(actor, params.id, false),
}));
