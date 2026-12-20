import { describe, expect, it } from 'vitest';
import { renderEmail } from './email-layout';

const base = { preheader: 'p', heading: 'h', footer: { reason: 'r' } };

describe('renderEmail', () => {
  it('escapes everything a user can type, in the HTML', () => {
    const { html } = renderEmail(
      {
        ...base,
        heading: '<script>x</script>',
        quote: { label: 'Reason given', text: '"><img src=x onerror=1>' },
      },
      'https://app.test',
    );
    expect(html).not.toContain('<script>x');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;');
  });

  it('never puts a non-http link in an href', () => {
    const { html } = renderEmail(
      { ...base, action: { label: 'Go', url: 'javascript:alert(1)' } },
      'https://app.test',
    );
    expect(html).not.toContain('javascript:');
  });

  it('keeps a plain-text twin with the action, the quote and the footer links', () => {
    const { text } = renderEmail(
      {
        ...base,
        quote: { label: 'Reason given', text: 'No license yet' },
        action: { label: 'Open your company', url: 'https://app.test/p' },
        footer: { reason: 'r', manageUrl: 'https://app.test/n', unsubscribeUrl: 'https://app.test/u' },
      },
      'https://app.test',
    );
    expect(text).toContain('Reason given:\nNo license yet');
    expect(text).toContain('Open your company: https://app.test/p');
    expect(text).toContain('Unsubscribe from these: https://app.test/u');
  });

  it('leaves out the unsubscribe link when none is given (essential notices)', () => {
    const { html } = renderEmail(
      { ...base, footer: { reason: 'r', manageUrl: 'https://app.test/n' } },
      'https://app.test',
    );
    expect(html).not.toContain('Unsubscribe');
  });

  it('carries the Gmail dark-mode rules in the style block only, so a client that drops it gets none of them', () => {
    const { html } = renderEmail(
      { ...base, action: { label: 'Go', url: 'https://app.test/p' } },
      'https://app.test',
    );
    const [head, body] = html.split('</head>');
    expect(head).toContain('u + .body .gs{background:#000;mix-blend-mode:screen}');
    expect(body).toContain('<body class="body"');
    expect(body).not.toContain('linear-gradient');
    expect(body).not.toContain('mix-blend-mode');
  });
});
