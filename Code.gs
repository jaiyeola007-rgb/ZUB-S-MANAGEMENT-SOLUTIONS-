/**
 * KANO GOLD & TIN PROJECT - MONITORING SYSTEM (Google Apps Script)
 * Prepared by Dexter Roy Geoconsult Limited
 *
 * Container-bound script for the Google Sheet created from
 * Kano_Gold_Tin_Project_Dashboard.xlsx (File > Save as Google Sheets).
 *
 * SETUP (5 minutes)
 *  1. Upload the .xlsx to Google Drive, open it with Google Sheets, then File > Save as Google Sheets.
 *  2. In that Sheet: Extensions > Apps Script. Delete the default file contents and paste this file as Code.gs.
 *  3. Add an HTML file named exactly "Index" (File > + > HTML) and paste Index.html into it.
 *  4. Save, reload the Sheet. A "Kano Project" menu appears. Run Kano Project > Health check first.
 *  5. Web app: Deploy > New deployment > type "Web app" > Execute as: Me > Who has access: your choice
 *     (e.g. only people in your organisation). Share the /exec link with the project team.
 *
 * The script reads and writes only the sheets and cells documented below. Formulas, dropdowns and the
 * dashboard stay in the Sheet; the web app is a friendlier front end for the same data.
 */

// ----------------------------------------------------------------------------------------------
// Configuration - these match the workbook layout exactly. Do not rename sheets or move headers.
// ----------------------------------------------------------------------------------------------
var SHEETS = {
  SETUP: 'Setup',
  TRACKER: 'Tracker',
  BULK: 'Bulk Sampling Log',
  EXPL: 'Exploration Log',
  ECON: 'Commodity Economics',
  GATE: 'Gate Scoring',
  RISK: 'Risk Register'
};
var LAYOUT = {
  tracker: { first: 6, last: 120, cols: 19 },
  bulk: { first: 7, last: 506, cols: 22 },
  expl: { first: 7, last: 506, cols: 12 },
  risk: { first: 6, last: 45, cols: 11 }
};
var ASSETS = ['Gasawa', 'Shanono', 'Tin Project'];
var STATUSES = ['Completed', 'In Progress', 'Next Up', 'Pending', 'On Hold'];
var QC_FLAGS = ['Pass', 'Re-test', 'Fail'];
var WATER = ['Dry', 'Seepage', 'Flowing'];
var HOLE_TYPES = ['Trench', 'Auger', 'RC', 'Core', 'Rock Chip', 'Pit Channel'];
var RISK_STATUS = ['Open', 'Mitigating', 'Closed'];
var ECON_INPUT_ROWS = [7, 12, 14, 17, 19, 20, 22, 23, 24, 28]; // editable rows on Commodity Economics (cols C:E)
var ASSET_CODES = { 'Gasawa': 'GAS', 'Shanono': 'SHA', 'Tin Project': 'TIN' };

// ----------------------------------------------------------------------------------------------
// Menu and entry points
// ----------------------------------------------------------------------------------------------
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Kano Project')
    .addItem('Open dashboard (pop-up)', 'showDashboardDialog')
    .addItem('Health check', 'runHealthCheck')
    .addSeparator()
    .addItem('Send status email now', 'sendWeeklyStatus')
    .addItem('Install weekly Monday 07:00 status email', 'installWeeklyTrigger')
    .addItem('Remove status email schedule', 'removeTriggers')
    .addToUi();
}

function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Kano Gold & Tin Project - Dashboard')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function showDashboardDialog() {
  var html = HtmlService.createHtmlOutputFromFile('Index').setWidth(1280).setHeight(840);
  SpreadsheetApp.getUi().showModalDialog(html, 'Kano Gold & Tin Project - Dashboard');
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

// ----------------------------------------------------------------------------------------------
// Small helpers
// ----------------------------------------------------------------------------------------------
function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('Sheet "' + name + '" not found. Run Kano Project > Health check.');
  return sh;
}

function num_(v) {
  if (typeof v === 'number') return isNaN(v) ? null : v;
  if (v === '' || v === null || v === undefined) return null;
  var n = Number(v);
  return isNaN(n) ? null : n;
}

function iso_(v, tz) {
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) {
    return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  }
  return '';
}

function str_(v) {
  return v === null || v === undefined ? '' : String(v);
}

/** Stops text typed into the app from being interpreted as a formula by Sheets. */
function safe_(v) {
  var s = str_(v).trim();
  if (/^[=+\-@]/.test(s)) return "'" + s;
  return s;
}

function parseDate_(s, tz) {
  if (!s) return '';
  return Utilities.parseDate(String(s), tz, 'yyyy-MM-dd');
}

function requireIn_(value, allowed, label) {
  if (allowed.indexOf(value) === -1) throw new Error(label + ' must be one of: ' + allowed.join(', '));
  return value;
}

function requireNum_(value, label, min, max) {
  var n = num_(value);
  if (n === null) throw new Error(label + ' must be a number.');
  if (min !== undefined && n < min) throw new Error(label + ' must be at least ' + min + '.');
  if (max !== undefined && n > max) throw new Error(label + ' must be at most ' + max + '.');
  return n;
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/** First data row in [first,last] whose column A is empty. */
function nextFreeRow_(sh, first, last) {
  var vals = sh.getRange(first, 1, last - first + 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (str_(vals[i][0]).trim() === '') return first + i;
  }
  throw new Error('The log is full (rows ' + first + '-' + last + '). Archive older rows first.');
}

// ----------------------------------------------------------------------------------------------
// READ: everything the dashboard needs in one call
// ----------------------------------------------------------------------------------------------
function getDashboardData() {
  var tz = ss_().getSpreadsheetTimeZone();
  var meta = readSetup_(tz);
  var tasks = readTracker_(tz);
  var bulk = readBulk_(tz);
  var expl = readExpl_(tz);
  var risks = readRisks_();
  var econ = readEconomics_();
  var gate = readGate_();

  var total = tasks.length;
  var done = tasks.filter(function (t) { return t.status === 'Completed'; }).length;
  var active = tasks.filter(function (t) { return t.status === 'In Progress' || t.status === 'Next Up'; }).length;
  var overdue = tasks.filter(function (t) { return t.flag === 'OVERDUE'; }).length;
  var avgPct = total ? tasks.reduce(function (a, t) { return a + (t.pct || 0); }, 0) / total : 0;
  var budget = tasks.reduce(function (a, t) { return a + (t.budget || 0); }, 0);
  var actual = tasks.reduce(function (a, t) { return a + (t.actual || 0); }, 0);

  var tracks = ['Compliance', 'Bulk Sampling', 'Exploration', 'Processing & Production', 'Decision Gate', 'Investor & Expansion'].map(function (name) {
    var rows = tasks.filter(function (t) { return t.track === name; });
    return {
      name: name,
      count: rows.length,
      done: rows.filter(function (t) { return t.status === 'Completed'; }).length,
      active: rows.filter(function (t) { return t.status === 'In Progress'; }).length,
      avg: rows.length ? rows.reduce(function (a, t) { return a + (t.pct || 0); }, 0) / rows.length : 0
    };
  });

  var assets = ASSETS.map(function (name, i) {
    var rows = tasks.filter(function (t) { return t.asset === name; });
    var b = bulk.filter(function (x) { return x.asset === name && x.qc !== 'Fail'; });
    var e = expl.filter(function (x) { return x.asset === name && x.qc !== 'Fail'; });
    var col = i; // C,D,E on economics -> index 0..2
    function ev(row) { return econ.byRow[row] ? econ.byRow[row].values[col] : null; }
    var maxAu = 0, maxSn = 0;
    e.forEach(function (x) { if (x.au > maxAu) maxAu = x.au; if (x.sn > maxSn) maxSn = x.sn; });
    return {
      name: name,
      commodity: ev(6),
      tasks: rows.length,
      done: rows.filter(function (t) { return t.status === 'Completed'; }).length,
      avgPct: rows.length ? rows.reduce(function (a, t) { return a + (t.pct || 0); }, 0) / rows.length : 0,
      samples: ev(9),
      volume: b.reduce(function (a, x) { return a + (x.volume || 0); }, 0),
      grade: ev(10),
      gradeBasis: ev(11),
      revenue: ev(18),
      margin: ev(21),
      payback: ev(29),
      stressMargin: ev(33),
      assays: e.length,
      maxAu: maxAu,
      maxSn: maxSn,
      score: gate.weighted[i],
      rank: gate.rank[i],
      highRisks: risks.filter(function (r) { return r.asset === name && r.rating === 'High' && r.status !== 'Closed'; }).length
    };
  });

  var gates = ['G1', 'G2', 'G3'].map(function (id) {
    var t = tasks.filter(function (x) { return x.id === id; })[0];
    return t ? { id: id, name: t.activity.split(':')[0], planned: t.end, status: t.status, notes: t.notes } : { id: id, name: id, planned: '', status: '' };
  });

  return {
    meta: meta,
    kpis: { total: total, done: done, active: active, overdue: overdue, avgPct: avgPct, budget: budget, actual: actual },
    tracks: tracks,
    assets: assets,
    gates: gates,
    tasks: tasks,
    bulkRecent: bulk.slice(-15).reverse(),
    explRecent: expl.slice(-15).reverse(),
    risks: risks,
    econ: econ,
    gate: gate,
    lists: { assets: ASSETS, statuses: STATUSES, qc: QC_FLAGS, water: WATER, holeTypes: HOLE_TYPES, riskStatus: RISK_STATUS }
  };
}

function readSetup_(tz) {
  var sh = sheet_(SHEETS.SETUP);
  var v = sh.getRange(4, 2, 14, 1).getValues(); // B4:B17
  function at(row) { return v[row - 4][0]; }
  return {
    name: str_(at(4)),
    client: str_(at(5)),
    startDate: iso_(at(6), tz),
    week: num_(at(7)),
    gold: num_(at(10)),
    tin: num_(at(11)),
    fx: num_(at(12)),
    priceDate: iso_(at(13), tz),
    priceNote: str_(at(14)),
    shock: num_(at(15)),
    minSamples: num_(at(16)),
    share: num_(at(17)),
    today: Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd')
  };
}

function readTracker_(tz) {
  var L = LAYOUT.tracker;
  var v = sheet_(SHEETS.TRACKER).getRange(L.first, 1, L.last - L.first + 1, L.cols).getValues();
  var out = [];
  for (var i = 0; i < v.length; i++) {
    var r = v[i];
    if (str_(r[4]).trim() === '') continue;
    out.push({
      row: L.first + i, id: str_(r[0]), phase: str_(r[1]), asset: str_(r[2]), track: str_(r[3]),
      activity: str_(r[4]), deliverable: str_(r[5]), dependency: str_(r[6]), owner: str_(r[7]),
      startWk: num_(r[8]), dur: num_(r[9]), start: iso_(r[10], tz), end: iso_(r[11], tz),
      status: str_(r[12]), pct: num_(r[13]) || 0, budget: num_(r[14]) || 0, actual: num_(r[15]) || 0,
      variance: num_(r[16]), flag: str_(r[17]), notes: str_(r[18])
    });
  }
  return out;
}

function readBulk_(tz) {
  var L = LAYOUT.bulk;
  var v = sheet_(SHEETS.BULK).getRange(L.first, 1, L.last - L.first + 1, L.cols).getValues();
  var out = [];
  for (var i = 0; i < v.length; i++) {
    var r = v[i];
    if (str_(r[0]).trim() === '') continue;
    out.push({
      row: L.first + i, id: str_(r[0]), date: iso_(r[1], tz), asset: str_(r[2]), commodity: str_(r[3]), pit: str_(r[4]),
      volume: num_(r[10]), overburden: num_(r[11]), mass: num_(r[12]), snPct: num_(r[13]),
      grade: num_(r[14]), unit: str_(r[15]), clay: num_(r[17]), water: str_(r[18]), team: str_(r[19]), qc: str_(r[20]), notes: str_(r[21])
    });
  }
  return out;
}

function readExpl_(tz) {
  var L = LAYOUT.expl;
  var v = sheet_(SHEETS.EXPL).getRange(L.first, 1, L.last - L.first + 1, L.cols).getValues();
  var out = [];
  for (var i = 0; i < v.length; i++) {
    var r = v[i];
    if (str_(r[0]).trim() === '') continue;
    out.push({
      row: L.first + i, id: str_(r[0]), date: iso_(r[1], tz), asset: str_(r[2]), type: str_(r[3]),
      from: num_(r[4]), to: num_(r[5]), interval: num_(r[6]), au: num_(r[7]) || 0, sn: num_(r[8]) || 0,
      lab: str_(r[9]), notes: str_(r[10]), qc: str_(r[11])
    });
  }
  return out;
}

function readRisks_() {
  var L = LAYOUT.risk;
  var v = sheet_(SHEETS.RISK).getRange(L.first, 1, L.last - L.first + 1, L.cols).getValues();
  var out = [];
  for (var i = 0; i < v.length; i++) {
    var r = v[i];
    if (str_(r[3]).trim() === '') continue;
    out.push({
      row: L.first + i, id: str_(r[0]), asset: str_(r[1]), category: str_(r[2]), risk: str_(r[3]),
      likelihood: num_(r[4]), impact: num_(r[5]), score: num_(r[6]), rating: str_(r[7]),
      mitigation: str_(r[8]), owner: str_(r[9]), status: str_(r[10])
    });
  }
  return out;
}

function readEconomics_() {
  var v = sheet_(SHEETS.ECON).getRange(5, 1, 38, 6).getValues(); // rows 5..42
  var rows = [], byRow = {};
  for (var row = 6; row <= 38; row++) {
    var r = v[row - 5];
    var o = {
      row: row, label: str_(r[0]), unit: str_(r[1]),
      values: [r[2], r[3], r[4]].map(function (x) { return typeof x === 'number' ? x : str_(x); }),
      note: str_(r[5]), editable: ECON_INPUT_ROWS.indexOf(row) !== -1
    };
    rows.push(o);
    byRow[row] = o;
  }
  return {
    rows: rows,
    byRow: byRow,
    tinParity: num_(v[41 - 5][2]),
    goldParity: num_(v[42 - 5][2])
  };
}

function readGate_() {
  var v = sheet_(SHEETS.GATE).getRange(7, 1, 15, 7).getValues(); // rows 7..21
  var criteria = [];
  for (var i = 0; i < 7; i++) {
    criteria.push({
      n: v[i][0], name: str_(v[i][1]), weight: num_(v[i][2]), how: str_(v[i][3]),
      scores: [v[i][4], v[i][5], v[i][6]].map(function (x) { return num_(x); }),
      auto: i === 0
    });
  }
  return {
    criteria: criteria,
    weightsTotal: num_(v[7][2]),
    weighted: [v[7][4], v[7][5], v[7][6]].map(function (x) { return typeof x === 'number' ? x : null; }),
    rank: [v[8][4], v[8][5], v[8][6]].map(function (x) { return typeof x === 'number' ? x : null; }),
    scored: [v[9][4], v[9][5], v[9][6]].map(str_),
    outcome: str_(v[12][2]),
    separation: str_(v[13][2]),
    commodityCall: str_(v[14][2])
  };
}

// ----------------------------------------------------------------------------------------------
// WRITE: tracker, field data, decision inputs, risks
// ----------------------------------------------------------------------------------------------
/** p: {id, status, pct (0-1), actual, notes, startWk?, dur?} */
function updateTask(p) {
  return withLock_(function () {
    var L = LAYOUT.tracker;
    var sh = sheet_(SHEETS.TRACKER);
    var ids = sh.getRange(L.first, 1, L.last - L.first + 1, 1).getValues();
    var row = -1;
    for (var i = 0; i < ids.length; i++) {
      if (str_(ids[i][0]) === str_(p.id)) { row = L.first + i; break; }
    }
    if (row === -1) throw new Error('Activity ' + p.id + ' not found.');
    requireIn_(p.status, STATUSES, 'Status');
    var pct = requireNum_(p.pct, '% complete', 0, 1);
    if (p.status === 'Completed') pct = 1;
    var actual = requireNum_(p.actual === '' || p.actual === null || p.actual === undefined ? 0 : p.actual, 'Actual spend', 0);
    sh.getRange(row, 13).setValue(p.status);   // M Status
    sh.getRange(row, 14).setValue(pct);        // N % Complete
    sh.getRange(row, 16).setValue(actual);     // P Actual spend
    sh.getRange(row, 19).setValue(safe_(p.notes)); // S Notes
    if (p.startWk !== undefined && p.startWk !== '' && p.startWk !== null) {
      sh.getRange(row, 9).setValue(requireNum_(p.startWk, 'Start week', 1, 104));
    }
    if (p.dur !== undefined && p.dur !== '' && p.dur !== null) {
      sh.getRange(row, 10).setValue(requireNum_(p.dur, 'Duration', 1, 104));
    }
    SpreadsheetApp.flush();
    return { ok: true, row: row };
  });
}

/**
 * p: {id?, date, asset, commodity, pit, easting?, northing?, length, width, depth, overburden?,
 *     mass, snPct?, clay?, water?, team?, qc, notes?}
 */
function addBulkSample(p) {
  return withLock_(function () {
    var tz = ss_().getSpreadsheetTimeZone();
    var L = LAYOUT.bulk;
    var sh = sheet_(SHEETS.BULK);
    var asset = requireIn_(p.asset, ASSETS, 'Asset');
    var commodity = requireIn_(p.commodity, ['Gold', 'Tin'], 'Commodity');
    if ((asset === 'Tin Project') !== (commodity === 'Tin')) {
      throw new Error('Commodity does not match the asset: Gasawa and Shanono are gold, the Tin Project is tin.');
    }
    var len = requireNum_(p.length, 'Length', 0.01);
    var wid = requireNum_(p.width, 'Width', 0.01);
    var dep = requireNum_(p.depth, 'Depth', 0.01);
    var mass = requireNum_(p.mass, 'Recovered mass', 0);
    var qc = requireIn_(p.qc || 'Pass', QC_FLAGS, 'QC flag');
    var water = p.water ? requireIn_(p.water, WATER, 'Water') : '';
    var snPct = commodity === 'Tin' && str_(p.snPct) !== '' ? requireNum_(p.snPct, 'Sn in concentrate', 0, 80) : '';
    var overburden = str_(p.overburden) !== '' ? requireNum_(p.overburden, 'Overburden', 0) : '';
    var clay = str_(p.clay) !== '' ? requireNum_(p.clay, 'Clay', 0, 100) : '';
    var east = str_(p.easting) !== '' ? requireNum_(p.easting, 'Easting') : '';
    var north = str_(p.northing) !== '' ? requireNum_(p.northing, 'Northing') : '';

    var row = nextFreeRow_(sh, L.first, L.last);
    var id = safe_(p.id);
    if (!id) {
      var existing = sh.getRange(L.first, 3, L.last - L.first + 1, 1).getValues().filter(function (r) { return r[0] === asset; }).length;
      id = ASSET_CODES[asset] + '-' + ('000' + (existing + 1)).slice(-3);
    }
    var date = p.date ? parseDate_(p.date, tz) : new Date();
    sh.getRange(row, 1, 1, 10).setValues([[id, date, asset, commodity, safe_(p.pit), east, north, len, wid, dep]]);   // A:J
    sh.getRange(row, 12, 1, 3).setValues([[overburden, mass, snPct]]);                                                // L:N
    sh.getRange(row, 18, 1, 5).setValues([[clay, water, safe_(p.team), qc, safe_(p.notes)]]);                        // R:V
    SpreadsheetApp.flush();
    var grade = sh.getRange(row, 15).getValue();
    return { ok: true, row: row, id: id, grade: typeof grade === 'number' ? grade : null };
  });
}

/** p: {id, date, asset, type, from, to, au?, sn?, lab?, notes?, qc} */
function addExplorationAssay(p) {
  return withLock_(function () {
    var tz = ss_().getSpreadsheetTimeZone();
    var L = LAYOUT.expl;
    var sh = sheet_(SHEETS.EXPL);
    var asset = requireIn_(p.asset, ASSETS, 'Asset');
    var type = requireIn_(p.type, HOLE_TYPES, 'Type');
    var from = requireNum_(p.from, 'From', 0);
    var to = requireNum_(p.to, 'To', 0);
    if (to <= from) throw new Error('"To" must be greater than "From".');
    var au = str_(p.au) !== '' ? requireNum_(p.au, 'Au', 0) : '';
    var sn = str_(p.sn) !== '' ? requireNum_(p.sn, 'Sn', 0, 80) : '';
    if (au === '' && sn === '') throw new Error('Enter an Au (g/t) and/or Sn (%) result.');
    var qc = requireIn_(p.qc || 'Pass', QC_FLAGS, 'QC flag');
    var id = safe_(p.id);
    if (!id) throw new Error('Sample / Hole ID is required.');
    var row = nextFreeRow_(sh, L.first, L.last);
    var date = p.date ? parseDate_(p.date, tz) : new Date();
    sh.getRange(row, 1, 1, 6).setValues([[id, date, asset, type, from, to]]);                    // A:F
    sh.getRange(row, 8, 1, 5).setValues([[au, sn, safe_(p.lab), safe_(p.notes), qc]]);          // H:L
    SpreadsheetApp.flush();
    return { ok: true, row: row };
  });
}

/** scores: {Gasawa:[6 values], Shanono:[6], 'Tin Project':[6]} for criteria 2-7. Blank clears. */
function saveGateScores(scores) {
  return withLock_(function () {
    var sh = sheet_(SHEETS.GATE);
    ASSETS.forEach(function (a, i) {
      var arr = scores[a];
      if (!arr || arr.length !== 6) throw new Error('Six scores are needed for ' + a + '.');
      var out = arr.map(function (x) {
        if (x === '' || x === null || x === undefined) return [''];
        return [requireNum_(x, 'Score for ' + a, 1, 10)];
      });
      sh.getRange(8, 5 + i, 6, 1).setValues(out);
    });
    SpreadsheetApp.flush();
    return { ok: true };
  });
}

/** weights: array of 7 fractions summing to 1. */
function saveGateWeights(weights) {
  return withLock_(function () {
    if (!weights || weights.length !== 7) throw new Error('Seven weights are needed.');
    var w = weights.map(function (x) { return requireNum_(x, 'Weight', 0, 1); });
    var total = w.reduce(function (a, b) { return a + b; }, 0);
    if (Math.abs(total - 1) > 0.001) throw new Error('Weights must total 100% (currently ' + Math.round(total * 1000) / 10 + '%).');
    sheet_(SHEETS.GATE).getRange(7, 3, 7, 1).setValues(w.map(function (x) { return [x]; }));
    SpreadsheetApp.flush();
    return { ok: true };
  });
}

/** m: {gold, tin, fx, priceDate (yyyy-MM-dd), note} */
function saveMarketInputs(m) {
  return withLock_(function () {
    var tz = ss_().getSpreadsheetTimeZone();
    var sh = sheet_(SHEETS.SETUP);
    sh.getRange(10, 2).setValue(requireNum_(m.gold, 'Gold price', 1));
    sh.getRange(11, 2).setValue(requireNum_(m.tin, 'Tin price', 1));
    sh.getRange(12, 2).setValue(requireNum_(m.fx, 'Exchange rate', 1));
    if (m.priceDate) sh.getRange(13, 2).setValue(parseDate_(m.priceDate, tz));
    if (m.note !== undefined) sh.getRange(14, 2).setValue(safe_(m.note));
    SpreadsheetApp.flush();
    return { ok: true };
  });
}

/** inputs: {"7":[c,d,e], "14":[c,d,e], ...} - only whitelisted rows are accepted. */
function saveEconInputs(inputs) {
  return withLock_(function () {
    var sh = sheet_(SHEETS.ECON);
    Object.keys(inputs).forEach(function (key) {
      var row = Number(key);
      if (ECON_INPUT_ROWS.indexOf(row) === -1) throw new Error('Row ' + row + ' is not an input row.');
      var vals = inputs[key];
      if (!vals || vals.length !== 3) throw new Error('Three values are needed for row ' + row + '.');
      var out = vals.map(function (x) { return requireNum_(x, 'Row ' + row, 0); });
      sh.getRange(row, 3, 1, 3).setValues([out]);
    });
    SpreadsheetApp.flush();
    return { ok: true };
  });
}

/** p: {asset, category, risk, likelihood, impact, mitigation, owner} */
function addRisk(p) {
  return withLock_(function () {
    var L = LAYOUT.risk;
    var sh = sheet_(SHEETS.RISK);
    var asset = p.asset === 'All Assets' ? 'All Assets' : requireIn_(p.asset, ASSETS.concat(['Priority 1 Site', 'Priority 2 Site']), 'Asset');
    if (!str_(p.risk).trim()) throw new Error('Describe the risk.');
    var li = requireNum_(p.likelihood, 'Likelihood', 1, 5);
    var im = requireNum_(p.impact, 'Impact', 1, 5);
    var row = nextFreeRow_(sh, L.first, L.last);
    var existing = sh.getRange(L.first, 1, L.last - L.first + 1, 1).getValues().filter(function (r) { return str_(r[0]) !== ''; }).length;
    sh.getRange(row, 1, 1, 6).setValues([['R' + (existing + 1), asset, safe_(p.category), safe_(p.risk), Math.round(li), Math.round(im)]]); // A:F
    sh.getRange(row, 9, 1, 3).setValues([[safe_(p.mitigation), safe_(p.owner), 'Open']]);                                                  // I:K
    SpreadsheetApp.flush();
    return { ok: true, row: row };
  });
}

function setRiskStatus(id, status) {
  return withLock_(function () {
    requireIn_(status, RISK_STATUS, 'Status');
    var L = LAYOUT.risk;
    var sh = sheet_(SHEETS.RISK);
    var ids = sh.getRange(L.first, 1, L.last - L.first + 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (str_(ids[i][0]) === str_(id)) {
        sh.getRange(L.first + i, 11).setValue(status);
        SpreadsheetApp.flush();
        return { ok: true };
      }
    }
    throw new Error('Risk ' + id + ' not found.');
  });
}

// ----------------------------------------------------------------------------------------------
// Health check
// ----------------------------------------------------------------------------------------------
function healthCheck() {
  var problems = [];
  var expect = [
    [SHEETS.SETUP, 'A4', 'Project name'],
    [SHEETS.SETUP, 'A10', 'Gold price (USD per troy oz)'],
    [SHEETS.TRACKER, 'E5', 'Activity / Milestone'],
    [SHEETS.TRACKER, 'M5', 'Status'],
    [SHEETS.BULK, 'A5', 'Sample ID'],
    [SHEETS.BULK, 'K5', 'Volume (m3)'],
    [SHEETS.BULK, 'U5', 'QC Flag'],
    [SHEETS.EXPL, 'A5', 'Sample / Hole ID'],
    [SHEETS.EXPL, 'L5', 'QC Flag'],
    [SHEETS.ECON, 'C5', 'Gasawa'],
    [SHEETS.ECON, 'E5', 'Tin Project'],
    [SHEETS.GATE, 'E6', 'Gasawa'],
    [SHEETS.GATE, 'G6', 'Tin Project'],
    [SHEETS.RISK, 'D5', 'Risk']
  ];
  expect.forEach(function (e) {
    var sh = ss_().getSheetByName(e[0]);
    if (!sh) { problems.push('Missing sheet: ' + e[0]); return; }
    var got = str_(sh.getRange(e[1]).getValue()).trim();
    if (got !== e[2]) problems.push(e[0] + '!' + e[1] + ' should read "' + e[2] + '" but reads "' + got + '".');
  });
  if (!problems.length) {
    try { getDashboardData(); } catch (err) { problems.push('Data read failed: ' + err.message); }
  }
  return { ok: problems.length === 0, problems: problems };
}

function runHealthCheck() {
  var r = healthCheck();
  SpreadsheetApp.getUi().alert(r.ok ? 'Health check passed. All sheets and headers match the expected layout.' :
    'Health check found problems:\n\n' + r.problems.join('\n'));
}

// ----------------------------------------------------------------------------------------------
// Weekly status email
// ----------------------------------------------------------------------------------------------
function sendWeeklyStatus() {
  var d = getDashboardData();
  var props = PropertiesService.getScriptProperties();
  var to = props.getProperty('STATUS_EMAILS') || Session.getEffectiveUser().getEmail();
  var tz = ss_().getSpreadsheetTimeZone();
  var today = d.meta.today;
  var soon = Utilities.formatDate(new Date(new Date().getTime() + 14 * 86400000), tz, 'yyyy-MM-dd');

  var overdue = d.tasks.filter(function (t) { return t.flag === 'OVERDUE'; });
  var upcoming = d.tasks.filter(function (t) {
    return t.status !== 'Completed' && t.start && t.start >= today && t.start <= soon;
  });
  var inProgress = d.tasks.filter(function (t) { return t.status === 'In Progress'; });

  function list(rows, empty) {
    if (!rows.length) return '<p style="color:#666">' + empty + '</p>';
    return '<ul>' + rows.map(function (t) {
      return '<li><b>' + esc_(t.id) + '</b> ' + esc_(t.asset) + ' - ' + esc_(t.activity) +
        ' <span style="color:#666">(' + esc_(t.owner) + (t.end ? ', due ' + t.end : '') + ')</span></li>';
    }).join('') + '</ul>';
  }

  var assetRows = d.assets.map(function (a) {
    return '<tr><td>' + esc_(a.name) + '</td><td align="right">' + a.samples + '</td><td align="right">' + (typeof a.grade === 'number' ? a.grade.toFixed(3) : '-') +
      '</td><td>' + esc_(a.gradeBasis) + '</td><td align="right">' + (typeof a.margin === 'number' ? '$' + a.margin.toFixed(2) : '-') +
      '</td><td align="right">' + (a.score === null ? 'n/a' : a.score.toFixed(2)) + '</td></tr>';
  }).join('');

  var html =
    '<div style="font-family:Arial,sans-serif;font-size:13px;color:#222;max-width:760px">' +
    '<h2 style="color:#1F3A4D;margin-bottom:2px">' + esc_(d.meta.name) + ' - weekly status</h2>' +
    '<div style="color:#666">Project week ' + d.meta.week + ' | ' + today + ' | Gold $' + Math.round(d.meta.gold) + '/oz | Tin $' + Math.round(d.meta.tin) + '/t</div>' +
    '<p><b>' + d.kpis.done + '</b> of <b>' + d.kpis.total + '</b> activities complete (' + Math.round(d.kpis.avgPct * 100) + '% average progress). ' +
    '<b style="color:' + (d.kpis.overdue ? '#B71C1C' : '#2E7D32') + '">' + d.kpis.overdue + ' overdue</b>.</p>' +
    '<p style="background:#FBF3D0;padding:8px;border-left:4px solid #C9A227"><b>Gate 1:</b> ' + esc_(d.gate.outcome) + '</p>' +
    '<h3>Assets</h3><table cellpadding="5" cellspacing="0" border="1" style="border-collapse:collapse;border-color:#ccc">' +
    '<tr style="background:#EEF2F5"><th>Asset</th><th>Samples</th><th>Head grade</th><th>Grade basis</th><th>Margin / m3</th><th>Gate score</th></tr>' + assetRows + '</table>' +
    '<h3>Overdue</h3>' + list(overdue, 'Nothing overdue.') +
    '<h3>Starting in the next 14 days</h3>' + list(upcoming, 'Nothing scheduled to start.') +
    '<h3>In progress</h3>' + list(inProgress, 'Nothing in progress.') +
    '<p style="color:#888;font-size:11px">Sent automatically from the project Google Sheet.</p></div>';

  MailApp.sendEmail({ to: to, subject: d.meta.name + ' - weekly status (week ' + d.meta.week + ')', htmlBody: html });
  return { ok: true, to: to };
}

function esc_(s) {
  return str_(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function installWeeklyTrigger() {
  removeTriggers();
  ScriptApp.newTrigger('sendWeeklyStatus').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(7).create();
  SpreadsheetApp.getUi().alert('Weekly status email scheduled for Mondays around 07:00 (spreadsheet time zone).\n\n' +
    'To send it to several people, add a Script Property named STATUS_EMAILS with comma-separated addresses ' +
    '(Project Settings > Script Properties). Otherwise it goes to the account that installed this trigger.');
}

function removeTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendWeeklyStatus') ScriptApp.deleteTrigger(t);
  });
}
