/**
 * Raydr's one email layout. Every email is a short letter: a heading that says what happened, a few lines of
 * why it matters, one action, and a footer saying why it arrived. Built with tables and inline styles because
 * that is what Outlook, Gmail and Apple Mail all render the same way. N7 at night: a cotton letter on an indigo card,
 * over the midnight of the site's indigo bands, with one marigold action. Email clients rarely load web fonts, so
 * each face names its nearest system stand-in.
 * Every string passed in is escaped here, so names, titles and reviewer notes can never inject markup.
 */
export type DitMood = 'idle' | 'happy' | 'concerned';

export type EmailContent = {
  /** Inbox preview line, shown after the subject. */
  preheader: string;
  heading: string;
  paragraphs?: string[];
  /** Someone else's words (a reviewer's reason, a moderator's note), set apart and attributed. */
  quote?: { label: string; text: string };
  /** Short facts, label then value. */
  facts?: [string, string][];
  /** A list of linked items (digests). */
  items?: { title: string; url: string }[];
  /** More linked lists under their own small heading, after `items` (e.g. news from followed companies). */
  sections?: { heading: string; items: { title: string; url: string }[] }[];
  action?: { label: string; url: string };
  /** Show the action's address as text too: for sign-in and invitation links that must work when copied. */
  showLink?: boolean;
  /** Small print under the action: expiry, "ignore if this wasn't you". */
  note?: string;
  mood?: DitMood;
  footer: { reason: string; manageUrl?: string; unsubscribeUrl?: string };
};

// tokens.css in hex (email clients do not read oklch): midnight band, indigo paper, cotton ink, marigold signal.
const C = {
  page: '#0c122f',
  card: '#17204a',
  sunken: '#12193b',
  border: '#3a456d',
  text: '#f2ece0',
  body: '#d4cdbf',
  muted: '#b6bdd0',
  signal: '#ffa41b',
  ink: '#17204a',
};
const FONT = `'Hanken Grotesk',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif`;
const MONO = `'Martian Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace`;

/**
 * Gmail on iPhone ignores `color-scheme` and, in dark mode, flips every colour it finds: a dark email comes out
 * light. These rules undo that, and only in Gmail (`u + .body` matches nothing anywhere else):
 * - backgrounds painted as gradients are left alone, so the page, card and button keep their colour (`!important`
 *   because the inline `background` shorthand would otherwise clear the gradient);
 * - light text sits in a screen + difference pair, and the button's dark label in a multiply + difference pair,
 *   which give the same result whether or not Gmail flipped the colours inside.
 * Gmail flips border colours too and a border cannot be a gradient, so every line and outline is drawn as a
 * background: a 1px strip for rules, a 1px-padded cell behind the card and the quote. The wordmark is an image for
 * the same reason: coloured text comes back from the blend pair with its hue reversed (marigold turns blue).
 * They live in the style block, not inline: a client that drops the block (Gmail with a non-Google account) then
 * gets none of them and falls back to a fully flipped, still readable email, never dark text on a kept dark background.
 */
const GMAIL = `u + .body .bp{background-image:linear-gradient(${C.page},${C.page})!important}u + .body .bc{background-image:linear-gradient(${C.card},${C.card})!important}u + .body .bs{background-image:linear-gradient(${C.sunken},${C.sunken})!important}u + .body .bm{background-image:linear-gradient(${C.signal},${C.signal})!important}u + .body .bb{background-image:linear-gradient(${C.border},${C.border})!important}u + .body .gs{background:#000;mix-blend-mode:screen}u + .body .gd{background:#000;mix-blend-mode:difference}u + .body .gm{background:#000;mix-blend-mode:multiply}u + .body .gx{background:#fff;mix-blend-mode:difference}`;
/** A hairline that Gmail's dark mode leaves alone. */
const RULE = `<div class="bb" style="height:1px;line-height:1px;font-size:1px;background:${C.border}">&nbsp;</div>`;
/** Light text on a dark background that stays light in Gmail's dark mode. `style` takes the block's margins. */
const light = (html: string, style = '') =>
  `<div class="gs"${style ? ` style="${style}"` : ''}><div class="gd">${html}</div></div>`;

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** Only http(s) links reach an href. */
const safeUrl = (u: string) => (/^https?:\/\//i.test(u) ? escapeHtml(u) : '#');

export function renderEmail(c: EmailContent, appUrl: string): { html: string; text: string } {
  const e = escapeHtml;
  const p = (s: string, style = '') =>
    light(
      `<p style="margin:0;font:400 15px/1.6 ${FONT};color:${C.body};${style}">${e(s)}</p>`,
      'margin:0 0 16px',
    );

  const dit = c.mood
    ? `<img src="${safeUrl(`${appUrl}/email/dit-${c.mood}.png`)}" width="56" height="56" alt="" style="display:block;border:0;width:56px;height:56px;margin:0 0 20px">`
    : '';
  const quote = c.quote
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px"><tr><td class="bb" style="background:${C.border};border-radius:6px;padding:1px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="bs" style="background:${C.sunken};border-radius:5px;padding:16px 18px">
${light(`<p style="margin:0;font:500 12px/1.4 ${FONT};color:${C.signal}">${e(c.quote.label)}</p>`, 'margin:0 0 6px')}
${light(`<p style="margin:0;font:400 15px/1.6 ${FONT};color:${C.text};white-space:pre-wrap">${e(c.quote.text)}</p>`)}</td></tr></table></td></tr></table>`
    : '';
  const facts = c.facts?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px"><tr><td colspan="2">${RULE}</td></tr>${c.facts
        .map(
          ([k, v]) =>
            `<tr><td style="padding:10px 12px 10px 0;font:400 13px/1.5 ${FONT};color:${C.muted};width:38%;vertical-align:top">${light(e(k))}</td><td style="padding:10px 0;font:500 14px/1.5 ${FONT};color:${C.text}">${light(e(v))}</td></tr><tr><td colspan="2">${RULE}</td></tr>`,
        )
        .join('')}</table>`
    : '';
  const list = (xs: { title: string; url: string }[]) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px"><tr><td>${RULE}</td></tr>${xs
      .map(
        (i) =>
          `<tr><td style="padding:14px 0">${light(`<a href="${safeUrl(i.url)}" style="font:500 15px/1.5 ${FONT};color:${C.text};text-decoration:none">${e(i.title)}&nbsp;<span style="color:${C.signal}">&rarr;</span></a>`)}</td></tr><tr><td>${RULE}</td></tr>`,
      )
      .join('')}</table>`;
  const items =
    (c.items?.length ? list(c.items) : '') +
    (c.sections ?? [])
      .filter((x) => x.items.length)
      .map(
        (x) =>
          light(
            `<h2 style="margin:0;font:600 15px/1.4 ${MONO};color:${C.text}">${e(x.heading)}</h2>`,
            'margin:8px 0 4px',
          ) + list(x.items),
      )
      .join('');
  // A "bulletproof" button: the table cell carries the colour, so it survives clients that drop padding on links.
  const action = c.action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 ${c.showLink ? 16 : c.note ? 24 : 0}px"><tr><td class="bm" bgcolor="${C.signal}" style="border-radius:2px;background:${C.signal}">
<div class="gm" style="border-radius:2px"><div class="gx" style="border-radius:2px"><a href="${safeUrl(c.action.url)}" style="display:inline-block;padding:14px 24px;font:600 14px/1 ${MONO};color:${C.ink};text-decoration:none;border-radius:2px">${e(c.action.label)}</a></div></div></td></tr></table>`
    : '';
  const link =
    c.action && c.showLink
      ? light(
          `<p style="margin:0;font:400 13px/1.5 ${FONT};color:${C.muted}">Or paste this link into your browser:<br><a href="${safeUrl(c.action.url)}" style="font:400 12px/1.6 ${MONO};color:${C.muted};word-break:break-all">${e(c.action.url)}</a></p>`,
          'margin:0 0 24px',
        )
      : '';
  const note = c.note
    ? `${RULE}<div style="padding-top:20px">${light(`<p style="margin:0;font:400 13px/1.6 ${FONT};color:${C.muted}">${e(c.note)}</p>`)}</div>`
    : '';
  const footerLinks = [
    c.footer.manageUrl &&
      `<a href="${safeUrl(c.footer.manageUrl)}" style="color:${C.muted}">Notification settings</a>`,
    c.footer.unsubscribeUrl &&
      `<a href="${safeUrl(c.footer.unsubscribeUrl)}" style="color:${C.muted}">Unsubscribe from these</a>`,
  ]
    .filter(Boolean)
    .join(' &nbsp;·&nbsp; ');

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark">
<title>${e(c.heading)}</title>
<style>a{color:${C.signal}}${GMAIL}@media (max-width:600px){.card{padding:28px 22px!important}.wrap{padding:24px 12px!important}}</style></head>
<body class="body" style="margin:0;padding:0;background:${C.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.page}">${e(c.preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table class="bp" role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.page}" style="background:${C.page}"><tr><td class="wrap" align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 4px 20px"><a href="${safeUrl(appUrl)}" style="font:600 17px/1 ${MONO};color:${C.text};text-decoration:none"><img src="${safeUrl(`${appUrl}/email/raydr.png`)}" width="119" height="20" alt="Raydr" style="display:block;border:0;width:119px;height:20px"></a></td></tr>
<tr><td class="bb" bgcolor="${C.border}" style="background:${C.border};border-radius:6px;padding:1px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="card bc" bgcolor="${C.card}" style="background:${C.card};border-radius:5px;padding:36px 36px 32px">
${dit}${light(`<h1 style="margin:0;font:600 22px/1.3 ${MONO};letter-spacing:-0.02em;color:${C.text}">${e(c.heading)}</h1>`, 'margin:0 0 16px')}
${(c.paragraphs ?? []).map((s) => p(s)).join('\n')}
${quote}${facts}${items}${action}${link}${note}
</td></tr></table></td></tr>
<tr><td style="padding:24px 4px 0;font:400 12px/1.6 ${FONT};color:${C.muted}">${light(`
<p style="margin:0 0 8px">${e(c.footer.reason)}</p>
${footerLinks ? `<p style="margin:0 0 8px">${footerLinks}</p>` : ''}
<p style="margin:0">Raydr, from Christex Foundation in Freetown, helps founders take a company from an idea to market. Its product checks are our own estimate, not a certification.</p>
`)}</td></tr></table></td></tr></table></body></html>`;

  const text = [
    c.heading,
    ...(c.paragraphs ?? []),
    c.quote && `${c.quote.label}:\n${c.quote.text}`,
    c.facts?.map(([k, v]) => `${k}: ${v}`).join('\n'),
    c.items?.map((i) => `- ${i.title}\n  ${i.url}`).join('\n\n'),
    ...(c.sections ?? [])
      .filter((x) => x.items.length)
      .map((x) => `${x.heading}\n\n${x.items.map((i) => `- ${i.title}\n  ${i.url}`).join('\n\n')}`),
    c.action && `${c.action.label}: ${c.action.url}`,
    c.note,
    '—',
    c.footer.reason,
    c.footer.manageUrl && `Notification settings: ${c.footer.manageUrl}`,
    c.footer.unsubscribeUrl && `Unsubscribe from these: ${c.footer.unsubscribeUrl}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { html, text };
}
