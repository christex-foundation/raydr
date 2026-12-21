'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';
import { finishContributorSetup } from '../actions';

const LEVELS = ['NEW', 'SOME', 'EXPERIENCED'] as const;
type Level = (typeof LEVELS)[number];
/** Skills listed before "Show all". */
const SKILLS_SHOWN = 12;
const chip = (on: boolean) =>
  `flex cursor-pointer items-center gap-2 rounded-control border px-2.5 py-1.5 text-sm pointer-coarse:min-h-11 transition-colors duration-(--dur-micro) has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus ${on ? 'border-signal bg-paper-3 text-foreground' : 'border-border text-muted-foreground hover:border-ink-3 hover:text-foreground'}`;

/** First-session setup (#120): every part is optional; saving shows matching tasks, skipping goes back to the workspace. */
export function Setup({
  start,
  skills,
  sdgs,
}: {
  start: {
    handle: string;
    skills: string[];
    interests: string[];
    sdgInterests: number[];
    experience: Level | null;
  };
  skills: { slug: string; name: string }[];
  sdgs: { id: number; title: string }[];
}) {
  const t = useTranslations('Profile');
  const router = useRouter();
  const { run, busy, error } = useAction();
  const [p, setP] = useState(start);
  const [topics, setTopics] = useState(start.interests.join(', '));
  const [allSkills, setAllSkills] = useState(false);
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <form
      className="space-y-10"
      onSubmit={(e) => {
        e.preventDefault();
        void run(
          async () => {
            await api('/api/v1/me/contributor-profile', {
              method: 'PUT',
              body: {
                handle: p.handle,
                skills: p.skills,
                experience: p.experience,
                sdgInterests: p.sdgInterests,
                interests: topics
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean)
                  .slice(0, 20),
              },
            });
            await finishContributorSetup();
            router.push('/workspace/welcome?step=matches');
          },
          { refresh: false },
        );
      }}
    >
      <fieldset className="space-y-3">
        <legend className="text-base font-medium">{t('skills')}</legend>
        <p className="text-sm text-muted-foreground">{t('setup.skillsHelp')}</p>
        <div className="flex flex-wrap gap-2">
          {skills
            .filter((k, n) => allSkills || n < SKILLS_SHOWN || p.skills.includes(k.slug))
            .map((k) => (
              <label key={k.slug} className={chip(p.skills.includes(k.slug))}>
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={p.skills.includes(k.slug)}
                  onChange={() => setP({ ...p, skills: toggle(p.skills, k.slug) })}
                />
                {k.name}
              </label>
            ))}
          {!allSkills && skills.length > SKILLS_SHOWN && (
            <button
              type="button"
              className="px-2.5 py-1.5 text-sm underline decoration-signal decoration-2 underline-offset-4"
              onClick={() => setAllSkills(true)}
            >
              {t('allSkills', { n: skills.length })}
            </button>
          )}
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-base font-medium">{t('experience')}</legend>
        <div className="flex flex-wrap gap-2">
          {LEVELS.map((l) => (
            <label key={l} className={chip(p.experience === l)}>
              <input
                type="radio"
                name="experience"
                className="sr-only"
                checked={p.experience === l}
                onChange={() => setP({ ...p, experience: l })}
              />
              {t(`levels.${l}`)}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-1.5">
        <label htmlFor="setup-topics" className="block text-base font-medium">
          {t('interests')}
        </label>
        <p className="text-sm text-muted-foreground">{t('interestsHelp')}</p>
        <input
          id="setup-topics"
          className="field w-full sm:max-w-lg"
          value={topics}
          onChange={(e) => setTopics(e.target.value)}
          maxLength={400}
        />
      </div>

      <fieldset className="space-y-3">
        <legend className="text-base font-medium">{t('setup.sdgs')}</legend>
        <p className="text-sm text-muted-foreground">{t('setup.sdgsHelp')}</p>
        <div className="flex flex-wrap gap-2">
          {sdgs.map((g) => (
            <label key={g.id} className={chip(p.sdgInterests.includes(g.id))}>
              <input
                type="checkbox"
                className="sr-only"
                checked={p.sdgInterests.includes(g.id)}
                onChange={() =>
                  setP({ ...p, sdgInterests: toggle(p.sdgInterests, g.id).sort((x, y) => x - y) })
                }
              />
              {g.title}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-1.5">
        <label htmlFor="setup-handle" className="block text-base font-medium">
          {t('setup.handle')}
        </label>
        <p className="text-sm text-muted-foreground">{t('setup.handleHelp')}</p>
        <input
          id="setup-handle"
          required
          className="field w-full sm:max-w-xs"
          value={p.handle}
          onChange={(e) => setP({ ...p, handle: e.target.value })}
          minLength={3}
          maxLength={30}
          pattern="[a-z0-9][a-z0-9\-]{1,28}[a-z0-9]"
        />
      </div>

      <FormError code={error} />
      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-6">
        <Button type="submit" size="lg" disabled={busy}>
          {t('setup.save')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="lg"
          disabled={busy}
          onClick={() =>
            void run(
              async () => {
                await finishContributorSetup();
                router.push('/workspace');
              },
              { refresh: false },
            )
          }
        >
          {t('setup.skip')}
        </Button>
      </div>
    </form>
  );
}
