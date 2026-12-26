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

test('Save cannot overwrite another day while its entry is still loading', async ({ page }) => {
  await page.route('https://unpkg.com/dexie@4/dist/dexie.min.js', route =>
    route.fulfill({ path: dexie, contentType: 'text/javascript' }));
  await page.route('**/js/db.js', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()) + `
      (() => {
        const read = RAapp.getDay;
        const write = RAapp.saveDay;
        window.navTest = { writes: [] };
        RAapp.getDay = async date => {
          if (date === '2026-06-14' && window.navTest.hold) {
            await new Promise(resolve => { window.navTest.release = resolve; });
          }
          return read(date);
        };
        RAapp.saveDay = (date, data) => {
          window.navTest.writes.push({ date, notes: data.notes, medications: data.medications });
          return write(date, data);
        };
      })();
    ` });
  });
  await page.clock.setFixedTime(new Date('2026-06-15T12:00:00Z'));
  await page.goto('/');
  await expect(page.locator('.severity-btn').first()).toHaveAttribute('title', /:/);

  await page.evaluate(async () => {
    await RAapp.saveDay('2026-06-14', { joints: {}, notes: 'older note', medications: 'older meds' });
    await RAapp.saveDay('2026-06-15', { joints: {}, notes: 'newer note', medications: 'newer meds' });
  });
  await page.reload();
  await expect(page.locator('#notes')).toHaveValue('newer note');
  await page.evaluate(() => { window.navTest.hold = true; });

  await page.getByRole('navigation', { name: 'Date navigation, bottom' })
    .getByRole('button', { name: 'Previous day' }).click();
  await expect.poll(() => page.evaluate(() => typeof window.navTest.release)).toBe('function');
  await expect(page.locator('#notes')).toHaveValue('newer note');

  const save = page.getByRole('button', { name: 'Save', exact: true });
  await save.evaluate(button => button.click());
  expect(await page.evaluate(() => window.navTest.writes)).toEqual([]);
  await expect(save).toBeDisabled();

  await page.evaluate(() => { window.navTest.hold = false; window.navTest.release(); });
  await expect(page.locator('#notes')).toHaveValue('older note');
  await expect(page.locator('#medications')).toHaveValue('older meds');
  await expect(save).toBeEnabled();
  await page.locator('#notes').fill('older note edited');
  await save.click();
  await expect.poll(() => page.evaluate(async () =>
    (await RAapp.getDay('2026-06-14'))?.notes)).toBe('older note edited');
  expect(await page.evaluate(async () => (await RAapp.getDay('2026-06-15'))?.notes)).toBe('newer note');
});

for (const emptyYesterday of [false, true]) {
  test('failed ' + (emptyYesterday ? 'fallback' : 'selected-day') + ' read shows Retry and cannot overwrite an entry', async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('https://unpkg.com/dexie@4/dist/dexie.min.js', route =>
      route.fulfill({ path: dexie, contentType: 'text/javascript' }));
    await page.route('**/js/db.js', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()) + `
        (() => {
          const read = RAapp.getDay;
          const write = RAapp.saveDay;
          window.navFailure = { date: null, writes: [] };
          RAapp.getDay = async date => {
            if (window.navFailure.date === date) {
              window.navFailure.date = null;
              throw Error('Synthetic read failure');
            }
            return read(date);
          };
          RAapp.saveDay = (date, data) => {
            window.navFailure.writes.push(date);
            return write(date, data);
          };
        })();
      ` });
    });
    await page.clock.setFixedTime(new Date('2026-06-15T12:00:00Z'));
    await page.goto('/');
    const save = page.getByRole('button', { name: 'Save', exact: true });
    await expect(save).toBeEnabled();
    await page.evaluate(async empty => {
      await RAapp.saveDay('2026-06-15', { joints: {}, notes: 'today note', medications: 'today meds' });
      if (!empty) {
        await RAapp.saveDay('2026-06-14', { joints: {}, notes: 'yesterday note', medications: 'yesterday meds' });
      }
    }, emptyYesterday);
    await page.reload();
    await expect(page.locator('#notes')).toHaveValue('today note');
    const before = await page.evaluate(() => RAapp.getAllDays());

    await page.evaluate(date => { window.navFailure.date = date; }, emptyYesterday ? '2026-06-13' : '2026-06-14');
    await page.getByRole('navigation', { name: 'Date navigation, bottom' })
      .getByRole('button', { name: 'Previous day' }).click();

    await expect(page.locator('#current-date')).toHaveText('Sun, Jun 14, 2026');
    await expect(page.locator('#current-date-bottom')).toHaveText('Sun, Jun 14, 2026');
    await expect(page.getByText('Could not load this day.', { exact: false })).toBeVisible();
    await expect(page.locator('#notes')).toBeHidden();
    await expect(page.locator('#medications')).toBeHidden();
    await expect(page.locator('.severity-btn').first()).toBeHidden();
    await expect(save).toBeDisabled();
    // Dispatch explicitly to exercise the handler guard as well as the disabled button.
    await save.evaluate(button => button.dispatchEvent(new Event('click')));
    expect(await page.evaluate(() => window.navFailure.writes)).toEqual([]);
    expect(await page.evaluate(() => RAapp.getAllDays())).toEqual(before);

    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeHidden();
    await expect(page.locator('#notes')).toBeVisible();
    await expect(page.locator('#notes')).toHaveValue(emptyYesterday ? '' : 'yesterday note');
    await expect(page.locator('#medications')).toHaveValue(emptyYesterday ? '' : 'yesterday meds');
    await expect(save).toBeEnabled();
    expect(await page.evaluate(() => RAapp.getAllDays())).toEqual(before);
    await page.locator('#notes').fill('recovered note');
    await save.click();
    await expect.poll(() => page.evaluate(async () =>
      (await RAapp.getDay('2026-06-14'))?.notes)).toBe('recovered note');
    expect(await page.evaluate(async () => (await RAapp.getDay('2026-06-15'))?.notes)).toBe('today note');
    expect(errors).toEqual([]);
  });
}
