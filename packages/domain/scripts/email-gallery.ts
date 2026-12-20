/**
 * Writes docs/emails/index.html: every email Raydr sends, rendered by the real templates with sample data.
 * Run `pnpm emails:gallery` after changing any email copy or the layout, and commit the result.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderEmail } from '../src/notifications/email-layout';
import {
  orgAddressEmail,
  orgInviteEmail,
  projectInviteEmail,
  signInEmail,
} from '../src/notifications/email-templates';
import { renderNotificationEmail } from '../src/notifications/notification.service';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../docs/emails/index.html');
// Sample links point at a local app; the logo and Dit are read straight from the web app's public folder.
const app = 'http://localhost:3000';
const unsub = `${app}/unsubscribe?token=sample`;
type M = { group: string; name: string; to: string; subject: string; mail: { html: string; text: string } };
const P = 'Water Wells';
const SEC = 'If this wasn’t you, sign out everywhere from your account page.';
const n = (
  group: string,
  name: string,
  to: string,
  type: string,
  title: string,
  body: string,
  link: string,
  essential = false,
): M => ({
  group,
  name,
  to,
  subject: title,
  mail: renderNotificationEmail({ type, title, body, link }, app, essential ? undefined : unsub),
});
const list: M[] = [
  {
    group: 'Account',
    name: 'Sign in',
    to: 'Anyone signing in',
    subject: 'Sign in to Raydr',
    mail: signInEmail(
      `${app}/api/auth/callback/email?token=8f2c1e9a7b41&email=amara%40example.org`,
      'amara@example.org',
    ),
  },
  n(
    'Account',
    'New sign-in',
    'Account holder (always sent)',
    'security.event',
    'New sign-in to your Raydr account',
    SEC,
    '/account',
    true,
  ),
  n(
    'Account',
    'Session signed out',
    'Account holder (always sent)',
    'security.event',
    'One of your Raydr sessions was signed out',
    SEC,
    '/account',
    true,
  ),
  n(
    'Account',
    'Role changed',
    'Account holder (always sent)',
    'security.event',
    `Your role changed in ${P}`,
    SEC,
    '/account',
    true,
  ),
  {
    group: 'Invitations',
    name: 'Project invitation',
    to: 'Invited person',
    subject: `You're invited to ${P} on Raydr`,
    mail: projectInviteEmail(app, P, 'MAINTAINER', 'sample-token'),
  },
  {
    group: 'Invitations',
    name: 'Organization invitation',
    to: 'Invited person',
    subject: `You're invited to Open Fund on Raydr`,
    mail: orgInviteEmail(app, 'Open Fund', `${app}/invitations/sample`, false),
  },
  {
    group: 'Invitations',
    name: 'Ownership transfer',
    to: 'New owner',
    subject: 'Ownership of Open Fund on Raydr',
    mail: orgInviteEmail(app, 'Open Fund', `${app}/invitations/sample`, true),
  },
  {
    group: 'Organizations',
    name: 'Confirm organization email',
    to: 'Official contact',
    subject: "Confirm Open Fund's address on Raydr",
    mail: orgAddressEmail(app, 'Open Fund', 'sample-token'),
  },
  n(
    'Organizations',
    'Organization verified',
    'Organization admins',
    'org.verification',
    'Open Fund is now verified',
    '',
    '/workspace/orgs/1',
  ),
  n(
    'Organizations',
    'Verification needs more information',
    'Organization admins',
    'org.verification',
    'Verification for Open Fund needs more information',
    'Reason: Please add a registration document that shows the organization’s legal name.',
    '/workspace/orgs/1',
  ),
  n(
    'Review decisions',
    'Project accepted',
    'Owners and maintainers',
    'project.decision',
    `${P} was accepted into Raydr`,
    'We’re running its first checks now, and they’ll be on your dashboard in a few minutes. Being accepted into Raydr isn’t DPG recognition or certification.',
    '/workspace/projects/1',
  ),
  n(
    'Review decisions',
    'Changes requested',
    'Owners and maintainers',
    'project.decision',
    `Changes requested for ${P}`,
    'A reviewer asked for changes: Add a LICENSE file at the repository root and say who maintains the project day to day.',
    '/workspace/projects/1',
  ),
  n(
    'Review decisions',
    'Not accepted',
    'Owners and maintainers',
    'project.decision',
    `${P} wasn’t accepted into Raydr`,
    'Reason: The project is a private internal tool with no public users or open-source license planned.',
    '/workspace/projects/1',
  ),
  n(
    'Review decisions',
    'Project suspended',
    'Owners and maintainers',
    'project.decision',
    `${P} was suspended`,
    'Reason: Reports of copied code without attribution are being investigated.',
    '/workspace/projects/1',
  ),
  n(
    'Assessment',
    'Assessment complete',
    'Owners (daily summary by default)',
    'assessment.completed',
    `New assessment for ${P}: 33% ready`,
    '',
    '/workspace/projects/1',
  ),
  n(
    'Assessment',
    'Readiness changed',
    'Owners and maintainers',
    'assessment.readiness_changed',
    `${P} readiness went from 33% to 56%`,
    '',
    '/workspace/projects/1',
  ),
  n(
    'Contributors',
    'Task request received',
    'Maintainers',
    'task.assignment_requested',
    `Someone wants to work on a ${P} task`,
    '',
    '/workspace/projects/1/roadmap',
  ),
  n(
    'Contributors',
    'Task request approved',
    'Contributor',
    'task.assignment',
    `You can start on your ${P} task`,
    '',
    '/workspace/profile',
  ),
  n(
    'Contributors',
    'Task request declined',
    'Contributor',
    'task.assignment',
    `Your request to work on a ${P} task was declined`,
    '',
    '/workspace/profile',
  ),
  n(
    'Contributors',
    'Work ready for review',
    'Maintainers',
    'task.review_requested',
    `Work is ready for review in ${P}`,
    '',
    '/workspace/projects/1/roadmap',
  ),
  n(
    'Contributors',
    'Contribution verified',
    'Contributor',
    'contribution.verified',
    `Your work on ${P} was verified`,
    '',
    '/workspace/profile',
  ),
  n(
    'Funding',
    'Funding or milestone update',
    'The other side of the agreement',
    'funding.update',
    `Funding for ${P} from Open Fund: evidence submitted`,
    'This is a funding commitment, not a payment.',
    '/workspace/funding/1',
  ),
  n(
    'Profile',
    'Share your profile (once, on acceptance)',
    'Project owner whose profile can’t show the project yet',
    'profile.share',
    `Share ${P} from your Raydr profile`,
    'Set up a public profile to get one link that shows the projects you run on Raydr. You choose what it shows, and your email never appears.',
    '/workspace/profile',
  ),
  n(
    'Moderation',
    'Moderator action',
    'Affected person (always sent)',
    'moderation.action',
    'A moderator took action on your content',
    'Reason: The project description included someone’s personal phone number. You can appeal from the link below.',
    '/appeals/1',
    true,
  ),
  n(
    'Moderation',
    'Appeal decided',
    'Affected person (always sent)',
    'moderation.action',
    'Your appeal was accepted',
    'Moderator note: The number belonged to the project’s public helpline, so the content is back up.',
    '/appeals/1',
    true,
  ),
  {
    group: 'Summaries',
    name: 'Daily or weekly summary',
    to: 'Anyone who chose a summary',
    subject: '3 updates on Raydr',
    mail: renderEmail(
      {
        preheader: `New assessment for ${P}: 33% ready`,
        heading: '3 updates since your last daily summary',
        items: [
          { title: `New assessment for ${P}: 33% ready`, url: app },
          { title: `Someone wants to work on a ${P} task`, url: app },
          { title: 'Work is ready for review in Clinic Records', url: app },
        ],
        action: { label: 'Open your inbox', url: `${app}/inbox` },
        footer: {
          reason: 'You chose a daily summary for these updates.',
          manageUrl: `${app}/account/notifications`,
        },
      },
      app,
    ),
  },
];
const local = (html: string) => html.replaceAll(`${app}/email/`, '../../apps/web/public/email/');
const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const pre = (html: string) => (html.match(/<div style="display:none[^>]*>([^&<]*)/)?.[1] ?? '').trim();
const groups = [...new Set(list.map((m) => m.group))];
const cards = list
  .map(
    (m, i) => `<section class="mail" id="m${i + 1}">
<header><span class="num">${String(i + 1).padStart(2, '0')}</span><div><h2>${esc(m.name)}</h2><p class="to">To: ${esc(m.to)} · ${esc(m.group)}</p></div></header>
<div class="inbox"><b>${esc(m.subject)}</b><span> — ${esc(pre(m.mail.html))}</span></div>
<div class="frame"><iframe loading="lazy" title="${esc(m.name)}" srcdoc="${esc(local(m.mail.html))}"></iframe><pre class="text">${esc(m.mail.text)}</pre></div></section>`,
  )
  .join('\n');
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(
  OUT,
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Raydr email templates</title><style>
:root{color-scheme:dark}body{margin:0;background:#0c122f;color:#f2ece0;font:14px/1.5 -apple-system,'Segoe UI',Roboto,sans-serif}
.top{position:sticky;top:0;z-index:2;background:#0c122fee;backdrop-filter:blur(8px);border-bottom:1px solid #3a456d;padding:16px 32px;display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between}
.top h1{margin:0;font-size:18px;font-weight:600}.top h1 span{color:#ffa41b;letter-spacing:.14em;margin-right:10px}
.seg{display:flex;border:1px solid #3a456d;border-radius:2px;padding:3px}.seg button{all:unset;cursor:pointer;padding:6px 14px;border-radius:2px;color:#b6bdd0;font-size:13px}.seg button[aria-pressed=true]{background:#ffa41b;color:#17204a;font-weight:600}
nav{padding:12px 32px;display:flex;flex-wrap:wrap;gap:8px;border-bottom:1px solid #2a3357}nav a{color:#b6bdd0;text-decoration:none;border:1px solid #3a456d;border-radius:2px;padding:4px 12px;font-size:12px}nav a:hover{color:#fff;border-color:#5a6590}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(680px,1fr));gap:28px;padding:28px 32px 64px}body.phone main{grid-template-columns:repeat(auto-fill,minmax(400px,1fr))}
.mail{background:#17204a;border:1px solid #3a456d;border-radius:6px;overflow:hidden}.mail header{display:flex;gap:14px;align-items:center;padding:16px 20px}
.num{font:600 12px ui-monospace,monospace;color:#17204a;background:#ffa41b;border-radius:8px;padding:4px 7px}h2{margin:0;font-size:15px;font-weight:600}.to{margin:0;color:#b6bdd0;font-size:12px}
.inbox{margin:0 20px 14px;padding:10px 14px;background:#0c122f;border:1px solid #3a456d;border-radius:10px;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.inbox span{color:#b6bdd0}
.frame{background:#0c122f;border-top:1px solid #3a456d;display:flex;justify-content:center}iframe{border:0;width:640px;height:400px;display:block;background:#0c122f}body.phone iframe{width:375px}
.text{display:none;margin:0;padding:20px;white-space:pre-wrap;font:13px/1.6 ui-monospace,monospace;color:#d4cdbf;width:100%;box-sizing:border-box}body.plain iframe{display:none}body.plain .text{display:block}
</style></head><body>
<div class="top"><h1><span>RAYDR</span>Email templates · ${list.length}</h1>
<div class="seg" role="group" aria-label="View"><button data-v="" aria-pressed="true">Desktop</button><button data-v="phone" aria-pressed="false">Phone</button><button data-v="plain" aria-pressed="false">Plain text</button></div></div>
<nav>${groups.map((g) => `<a href="#m${list.findIndex((m) => m.group === g) + 1}">${esc(g)}</a>`).join('')}</nav>
<main>${cards}</main>
<script>
const fit=f=>{try{f.style.height=f.contentDocument.documentElement.scrollHeight+'px'}catch(e){}};
document.querySelectorAll('iframe').forEach(f=>f.addEventListener('load',()=>fit(f)));
document.querySelectorAll('.seg button').forEach(b=>b.onclick=()=>{document.body.className=b.dataset.v;document.querySelectorAll('.seg button').forEach(x=>x.setAttribute('aria-pressed',x===b));requestAnimationFrame(()=>document.querySelectorAll('iframe').forEach(fit))});
</script></body></html>`,
);
console.log(`${list.length} email previews written to docs/emails/index.html`);
