'use client';

import { COMPANY_PATHS, COMPANY_REGISTRATIONS, COMPANY_SECTORS, ROADMAP_STAGES } from '@pipeline/contracts';
import { X } from 'lucide-react';
import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { messageReader } from '@/lib/messages';
import { useAction } from '@/lib/use-action';

type Answers = {
  stage: string | null;
  country: string | null;
  expansionCountries: string[];
  sector: string | null;
  registration: string | null;
  path: string | null;
};

/** The few answers the roadmap needs (#186). Private to the team; every question can be left blank. */
export function CompanyProfileForm({
  projectId,
  initial,
  roadmapStage,
  canEdit,
  messages,
  countries,
}: {
  projectId: string;
  /** The Company messages, passed from the server so they ship with this page only (see client-namespaces.ts). */
  messages: Record<string, unknown>;
  initial: Answers;
  /** Set when the project has a current roadmap: that is the stage, so it isn't asked here. */
  roadmapStage: string | null;
  canEdit: boolean;
  /** Named and sorted on the server: browsers and Node spell some regions differently, which broke hydration. */
  countries: { code: string; name: string }[];
}) {
  const t = messageReader(messages);
  const { run, busy, error } = useAction();
  const [form, setForm] = useState(initial);
  const [saved, setSaved] = useState(false);
  const set = <K extends keyof Answers>(key: K, value: Answers[K]) => {
    setSaved(false);
    setForm((f) => ({ ...f, [key]: value }));
  };
  const countryName = (code: string) => countries.find((c) => c.code === code)?.name ?? code;

  const select = (
    key: 'stage' | 'country' | 'sector' | 'registration' | 'path',
    options: { value: string; label: string }[],
    help?: string,
  ) => (
    <label className="block space-y-1.5 text-sm">
      <span className="font-medium">{t(`fields.${key}`)}</span>
      {help && <span className="block max-w-[65ch] text-xs text-muted-foreground">{help}</span>}
      <select
        className="field w-full"
        value={form[key] ?? ''}
        onChange={(e) => set(key, e.target.value || null)}
        disabled={!canEdit}
      >
        <option value="">{t('choose')}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
  const options = (group: string, values: readonly string[]) =>
    values.map((value) => ({ value, label: t(`${group}.${value}`) }));
  const countryOptions = countries.map((c) => ({ value: c.code, label: c.name }));

  return (
    <form
      className="max-w-xl space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await api(`/api/v1/projects/${projectId}/company-profile`, {
            method: 'PUT',
            // The roadmap owns the stage once there is one.
            body: roadmapStage ? { ...form, stage: undefined } : form,
          });
          setSaved(true);
        });
      }}
    >
      {roadmapStage ? (
        <p className="text-sm">
          <span className="font-medium">{t('fields.stage')}</span>
          <span className="block">{t(`stages.${roadmapStage}`)}</span>
          <span className="block text-xs text-muted-foreground">{t('stageFromRoadmap')}</span>
        </p>
      ) : (
        select('stage', options('stages', ROADMAP_STAGES), t('help.stage'))
      )}
      {select('country', countryOptions, t('help.country'))}

      <div className="space-y-1.5 text-sm">
        <label className="block space-y-1.5">
          <span className="font-medium">{t('fields.expansionCountries')}</span>
          <select
            className="field w-full"
            value=""
            disabled={!canEdit || form.expansionCountries.length >= 20}
            onChange={(e) => {
              if (e.target.value) set('expansionCountries', [...form.expansionCountries, e.target.value]);
            }}
          >
            <option value="">{t('addCountry')}</option>
            {countryOptions
              .filter((c) => c.value !== form.country && !form.expansionCountries.includes(c.value))
              .map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
          </select>
        </label>
        {form.expansionCountries.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {form.expansionCountries.map((code) => (
              <li
                key={code}
                className="inline-flex items-center gap-1 rounded-full border border-border py-0.5 pr-1 pl-2.5 text-xs"
              >
                {countryName(code)}
                {canEdit && (
                  <button
                    type="button"
                    className="grid size-5 place-items-center rounded-full hover:bg-accent pointer-coarse:size-9"
                    aria-label={t('removeCountry', { country: countryName(code) })}
                    onClick={() =>
                      set(
                        'expansionCountries',
                        form.expansionCountries.filter((c) => c !== code),
                      )
                    }
                  >
                    <X aria-hidden className="size-3" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {select('sector', options('sectors', COMPANY_SECTORS))}
      {select('registration', options('registrations', COMPANY_REGISTRATIONS), t('help.registration'))}
      {select('path', options('paths', COMPANY_PATHS), t('help.path'))}

      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>
            {t('save')}
          </Button>
          <p role="status" className="text-sm text-muted-foreground">
            {saved ? t('saved') : ''}
          </p>
        </div>
      )}
      <FormError code={error} />
    </form>
  );
}
