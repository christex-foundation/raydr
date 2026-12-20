import { IdParams } from '@pipeline/contracts';
import { apiHandler } from '@/server/apiHandler';

export const runtime = 'nodejs';

export const POST = apiHandler({ params: IdParams }, async ({ actor, params, services }) => ({
  body: await services.contributions.stillOnIt(actor, params.id),
}));
