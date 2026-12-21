'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { lineDiff } from '@/lib/diff';
import { useAction } from '@/lib/use-action';
import { useOptionLabel } from '@/lib/option-label';

type Source = { kind: string; ref: string; label: string };
type Q = {
  id: string;
  text: string;
  help?: string;
  required: boolean;
  answerType: 'text' | 'long_text' | 'url_list' | 'boolean' | 'single_choice' | 'multi_choice' | 'country';
  options?: string[];
  answer: {
    value: unknown;
    state: string;
    sources: Source[];
    suggestedUpdate: { value: unknown; sources: Source[] } | null;
    revision: number;
  };
};
const input = 'field w-full';
const asText = (v: unknown) => (Array.isArray(v) ? v.join('\n') : v == null ? '' : String(v));
const isList = (q: Q) => q.answerType === 'url_list' || q.answerType === 'multi_choice';

export function Refresh({ projectId }: { projectId: string }) {
  const t = useTranslations('Application');
  const { run, busy, error } = useAction();
  return (
    <div>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() =>
          run(() => api(`/api/v1/projects/${projectId}/application/refresh`, { method: 'POST' }))
        }
      >
        {t('refresh')}
      </Button>
      <FormError code={error} />
    </div>
  );
}

function Editor({ q, value, onChange }: { q: Q; value: unknown; onChange: (v: unknown) => void }) {
  const t = useTranslations('Application');
  const optionLabel = useOptionLabel();
  const label = `${q.text}${q.required ? ' *' : ''}`;
  if (q.answerType === 'boolean')
    return (
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          aria-label={`${label}: ${t('yes')}`}
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
        />{' '}
        {t('yes')}
      </label>
    );
  if (q.answerType === 'single_choice' && q.options)
    return (
      <select
        aria-label={label}
        value={asText(value)}
        onChange={(e) => onChange(e.target.value)}
        className={input}
      >
        <option value="">{t('choose')}</option>
        {q.options.map((o) => (
          <option key={o} value={o}>
            {optionLabel(o)}
          </option>
        ))}
      </select>
    );
  if (q.answerType === 'multi_choice' && q.options) {
    const cur = Array.isArray(value) ? (value as string[]) : [];
    return (
      <fieldset className="flex flex-wrap gap-3">
        <legend className="sr-only">{label}</legend>
        {q.options.map((o) => (
          <label key={o} className="flex min-h-8 items-center gap-2">
            <input
              type="checkbox"
              checked={cur.includes(o)}
              onChange={(e) => onChange(e.target.checked ? [...cur, o] : cur.filter((x) => x !== o))}
            />{' '}
            {optionLabel(o)}
          </label>
        ))}
      </fieldset>
    );
  }
  const lines = isList(q);
  return q.answerType === 'long_text' || lines ? (
    <textarea
      aria-label={label}
      rows={lines ? 3 : 5}
      value={asText(value)}
      onChange={(e) =>
        onChange(
          lines
            ? e.target.value
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean)
            : e.target.value,
        )
      }
      className={input}
      placeholder={lines ? t('onePerLine') : undefined}
    />
  ) : (
    <input
      aria-label={label}
      value={asText(value)}
      onChange={(e) => onChange(e.target.value)}
      className={input}
    />
  );
}

export function QuestionCard({ projectId, q }: { projectId: string; q: Q }) {
  const t = useTranslations('Application');
  const { run, busy, error } = useAction();
  const [value, setValue] = useState<unknown>(q.answer.value);
  const [copied, setCopied] = useState(false);
  const url = `/api/v1/projects/${projectId}/application/answers/${q.id}`;
  const post = (body: object) => run(() => api(url, { method: 'POST', body }));
  const dirty = JSON.stringify(value) !== JSON.stringify(q.answer.value);
  const s = q.answer.suggestedUpdate;
  return (
    <li id={`q-${q.id}`} className="scroll-mt-24 space-y-3 py-6 text-sm">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="max-w-[65ch] font-medium">
            {q.text}
            {q.required && <span aria-label={t('requiredMark')}> *</span>}
          </p>
          {q.help && <p className="max-w-[65ch] text-xs text-muted-foreground">{q.help}</p>}
        </div>
        <span
          className={`shrink-0 rounded-control border px-2 py-0.5 text-xs ${
            q.answer.state === 'OWNER_CONFIRMED'
              ? 'border-primary/30 text-signal-text'
              : 'border-field text-muted-foreground'
          }`}
        >
          {t(`state.${q.answer.state}`)}
        </span>
      </div>
      <Editor q={q} value={value} onChange={setValue} />
      {q.answer.sources.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('sources')}: {q.answer.sources.map((x) => `${x.label} (${t(`kind.${x.kind}`)})`).join(' · ')}
        </p>
      )}
      {s && (
        <div className="space-y-2 rounded-card border border-border bg-card p-3">
          <p className="text-xs font-medium">{t('suggestion')}</p>
          <pre className="whitespace-pre-wrap text-xs">
            {lineDiff(asText(q.answer.value), asText(s.value)).map((l, i) => (
              <span
                key={i}
                className={
                  l.kind === 'add'
                    ? 'block bg-success/15'
                    : l.kind === 'del'
                      ? 'block bg-error/15 line-through'
                      : 'block'
                }
              >
                <span aria-hidden>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '− ' : '  '}</span>
                <span className="sr-only">
                  {l.kind === 'add' ? t('added') : l.kind === 'del' ? t('removed') : ''}
                </span>
                {l.text}
              </span>
            ))}
          </pre>
          <p className="text-xs text-muted-foreground">
            {t('sources')}: {s.sources.map((x) => x.label).join(' · ')}
          </p>
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => post({ action: 'accept_suggestion' })}>
              {t('accept')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => post({ action: 'reject_suggestion' })}
            >
              {t('reject')}
            </Button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          // Marigold only where confirming is the step left; an empty or confirmed answer stays quiet.
          variant={asText(value) && (dirty || q.answer.state !== 'OWNER_CONFIRMED') ? 'default' : 'outline'}
          disabled={busy || (q.answer.state === 'OWNER_CONFIRMED' && !dirty)}
          aria-label={t('confirmFor', { question: q.text })}
          onClick={() => post({ action: 'confirm', value, revision: q.answer.revision })}
        >
          {t('confirm')}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy || !dirty}
          aria-label={t('saveFor', { question: q.text })}
          onClick={() => post({ action: 'edit', value, revision: q.answer.revision })}
        >
          {t('save')}
        </Button>
        <Button
          size="sm"
          aria-label={t('copyFor', { question: q.text })}
          variant="ghost"
          disabled={!asText(q.answer.value)}
          onClick={() =>
            void navigator.clipboard.writeText(asText(q.answer.value)).then(() => setCopied(true))
          }
        >
          {copied ? t('copied') : t('copy')}
        </Button>
        {dirty && <span className="text-xs text-muted-foreground">{t('unsaved')}</span>}
      </div>
      <FormError code={error} />
    </li>
  );
}
