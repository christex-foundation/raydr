'use client';

import { COMPANY_PATHS, COMPANY_SECTORS, ROADMAP_STAGES } from '@pipeline/contracts';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { FormError } from '@/components/form-error';
import { SaveBar, useLeaveWarning } from '@/components/save-bar';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { messageReader } from '@/lib/messages';
import { useAdminAction } from '../use-admin-action';
import { area as areaClass, label as labelClass } from '../classes';

const AREAS = ['PRODUCT', 'CUSTOMERS', 'BUSINESS', 'LEGAL', 'MONEY', 'TEAM'] as const;
const COMPLETIONS = ['TASKS', 'DOCUMENT', 'METRIC'] as const;

export type EntryValues = {
  key: string;
  stage: string;
  area: string;
  countries: string[];
  sectors: string[];
  paths: string[];
  title: string;
  why: string;
  doneWhen: string;
  evidenceNeeded: string;
  suggestedTasks: string[];
  completion: string;
  metricLabel: string | null;
  metricTarget: number | null;
  repeatEvery: string | null;
  dueDay: number | null;
  dueMonth: number | null;
  sourceUrl: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  recheckAt: string | null;
};

export const BLANK_ENTRY: EntryValues = {
  key: '',
  stage: 'IDEA',
  area: 'PRODUCT',
  countries: [],
  sectors: [],
  paths: [],
  title: '',
  why: '',
  doneWhen: '',
  evidenceNeeded: '',
  suggestedTasks: [],
  completion: 'TASKS',
  metricLabel: null,
  metricTarget: null,
  repeatEvery: null,
  dueDay: null,
  dueMonth: null,
  sourceUrl: null,
  reviewedBy: null,
  reviewedAt: null,
  recheckAt: null,
};

/** Write a new entry, or change a draft. Published and retired versions are shown read-only by the page. */
export function EntryForm({
  id,
  initial,
  messages,
}: {
  /** Set to edit a draft; left out to create an entry. */
  id?: string;
  initial: EntryValues;
  messages: Record<string, unknown>;
}) {
  const t = messageReader(messages);
  const router = useRouter();
  const { run, busy, error, stepUp } = useAdminAction();
  const [saved, setSaved] = useState(false);
  const [f, setF] = useState({
    ...initial,
    countries: initial.countries.join(', '),
    suggestedTasks: initial.suggestedTasks.join('\n'),
    metricTarget: initial.metricTarget?.toString() ?? '',
    repeatEvery: initial.repeatEvery ?? '',
    dueDay: initial.dueDay?.toString() ?? '',
    dueMonth: initial.dueMonth?.toString() ?? '',
  });
  const [dirty, setDirty] = useState(false);
  useLeaveWarning(dirty);
  const set = (k: keyof typeof f, v: unknown) => {
    setSaved(false);
    setDirty(true);
    setF((x) => ({ ...x, [k]: v }));
  };
  const toggle = (k: 'sectors' | 'paths', v: string) =>
    set(k, f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v]);
  const input = (
    k: 'key' | 'title' | 'metricLabel' | 'sourceUrl' | 'reviewedBy' | 'countries',
    help?: string,
  ) => (
    <label className={labelClass}>
      {t(`fields.${k}`)}
      {help && <span className="block text-xs font-normal text-muted-foreground">{help}</span>}
      <input
        type={k === 'sourceUrl' ? 'url' : 'text'}
        required={k === 'key' || k === 'title'}
        value={f[k] ?? ''}
        onChange={(e) => set(k, e.target.value)}
        className="field mt-2 w-full font-normal"
      />
    </label>
  );
  const text = (k: 'why' | 'doneWhen' | 'evidenceNeeded' | 'suggestedTasks', help?: string) => (
    <label className={labelClass}>
      {t(`fields.${k}`)}
      {help && <span className="block text-xs font-normal text-muted-foreground">{help}</span>}
      <textarea
        rows={3}
        required={k === 'why' || k === 'doneWhen'}
        value={f[k]}
        onChange={(e) => set(k, e.target.value)}
        className={`${areaClass} mt-2 font-normal`}
      />
    </label>
  );
  const select = (k: 'stage' | 'area' | 'completion', options: readonly string[], group: string) => (
    <label className={labelClass}>
      {t(`fields.${k}`)}
      <select value={f[k]} onChange={(e) => set(k, e.target.value)} className="field mt-2 w-full font-normal">
        {options.map((o) => (
          <option key={o} value={o}>
            {t(`${group}.${o}`)}
          </option>
        ))}
      </select>
    </label>
  );
  const date = (k: 'reviewedAt' | 'recheckAt') => (
    <label className={labelClass}>
      {t(`fields.${k}`)}
      <input
        type="date"
        value={f[k]?.slice(0, 10) ?? ''}
        onChange={(e) => set(k, e.target.value || null)}
        className="field mt-2 w-full font-normal"
      />
    </label>
  );
  const checks = (k: 'sectors' | 'paths', options: readonly string[]) => (
    <fieldset>
      <legend className={labelClass}>
        {t(`fields.${k}`)}
        <span className="block text-xs font-normal text-muted-foreground">{t('help.any')}</span>
      </legend>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {options.map((o) => (
          <label key={o} className="flex items-center gap-2">
            <input type="checkbox" checked={f[k].includes(o)} onChange={() => toggle(k, o)} />
            {t(`${k}.${o}`)}
          </label>
        ))}
      </div>
    </fieldset>
  );

  return (
    <>
      <form
        className="space-y-5 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          const { key, ...rest } = f;
          const body = {
            ...rest,
            countries: f.countries
              .split(/[\s,]+/)
              .filter(Boolean)
              .map((c) => c.toUpperCase()),
            suggestedTasks: f.suggestedTasks
              .split('\n')
              .map((x) => x.trim())
              .filter(Boolean),
            metricLabel: f.completion === 'METRIC' ? f.metricLabel || null : null,
            metricTarget: f.completion === 'METRIC' && f.metricTarget ? Number(f.metricTarget) : null,
            repeatEvery: f.repeatEvery || null,
            dueDay: f.repeatEvery && f.dueDay ? Number(f.dueDay) : null,
            dueMonth: f.repeatEvery && f.repeatEvery !== 'MONTHLY' && f.dueMonth ? Number(f.dueMonth) : null,
            sourceUrl: f.sourceUrl || null,
            reviewedBy: f.reviewedBy || null,
          };
          void run(async () => {
            if (id) {
              await api(`/api/v1/admin/playbook/${id}`, { method: 'PATCH', body });
              setSaved(true);
              setDirty(false);
            } else {
              const made = await api<{ id: string }>('/api/v1/admin/playbook', {
                method: 'POST',
                body: { ...body, key },
              });
              setDirty(false);
              router.push(`/admin/playbook/${made.id}`);
            }
          });
        }}
      >
        {!id && input('key', t('help.key'))}
        {input('title')}
        {text('why')}
        <div className="grid gap-5 sm:grid-cols-3">
          {select('stage', ROADMAP_STAGES, 'stages')}
          {select('area', AREAS, 'areas')}
          {select('completion', COMPLETIONS, 'completions')}
        </div>
        {f.area === 'LEGAL' && <p className="text-sm text-warn">{t('help.legal')}</p>}
        {f.completion === 'METRIC' && (
          <div className="grid gap-5 sm:grid-cols-2">
            {input('metricLabel')}
            <label className={labelClass}>
              {t('fields.metricTarget')}
              <input
                type="number"
                min={1}
                value={f.metricTarget}
                onChange={(e) => set('metricTarget', e.target.value)}
                className="field mt-2 w-full font-normal"
              />
            </label>
          </div>
        )}
        <div className="grid gap-5 sm:grid-cols-3">
          <label className={labelClass}>
            {t('fields.repeatEvery')}
            <select
              value={f.repeatEvery}
              onChange={(e) => set('repeatEvery', e.target.value)}
              className="field mt-2 w-full font-normal"
            >
              {['', 'MONTHLY', 'QUARTERLY', 'YEARLY'].map((r) => (
                <option key={r} value={r}>
                  {t(`repeats.${r || 'NONE'}`)}
                </option>
              ))}
            </select>
          </label>
          {f.repeatEvery && (
            <label className={labelClass}>
              {t('fields.dueDay')}
              <input
                type="number"
                min={1}
                max={28}
                value={f.dueDay}
                onChange={(e) => set('dueDay', e.target.value)}
                className="field mt-2 w-full font-normal"
              />
            </label>
          )}
          {f.repeatEvery && f.repeatEvery !== 'MONTHLY' && (
            <label className={labelClass}>
              {t('fields.dueMonth')}
              <input
                type="number"
                min={1}
                max={12}
                value={f.dueMonth}
                onChange={(e) => set('dueMonth', e.target.value)}
                className="field mt-2 w-full font-normal"
              />
            </label>
          )}
        </div>
        {f.repeatEvery && <p className="text-sm text-muted-foreground">{t('help.repeat')}</p>}
        {text('doneWhen')}
        {text('evidenceNeeded')}
        {text('suggestedTasks', t('help.tasks'))}
        {input('countries', t('help.countries'))}
        {checks('sectors', COMPANY_SECTORS)}
        {checks('paths', COMPANY_PATHS)}
        <div className="grid gap-5 sm:grid-cols-2">
          {input('sourceUrl')}
          {input('reviewedBy')}
          {date('reviewedAt')}
          {date('recheckAt')}
        </div>
        {/* About twenty fields: Save rides at the bottom of the screen instead of waiting below the last one. */}
        <SaveBar className="-mx-5 -mb-5 rounded-b-card px-5">
          <Button type="submit" disabled={busy}>
            {id ? t('save') : t('create')}
          </Button>
          <span role="status" className="text-sm text-muted-foreground">
            {saved ? t('saved') : dirty ? t('unsaved') : ''}
          </span>
          <FormError code={error} />
        </SaveBar>
      </form>
      {stepUp}
    </>
  );
}

/** Publish, retire, or start the next version. Each is audited on the server. */
export function EntryActions({
  id,
  status,
  canPublish,
  hasDraft,
  messages,
}: {
  id: string;
  status: string;
  canPublish: boolean;
  /** Another draft of this entry already exists, so a new version can't be started. */
  hasDraft: boolean;
  messages: Record<string, unknown>;
}) {
  const t = messageReader(messages);
  const router = useRouter();
  const { run, busy, error, stepUp } = useAdminAction();
  const act = (action: 'publish' | 'retire' | 'revise') =>
    void run(async () => {
      const r = await api<{ id: string }>(`/api/v1/admin/playbook/${id}/action`, {
        method: 'POST',
        body: { action },
      });
      if (r.id !== id) router.push(`/admin/playbook/${r.id}`);
    });
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {status === 'DRAFT' && (
          <Button disabled={busy || !canPublish} onClick={() => act('publish')}>
            {t('publish')}
          </Button>
        )}
        {status === 'PUBLISHED' && (
          <ConfirmButton
            variant="destructive"
            disabled={busy}
            question={t('retireConfirm')}
            yes={t('retire')}
            onConfirm={() => act('retire')}
          >
            {t('retire')}
          </ConfirmButton>
        )}
        {status !== 'DRAFT' && (
          <Button variant="outline" disabled={busy || hasDraft} onClick={() => act('revise')}>
            {t('revise')}
          </Button>
        )}
      </div>
      <FormError code={error} />
      {stepUp}
    </div>
  );
}
