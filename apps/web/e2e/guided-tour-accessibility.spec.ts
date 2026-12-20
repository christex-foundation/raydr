import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const fx = JSON.parse(readFileSync(new URL('./.fixture.json', import.meta.url), 'utf8')) as {
  sessions: { owner: string };
  tabSession: string;
  tour: { projectId: string };
};

test('tour dialogs expose progress, support keyboard navigation and follow the theme', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(420_000);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  for (const [path, session, label, title, count] of [
    ['/workspace', fx.sessions.owner, 'Take a tour', 'Companies', 4],
    [
      '/workspace/projects/' + fx.tour.projectId,
      fx.tabSession,
      'Show me around',
      'Your company workspace',
      3,
    ],
  ] as const) {
    await page.context().addCookies([{ name: 'authjs.session-token', value: session, url: baseURL! }]);
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    const trigger = page.getByRole('button', { name: label });
    await expect(trigger).toHaveAttribute('data-tour-suppressed', 'true', { timeout: 90_000 });
    await trigger.press('Enter');
    const dialog = page.getByRole('dialog').filter({ has: page.locator('.driver-popover-title') });
    await expect(dialog).toHaveAccessibleName(title, { timeout: 30_000 });
    await expect(dialog).toHaveAccessibleDescription(new RegExp('^1 of ' + count + ' .+'));
    await expect(dialog.getByRole('button', { name: 'Close tour' })).toBeVisible();
    await expect(dialog).toHaveCSS('animation-name', 'none');
    const colors = await dialog.evaluate((el) => {
      const probe = document.createElement('span');
      probe.style.backgroundColor = 'var(--popover)';
      probe.style.color = 'var(--primary)';
      el.append(probe);
      const values = [getComputedStyle(probe).backgroundColor, getComputedStyle(probe).color];
      probe.remove();
      return values;
    });
    await expect(dialog).toHaveCSS('background-color', colors[0]!);
    await expect(dialog.getByRole('button', { name: 'Next' })).toHaveCSS('background-color', colors[1]!);
    await page.keyboard.press('ArrowRight');
    await expect(dialog).toHaveAccessibleDescription(new RegExp('^2 of ' + count + ' .+'));
    await page.keyboard.press('ArrowLeft');
    await expect(dialog).toHaveAccessibleName(title);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  }
});
