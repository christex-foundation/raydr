'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';

const STATES = [
  'SUBMITTED',
  'IN_REVIEW',
  'CHANGES_REQUESTED',
  'DECLINED',
  'RECOGNIZED_PENDING_VERIFICATION',
] as const;
type Status = {
  state: (typeof STATES)[number];
  submittedOn: string;
  registryUrl: string | null;
  note: string | null;
};
const input = 'field mt-1.5 w-full';

export function ExternalStatus({
  projectId,
  canEdit,
  status,
  verified,
}: {
  projectId: string;
  canEdit: boolean;
  status: Status | null;
  verified: { url: string } | null;
}) {
  const t = useTranslations('Application');
  const { run, busy, error } = useAction();
  const [saved, setSaved] = useState(false);
  const [state, setState] = useState<Status['state'] | ''>(status?.state ?? '');
  const [submittedOn, setSubmittedOn] = useState(status?.submittedOn.slice(0, 10) ?? '');
  const [registryUrl, setRegistryUrl] = useState(status?.registryUrl ?? '');
  const [note, setNote] = useState(status?.note ?? '');
  const recognized = state === 'RECOGNIZED_PENDING_VERIFICATION';
  return (
    <div className="space-y-3 border-t border-border pt-4">
      <h4 className="font-medium">{t('externalTitle')}</h4>
      {status ? (
        <p>
          {t(`ext.${status.state}`)} · {t('submittedOn', { date: status.submittedOn.slice(0, 10) })}
        </p>
      ) : (
        <p className="text-muted-foreground">{t('notSubmitted')}</p>
      )}
      {verified ? (
        <p role="status" className="font-medium">
          {t('verified')}{' '}
          <a href={verified.url} target="_blank" rel="noopener noreferrer" className="underline">
            {t('registryEntry')}
          </a>
        </p>
      ) : (
        status?.state === 'RECOGNIZED_PENDING_VERIFICATION' && (
          <p className="text-muted-foreground">{t('pendingVerification')}</p>
        )
      )}
      {canEdit && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setSaved(false);
            void run(async () => {
              await api(`/api/v1/projects/${projectId}/application/status`, {
                method: 'PUT',
                body: {
                  state,
                  submittedOn,
                  registryUrl: recognized ? registryUrl : undefined,
                  note: note || undefined,
                },
              });
              setSaved(true);
            });
          }}
        >
          <label className="block font-medium">
            {t('externalState')}
            <select
              value={state}
              onChange={(e) => setState(e.target.value as Status['state'] | '')}
              className={input}
            >
              <option value="">{t('chooseStatus')}</option>
              {STATES.map((s) => (
                <option key={s} value={s}>
                  {t(`ext.${s}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="block font-medium">
            {t('submittedDate')}
            <input
              type="date"
              value={submittedOn}
              onChange={(e) => setSubmittedOn(e.target.value)}
              className={input}
            />
          </label>
          {recognized && (
            <label className="block font-medium">
              {t('registryUrl')}
              <input
                type="url"
                value={registryUrl}
                onChange={(e) => setRegistryUrl(e.target.value)}
                className={input}
              />
            </label>
          )}
          <label className="block font-medium">
            {t('note')}
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={input} />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={busy || !state || !submittedOn || (recognized && !registryUrl)}>
              {t('saveStatus')}
            </Button>
            {/* A greyed-out button with no reason reads as broken: say what it is waiting for. */}
            <span role="status" className="font-normal text-muted-foreground">
              {saved
                ? t('statusSaved')
                : !state || !submittedOn || (recognized && !registryUrl)
                  ? t('statusNeeds')
                  : ''}
            </span>
          </div>
          <FormError code={error} />
        </form>
      )}
    </div>
  );
}
