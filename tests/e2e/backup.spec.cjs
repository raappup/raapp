const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

const dexie = path.join(path.dirname(require.resolve('dexie')), 'dexie.min.js');
const today = '2026-06-15';
const yesterday = '2026-06-14';
const clock = new Date(today + 'T12:00:00Z');

async function openApp(browser, baseURL) {
  const context = await browser.newContext({ baseURL, timezoneId: 'UTC', serviceWorkers: 'block' });
  // Exercise real Dexie + IndexedDB without depending on live CDN availability.
  await context.route('https://unpkg.com/dexie@4/dist/dexie.min.js', route =>
    route.fulfill({ path: dexie, contentType: 'text/javascript' }));
  const page = await context.newPage();
  await page.clock.setFixedTime(clock);
  await page.goto('/');
  // loadDay updates the button titles after its asynchronous IndexedDB read.
  await expect(page.locator('.severity-btn').first()).toHaveAttribute('title', /:/);
  return { context, page };
}

async function storedDays(page) {
  return page.evaluate(async () => (await RAapp.getAllDays()).map(
    ({ date, joints, notes, medications }) => ({ date, joints, notes, medications })
  ));
}

test('CSV backup restores exact saved days in a fresh browser context', async ({ browser, baseURL }) => {
  const original = await openApp(browser, baseURL);
  let restored;
  try {
    const { page } = original;
    const older = {
      notes: 'Synthetic older note.',
      medications: 'Synthetic older medication.'
    };
    const newer = {
      notes: 'Synthetic "quoted", note\n\n2026-06-13, still the same note\nLast note line.',
      medications: 'Synthetic "quoted", medication\n2026-06-12, still medication text\nLast medication line.'
    };
    const notes = page.locator('#notes');
    const meds = page.locator('#medications');
    const swollen = page.locator('.swollen-btn').first();
    const painful = page.locator('.painful-btn').first();

    await notes.fill(newer.notes);
    await meds.fill(newer.medications);
    await swollen.click();
    await swollen.click();
    await painful.click();
    await painful.click();
    await painful.click();
    await expect(painful).toHaveAttribute('data-level', '2');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await storedDays(page)).map(row => row.date)).toEqual([today]);

    await page.locator('#prev-day').click();
    await expect(page.locator('#current-date')).toHaveText('Sun, Jun 14, 2026');
    await expect(notes).toHaveValue('');
    await expect(swollen).toHaveAttribute('data-level', '-1');
    await notes.fill(older.notes);
    await meds.fill(older.medications);
    await swollen.click();
    await swollen.click();
    await expect(swollen).toHaveAttribute('data-level', '1');
    await page.getByRole('button', { name: 'Save', exact: true }).click();

    const dates = [yesterday, today];
    await expect.poll(async () => (await storedDays(page)).map(row => row.date)).toEqual(dates);
    const before = await storedDays(page);
    const joint = await swollen.getAttribute('data-key');
    expect(before[0]).toMatchObject({ date: yesterday, ...older, joints: { [joint]: { swollen: 1, painful: -1 } } });
    expect(before[1]).toMatchObject({ date: today, ...newer, joints: { [joint]: { swollen: 1, painful: 2 } } });

    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const download = await downloading;
    const backup = await fs.readFile(await download.path());

    restored = await openApp(browser, baseURL);
    expect(await storedDays(restored.page)).toEqual([]);
    await restored.page.locator('#import-file').setInputFiles({
      name: download.suggestedFilename(), mimeType: 'text/csv', buffer: backup
    });
    await expect(restored.page.locator('#import-status')).toHaveText('✓ Imported 2 day(s)');
    await restored.page.reload();

    await expect(restored.page.locator('#notes')).toHaveValue(newer.notes);
    await expect(restored.page.locator('#medications')).toHaveValue(newer.medications);
    await expect(restored.page.locator('.painful-btn').first()).toHaveAttribute('data-level', '2');
    // Exact ordered record comparison catches unexpected dates and changes in any joint or text field.
    expect(await storedDays(restored.page)).toEqual(before);

    await restored.page.locator('#prev-day').click();
    await expect(restored.page.locator('#notes')).toHaveValue(older.notes);
    await expect(restored.page.locator('#medications')).toHaveValue(older.medications);
    await expect(restored.page.locator('.painful-btn').first()).toHaveAttribute('data-level', '-1');
  } finally {
    await Promise.all([original.context.close(), restored?.context.close()]);
  }
});

test('native JSON restores exact timestamp, original ratings, notes, medications and settings', async ({ browser, baseURL }) => {
  const original = await openApp(browser, baseURL);
  let restored;
  try {
    const page = original.page;
    await expect(page.locator('.painful-btn').first()).toHaveAttribute('data-level', '-1');
    await page.locator('.painful-btn').first().click(); // 0 is a deliberate observed zero.
    await page.locator('#notes').fill('Synthetic "quoted", note\nsecond line 🐈');
    await page.locator('#medications').fill('Synthetic medication');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#save-status')).toHaveText('✓ Saved');
    await page.evaluate(async () => RAapp.setSetting('synthetic', { flag: true }));
    const before = await page.evaluate(async () => RAapp.backup.create(await RAapp.getBackupSnapshot()));
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save Backup (JSON)' }).click();
    const download = await downloading;
    const backup = await fs.readFile(await download.path());
    expect(JSON.parse(backup)).toEqual(before);
    restored = await openApp(browser, baseURL);
    restored.page.on('dialog', dialog => dialog.accept());
    await restored.page.locator('#backup-file').setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/json', buffer: backup });
    await expect(restored.page.locator('#backup-status')).toHaveText(/Restored 1 day/);
    await restored.page.reload();
    await expect(restored.page.locator('#notes')).toHaveValue('Synthetic "quoted", note\nsecond line 🐈');
    expect(await restored.page.evaluate(async () => RAapp.backup.create(await RAapp.getBackupSnapshot()))).toEqual(before);
    // Unsupported versions are rejected before asking for confirmation or changing anything.
    await restored.page.locator('#backup-file').setInputFiles({name:'future.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({...before,version:2}))});
    await expect(restored.page.locator('#backup-status')).toHaveText(/Unsupported backup version/);
    expect(await restored.page.evaluate(async () => RAapp.backup.create(await RAapp.getBackupSnapshot()))).toEqual(before);
    // Navigating an unsaved neighboring day neither copies nor creates a record.
    await restored.page.locator('#prev-day').click();
    await expect(restored.page.locator('.painful-btn').first()).toHaveAttribute('data-level', '-1');
    expect(await restored.page.evaluate(async () => RAapp.backup.create(await RAapp.getBackupSnapshot()))).toEqual(before);
  } finally {
    await Promise.all([original.context.close(), restored?.context.close()]);
  }
});

test('legacy CSV to native JSON to fresh database preserves all newline forms', async ({ browser, baseURL }) => {
  const original = await openApp(browser, baseURL);
  let restored;
  try {
    const note = 'First, "quoted"\r\n2026-06-12, still a note\rBare CR\nLF 🐈';
    const medication = 'Synthetic, "quoted"\r\nsecond\rthird\nfourth';
    const quote = value => '"' + value.replace(/"/g, '""') + '"';
    const csv = ['date,left_knee_swollen,left_knee_painful,medications,notes',
      ['2026-06-14', '-1', '0', quote(medication), quote(note)].join(',')].join('\n');
    await original.page.locator('#import-file').setInputFiles({
      name: 'synthetic-legacy.csv', mimeType: 'text/csv', buffer: Buffer.from(csv)
    });
    await expect(original.page.locator('#import-status')).toHaveText('✓ Imported 1 day(s)');
    const before = await original.page.evaluate(async () => RAapp.backup.create(await RAapp.getBackupSnapshot()));
    expect(before.data).toHaveLength(1);
    expect(before.data[0]).toMatchObject({ date: '2026-06-14', notes: note, medications: medication,
      provenance: 'unknown', joints: { left_knee: { swollen: -1, painful: 0 } } });
    const downloading = original.page.waitForEvent('download');
    await original.page.getByRole('button', { name: 'Save Backup (JSON)' }).click();
    const download = await downloading;
    const bytes = await fs.readFile(await download.path());
    expect(JSON.parse(bytes)).toEqual(before);
    restored = await openApp(browser, baseURL);
    restored.page.on('dialog', dialog => dialog.accept());
    await restored.page.locator('#backup-file').setInputFiles({
      name: download.suggestedFilename(), mimeType: 'application/json', buffer: bytes
    });
    await expect(restored.page.locator('#backup-status')).toHaveText(/Restored 1 day/);
    await restored.page.reload();
    expect(await restored.page.evaluate(async () => RAapp.backup.create(await RAapp.getBackupSnapshot()))).toEqual(before);
  } finally {
    await Promise.all([original.context.close(), restored?.context.close()]);
  }
});


test('native JSON replacement cancels safely, then replaces nonempty days and settings', async ({ browser, baseURL }) => {
  const source = await openApp(browser, baseURL);
  let target;
  try {
    await source.page.locator('#notes').fill('Synthetic incoming day');
    await source.page.locator('#save-btn').click();
    await expect(source.page.locator('#save-status')).toHaveText('✓ Saved');
    await source.page.evaluate(() => RAapp.setSetting('incoming', 'new value'));
    const downloadReady = source.page.waitForEvent('download');
    await source.page.getByRole('button', { name: 'Save Backup (JSON)' }).click();
    const download = await downloadReady;
    const bytes = await fs.readFile(await download.path());
    const incoming = JSON.parse(bytes);

    target = await openApp(browser, baseURL);
    const page = target.page;
    await page.locator('#prev-day').click();
    await expect(page.locator('#current-date')).toHaveText('Sun, Jun 14, 2026');
    await expect(page.locator('#save-btn')).toBeEnabled();
    await page.locator('#notes').fill('Synthetic existing day');
    await page.locator('#save-btn').click();
    await expect(page.locator('#save-status')).toHaveText('✓ Saved');
    await page.evaluate(() => RAapp.setSetting('existing', 'old value'));
    const snapshot = () => page.evaluate(async () => RAapp.backup.create(await RAapp.getBackupSnapshot()));
    const before = await snapshot();
    expect(before.data.map(day => day.date)).toEqual([yesterday]);
    expect(before.settings).toEqual([{ key: 'existing', value: 'old value' }]);

    let confirmReplacement = false;
    const dialogs = [];
    page.on('dialog', async dialog => {
      dialogs.push(dialog.message());
      if (confirmReplacement && dialog.message().startsWith('Replace ALL existing data?')) {
        await dialog.accept();
      } else {
        await dialog.dismiss();
      }
    });
    const restore = () => page.locator('#backup-file').setInputFiles({
      name: download.suggestedFilename(), mimeType: 'application/json', buffer: bytes
    });

    await restore();
    await expect(page.locator('#backup-status')).toHaveText('Restore cancelled; no data changed.');
    expect(dialogs).toHaveLength(2);
    expect(dialogs[0]).toContain('download a backup of the current data');
    expect(dialogs[1]).toContain('not a merge');
    expect(await snapshot()).toEqual(before);
    await expect(page.locator('#notes')).toHaveValue('Synthetic existing day');

    confirmReplacement = true;
    await restore();
    await expect(page.locator('#backup-status')).toHaveText(/Restored 1 day/);
    expect(dialogs).toHaveLength(4);
    await page.reload();
    await expect(page.locator('#notes')).toHaveValue('Synthetic incoming day');
    expect(await snapshot()).toEqual(incoming);
  } finally {
    await Promise.all([source.context.close(), target?.context.close()]);
  }
});
