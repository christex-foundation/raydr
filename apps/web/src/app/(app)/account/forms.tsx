'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { API_TOKEN_SCOPES } from '@pipeline/contracts';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';

const label = 'block text-sm font-medium';
const area = 'field h-auto w-full py-2';

type Profile = { timezone: string | null } | null;

export function ProfileForm({ profile }: { profile: Profile }) {
  const t = useTranslations('Account');
  const { run, busy, error } = useAction();
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const body = { timezone: String(fd.get('timezone') || 'UTC') };
        setSaved(!!(await run(() => api('/api/v1/me', { method: 'PATCH', body }).then(() => true))));
      }}
    >
      <div className="space-y-1.5">
        <label htmlFor="acct-tz" className={label}>
          {t('timezone')}
        </label>
        <input
          id="acct-tz"
          name="timezone"
          defaultValue={profile?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone}
          aria-describedby="acct-tz-help"
          className="field w-full max-w-sm"
        />
        <p id="acct-tz-help" className="text-sm text-muted-foreground">
          {t('timezoneHelp')}
        </p>
      </div>
      <FormError code={error} />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy}>
          {t('save')}
        </Button>
        {saved && (
          <span role="status" className="text-sm text-success">
            {t('saved')}
          </span>
        )}
      </div>
    </form>
  );
}

// Sessions past this many fold behind "show more".
const SHOWN = 4;

export function SessionList({
  sessions,
}: {
  sessions: { id: string; current: boolean; userAgent: string | null; expires: string }[];
}) {
  const t = useTranslations('Account');
  const { run, busy, error } = useAction();
  const [all, setAll] = useState(false);
  // This device first, so the one you can't sign out of never hides behind "show more".
  const sorted = [...sessions].sort((a, b) => Number(b.current) - Number(a.current));
  const shown = all ? sorted : sorted.slice(0, SHOWN);
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-border border-y border-border text-sm">
        {shown.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-3 py-3">
            <span className="min-w-0">
              <span className="block truncate">{s.userAgent ?? t('unknownDevice')}</span>
              <span className={s.current ? 'text-success' : 'text-muted-foreground'}>
                {s.current ? t('thisDevice') : t('expires', { date: s.expires })}
              </span>
            </span>
            {!s.current && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => run(() => api(`/api/v1/me/sessions/${s.id}`, { method: 'DELETE' }))}
              >
                {t('revoke')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        {sorted.length > SHOWN && !all && (
          <button
            type="button"
            onClick={() => setAll(true)}
            className="text-sm underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
          >
            {t('showMore', { n: sorted.length - SHOWN })}
          </button>
        )}
        {sessions.length > 1 && (
          <ConfirmButton
            variant="outline"
            disabled={busy}
            question={t('revokeOthersConfirm')}
            yes={t('revokeOthersYes')}
            onConfirm={() =>
              run(async () => {
                await api('/api/v1/me/sessions/revoke', { method: 'POST' });
                toast.success(t('othersSignedOut'));
              })
            }
          >
            {t('revokeOthers')}
          </ConfirmButton>
        )}
      </div>
      <FormError code={error} />
    </div>
  );
}

type ApiTokenRow = { id: string; name: string; prefix: string; scopes: string[]; meta: string };

export function ApiTokens({ tokens }: { tokens: ApiTokenRow[] }) {
  const t = useTranslations('Account');
  const { run, busy, error } = useAction();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['read']);
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-5">
      {created && (
        <div role="status" className="space-y-2 rounded-card border border-border bg-card p-4 text-sm">
          <p className="font-medium">{t('tokenCreated')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 break-all">{created}</code>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigator.clipboard.writeText(created).then(() => setCopied(true))}
            >
              {copied ? t('tokenCopied') : t('tokenCopy')}
            </Button>
          </div>
        </div>
      )}
      {tokens.length > 0 ? (
        <ul className="divide-y divide-border border-y border-border text-sm">
          {tokens.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="min-w-0">
                <span className="block truncate font-medium">{k.name}</span>
                <span className="text-muted-foreground">
                  <code>{k.prefix}…</code> ·{' '}
                  {k.scopes.map((s) => t(`scope_${s.replace(':', '_')}`)).join(', ')} · {k.meta}
                </span>
              </span>
              <ConfirmButton
                variant="ghost"
                size="sm"
                disabled={busy}
                question={t('tokenRevokeConfirm', { name: k.name })}
                yes={t('tokenRevoke')}
                onConfirm={() =>
                  run(async () => {
                    await api(`/api/v1/me/api-tokens/${k.id}`, { method: 'DELETE' });
                    toast.success(t('tokenRevoked'));
                  })
                }
              >
                {t('tokenRevoke')}
              </ConfirmButton>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t('tokenNone')}</p>
      )}
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setCopied(false);
          const r = await run(() =>
            api<{ token: string }>('/api/v1/me/api-tokens', { method: 'POST', body: { name, scopes } }),
          );
          if (r) {
            setCreated(r.token);
            setName('');
          }
        }}
      >
        <div className="space-y-1.5">
          <label htmlFor="acct-token-name" className={label}>
            {t('tokenName')}
          </label>
          <input
            id="acct-token-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('tokenNamePlaceholder')}
            maxLength={60}
            required
            className="field w-full max-w-sm"
          />
        </div>
        <fieldset className="space-y-2">
          <legend className={label}>{t('tokenScopes')}</legend>
          {API_TOKEN_SCOPES.map((s) => (
            <label key={s} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4"
                checked={scopes.includes(s)}
                onChange={(e) => setScopes(e.target.checked ? [...scopes, s] : scopes.filter((x) => x !== s))}
              />
              {t(`scope_${s.replace(':', '_')}`)}
            </label>
          ))}
        </fieldset>
        <FormError code={error} />
        <Button type="submit" disabled={busy || !name.trim() || scopes.length === 0}>
          {t('tokenCreate')}
        </Button>
      </form>
    </div>
  );
}

export function TotpSetup() {
  const t = useTranslations('Account');
  const { run, busy, error } = useAction();
  const [pending, setPending] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [code, setCode] = useState('');
  if (!pending)
    return (
      <div className="space-y-3">
        <p className="text-sm">{t('totpWhy')}</p>
        <Button
          disabled={busy}
          onClick={async () =>
            setPending(
              (await run(
                () => api<{ secret: string; otpauthUri: string }>('/api/v1/me/totp', { method: 'POST' }),
                { refresh: false },
              )) ?? null,
            )
          }
        >
          {t('totpStart')}
        </Button>
        <FormError code={error} />
      </div>
    );
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => api('/api/v1/me/totp/confirm', { method: 'POST', body: { code } }));
      }}
    >
      <p className="text-sm">{t('totpAdd')}</p>
      <p className="rounded-card border border-border bg-secondary p-3 font-mono text-sm break-all">
        {pending.secret}
      </p>
      <a
        href={pending.otpauthUri}
        className="inline-block text-sm underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
      >
        {t('totpOpenApp')}
      </a>
      <div className="space-y-1.5">
        <label htmlFor="acct-totp" className={label}>
          {t('totpCode')}
        </label>
        <input
          id="acct-totp"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          required
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          className="field w-36 font-mono tracking-widest"
        />
      </div>
      <FormError code={error} />
      <Button type="submit" disabled={busy || code.length !== 6}>
        {t('totpConfirm')}
      </Button>
    </form>
  );
}

export function DeletionRequest({ pending }: { pending: boolean }) {
  const t = useTranslations('Account');
  const { run, busy, error } = useAction();
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(false);
  if (pending)
    return <p className="rounded-card border border-border bg-card p-4 text-sm">{t('deletionPending')}</p>;
  return (
    <div className="space-y-4 rounded-card border border-destructive/40 p-5">
      <p className="max-w-[60ch] text-sm">{t('deletionWhat')}</p>
      <div className="space-y-1.5">
        <label htmlFor="acct-del-note" className={label}>
          {t('deletionNote')}
        </label>
        <textarea
          id="acct-del-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={2000}
          rows={2}
          className={area}
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-[var(--color-error)]"
          checked={confirm}
          onChange={(e) => setConfirm(e.target.checked)}
        />
        {t('deletionConfirm')}
      </label>
      <FormError code={error} />
      <Button
        variant="destructive"
        disabled={busy || !confirm}
        onClick={() =>
          run(() => api('/api/v1/me/deletion-request', { method: 'POST', body: { note: note || undefined } }))
        }
      >
        {t('deletionSubmit')}
      </Button>
    </div>
  );
}

export function DataRequests({
  requests,
}: {
  requests: {
    id: string;
    type: string;
    status: string;
    createdAt: string;
    dueAt: string | null;
    resolution: string | null;
  }[];
}) {
  const t = useTranslations('Account');
  const { run, busy, error } = useAction();
  const [type, setType] = useState<'CORRECTION' | 'OBJECTION'>('CORRECTION');
  const [note, setNote] = useState('');
  return (
    <div className="space-y-8 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-border bg-card p-4">
        <p className="max-w-[44ch] text-muted-foreground">{t('downloadHelp')}</p>
        <a
          href="/api/v1/me/export"
          download
          className="font-medium underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
        >
          {t('downloadData')}
        </a>
      </div>
      <fieldset className="space-y-4">
        <legend className="mb-3 font-medium">{t('requestTitle')}</legend>
        <div className="space-y-1.5">
          <label htmlFor="acct-req-type" className={label}>
            {t('requestType')}
          </label>
          <select
            id="acct-req-type"
            value={type}
            onChange={(e) => setType(e.target.value as typeof type)}
            className="field w-full max-w-xs"
          >
            <option value="CORRECTION">{t('requestTypes.CORRECTION')}</option>
            <option value="OBJECTION">{t('requestTypes.OBJECTION')}</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="acct-req-note" className={label}>
            {t('requestNote')}
          </label>
          <textarea
            id="acct-req-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={2000}
            rows={3}
            className={area}
          />
        </div>
        <FormError code={error} />
        <Button
          disabled={busy || !note.trim()}
          onClick={() => run(() => api('/api/v1/me/data-requests', { method: 'POST', body: { type, note } }))}
        >
          {t('requestSend')}
        </Button>
      </fieldset>
      {requests.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-medium">{t('requestsSent')}</h3>
          <ul className="divide-y divide-border border-y border-border">
            {requests.map((r) => (
              <li key={r.id} className="grid gap-1 py-3 sm:grid-cols-[1fr_auto] sm:gap-4">
                <div>
                  <p className="font-medium">{t(`requestTypes.${r.type}`)}</p>
                  {r.resolution && <p className="text-muted-foreground">{r.resolution}</p>}
                  {r.dueAt && r.status !== 'COMPLETED' && r.status !== 'REJECTED' && (
                    <p className="text-muted-foreground">{t('requestDue', { date: r.dueAt.slice(0, 10) })}</p>
                  )}
                </div>
                <p className="flex gap-3 text-muted-foreground sm:flex-col sm:items-end sm:gap-0">
                  <span className="text-foreground">{t(`requestStatus.${r.status}`)}</span>
                  <time dateTime={r.createdAt} className="tabular-nums">
                    {r.createdAt.slice(0, 10)}
                  </time>
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
