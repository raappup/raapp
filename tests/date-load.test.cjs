const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const today = '2026-06-15';
const yesterday = '2026-06-14';
const dayBefore = '2026-06-13';
const FixedDate = class extends Date {
  constructor(...args) { super(...(args.length ? args : [2026, 5, 15, 12])); }
};
const tick = () => new Promise(resolve => setImmediate(resolve));

// Run the actual app script with synthetic asynchronous reads/writes and a minimal DOM.
function startApp({ emptyYesterday = false } = {}) {
  const elements = new Map();
  const listeners = {};
  const errors = [];
  const writes = [];
  const pending = new Map();
  const days = new Map([
    [today, { date: today, notes: 'newer note', medications: 'newer meds', joints: {} }],
    [dayBefore, { date: dayBefore, notes: 'oldest note', medications: 'oldest meds', joints: {} }]
  ]);
  if (!emptyYesterday) {
    days.set(yesterday, { date: yesterday, notes: 'older note', medications: 'older meds', joints: {} });
  }
  function element() {
    return {
      style: {}, dataset: {}, classList: { add() {}, remove() {} },
      value: '', disabled: false, textContent: '',
      appendChild() {},
      addEventListener(type, callback) { this[type] = callback; }
    };
  }
  function el(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  }
  const context = vm.createContext({
    window: {}, Date: FixedDate,
    document: {
      getElementById: el, createElement: element, querySelector() { return null; },
      addEventListener(type, callback) { listeners[type] = callback; }
    },
    console: { error(...args) { errors.push(args[0]); } },
    setTimeout() {}
  });
  for (const file of ['joints.js', 'app.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', file), 'utf8'), context);
    if (file === 'joints.js') {
      Object.assign(context.window.RAapp, {
        getDay: async date => {
          const read = pending.get(date);
          if (read) {
            pending.delete(date);
            await read.promise;
          }
          return days.get(date);
        },
        saveDay: async (date, data) => {
          writes.push(date);
          days.set(date, structuredClone({ date, ...data }));
        },
        getAllDays: async () => [...days.values()]
      });
    }
  }
  function hold(date) {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    pending.set(date, { promise });
    return { release: resolve, fail: () => reject(new Error('synthetic read failure')) };
  }
  listeners.DOMContentLoaded();
  return { el, days, writes, errors, hold };
}

function assertUnavailable(app) {
  assert.equal(app.el('save-btn').disabled, true);
  assert.equal(app.el('day-entry').disabled, true);
  assert.equal(app.el('day-entry').hidden, true);
  assert.equal(app.el('day-load-status').hidden, false);
  assert.match(app.el('day-load-message').textContent, /Could not load this day/);
  assert.equal(app.el('retry-day').hidden, false);
}

for (const emptyYesterday of [false, true]) {
  test('failed ' + (emptyYesterday ? 'fallback' : 'selected-day') + ' read is safe and retryable', async () => {
    const app = startApp({ emptyYesterday });
    await tick();
    assert.equal(app.el('notes').value, 'newer note');
    const before = structuredClone([...app.days]);
    const failed = app.hold(emptyYesterday ? dayBefore : yesterday);
    app.el('prev-day-bottom').click();
    assert.equal(app.el('day-entry').disabled, true);
    assert.equal(app.el('save-btn').disabled, true);
    await tick(); // ensure even a fallback read has begun
    failed.fail();
    await tick();

    assert.match(app.el('current-date').textContent, /Jun 14/);
    assert.equal(app.el('current-date-bottom').textContent, app.el('current-date').textContent);
    assertUnavailable(app);
    // Invoke the listener directly, as well as testing the disabled state.
    await app.el('save-btn').click();
    assert.deepEqual(app.writes, []);
    assert.deepEqual([...app.days], before);

    app.el('retry-day').click();
    await tick();
    assert.equal(app.el('day-entry').hidden, false);
    assert.equal(app.el('day-entry').disabled, false);
    assert.equal(app.el('day-load-status').hidden, true);
    assert.equal(app.el('save-btn').disabled, false);
    assert.equal(app.el('notes').value, emptyYesterday ? '' : 'older note');
    assert.equal(app.el('medications').value, emptyYesterday ? '' : 'older meds');
    assert.deepEqual([...app.days], before);
    app.el('notes').value = 'recovered note';
    await app.el('save-btn').click();
    assert.deepEqual(app.writes, [yesterday]);
    assert.equal(app.days.get(yesterday).notes, 'recovered note');
    assert.equal(app.days.get(today).notes, 'newer note');
  });
}

test('a superseded rejection cannot hide a successfully loaded newer selection', async () => {
  const app = startApp();
  await tick();
  const delayed = app.hold(yesterday);
  app.el('prev-day').click();
  app.el('next-day-bottom').click();
  await tick();
  delayed.fail();
  await tick();
  assert.match(app.el('current-date').textContent, /Jun 15/);
  assert.equal(app.el('notes').value, 'newer note');
  assert.equal(app.el('day-entry').hidden, false);
  assert.equal(app.el('day-entry').disabled, false);
  assert.equal(app.el('day-load-status').hidden, true);
  assert.equal(app.el('save-btn').disabled, false);
  assert.deepEqual(app.errors, []);
});

test('a superseded successful read cannot clear the latest load error', async () => {
  const app = startApp();
  await tick();
  const delayed = app.hold(yesterday);
  app.el('prev-day').click();
  const failed = app.hold(today);
  app.el('next-day-bottom').click();
  failed.fail();
  await tick();
  delayed.release();
  await tick();
  assert.match(app.el('current-date').textContent, /Jun 15/);
  assertUnavailable(app);
  await app.el('save-btn').click();
  assert.deepEqual(app.writes, []);
  app.el('retry-day').click();
  await tick();
  assert.equal(app.el('notes').value, 'newer note');
  assert.equal(app.el('save-btn').disabled, false);
});
