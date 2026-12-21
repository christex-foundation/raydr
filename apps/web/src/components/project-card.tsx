import { Activity, ArrowUpRight, Images, MessageSquare } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Dit } from './brand/dit';
import { MorsePattern } from './brand/morse-pattern';
import { Readiness } from './readiness';
import { SdgTile } from './sdg-tile';

export type Contributors = {
  people: (
    | { source: 'pipeline'; handle: string; image: string | null }
    | { source: 'github'; login: string; githubId: string }
  )[];
  others: number;
};

type Card = {
  slug: string;
  name: string;
  summary: string | null;
  category: string | null;
  /** Plans to apply to the DPG Registry: only then does the card talk about a score. */
  dpg: boolean;
  sdgs: { id: number; code: string; title: string }[];
  assessment: { readiness: number; metCount: number } | null;
  showcase?: { count: number; cover: { id: string; kind: string } | null };
  /** Discussion size; the conversation itself lives on the project page. */
  comments?: number;
  /** What help the owner asked for (#95); empty when not asking. */
  supportNeeds?: string[];
};

/** Momentum lines, worded by the page (Explore) so their messages stay on the server. */
export type Pulse = { accepted?: string; active?: string };

/** A compact, non-interactive avatar row: the whole card is already the link. */
function Faces({ people, others }: Contributors) {
  const shown = people.slice(0, 4);
  const extra = others + people.length - shown.length;
  const dot = 'flex size-6 items-center justify-center overflow-hidden rounded-full ring-2 ring-card';
  return (
    <span aria-hidden className="flex -space-x-2">
      {shown.map((p, i) => {
        const src =
          p.source === 'github' ? `https://avatars.githubusercontent.com/u/${p.githubId}?s=48&v=4` : p.image;
        const name = p.source === 'github' ? p.login : p.handle;
        return (
          <span
            key={name}
            style={{ zIndex: shown.length - i }}
            className={`${dot} relative ${src ? 'bg-rule' : 'bg-paper-3'}`}
          >
            {src ? (
              // eslint-disable-next-line @next/next/no-img-element -- 24px avatar from GitHub or the sign-in provider
              <img
                src={src}
                alt=""
                width={24}
                height={24}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="size-full object-cover"
              />
            ) : (
              <Dit crop="face" animate={false} className="size-[78%] translate-y-[4%]" />
            )}
          </span>
        );
      })}
      {extra > 0 && (
        <span className={`${dot} relative bg-paper-3 text-[10px] text-muted-foreground tabular-nums`}>
          +{extra}
        </span>
      )}
    </span>
  );
}

/** A stable pattern per project, so a card without screenshots still looks like itself. */
const seedOf = (slug: string) => [...slug].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);

/** `pulse` adds when the project was accepted and its recent work (Explore, where people compare momentum). */
export function ProjectCard({
  p,
  contributors,
  pulse,
}: {
  p: Card;
  contributors?: Contributors;
  pulse?: Pulse;
}) {
  const t = useTranslations('Public');
  const active = pulse?.active;
  const total = contributors ? contributors.people.length + contributors.others : 0;
  const cover = p.showcase?.cover;
  return (
    <article
      data-spotlight
      className="card-fx group relative flex h-full flex-col overflow-hidden rounded-card border border-border bg-card hover:border-field"
    >
      <div aria-hidden className="relative aspect-[16/7] overflow-hidden border-b border-border bg-paper">
        {/* The project's own Morse is always underneath: it stands in when there are no screenshots, and while a
            cover loads on a slow connection or fails to, so a card is never an empty box. */}
        <MorsePattern
          dit={false}
          cover
          late={!!cover}
          seed={seedOf(p.slug)}
          cols={16}
          rows={7}
          className="size-full"
        />
        {cover && (
          // eslint-disable-next-line @next/next/no-img-element -- re-encoded and sized by our own route
          <img
            src={`/api/v1/public/media/${cover.id}?size=thumb`}
            alt=""
            loading="lazy"
            decoding="async"
            className={`absolute inset-0 h-full w-full transition-transform duration-700 ease-(--ease-out) group-hover:scale-[1.03] ${
              cover.kind === 'MOBILE' ? 'bg-paper object-contain py-3' : 'object-cover object-top'
            }`}
          />
        )}
        {cover && (
          <span className="absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-control bg-scrim/80 px-2 py-1 text-xs text-paper">
            <Images className="size-3.5" />
            {t('images', { n: p.showcase!.count })}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-start justify-between gap-4">
          <h3 className="text-base leading-snug font-medium">
            {/* The whole card is the link target; the heading carries the accessible name. */}
            <Link href={`/projects/${p.slug}`} className="after:absolute after:inset-0 after:rounded-card">
              {p.name}
            </Link>
          </h3>
          <ArrowUpRight
            aria-hidden
            className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-[transform,color] duration-(--dur-short) group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-signal-text"
          />
        </div>
        {(p.category || pulse?.accepted) && (
          <p className="mt-1.5 text-xs text-muted-foreground">
            {[p.category && t(`categories.${p.category}`), pulse?.accepted].filter(Boolean).join(', ')}
          </p>
        )}
        {p.summary && <p className="mt-3 line-clamp-2 text-sm text-ink-2">{p.summary}</p>}
        {!!p.supportNeeds?.length && (
          <p className="mt-3 text-sm font-medium text-foreground">
            {t('supportCard', { kinds: p.supportNeeds.map((k) => t(`supportKinds.${k}`)).join(', ') })}
          </p>
        )}
        <div className="mt-auto pt-5">
          {!p.dpg ? null : p.assessment ? (
            <Readiness compact {...p.assessment} />
          ) : (
            <p className="text-sm text-muted-foreground">{t('notAssessed')}</p>
          )}
        </div>
      </div>
      {(p.sdgs.length > 0 || total > 0 || !!active || !!p.comments) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border px-5 py-3 text-xs text-muted-foreground">
          {p.sdgs.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label={t('sdgs')}>
              {p.sdgs.map((s) => (
                <li key={s.id}>
                  <SdgTile id={s.id} title={s.title} size="sm" />
                </li>
              ))}
            </ul>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1">
            {contributors && total > 0 && (
              <p className="flex items-center gap-2">
                <Faces {...contributors} />
                {t('contributorsCount', { count: total })}
              </p>
            )}
            {active && (
              <p className="flex items-center gap-1.5 text-foreground tabular-nums">
                <Activity aria-hidden className="size-3.5 text-signal-text" />
                {active}
              </p>
            )}
            {!!p.comments && (
              <p className="flex items-center gap-1.5 tabular-nums">
                <MessageSquare aria-hidden className="size-3.5" />
                {t('commentsCount', { count: p.comments })}
              </p>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
