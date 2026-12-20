import { renderEmail } from './email-layout';

/** The emails sent directly (not from a notification). One place, so the template preview shows what is sent. */

export const signInEmail = (url: string, identifier: string) =>
  renderEmail(
    {
      preheader: 'Your sign-in link. It works once and expires in 15 minutes.',
      heading: 'Sign in to Raydr',
      paragraphs: ['Click the button to finish signing in. There’s no password to remember.'],
      action: { label: 'Sign in', url },
      showLink: true,
      facts: [['Requested for', new URL(url).host]],
      note: 'The link works once and expires in 15 minutes. If you didn’t try to sign in, you can ignore this email. Nobody gets in without the link.',
      footer: {
        reason: `You’re getting this because someone entered ${identifier} on the Raydr sign-in page.`,
      },
    },
    new URL(url).origin,
  );

export const projectInviteEmail = (
  appUrl: string,
  projectName: string,
  role: string,
  token: string,
  inviter?: string,
) =>
  renderEmail(
    {
      preheader: `Join as a ${role.toLowerCase()}. The link expires in 7 days.`,
      heading: `Join the ${projectName} team`,
      paragraphs: [
        `${inviter ?? 'Someone on the team'} invited you to join ${projectName} on Raydr as a ${role.toLowerCase()}. If you don’t have a Raydr account yet, accepting sets one up with this email address.`,
      ],
      action: { label: 'Accept the invitation', url: `${appUrl}/invitations/${token}` },
      showLink: true,
      note: 'The link expires in 7 days. If you weren’t expecting this, you can ignore it.',
      mood: 'happy',
      footer: { reason: 'You’re getting this because someone on the team invited this address.' },
    },
    appUrl,
  );

export const orgInviteEmail = (appUrl: string, orgName: string, url: string, transfer: boolean) =>
  renderEmail(
    {
      preheader: transfer ? 'Review and accept. The link expires in 7 days.' : 'The link expires in 7 days.',
      heading: transfer ? `Take over ownership of ${orgName}` : `You’re invited to join ${orgName}`,
      paragraphs: [
        transfer
          ? `The current owner of ${orgName} wants to hand the organization over to you. As owner, you’d look after its members, verification and funding.`
          : `You’ve been invited to join ${orgName} on Raydr. Organizations here back companies with support and funding.`,
      ],
      action: { label: transfer ? 'Review the transfer' : 'Accept the invitation', url },
      showLink: true,
      note: 'The link expires in 7 days. If you weren’t expecting this, you can ignore it.',
      footer: { reason: `You’re getting this because someone at ${orgName} entered this address.` },
    },
    appUrl,
  );

export const orgAddressEmail = (appUrl: string, orgName: string, token: string) =>
  renderEmail(
    {
      preheader: 'Confirm this address to continue verification. The link expires in 3 days.',
      heading: `Confirm ${orgName}’s email address`,
      paragraphs: [
        `Someone started verifying ${orgName} on Raydr and gave this as the organization’s official address. Confirming proves you get mail here. A Raydr admin checks the rest of the request.`,
      ],
      action: {
        label: 'Confirm this address',
        url: `${appUrl}/org-verification/confirm?token=${encodeURIComponent(token)}`,
      },
      showLink: true,
      note: 'The link expires in 3 days. If you don’t know about this, ignore it and nothing will change.',
      footer: {
        reason: 'You’re getting this because this address was given as the organization’s official contact.',
      },
    },
    appUrl,
  );
