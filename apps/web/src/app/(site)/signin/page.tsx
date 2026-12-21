import { MailCheck } from 'lucide-react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { MARKS, signInProviders } from '@/components/brand/provider-marks';
import { MorsePattern } from '@/components/brand/morse-pattern';
import { SubmitButton } from '@/components/submit-button';
import { Button } from '@/components/ui/button';
import { currentActor } from '@/server/actor';
import { signIn } from '@/server/auth';
import { getContainer } from '@/server/container';
import { PRIVATE, staticMeta } from '@/lib/seo';

// Sign-in has a name in the tab but stays out of search results.
export const generateMetadata = async () => ({ ...(await staticMeta('signin', '/signin')), ...PRIVATE });

export const dynamic = 'force-dynamic';

// Only same-site paths: never redirect to another origin after sign-in.
const safe = (u?: string) => (u && u.startsWith('/') && !u.startsWith('//') ? u : '/workspace');

export default async function SignIn({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string; sent?: string; error?: string }>;
}) {
  const { callbackUrl, sent, error } = await searchParams;
  const redirectTo = safe(callbackUrl);
  if ((await currentActor()).kind === 'user') redirect(redirectTo);
  const t = await getTranslations('SignIn');
  // Coming from an invitation: only the invited address can accept it, so say which one and fill it in.
  const invited = /^\/invitations\/([^/?]+)/.exec(redirectTo)?.[1];
  const inv = invited
    ? await getContainer()
        .services.invitations.preview(invited)
        .catch(() => null)
    : null;
  const providers = signInProviders(t);
  const Title = sent ? 'p' : 'h1';
  const link = (href: string) => (c: React.ReactNode) => (
    <Link href={href} className="underline hover:text-foreground">
      {c}
    </Link>
  );

  return (
    <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-16">
      <div className="animate-rise grid overflow-hidden rounded-card border border-border lg:grid-cols-[minmax(0,1fr)_27rem]">
        <div className="night relative hidden flex-col bg-background p-10 text-foreground lg:flex xl:p-12">
          {/* One h1 per state: on large screens the form's own title is hidden, and the sent state titles itself. */}
          <Title className="max-w-[14ch] text-4xl leading-[1.1] font-medium">{t('title')}</Title>
          <p className="mt-5 max-w-[40ch] text-lg text-ink-2">{t('lede')}</p>
          <ol className="mt-10 divide-y divide-border border-y border-border">
            {(['register', 'tasks', 'fund'] as const).map((k, i) => (
              <li key={k} className="grid grid-cols-[2.25rem_minmax(0,1fr)] py-3.5">
                <span data-num aria-hidden className="font-display text-sm text-signal-text">
                  {String(i + 1).padStart(2, '0')}
                </span>
                {t(`perks.${k}`)}
              </li>
            ))}
          </ol>
          <MorsePattern
            dit={false}
            cover
            seed={23}
            cols={24}
            rows={4}
            density={0.5}
            className="mt-auto h-20 w-full pt-10 opacity-70"
          />
        </div>

        <div className="flex flex-col justify-center bg-card p-7 sm:p-10">
          {sent ? (
            <div role="status" className="text-center">
              <span className="mx-auto inline-flex size-14 items-center justify-center rounded-card bg-primary/15 text-signal-text">
                <MailCheck aria-hidden className="size-7" />
              </span>
              <h1 className="mt-6 text-2xl font-medium">{t('sentTitle')}</h1>
              <p className="mt-3 text-muted-foreground">{t('sent')}</p>
              <Link
                href={`/signin${callbackUrl ? `?callbackUrl=${encodeURIComponent(redirectTo)}` : ''}`}
                className="mt-8 inline-block text-sm text-muted-foreground underline hover:text-foreground"
              >
                {t('another')}
              </Link>
            </div>
          ) : (
            <>
              {inv && (
                <p className="mb-5 rounded-card border border-primary/25 bg-primary/[0.04] px-3.5 py-2.5 text-sm">
                  {t('invited', { name: inv.name, email: inv.email })}
                </p>
              )}
              <h1 className="text-2xl font-medium lg:hidden">{t('title')}</h1>
              <p className="mt-2 text-sm text-muted-foreground lg:mt-0">{t('newHere')}</p>
              {error && (
                <p
                  role="alert"
                  className="mt-5 rounded-card border border-destructive/30 bg-destructive/[0.08] px-3.5 py-2.5 text-sm text-destructive"
                >
                  {/* Accounts never merge by email, so say how to get back in rather than "failed". */}
                  {t(error === 'OAuthAccountNotLinked' ? 'errorNotLinked' : 'error')}
                </p>
              )}
              {providers.length > 0 && (
                <div className="mt-6 space-y-2.5">
                  {providers.map((p) => (
                    <form
                      key={p.id}
                      action={async () => {
                        'use server';
                        await signIn(p.id, { redirectTo });
                      }}
                    >
                      <SubmitButton
                        variant="outline"
                        size="lg"
                        className="h-11 w-full gap-2.5"
                        pendingLabel={t('working')}
                      >
                        {MARKS[p.id]}
                        {p.label}
                      </SubmitButton>
                    </form>
                  ))}
                </div>
              )}
              {providers.length > 0 && (
                <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground" aria-hidden>
                  <span className="h-px flex-1 bg-border" />
                  {t('or')}
                  <span className="h-px flex-1 bg-border" />
                </div>
              )}
              <form
                className={`space-y-3 ${providers.length ? '' : 'mt-6'}`}
                action={async (fd: FormData) => {
                  'use server';
                  await signIn('email', { email: String(fd.get('email') ?? ''), redirectTo });
                }}
              >
                <label htmlFor="email" className="block text-sm font-medium">
                  {t('email')}
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  defaultValue={inv?.email}
                  placeholder="you@example.org"
                  className="field h-11 w-full"
                />
                <SubmitButton size="lg" className="h-11 w-full" pendingLabel={t('working')}>
                  {t('sendLink')}
                </SubmitButton>
              </form>
              <p className="mt-6 text-xs leading-5 text-muted-foreground">
                {t.rich('terms', { terms: link('/terms'), guidelines: link('/guidelines') })}{' '}
                {t.rich('privacy', { privacy: link('/privacy') })}
              </p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
