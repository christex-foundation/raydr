import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Avatar } from '@/components/avatar';
import { EmptyState } from '@/components/empty-state';
import { Report } from '@/components/report';
import { buttonVariants } from '@/components/ui/button';
import { currentActor } from '@/server/actor';
import { getContainer } from '@/server/container';
import { CommentComposer } from './comment-composer';
import { RemoveComment } from './remove-comment';

/** Comments and feedback on a public project page (PRD v2 FR 16-18): rendered on the server, two small islands. */
export async function Discussion({ slug }: { slug: string }) {
  const actor = await currentActor();
  const { comments, viewer } = await getContainer().services.comments.list(slug, actor);
  const t = await getTranslations('Discussion');
  const format = await getFormatter();
  const gate = (text: string, cta: string, href: string) => (
    <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-3 rounded-card border border-border bg-background px-4 py-3 sm:grid-cols-[auto_1fr_auto]">
      <Avatar size={36} />
      <p className="text-sm text-muted-foreground">{text}</p>
      <Link
        href={href}
        className={`${buttonVariants({ variant: 'outline', size: 'sm' })} col-span-2 justify-self-start sm:col-span-1`}
      >
        {cta}
      </Link>
    </div>
  );
  return (
    <section id="discussion" aria-labelledby="discussion-h" className="scroll-mt-24 space-y-5">
      <div className="space-y-1">
        <h2 id="discussion-h" className="flex items-baseline gap-2 text-lg font-semibold">
          {t('title')}
          {comments.length > 0 && (
            <span className="text-sm font-normal text-muted-foreground tabular-nums">
              {t('count', { count: comments.length })}
            </span>
          )}
        </h2>
        <p className="max-w-[70ch] text-sm text-muted-foreground">{t('intro')}</p>
      </div>

      {viewer === 'ready' ? (
        <CommentComposer
          slug={slug}
          labels={{
            label: t('label'),
            placeholder: t('placeholder'),
            hint: t('hint'),
            left: t('left'),
            post: t('post'),
            posting: t('posting'),
          }}
        />
      ) : viewer === 'needsProfile' ? (
        gate(t('needsProfile'), t('setUpProfile'), '/workspace/profile')
      ) : (
        gate(
          t('signInText'),
          t('signIn'),
          `/signin?callbackUrl=${encodeURIComponent(`/projects/${slug}#discussion`)}`,
        )
      )}

      {comments.length === 0 ? (
        <EmptyState size="sm" seed={63} mood="happy" title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ol className="divide-y divide-border">
          {comments.map((c) => (
            <li key={c.id} id={`comment-${c.id}`} className="flex gap-3 py-5 first:pt-1 last:pb-0">
              <Avatar src={c.author.avatar} size={36} />
              <article
                className="min-w-0 flex-1"
                aria-label={t('by', { name: c.author.name ?? `@${c.author.handle}` })}
              >
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <Link href={`/contributors/${c.author.handle}`} className="font-medium hover:underline">
                    {c.author.name ?? `@${c.author.handle}`}
                  </Link>
                  {c.author.name && <span className="text-muted-foreground">@{c.author.handle}</span>}
                  {c.author.team && (
                    <span className="rounded-full border border-field bg-paper-3 px-1.5 text-xs leading-4 text-ink-2">
                      {t('team')}
                    </span>
                  )}
                  {c.mine && (
                    <span className="rounded-full border border-primary/30 bg-primary/10 px-1.5 text-xs leading-4 text-signal-text">
                      {t('you')}
                    </span>
                  )}
                  <span className="whitespace-nowrap text-muted-foreground">
                    <time
                      dateTime={c.createdAt.toISOString()}
                      title={format.dateTime(c.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}
                    >
                      {format.relativeTime(c.createdAt)}
                    </time>
                  </span>
                </p>
                <p className="mt-1.5 max-w-[68ch] text-[15px] leading-relaxed break-words whitespace-pre-line text-pretty">
                  {c.body}
                </p>
                {(c.canRemove || !c.mine) && (
                  <div className="mt-2 flex flex-wrap items-start gap-x-4 gap-y-2 text-xs [&_summary]:list-none [&_summary::-webkit-details-marker]:hidden">
                    {c.canRemove && (
                      <RemoveComment
                        id={c.id}
                        labels={{
                          remove: c.mine ? t('delete') : t('remove'),
                          confirm: c.mine ? t('confirmDelete') : t('confirmRemove'),
                          yes: c.mine ? t('yesDelete') : t('yesRemove'),
                          cancel: t('cancel'),
                        }}
                      />
                    )}
                    {!c.mine && <Report targetType="COMMENT" targetId={c.id} />}
                  </div>
                )}
              </article>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
