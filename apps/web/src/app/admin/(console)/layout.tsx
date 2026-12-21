import {
  ArrowUpRight,
  BadgeCheck,
  BookOpen,
  Bot,
  Building2,
  ClipboardCheck,
  Flag,
  LayoutGrid,
  LogOut,
  ScrollText,
  ServerCog,
  ShieldCheck,
  Timer,
  UsersRound,
} from 'lucide-react';
import { notFound, redirect } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Wordmark } from '@/components/brand/wordmark';
import { PageTransition } from '@/components/page-transition';
import { ADMIN_NAMESPACES, pickClientMessages } from '@/i18n/client-namespaces';
import { currentActor } from '@/server/actor';
import { signOut } from '@/server/auth';
import { getContainer } from '@/server/container';
import { JumpMenu, MobileNav } from './chrome';
import { AdminNav } from './nav';
import { queueCounts } from './overview';
import { PRIVATE } from '@/lib/seo';

export const metadata = PRIVATE;

export const dynamic = 'force-dynamic';

/**
 * The admin console's own shell: sidebar, top bar with section jump and account. Only platform admins and
 * moderators get past it; everyone else gets a 404. Services still enforce RBAC and step-up per action.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const actor = await currentActor();
  if (actor.kind !== 'user') redirect('/admin/signin');
  if (actor.platformRoles.length === 0) notFound();
  const t = await getTranslations('AdminShell');
  const me = await getContainer().services.identity.getMe(actor);
  const name = me.name?.trim() || t(`role.${actor.platformRoles[0]!}`);
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  const site = process.env.APP_URL ?? '/';
  const counts = (await queueCounts()) ?? {};

  const groups = [
    { items: [{ href: '/admin', label: t('dashboard'), icon: <LayoutGrid aria-hidden />, exact: true }] },
    {
      title: t('groupReview'),
      items: [
        {
          href: '/admin/admissions',
          label: t('admissions'),
          icon: <ClipboardCheck aria-hidden />,
          count: counts.admissions,
        },
        {
          href: '/admin/verifications',
          label: t('verifications'),
          icon: <Building2 aria-hidden />,
          count: counts.verifications,
        },
        { href: '/admin/milestones', label: t('milestones'), icon: <Flag aria-hidden /> },
        { href: '/admin/owners', label: t('owners'), icon: <UsersRound aria-hidden /> },
        { href: '/admin/recognition', label: t('recognition'), icon: <BadgeCheck aria-hidden /> },
        { href: '/admin/stuck', label: t('stuck'), icon: <Timer aria-hidden /> },
      ],
    },
    {
      title: t('groupSafety'),
      items: [
        {
          href: '/admin/moderation',
          label: t('moderation'),
          icon: <Flag aria-hidden />,
          count: counts.moderation,
        },
        {
          href: '/admin/privacy',
          label: t('privacy'),
          icon: <ShieldCheck aria-hidden />,
          count: counts.privacy,
        },
      ],
    },
    {
      title: t('groupOps'),
      items: [
        { href: '/admin/agents', label: t('agents'), icon: <Bot aria-hidden /> },
        { href: '/admin/playbook', label: t('playbook'), icon: <BookOpen aria-hidden /> },
        { href: '/admin/jobs', label: t('jobs'), icon: <ServerCog aria-hidden />, count: counts.jobs },
        { href: '/admin/audit', label: t('audit'), icon: <ScrollText aria-hidden /> },
      ],
    },
  ];
  const nav = <AdminNav groups={groups} label={t('nav')} />;
  // Who is signed in, sign out, and the way back to the main site: the foot of the sidebar and of the small-screen menu.
  const foot = (
    <div className="space-y-1">
      <div className="flex items-center gap-2.5 px-3 py-2">
        <span
          aria-hidden
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-paper-3 text-xs font-medium text-ink-2"
        >
          {initials}
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-sm">{name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {actor.platformRoles.map((r) => t(`role.${r}`)).join(', ')}
          </span>
        </span>
        <form
          action={async () => {
            'use server';
            await signOut({ redirectTo: '/admin/signin' });
          }}
        >
          <button
            type="submit"
            aria-label={t('signOut')}
            title={t('signOut')}
            className="inline-flex size-8 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <LogOut aria-hidden className="size-4" />
          </button>
        </form>
      </div>
      <a
        href={site}
        className="flex items-center gap-2.5 rounded-control px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowUpRight aria-hidden className="size-4" />
        {t('site')}
      </a>
    </div>
  );

  return (
    // The console's client components need its own messages too; the rest of the site never downloads them.
    <NextIntlClientProvider messages={pickClientMessages(await getMessages(), ADMIN_NAMESPACES)}>
      <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="sticky top-0 hidden h-dvh flex-col border-r border-sidebar-border bg-surface lg:flex">
          <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-5">
            <Wordmark animated className="h-3 w-auto text-foreground" />
            <span className="text-sm text-muted-foreground">{t('console')}</span>
          </div>
          <div className="flex-1 overflow-y-auto px-2 py-4">{nav}</div>
          <div className="border-t border-sidebar-border p-2">{foot}</div>
        </aside>

        <div className="flex min-h-dvh min-w-0 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-background px-4 sm:px-6 lg:px-8">
            <MobileNav label={t('menu')}>
              {nav}
              <div className="mt-4 border-t border-sidebar-border pt-2">{foot}</div>
            </MobileNav>
            <Wordmark className="h-3 w-auto shrink-0 text-foreground lg:hidden max-sm:hidden" />
            <div className="min-w-0 flex-1">
              <JumpMenu
                items={groups.flatMap((g) =>
                  g.items.map((i) => ({ href: i.href, label: i.label, group: g.title ?? '' })),
                )}
                labels={{
                  jump: t('jump'),
                  placeholder: t('jumpPlaceholder'),
                  empty: t('jumpEmpty'),
                  close: t('jumpClose'),
                }}
              />
            </div>
          </header>
          <div id="main" tabIndex={-1} className="flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8">
            <div className="mx-auto max-w-[84rem]">
              <PageTransition>{children}</PageTransition>
            </div>
          </div>
          {/* useAdminAction writes here after a decision: the row it acted on usually leaves the page. */}
          <p
            id="admin-status"
            role="status"
            className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-control border border-border bg-card px-4 py-2 text-sm empty:hidden"
          />
        </div>
      </div>
    </NextIntlClientProvider>
  );
}
