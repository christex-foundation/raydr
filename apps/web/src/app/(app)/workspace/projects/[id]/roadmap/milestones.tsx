'use client';

import { useId, useState } from 'react';
import { FormError } from '@/components/form-error';
import { useLeaveWarning } from '@/components/save-bar';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { messageReader } from '@/lib/messages';
import { useAction } from '@/lib/use-action';

/** The RoadmapPlan messages, passed from the server page so they ship with this page only. */
type Messages = Record<string, unknown>;
const AREAS = ['PRODUCT', 'CUSTOMERS', 'BUSINESS', 'LEGAL', 'MONEY', 'TEAM'] as const;
const COMPLETIONS = ['TASKS', 'DOCUMENT', 'METRIC'] as const;

/** Plans a stage that has no roadmap yet. The project's first one becomes its current stage. */
export function CreateRoadmap({
  projectId,
  stage,
  title,
  label,
}: {
  projectId: string;
  stage: string;
  title: string;
  label: string;
}) {
  const { run, busy, error } = useAction();
  return (
    <div className="space-y-2">
      <Button
        disabled={busy}
        onClick={() =>
          void run(() =>
            api(`/api/v1/projects/${projectId}/roadmaps`, { method: 'POST', body: { stage, title } }),
          )
        }
      >
        {label}
      </Button>
      <FormError code={error} />
    </div>
  );
}

/** Moves the company to another stage. Never blocked: it warns about what the current stage leaves open. */
export function MoveStage({
  roadmapId,
  unfinished,
  messages,
}: {
  roadmapId: string;
  unfinished: number;
  messages: Messages;
}) {
  const t = messageReader(messages);
  const { run, busy, error } = useAction();
  const [asking, setAsking] = useState(false);
  const move = (carryOver: boolean) =>
    void run(() => api(`/api/v1/roadmaps/${roadmapId}/activate`, { method: 'POST', body: { carryOver } }));
  if (asking)
    return (
      <div role="group" aria-label={t('move.action')} className="space-y-3">
        <p className="max-w-[60ch] text-sm">{t('move.warning', { n: unfinished })}</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => move(true)}>
            {t('move.bring')}
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => move(false)}>
            {t('move.leave')}
          </Button>
          <Button variant="ghost" onClick={() => setAsking(false)}>
            {t('cancel')}
          </Button>
        </div>
        <FormError code={error} />
      </div>
    );
  return (
    <div className="space-y-2">
      <Button variant="outline" disabled={busy} onClick={() => (unfinished ? setAsking(true) : move(false))}>
        {t('move.action')}
      </Button>
      <FormError code={error} />
    </div>
  );
}

/** Evidence for a finished milestone, sent to Raydr's reviewers with a request to check it (#191). */
export function AskVerification({
  id,
  title,
  evidenceUrl,
  evidenceNote,
  messages,
}: {
  id: string;
  title: string;
  evidenceUrl: string | null;
  evidenceNote: string | null;
  messages: Messages;
}) {
  const t = messageReader(messages);
  const urlId = useId();
  const noteId = useId();
  const { run, busy, error } = useAction();
  const [url, setUrl] = useState(evidenceUrl ?? '');
  const [note, setNote] = useState(evidenceNote ?? '');
  return (
    <details className="w-full max-w-xl text-sm">
      <summary
        aria-label={`${t('verify.action')}: ${title}`}
        className="inline-flex min-h-9 cursor-pointer items-center font-medium underline underline-offset-4"
      >
        {t('verify.action')}
      </summary>
      <form
        className="mt-3 space-y-3 rounded-card border border-border bg-card p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() =>
            api(`/api/v1/roadmap-milestones/${id}/verification`, {
              method: 'POST',
              body: { evidenceUrl: url.trim() || null, evidenceNote: note.trim() || null },
            }),
          );
        }}
      >
        <p className="text-muted-foreground">{t('verify.help')}</p>
        <div>
          <label htmlFor={urlId} className="block font-medium">
            {t('verify.link')}
          </label>
          <input
            id={urlId}
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            maxLength={500}
            placeholder="https://"
            className="field mt-1 w-full"
          />
        </div>
        <div>
          <label htmlFor={noteId} className="block font-medium">
            {t('verify.note')}
          </label>
          <textarea
            id={noteId}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={2000}
            className="field mt-1 h-auto w-full py-2 leading-6"
          />
        </div>
        <FormError code={error} />
        <Button type="submit" size="sm" disabled={busy || (!url.trim() && !note.trim())}>
          {t('verify.send')}
        </Button>
      </form>
    </details>
  );
}

/** Asks for suggestions for this stage. Playbook entries arrive at once; the AI's notes follow within minutes. */
export function AskSuggestions({ roadmapId, messages }: { roadmapId: string; messages: Messages }) {
  const t = messageReader(messages);
  const { run, busy, error } = useAction();
  const [result, setResult] = useState<{ suggested: number; queued: boolean } | null>(null);
  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        disabled={busy}
        onClick={() =>
          void run(async () =>
            setResult(
              await api<{ suggested: number; queued: boolean }>(`/api/v1/roadmaps/${roadmapId}/suggest`, {
                method: 'POST',
              }),
            ),
          )
        }
      >
        {t('ask.action')}
      </Button>
      <p role="status" className="max-w-[60ch] text-sm text-muted-foreground">
        {result && t(result.queued ? 'ask.queued' : 'ask.recent')}
      </p>
      <FormError code={error} />
    </div>
  );
}

export type MilestoneValues = {
  id: string;
  revision: number;
  title: string;
  why: string;
  area: string;
  completion: string;
  dueDate: string | null;
  repeatEvery: string | null;
  evidenceUrl: string | null;
  evidenceNote: string | null;
  metricLabel: string | null;
  metricTarget: number | null;
  metricCurrent: number | null;
  isPrivate: boolean;
};

/** Add a milestone to a roadmap, or edit one (a suggestion can be edited before it is added). */
export function MilestoneForm({
  roadmapId,
  milestone,
  messages,
}: {
  roadmapId: string;
  milestone?: MilestoneValues;
  messages: Messages;
}) {
  const t = messageReader(messages);
  const id = useId();
  const { run, busy, error } = useAction();
  const [open, setOpen] = useState(false);
  const blank = {
    title: '',
    why: '',
    area: 'PRODUCT',
    completion: 'TASKS',
    dueDate: '',
    repeatEvery: '',
    evidenceUrl: '',
    evidenceNote: '',
    metricLabel: '',
    metricTarget: '',
    metricCurrent: '',
    // Unset until the founder chooses: the server makes everything but product work private.
    isPrivate: null as boolean | null,
  };
  const start = milestone
    ? {
        ...blank,
        ...Object.fromEntries(Object.entries(milestone).map(([k, v]) => [k, v ?? ''])),
        isPrivate: milestone.isPrivate,
      }
    : blank;
  const [f, setF] = useState(start);
  const set = (k: keyof typeof blank, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  useLeaveWarning(open && JSON.stringify(f) !== JSON.stringify(start));
  if (!open)
    return (
      <Button
        variant={milestone ? 'ghost' : 'outline'}
        size={milestone ? 'sm' : undefined}
        onClick={() => setOpen(true)}
      >
        {milestone ? t('edit') : t('form.add')}
      </Button>
    );
  const text = (
    k: 'title' | 'why' | 'evidenceUrl' | 'evidenceNote' | 'metricLabel',
    label: string,
    long = false,
  ) => (
    <label className="block space-y-1.5">
      <span className="font-medium">{label}</span>
      {long ? (
        <textarea
          rows={2}
          maxLength={2000}
          value={String(f[k])}
          onChange={(e) => set(k, e.target.value)}
          className="field w-full"
        />
      ) : (
        <input
          type={k === 'evidenceUrl' ? 'url' : 'text'}
          required={k === 'title' || k === 'metricLabel'}
          minLength={k === 'title' ? 3 : undefined}
          maxLength={k === 'title' ? 140 : k === 'metricLabel' ? 80 : 500}
          value={String(f[k])}
          onChange={(e) => set(k, e.target.value)}
          className="field w-full"
        />
      )}
    </label>
  );
  const number = (k: 'metricTarget' | 'metricCurrent', label: string) => (
    <label className="block space-y-1.5">
      <span className="font-medium">{label}</span>
      <input
        type="number"
        inputMode="numeric"
        min={k === 'metricTarget' ? 1 : 0}
        required={k === 'metricTarget'}
        value={String(f[k])}
        onChange={(e) => set(k, e.target.value)}
        className="field w-full"
      />
    </label>
  );
  const isPrivate = f.isPrivate ?? f.area !== 'PRODUCT';
  return (
    <form
      className="w-full max-w-xl space-y-3 rounded-card border border-border bg-card p-5 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        const body = {
          title: f.title,
          why: f.why,
          area: f.area,
          completion: f.completion,
          dueDate: f.dueDate || null,
          repeatEvery: f.repeatEvery || null,
          evidenceUrl: f.evidenceUrl || null,
          evidenceNote: f.evidenceNote || null,
          metricLabel: f.metricLabel || null,
          metricTarget: f.metricTarget === '' ? null : Number(f.metricTarget),
          metricCurrent: f.metricCurrent === '' ? null : Number(f.metricCurrent),
          isPrivate,
        };
        void run(async () => {
          if (milestone)
            await api(`/api/v1/roadmap-milestones/${milestone.id}`, {
              method: 'PATCH',
              body: { ...body, revision: milestone.revision },
            });
          else {
            await api(`/api/v1/roadmaps/${roadmapId}/milestones`, { method: 'POST', body });
            setF(blank);
          }
          setOpen(false);
        });
      }}
    >
      {text('title', t('form.title'))}
      {text('why', t('form.why'), true)}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1.5">
          <span className="font-medium">{t('form.area')}</span>
          <select value={f.area} onChange={(e) => set('area', e.target.value)} className="field w-full">
            {AREAS.map((a) => (
              <option key={a} value={a}>
                {t(`areas.${a}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1.5">
          <span className="font-medium">{t('form.due')}</span>
          <input
            type="date"
            value={String(f.dueDate).slice(0, 10)}
            onChange={(e) => set('dueDate', e.target.value)}
            className="field w-full"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="font-medium">{t('form.repeat')}</span>
          <select
            value={f.repeatEvery ?? ''}
            onChange={(e) => set('repeatEvery', e.target.value)}
            className="field w-full"
          >
            {['', 'MONTHLY', 'QUARTERLY', 'YEARLY'].map((r) => (
              <option key={r} value={r}>
                {t(`repeats.${r || 'NONE'}`)}
              </option>
            ))}
          </select>
          <span className="block text-muted-foreground">{t('form.repeatHelp')}</span>
        </label>
      </div>
      <label className="block space-y-1.5">
        <span className="font-medium">{t('form.completion')}</span>
        <select
          value={f.completion}
          onChange={(e) => set('completion', e.target.value)}
          className="field w-full"
        >
          {COMPLETIONS.map((c) => (
            <option key={c} value={c}>
              {t(`completions.${c}`)}
            </option>
          ))}
        </select>
      </label>
      {f.completion === 'DOCUMENT' && (
        <>
          {text('evidenceUrl', t('form.evidenceUrl'))}
          {text('evidenceNote', t('form.evidenceNote'), true)}
        </>
      )}
      {f.completion === 'METRIC' && (
        <div className="grid gap-3 sm:grid-cols-3">
          {text('metricLabel', t('form.metricLabel'))}
          {number('metricCurrent', t('form.metricCurrent'))}
          {number('metricTarget', t('form.metricTarget'))}
        </div>
      )}
      <label className="flex items-start gap-2">
        <input
          id={`${id}-p`}
          type="checkbox"
          className="mt-1"
          checked={isPrivate}
          onChange={(e) => set('isPrivate', e.target.checked)}
        />
        <span>
          {t('form.private')}
          <span className="block text-xs text-muted-foreground">{t('form.privateHelp')}</span>
        </span>
      </label>
      <FormError code={error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {milestone ? t('form.save') : t('form.create')}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

/** Add a suggestion, mark done, dismiss (with an optional reason) or reopen. The server enforces each step. */
export function MilestoneActions({
  id,
  title,
  state,
  ready,
  messages,
}: {
  id: string;
  /** Named in each button's label, so two milestones' buttons can be told apart. */
  title: string;
  state: string;
  ready: boolean;
  messages: Messages;
}) {
  const t = messageReader(messages);
  const fieldId = useId();
  const { run, busy, error } = useAction();
  const [dismissing, setDismissing] = useState(false);
  const [reason, setReason] = useState('');
  const named = (key: string) => ({ 'aria-label': `${t(key)}: ${title}` });
  const go = (to: string, why?: string) =>
    void run(() =>
      api(`/api/v1/roadmap-milestones/${id}/transition`, {
        method: 'POST',
        body: { to, reason: why || undefined },
      }),
    );
  if (dismissing)
    return (
      <form
        className="w-full max-w-xl space-y-2 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          go('DISMISSED', reason);
        }}
      >
        <label htmlFor={fieldId} className="block font-medium">
          {t('dismissReason')}
        </label>
        <input
          id={fieldId}
          // The Dismiss button this replaces is gone: keep keyboard focus in the form.
          autoFocus
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="field w-full"
        />
        <div className="flex gap-2">
          <Button type="submit" variant="outline" size="sm" disabled={busy}>
            {t('dismiss')}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setDismissing(false)}>
            {t('cancel')}
          </Button>
        </div>
        <FormError code={error} />
      </form>
    );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {state === 'PROPOSED' && (
          // The one filled button in a suggestion: adding it is the decision the row asks for.
          <Button disabled={busy} {...named('accept')} onClick={() => go('PLANNED')}>
            {busy ? t('adding') : t('accept')}
          </Button>
        )}
        {/* Offered only once it can work; until then the reason is written out below, not hidden in a tooltip. */}
        {state === 'PLANNED' && ready && (
          <Button size="sm" disabled={busy} {...named('markDone')} onClick={() => go('DONE')}>
            {t('markDone')}
          </Button>
        )}
        {(state === 'DONE' || state === 'DISMISSED') && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            {...named('reopen')}
            onClick={() => go('PLANNED')}
          >
            {t('reopen')}
          </Button>
        )}
        {(state === 'PROPOSED' || state === 'PLANNED') && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            {...named('dismiss')}
            onClick={() => setDismissing(true)}
          >
            {t('dismiss')}
          </Button>
        )}
      </div>
      <FormError code={error} />
    </div>
  );
}
