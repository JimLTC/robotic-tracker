'use strict';

// ── Constants ─────────────────────────────────────────────────────────────────

const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbxS4JCzH1GvZu_sO4CsndHcqka0-Z9DhuZIy8fBHj1X7vtiy75cISQpDvHNFPK3UyN7/exec';

const INSTRUMENT_TYPES = {
  'Monopolar scissors':             10,
  'Fenestrated bipolar':            14,
  'Cadiere forceps':                18,
  'Maryland forceps':               14,
  'Prograsp forceps':               18,
  'Curved bipolar dissector':       14,
  'Large needle driver':            15,
  'Large suturecut needle driver':  15,
  'Cautery hook':                   10,
  'Cautery spatula':                10,
  'Fenestrated TIP-UP':             10,
  '0 degree lens':                  null,
  '30 degree lens':                 null,
};

const CONSUMABLE_TYPES = [
  'Small clip applicator',
  'M/L clip applicator',
  'Large clip applicator',
  'Vessel sealer',
  'Sureform 60',
  'SureForm 45',
  'Harmonic scalpel',
];

// ── State ─────────────────────────────────────────────────────────────────────

let state = { instruments: [], consumables: [], faults: [], audit: [] };

// ── Network ───────────────────────────────────────────────────────────────────

async function api(params) {
  const url = SCRIPT_URL + '?t=' + Date.now();
  const res = await fetch(url, {
    method: 'POST',
    body: JSON.stringify(params),
    headers: { 'Content-Type': 'text/plain' },
    redirect: 'follow',
    credentials: 'omit',
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

// ── Sync status ───────────────────────────────────────────────────────────────

function setSyncStatus(status, text) {
  const el  = document.getElementById('sync-status');
  const dot = document.getElementById('status-dot');
  el.className = 'sync-status ' + status;
  el.textContent = text;
  dot.className = 'dot' + (status === 'ok' ? '' : status === 'loading' ? ' amber' : ' red');
}

// ── Data normalisation ────────────────────────────────────────────────────────

function normaliseInstrument(r) {
  return {
    sn:       r.SN       || r.sn       || '',
    type:     (r.Type     || r.type     || '').trim(),
    status:   r.Status   || r.status   || '',
    usesLeft: (r.UsesLeft === null || r.UsesLeft === '' || r.UsesLeft === undefined) ? null : Number(r.UsesLeft),
    maxLife:  (r.MaxLife  === null || r.MaxLife  === '' || r.MaxLife  === undefined) ? null : Number(r.MaxLife),
    lastUsed: parseSheetDate(r.LastUsed  || r.lastUsed  || ''),
    lastCase: r.LastCase  || r.lastCase  || '',
    remarks:  r.Remarks   || r.remarks   || '',
  };
}

function normaliseConsumable(r) {
  return {
    sn:         r.SN         || r.sn         || '',
    type:       r.Type       || r.type       || '',
    balance:    Number(r.Balance    ?? r.balance    ?? 0),
    maxBalance: Number(r.MaxBalance ?? r.maxBalance ?? 1),
    expiry:     parseSheetDate(r.Expiry     || r.expiry     || ''),
    lastUsed:   parseSheetDate(r.LastUsed   || r.lastUsed   || ''),
  };
}

// ── Load & refresh ────────────────────────────────────────────────────────────

async function initData() {
  const data = await api({ action: 'getAll' });
  if (data.error) throw new Error(data.error);
  state.instruments  = (data.instruments  || []).map(normaliseInstrument);
  state.consumables  = (data.consumables  || []).map(normaliseConsumable);
  state.faults       = data.faults  || [];
  state.audit        = data.audit   || [];
}

async function refreshData() {
  setSyncStatus('loading', 'Syncing...');
  try {
    await initData();
    setSyncStatus('ok', 'Synced · ' + fmtTime());
    rerenderCurrentSection();
  } catch (e) {
    setSyncStatus('err', 'Sync failed');
    console.error('Refresh error', e);
  }
}

// ── Boot ──────────────────────────────────────────────────────────────────────

function bootApp() {
  setSyncStatus('ok', 'Connected');
  updateFaultsBadge();
  renderDashboard();
  const initT = [...new Set(state.instruments.map(i => i.type))].sort();
  document.getElementById('filt-type').innerHTML  = '<option value="">All types</option>'  + initT.map(t => `<option>${t}</option>`).join('');
  document.getElementById('ffilt-type').innerHTML = '<option value="">All types</option>' + initT.map(t => `<option>${t}</option>`).join('');
}

function showLoadError(msg) {
  document.getElementById('lo-spinner').style.display = 'none';
  document.getElementById('lo-title').textContent = 'Connection failed';
  document.getElementById('lo-sub').textContent = msg || 'Could not reach Google Sheets.';
  document.getElementById('lo-retry').style.display = 'inline-flex';
}

async function retryLoad() {
  document.getElementById('lo-spinner').style.display = '';
  document.getElementById('lo-title').textContent = 'Connecting to Google Sheets...';
  document.getElementById('lo-sub').textContent = 'Retrying...';
  document.getElementById('lo-retry').style.display = 'none';
  try {
    await initData();
    document.getElementById('loading-overlay').style.display = 'none';
    bootApp();
  } catch (e) {
    showLoadError('Still unable to connect. Check your internet connection.');
  }
}

(async () => {
  updateClock();
  setInterval(updateClock, 30000);
  setInterval(refreshData, 60000);
  try {
    await initData();
    document.getElementById('loading-overlay').style.display = 'none';
    bootApp();
  } catch (e) {
    showLoadError('Could not reach Google Sheets. Check your internet connection.');
  }
})();

// ── Navigation ────────────────────────────────────────────────────────────────

const TITLES = {
  dashboard:   'Dashboard',
  instruments: 'All instruments',
  consumables: 'Consumables',
  'log-use':   'Log use / fault',
  manage:      'Instrument management',
  faults:      'Fault log',
  audit:       'Audit trail',
};

let currentSection = 'dashboard';

const MORE_SECTIONS = ['manage', 'faults', 'audit'];

function nav(id) {
  closeMoreMenu();

  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.getElementById('sec-' + id).classList.add('active');

  document.querySelectorAll('.nav-item, .bn-item, .more-item').forEach(b => b.classList.remove('active'));
  document.querySelectorAll(`[data-sec="${id}"]`).forEach(b => b.classList.add('active'));

  const moreBtn = document.getElementById('bn-more');
  if (moreBtn) moreBtn.classList.toggle('active', MORE_SECTIONS.includes(id));

  document.getElementById('page-title').textContent = TITLES[id] || id;
  currentSection = id;

  if (id === 'dashboard')   renderDashboard();
  if (id === 'instruments') renderInstruments();
  if (id === 'consumables') renderConsumables();
  if (id === 'log-use')     initLogForms();
  if (id === 'manage')      initManageForms();
  if (id === 'faults')      renderFaults();
  if (id === 'audit')       renderAudit();
}

function toggleMoreMenu() {
  document.getElementById('more-overlay').classList.add('open');
}

function closeMoreMenu() {
  document.getElementById('more-overlay').classList.remove('open');
}

function rerenderCurrentSection() {
  if (currentSection === 'dashboard')   renderDashboard();
  if (currentSection === 'instruments') renderInstruments();
  if (currentSection === 'consumables') renderConsumables();
  if (currentSection === 'faults')      renderFaults();
  if (currentSection === 'audit')       renderAudit();
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtTime() {
  return new Date().toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit' });
}

function localTimestamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// Converts any date string from Sheets (may be UTC ISO timestamp) to local YYYY-MM-DD
function parseSheetDate(str) {
  if (!str) return '';
  const d = new Date(str);
  if (isNaN(d.getTime())) return str;
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Converts any timestamp from Sheets to local "YYYY-MM-DD HH:MM:SS"
function parseSheetTimestamp(str) {
  if (!str) return '';
  const d = new Date(str);
  if (isNaN(d.getTime())) return str.toString().slice(0, 19).replace('T', ' ');
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function bc(p) {
  return p <= 20 ? 'var(--red)' : p <= 40 ? 'var(--amber)' : 'var(--green)';
}

function sbadge(s) {
  const m = {
    'Circulation':   'green',
    'SB Instrument': 'blue',
    'URO Set':       'purple',
    'Non-sterile':   'amber',
    'Complete':      'gray',
    'Condemned':     'red',
  };
  return `<span class="badge ${m[s] || 'gray'}">${s}</span>`;
}

function fbadge(k) {
  const serious = ['Wire broken', 'Intra-op failure', 'Wire frail'];
  return `<span class="badge ${serious.includes(k) ? 'red' : 'amber'}">${k}</span>`;
}

function auditBadgeClass(event) {
  const e = (event || '').toLowerCase();
  if (e.includes('fault'))     return 'amber';
  if (e.includes('reversed'))  return 'red';
  if (e.includes('condemned')) return 'red';
  if (e.includes('added'))     return 'green';
  return 'blue';
}

function showMsg(id, text, type) {
  const el = document.getElementById(id);
  el.className = 'msg ' + type;
  el.textContent = text;
  setTimeout(() => { el.textContent = ''; el.className = ''; }, 7000);
}

function setBtn(id, loading) {
  const b = document.getElementById(id);
  if (!b) return;
  if (!b.dataset.label) b.dataset.label = b.textContent.trim();
  b.disabled = loading;
  if (loading) b.innerHTML = '<span class="spinner"></span>Saving...';
  else b.textContent = b.dataset.label;
}

function updateFaultsBadge() {
  const el = document.getElementById('nav-faults');
  if (el) el.innerHTML = `<span class="ni">⚑</span><span class="nl">Fault log</span>${state.faults.length ? `<span class="nbadge">${state.faults.length}</span>` : ''}`;

  const count = state.faults.length;

  const moreFaultsBadge = document.getElementById('more-faults-badge');
  if (moreFaultsBadge) {
    moreFaultsBadge.textContent = count;
    moreFaultsBadge.style.display = count ? '' : 'none';
  }

  const bnMoreBadge = document.getElementById('bn-more-badge');
  if (bnMoreBadge) {
    bnMoreBadge.textContent = count;
    bnMoreBadge.style.display = count ? '' : 'none';
  }
}

// ── Dashboard ─────────────────────────────────────────────────────────────────

function renderDashboard() {
  const inC   = state.instruments.filter(i => i.status === 'Circulation').length;
  const crit  = state.instruments.filter(i => i.usesLeft !== null && i.usesLeft <= 2 && i.status === 'Circulation').length;
  const sbI   = state.instruments.filter(i => i.status === 'SB Instrument').length;
  const wires = state.faults.filter(f => (f.Kind || f.kind) === 'Wire broken').length;
  const consA = state.consumables.filter(c => c.maxBalance === 1 && c.balance === 1).length;

  document.getElementById('dash-cards').innerHTML = `
    <div class="sc ok">     <div class="sc-lbl">In circulation</div>          <div class="sc-num">${inC}</div></div>
    <div class="sc ${crit > 0 ? 'danger' : 'ok'}"><div class="sc-lbl">Critical (≤2 uses left)</div><div class="sc-num">${crit}</div></div>
    <div class="sc">         <div class="sc-lbl">SB instruments</div>          <div class="sc-num">${sbI}</div></div>
    <div class="sc warn">    <div class="sc-lbl">Faults logged</div>           <div class="sc-num">${state.faults.length}</div></div>
    <div class="sc danger">  <div class="sc-lbl">Wire break events</div>       <div class="sc-num">${wires}</div></div>
    <div class="sc info">    <div class="sc-lbl">Consumables available</div>   <div class="sc-num">${consA}</div></div>`;

  const cr = state.instruments.filter(i => i.usesLeft !== null && i.usesLeft <= 2 && i.status !== 'Complete' && i.status !== 'Condemned');
  document.getElementById('dash-critical').innerHTML = cr.length === 0
    ? '<div class="empty">No instruments critical right now</div>'
    : cr.map(i => `
      <div class="crit-item">
        <div><div class="crit-sn">${i.sn}</div><div class="crit-type">${i.type}</div></div>
        <span class="badge red">${i.usesLeft} use${i.usesLeft === 1 ? '' : 's'} left</span>
      </div>`).join('');

  const rf = [...state.faults].sort((a, b) => (b.Date || b.date || '').localeCompare(a.Date || a.date || '')).slice(0, 5);
  document.getElementById('dash-faults').innerHTML = rf.length === 0
    ? '<div class="empty">No faults logged</div>'
    : rf.map(f => `
      <div class="fi">
        <div class="fi-top">
          <span class="fi-sn">${f.SN || f.sn}</span>
          ${fbadge(f.Kind || f.kind)}
          <span class="fi-date">${parseSheetDate(f.Date || f.date || '')}</span>
        </div>
        <div class="fi-note">${f.Notes || f.notes || '—'}</div>
      </div>`).join('');

  const clips = state.consumables.filter(c => c.type.toLowerCase().includes('clip'));
  document.getElementById('dash-consumables').innerHTML = clips.length === 0
    ? '<div class="empty">No consumable data</div>'
    : clips.map(c => {
        const p = Math.round(c.balance / c.maxBalance * 100);
        return `
        <div class="ci">
          <div class="ci-info"><div class="ci-sn">${c.sn}</div><div class="ci-sub">${c.type}</div></div>
          <div class="ci-bar"><div class="ci-fill" style="width:${p}%;background:${bc(p)}"></div></div>
          <div class="ci-pct" style="color:${bc(p)}">${c.balance}/${c.maxBalance}</div>
        </div>`;
      }).join('');

  document.getElementById('dash-count-critical').textContent    = cr.length;
  document.getElementById('dash-count-faults').textContent      = state.faults.length;
  document.getElementById('dash-count-consumables').textContent = clips.length;
  applyDashPanelState();
}

// ── Dashboard panel collapse/expand (persisted) ──────────────────────────────

const DASH_PANELS = ['critical', 'faults', 'consumables'];

function getCollapsedDashPanels() {
  try { return JSON.parse(localStorage.getItem('dashCollapsedPanels') || '[]'); }
  catch (e) { return []; }
}

function toggleDashPanel(id) {
  const collapsed = getCollapsedDashPanels();
  const idx = collapsed.indexOf(id);
  if (idx === -1) collapsed.push(id); else collapsed.splice(idx, 1);
  localStorage.setItem('dashCollapsedPanels', JSON.stringify(collapsed));
  applyDashPanelState();
}

function applyDashPanelState() {
  const collapsed = getCollapsedDashPanels();
  DASH_PANELS.forEach(id => {
    const panel = document.getElementById('dash-panel-' + id);
    if (panel) panel.classList.toggle('collapsed', collapsed.includes(id));
  });
}

// ── All Instruments ───────────────────────────────────────────────────────────

const STATUS_ORDER = ['Circulation', 'SB Instrument', 'URO Set', 'Non-sterile', 'Complete', 'Condemned'];

function renderInstruments() {
  const types = [...new Set(state.instruments.map(i => i.type))].sort();
  const td = document.getElementById('filt-type');
  const cur = td.value;
  td.innerHTML = '<option value="">All types</option>' + types.map(t => `<option value="${t}"${t === cur ? ' selected' : ''}>${t}</option>`).join('');

  const ft = td.value;
  const fs = document.getElementById('filt-status').value;
  const showComplete = document.getElementById('filt-show-complete').checked;
  const list = state.instruments.filter(i =>
    (!ft || i.type === ft) && (!fs || i.status === fs) && (showComplete || fs === 'Complete' || i.status !== 'Complete')
  );

  if (list.length === 0) {
    document.getElementById('instr-table').innerHTML = '<tr><td colspan="6" class="empty">No instruments found</td></tr>';
    return;
  }

  function rowHtml(i) {
    const p = i.maxLife !== null ? Math.round(i.usesLeft / i.maxLife * 100) : null;
    const bar = p !== null
      ? `<div class="lw"><div class="lb"><div class="lf" style="width:${p}%;background:${bc(p)}"></div></div><span class="ll" style="color:${bc(p)}">${i.usesLeft}/${i.maxLife}</span></div>`
      : `<span style="color:var(--text3);font-size:12px">By session</span>`;
    return `<tr>
      <td class="mono">${i.sn}</td>
      <td>${i.type}</td>
      <td>${sbadge(i.status)}</td>
      <td>${bar}</td>
      <td style="color:var(--text2);font-size:12px">${i.lastUsed ? i.lastUsed.slice(0, 10) : '—'}</td>
      <td style="color:var(--text2);font-size:12px;max-width:200px">${i.remarks || '—'}</td>
    </tr>`;
  }

  function typeHeader(label) {
    return `<tr><th colspan="6" style="background:var(--accent);color:#fff;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;padding:6px 10px">${label}</th></tr>`;
  }

  function statusHeader(label) {
    return `<tr><th colspan="6" style="background:var(--bg2);color:var(--text3);font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;padding:5px 10px 5px 20px">↳ ${label}</th></tr>`;
  }

  let html = '';

  if (!ft) {
    // All types: group by type, then by status within each type
    const byType = {};
    list.forEach(i => {
      if (!byType[i.type]) byType[i.type] = {};
      if (!byType[i.type][i.status]) byType[i.type][i.status] = [];
      byType[i.type][i.status].push(i);
    });
    Object.keys(byType).sort().forEach(type => {
      html += typeHeader(type);
      STATUS_ORDER.forEach(status => {
        const rows = byType[type][status];
        if (!rows) return;
        html += statusHeader(status);
        html += rows.map(rowHtml).join('');
      });
    });
  } else {
    // Type filtered: group by status only
    const byStatus = {};
    list.forEach(i => {
      if (!byStatus[i.status]) byStatus[i.status] = [];
      byStatus[i.status].push(i);
    });
    STATUS_ORDER.forEach(status => {
      const rows = byStatus[status];
      if (!rows) return;
      html += statusHeader(status);
      html += rows.map(rowHtml).join('');
    });
  }

  document.getElementById('instr-table').innerHTML = html;
}

// ── Consumables ───────────────────────────────────────────────────────────────

function renderConsumables() {
  const types = [...new Set(state.consumables.map(c => c.type))].sort();
  const td = document.getElementById('cfilt-type');
  const cur = td.value;
  td.innerHTML = '<option value="">All types</option>' + types.map(t => `<option value="${t}"${t === cur ? ' selected' : ''}>${t}</option>`).join('');

  const ft = td.value;
  const showDepleted = document.getElementById('cfilt-show-depleted').checked;
  const groups = {};
  state.consumables
    .filter(c => (!ft || c.type === ft) && (showDepleted || c.balance > 0))
    .forEach(c => { if (!groups[c.type]) groups[c.type] = []; groups[c.type].push(c); });

  document.getElementById('cons-list').innerHTML = Object.keys(groups).length === 0
    ? '<div class="empty">No consumable data</div>'
    : Object.entries(groups).map(([type, items]) => `
      <div style="margin-bottom:20px">
        <div style="font-size:11px;font-weight:600;color:var(--text3);text-transform:uppercase;letter-spacing:.08em;margin-bottom:8px">${type}</div>
        ${items.map(c => {
          const p = Math.round(c.balance / c.maxBalance * 100);
          return `
          <div class="ci">
            <div class="ci-info">
              <div class="ci-sn">${c.sn}</div>
              ${c.expiry   ? `<div class="ci-sub">Exp: ${c.expiry.slice(0, 10)}</div>` : ''}
              ${c.lastUsed ? `<div class="ci-sub">Last used: ${c.lastUsed.slice(0, 10)}</div>` : ''}
            </div>
            <div class="ci-bar"><div class="ci-fill" style="width:${p}%;background:${bc(p)}"></div></div>
            <div class="ci-pct" style="color:${bc(p)}">${c.balance}/${c.maxBalance}</div>
          </div>`;
        }).join('')}
      </div>`).join('');
}

// ── Log use / fault forms ─────────────────────────────────────────────────────

function initLogForms() {
  const today = localTimestamp().slice(0, 10);
  document.getElementById('log-date').value   = today;
  document.getElementById('fault-date').value = today;
  document.getElementById('clog-date').value  = today;

  const types = [...new Set(state.instruments.filter(i => i.status !== 'Condemned').map(i => i.type))].sort();
  const opts = '<option value="">Select type...</option>' + types.map(t => `<option>${t}</option>`).join('');
  ['log-type', 'fault-type', 'undo-type'].forEach(id => document.getElementById(id).innerHTML = opts);
  ['log-sn', 'fault-sn', 'undo-sn'].forEach(id => document.getElementById(id).innerHTML = '<option value="">Select SN...</option>');

  const consTypes = [...new Set(state.consumables.map(c => c.type))].sort();
  document.getElementById('clog-type').innerHTML = '<option value="">Select type...</option>' +
    consTypes.map(t => `<option>${t}</option>`).join('');
}

function populateSNDropdown() {
  const t   = document.getElementById('log-type').value;
  const cas = document.getElementById('log-case').value.trim();
  const list = state.instruments.filter(i =>
    i.type === t && i.status !== 'Complete' && i.status !== 'Condemned' && i.usesLeft !== 0
  );
  document.getElementById('log-sn').innerHTML = '<option value="">Select SN...</option>' +
    list.map(i => {
      const usedSameCase = i.lastCase && cas && i.lastCase === cas;
      return `<option value="${i.sn}">${i.sn}${i.usesLeft !== null ? ' (' + i.usesLeft + ' left)' : ''}${usedSameCase ? ' — already used in case ' + i.lastCase : ''}</option>`;
    }).join('');
  checkLogUseSameCase();
}

function checkLogUseSameCase() {
  const sn  = document.getElementById('log-sn').value;
  const cas = document.getElementById('log-case').value.trim();
  if (!sn || !cas) return;
  const inst = state.instruments.find(i => i.sn === sn);
  if (inst && inst.lastCase && inst.lastCase === cas) {
    const proceed = confirm(`⚠ Possible duplicate\n\n${sn} was already logged for case "${cas}".\n\nAre you sure you want to log it again?`);
    if (!proceed) {
      document.getElementById('log-sn').value  = '';
      document.getElementById('log-qty').value = '1';
    }
  }
}

function populateFaultSN() {
  const t = document.getElementById('fault-type').value;
  const list = state.instruments.filter(i => i.type === t && i.status !== 'Condemned');
  document.getElementById('fault-sn').innerHTML = '<option value="">Select SN...</option>' +
    list.map(i => `<option value="${i.sn}">${i.sn}</option>`).join('');
}

function populateUndoSN() {
  const t = document.getElementById('undo-type').value;
  const list = state.instruments.filter(i =>
    i.type === t && i.maxLife !== null && i.usesLeft < i.maxLife && i.status !== 'Condemned'
  );
  document.getElementById('undo-sn').innerHTML = '<option value="">Select SN...</option>' +
    list.map(i => `<option value="${i.sn}">${i.sn} (${i.usesLeft}/${i.maxLife} left)</option>`).join('');
}

function populateConsumableSNDropdown() {
  const type = document.getElementById('clog-type').value;
  const list = state.consumables.filter(c => c.type === type && c.balance > 0);
  document.getElementById('clog-sn').innerHTML = '<option value="">Select SN...</option>' +
    list.map(c => `<option value="${c.sn}">${c.sn} (${c.balance} left)</option>`).join('');

  const isSureForm = type.toLowerCase().includes('sureform');
  document.getElementById('clog-reload-section').style.display = isSureForm ? '' : 'none';
  if (isSureForm) {
    document.getElementById('clog-reload-rows').innerHTML = '';
    addReloadRow();
  }
}

function addReloadRow() {
  const row = document.createElement('div');
  row.className = 'reload-row';
  row.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:8px';
  row.innerHTML = `
    <select class="reload-color" style="flex:1;padding:6px 8px;border:1px solid var(--border);border-radius:4px;background:var(--surface);color:var(--text1);font-size:13px">
      <option value="">Select colour...</option>
      <option value="Green">Green</option>
      <option value="Blue">Blue</option>
      <option value="Black">Black</option>
    </select>
    <input type="number" class="reload-qty" min="1" value="1"
      style="width:70px;padding:6px 8px;border:1px solid var(--border);border-radius:4px;background:var(--surface);color:var(--text1);font-size:13px">
    <button type="button" onclick="removeReloadRow(this)"
      style="padding:4px 8px;font-size:13px;background:none;border:1px solid var(--border);border-radius:4px;color:var(--red);cursor:pointer;line-height:1">✕</button>`;
  document.getElementById('clog-reload-rows').appendChild(row);
}

function removeReloadRow(btn) {
  const rows = document.getElementById('clog-reload-rows').querySelectorAll('.reload-row');
  if (rows.length <= 1) return;
  btn.closest('.reload-row').remove();
}

async function logConsumableUse() {
  const type  = document.getElementById('clog-type').value;
  const sn    = document.getElementById('clog-sn').value;
  const date  = document.getElementById('clog-date').value;
  const cas   = document.getElementById('clog-case').value.trim();
  const staff = document.getElementById('clog-staff').value;

  const isSureForm = type.toLowerCase().includes('sureform');
  let reloads = [];
  if (isSureForm) {
    document.getElementById('clog-reload-rows').querySelectorAll('.reload-row').forEach(row => {
      const color = row.querySelector('.reload-color').value;
      const qty   = Math.max(1, parseInt(row.querySelector('.reload-qty').value) || 1);
      reloads.push({ color, qty });
    });
  }

  if (!type || !sn || !date || !cas) { showMsg('clog-msg', 'Please fill in type, SN, date and case.', 'err'); return; }
  if (isSureForm && reloads.some(r => !r.color)) { showMsg('clog-msg', 'Please select a colour for every reload row.', 'err'); return; }

  const cons = state.consumables.find(c => c.sn === sn);
  if (!cons) { showMsg('clog-msg', 'Consumable not found.', 'err'); return; }
  if (cons.balance <= 0) { showMsg('clog-msg', 'No stock remaining.', 'err'); return; }

  const newBalance = cons.balance - 1;

  setBtn('btn-log-cons-use', true);
  try {
    await api({ action: 'saveConsumable', SN: cons.sn, Type: cons.type, Balance: newBalance, MaxBalance: cons.maxBalance, Expiry: cons.expiry, LastUsed: date });
    const reloadStr  = isSureForm ? ' | Reloads: ' + reloads.map(r => `${r.color} ×${r.qty}`).join(', ') : '';
    const auditNotes = `Case: ${cas} | Balance: ${newBalance}/${cons.maxBalance}${reloadStr}`;
    await api({ action: 'saveAudit', Timestamp: localTimestamp(), EventDate: date, Event: 'Consumable use logged', Type: cons.type, SN: cons.sn, Staff: staff, Notes: auditNotes });

    cons.balance  = newBalance;
    cons.lastUsed = date;

    setSyncStatus('ok', 'Saved · ' + fmtTime());
    if (newBalance === 0) {
      showMsg('clog-msg', `Use recorded. ⚠ ${sn} is now out of stock.`, 'warn');
    } else if (newBalance <= Math.ceil(cons.maxBalance * 0.2)) {
      showMsg('clog-msg', `Use recorded. ⚠ Only ${newBalance} unit(s) remaining — consider reordering.`, 'warn');
    } else {
      showMsg('clog-msg', `Use recorded for ${sn}. ${newBalance} unit(s) remaining.`, 'ok');
    }
    populateConsumableSNDropdown();
    if (currentSection === 'consumables') renderConsumables();
    if (currentSection === 'dashboard')   renderDashboard();
  } catch (e) {
    setSyncStatus('err', 'Save failed');
    showMsg('clog-msg', 'Failed to save. Check your connection.', 'err');
  }
  setBtn('btn-log-cons-use', false);
}

async function logUse() {
  const type  = document.getElementById('log-type').value;
  const sn    = document.getElementById('log-sn').value;
  const date  = document.getElementById('log-date').value;
  const staff = document.getElementById('log-staff').value;
  const cas   = document.getElementById('log-case').value;
  const qty   = Math.max(1, parseInt(document.getElementById('log-qty').value) || 1);

  if (!type || !sn || !date || !cas) { showMsg('log-msg', 'Please fill in type, SN, date and case.', 'err'); return; }

  const inst = state.instruments.find(i => i.sn === sn);
  if (!inst) { showMsg('log-msg', 'Instrument not found.', 'err'); return; }
  if (inst.status === 'Condemned') { showMsg('log-msg', `${sn} has been condemned and cannot be logged for use.`, 'err'); return; }
  if (inst.usesLeft !== null && inst.usesLeft <= 0) { showMsg('log-msg', 'No uses remaining.', 'err'); return; }
  if (inst.usesLeft !== null && qty > inst.usesLeft) { showMsg('log-msg', `Only ${inst.usesLeft} use(s) remaining — cannot log ${qty}.`, 'err'); return; }
  if (inst.lastCase && inst.lastCase === cas) {
    showMsg('log-msg', `${sn} has already been logged for case "${cas}" and has not been Undo'd. Use "Undo a logged use" below if this was logged in error.`, 'err');
    return;
  }

  setBtn('btn-log-use', true);
  try {
    // Layer 2: refresh from sheet to catch cross-device duplicates before writing
    const freshData = await api({ action: 'getAll' });
    state.instruments = (freshData.instruments || []).map(normaliseInstrument);
    populateSNDropdown();

    const freshInst = state.instruments.find(i => i.sn === sn);
    if (!freshInst) { showMsg('log-msg', 'Instrument not found after refresh.', 'err'); setBtn('btn-log-use', false); return; }
    if (freshInst.status === 'Condemned') { showMsg('log-msg', `${sn} has been condemned and cannot be logged for use.`, 'err'); setBtn('btn-log-use', false); return; }
    if (freshInst.lastCase && freshInst.lastCase === cas) {
      showMsg('log-msg', `Duplicate blocked: ${sn} is already logged for case "${cas}". If this was logged from another device, use "Undo a logged use" to correct it.`, 'err');
      setBtn('btn-log-use', false);
      return;
    }
    if (freshInst.usesLeft !== null && freshInst.usesLeft <= 0) { showMsg('log-msg', 'No uses remaining.', 'err'); setBtn('btn-log-use', false); return; }
    if (freshInst.usesLeft !== null && qty > freshInst.usesLeft) { showMsg('log-msg', `Only ${freshInst.usesLeft} use(s) remaining — cannot log ${qty}.`, 'err'); setBtn('btn-log-use', false); return; }

    const newUsesLeft = freshInst.usesLeft !== null ? Math.max(0, freshInst.usesLeft - qty) : null;
    const newStatus   = newUsesLeft === 0 ? 'Complete' : freshInst.status;

    // Layer 3: backend enforces duplicate check as final hard stop
    const saveRes = await api({ action: 'saveInstrument', SN: freshInst.sn, Type: freshInst.type, Status: newStatus, UsesLeft: newUsesLeft, MaxLife: freshInst.maxLife, LastUsed: date, LastCase: cas, Remarks: freshInst.remarks, EnforceNoDuplicate: true });
    if (saveRes && saveRes.error) {
      showMsg('log-msg', saveRes.error === 'DUPLICATE_CASE'
        ? `Duplicate blocked by server: ${sn} is already logged for case "${cas}".`
        : 'Save rejected: ' + saveRes.error, 'err');
      setBtn('btn-log-use', false);
      return;
    }

    const auditNote = `Case: ${cas}${qty > 1 ? ` | Qty: ${qty}` : ''} | Uses left: ${newUsesLeft !== null ? newUsesLeft : 'N/A'}`;
    await api({ action: 'saveAudit', Timestamp: localTimestamp(), EventDate: date, Event: 'Use logged', Type: freshInst.type, SN: freshInst.sn, Staff: staff, Notes: auditNote });

    freshInst.usesLeft = newUsesLeft;
    freshInst.lastUsed = date;
    freshInst.lastCase = cas;
    freshInst.status   = newStatus;

    setSyncStatus('ok', 'Saved · ' + fmtTime());
    if (freshInst.usesLeft !== null && freshInst.usesLeft <= 2) {
      showMsg('log-msg', `Recorded. ⚠ Warning: ${freshInst.usesLeft} use(s) remaining — consider replacement.`, 'warn');
    } else {
      showMsg('log-msg', `Use recorded for ${sn}.`, 'ok');
    }
    populateSNDropdown();
    if (currentSection === 'dashboard') renderDashboard();
  } catch (e) {
    setSyncStatus('err', 'Save failed');
    showMsg('log-msg', 'Failed to save. Check your connection.', 'err');
  }
  setBtn('btn-log-use', false);
}

async function logFault() {
  const type  = document.getElementById('fault-type').value;
  const sn    = document.getElementById('fault-sn').value;
  const kind  = document.getElementById('fault-kind').value;
  const date  = document.getElementById('fault-date').value;
  const notes = document.getElementById('fault-notes').value;
  const staff = document.getElementById('fault-staff').value;

  if (!type || !sn || !kind || !date) { showMsg('fault-msg', 'Please fill in type, SN, fault type and date.', 'err'); return; }

  const inst = state.instruments.find(i => i.sn === sn);

  setBtn('btn-log-fault', true);
  try {
    const id = 'f' + Date.now();
    await api({ action: 'saveFault', ID: id, Date: date, Type: type, SN: sn, Kind: kind, Notes: notes, Staff: staff });
    await api({ action: 'saveAudit', Timestamp: localTimestamp(), Event: 'Fault logged', Type: type, SN: sn, Staff: staff, Notes: `${kind}: ${notes}` });

    if (inst) {
      await api({ action: 'saveInstrument', SN: inst.sn, Type: inst.type, Status: 'Condemned', UsesLeft: inst.usesLeft, MaxLife: inst.maxLife, LastUsed: inst.lastUsed, LastCase: inst.lastCase, Remarks: inst.remarks });
      await api({ action: 'saveAudit', Timestamp: localTimestamp(), Event: 'Instrument condemned', Type: inst.type, SN: inst.sn, Staff: staff, Notes: `Auto-condemned on fault — ${kind}${notes ? ': ' + notes : ''}` });
      inst.status = 'Condemned';
    }

    state.faults.unshift({ ID: id, Date: date, Type: type, SN: sn, Kind: kind, Notes: notes, Staff: staff });

    setSyncStatus('ok', 'Saved · ' + fmtTime());
    showMsg('fault-msg', `Fault recorded. ${sn} has been condemned and removed from circulation.`, 'warn');
    document.getElementById('fault-notes').value = '';
    document.getElementById('fault-staff').value = '';
    updateFaultsBadge();
    if (currentSection === 'dashboard') renderDashboard();
  } catch (e) {
    setSyncStatus('err', 'Save failed');
    showMsg('fault-msg', 'Failed to save. Check your connection.', 'err');
  }
  setBtn('btn-log-fault', false);
}

async function undoUse() {
  const type   = document.getElementById('undo-type').value;
  const sn     = document.getElementById('undo-sn').value;
  const reason = document.getElementById('undo-reason').value;
  const staff  = document.getElementById('undo-staff').value;
  const notes  = document.getElementById('undo-notes').value;

  if (!type || !sn || !reason || !staff) { showMsg('undo-msg', 'Please fill in type, SN, reason and authorising supervisor.', 'err'); return; }

  const inst = state.instruments.find(i => i.sn === sn);
  if (!inst) { showMsg('undo-msg', 'Instrument not found.', 'err'); return; }
  if (inst.maxLife === null) { showMsg('undo-msg', 'Undo not applicable to session-tracked instruments.', 'err'); return; }

  const prevStatus   = inst.status;
  const newUsesLeft  = Math.min(inst.maxLife, inst.usesLeft + 1);
  const newStatus    = inst.status === 'Complete' && newUsesLeft > 0 ? 'Circulation' : inst.status;

  setBtn('btn-undo', true);
  try {
    await api({ action: 'saveInstrument', SN: inst.sn, Type: inst.type, Status: newStatus, UsesLeft: newUsesLeft, MaxLife: inst.maxLife, LastUsed: '', LastCase: '', Remarks: inst.remarks });
    const auditNote = `Reason: ${reason}${notes ? ' | ' + notes : ''} | Uses now: ${newUsesLeft}/${inst.maxLife}`;
    await api({ action: 'saveAudit', Timestamp: localTimestamp(), Event: 'Use REVERSED', Type: inst.type, SN: inst.sn, Staff: staff, Notes: auditNote });

    inst.usesLeft = newUsesLeft;
    inst.status   = newStatus;
    inst.lastUsed = '';
    inst.lastCase = '';

    setSyncStatus('ok', 'Saved · ' + fmtTime());
    showMsg('undo-msg', `Done. ${sn} returned — now ${inst.usesLeft}/${inst.maxLife} uses remaining.`, 'ok');
    document.getElementById('undo-notes').value = '';
    document.getElementById('undo-staff').value = '';
    populateUndoSN();
  } catch (e) {
    setSyncStatus('err', 'Save failed');
    showMsg('undo-msg', 'Failed to save. Check your connection.', 'err');
  }
  setBtn('btn-undo', false);
}

// ── Instrument management forms ───────────────────────────────────────────────

function initManageForms() {
  const allTypes        = [...new Set(state.instruments.map(i => i.type))].sort();
  const activeTypes     = [...new Set(state.instruments.filter(i => i.status !== 'Condemned').map(i => i.type))].sort();
  const allTypeOpts     = '<option value="">Select type...</option>' + allTypes.map(t => `<option>${t}</option>`).join('');
  const activeTypeOpts  = '<option value="">Select type...</option>' + activeTypes.map(t => `<option>${t}</option>`).join('');

  document.getElementById('mcnd-type').innerHTML    = activeTypeOpts;
  document.getElementById('mcnd-sn').innerHTML      = '<option value="">Select SN...</option>';
  document.getElementById('mstatus-type').innerHTML = activeTypeOpts;
  document.getElementById('mstatus-sn').innerHTML   = '<option value="">Select SN...</option>';
  document.getElementById('mnew-type').innerHTML    = allTypeOpts + '<option value="__new__">＋ New type...</option>';

  const allConTypes    = [...new Set(state.consumables.map(c => c.type))].sort();
  const allConTypeOpts = '<option value="">Select type...</option>' + allConTypes.map(t => `<option>${t}</option>`).join('') + '<option value="__new__">＋ New type...</option>';
  document.getElementById('mcon-type').innerHTML   = allConTypeOpts;
}

function autoFillMaxLife() {
  const type    = document.getElementById('mnew-type').value;
  const custom  = document.getElementById('mnew-type-custom');
  custom.style.display = type === '__new__' ? '' : 'none';
  if (type !== '__new__') custom.value = '';
  const maxLife = INSTRUMENT_TYPES[type];
  const val     = (maxLife !== undefined && maxLife !== null) ? String(maxLife) : '';
  document.getElementById('mnew-maxlife').value  = val;
  document.getElementById('mnew-usesleft').value = val;
}

function toggleConTypeCustom() {
  const val    = document.getElementById('mcon-type').value;
  const custom = document.getElementById('mcon-type-custom');
  custom.style.display = val === '__new__' ? '' : 'none';
  if (val !== '__new__') custom.value = '';
}

function syncUsesLeft() {
  document.getElementById('mnew-usesleft').value = document.getElementById('mnew-maxlife').value;
}

function populateCondemnSN() {
  const t = document.getElementById('mcnd-type').value;
  const active = state.instruments.filter(i =>
    i.type === t && i.status !== 'Complete' && i.status !== 'Condemned'
  );
  document.getElementById('mcnd-sn').innerHTML = '<option value="">Select SN...</option>' +
    active.map(i => `<option value="${i.sn}">${i.sn} — ${i.status}</option>`).join('');
}

function populateStatusChangeSN() {
  const t  = document.getElementById('mstatus-type').value;
  const fs = document.getElementById('mstatus-filter').value;
  const list = state.instruments.filter(i => i.type === t && (!fs || i.status === fs));
  document.getElementById('mstatus-sn').innerHTML = '<option value="">Select SN...</option>' +
    list.map(i => `<option value="${i.sn}">${i.sn} — ${i.status}</option>`).join('');
}

async function changeInstrumentStatus() {
  const sn      = document.getElementById('mstatus-sn').value;
  const newStat = document.getElementById('mstatus-new').value;
  const staff   = document.getElementById('mstatus-staff').value.trim();
  const reason  = document.getElementById('mstatus-reason').value.trim();

  if (!sn || !newStat) { showMsg('mstatus-msg', 'Please select an instrument and a new status.', 'err'); return; }
  if (!staff) { showMsg('mstatus-msg', 'Please enter the staff name.', 'err'); return; }

  const inst = state.instruments.find(i => i.sn === sn);
  if (!inst) { showMsg('mstatus-msg', 'Instrument not found.', 'err'); return; }
  if (inst.status === newStat) { showMsg('mstatus-msg', `${sn} is already set to "${newStat}".`, 'err'); return; }

  const oldStat = inst.status;
  setBtn('btn-status-change', true);
  try {
    await api({ action: 'saveInstrument', SN: inst.sn, Type: inst.type, Status: newStat, UsesLeft: inst.usesLeft, MaxLife: inst.maxLife, LastUsed: inst.lastUsed, LastCase: inst.lastCase, Remarks: inst.remarks });
    const auditNote = `Status: ${oldStat} → ${newStat}${reason ? ' | ' + reason : ''}`;
    await api({ action: 'saveAudit', Timestamp: localTimestamp(), Event: 'Status changed', Type: inst.type, SN: inst.sn, Staff: staff, Notes: auditNote });

    inst.status = newStat;

    setSyncStatus('ok', 'Saved · ' + fmtTime());
    showMsg('mstatus-msg', `${sn} status updated: ${oldStat} → ${newStat}.`, 'ok');
    document.getElementById('mstatus-sn').value    = '';
    document.getElementById('mstatus-new').value   = '';
    document.getElementById('mstatus-staff').value = '';
    document.getElementById('mstatus-reason').value = '';
    populateStatusChangeSN();
    if (currentSection === 'instruments') renderInstruments();
    if (currentSection === 'dashboard')   renderDashboard();
  } catch (e) {
    setSyncStatus('err', 'Save failed');
    showMsg('mstatus-msg', 'Failed to save. Check your connection.', 'err');
  }
  setBtn('btn-status-change', false);
}

async function addInstrument() {
  const sn       = document.getElementById('mnew-sn').value.trim();
  const typeRaw  = document.getElementById('mnew-type').value;
  const type     = typeRaw === '__new__' ? document.getElementById('mnew-type-custom').value.trim() : typeRaw;
  const status   = document.getElementById('mnew-status').value;
  const maxLife  = document.getElementById('mnew-maxlife').value;
  const usesLeft = document.getElementById('mnew-usesleft').value;
  const remarks  = document.getElementById('mnew-remarks').value.trim();
  const staff    = document.getElementById('mnew-staff').value.trim();

  if (!sn || !typeRaw || !status) { showMsg('mnew-msg', 'Serial number, type and status are required.', 'err'); return; }
  if (typeRaw === '__new__' && !type) { showMsg('mnew-msg', 'Please enter a name for the new instrument type.', 'err'); return; }
  if (!staff) { showMsg('mnew-msg', 'Please enter the name of the staff adding this instrument.', 'err'); return; }

  const exists = state.instruments.some(i => i.sn.toLowerCase() === sn.toLowerCase());
  if (exists) { showMsg('mnew-msg', `SN "${sn}" already exists in the system.`, 'err'); return; }

  const ml = maxLife  !== '' && maxLife  !== null ? Number(maxLife)  : null;
  const ul = usesLeft !== '' && usesLeft !== null ? Number(usesLeft) : ml;

  setBtn('btn-add-instr', true);
  try {
    await api({ action: 'saveInstrument', SN: sn, Type: type, Status: status, UsesLeft: ul, MaxLife: ml, LastUsed: '', Remarks: remarks });
    await api({ action: 'saveAudit', Timestamp: localTimestamp(), Event: 'Instrument added', Type: type, SN: sn, Staff: staff, Notes: `Status: ${status}${remarks ? ' | ' + remarks : ''}` });

    state.instruments.push(normaliseInstrument({ SN: sn, Type: type, Status: status, UsesLeft: ul, MaxLife: ml, LastUsed: '', Remarks: remarks }));

    setSyncStatus('ok', 'Saved · ' + fmtTime());
    showMsg('mnew-msg', `Instrument ${sn} added successfully.`, 'ok');
    document.getElementById('mnew-sn').value      = '';
    document.getElementById('mnew-remarks').value = '';
    document.getElementById('mnew-staff').value   = '';
    document.getElementById('mnew-maxlife').value  = '';
    document.getElementById('mnew-usesleft').value = '';
    document.getElementById('mnew-type').value     = '';
    document.getElementById('mnew-status').value   = '';
  } catch (e) {
    setSyncStatus('err', 'Save failed');
    showMsg('mnew-msg', 'Failed to save. Check your connection.', 'err');
  }
  setBtn('btn-add-instr', false);
}

async function addConsumable() {
  const sn         = document.getElementById('mcon-sn').value.trim();
  const typeRaw    = document.getElementById('mcon-type').value;
  const type       = typeRaw === '__new__' ? document.getElementById('mcon-type-custom').value.trim() : typeRaw;
  const balance    = document.getElementById('mcon-balance').value;
  const maxBalance = document.getElementById('mcon-maxbalance').value;
  const expiry     = document.getElementById('mcon-expiry').value;
  const lastUsed   = document.getElementById('mcon-lastused').value;
  const staff      = document.getElementById('mcon-staff').value.trim();

  if (!sn || !typeRaw || balance === '' || !maxBalance) { showMsg('mcon-msg', 'SN, type, balance and max balance are required.', 'err'); return; }
  if (typeRaw === '__new__' && !type) { showMsg('mcon-msg', 'Please enter a name for the new consumable type.', 'err'); return; }
  if (!staff) { showMsg('mcon-msg', 'Please enter the name of the staff adding this consumable.', 'err'); return; }

  setBtn('btn-add-cons', true);
  try {
    await api({ action: 'saveConsumable', SN: sn, Type: type, Balance: Number(balance), MaxBalance: Number(maxBalance), Expiry: expiry, LastUsed: lastUsed });
    await api({ action: 'saveAudit', Timestamp: localTimestamp(), Event: 'Consumable added', Type: type, SN: sn, Staff: staff, Notes: `Balance: ${balance}/${maxBalance}${expiry ? ' | Expiry: ' + expiry : ''}` });

    state.consumables.push(normaliseConsumable({ SN: sn, Type: type, Balance: Number(balance), MaxBalance: Number(maxBalance), Expiry: expiry, LastUsed: lastUsed }));

    setSyncStatus('ok', 'Saved · ' + fmtTime());
    showMsg('mcon-msg', `Consumable ${sn} added.`, 'ok');
    document.getElementById('mcon-sn').value         = '';
    document.getElementById('mcon-balance').value    = '';
    document.getElementById('mcon-maxbalance').value = '';
    document.getElementById('mcon-expiry').value     = '';
    document.getElementById('mcon-lastused').value   = '';
    document.getElementById('mcon-staff').value      = '';
    document.getElementById('mcon-type').value       = '';
    document.getElementById('mcon-type-custom').value = '';
    document.getElementById('mcon-type-custom').style.display = 'none';
  } catch (e) {
    setSyncStatus('err', 'Save failed');
    showMsg('mcon-msg', 'Failed to save. Check your connection.', 'err');
  }
  setBtn('btn-add-cons', false);
}

async function condemnInstrument() {
  const type   = document.getElementById('mcnd-type').value;
  const sn     = document.getElementById('mcnd-sn').value;
  const reason = document.getElementById('mcnd-reason').value;
  const staff  = document.getElementById('mcnd-staff').value.trim();
  const notes  = document.getElementById('mcnd-notes').value.trim();

  if (!type || !sn || !reason || !staff) { showMsg('mcnd-msg', 'All fields except notes are required.', 'err'); return; }

  const inst = state.instruments.find(i => i.sn === sn);
  if (!inst) { showMsg('mcnd-msg', 'Instrument not found.', 'err'); return; }

  const prevStatus = inst.status;

  setBtn('btn-condemn', true);
  try {
    await api({ action: 'saveInstrument', SN: inst.sn, Type: inst.type, Status: 'Condemned', UsesLeft: inst.usesLeft, MaxLife: inst.maxLife, LastUsed: inst.lastUsed, LastCase: inst.lastCase, Remarks: inst.remarks });
    await api({ action: 'saveAudit', Timestamp: localTimestamp(), Event: 'Instrument condemned', Type: inst.type, SN: inst.sn, Staff: staff, Notes: `Reason: ${reason}${notes ? ' | ' + notes : ''}` });

    inst.status = 'Condemned';

    setSyncStatus('ok', 'Saved · ' + fmtTime());
    showMsg('mcnd-msg', `${sn} has been permanently retired and marked as Condemned.`, 'ok');
    document.getElementById('mcnd-staff').value = '';
    document.getElementById('mcnd-notes').value = '';
    document.getElementById('mcnd-type').value  = '';
    document.getElementById('mcnd-sn').innerHTML = '<option value="">Select SN...</option>';
  } catch (e) {
    inst.status = prevStatus;
    setSyncStatus('err', 'Save failed');
    showMsg('mcnd-msg', 'Failed to save. Check your connection.', 'err');
  }
  setBtn('btn-condemn', false);
}

// ── Fault log ─────────────────────────────────────────────────────────────────

function renderFaults() {
  const types = [...new Set(state.faults.map(f => f.Type || f.type || ''))].sort();
  const fd    = document.getElementById('ffilt-type');
  const cur   = fd.value;
  fd.innerHTML = '<option value="">All types</option>' + types.map(t => `<option value="${t}"${t === cur ? ' selected' : ''}>${t}</option>`).join('');

  const ft = fd.value;
  const fk = document.getElementById('ffilt-kind').value;
  const list = [...state.faults]
    .filter(f => (!ft || (f.Type || f.type) === ft) && (!fk || (f.Kind || f.kind) === fk))
    .sort((a, b) => (b.Date || b.date || '').localeCompare(a.Date || a.date || ''));

  document.getElementById('fault-list').innerHTML = list.length === 0
    ? '<div class="empty">No faults logged</div>'
    : list.map(f => `
      <div class="fi">
        <div class="fi-top">
          <span class="fi-sn">${f.SN || f.sn}</span>
          <span style="font-size:11px;color:var(--text3)">${f.Type || f.type}</span>
          ${fbadge(f.Kind || f.kind)}
          <span class="fi-date">${parseSheetDate(f.Date || f.date || '')}</span>
        </div>
        <div class="fi-note">${f.Notes || f.notes || '—'}${(f.Staff || f.staff) ? ' — ' + (f.Staff || f.staff) : ''}</div>
      </div>`).join('');
}

// ── Audit trail ───────────────────────────────────────────────────────────────

function filteredAuditRows() {
  const fe        = document.getElementById('afilt-event').value;
  const ft        = document.getElementById('afilt-type').value;
  const from      = document.getElementById('afilt-from').value;
  const to        = document.getElementById('afilt-to').value;
  const edateFrom = document.getElementById('afilt-edate-from').value;
  const edateTo   = document.getElementById('afilt-edate-to').value;

  return [...state.audit].reverse().filter(r => {
    const event  = r.Event     || r.event     || '';
    const type   = r.Type      || r.type      || '';
    const day    = parseSheetDate(r.Timestamp || r.timestamp || '');
    const edate  = parseSheetDate(r.EventDate || r.eventdate || '');
    return (!fe || event === fe)
        && (!ft || type === ft)
        && (!from || day >= from)
        && (!to   || day <= to)
        && (!edateFrom || (edate && edate >= edateFrom))
        && (!edateTo   || (edate && edate <= edateTo));
  });
}

function clearAuditFilters() {
  document.getElementById('afilt-event').value      = '';
  document.getElementById('afilt-type').value       = '';
  document.getElementById('afilt-from').value       = '';
  document.getElementById('afilt-to').value         = '';
  document.getElementById('afilt-edate-from').value = '';
  document.getElementById('afilt-edate-to').value   = '';
  renderAudit();
}

function renderAudit() {
  const events = [...new Set(state.audit.map(r => r.Event || r.event || ''))].filter(Boolean).sort();
  const ed  = document.getElementById('afilt-event');
  const curE = ed.value;
  ed.innerHTML = '<option value="">All events</option>' + events.map(e => `<option${e === curE ? ' selected' : ''}>${e}</option>`).join('');

  const types = [...new Set(state.audit.map(r => r.Type || r.type || ''))].filter(Boolean).sort();
  const td  = document.getElementById('afilt-type');
  const curT = td.value;
  td.innerHTML = '<option value="">All types</option>' + types.map(t => `<option value="${t}"${t === curT ? ' selected' : ''}>${t}</option>`).join('');

  const rows = filteredAuditRows();

  document.getElementById('audit-table').innerHTML = rows.length === 0
    ? '<tr><td colspan="7" class="empty">No events found</td></tr>'
    : rows.map(r => {
        const event  = r.Event     || r.event     || '';
        const edate  = parseSheetDate(r.EventDate || r.eventdate || '');
        return `
        <tr>
          <td style="font-family:var(--mono);font-size:11px;color:var(--text3)">${parseSheetTimestamp(r.Timestamp || r.timestamp || '')}</td>
          <td style="font-family:var(--mono);font-size:11px;color:var(--text3)">${edate || '—'}</td>
          <td><span class="badge ${auditBadgeClass(event)}">${event}</span></td>
          <td style="font-size:12px">${r.Type  || r.type  || ''}</td>
          <td class="mono">${r.SN    || r.sn    || ''}</td>
          <td style="font-size:12px">${r.Staff  || r.staff || '—'}</td>
          <td style="font-size:12px;color:var(--text2)">${r.Notes  || r.notes || '—'}</td>
        </tr>`;
      }).join('');
}

// ── Export ────────────────────────────────────────────────────────────────────

function dl(text, fn) {
  const a = document.createElement('a');
  a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(text);
  a.download = fn;
  a.click();
}

function csv(val) {
  return `"${(val || '').toString().replace(/"/g, '""')}"`;
}

function exportAll() {
  const rows = ['SN,Type,Status,Uses Left,Max Life,Last Used,Remarks',
    ...state.instruments.map(i => [i.sn, i.type, i.status, i.usesLeft, i.maxLife, i.lastUsed, i.remarks].map(csv).join(','))];
  dl(rows.join('\n'), 'instruments_' + localTimestamp().slice(0, 10) + '.csv');
}

function exportAudit() {
  const rows = ['Timestamp,Event,Type,SN,Staff,Notes',
    ...filteredAuditRows().map(r => [r.Timestamp || r.timestamp, r.Event || r.event, r.Type || r.type, r.SN || r.sn, r.Staff || r.staff, r.Notes || r.notes].map(csv).join(','))];
  dl(rows.join('\n'), 'audit_' + localTimestamp().slice(0, 10) + '.csv');
}

// ── Clock ─────────────────────────────────────────────────────────────────────

function updateClock() {
  const n = new Date();
  document.getElementById('clock').textContent =
    n.toLocaleDateString('en-SG', { weekday: 'short', day: 'numeric', month: 'short' }) +
    ' · ' +
    n.toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit' });
}
