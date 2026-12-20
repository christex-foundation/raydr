import { AssignmentDecisionBody, IdParams } from '@pipeline/contracts';
import { apiHandler } from '@/server/apiHandler';

export const runtime = 'nodejs';

export const POST = apiHandler(
  { params: IdParams, body: AssignmentDecisionBody },
  async ({ actor, params, body, services, meta }) => ({
    body: await services.contributions.answerTime(actor, params.id, body.approve, meta),
  }),
);
