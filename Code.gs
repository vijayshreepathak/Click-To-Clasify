const SCRIPT_PROPS = PropertiesService.getScriptProperties();

function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('ClickToClassify')
    .addItem('Open Sidebar', 'showSidebar')
    .addItem('Process Selected Rows', 'processSelectedRows')
    .addItem('View Logs', 'showLogs')
    .addToUi();
}

function showSidebar() {
  const html = HtmlService.createHtmlOutput(`
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body { font-family: Arial, sans-serif; padding: 12px; }
    .row { margin: 8px 0; }
    .status { margin-top: 12px; padding: 8px; background: #f6f8fa; border: 1px solid #ddd; }
    button { padding: 8px 12px; }
    label { display: flex; align-items: center; gap: 8px; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
  </style>
  <script>
    let pollHandle = null;
    function setStatus(s){
      document.getElementById('status').textContent = s;
    }
    function updateMetrics(){
      google.script.run.withSuccessHandler(function(m){
        const el = document.getElementById('metrics');
        el.textContent = JSON.stringify(m, null, 2);
      }).getServerStatus();
    }
    function startPolling(){
      if (pollHandle) clearInterval(pollHandle);
      pollHandle = setInterval(updateMetrics, 3000);
      updateMetrics();
    }
    function onProcess(){
      const forceRefresh = document.getElementById('force').checked;
      setStatus('Sending...');
      google.script.run.withSuccessHandler(function(resp){
        setStatus('Submitted. Waiting for results...');
        startPolling();
      }).withFailureHandler(function(err){
        setStatus('Error: ' + err);
      }).processSelectedRows(forceRefresh);
    }
    function onConfirm(){
      const rowId = prompt('Enter RowID to confirm classification:');
      if (!rowId) return;
      google.script.run.withSuccessHandler(function(){ alert('Confirmed.'); }).withFailureHandler(function(e){ alert('Error: '+e); }).confirmClassification(rowId);
    }
    window.addEventListener('load', startPolling);
  </script>
</head>
<body>
  <div class="row"><label><input id="force" type="checkbox" /> Force Refresh</label></div>
  <div class="row"><button onclick="onProcess()">Process Selected Rows</button></div>
  <div class="row"><button onclick="onConfirm()">Confirm Classification</button></div>
  <div class="status">
    <div><strong>Status</strong>: <span id="status">Idle</span></div>
    <pre id="metrics" style="white-space: pre-wrap"></pre>
  </div>
</body>
</html>
  `).setTitle('ClickToClassify');
  SpreadsheetApp.getUi().showSidebar(html);
}

function showLogs() {
  const m = getServerStatus();
  SpreadsheetApp.getUi().alert('Last 24h Metrics:\n' + JSON.stringify(m, null, 2));
}

function getServerStatus() {
  const url = getProp_('N8N_STATUS_URL');
  if (!url) return { error: 'Set N8N_STATUS_URL in Script Properties' };
  try {
    const res = UrlFetchApp.fetch(url, { method: 'get', muteHttpExceptions: true, followRedirects: true });
    const code = res.getResponseCode();
    if (code >= 200 && code < 300) return JSON.parse(res.getContentText() || '{}');
    return { error: 'Status HTTP ' + code };
  } catch(e) {
    return { error: String(e) };
  }
}

function processSelectedRows(forceRefresh) {
  const sheet = SpreadsheetApp.getActiveSheet();
  const range = sheet.getActiveRange();
  if (!range) throw new Error('No selection');
  const values = range.getValues();
  const headers = getHeaders_(sheet);
  const rows = [];
  for (let i = 0; i < values.length; i++) {
    const obj = rowToObject_(headers, values[i]);
    if (!obj['LinkedIn URL'] && !obj['Name']) continue;
    // attach RowID if present, else generate and write it back
    if (!obj['RowID']) {
      obj['RowID'] = Utilities.getUuid();
      const rowIndex = range.getRow() + i; // 1-based row index
      const colIndex = headers.indexOf('RowID') + 1;
      if (colIndex > 0) sheet.getRange(rowIndex, colIndex).setValue(obj['RowID']);
    }
    rows.push(obj);
    if (rows.length >= 20) break; // batching limit
  }
  if (rows.length === 0) throw new Error('No valid rows in selection');

  const payload = {
    nonce: genNonce_(),
    timestamp: new Date().toISOString(),
    rows: rows,
    forceRefresh: !!forceRefresh
  };
  recordNonce_(payload.nonce);
  const secret = getProp_('N8N_SHARED_SECRET');
  if (!secret) throw new Error('Set N8N_SHARED_SECRET in Script Properties');
  const signature = signPayload_(payload, secret);
  const url = getProp_('N8N_ORCHESTRATOR_URL');
  if (!url) throw new Error('Set N8N_ORCHESTRATOR_URL in Script Properties');

  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    headers: { 'X-Signature': signature },
    followRedirects: true,
    muteHttpExceptions: true
  });
  const code = res.getResponseCode();
  if (code < 200 || code >= 300) throw new Error('HTTP ' + code + ': ' + res.getContentText());
  // Orchestrator writes back asynchronously; optionally parse immediate response
  return { submitted: true };
}

function confirmClassification(rowId) {
  const payload = { nonce: genNonce_(), timestamp: new Date().toISOString(), rowID: rowId, status: 'Confirmed' };
  recordNonce_(payload.nonce);
  const secret = getProp_('N8N_SHARED_SECRET');
  const signature = signPayload_(payload, secret);
  const url = getProp_('N8N_VALIDATION_URL');
  if (!url) throw new Error('Set N8N_VALIDATION_URL in Script Properties');
  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    headers: { 'X-Signature': signature },
    followRedirects: true,
    muteHttpExceptions: true
  });
  const code = res.getResponseCode();
  if (code < 200 || code >= 300) throw new Error('HTTP ' + code + ': ' + res.getContentText());
}

function getHeaders_(sheet) {
  const headerRange = sheet.getRange(1, 1, 1, sheet.getLastColumn());
  return headerRange.getValues()[0].map(String);
}

function rowToObject_(headers, rowValues) {
  const o = {};
  headers.forEach((h, i) => o[h] = rowValues[i]);
  return o;
}

function signPayload_(payload, secret) {
  const canonical = JSON.stringify(canonicalize_(payload));
  const sigBytes = Utilities.computeHmacSha256Signature(canonical, secret);
  return bytesToHex_(sigBytes);
}

function canonicalize_(payload) {
  const orderedRows = (payload.rows || []).map(r => {
    const keys = ['RowID','Name','LinkedIn URL','Force Refresh','Last Run','Team','Hierarchy','Confidence','Reasoning','Status','Provenance'];
    const out = {};
    keys.forEach(k => { if (r.hasOwnProperty(k)) out[k] = r[k]; });
    // include extras in lexical order
    Object.keys(r).filter(k => keys.indexOf(k) === -1).sort().forEach(k => out[k] = r[k]);
    return out;
  });
  return { nonce: payload.nonce, timestamp: payload.timestamp, rows: orderedRows, forceRefresh: !!payload.forceRefresh };
}

function bytesToHex_(bytes) {
  return bytes.map(b => (b + 256).toString(16).slice(-2)).join('');
}

function genNonce_() {
  return Utilities.getUuid();
}

function recordNonce_(nonce) {
  const key = 'USED_NONCES';
  const now = Date.now();
  const ttlMs = 10 * 60 * 1000; // keep 10 minutes client-side to avoid quick replays
  let arr = [];
  try { arr = JSON.parse(SCRIPT_PROPS.getProperty(key) || '[]'); } catch(e) {}
  arr.push([nonce, now]);
  // purge old
  arr = arr.filter(([,ts]) => now - ts < ttlMs).slice(-200);
  SCRIPT_PROPS.setProperty(key, JSON.stringify(arr));
}

function getProp_(key) {
  return SCRIPT_PROPS.getProperty(key);
}

function writeBackResults_(results) {
  const sheet = SpreadsheetApp.getActiveSheet();
  const headers = getHeaders_(sheet);
  const col = (h) => headers.indexOf(h) + 1;
  const rowCount = sheet.getLastRow();
  if (col('RowID') <= 0) return;
  const rowIDs = sheet.getRange(2, col('RowID'), rowCount - 1, 1).getValues().map(r => String(r[0]));
  const indexById = new Map();
  rowIDs.forEach((id, i) => { if (id) indexById.set(id, i + 2); }); // row number
  results.forEach(r => {
    const rnum = indexById.get(String(r.rowID));
    if (!rnum) return;
    if (col('Team')>0) sheet.getRange(rnum, col('Team')).setValue(r.team || '');
    if (col('Hierarchy')>0) sheet.getRange(rnum, col('Hierarchy')).setValue(r.hierarchy || '');
    if (col('Confidence')>0) sheet.getRange(rnum, col('Confidence')).setValue(r.confidence || 0);
    if (col('Reasoning')>0) sheet.getRange(rnum, col('Reasoning')).setValue(r.reasoning || '');
    if (col('Status')>0) sheet.getRange(rnum, col('Status')).setValue(r.status || '');
    if (col('Provenance')>0) sheet.getRange(rnum, col('Provenance')).setValue(r.provenance || '');
    if (col('Last Run')>0) sheet.getRange(rnum, col('Last Run')).setValue(new Date().toISOString());
    if (r.status && String(r.status).toLowerCase().includes('error')) {
      sheet.getRange(rnum, 1, 1, headers.length).setBackground('#ffe6e6');
    }
  });
}


