const path = require('node:path');
const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block', timezoneId: 'UTC' });
const dexie = path.join(path.dirname(require.resolve('dexie')), 'dexie.min.js');
const today = '2026-06-15';
const yesterday = '2026-06-14';

test.beforeEach(async ({ page }) => {
  await page.route('https://unpkg.com/dexie@4/dist/dexie.min.js', route =>
    route.fulfill({ path: dexie, contentType: 'text/javascript' }));
  await page.clock.setFixedTime(new Date(today + 'T12:00:00Z'));
});

const save = page => page.getByRole('button', { name: 'Save', exact: true });
const joint = (page, key, dimension) =>
  page.locator('button.severity-btn[data-key="' + key + '"][data-dimension="' + dimension + '"]');
const level = (button, value) => expect(button).toHaveAttribute('data-level', String(value));
const getDay = (page, date) => page.evaluate(day => RAapp.getDay(day), date);

test('joint controls keep independent ratings and saved edits on the selected day', async ({ page }) => {
  await page.goto('/');
  await expect(save(page)).toBeEnabled();
  const leftPain = joint(page, 'left_knee', 'painful');
  const leftSwelling = joint(page, 'left_knee', 'swollen');
  const rightPain = joint(page, 'right_knee', 'painful');
  const rightSwelling = joint(page, 'right_knee', 'swollen');
  const controls = await page.locator('button.severity-btn').evaluateAll(buttons =>
    buttons.map(({ dataset }) => [dataset.key, dataset.dimension]));
  const expected = await page.evaluate(() => RAapp.ALL_JOINTS.flatMap(({ key }) =>
    [['painful', key], ['swollen', key]].map(([dim, key]) => [key, dim])));
  expect(new Set(expected.map(([key]) => key)).size).toBe(54);
  expect(controls.map(pair => JSON.stringify(pair)).sort()).toEqual(expected.map(pair => JSON.stringify(pair)).sort());

  await level(leftPain, -1);
  for (const score of [0, 1, 2, 3, -1, 0]) {
    await leftPain.click();
    await level(leftPain, score);
    await level(leftSwelling, -1);
    await level(rightPain, -1);
    await level(rightSwelling, -1);
  }
  await rightSwelling.click();
  await rightSwelling.click();
  const notes = page.locator('#notes');
  const meds = page.locator('#medications');
  await notes.fill('Synthetic today notes');
  await meds.fill('Synthetic today medication');
  await save(page).click();
  await expect(page.locator('#save-status')).toHaveText('✓ Saved');
  const initial = await getDay(page, today);
  expect(initial).toMatchObject({ provenance: 'recorded', notes: 'Synthetic today notes',
    medications: 'Synthetic today medication', joints: {
      left_knee: { painful: 0, swollen: -1 }, right_knee: { painful: -1, swollen: 1 }
    } });

  await page.reload();
  await expect(notes).toHaveValue('Synthetic today notes');
  await expect(meds).toHaveValue('Synthetic today medication');
  await level(leftPain, 0);
  await level(leftSwelling, -1);
  await level(rightPain, -1);
  await level(rightSwelling, 1);

  await page.locator('#prev-day').click();
  await expect(page.locator('#current-date')).toHaveText('Sun, Jun 14, 2026');
  await expect(save(page)).toBeEnabled();
  await expect(notes).toHaveValue('');
  await expect(meds).toHaveValue('');
  for (const button of [leftPain, leftSwelling, rightPain, rightSwelling]) await level(button, -1);
  expect(await getDay(page, yesterday)).toBeUndefined();
  await rightPain.click();
  await notes.fill('Synthetic older notes');
  await save(page).click();
  await expect.poll(async () => (await getDay(page, yesterday))?.notes).toBe('Synthetic older notes');
  const older = await getDay(page, yesterday);
  expect(older).toMatchObject({ provenance: 'backfilled', joints: {
    left_knee: { painful: -1, swollen: -1 }, right_knee: { painful: 0, swollen: -1 }
  } });
  expect(await getDay(page, today)).toEqual(initial);

  await page.locator('#next-day').click();
  await expect(notes).toHaveValue('Synthetic today notes');
  await expect(save(page)).toBeEnabled();
  await leftSwelling.click();
  await notes.fill('Synthetic edited today notes');
  await save(page).click();
  await expect.poll(async () => (await getDay(page, today))?.notes).toBe('Synthetic edited today notes');
  await page.reload();
  await expect(notes).toHaveValue('Synthetic edited today notes');
  await expect(meds).toHaveValue('Synthetic today medication');
  await level(leftPain, 0);
  await level(leftSwelling, 0);
  await level(rightPain, -1);
  await level(rightSwelling, 1);
  expect((await getDay(page, today)).provenance).toBe('recorded');
  expect(await getDay(page, yesterday)).toEqual(older);
});

test('a failed save preserves edits and can be retried', async ({ page }) => {
  await page.route('**/js/db.js', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()) + `
      (() => {
        const write = RAapp.saveDay;
        let fail = true;
        RAapp.saveDay = async (date, data) => {
          if (fail) { fail = false; throw Error('Synthetic write failure'); }
          return write(date, data);
        };
      })();
    ` });
  });
  await page.goto('/');
  await expect(save(page)).toBeEnabled();
  const notes = page.locator('#notes');
  const meds = page.locator('#medications');
  const pain = joint(page, 'left_knee', 'painful');
  await notes.fill('Synthetic draft');
  await meds.fill('Synthetic medication draft');
  await pain.click();
  await save(page).click();
  await expect(page.locator('#save-status')).toContainText('Save failed: Synthetic write failure');
  expect(await getDay(page, today)).toBeUndefined();
  await expect(notes).toHaveValue('Synthetic draft');
  await expect(meds).toHaveValue('Synthetic medication draft');
  await level(pain, 0);
  await save(page).click();
  await expect(page.locator('#save-status')).toHaveText('✓ Saved');
  await page.reload();
  await expect(notes).toHaveValue('Synthetic draft');
  await expect(meds).toHaveValue('Synthetic medication draft');
  await level(pain, 0);
});
