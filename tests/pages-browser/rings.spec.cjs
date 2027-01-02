const { test, expect } = require('@playwright/test');
const path = require('node:path');
const dexie = path.join(path.dirname(require.resolve('dexie')), 'dexie.min.js');
const prod = '/raapp/';
const beta = '/raapp/beta/';
const cdn = 'https://unpkg.com/dexie@4/dist/dexie.min.js';

async function openRing(page, ring) {
  await page.clock.setFixedTime(new Date('2026-06-15T12:00:00Z'));
  await page.goto(ring);
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(
    new URL(ring + 'sw.js', page.url()).href);
  await expect.poll(() => page.evaluate(async () => {
    const db = window.RAapp;
    return !!db?.getAllDays && Array.isArray(await db.getAllDays());
  })).toBe(true);
}
async function saveNote(page, note) {
  await page.locator('#notes').fill(note);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => page.evaluate(async () => (await RAapp.getAllDays()).map(day => day.notes)))
    .toEqual([note]);
}
async function verifyNote(page, note) {
  await expect(page.locator('#notes')).toHaveValue(note);
  expect(await page.evaluate(async () => (await RAapp.getAllDays()).map(day => day.notes))).toEqual([note]);
}
test('same-origin built production and beta isolate saved entries and service worker caches', async ({ context, page }) => {
  // Deterministic online stand-in only for production's external CDN dependency.
  await context.route(cdn, route => route.fulfill({ path: dexie, contentType: 'text/javascript' }));
  const other = await context.newPage();
  await openRing(page, prod);
  await saveNote(page, 'Synthetic production');
  await openRing(other, beta);
  expect(await other.evaluate(() => RAapp.getAllDays())).toEqual([]);
  await saveNote(other, 'Synthetic beta');
  await page.reload();
  await verifyNote(page, 'Synthetic production');
  await other.reload();
  await verifyNote(other, 'Synthetic beta');
  const keys = await page.evaluate(() => caches.keys());
  expect(keys.filter(key => /^raapp-prod-/.test(key))).toHaveLength(1);
  expect(keys.filter(key => /^raapp-beta-/.test(key))).toHaveLength(1);
  const scopes = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map(r => new URL(r.scope).pathname).sort());
  expect(scopes).toEqual([prod, beta]);
});

test('built beta works after network is disabled and page is reloaded', async ({ context, page }) => {
  await openRing(page, beta);
  await saveNote(page, 'Synthetic offline beta');
  await context.setOffline(true);
  await page.reload();
  await verifyNote(page, 'Synthetic offline beta');
  await saveNote(page, 'Synthetic offline update');
  await page.reload();
  await verifyNote(page, 'Synthetic offline update');
});

