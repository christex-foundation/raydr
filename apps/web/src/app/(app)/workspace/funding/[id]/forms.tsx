'use client';

import { CURRENCIES, fromMinor, toMinor, type Currency } from '@pipeline/contracts';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { SaveBar, useLeaveWarning } from '@/components/save-bar';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';

type M = {
  title: string;
  allocationMinor: string;
  deliverables: string[];
  acceptanceCriteria: string[];
  public?: boolean;
};
type Row = { title: string; amount: string; deliverables: string; criteria: string; public: boolean };
const lines = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);

export function Editor({
  id,
  mode,
  initial,
}: {
  id: string;
  mode: 'propose' | 'revise';
  initial: { terms: string; currency: string; totalMinor: string; milestones: M[] } | null;
}) {
  const t = useTranslations('Funding');
  const { run, busy, error, setError } = useAction();
  const cur0 = (initial?.currency ?? 'USD') as Currency;
  const [currency, setCurrency] = useState<Currency>(cur0);
  const [terms, setTerms] = useState(initial?.terms ?? '');
  const [total, setTotal] = useState(initial ? fromMinor(initial.totalMinor, cur0) : '');
  const [rows, setRows] = useState<Row[]>(
    initial?.milestones.map((m) => ({
      title: m.title,
      amount: fromMinor(m.allocationMinor, cur0),
      deliverables: m.deliverables.join('\n'),
      criteria: m.acceptanceCriteria.join('\n'),
      public: !!m.public,
    })) ?? [{ title: '', amount: '', deliverables: '', criteria: '', public: false }],
  );
  const snapshot = JSON.stringify([terms, total, currency, rows]);
  const [baseline, setBaseline] = useState(snapshot);
  const [saved, setSaved] = useState(false);
  const dirty = snapshot !== baseline;
  useLeaveWarning(dirty);
  const totalMinor = toMinor(total, currency);
  const allocated = rows.reduce<bigint | null>((acc, r) => {
    const m = toMinor(r.amount, currency);
    return acc === null || m === null ? null : acc + BigInt(m);
  }, 0n);
  const balanced = totalMinor !== null && allocated !== null && BigInt(totalMinor) === allocated;
  const [drafting, setDrafting] = useState(false);
  const [aiDraft, setAiDraft] = useState<string | null>(null);
  /** Ask for a draft, poll until it's ready, then load it into the rows for editing. */
  async function draftMilestones() {
    if (!totalMinor) return setError('funding.total_positive');
    setDrafting(true);
    const started = await run(
      () =>
        api<{ draftId: string }>(`/api/v1/funding/${id}/draft`, {
          method: 'POST',
          body: { currency, totalMinor },
        }),
      {
        refresh: false,
      },
    );
    for (let i = 0; started && i < 60; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      const d = await api<{ id: string; status: string; source: string; milestones: M[] | null } | null>(
        `/api/v1/funding/${id}/draft`,
      ).catch(() => null);
      if (d?.id === started.draftId && d.status === 'DONE' && d.milestones) {
        setRows(
          d.milestones.map((m) => ({
            title: m.title,
            amount: fromMinor(m.allocationMinor, currency),
            deliverables: m.deliverables.join('\n'),
            criteria: m.acceptanceCriteria.join('\n'),
            public: false,
          })),
        );
        setAiDraft(d.source);
        break;
      }
    }
    setDrafting(false);
  }
  const set = (i: number, patch: Partial<Row>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const input = 'field mt-1.5 w-full font-normal';
  const area = 'field mt-1.5 h-auto w-full py-2 font-normal';
  return (
    <form
      aria-labelledby="editor-h"
      className="space-y-6 rounded-card border border-border p-5 sm:p-7"
      onSubmit={(e) => {
        e.preventDefault();
        if (!balanced || !totalMinor) return setError('funding.allocations_mismatch');
        setSaved(false);
        void run(async () => {
          await api(`/api/v1/funding/${id}/${mode}`, {
            method: 'POST',
            body: {
              terms,
              currency,
              totalMinor,
              milestones: rows.map((r) => ({
                title: r.title,
                allocationMinor: toMinor(r.amount, currency),
                deliverables: lines(r.deliverables),
                acceptanceCriteria: lines(r.criteria),
                public: r.public,
              })),
            },
          });
          setBaseline(snapshot);
          setSaved(true);
        });
      }}
    >
      <div className="space-y-1">
        <h2 id="editor-h" className="text-lg font-semibold">
          {t(mode === 'propose' ? 'proposeTitle' : 'reviseTitle')}
        </h2>
        <p className="max-w-[65ch] text-sm text-muted-foreground">{t('reviseHelp')}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-[9rem_minmax(0,16rem)]">
        <label className="text-sm font-medium">
          {t('currency')}
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as Currency)}
            className={input}
          >
            {Object.keys(CURRENCIES).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium">
          {t('totalLabel')}
          <input
            inputMode="decimal"
            value={total}
            onChange={(e) => setTotal(e.target.value)}
            className={input}
          />
        </label>
      </div>
      <label className="block text-sm font-medium">
        {t('terms')}
        <textarea value={terms} onChange={(e) => setTerms(e.target.value)} rows={5} className={area} />
      </label>
      <fieldset className="space-y-3">
        <legend className="mb-3 text-sm font-medium">{t('milestones')}</legend>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={drafting || !totalMinor}
            onClick={() => void draftMilestones()}
          >
            {drafting ? t('drafting') : t('draft')}
          </Button>
          {aiDraft && (
            <span className="rounded-control border border-border px-2 py-0.5 text-sm text-muted-foreground">
              {t(aiDraft === 'AI' ? 'draftAi' : 'draftStandard')}
            </span>
          )}
        </div>
        {rows.map((r, i) => (
          <div key={i} className="grid gap-4 rounded-card border border-border bg-card p-4 sm:grid-cols-2">
            <p data-num className="font-display text-sm text-signal-text sm:col-span-2">
              {String(i + 1).padStart(2, '0')}
            </p>
            <label className="text-sm font-medium">
              {t('mTitle')}
              <input value={r.title} onChange={(e) => set(i, { title: e.target.value })} className={input} />
            </label>
            <label className="text-sm font-medium">
              {t('mAmount', { currency })}
              <input
                inputMode="decimal"
                value={r.amount}
                onChange={(e) => set(i, { amount: e.target.value })}
                className={input}
              />
            </label>
            <label className="text-sm font-medium">
              {t('mDeliverables')}
              <textarea
                value={r.deliverables}
                onChange={(e) => set(i, { deliverables: e.target.value })}
                rows={3}
                className={area}
              />
            </label>
            <label className="text-sm font-medium">
              {t('mCriteria')}
              <textarea
                value={r.criteria}
                onChange={(e) => set(i, { criteria: e.target.value })}
                rows={3}
                className={area}
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[var(--color-signal)]"
                checked={r.public}
                onChange={(e) => set(i, { public: e.target.checked })}
              />
              {t('mPublic')}
            </label>
            {rows.length > 1 && (
              <Button
                type="button"
                className="justify-self-start sm:justify-self-end"
                size="sm"
                variant="ghost"
                onClick={() => setRows(rows.filter((_, j) => j !== i))}
              >
                {t('remove')}
              </Button>
            )}
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            setRows([...rows, { title: '', amount: '', deliverables: '', criteria: '', public: false }])
          }
        >
          {t('addMilestone')}
        </Button>
      </fieldset>
      {/* The form grows with every milestone, so the total check and Save ride along at the bottom of the screen. */}
      <SaveBar className="-mx-5 -mb-5 rounded-b-card px-5 sm:-mx-7 sm:-mb-7 sm:px-7">
        <Button type="submit" size="lg" disabled={busy || !balanced}>
          {t(mode === 'propose' ? 'propose' : 'saveVersion')}
        </Button>
        <p aria-live="polite" className={`text-sm ${balanced ? 'text-success' : 'text-destructive'}`}>
          {allocated === null || totalMinor === null
            ? t('badAmount')
            : t('allocated', {
                allocated: fromMinor(allocated.toString(), currency),
                total: fromMinor(totalMinor, currency),
                currency,
              })}
          {/* Said in words too: colour alone does not tell everyone the sums are off. */}
          {allocated !== null && totalMinor !== null && !balanced && ` ${t('unbalanced')}`}
        </p>
        <span role="status" className="text-sm text-muted-foreground">
          {saved && !dirty ? t('saved') : dirty ? t('unsaved') : ''}
        </span>
        <FormError code={error} />
      </SaveBar>
    </form>
  );
}

export function Decisions({
  id,
  you,
  latest,
  canActivate,
}: {
  id: string;
  you: { funderApprover: boolean; ownerApprover: boolean };
  latest: { version: number; contentHash: string; approvals: string[] } | null;
  canActivate: boolean;
}) {
  const t = useTranslations('Funding');
  const { run, busy, error } = useAction();
  const approve = (party: 'FUNDER' | 'OWNER') =>
    run(() =>
      api(`/api/v1/funding/${id}/approve`, {
        method: 'POST',
        body: { party, version: latest!.version, contentHash: latest!.contentHash },
      }),
    );
  const mine = (party: 'FUNDER' | 'OWNER') =>
    !!latest &&
    (party === 'FUNDER' ? you.funderApprover : you.ownerApprover) &&
    !latest.approvals.includes(party);
  const waiting = latest
    ? (['FUNDER', 'OWNER'] as const).filter((p) => !latest.approvals.includes(p) && !mine(p))
    : [];
  const act = mine('FUNDER') || mine('OWNER') || canActivate;
  return (
    <section
      aria-labelledby="decide-h"
      className={`space-y-3 rounded-card border p-5 ${act ? 'border-field bg-card' : 'border-border'}`}
    >
      <h2 id="decide-h" className="text-lg font-semibold">
        {t('decisions')}
      </h2>
      {!latest && <p className="text-sm text-muted-foreground">{t('nothingYet')}</p>}
      {waiting.map((p) => (
        <p key={p} className="text-sm text-muted-foreground">
          {t('waitingFor', { party: t(`party.${p}`), v: latest!.version })}
        </p>
      ))}
      {act && (
        <div className="flex flex-wrap gap-2 pt-1">
          {mine('FUNDER') && (
            <Button disabled={busy} onClick={() => approve('FUNDER')}>
              {t('approveAs', { party: t('party.FUNDER'), v: latest!.version })}
            </Button>
          )}
          {mine('OWNER') && (
            <Button disabled={busy} onClick={() => approve('OWNER')}>
              {t('approveAs', { party: t('party.OWNER'), v: latest!.version })}
            </Button>
          )}
          {canActivate && (
            <Button
              disabled={busy}
              onClick={() => run(() => api(`/api/v1/funding/${id}/activate`, { method: 'POST' }))}
            >
              {t('activate')}
            </Button>
          )}
        </div>
      )}
      <FormError code={error} />
    </section>
  );
}

/** Ending it is rare and final, so it sits last, apart from the decisions that move it forward. */
export function CancelFunding({ id }: { id: string }) {
  const t = useTranslations('Funding');
  const { run, busy, error } = useAction();
  const [reason, setReason] = useState('');
  return (
    <section aria-labelledby="cancel-h" className="space-y-3 rounded-card border border-destructive/40 p-5">
      <h2 id="cancel-h" className="text-lg font-semibold text-destructive">
        {t('endTitle')}
      </h2>
      <div className="space-y-1.5">
        <label htmlFor="fund-cancel" className="block text-sm font-medium">
          {t('cancelReason')}
        </label>
        <input
          id="fund-cancel"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="field w-full"
        />
      </div>
      <Button
        variant="destructive"
        disabled={busy || reason.trim().length < 10}
        onClick={() => run(() => api(`/api/v1/funding/${id}/cancel`, { method: 'POST', body: { reason } }))}
      >
        {t('cancel')}
      </Button>
      <FormError code={error} />
    </section>
  );
}
