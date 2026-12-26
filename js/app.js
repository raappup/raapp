(function() {
  const { JOINT_GROUPS, ALL_JOINTS, SEVERITY_LEVELS, SEVERITY_LABELS,
          SEVERITY_NAMES, defaultJointStatus, saveDay, getDay, getAllDays } = RAapp;

  let currentDate = todayString();
  let jointStatuses = {};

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

    try {
      const entry = await getDay(date);
      if (request !== dayLoad) return;
      if (entry) {
        jointStatuses = {};
        for (const k of Object.keys(entry.joints)) {
          jointStatuses[k] = { swollen: entry.joints[k].swollen, painful: entry.joints[k].painful };
        }
        document.getElementById('medications').value = entry.medications || '';
        document.getElementById('notes').value = entry.notes || '';
      } else {
        const yesterday = shiftDate(date, -1);
        const prevEntry = await getDay(yesterday);
        if (request !== dayLoad) return;
        jointStatuses = {};
        if (prevEntry) {
          for (const k of Object.keys(prevEntry.joints)) {
            jointStatuses[k] = { swollen: prevEntry.joints[k].swollen, painful: prevEntry.joints[k].painful };
          }
        }
        document.getElementById('medications').value = '';
        document.getElementById('notes').value = '';
      }

      for (const joint of ALL_JOINTS) {
        if (!jointStatuses[joint.key]) {
          jointStatuses[joint.key] = defaultJointStatus();
        }
      }

      updateAllJointCards();
      loadedDayRequest = request;
      dayEntry.disabled = false;
      loadStatus.hidden = true;
      saveButton.disabled = false;
    } catch (err) {
      // An older request must not hide or re-enable the current day's form.
      if (request !== dayLoad) return;
      console.error('Day load failed:', err);
      // Keep Save disabled, collapse stale values, and allow a retry without leaving this date.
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
    // The date changes before its entry loads. Never save the previous day’s visible values.
    if (loadedDayRequest !== dayLoad) return;
    const request = loadedDayRequest;
    try {
      var data = {
        joints: {},
        medications: document.getElementById('medications').value,
        notes: document.getElementById('notes').value
      };
      for (var k of Object.keys(jointStatuses)) {
        data.joints[k] = { swollen: jointStatuses[k].swollen, painful: jointStatuses[k].painful };
      }

      await saveDay(currentDate, data);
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
    document.getElementById('export-btn').addEventListener('click', exportCSV);
    document.getElementById('import-file').addEventListener('change', importCSV);
  });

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
          var js = day.joints && day.joints[jk] ? day.joints[jk] : { swollen: 0, painful: 0 };
          cols.push(js.swollen);
          cols.push(js.painful);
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
    if (!file) return;

    var statusEl = document.getElementById('import-status');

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
      for (var rowIndex = 1; rowIndex < rows.length; rowIndex++) {
        var row = rows[rowIndex];
        var rowNumber = rowIndex + 1;
        if (row.length !== headers.length) {
          throw new Error('CSV row ' + rowNumber + ' has ' + row.length +
                          ' field(s); expected ' + headers.length);
        }
        var rowDate = row[dateIdx];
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
            swollen: sIdx !== -1 ? parseInt(cols[sIdx], 10) || 0 : 0,
            painful: pIdx !== -1 ? parseInt(cols[pIdx], 10) || 0 : 0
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
