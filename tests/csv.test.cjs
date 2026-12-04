const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function startApp() {
  const listeners = {};
  const elements = new Map();
  const days = new Map();
  let download;

  function element() {
    return {
      style: {}, dataset: {}, classList: { add() {}, remove() {} },
      appendChild() {}, click() {},
      addEventListener(type, callback) { this[type] = callback; }
    };
  }

  const context = vm.createContext({
    window: {},
    document: {
      addEventListener(type, callback) { listeners[type] = callback; },
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, element());
        return elements.get(id);
      },
      createElement: element,
      querySelector() { return null; }
    },
    Blob,
    URL: {
      createObjectURL(blob) { download = blob; return 'blob:backup'; },
      revokeObjectURL() {}
    },
    console: { error() {} },
    setTimeout() {}
  });

  for (const file of ['joints.js', 'app.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', file), 'utf8'), context);
    if (file === 'joints.js') {
      Object.assign(context.window.RAapp, {
        saveDay: async (date, data) => days.set(date, structuredClone({ date, ...data })),
        getDay: async date => days.get(date),
        getAllDays: async () => [...days.values()]
      });
    }
  }
  listeners.DOMContentLoaded();

  return {
    days,
    jointKeys: [...context.window.RAapp.ALL_JOINTS].map(j => j.key),
    async export() {
      await elements.get('export-btn').click();
      return download.text();
    },
    async import(csv) {
      const target = { files: [new Blob([csv])], value: 'backup.csv' };
      await elements.get('import-file').change({ target });
      assert.equal(target.value, '');
      return elements.get('import-status').textContent;
    }
  };
}

test('export and import preserve dates, joint scores, and multiline text', async () => {
  const app = startApp();
  const joints = Object.fromEntries(app.jointKeys.map((key, i) =>
    [key, { swollen: i % 4, painful: i % 5 - 1 }]));
  const original = [
    {
      date: '2026-01-12', joints,
      medications: 'First, "quoted"\n\nSecond',
      notes: 'Symptoms\r\n2026-01-14, still part of the note\rLast line'
    },
    { date: '2026-01-13', joints, medications: 'First\rSecond', notes: '' }
  ];
  for (const day of original) app.days.set(day.date, day);
  const csv = await app.export();

  const restored = startApp();
  assert.equal(await restored.import(csv), '✓ Imported 2 day(s)');
  assert.deepEqual([...restored.days.values()], original);
});

test('imports an existing CRLF spreadsheet backup with a BOM and blank lines', async () => {
  const app = startApp();
  const header = 'date,' + app.jointKeys[0] + '_painful,medications,notes';
  const csv = '\uFEFF' + header + '\r\n\r\n2026-01-12,2,,"Line A\r\nLine B"\r\n';
  assert.equal(await app.import(csv), '✓ Imported 1 day(s)');
  const day = app.days.get('2026-01-12');
  assert.equal(day.joints[app.jointKeys[0]].painful, 2);
  assert.equal(day.medications, '');
  assert.equal(day.notes, 'Line A\r\nLine B');
});

test('an unclosed quote aborts the import before saving any rows', async () => {
  const app = startApp();
  const csv = 'date,notes\n2026-01-12,Valid\n2026-01-13,"Unclosed';
  assert.match(await app.import(csv), /Unclosed quote in CSV row 3/);
  assert.equal(app.days.size, 0);
});

const malformedBackups = [
  ['truncated row', '2026-01-12', /row 3 has 1 field\(s\); expected 3/],
  ['extra field', '2026-01-12,,note,extra', /row 3 has 4 field\(s\); expected 3/],
  ['duplicate date', '2026-01-13,,duplicate', /row 3 repeats date 2026-01-13/]
];

for (const [name, badRow, expectedError] of malformedBackups) {
  test('rejects: ' + name + ' before changing any saved day', async () => {
    const app = startApp();
    const original = {
      date: '2026-01-12',
      joints: { [app.jointKeys[0]]: { swollen: 3, painful: 2 } },
      medications: 'Existing medications',
      notes: 'Existing note'
    };
    app.days.set(original.date, structuredClone(original));
    const csv = ['date,medications,notes', '2026-01-13,,valid first row', badRow].join('\n');

    assert.match(await app.import(csv), expectedError);
    assert.deepEqual([...app.days.values()], [original]);
  });
}

test('restores an unquoted carriage return from a legacy LF backup', async () => {
  const app = startApp();
  const csv = 'date,medications,notes\n2026-01-12,,First\rSecond\n2026-01-13,,Next day';
  assert.equal(await app.import(csv), '✓ Imported 2 day(s)');
  assert.equal(app.days.get('2026-01-12').notes, 'First\rSecond');

  const fresh = startApp();
  assert.equal(await fresh.import(await app.export()), '✓ Imported 2 day(s)');
  assert.deepEqual([...fresh.days.values()], [...app.days.values()]);
});

test('recognizes CRLF boundaries without splitting a lone CR in a field', async () => {
  const app = startApp();
  const csv = 'date,notes\r\n2026-01-12,First\rSecond\r\n2026-01-13,Next day\r\n';
  assert.equal(await app.import(csv), '✓ Imported 2 day(s)');
  assert.equal(app.days.get('2026-01-12').notes, 'First\rSecond');
});

test('still accepts a file that uses bare CR for record separators', async () => {
  const app = startApp();
  const csv = 'date,notes\r2026-01-12,"First\rSecond"\r2026-01-13,Next day';
  assert.equal(await app.import(csv), '✓ Imported 2 day(s)');
  assert.equal(app.days.get('2026-01-12').notes, 'First\rSecond');
});
