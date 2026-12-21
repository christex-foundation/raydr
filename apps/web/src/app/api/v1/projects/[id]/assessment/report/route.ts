import { IdParams } from '@pipeline/contracts';
import { assessmentReport } from '@pipeline/domain';
import { getTranslations } from 'next-intl/server';
import { apiHandler } from '@/server/apiHandler';

export const runtime = 'nodejs';

/** The company's team only: the current check as a Markdown file (#98). */
export const GET = apiHandler({ params: IdParams }, async ({ actor, params, services }) => {
  const data = await services.assessment.dashboard(actor, params.id);
  const t = await getTranslations('Dashboard');
  const areaName = (id: string) =>
    data.dpg ? (data.standard.indicators.find((i) => i.id === id)?.name ?? id) : t(`areas.${id}`);
  return {
    raw: assessmentReport(data, areaName),
    headers: {
      'content-type': 'text/markdown; charset=utf-8',
      'content-disposition': `attachment; filename="${data.project.slug}-report.md"`,
      'cache-control': 'no-store',
    },
  };
});
