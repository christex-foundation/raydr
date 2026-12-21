import {
  BellRing,
  Bookmark,
  Building2,
  FolderGit2,
  Inbox,
  LayoutGrid,
  Menu,
  Plus,
  Settings,
  UserRound,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Wordmark } from '@/components/brand/wordmark';
import { PageTransition } from '@/components/page-transition';
import { Toaster } from '@/components/ui/sonner';
import { MenuDisclosure } from '@/components/menu-disclosure';
import { SideNav, SideNavCurrent } from '@/components/side-nav';
import { projectHref } from '@/lib/project-href';
import { currentActor } from '@/server/actor';
import { getContainer } from '@/server/container';

/**
 * The signed-in app's frame: a full-height sidebar (your projects, organizations and account) and a slim top bar
 * (where you are, the public site, your inbox). Workspace, inbox and settings share it, so moving between them never
 * loses your place. `from` is where to come back to after signing in.
 */
export async function WorkspaceShell({
  children,
  from = '/workspace',
}: {
  children: ReactNode;
  from?: string;
}) {
  const actor = await currentActor();
  if (actor.kind !== 'user') redirect(`/signin?callbackUrl=${encodeURIComponent(from)}`);
  const t = await getTranslations('Workspace');
  const tn = await getTranslations('Nav');
  const s = getContainer().services;
  const [mine, orgs, unread] = await Promise.all([
    s.projects.listMine(actor),
    s.organizations.listMine(actor),
    s.notifications.unreadCount(actor),
  ]);
  const projects = mine.flatMap((p) => {
    const href = projectHref(p);
    return href ? [{ href, name: p.name }] : [];
  });
  const groups = [
    {
      items: [
        { href: '/workspace', label: t('overview'), icon: <LayoutGrid aria-hidden />, exact: true },
        { href: '/inbox', label: tn('inbox'), icon: <Inbox aria-hidden /> },
        { href: '/workspace/profile', label: t('profile'), icon: <UserRound aria-hidden />, tour: 'profile' },
        { href: '/workspace/following', label: t('following'), icon: <Bookmark aria-hidden /> },
      ],
    },
    ...(projects.length
      ? [
          {
            title: t('projects'),
            items: projects.map((p) => ({
              href: p.href,
              label: p.name,
              icon: <FolderGit2 aria-hidden />,
            })),
          },
        ]
      : []),
    ...(orgs.length
      ? [
          {
            title: t('orgs'),
            items: orgs.map((m) => ({
              href: `/workspace/orgs/${m.org.id}`,
              label: m.org.name,
              icon: <Building2 aria-hidden />,
            })),
          },
        ]
      : []),
  ];
  // Pinned to the foot of the sidebar: the account itself, which you visit rarely.
  const account = [
    {
      items: [
        { href: '/account', label: t('settings'), icon: <Settings aria-hidden />, exact: true },
        { href: '/account/notifications', label: t('notifications'), icon: <BellRing aria-hidden /> },
      ],
    },
  ];
  const register = (
    <Link
      href="/workspace/projects/new"
      className="mx-3 mt-5 flex min-h-11 items-center gap-2 rounded-control border border-dashed border-field px-3 text-sm text-muted-foreground transition-colors duration-(--dur-micro) hover:border-ink-3 hover:text-foreground"
    >
      <Plus aria-hidden className="size-4" />
      {t('newProject')}
    </Link>
  );
  const count = unread > 99 ? '99+' : String(unread);
  const inboxLabel = unread > 0 ? `${tn('inbox')}, ${count} ${tn('unread')}` : tn('inbox');
  const navGroups = (
    <>
      <div className="px-3">
        <SideNav groups={groups} />
      </div>
      {register}
    </>
  );
  return (
    <div className="grid min-h-dvh flex-1 grid-cols-[minmax(0,1fr)] lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside
        aria-label={t('nav')}
        className="sticky top-0 hidden h-dvh flex-col border-r border-border bg-card lg:flex"
      >
        <div className="flex h-16 shrink-0 items-center border-b border-border px-6">
          <Link
            href="/"
            className="text-foreground transition-opacity duration-(--dur-micro) hover:opacity-75"
          >
            <Wordmark animated className="h-4 w-auto" />
          </Link>
        </div>
        <nav aria-label={t('nav')} className="flex-1 overflow-y-auto py-5">
          {navGroups}
        </nav>
        <div className="shrink-0 border-t border-border px-3 py-4">
          <SideNav groups={account} />
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-40 flex h-16 shrink-0 items-center gap-4 border-b border-border bg-background/92 px-5 backdrop-blur-md sm:px-8">
          {/* Phones: the logo leads back to the workspace, and the bar says where you are. */}
          <Link href="/workspace" className="flex min-h-11 shrink-0 items-center text-foreground lg:hidden">
            <Wordmark animated className="h-3.5 w-auto" />
          </Link>
          <p className="min-w-0 truncate border-l border-border pl-4 text-sm font-semibold lg:border-0 lg:pl-0">
            <SideNavCurrent groups={[...groups, ...account]} fallback={t('nav')} />
          </p>
          <nav aria-label={tn('main')} className="ml-auto hidden items-center gap-1 text-sm sm:flex">
            {(
              [
                ['/explore', tn('explore')],
                ['/tasks', tn('tasks')],
              ] as const
            ).map(([href, label]) => (
              <Link
                key={href}
                href={href}
                className="inline-flex min-h-11 items-center rounded-control px-3 text-muted-foreground transition-colors duration-(--dur-micro) hover:text-foreground"
              >
                {label}
              </Link>
            ))}
          </nav>
          <Link
            href="/inbox"
            aria-label={inboxLabel}
            title={tn('inbox')}
            className="relative ml-auto flex size-11 items-center justify-center rounded-control text-muted-foreground transition-colors duration-(--dur-micro) hover:bg-accent hover:text-foreground sm:ml-0"
          >
            <Inbox aria-hidden className="size-5" />
            {unread > 0 && (
              <span
                aria-hidden
                className="absolute top-1 right-0.5 min-w-5 rounded-full bg-primary px-1.5 text-center text-xs leading-5 font-semibold text-primary-foreground ring-2 ring-background"
                data-num
              >
                {count}
              </span>
            )}
          </Link>
          {/* Small screens: the sidebar opens from the top bar, and still opens without JavaScript. */}
          <MenuDisclosure
            summaryId="workspace-menu"
            className="group relative lg:hidden"
            summaryClassName="flex size-11 items-center justify-center rounded-control border border-field group-open:border-ink-3"
            summary={
              <>
                <Menu aria-hidden className="size-5 group-open:hidden" />
                <X aria-hidden className="hidden size-5 group-open:block" />
                <span className="sr-only">{tn('menu')}</span>
              </>
            }
          >
            <div className="absolute right-0 z-50 mt-2 max-h-[calc(100dvh-5rem)] w-[min(18rem,calc(100vw-2.5rem))] overflow-y-auto rounded-card border border-field bg-popover py-3">
              {navGroups}
              <div className="mt-4 border-t border-border px-3 pt-3">
                <SideNav groups={account} />
              </div>
              <div className="mt-3 flex gap-1 border-t border-border px-3 pt-3 text-sm sm:hidden">
                <Link
                  href="/explore"
                  className="flex min-h-11 items-center rounded-control px-3 hover:bg-accent"
                >
                  {tn('explore')}
                </Link>
                <Link
                  href="/tasks"
                  className="flex min-h-11 items-center rounded-control px-3 hover:bg-accent"
                >
                  {tn('tasks')}
                </Link>
              </div>
            </div>
          </MenuDisclosure>
        </header>
        <div id="main" className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 sm:px-8 lg:px-10 lg:py-10">
          <PageTransition>{children}</PageTransition>
        </div>
      </div>
      <Toaster />
    </div>
  );
}
