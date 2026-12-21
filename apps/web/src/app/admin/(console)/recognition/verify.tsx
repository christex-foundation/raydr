'use client';

import { useTranslations } from 'next-intl';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAdminAction } from '../use-admin-action';

export function VerifyRegistry({ projectId, url }: { projectId: string; url: string }) {
  const t = useTranslations('Recognition');
  const { run, busy, error, stepUp } = useAdminAction();
  return (
    <div className="space-y-2">
      <Button
        disabled={busy || !url}
        onClick={() =>
          run(() => api(`/api/v1/admin/projects/${projectId}/registry`, { method: 'POST', body: { url } }))
        }
      >
        {t('verify')}
      </Button>
      <FormError code={error} />
      {stepUp}
    </div>
  );
}
