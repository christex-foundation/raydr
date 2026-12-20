import { ExtensionRequestBody, IdParams } from '@pipeline/contracts';
import { apiHandler } from '@/server/apiHandler';

export const runtime = 'nodejs';

export const POST = apiHandler(
  { params: IdParams, body: ExtensionRequestBody },
  async ({ actor, params, body, services, meta }) => ({
    body: await services.contributions.askForTime(actor, params.id, body.weeks, body.note, meta),
  }),
);
