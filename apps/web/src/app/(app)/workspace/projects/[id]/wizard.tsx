'use client';

import { PROJECT_CATEGORIES } from '@pipeline/contracts';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api, ApiError } from '@/lib/api';

type Draft = {
  id: string;
  revision: number;
  name: string;
  summary: string | null;
  problem: string | null;
  intendedUsers: string | null;
  category: string | null;
  maturity: string | null;
  license: string | null;
  dpgIntent: boolean | null;
  links: Record<string, string>;
  sdgs: { sdgId: number; rationale: string | null }[];
};
type Fields = Omit<Draft, 'id' | 'revision'>;

const STEPS = ['basics', 'purpose', 'repository', 'attestation', 'review'] as const;
type Step = (typeof STEPS)[number];
type Missing = 'summary' | 'category' | 'problem' | 'sdgs' | 'attestation';
const MISSING_STEP: Record<Missing, Step> = {
  summary: 'basics',
  category: 'basics',
  problem: 'purpose',
  sdgs: 'purpose',
  attestation: 'attestation',
};
const CATEGORIES = PROJECT_CATEGORIES;
const MATURITY = ['IDEA', 'PROTOTYPE', 'PILOT', 'PRODUCTION', 'SCALING'];

/** Onboarding wizard: basics → purpose and SDGs → repository → attestation → review and submit. Autosaves. */
export function Wizard(props: {
  project: Draft;
  sdgOptions: { id: number; label: string }[];
  attested: boolean;
  attestation: { version: string; text: string };
  isOwner: boolean;
  hasRepository: boolean;
  repositories: ReactNode;
}) {
  const t = useTranslations('Wizard');
  const router = useRouter();
  const [form, setForm] = useState<Fields>(() => {
    const { id: _i, revision: _r, ...f } = props.project;
    return f;
  });
  // Returning owners start where they left off: the first required step still open.
  const [step, setStep] = useState(() => {
    const p = props.project;
    if (!p.summary || !p.category) return 0;
    if (!p.problem) return 1;
    return props.attested ? 4 : 3;
  });
  const [submitting, setSubmitting] = useState(false);
  const revision = useRef(props.project.revision);
  const dirty = useRef<Partial<Fields>>({});
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  async function save() {
    const patch = dirty.current;
    if (!Object.keys(patch).length) return true;
    dirty.current = {};
    setSaveState('saving');
    try {
      const res = await api<{ revision: number }>(`/api/v1/projects/${props.project.id}`, {
        method: 'PATCH',
        body: {
          revision: revision.current,
          ...patch,
          ...(patch.links
            ? { links: Object.fromEntries(Object.entries(patch.links).filter(([, v]) => v)) }
            : {}),
        },
      });
      revision.current = res.revision;
      setSaveState('saved');
      setError(null);
      return true;
    } catch (e) {
      dirty.current = { ...patch, ...dirty.current };
      setSaveState('error');
      setError(e instanceof ApiError ? e.code : 'request.failed');
      return false;
    }
  }
  useEffect(() => () => clearTimeout(timer.current), []);

  function set<K extends keyof Fields>(k: K, v: Fields[K]) {
    setForm((f) => ({ ...f, [k]: v }));
    dirty.current = { ...dirty.current, [k]: v };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 800);
  }
  const text = (k: 'summary' | 'problem' | 'intendedUsers' | 'license', v: string) =>
    set(k, v.trim() === '' ? null : v);

  const missing = [
    !form.summary && 'summary',
    !form.category && 'category',
    !form.problem && 'problem',
    form.dpgIntent && !form.sdgs.length && 'sdgs',
    !props.attested && 'attestation',
  ].filter(Boolean) as Missing[];
  const done: Record<Step, boolean> = {
    basics: !!form.name && !!form.summary && !!form.category,
    purpose: !!form.problem && !(form.dpgIntent && !form.sdgs.length),
    repository: props.hasRepository,
    attestation: props.attested,
    review: false,
  };
  const required = STEPS.filter((x) => x !== 'repository' && x !== 'review');
  const requiredDone = required.filter((x) => done[x]).length;

  const go = async (n: number) => {
    clearTimeout(timer.current);
    if (await save()) setStep(n);
  };

  // Move focus to the new step's heading so keyboard and screen-reader users land on it, not on the old button.
  const heading = useRef<HTMLHeadingElement>(null);
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current) heading.current?.focus();
    mounted.current = true;
  }, [step]);

  // Autosave waits 800ms; warn before leaving inside that window.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (Object.keys(dirty.current).length) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const current = STEPS[step]!;
  const label = (text: string, req?: boolean) => (
    <span className="font-medium">
      {text}
      {req && <span className="font-normal text-muted-foreground"> · {t('required')}</span>}
    </span>
  );
  const hint = (text: string) => (
    <span className="block max-w-[65ch] text-xs text-muted-foreground">{text}</span>
  );

  return (
    // Steps down the side on wide screens, so the step in hand gets the width and the path stays in view.
    <section aria-labelledby="wizard-h" className="grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10">
      <div data-project-tour="setup-progress" className="space-y-3 lg:sticky lg:top-24 lg:self-start">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="wizard-h" className="text-lg font-medium">
            {t('title')}
          </h2>
          <p className="text-sm text-muted-foreground tabular-nums">
            {t('progress', { done: requiredDone, total: required.length })}
          </p>
        </div>
        <div aria-hidden className="h-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-500"
            style={{ width: `${(requiredDone / required.length) * 100}%` }}
          />
        </div>
        <nav aria-label={t('stepsLabel')}>
          <ol className="grid gap-1 sm:grid-cols-5 lg:grid-cols-1">
            {STEPS.map((x, i) => (
              <li key={x}>
                <button
                  type="button"
                  onClick={() => go(i)}
                  aria-current={i === step ? 'step' : undefined}
                  className="flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground aria-[current=step]:bg-accent aria-[current=step]:text-foreground"
                >
                  <span
                    aria-hidden
                    className={`grid size-6 shrink-0 place-items-center rounded-full border text-xs tabular-nums ${
                      done[x] ? 'border-primary/40 bg-primary/10 text-signal-text' : 'border-border'
                    }`}
                  >
                    {done[x] ? <Check className="size-3.5" /> : i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate">{t(`steps.${x}`)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {done[x]
                        ? t('stepDone')
                        : x === 'repository'
                          ? t('stepOptional')
                          : x === 'review'
                            ? ''
                            : t('stepTodo')}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
      </div>

      <div
        data-project-tour="overview-next"
        className="min-w-0 space-y-6 rounded-card border border-border bg-card p-5 sm:p-7"
      >
        <header data-project-tour="setup-start" className="space-y-1">
          <p className="text-xs text-muted-foreground tabular-nums">
            {t('stepOf', { n: step + 1, total: STEPS.length })}
          </p>
          <h3 ref={heading} tabIndex={-1} className="text-xl font-medium outline-none">
            {t(`steps.${current}`)}
          </h3>
          <p className="max-w-[65ch] text-sm text-muted-foreground">{t(`intro.${current}`)}</p>
        </header>

        {current === 'basics' && (
          <div className="space-y-5">
            <label className="block space-y-1.5 text-sm">
              {label(t('name'), true)}
              <input
                className="field w-full"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                minLength={2}
                maxLength={120}
                required
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              {label(t('summary'), true)}
              {hint(t('summaryHelp'))}
              <textarea
                className="field h-auto w-full py-2"
                value={form.summary ?? ''}
                onChange={(e) => text('summary', e.target.value)}
                maxLength={500}
                rows={2}
                required
              />
            </label>
            <div className="grid gap-5 sm:grid-cols-3">
              <label className="block space-y-1.5 text-sm">
                {label(t('category'), true)}
                <select
                  className="field w-full"
                  value={form.category ?? ''}
                  onChange={(e) => set('category', e.target.value || null)}
                  required
                >
                  <option value="">{t('choose')}</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {t(`categories.${c}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1.5 text-sm">
                {label(t('maturity'))}
                <select
                  className="field w-full"
                  value={form.maturity ?? ''}
                  onChange={(e) => set('maturity', e.target.value || null)}
                >
                  <option value="">{t('choose')}</option>
                  {MATURITY.map((c) => (
                    <option key={c} value={c}>
                      {t(`maturities.${c}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1.5 text-sm">
                {label(t('license'))}
                {hint(t('licenseHelp'))}
                <input
                  className="field w-full"
                  value={form.license ?? ''}
                  onChange={(e) => text('license', e.target.value)}
                  placeholder="MIT, Apache-2.0"
                  maxLength={100}
                />
              </label>
            </div>
            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">{t('links')}</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                {(['website', 'source', 'docs', 'demo'] as const).map((k) => (
                  <label key={k} className="block space-y-1.5 text-sm">
                    <span>{t(`linkLabels.${k}`)}</span>
                    <input
                      className="field w-full"
                      type="url"
                      value={form.links[k] ?? ''}
                      onChange={(e) => set('links', { ...form.links, [k]: e.target.value })}
                      placeholder="https://"
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        )}

        {current === 'purpose' && (
          <div className="space-y-5">
            <label className="block space-y-1.5 text-sm">
              {label(t('problem'), true)}
              {hint(t('problemHelp'))}
              <textarea
                className="field h-auto w-full py-2"
                value={form.problem ?? ''}
                onChange={(e) => text('problem', e.target.value)}
                maxLength={4000}
                rows={5}
                required
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              {label(t('intendedUsers'))}
              {hint(t('intendedUsersHelp'))}
              <textarea
                className="field h-auto w-full py-2"
                value={form.intendedUsers ?? ''}
                onChange={(e) => text('intendedUsers', e.target.value)}
                maxLength={2000}
                rows={3}
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              {label(t('dpgIntent'))}
              {hint(t('dpgIntentHelp'))}
              <select
                className="field w-full sm:max-w-xs"
                value={form.dpgIntent === null ? '' : form.dpgIntent ? 'yes' : 'no'}
                onChange={(e) => set('dpgIntent', e.target.value ? e.target.value === 'yes' : null)}
              >
                <option value="">{t('dpgUnsure')}</option>
                <option value="yes">{t('dpgYes')}</option>
                <option value="no">{t('dpgNo')}</option>
              </select>
            </label>
            {form.dpgIntent && (
              <fieldset className="space-y-3">
                <legend className="text-sm">{label(t('sdgs'), true)}</legend>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  {hint(t('sdgsHelp'))}
                  <span aria-live="polite" className="text-xs text-muted-foreground tabular-nums">
                    {t('sdgCount', { n: form.sdgs.length })}
                  </span>
                </div>
                <div className="grid gap-1 sm:grid-cols-2">
                  {props.sdgOptions.map((o) => {
                    const on = form.sdgs.some((x) => x.sdgId === o.id);
                    return (
                      <label
                        key={o.id}
                        className="flex min-h-9 items-center gap-2.5 rounded-control px-2 text-sm hover:bg-accent/60 has-disabled:opacity-50"
                      >
                        <input
                          type="checkbox"
                          checked={on}
                          disabled={!on && form.sdgs.length >= 5}
                          onChange={() =>
                            set(
                              'sdgs',
                              on
                                ? form.sdgs.filter((x) => x.sdgId !== o.id)
                                : [...form.sdgs, { sdgId: o.id, rationale: null }],
                            )
                          }
                        />
                        {o.label}
                      </label>
                    );
                  })}
                </div>
                {form.sdgs.map((x) => (
                  <label key={x.sdgId} className="block space-y-1.5 text-sm">
                    <span>
                      {t('sdgRationale', {
                        sdg: props.sdgOptions.find((o) => o.id === x.sdgId)?.label ?? x.sdgId,
                      })}
                    </span>
                    <textarea
                      className="field h-auto w-full py-2"
                      value={x.rationale ?? ''}
                      onChange={(e) =>
                        set(
                          'sdgs',
                          form.sdgs.map((y) =>
                            y.sdgId === x.sdgId ? { ...y, rationale: e.target.value || null } : y,
                          ),
                        )
                      }
                      maxLength={1000}
                      rows={2}
                    />
                  </label>
                ))}
              </fieldset>
            )}
          </div>
        )}

        {current === 'repository' && props.repositories}

        {current === 'attestation' && (
          <Attestation
            projectId={props.project.id}
            attested={props.attested}
            attestation={props.attestation}
            isOwner={props.isOwner}
          />
        )}

        {current === 'review' && (
          <div className="space-y-5">
            {missing.length ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">{t('missingTitle')}</p>
                <ul className="space-y-1">
                  {missing.map((m) => (
                    <li key={m}>
                      <button
                        type="button"
                        onClick={() => go(STEPS.indexOf(MISSING_STEP[m]))}
                        className="inline-flex items-center gap-2 text-sm underline-offset-4 hover:underline"
                      >
                        <ArrowRight aria-hidden className="size-4 text-muted-foreground" />
                        {t(`missing.${m}`)}
                        <span className="text-muted-foreground">· {t(`steps.${MISSING_STEP[m]}`)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p role="status" className="text-sm font-medium text-signal-text">
                {t('ready')}
              </p>
            )}
            <div className="space-y-1 border-t border-border pt-4">
              <p className="text-sm font-medium">{t('whatNextTitle')}</p>
              <p className="max-w-[65ch] text-sm text-muted-foreground">{t('whatNext')}</p>
            </div>
            {!props.isOwner && <p className="text-xs text-muted-foreground">{t('ownerSubmits')}</p>}
          </div>
        )}

        <FormError code={error} />

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
          <div className="flex items-center gap-3">
            {step > 0 && (
              <Button variant="outline" onClick={() => go(step - 1)}>
                <ArrowLeft aria-hidden data-icon="inline-start" className="size-4" />
                {t('back')}
              </Button>
            )}
            <span aria-live="polite" className="text-xs text-muted-foreground">
              {saveState === 'saving' ? t('saving') : saveState === 'saved' ? t('saved') : ''}
            </span>
          </div>
          {current === 'review' ? (
            <Button
              disabled={missing.length > 0 || !props.isOwner || submitting}
              onClick={async () => {
                if (!(await save())) return;
                setSubmitting(true);
                try {
                  await api(`/api/v1/projects/${props.project.id}/submit`, { method: 'POST' });
                  router.refresh();
                } catch (e) {
                  setError(e instanceof ApiError ? e.code : 'request.failed');
                  setSubmitting(false);
                }
              }}
            >
              {submitting ? t('submitting') : t('submit')}
            </Button>
          ) : (
            <Button onClick={() => go(step + 1)}>
              {t('nextTo', { step: t(`steps.${STEPS[step + 1]!}`) })}
              <ArrowRight aria-hidden data-icon="inline-end" className="size-4" />
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

function Attestation({
  projectId,
  attested,
  attestation,
  isOwner,
}: {
  projectId: string;
  attested: boolean;
  attestation: { version: string; text: string };
  isOwner: boolean;
}) {
  const t = useTranslations('Wizard');
  const router = useRouter();
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <blockquote className="max-w-[70ch] rounded-card border border-border bg-background p-4 text-sm leading-relaxed whitespace-pre-wrap">
        {attestation.text}
      </blockquote>
      {attested ? (
        <p role="status" className="inline-flex items-center gap-2 text-sm font-medium text-signal-text">
          <Check aria-hidden className="size-4" />
          {t('attested')}
        </p>
      ) : isOwner ? (
        <>
          <label className="flex min-h-9 items-center gap-2.5 text-sm">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />{' '}
            {t('agree')}
          </label>
          <FormError code={error} />
          <Button
            disabled={!agree}
            onClick={async () => {
              try {
                await api(`/api/v1/projects/${projectId}/attestation`, {
                  method: 'POST',
                  body: { textVersion: attestation.version },
                });
                router.refresh();
              } catch (e) {
                setError(e instanceof ApiError ? e.code : 'request.failed');
              }
            }}
          >
            {t('attest')}
          </Button>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t('ownerAttests')}</p>
      )}
    </div>
  );
}
