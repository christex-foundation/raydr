'use client';

import { Check } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { FormError } from '@/components/form-error';
import { SaveBar, useLeaveWarning } from '@/components/save-bar';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';
import { Avatar } from '@/components/avatar';

type Profile = {
  handle: string;
  headline: string | null;
  skills: string[];
  interests: string[];
  sdgInterests: number[];
  experience: 'NEW' | 'SOME' | 'EXPERIENCED' | null;
  availabilityHours: number | null;
  portfolioLinks: { label: string; url: string }[];
  publicFields: string[];
  publicAttribution: boolean;
};
const PUBLIC = ['headline', 'skills', 'interests', 'sdgInterests', 'portfolioLinks', 'projects'] as const;

const chip = (on: boolean) =>
  `flex cursor-pointer items-center gap-2 rounded-control border px-2.5 py-1.5 pointer-coarse:min-h-11 transition-colors duration-(--dur-micro) has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus ${on ? 'border-signal bg-paper-3 text-foreground' : 'border-border text-muted-foreground hover:border-ink-3 hover:text-foreground'}`;
const label = 'block text-sm font-medium';
/** Skills listed before "Show all". */
const SKILLS_SHOWN = 8;
const help = 'text-sm text-muted-foreground';

export function ProfileForm({
  profile,
  identity,
  skills,
  sdgs,
  photo,
  avatar,
  share,
}: {
  profile: Profile | null;
  /** Name and bio live on the account record; they're edited here because this is where they're shown. */
  identity: { displayName: string; bio: string };
  skills: { slug: string; name: string }[];
  sdgs: { id: number; title: string }[];
  /** The photo uploader, shown at the top of "who you are". */
  photo?: React.ReactNode;
  /** The picture the public page shows, for the preview. */
  avatar?: string | null;
  /** Share and view links, shown under the preview once a public page exists. */
  share?: React.ReactNode;
}) {
  const t = useTranslations('Profile');
  const { run, busy, error } = useAction();
  // What's typed, kept as-is: rebuilding it from the parsed list would eat a trailing comma or space mid-word.
  const [topics, setTopics] = useState((profile?.interests ?? []).join(', '));
  const [name, setName] = useState(identity.displayName);
  const [bio, setBio] = useState(identity.bio);
  const [p, setP] = useState<Profile>(
    profile ?? {
      handle: '',
      headline: '',
      skills: [],
      interests: [],
      sdgInterests: [],
      experience: null,
      availabilityHours: null,
      portfolioLinks: [],
      publicFields: [],
      publicAttribution: false,
    },
  );
  const [baseline, setBaseline] = useState(() => JSON.stringify([p, name, bio]));
  const dirty = JSON.stringify([p, name, bio]) !== baseline;
  useLeaveWarning(dirty);
  const [allSkills, setAllSkills] = useState(false);
  const toggle = <K extends 'skills' | 'publicFields'>(k: K, v: string) =>
    setP({ ...p, [k]: p[k].includes(v) ? p[k].filter((x) => x !== v) : [...p[k], v] });
  const shows = (f: string) => p.publicFields.includes(f);
  const skillName = Object.fromEntries(skills.map((k) => [k.slug, k.name]));
  const sdgTitle = Object.fromEntries(sdgs.map((g) => [g.id, g.title]));
  const links = p.portfolioLinks.filter((l) => l.url.length > 'https://'.length);
  const anything =
    (shows('name') && name.trim()) ||
    (shows('about') && bio.trim()) ||
    (shows('headline') && p.headline) ||
    (shows('skills') && p.skills.length) ||
    (shows('interests') && p.interests.length) ||
    (shows('sdgInterests') && p.sdgInterests.length) ||
    (shows('portfolioLinks') && links.length);
  const showToggle = (f: 'name' | 'about') => (
    <label className="flex w-fit items-center gap-2 pt-1 text-sm text-muted-foreground">
      <input
        type="checkbox"
        className="size-4 accent-[var(--color-signal)]"
        checked={shows(f)}
        onChange={() => toggle('publicFields', f)}
      />
      {t('showOnPage')}
    </label>
  );
  return (
    <form
      aria-labelledby="pf-h"
      className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_20rem]"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await api('/api/v1/me', {
            method: 'PATCH',
            body: { displayName: name.trim() || null, bio: bio.trim() || null },
          });
          await api('/api/v1/me/contributor-profile', {
            method: 'PUT',
            body: { ...p, headline: p.headline || null },
          });
          toast.success(t('saved'));
          setBaseline(JSON.stringify([p, name, bio]));
        });
      }}
    >
      <h2 id="pf-h" className="sr-only">
        {t('profile')}
      </h2>
      <div className="min-w-0 divide-y divide-border">
        <section aria-labelledby="pf-who" className="space-y-6 pb-10">
          <h2 id="pf-who" className="text-lg font-semibold">
            {t('sectionIdentity')}
          </h2>
          {photo}
          <div className="space-y-1.5">
            <label htmlFor="pf-handle" className={label}>
              {t('handle')}
            </label>
            <input
              id="pf-handle"
              required
              minLength={3}
              maxLength={30}
              value={p.handle}
              onChange={(e) => setP({ ...p, handle: e.target.value })}
              className="field w-full max-w-sm"
            />
            <p className={help}>{t('handleHelp')}</p>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="pf-name" className={label}>
              {t('name')}
            </label>
            <input
              id="pf-name"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="field w-full max-w-sm"
            />
            {showToggle('name')}
          </div>
          <div className="space-y-1.5">
            <label htmlFor="pf-headline" className={label}>
              {t('headline')}
            </label>
            <input
              id="pf-headline"
              maxLength={160}
              value={p.headline ?? ''}
              onChange={(e) => setP({ ...p, headline: e.target.value })}
              className="field w-full"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="pf-about" className={label}>
              {t('about')}
            </label>
            <textarea
              id="pf-about"
              maxLength={1000}
              rows={4}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="field h-auto w-full py-2"
            />
            {showToggle('about')}
          </div>
        </section>

        <section aria-labelledby="pf-work" className="space-y-8 py-10">
          <h2 id="pf-work" className="text-lg font-semibold">
            {t('sectionWork')}
          </h2>
          <fieldset className="space-y-2.5">
            <legend className={`${label} mb-2.5`}>{t('skills')}</legend>
            <div className="flex flex-wrap gap-2 text-sm">
              {/* The first few, plus any already picked; the rest behind "Show all" to keep the form short. */}
              {skills
                .filter((k, n) => allSkills || n < SKILLS_SHOWN || p.skills.includes(k.slug))
                .map((k) => (
                  <label key={k.slug} className={chip(p.skills.includes(k.slug))}>
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={p.skills.includes(k.slug)}
                      onChange={() => toggle('skills', k.slug)}
                    />
                    {p.skills.includes(k.slug) && <Check aria-hidden className="size-3.5 text-signal-text" />}
                    {k.name}
                  </label>
                ))}
              {!allSkills && skills.length > SKILLS_SHOWN && (
                <Button type="button" variant="link" size="sm" onClick={() => setAllSkills(true)}>
                  {t('allSkills', { n: skills.length })}
                </Button>
              )}
            </div>
          </fieldset>
          <div className="space-y-1.5">
            <label htmlFor="pf-topics" className={label}>
              {t('interests')}
            </label>
            <input
              id="pf-topics"
              value={topics}
              onChange={(e) => {
                setTopics(e.target.value);
                setP({
                  ...p,
                  interests: e.target.value
                    .split(',')
                    .map((x) => x.trim())
                    .filter(Boolean)
                    .slice(0, 20),
                });
              }}
              className="field w-full"
            />
            <p className={help}>{t('interestsHelp')}</p>
          </div>
          <fieldset className="space-y-2.5">
            <legend className={label}>{t('sdgInterests')}</legend>
            <p className={help}>{t('sdgInterestsHelp')}</p>
            <div className="flex flex-wrap gap-2 text-sm">
              {sdgs.map((g) => {
                const on = p.sdgInterests.includes(g.id);
                return (
                  <label key={g.id} className={chip(on)}>
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={on}
                      onChange={() =>
                        setP({
                          ...p,
                          sdgInterests: on
                            ? p.sdgInterests.filter((n) => n !== g.id)
                            : [...p.sdgInterests, g.id].sort((x, y) => x - y),
                        })
                      }
                    />
                    {on && <Check aria-hidden className="size-3.5 text-signal-text" />}
                    <span
                      data-num
                      className={`font-display text-xs tabular-nums ${on ? 'text-signal-text' : ''}`}
                    >
                      {g.id}
                    </span>
                    {g.title}
                  </label>
                );
              })}
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-6">
            <div className="space-y-1.5">
              <label htmlFor="pf-exp" className={label}>
                {t('experience')}
              </label>
              <select
                id="pf-exp"
                value={p.experience ?? ''}
                onChange={(e) =>
                  setP({ ...p, experience: (e.target.value || null) as Profile['experience'] })
                }
                className="field w-56"
              >
                <option value="">{t('levelNone')}</option>
                {(['NEW', 'SOME', 'EXPERIENCED'] as const).map((x) => (
                  <option key={x} value={x}>
                    {t(`levels.${x}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="pf-hours" className={label}>
                {t('availability')}
              </label>
              <input
                id="pf-hours"
                type="number"
                min={0}
                max={80}
                value={p.availabilityHours ?? ''}
                onChange={(e) =>
                  setP({ ...p, availabilityHours: e.target.value === '' ? null : Number(e.target.value) })
                }
                className="field w-28"
              />
            </div>
          </div>
          <fieldset className="space-y-2.5">
            <legend className={`${label} mb-2.5`}>{t('links')}</legend>
            {p.portfolioLinks.map((l, i) => (
              <div key={i} className="flex flex-wrap gap-2 sm:flex-nowrap">
                <input
                  aria-label={t('linkLabel')}
                  placeholder={t('linkLabel')}
                  value={l.label}
                  maxLength={60}
                  onChange={(e) =>
                    setP({
                      ...p,
                      portfolioLinks: p.portfolioLinks.map((x, j) =>
                        j === i ? { ...x, label: e.target.value } : x,
                      ),
                    })
                  }
                  className="field w-full sm:w-40"
                />
                <input
                  aria-label={t('linkUrl')}
                  type="url"
                  pattern="https://.*"
                  value={l.url}
                  onChange={(e) =>
                    setP({
                      ...p,
                      portfolioLinks: p.portfolioLinks.map((x, j) =>
                        j === i ? { ...x, url: e.target.value } : x,
                      ),
                    })
                  }
                  className="field min-w-0 flex-1"
                />
                <Button
                  type="button"
                  variant="ghost"
                  className="h-10"
                  onClick={() => setP({ ...p, portfolioLinks: p.portfolioLinks.filter((_, j) => j !== i) })}
                >
                  {t('remove')}
                </Button>
              </div>
            ))}
            {p.portfolioLinks.length < 10 && (
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setP({ ...p, portfolioLinks: [...p.portfolioLinks, { label: '', url: 'https://' }] })
                }
              >
                {t('addLink')}
              </Button>
            )}
          </fieldset>
        </section>

        <div className="py-10">
          <fieldset className="space-y-3">
            <legend className="mb-1 text-lg font-semibold">{t('publicTitle')}</legend>
            <p className={help}>{t('publicHelp')}</p>
            <div className="grid gap-x-6 gap-y-2.5 pt-1 text-sm sm:grid-cols-2">
              {PUBLIC.map((f) => (
                <label key={f} className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--color-signal)]"
                    checked={shows(f)}
                    onChange={() => toggle('publicFields', f)}
                  />
                  {t(`fields.${f}`)}
                </label>
              ))}
            </div>
            <label className="flex items-center gap-2 border-t border-border pt-4 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[var(--color-signal)]"
                checked={p.publicAttribution}
                onChange={(e) => setP({ ...p, publicAttribution: e.target.checked })}
              />
              {t('publicAttribution')}
            </label>
          </fieldset>
        </div>
      </div>

      <aside aria-labelledby="pf-preview" className="lg:row-span-2">
        <div className="space-y-4 lg:sticky lg:top-24">
          <div className="space-y-1">
            <h2 id="pf-preview" className="text-lg font-semibold">
              {t('previewTitle')}
            </h2>
            <p className={help}>{t('previewHelp')}</p>
          </div>
          <div className="space-y-4 rounded-card border border-border bg-card p-5 text-sm">
            <div className="flex items-center gap-3">
              <Avatar src={avatar ?? null} size={48} />
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {(shows('name') && name.trim()) || p.handle || t('previewNoHandle')}
                </p>
                {p.handle && <p className="truncate text-muted-foreground">/contributors/{p.handle}</p>}
              </div>
            </div>
            {shows('headline') && p.headline && <p className="text-pretty">{p.headline}</p>}
            {shows('about') && bio.trim() && <p className="whitespace-pre-wrap text-ink-2">{bio}</p>}
            {shows('skills') && p.skills.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {p.skills.map((s) => (
                  <li key={s} className="rounded-control bg-secondary px-2 py-0.5 text-xs">
                    {skillName[s] ?? s}
                  </li>
                ))}
              </ul>
            )}
            {shows('interests') && p.interests.length > 0 && (
              <p className="text-muted-foreground">{p.interests.join(', ')}</p>
            )}
            {shows('sdgInterests') && p.sdgInterests.length > 0 && (
              <ul className="space-y-1">
                {p.sdgInterests.map((id) => (
                  <li key={id} className="flex gap-2">
                    <span data-num className="w-5 font-display text-xs text-signal-text tabular-nums">
                      {id}
                    </span>
                    {sdgTitle[id]}
                  </li>
                ))}
              </ul>
            )}
            {shows('portfolioLinks') && links.length > 0 && (
              <ul className="space-y-1">
                {links.map((l, i) => (
                  <li
                    key={i}
                    className="truncate underline decoration-signal decoration-2 underline-offset-4"
                  >
                    {l.label || l.url}
                  </li>
                ))}
              </ul>
            )}
            {!anything && <p className="text-muted-foreground">{t('previewEmpty')}</p>}
          </div>
          {share}
        </div>
      </aside>

      {/* Save stays on screen at every width: the form is far taller than the window. */}
      <SaveBar className="-mx-5 px-5 sm:-mx-8 sm:px-8 lg:col-start-1 lg:mx-0 lg:px-0">
        <Button type="submit" size="lg" disabled={busy}>
          {t('save')}
        </Button>
        <span role="status" className="text-sm text-muted-foreground">
          {dirty ? t('previewUnsaved') : ''}
        </span>
        <FormError code={error} />
      </SaveBar>
    </form>
  );
}

export function Claim({ githubLinked, claimable }: { githubLinked: boolean; claimable: number }) {
  const t = useTranslations('Profile');
  const { run, busy, error } = useAction();
  if (!githubLinked) return <p className="text-sm text-muted-foreground">{t('linkGitHub')}</p>;
  if (!claimable) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-card p-4 text-sm">
      <p className="font-medium">{t('claimable', { n: claimable })}</p>
      <Button
        disabled={busy}
        onClick={() => run(() => api('/api/v1/me/contributions/claim', { method: 'POST' }))}
      >
        {t('claim')}
      </Button>
      <FormError code={error} />
    </div>
  );
}

type Assignment = {
  id: string;
  status: string;
  taskId: string;
  title: string;
  project: string;
  taskState: string;
  prs: number;
  /** A week without progress: show the check-in answer (#114). */
  checkIn: boolean;
  /** Weeks asked for and still waiting on the team (#118). */
  asked: number | null;
  /** The more time the team gave, formatted, while it lasts. */
  until: string | null;
};

const ACTIVE = ['ASSIGNED', 'IN_PROGRESS', 'CHANGES_REQUESTED'];

function MoreTime({ id }: { id: string }) {
  const t = useTranslations('Profile');
  const { run, busy, error } = useAction();
  const [open, setOpen] = useState(false);
  const [weeks, setWeeks] = useState(1);
  const [note, setNote] = useState('');
  if (!open)
    return (
      <Button variant="ghost" onClick={() => setOpen(true)}>
        {t('moreTime')}
      </Button>
    );
  return (
    <form
      className="flex w-full flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => api(`/api/v1/assignments/${id}/more-time`, { method: 'POST', body: { weeks, note } }));
      }}
    >
      <select
        aria-label={t('moreTimeWeeks')}
        value={weeks}
        onChange={(e) => setWeeks(Number(e.target.value))}
        className="field w-auto"
      >
        {[1, 2, 4].map((n) => (
          <option key={n} value={n}>
            {t('weeks', { n })}
          </option>
        ))}
      </select>
      <input
        required
        minLength={3}
        maxLength={500}
        placeholder={t('moreTimeNote')}
        aria-label={t('moreTimeNote')}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        className="field min-w-0 flex-1"
      />
      <Button type="submit" disabled={busy || note.trim().length < 3}>
        {t('moreTimeSend')}
      </Button>
      <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
        {t('cancel')}
      </Button>
      <FormError code={error} />
    </form>
  );
}

function Submit({ taskId }: { taskId: string }) {
  const t = useTranslations('Profile');
  const { run, busy, error } = useAction();
  const [url, setUrl] = useState('');
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => api(`/api/v1/tasks/${taskId}/submit`, { method: 'POST', body: url ? { url } : {} }));
      }}
    >
      <input
        type="url"
        pattern="https://.*"
        placeholder={t('submissionUrl')}
        aria-label={t('submissionUrl')}
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        className="field w-full max-w-md"
      />
      <Button type="submit" disabled={busy}>
        {t('submit')}
      </Button>
      <FormError code={error} />
    </form>
  );
}

export function MyWork({ assignments }: { assignments: Assignment[] }) {
  const t = useTranslations('Profile');
  const { run, busy, error } = useAction();
  return (
    <section aria-labelledby="work-h" className="space-y-4 text-sm">
      <h2 id="work-h" className="text-lg font-semibold">
        {t('myWork')}
      </h2>
      {assignments.length === 0 ? (
        <p className="text-muted-foreground">
          {t('noWork')}{' '}
          <Link
            href="/tasks"
            className="underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
          >
            {t('findTasks')}
          </Link>
        </p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {assignments.map((a) => (
            <li key={a.id} className="space-y-3 py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="min-w-0">
                  <span className="block font-medium text-foreground">{a.title}</span>
                  <span className="text-muted-foreground">{a.project}</span>
                </p>
                <span className={a.status === 'REQUESTED' ? 'text-muted-foreground' : 'text-signal-text'}>
                  {a.status === 'REQUESTED' ? t('awaiting') : t(`taskStates.${a.taskState}`)}
                </span>
              </div>
              {a.checkIn && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <p className="max-w-prose text-muted-foreground">{t('checkInHint')}</p>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => run(() => api(`/api/v1/tasks/${a.taskId}/checkin`, { method: 'POST' }))}
                  >
                    {t('stillOnIt')}
                  </Button>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {a.status === 'APPROVED' && a.taskState === 'ASSIGNED' && (
                  <Button
                    disabled={busy}
                    onClick={() => run(() => api(`/api/v1/tasks/${a.taskId}/start`, { method: 'POST' }))}
                  >
                    {t('start')}
                  </Button>
                )}
                {a.status === 'APPROVED' &&
                  (a.taskState === 'IN_PROGRESS' || a.taskState === 'CHANGES_REQUESTED') && (
                    <Submit taskId={a.taskId} />
                  )}
                {a.prs > 0 && <span className="text-muted-foreground">{t('prsLinked', { n: a.prs })}</span>}
                {a.status === 'APPROVED' && ACTIVE.includes(a.taskState) && (
                  <span className="text-muted-foreground">
                    {a.asked
                      ? t('moreTimeAsked', { n: a.asked })
                      : a.until && t('moreTimeUntil', { date: a.until })}
                  </span>
                )}
                {a.status === 'APPROVED' && ACTIVE.includes(a.taskState) && !a.asked && (
                  <MoreTime id={a.id} />
                )}
                <span className="ml-auto">
                  <ConfirmButton
                    variant="ghost"
                    disabled={busy}
                    question={t('withdrawConfirm')}
                    yes={t('withdraw')}
                    onConfirm={() =>
                      run(async () => {
                        await api(`/api/v1/assignments/${a.id}/withdraw`, { method: 'POST' });
                        toast.success(t('withdrawn'));
                      })
                    }
                  >
                    {t('withdraw')}
                  </ConfirmButton>
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <FormError code={error} />
    </section>
  );
}

type Item = {
  id: string;
  title: string;
  type: string;
  status: string;
  project: string;
  openCorrection: boolean;
};

function CorrectionForm({ item, onDone }: { item: Item; onDone: () => void }) {
  const t = useTranslations('Profile');
  const { run, busy, error } = useAction();
  const [reason, setReason] = useState('');
  const action = item.status === 'REVOKED' ? 'restore' : 'hide';
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await api(`/api/v1/contributions/${item.id}/corrections`, {
            method: 'POST',
            body: { reason, proposal: { action } },
          });
          onDone();
        });
      }}
    >
      <label className="block space-y-1.5 text-sm font-medium">
        <span className="block">{item.status === 'REVOKED' ? t('appealReason') : t('correctionReason')}</span>
        <textarea
          required
          minLength={10}
          maxLength={2000}
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="field h-auto w-full py-2 font-normal"
        />
      </label>
      <FormError code={error} />
      <Button type="submit" disabled={busy}>
        {item.status === 'REVOKED' ? t('appeal') : t('requestHide')}
      </Button>
    </form>
  );
}

export function Contributions({ items }: { items: Item[] }) {
  const t = useTranslations('Profile');
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section aria-labelledby="contrib-h" className="space-y-4 text-sm">
      <h2 id="contrib-h" className="text-lg font-semibold">
        {t('contributions')}
      </h2>
      {items.length === 0 ? (
        <p className="text-muted-foreground">{t('noContributions')}</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {items.map((c) => (
            <li key={c.id} className="space-y-2 py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="min-w-0">
                  <span className="block font-medium">{c.title}</span>
                  <span className="text-muted-foreground">{c.project}</span>
                </p>
                <p className="text-right">
                  <span className={c.status === 'VERIFIED' ? 'text-success' : 'text-muted-foreground'}>
                    {t(`contributionStatus.${c.status}`)}
                  </span>
                  {c.openCorrection && (
                    <span className="block text-muted-foreground">{t('correctionPending')}</span>
                  )}
                </p>
              </div>
              {!c.openCorrection &&
                (open === c.id ? (
                  <CorrectionForm item={c} onDone={() => setOpen(null)} />
                ) : (
                  <Button size="sm" variant="ghost" className="-ml-2.5" onClick={() => setOpen(c.id)}>
                    {c.status === 'REVOKED' ? t('appeal') : t('requestCorrection')}
                  </Button>
                ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
