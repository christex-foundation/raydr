'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAdminAction } from '../use-admin-action';
import { area, label } from '../classes';

function Decide({ url, field, yes, no }: { url: string; field: 'act' | 'reverse'; yes: string; no: string }) {
  const t = useTranslations('Moderation');
  const { run, busy, error, stepUp } = useAdminAction();
  const [text, setText] = useState('');
  const send = (v: boolean) =>
    run(() =>
      api(url, { method: 'POST', body: { [field]: v, [field === 'act' ? 'reason' : 'note']: text } }),
    );
  return (
    <div className="space-y-3">
      <label className={label}>
        {t('why')}
        <span className="block text-sm font-normal text-muted-foreground">{t('whyMin')}</span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          maxLength={2000}
          className={`${area} mt-2 font-normal`}
        />
      </label>
      <FormError code={error} />
      <div className="flex flex-wrap gap-2">
        <ConfirmButton
          variant="destructive"
          disabled={busy || text.trim().length < 10}
          question={t('sure')}
          yes={yes}
          onConfirm={() => send(true)}
        >
          {yes}
        </ConfirmButton>
        <Button variant="outline" disabled={busy || text.trim().length < 10} onClick={() => send(false)}>
          {no}
        </Button>
      </div>
      {stepUp}
    </div>
  );
}

export function ReportDecision({
  id,
  targetType,
}: {
  id: string;
  targetType: 'PROJECT' | 'CONTRIBUTOR' | 'COMMENT' | 'TASK';
}) {
  const t = useTranslations('Moderation');
  return (
    <Decide
      url={`/api/v1/admin/reports/${id}/decision`}
      field="act"
      yes={t(`act.${targetType}`)}
      no={t('dismiss')}
    />
  );
}

export function AppealDecision({ id }: { id: string }) {
  const t = useTranslations('Moderation');
  return (
    <Decide
      url={`/api/v1/admin/appeals/${id}/decision`}
      field="reverse"
      yes={t('reverse')}
      no={t('uphold')}
    />
  );
}
