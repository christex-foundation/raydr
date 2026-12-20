import { ANONYMOUS, avatarKey } from '@pipeline/domain';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ShareLink } from '@/components/share-link';
import { requireUser } from '@/server/actor';
import { getContainer } from '@/server/container';
import { AvatarUpload } from './avatar-upload';
import { Claim, Contributions, MyWork, ProfileForm } from './forms';

export default async function ProfilePage() {
  const actor = await requireUser('/workspace/profile');
  const t = await getTranslations('Profile');
  const format = await getFormatter();
  const s = getContainer().services;
  const [mine, sdgs, me] = await Promise.all([
    s.contributors.getMine(actor),
    s.sdgs.list(ANONYMOUS),
    s.identity.getMe(actor),
  ]);
  const uploaded = !!avatarKey(me.profile?.avatarUrl);
  const avatar = uploaded ? me.profile!.avatarUrl : (me.image ?? null);
  const titles = Object.fromEntries(mine.tasks.map((x) => [x.id, x]));
  const work = (
    <MyWork
      assignments={mine.assignments.map((a) => ({
        id: a.id,
        status: a.status,
        taskId: a.taskId,
        title: titles[a.taskId]?.title ?? '',
        project: titles[a.taskId]?.project.name ?? '',
        taskState: titles[a.taskId]?.state ?? '',
        prs: titles[a.taskId]?.githubPrNumbers.length ?? 0,
        checkIn: mine.checkInDue.includes(a.id),
        asked: a.extensionWeeks,
        until:
          a.extendedUntil && a.extendedUntil > new Date()
            ? format.dateTime(a.extendedUntil, { day: 'numeric', month: 'long' })
            : null,
      }))}
    />
  );
  // Tasks in hand are what to do next: they lead. With none, the page is about the profile itself.
  const busy = mine.assignments.length > 0;
  return (
    <main className="space-y-12">
      <header className="max-w-3xl space-y-2">
        <h1 className="text-2xl font-semibold sm:text-3xl">{t('title')}</h1>
        <p className="text-muted-foreground">{t('help')}</p>
      </header>
      <Claim githubLinked={mine.githubLinked} claimable={mine.claimable} />
      {busy && <div className="max-w-3xl">{work}</div>}
      <ProfileForm
        identity={{ displayName: me.profile?.displayName ?? me.name ?? '', bio: me.profile?.bio ?? '' }}
        profile={
          mine.profile && {
            ...mine.profile,
            portfolioLinks: mine.profile.portfolioLinks as { label: string; url: string }[],
          }
        }
        skills={mine.skills.map((k) => ({ slug: k.slug, name: k.name }))}
        sdgs={sdgs.map((g) => ({ id: g.id, title: g.title }))}
        avatar={avatar}
        photo={<AvatarUpload src={avatar} uploaded={uploaded} />}
        share={
          mine.profile && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-4">
                <ShareLink path={`/contributors/${mine.profile.handle}`} title={mine.profile.handle} />
                <a
                  href={`/contributors/${mine.profile.handle}`}
                  className="text-sm underline decoration-signal decoration-2 underline-offset-4 hover:decoration-current"
                >
                  {t('viewPublic')}
                </a>
              </div>
              <p className="text-sm text-muted-foreground">{t('shareHelp')}</p>
            </div>
          )
        }
      />
      <div className="grid max-w-6xl gap-12 border-t border-border pt-12 lg:grid-cols-2">
        {!busy && work}
        <Contributions
          items={mine.contributions.map((c) => ({
            id: c.id,
            title: c.title,
            type: c.type,
            status: c.status,
            project: c.project.name,
            openCorrection: c.corrections.some((x) => x.status === 'OPEN'),
          }))}
        />
      </div>
    </main>
  );
}
