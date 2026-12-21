'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmButton } from '@/components/confirm-button';
import { api } from '@/lib/api';
import { area } from '../../classes';
import { useAdminAction } from '../../use-admin-action';

const DECISIONS = ['APPROVE', 'REQUEST_CHANGES', 'REJECT', 'ESCALATE'] as const;

export function DecisionForm({ projectId }: { projectId: string }) {
  const t = useTranslations('Admin');
  const id = useId();
  const [decision, setDecision] = useState<(typeof DECISIONS)[number]>('APPROVE');
  const [rationale, setRationale] = useState('');
  const { run, error, busy, stepUp } = useAdminAction();
  const needsWhy = decision !== 'APPROVE';
  return (
    <section aria-labelledby={`${id}-h`} className="space-y-4 rounded-card border border-border bg-card p-5">
      <h2 id={`${id}-h`} className="max-w-none text-base">
        {t('decide')}
      </h2>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() =>
            api(`/api/v1/admin/admissions/${projectId}`, {
              method: 'POST',
              body: { decision, rationale: rationale || undefined },
            }),
          );
        }}
      >
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="sr-only">{t('decide')}</legend>
          {DECISIONS.map((d) => (
            <label
              key={d}
              className="flex cursor-pointer items-center gap-2.5 rounded-control border border-field px-3 py-2 text-sm transition-colors hover:border-ink-3 has-checked:border-primary has-checked:bg-primary/10"
            >
              <input
                type="radio"
                name="decision"
                value={d}
                checked={decision === d}
                onChange={() => setDecision(d)}
              />
              {t(`decision.${d}`)}
            </label>
          ))}
        </fieldset>
        <label htmlFor={`${id}-why`} className="block text-sm font-medium">
          {needsWhy ? t('rationaleRequired') : t('rationaleOptional')}
        </label>
        <textarea
          id={`${id}-why`}
          value={rationale}
          onChange={(e) => setRationale(e.target.value)}
          required={needsWhy}
          minLength={needsWhy ? 10 : undefined}
          maxLength={4000}
          rows={4}
          className={area}
        />
        {decision === 'APPROVE' && <p className="text-sm text-muted-foreground">{t('approveNote')}</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {t('actionFailed', { code: error })}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {t('submitDecision')}
        </Button>
      </form>
      {stepUp}
    </section>
  );
}

export function ModerationForm({
  projectId,
  state,
}: {
  projectId: string;
  state: 'APPROVED' | 'SUSPENDED' | 'ARCHIVED';
}) {
  const t = useTranslations('Admin');
  const id = useId();
  const [reason, setReason] = useState('');
  const { run, error, busy, stepUp } = useAdminAction();
  const act = (to: 'SUSPENDED' | 'APPROVED' | 'ARCHIVED') =>
    run(() =>
      api(`/api/v1/admin/projects/${projectId}/moderation`, { method: 'POST', body: { to, reason } }),
    );
  const ok = reason.trim().length >= 10 && !busy;
  return (
    <section aria-labelledby={`${id}-h`} className="space-y-4 rounded-card border border-border bg-card p-5">
      <h2 id={`${id}-h`} className="max-w-none text-base">
        {t('moderation')}
      </h2>
      <label htmlFor={`${id}-why`} className="block text-sm font-medium">
        {t('moderationReason')}
      </label>
      <textarea
        id={`${id}-why`}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={2000}
        rows={3}
        className={area}
        aria-describedby={`${id}-min`}
      />
      <p id={`${id}-min`} className="text-sm text-muted-foreground">
        {t('reasonMin')}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t('actionFailed', { code: error })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {state === 'APPROVED' ? (
          <ConfirmButton
            variant="destructive"
            disabled={!ok}
            question={t('suspendConfirm')}
            yes={t('suspend')}
            onConfirm={() => void act('SUSPENDED')}
          >
            {t('suspend')}
          </ConfirmButton>
        ) : (
          <Button disabled={!ok} onClick={() => void act('APPROVED')}>
            {t('reinstate')}
          </Button>
        )}
        {state !== 'ARCHIVED' && (
          <ConfirmButton
            variant="outline"
            disabled={!ok}
            question={t('archiveConfirm')}
            yes={t('archive')}
            onConfirm={() => void act('ARCHIVED')}
          >
            {t('archive')}
          </ConfirmButton>
        )}
      </div>
      {stepUp}
    </section>
  );
}

export function SponsorshipForm({ projectId, enabled }: { projectId: string; enabled: boolean }) {
  const t = useTranslations('Admin');
  const id = useId();
  const [reason, setReason] = useState('');
  const { run, error, busy, stepUp } = useAdminAction();
  return (
    <section aria-labelledby={`${id}-h`} className="space-y-4 rounded-card border border-border bg-card p-5">
      <h2 id={`${id}-h`} className="max-w-none text-base">
        {t('sponsorship')}
      </h2>
      <p className="text-sm">{t(enabled ? 'sponsorshipOn' : 'sponsorshipOff')}</p>
      <label htmlFor={`${id}-why`} className="block text-sm font-medium">
        {t('moderationReason')}
      </label>
      <textarea
        id={`${id}-why`}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={2000}
        rows={2}
        className={area}
        aria-describedby={`${id}-min`}
      />
      <p id={`${id}-min`} className="text-sm text-muted-foreground">
        {t('reasonMin')}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t('actionFailed', { code: error })}
        </p>
      )}
      <Button
        variant={enabled ? 'outline' : 'default'}
        disabled={busy || reason.trim().length < 10}
        onClick={() =>
          void run(() =>
            api(`/api/v1/admin/projects/${projectId}/sponsorship`, {
              method: 'POST',
              body: { enabled: !enabled, reason },
            }),
          )
        }
      >
        {t(enabled ? 'disableSponsorship' : 'enableSponsorship')}
      </Button>
      {stepUp}
    </section>
  );
}

export function VerifyAnswer({ projectId, questionId }: { projectId: string; questionId: string }) {
  const t = useTranslations('Admin');
  const { run, error, busy, stepUp } = useAdminAction();
  return (
    <span className="inline-flex flex-col gap-1">
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() =>
          void run(() =>
            api(`/api/v1/admin/projects/${projectId}/answers/${questionId}/verify`, { method: 'POST' }),
          )
        }
      >
        {t('verify')}
      </Button>
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {t('actionFailed', { code: error })}
        </span>
      )}
      {stepUp}
    </span>
  );
}

const OVERRIDE_STATUSES = ['MET', 'PARTIAL', 'NOT_MET', 'HUMAN_VERIFICATION_REQUIRED'] as const;

export function OverrideRule({
  ruleResultId,
  evidence,
}: {
  ruleResultId: string;
  evidence: { id: string; ref: string }[];
}) {
  const t = useTranslations('Admin');
  const id = useId();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<(typeof OVERRIDE_STATUSES)[number]>('MET');
  const [rationale, setRationale] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const { run, error, busy, stepUp } = useAdminAction();
  if (!open)
    return (
      <Button size="sm" variant="ghost" className="mt-2 -ml-2" onClick={() => setOpen(true)}>
        {t('override')}
      </Button>
    );
  return (
    <>
      <form
        className="mt-3 space-y-3 rounded-card border border-line bg-background/40 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() =>
            api(`/api/v1/admin/rule-results/${ruleResultId}/override`, {
              method: 'POST',
              body: { status, rationale, evidenceIds: picked },
            }),
          );
        }}
      >
        <label className="flex flex-wrap items-center gap-2 text-sm">
          {t('overrideStatus')}
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
            className="field h-9"
          >
            {OVERRIDE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`overrideStatuses.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="space-y-2 text-sm">
          <legend className="mb-2">{t('overrideEvidence')}</legend>
          {evidence.length === 0 && <p className="text-muted-foreground">{t('noEvidence')}</p>}
          {evidence.map((ev) => (
            <label key={ev.id} className="mr-4 inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={picked.includes(ev.id)}
                onChange={(e) =>
                  setPicked(e.target.checked ? [...picked, ev.id] : picked.filter((x) => x !== ev.id))
                }
              />
              {ev.ref}
            </label>
          ))}
        </fieldset>
        <label htmlFor={`${id}-r`} className="block text-sm font-medium">
          {t('rationaleRequired')}
        </label>
        <textarea
          id={`${id}-r`}
          value={rationale}
          onChange={(e) => setRationale(e.target.value)}
          minLength={10}
          required
          rows={2}
          className={area}
        />
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {t('actionFailed', { code: error })}
          </p>
        )}
        <Button
          size="sm"
          type="submit"
          disabled={busy || picked.length === 0 || rationale.trim().length < 10}
        >
          {t('applyOverride')}
        </Button>
      </form>
      {stepUp}
    </>
  );
}
