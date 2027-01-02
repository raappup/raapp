(function() {
  'use strict';
  const model = 'swollen-painful-v1';
  const allowed = new Set([-1, 0, 1, 2, 3]);
  const provenance = new Set(['recorded', 'backfilled', 'unknown']);
  const knownJoints = new Set(RAapp.JOINT_KEYS);
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

  function require(condition, message) {
    if (!condition) throw new Error(message);
  }

  function object(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
  }

  function fields(value, mandatory, optional = []) {
    return object(value) &&
      mandatory.every(key => own(value, key)) &&
      Object.keys(value).every(key => mandatory.includes(key) || optional.includes(key));
  }

  function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(value + 'T00:00:00Z');
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
  }

  // JSON-safe settings values only. Reject rather than silently discard values.
  function isJson(value, seen = new Set()) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    if (!value || typeof value !== 'object' || seen.has(value)) return false;
    if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype &&
        Object.getPrototypeOf(value) !== null) return false;
    seen.add(value);
    const ok = Array.isArray(value) ? Object.keys(value).length === value.length &&
      value.every(v => isJson(v, seen)) : Object.values(value).every(v => isJson(v, seen));
    seen.delete(value);
    return ok;
  }

  function validateDay(day, i) {
    const label = 'Day ' + (i + 1);
    require(fields(day, ['date','ratingModel','provenance','joints','medications','notes','updatedAt']),
      label + ' has missing or unsupported fields');
    require(validDate(day.date), label + ' has an invalid date');
    require(day.ratingModel === model, label + ' uses an unsupported rating model');
    require(provenance.has(day.provenance), label + ' has invalid provenance');
    require(object(day.joints), label + ' has invalid joints');
    for (const [key, value] of Object.entries(day.joints)) {
      require(knownJoints.has(key), label + ' has an unsupported joint');
      require(fields(value, ['swollen', 'painful']) &&
        allowed.has(value.swollen) && allowed.has(value.painful), label + ' has an invalid joint rating');
    }
    require(typeof day.medications === 'string' && typeof day.notes === 'string',
      label + ' has invalid text fields');
    require(day.updatedAt === null || (typeof day.updatedAt === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(day.updatedAt) &&
      !isNaN(Date.parse(day.updatedAt)) &&
      new Date(day.updatedAt).toISOString() === day.updatedAt), label + ' has invalid timestamp');
  }

  function validate(backup) {
    require(object(backup), 'Backup must be a JSON object');
    require(backup.version === 1, 'Unsupported backup version; no data changed');
    require(fields(backup, ['version', 'data', 'settings']) &&
      Array.isArray(backup.data) && Array.isArray(backup.settings), 'Invalid backup structure');
    const dates = new Set();
    backup.data.forEach((day, i) => {
      validateDay(day, i);
      require(!dates.has(day.date), 'Repeated observation date');
      dates.add(day.date);
    });
    const keys = new Set();
    backup.settings.forEach(setting => {
      require(fields(setting, ['key', 'value']) && typeof setting.key === 'string' &&
        setting.key.length > 0 && isJson(setting.value), 'Invalid backup setting');
      require(!keys.has(setting.key), 'Repeated setting key');
      keys.add(setting.key);
    });
    return backup;
  }

  function create(snapshot) {
    // Missing metadata on pre-v1 records has unknown provenance, not invented history.
    // Preserve all original measurement values and timestamps. Missing dates remain absent.
    const data = snapshot.days.map(day => {
      require(fields(day, ['date', 'joints', 'medications', 'notes'],
        ['updatedAt','ratingModel','provenance']), 'Stored day has unexpected fields');
      return {
        date: day.date, ratingModel: own(day,'ratingModel') ? day.ratingModel : model,
        provenance: own(day,'provenance') ? day.provenance : 'unknown',
        joints: day.joints, medications: day.medications, notes: day.notes,
        updatedAt: own(day,'updatedAt') ? day.updatedAt : null
      };
    });
    return validate({ version: 1, data, settings: snapshot.settings });
  }

  function parse(text) {
    let backup;
    try { backup = JSON.parse(text); }
    catch (_) { throw new Error('Invalid JSON backup; no data changed'); }
    return validate(backup);
  }

  function describe(backup) {
    const dates = backup.data.map(day => day.date).sort();
    return dates.length ? dates.length + ' day(s), ' + dates[0] + ' through ' + dates[dates.length - 1] : '0 days';
  }

  function recovery(snapshot) {
    // Legacy parseInt could store Infinity for enormous CSV cells. JSON itself
    // cannot encode it. Preserve those scalars explicitly along their paths.
    const specialValues = [];
    const seen = new Set();
    function visit(value, path) {
      if (value === undefined || (typeof value === 'number' &&
          (!Number.isFinite(value) || Object.is(value, -0)))) {
        specialValues.push({ path, type: value === undefined ? 'undefined' :
          Object.is(value, -0) ? '-0' : String(value) });
        return null;
      }
      if (value === null || ['string','boolean','number'].includes(typeof value)) return value;
      require(value && typeof value === 'object' && !seen.has(value) &&
        (Array.isArray(value) || object(value)), 'Unsupported stored value; cannot create a lossless recovery file');
      seen.add(value);
      let result;
      if (Array.isArray(value)) {
        require(Object.keys(value).length === value.length, 'Cannot recover a sparse array');
        result = value.map((v, i) => visit(v, [...path, i]));
      } else {
        result = Object.create(null);
        for (const key of Object.keys(value)) result[key] = visit(value[key], [...path, key]);
      }
      seen.delete(value);
      return result;
    }
    const exact = visit(snapshot, []);
    const raw = { format: 'raapp-raw-recovery-v1', days: exact.days, settings: exact.settings };
    if (specialValues.length) raw.specialValues = specialValues;
    return raw;
  }

  function compareSnapshots(a, b) {
    return JSON.stringify(recovery(a)) === JSON.stringify(recovery(b));
  }

  RAapp.backup = { create, parse, validate, describe, recovery, compareSnapshots, validDate };
})();

(function() {
  const db = new Dexie('RAapp');
  RAapp.backupFilenamePrefix = db.name === 'RAapp-beta' ? 'raapp-beta-backup-v1-' : 'raapp-backup-v1-';

  db.version(1).stores({
    days: 'date',
    settings: 'key'
  });

  RAapp.saveDay = async function(date, data) {
    await db.days.put({
      date,
      joints: data.joints,
      medications: data.medications || '',
      notes: data.notes || '',
      updatedAt: new Date().toISOString(),
      ratingModel: 'swollen-painful-v1',
      provenance: data.provenance || 'unknown'
    });
  };

  RAapp.getDay = async function(date) {
    return await db.days.get(date);
  };

  RAapp.getAllDays = async function() {
    return await db.days.orderBy('date').toArray();
  };

  RAapp.getSetting = async function(key) {
    const row = await db.settings.get(key);
    return row ? row.value : null;
  };

  RAapp.setSetting = async function(key, value) {
    await db.settings.put({ key, value });
  };

  function readSnapshot() {
    return Promise.all([db.days.orderBy('date').toArray(), db.settings.orderBy('key').toArray()])
      .then(([days, settings]) => ({ days, settings }));
  }

  RAapp.getBackupSnapshot = function() {
    return db.transaction('r', db.days, db.settings, readSnapshot);
  };

  RAapp.restoreBackupSnapshot = function(backup, expectedSnapshot) {
    // Every write shares one transaction, so a failure restores the original contents.
    RAapp.backup.validate(backup);
    return db.transaction('rw', db.days, db.settings, async function() {
      const current = await readSnapshot();
      if (!RAapp.backup.compareSnapshots(current, expectedSnapshot)) {
        throw new Error('Data changed during restore preview; retry without replacing it.');
      }
      await db.days.clear();
      await db.settings.clear();
      await db.days.bulkAdd(backup.data);
      await db.settings.bulkAdd(backup.settings);
    });
  };
})();
