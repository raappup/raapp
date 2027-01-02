(function() {
  const { JOINT_GROUPS, ALL_JOINTS, SEVERITY_LEVELS, SEVERITY_LABELS,
          SEVERITY_NAMES, defaultJointStatus, saveDay, getDay, getAllDays } = RAapp;

  let currentDate = todayString();
  let jointStatuses = {};
  let dayProvenance = 'unknown';
  let loadingDay = false;
  let backupBusy = false;
  let savingDay = false;

  function todayString() {
    const d = new Date();
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  function formatDateForDisplay(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return date.toLocaleDateString('en-US', {
      weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'
    });
  }

  function shiftDate(dateStr, days) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    date.setDate(date.getDate() + days);
    return date.getFullYear() + '-' +
      String(date.getMonth() + 1).padStart(2, '0') + '-' +
      String(date.getDate()).padStart(2, '0');
  }

  function renderJointGroups() {
    const container = document.getElementById('joints-container');
    container.innerHTML = '';

    for (const group of JOINT_GROUPS) {
      const section = document.createElement('section');
      section.className = 'joint-group';

      const heading = document.createElement('h2');
      heading.textContent = group.name;
      section.appendChild(heading);

      if (group.layout === 'grid') {
        section.appendChild(renderAnatomicalGrid(group));
      } else if (group.layout === 'paired') {
        section.appendChild(renderPairedGrid(group));
      } else {
        section.appendChild(renderWrapGrid(group));
      }

      container.appendChild(section);
    }
  }

  function renderAnatomicalGrid(group) {
    var table = document.createElement('div');
    table.className = 'anatomical-grid';
    table.style.gridTemplateColumns = 'auto repeat(' + group.columns.length + ', 1fr)';

    // Column headers
    var corner = document.createElement('div');
    corner.className = 'grid-header grid-corner';
    table.appendChild(corner);
    for (var c = 0; c < group.columns.length; c++) {
      var colHdr = document.createElement('div');
      colHdr.className = 'grid-header';
      colHdr.textContent = group.columns[c];
      table.appendChild(colHdr);
    }

    // Rows
    for (var r = 0; r < group.rows.length; r++) {
      var rowLabel = document.createElement('div');
      rowLabel.className = 'grid-row-label';
      rowLabel.textContent = group.rowLabels[r];
      table.appendChild(rowLabel);

      for (var c = 0; c < group.rows[r].length; c++) {
        var key = group.rows[r][c];
        if (key) {
          table.appendChild(makeJointCard(key, null));
        } else {
          var empty = document.createElement('div');
          empty.className = 'grid-empty';
          table.appendChild(empty);
        }
      }
    }

    return table;
  }

  function renderWrapGrid(group) {
    var grid = document.createElement('div');
    grid.className = 'joint-grid';
    for (var i = 0; i < group.joints.length; i++) {
      grid.appendChild(makeJointCard(group.joints[i].key, group.joints[i].label));
    }
    return grid;
  }

  function renderPairedGrid(group) {
    var grid = document.createElement('div');
    grid.className = 'paired-grid';
    for (var i = 0; i < group.pairs.length; i++) {
      var pair = group.pairs[i];
      grid.appendChild(makeWideJointCard(pair.left.key, pair.left.label));
      grid.appendChild(makeWideJointCard(pair.right.key, pair.right.label));
    }
    return grid;
  }

  function makeWideJointCard(key, label) {
    var card = document.createElement('div');
    card.className = 'joint-card-wide';
    card.dataset.key = key;

    var name = document.createElement('div');
    name.className = 'joint-name';
    name.textContent = label;
    card.appendChild(name);

    var controls = document.createElement('div');
    controls.className = 'joint-controls-wide';

    for (var d = 0; d < 2; d++) {
      var dim = d === 0 ? 'swollen' : 'painful';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'severity-btn ' + dim + '-btn';
      btn.dataset.key = key;
      btn.dataset.dimension = dim;
      btn.dataset.level = '0';
      btn.textContent = (dim === 'swollen' ? 'S' : 'P') + ': 0';
      (function(k, dm) {
        btn.addEventListener('click', function() { cycleSeverity(k, dm); });
      })(key, dim);
      controls.appendChild(btn);
    }

    card.appendChild(controls);
    return card;
  }

  function makeJointCard(key, label) {
    var card = document.createElement('div');
    card.className = 'joint-card';
    card.dataset.key = key;

    if (label) {
      var name = document.createElement('div');
      name.className = 'joint-name';
      name.textContent = label;
      card.appendChild(name);
    }

    var controls = document.createElement('div');
    controls.className = 'joint-controls';

    for (var d = 0; d < 2; d++) {
      var dim = d === 0 ? 'swollen' : 'painful';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'severity-btn ' + dim + '-btn';
      btn.dataset.key = key;
      btn.dataset.dimension = dim;
      btn.dataset.level = '0';
      btn.textContent = (dim === 'swollen' ? 'S' : 'P') + ': 0';
      (function(k, dm) {
        btn.addEventListener('click', function() { cycleSeverity(k, dm); });
      })(key, dim);
      controls.appendChild(btn);
    }

    card.appendChild(controls);
    return card;
  }

  function cycleSeverity(key, dimension) {
    if (loadingDay || backupBusy) return;
    if (!jointStatuses[key]) jointStatuses[key] = defaultJointStatus();
    const current = jointStatuses[key][dimension];
    const idx = SEVERITY_LEVELS.indexOf(current);
    jointStatuses[key][dimension] = SEVERITY_LEVELS[(idx + 1) % SEVERITY_LEVELS.length];
    updateJointCard(key);
  }

  function updateJointCard(key) {
    var card = document.querySelector('.joint-card[data-key="' + key + '"]') ||
               document.querySelector('.joint-card-wide[data-key="' + key + '"]');
    if (!card) return;
    var status = jointStatuses[key] || defaultJointStatus();

    for (var d = 0; d < 2; d++) {
      var dim = d === 0 ? 'swollen' : 'painful';
      var btn = card.querySelector('.' + dim + '-btn');
      var level = status[dim];
      btn.dataset.level = String(level);
      btn.textContent = (dim === 'swollen' ? 'S' : 'P') + ': ' + SEVERITY_LABELS[level];
      btn.title = (dim === 'swollen' ? 'Swollen' : 'Painful') + ': ' + SEVERITY_NAMES[level];
    }
  }

  function updateAllJointCards() {
    for (const joint of ALL_JOINTS) {
      updateJointCard(joint.key);
    }
  }

  let dayLoad = 0;
  let loadedDayRequest = null;

  async function loadDay(date) {
    const request = ++dayLoad;
    currentDate = date;
    loadedDayRequest = null;
    loadingDay = true;

    const saveButton = document.getElementById('save-btn');
    const dayEntry = document.getElementById('day-entry');
    const loadStatus = document.getElementById('day-load-status');
    const loadMessage = document.getElementById('day-load-message');
    const retryButton = document.getElementById('retry-day');
    const saveStatus = document.getElementById('save-status');

    saveButton.disabled = true;
    dayEntry.disabled = true;
    dayEntry.hidden = false;
    loadStatus.hidden = false;
    loadMessage.textContent = 'Loading day…';
    retryButton.hidden = true;
    saveStatus.textContent = '';
    saveStatus.classList.remove('visible');

    const label = formatDateForDisplay(date);
    const atToday = date >= todayString();
    for (const suffix of ['', '-bottom']) {
      const display = document.getElementById('current-date' + suffix);
      const next = document.getElementById('next-day' + suffix);
      if (display) display.textContent = label;
      if (next) next.disabled = atToday;
    }

    // A pending or missing observation must never look like the preceding day's data.
    jointStatuses = {};
    for (const joint of ALL_JOINTS) jointStatuses[joint.key] = defaultJointStatus();
    document.getElementById('medications').value = '';
    document.getElementById('notes').value = '';
    dayProvenance = 'unknown';
    updateAllJointCards();

    try {
      const entry = await getDay(date);
      if (request !== dayLoad) return;
      if (entry) {
        for (const k of Object.keys(entry.joints || {})) {
          jointStatuses[k] = { swollen: entry.joints[k].swollen, painful: entry.joints[k].painful };
        }
        dayProvenance = entry.provenance || 'unknown';
        document.getElementById('medications').value = entry.medications || '';
        document.getElementById('notes').value = entry.notes || '';
      } else {
        dayProvenance = date === todayString() ? 'recorded' : 'backfilled';
      }
      updateAllJointCards();
      loadedDayRequest = request;
      loadingDay = false;
      dayEntry.disabled = backupBusy;
      loadStatus.hidden = true;
      saveButton.disabled = backupBusy || savingDay;
    } catch (err) {
      if (request !== dayLoad) return;
      console.error('Day load failed:', err);
      loadedDayRequest = null;
      saveButton.disabled = true;
      dayEntry.disabled = true;
      dayEntry.hidden = true;
      loadStatus.hidden = false;
      loadMessage.textContent = 'Could not load this day. Your saved data has not been changed.';
      retryButton.hidden = false;
    }
  }

  async function save() {
    if (loadingDay || backupBusy || savingDay || loadedDayRequest !== dayLoad) return;
    const request = loadedDayRequest;
    const date = currentDate;
    savingDay = true;
    document.getElementById('save-btn').disabled = true;
    try {
      var data = {
        joints: {},
        provenance: dayProvenance,
        medications: document.getElementById('medications').value,
        notes: document.getElementById('notes').value
      };
      for (var k of Object.keys(jointStatuses)) {
        data.joints[k] = { swollen: jointStatuses[k].swollen, painful: jointStatuses[k].painful };
      }

      await saveDay(date, data);
      if (request !== loadedDayRequest) return;

      var el = document.getElementById('save-status');
      el.textContent = '✓ Saved';
      el.style.color = '#16a34a';
      el.classList.add('visible');
      setTimeout(function() { if (request === loadedDayRequest) el.classList.remove('visible'); }, 2000);
    } catch (err) {
      console.error('Save failed:', err);
      if (request !== loadedDayRequest) return;
      var el = document.getElementById('save-status');
      el.textContent = '✗ Save failed: ' + err.message;
      el.style.color = '#dc2626';
      el.classList.add('visible');
    } finally {
      savingDay = false;
      document.getElementById('save-btn').disabled = loadingDay || backupBusy;
    }
  }

  document.addEventListener('DOMContentLoaded', function() {
    renderJointGroups();
    loadDay(todayString());

    for (const suffix of ['', '-bottom']) {
      document.getElementById('prev-day' + suffix)?.addEventListener('click', function() {
        loadDay(shiftDate(currentDate, -1));
      });
      document.getElementById('next-day' + suffix)?.addEventListener('click', function() {
        if (currentDate < todayString()) {
          loadDay(shiftDate(currentDate, 1));
        }
      });
    }

    document.getElementById('retry-day').addEventListener('click', function() {
      loadDay(currentDate);
    });
    document.getElementById('save-btn').addEventListener('click', save);
    document.getElementById('backup-btn').addEventListener('click', exportJSON);
    document.getElementById('backup-file').addEventListener('change', restoreJSON);
    document.getElementById('export-btn').addEventListener('click', exportCSV);
    document.getElementById('import-file').addEventListener('change', importCSV);
  });

  function backupStatus(message, failed) {
    const el = document.getElementById('backup-status');
    el.textContent = message;
    el.style.color = failed ? '#dc2626' : '#16a34a';
    el.classList.add('visible');
  }

  function downloadJSON(backup, recovery = false) {
    const blob = new Blob([JSON.stringify(backup, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = (recovery ? RAapp.backupFilenamePrefix.replace('backup-v1','raw-recovery-v1') : RAapp.backupFilenamePrefix) + todayString() + '.json';
    a.click();
    setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
  }

  async function exportJSON() {
    if (backupBusy || savingDay) return;
    try {
      const snapshot = await RAapp.getBackupSnapshot();
      try {
        const backup = RAapp.backup.create(snapshot);
        downloadJSON(backup);
        backupStatus('✓ Backup prepared: ' + RAapp.backup.describe(backup), false);
      } catch (err) {
        if (confirm('Some existing data does not match the native backup format. Save an unmodified recovery file instead? It is not directly restorable.')) {
          downloadJSON(RAapp.backup.recovery(snapshot), true);
          backupStatus('Raw recovery file prepared; native backup requires data correction.', true);
        } else throw err;
      }
    } catch (err) {
      backupStatus('✗ Backup failed: ' + err.message, true);
    }
  }

  async function restoreJSON(evt) {
    const file = evt.target.files[0];
    if (!file || backupBusy || savingDay) { evt.target.value = ''; return; }
    backupBusy = true;
    document.getElementById('day-entry').disabled = true;
    document.getElementById('save-btn').disabled = true;
    document.getElementById('backup-file').disabled = true;
    document.getElementById('import-file').disabled = true;
    try {
      const incoming = RAapp.backup.parse(await file.text());
      const snapshot = await RAapp.getBackupSnapshot();
      let existing;
      let raw = false;
      try { existing = RAapp.backup.create(snapshot); }
      catch (_) {
        existing = RAapp.backup.recovery(snapshot);
        raw = true;
      }
      const hasExisting = snapshot.days.length || snapshot.settings.length;
      if (hasExisting && confirm(raw ?
          'Current data contains unsupported records. Download a raw recovery file before replacement? This file is not directly restorable.' :
          'Before restoring, download a backup of the current data?')) {
        downloadJSON(existing, raw);
      }
      const question = (hasExisting ? 'Replace ALL existing data?\nCurrent: ' +
        (raw ? snapshot.days.length + ' row(s), including unsupported records' : RAapp.backup.describe(existing)) +
        '\n' : 'Restore this backup?\n') +
        'Incoming: ' + RAapp.backup.describe(incoming) +
        '\nSettings in backup: ' + incoming.settings.length +
        '\nThis replaces the entire saved dataset, not a merge.';
      if (!confirm(question)) {
        backupStatus('Restore cancelled; no data changed.', false);
        return;
      }
      await RAapp.restoreBackupSnapshot(incoming, snapshot);
      backupStatus('✓ Restored ' + RAapp.backup.describe(incoming), false);
      await loadDay(currentDate);
    } catch (err) {
      backupStatus('✗ Restore failed: ' + err.message, true);
    } finally {
      backupBusy = false;
      document.getElementById('day-entry').disabled = loadingDay;
      document.getElementById('save-btn').disabled = loadingDay || savingDay;
      document.getElementById('backup-file').disabled = false;
      document.getElementById('import-file').disabled = false;
      evt.target.value = '';
    }
  }

  async function exportCSV() {
    try {
      var days = await getAllDays();
      if (days.length === 0) {
        alert('No data to export.');
        return;
      }

      var jointKeys = ALL_JOINTS.map(function(j) { return j.key; });

      // Header row
      var headers = ['date'];
      for (var i = 0; i < jointKeys.length; i++) {
        headers.push(jointKeys[i] + '_swollen');
        headers.push(jointKeys[i] + '_painful');
      }
      headers.push('medications', 'notes');

      var rows = [headers.join(',')];

      for (var d = 0; d < days.length; d++) {
        var day = days[d];
        var cols = [day.date];
        for (var j = 0; j < jointKeys.length; j++) {
          var jk = jointKeys[j];
          var js = day.joints && day.joints[jk] ? day.joints[jk] : { swollen: -1, painful: -1 };
          cols.push(js.swollen ?? -1);
          cols.push(js.painful ?? -1);
        }
        cols.push(csvEscape(day.medications || ''));
        cols.push(csvEscape(day.notes || ''));
        rows.push(cols.join(','));
      }

      var blob = new Blob([rows.join('\n')], { type: 'text/csv' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'raapp-export-' + todayString() + '.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Export failed:', err);
      alert('Export failed: ' + err.message);
    }
  }

  function csvEscape(str) {
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  async function importCSV(evt) {
    var file = evt.target.files[0];
    if (!file || backupBusy || savingDay) { evt.target.value = ''; return; }

    var statusEl = document.getElementById('import-status');
    backupBusy = true;
    document.getElementById('day-entry').disabled = true;
    document.getElementById('save-btn').disabled = true;
    document.getElementById('backup-file').disabled = true;

    try {
      var text = await file.text();
      // Parse the entire file before saving anything. Quoted fields can span lines.
      var rows = parseCSV(text);
      if (rows.length < 2) {
        statusEl.textContent = '✗ CSV has no data rows';
        statusEl.style.color = '#dc2626';
        statusEl.classList.add('visible');
        return;
      }

      var headers = rows[0];
      var dateIdx = headers.indexOf('date');
      if (dateIdx === -1) {
        statusEl.textContent = '✗ CSV missing "date" column';
        statusEl.style.color = '#dc2626';
        statusEl.classList.add('visible');
        return;
      }

      // Reject inconsistent records before any existing day can be overwritten.
      var seenDates = new Set();
      var ratingIndices = [];
      for (var key of ALL_JOINTS.map(function(j) { return j.key; })) {
        for (var dim of ['swollen', 'painful']) {
          var idx = headers.indexOf(key + '_' + dim);
          if (idx !== -1) ratingIndices.push(idx);
        }
      }
      for (var rowIndex = 1; rowIndex < rows.length; rowIndex++) {
        var row = rows[rowIndex];
        var rowNumber = rowIndex + 1;
        if (row.length !== headers.length) {
          throw new Error('CSV row ' + rowNumber + ' has ' + row.length +
                          ' field(s); expected ' + headers.length);
        }
        var rowDate = row[dateIdx];
        if (RAapp.backup ? !RAapp.backup.validDate(rowDate) : !/^\d{4}-\d{2}-\d{2}$/.test(rowDate)) {
          throw new Error('CSV row ' + rowNumber + ' has an invalid date');
        }
        for (var ratingIndex of ratingIndices) {
          if (row[ratingIndex].trim() !== '' && !/^(-1|[0-3])$/.test(row[ratingIndex].trim())) {
            throw new Error('CSV row ' + rowNumber + ' has an invalid joint rating');
          }
        }
        if (seenDates.has(rowDate)) {
          throw new Error('CSV row ' + rowNumber + ' repeats date ' + rowDate);
        }
        seenDates.add(rowDate);
      }

      var jointKeys = ALL_JOINTS.map(function(j) { return j.key; });
      var imported = 0;

      for (var i = 1; i < rows.length; i++) {
        var cols = rows[i];
        var date = cols[dateIdx];
        if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

        var joints = {};
        for (var j = 0; j < jointKeys.length; j++) {
          var sIdx = headers.indexOf(jointKeys[j] + '_swollen');
          var pIdx = headers.indexOf(jointKeys[j] + '_painful');
          joints[jointKeys[j]] = {
            swollen: sIdx !== -1 && cols[sIdx].trim() !== '' ? Number(cols[sIdx]) : -1,
            painful: pIdx !== -1 && cols[pIdx].trim() !== '' ? Number(cols[pIdx]) : -1
          };
        }

        var medIdx = headers.indexOf('medications');
        var noteIdx = headers.indexOf('notes');

        await saveDay(date, {
          joints: joints,
          medications: medIdx !== -1 ? (cols[medIdx] || '') : '',
          notes: noteIdx !== -1 ? (cols[noteIdx] || '') : ''
        });
        imported++;
      }

      statusEl.textContent = '✓ Imported ' + imported + ' day(s)';
      statusEl.style.color = '#16a34a';
      statusEl.classList.add('visible');
      setTimeout(function() { statusEl.classList.remove('visible'); }, 3000);

      // Reload current day to reflect imported data
      loadDay(currentDate);
    } catch (err) {
      console.error('Import failed:', err);
      statusEl.textContent = '✗ Import failed: ' + err.message;
      statusEl.style.color = '#dc2626';
      statusEl.classList.add('visible');
    } finally {
      // Reset file input so the same file can be re-imported.
      backupBusy = false;
      document.getElementById('day-entry').disabled = loadingDay;
      document.getElementById('save-btn').disabled = loadingDay || savingDay;
      document.getElementById('backup-file').disabled = false;
      evt.target.value = '';
    }
  }

  function parseCSV(text) {
    // Some spreadsheet exports start with a UTF-8 byte-order mark.
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);

    var rows = [];
    var row = [];
    var field = '';
    var inQuotes = false;
    var afterQuote = false;
    var bareCRSeparatesRows = null;

    function finishField() {
      row.push(field);
      field = '';
      afterQuote = false;
    }

    function finishRow() {
      finishField();
      if (row.length > 1 || row[0].trim() !== '') rows.push(row);
      row = [];
    }

    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQuotes) {
        if (ch === '"' && text[i + 1] === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
          afterQuote = true;
        } else {
          field += ch;
        }
      } else if (ch === ',') {
        finishField();
      } else if (ch === '\n' || (ch === '\r' &&
                 (text[i + 1] === '\n' || bareCRSeparatesRows !== false))) {
        // The header tells us whether bare CR denotes a record break.
        // Legacy LF exports could leave a standalone CR unquoted inside a field.
        if (bareCRSeparatesRows === null) {
          bareCRSeparatesRows = ch === '\r' && text[i + 1] !== '\n';
        }
        finishRow();
        if (ch === '\r' && text[i + 1] === '\n') i++;
      } else if (afterQuote || (ch === '"' && field !== '')) {
        throw new Error('Unexpected character in CSV row ' + (rows.length + 1));
      } else if (ch === '"') {
        inQuotes = true;
      } else {
        field += ch;
      }
    }

    if (inQuotes) throw new Error('Unclosed quote in CSV row ' + (rows.length + 1));
    finishRow();
    return rows;
  }
})();
