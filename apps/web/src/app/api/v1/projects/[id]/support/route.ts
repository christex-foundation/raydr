import { IdParams, SupportBody } from '@pipeline/contracts';
import { apiHandler } from '@/server/apiHandler';

export const runtime = 'nodejs';

/** What help the project needs, shown on its public page; no kinds turns the ask off (#93). */
export const PUT = apiHandler(
  { params: IdParams, body: SupportBody },
  async ({ actor, params, body, services, meta }) => ({
    body: await services.projects.setSupport(actor, params.id, body, meta),
  }),
);
