import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('workspace tour opens once, supports Skip and Escape, and releases keyboard focus', async ({
  page,
  request,
}) => {
  const mailpit = process.env.MAILPIT_URL;
  test.skip(!mailpit, 'A fresh account needs Mailpit (MAILPIT_URL)');
  test.setTimeout(120_000);

  const email = `journey-${randomUUID()}@e2e.test`;
  await page.goto('/signin');
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible({ timeout: 30_000 });

  let id: string | undefined;
  await expect
    .poll(
      async () => {
        const response = await request.get(`${mailpit}/api/v1/search`, { params: { query: `to:${email}` } });
        const { messages } = (await response.json()) as { messages: { ID: string }[] };
        id = messages[0]?.ID;
        return id;
      },
      { timeout: 30_000 },
    )
    .toBeTruthy();
  const message = await request.get(`${mailpit}/api/v1/message/${id}`);
  const { Text } = (await message.json()) as { Text: string };
  const link = Text.match(/https?:\/\/\S+/)?.[0];
  if (!link) throw new Error('Missing sign-in link');
  await page.goto(link);
  await expect(page).toHaveURL(/\/workspace$/);

  const tour = page.getByRole('dialog', { name: 'Companies', exact: true });
  const replay = page.getByRole('button', { name: 'Take a tour' });
  const register = page.getByRole('main').getByRole('link', { name: 'Add a company' }).first();
  await expect(tour).toBeVisible({ timeout: 30_000 });
  await tour.getByRole('button', { name: 'Skip tour' }).click();
  await expect(page.locator('.driver-popover')).toHaveCount(0);

  await page.reload();
  await expect(replay).toHaveAttribute('data-tour-suppressed', 'true', { timeout: 30_000 });
  await expect(tour).toBeHidden();
  await replay.click();
  await expect(tour).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.driver-popover')).toHaveCount(0);
  await expect(replay).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(register).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(replay).toBeFocused();
});
