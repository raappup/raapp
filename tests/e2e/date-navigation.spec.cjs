const path = require('node:path');
const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block', timezoneId: 'UTC' });
const dexie = path.join(path.dirname(require.resolve('dexie')), 'dexie.min.js');

test('top and bottom date controls share the displayed day and its saved notes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.route('https://unpkg.com/dexie@4/dist/dexie.min.js', route =>
    route.fulfill({ path: dexie, contentType: 'text/javascript' }));
  await page.clock.setFixedTime(new Date('2026-06-15T12:00:00Z'));
  await page.goto('/');
  await expect(page.locator('.severity-btn').first()).toHaveAttribute('title', /:/);
  const top = page.getByRole('navigation', { name: 'Date navigation, top' });
  const bottom = page.getByRole('navigation', { name: 'Date navigation, bottom' });
  const today = top.locator('span');
  const bottomDate = bottom.locator('span');
  const notes = page.locator('#notes');
  const save = page.getByRole('button', { name: 'Save', exact: true });

  await expect(today).not.toBeEmpty();
  const todayLabel = await today.textContent();
  await expect(bottomDate).toHaveText(todayLabel);
  await expect(top.getByRole('button', { name: 'Next day' })).toBeDisabled();
  await expect(bottom.getByRole('button', { name: 'Next day' })).toBeDisabled();

  await notes.fill('Synthetic note for today');
  await save.click();
  await expect(page.locator('#save-status')).toHaveText('✓ Saved');

  await bottom.getByRole('button', { name: 'Previous day' }).click();
  await expect(today).not.toHaveText(todayLabel);
  await expect(bottomDate).toHaveText(await today.textContent());
  await expect(notes).toHaveValue('');
  await expect(top.getByRole('button', { name: 'Next day' })).toBeEnabled();
  await expect(bottom.getByRole('button', { name: 'Next day' })).toBeEnabled();

  await notes.fill('Synthetic note for yesterday');
  await save.click();
  await expect.poll(() => page.evaluate(async () =>
    (await RAapp.getDay('2026-06-14'))?.notes)).toBe('Synthetic note for yesterday');
  await top.getByRole('button', { name: 'Next day' }).click();
  await expect(notes).toHaveValue('Synthetic note for today');
  await expect(bottomDate).toHaveText(todayLabel);
  await expect(bottom.getByRole('button', { name: 'Next day' })).toBeDisabled();

  await top.getByRole('button', { name: 'Previous day' }).click();
  await expect(notes).toHaveValue('Synthetic note for yesterday');
  await bottom.getByRole('button', { name: 'Next day' }).click();
  await expect(notes).toHaveValue('Synthetic note for today');
  await expect(today).toHaveText(todayLabel);
  await expect(top.getByRole('button', { name: 'Next day' })).toBeDisabled();
  await expect.poll(() => bottom.evaluate(n => n.scrollWidth <= n.clientWidth)).toBe(true);
});
