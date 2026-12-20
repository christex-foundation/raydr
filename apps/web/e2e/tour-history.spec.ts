import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const { tour } = JSON.parse(readFileSync(new URL('./.fixture.json', import.meta.url), 'utf8')) as {
  tour: { projectId: string; first: string; second: string };
};

test('Skip and Don’t show again suppress only the current tour across sessions', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(480_000);
  const project = `/workspace/projects/${tour.projectId}`;
  const visits = [
    { path: '/workspace', dismiss: 'Skip tour', replay: 'Take a tour' },
    { path: project, dismiss: 'Don’t show again', replay: 'Show me around' },
  ];

  for (const token of [tour.first, tour.second]) {
    const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
    try {
      await context.addCookies([{ name: 'authjs.session-token', value: token, url: baseURL! }]);
      const page = await context.newPage();
      page.setDefaultTimeout(120_000);
      const popover = page.locator('.driver-popover');
      for (const { path, dismiss, replay } of visits) {
        await page.goto(path, { waitUntil: 'domcontentloaded' });
        if (token === tour.first) {
          await popover.getByRole('button', { name: dismiss }).click();
        } else {
          const trigger = page.getByRole('button', { name: replay });
          await expect(trigger).toHaveAttribute('data-tour-suppressed', 'true', { timeout: 90_000 });
          await expect(popover).toBeHidden();
          await trigger.click();
          await expect(popover).toBeVisible({ timeout: 15_000 });
          await page.keyboard.press('Escape');
        }
        await expect(popover).toBeHidden();
      }
    } finally {
      await context.close();
    }
  }
});
