import { ANONYMOUS } from '@pipeline/domain';
import { ArrowRight, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Dit } from '@/components/brand/dit';
import { buttonVariants } from '@/components/ui/button';
import { requireUser } from '@/server/actor';
import { getContainer } from '@/server/container';
import { Setup } from './setup';

/** A page-address suggestion from the person's name or email, e.g. "ama-k" from "Ama K." */
function suggestHandle(name: string | null, email: string | null) {
  const base = (name || email?.split('@')[0] || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return base.length >= 3 ? base : '';
}

export default async function Welcome({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const actor = await requireUser('/workspace/welcome');
  const { step } = await searchParams;
  const t = await getTranslations('Profile.setup');
  const s = getContainer().services;

  if (step === 'matches') {
    // Matches right after setup (#121); the agent's wording arrives later, the plain reason shows now.
    const [matches] = await Promise.all([
      s.discovery.recommended(actor, 3),
      s.discovery.requestExplanations(actor),
    ]);
    return (
      <main className="max-w-3xl space-y-8">
        <header className="animate-rise space-y-2">
          <h1 className="text-2xl font-medium tracking-[-0.02em] sm:text-3xl">{t('matchesTitle')}</h1>
          <p className="text-muted-foreground">{matches.length ? t('matchesLede') : t('matchesEmpty')}</p>
        </header>
        {matches.length > 0 && (
          <ol className="divide-y divide-border rounded-card border border-border bg-card">
            {matches.map((m) => (
              <li key={m.task.id} className="space-y-1 px-5 py-4">
                <h2 className="font-display text-base leading-snug">
                  <Link
                    href={`/tasks/${m.task.id}`}
                    className="underline decoration-transparent decoration-2 underline-offset-4 hover:decoration-signal"
                  >
                    {m.task.title}
                  </Link>
                </h2>
                <p className="text-sm text-muted-foreground">{m.task.project.name}</p>
                {(m.aiExplanation ?? m.explanation) && (
                  <p className="max-w-[65ch] text-sm text-ink-2">
                    {m.aiExplanation && (
                      <Sparkles aria-hidden className="mr-1.5 inline size-3.5 align-[-2px]" />
                    )}
                    {m.aiExplanation ?? m.explanation}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/tasks" className={buttonVariants({ size: 'lg' })}>
            {t('seeAll')}
            <ArrowRight aria-hidden />
          </Link>
          <Link href="/workspace" className={buttonVariants({ variant: 'ghost', size: 'lg' })}>
            {t('toWorkspace')}
          </Link>
        </div>
        <p className="text-sm text-muted-foreground">
          {t.rich('editLater', {
            link: (c) => (
              <Link href="/workspace/profile" className="underline underline-offset-4">
                {c}
              </Link>
            ),
          })}
        </p>
      </main>
    );
  }

  const [mine, sdgs, me] = await Promise.all([
    s.contributors.getMine(actor),
    s.sdgs.list(ANONYMOUS),
    s.identity.getMe(actor),
  ]);
  const p = mine.profile;
  return (
    <main className="max-w-3xl space-y-10">
      <header className="animate-rise flex items-start gap-5">
        <Dit mood="happy" className="size-14 shrink-0" />
        <div className="space-y-2">
          <h1 className="text-2xl font-medium tracking-[-0.02em] sm:text-3xl">{t('title')}</h1>
          <p className="text-muted-foreground">{t('lede')}</p>
        </div>
      </header>
      <Setup
        start={{
          handle: p?.handle ?? suggestHandle(me.profile?.displayName ?? me.name ?? null, me.email ?? null),
          skills: p?.skills ?? [],
          interests: p?.interests ?? [],
          sdgInterests: p?.sdgInterests ?? [],
          experience: p?.experience ?? null,
        }}
        skills={mine.skills.map((k) => ({ slug: k.slug, name: k.name }))}
        sdgs={sdgs.map((g) => ({ id: g.id, title: g.title }))}
      />
    </main>
  );
}
