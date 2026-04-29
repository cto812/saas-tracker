/* ============================================================
   KMC SaaS Tracker — Application Logic
   Plain vanilla JS. No frameworks. Stores to localStorage.
   ============================================================ */

(() => {
'use strict';

// ---------- Constants ----------
const STORAGE_KEY = 'kmc-saas-tracker.v1.records';
const SAMPLE_URL = 'data/sample-subscriptions.json';

const STATUSES = [
  'New Request',
  'Pending SOC Review',
  'SOC Approved',
  'SOC Rejected',
  'Pending Final Acceptance',
  'Approved / Active',
  'Rejected',
  'Cancelled',
  'Expired',
];

const STATUS_BADGE_CLASS = {
  'New Request': 'badge-new',
  'Pending SOC Review': 'badge-pending',
  'SOC Approved': 'badge-soc',
  'SOC Rejected': 'badge-rejected',
  'Pending Final Acceptance': 'badge-pending',
  'Approved / Active': 'badge-active',
  'Rejected': 'badge-rejected',
  'Cancelled': 'badge-cancelled',
  'Expired': 'badge-expired',
};

// ---------- State ----------
let records = [];
let currentView = 'dashboard';

// ---------- Utilities ----------
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const uid = () => 'sub_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);

const fmtMoney = (n) => {
  const v = Number(n) || 0;
  return v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
};

const fmtMoneyExact = (n) => {
  const v = Number(n) || 0;
  return v.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const fmtDate = (d) => {
  if (!d) return '—';
  const date = new Date(d);
  if (isNaN(date)) return '—';
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
};

const today = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

const daysBetween = (a, b) => {
  const ms = (b.getTime() - a.getTime());
  return Math.round(ms / (1000 * 60 * 60 * 24));
};

const escapeHTML = (s) => {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
};

// ---------- CSV utilities ----------
// Field schema — defines column order and which fields are numeric
const CSV_FIELDS = [
  'id', 'name', 'url', 'purpose',
  'department', 'client',
  'staffName', 'staffEmail', 'signupEmail',
  'termType', 'paymentMethod',
  'startDate', 'renewalDate',
  'autoRenew', 'cancelNoticeDays', 'cancelEmail',
  'costMonthly', 'costAnnual',
  'notes', 'status',
  'socReviewer', 'socDate', 'socComments',
  'finalApprover', 'finalDate', 'finalComments',
  'createdAt', 'updatedAt',
];
const CSV_NUMERIC_FIELDS = new Set(['cancelNoticeDays', 'costMonthly', 'costAnnual']);

function csvEscape(value) {
  if (value == null) return '';
  const s = String(value);
  // Quote if contains comma, quote, newline, or leading/trailing whitespace
  if (/[",\r\n]/.test(s) || /^\s|\s$/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function recordsToCSV(rows) {
  const lines = [CSV_FIELDS.join(',')];
  for (const r of rows) {
    lines.push(CSV_FIELDS.map(f => csvEscape(r[f])).join(','));
  }
  return lines.join('\r\n');
}

// Robust CSV parser — handles quotes, escaped quotes, embedded commas/newlines
function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let i = 0;
  let inQuotes = false;
  // Strip BOM
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const len = text.length;

  while (i < len) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"') { inQuotes = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r') {
      // handle CRLF and lone CR
      row.push(field); field = '';
      rows.push(row); row = [];
      i++;
      if (text[i] === '\n') i++;
      continue;
    }
    if (c === '\n') {
      row.push(field); field = '';
      rows.push(row); row = [];
      i++; continue;
    }
    field += c; i++;
  }
  // flush last field/row (skip trailing empty row from final newline)
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Drop a trailing fully-empty row
  while (rows.length && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') {
    rows.pop();
  }
  return rows;
}

function csvToRecords(text) {
  const grid = parseCSV(text);
  if (!grid.length) return [];
  const header = grid[0].map(h => h.trim());
  const out = [];
  for (let r = 1; r < grid.length; r++) {
    const cells = grid[r];
    if (cells.length === 1 && cells[0] === '') continue;  // blank line
    const obj = {};
    for (let c = 0; c < header.length; c++) {
      const key = header[c];
      if (!key) continue;
      let v = cells[c] != null ? cells[c] : '';
      if (CSV_NUMERIC_FIELDS.has(key)) {
        if (v === '' || v == null) {
          obj[key] = (key === 'cancelNoticeDays') ? 0 : null;
        } else {
          const n = Number(v);
          obj[key] = isNaN(n) ? v : n;
        }
      } else {
        obj[key] = v;
      }
    }
    out.push(obj);
  }
  return out;
}

// ---------- Storage ----------
function loadRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    records = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(records)) records = [];
  } catch (e) {
    console.error('Failed to load records', e);
    records = [];
  }
}

function saveRecords() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch (e) {
    toast('Failed to save: storage may be full', 'error');
    console.error(e);
  }
}

// ---------- Business logic ----------
function daysUntilRenewal(record) {
  if (!record.renewalDate) return null;
  const r = new Date(record.renewalDate);
  if (isNaN(r)) return null;
  r.setHours(0, 0, 0, 0);
  return daysBetween(today(), r);
}

function cancellationStatus(record) {
  // Returns: { state: 'window-open'|'deadline-passed'|'safe'|'unknown', daysToDeadline }
  const dRenew = daysUntilRenewal(record);
  const notice = Number(record.cancelNoticeDays);
  if (dRenew == null || isNaN(notice)) return { state: 'unknown', daysToDeadline: null };
  const daysToDeadline = dRenew - notice;
  if (dRenew < 0) return { state: 'expired', daysToDeadline };
  if (daysToDeadline < 0) return { state: 'deadline-passed', daysToDeadline };
  if (daysToDeadline <= 0 || (notice > 0 && dRenew <= notice)) {
    return { state: 'window-open', daysToDeadline };
  }
  return { state: 'safe', daysToDeadline };
}

function isActive(r) { return r.status === 'Approved / Active'; }

function computeMetrics() {
  const m = {
    counts: {
      total: records.length,
      active: 0,
      newReq: 0,
      pendingSoc: 0,
      pendingFinal: 0,
      autoRenew: 0,
    },
    monthlySpend: 0,
    annualSpend: 0,
    upcoming: { d30: 0, d60: 0, d90: 0 },
    byStatus: {},
    byDept: {},
    byClient: {},
    deptSpendMonthly: {},
    deptSpendAnnual: {},
    actions: [],
  };

  for (const r of records) {
    m.byStatus[r.status] = (m.byStatus[r.status] || 0) + 1;

    if (r.status === 'Approved / Active') m.counts.active++;
    if (r.status === 'New Request') m.counts.newReq++;
    if (r.status === 'Pending SOC Review') m.counts.pendingSoc++;
    if (r.status === 'Pending Final Acceptance') m.counts.pendingFinal++;

    if (r.department) m.byDept[r.department] = (m.byDept[r.department] || 0) + 1;
    if (r.client) m.byClient[r.client] = (m.byClient[r.client] || 0) + 1;

    if (isActive(r)) {
      const monthly = Number(r.costMonthly) || 0;
      const annual = Number(r.costAnnual) || (monthly * 12);
      m.monthlySpend += monthly;
      m.annualSpend += annual;
      if (r.department) {
        m.deptSpendMonthly[r.department] = (m.deptSpendMonthly[r.department] || 0) + monthly;
        m.deptSpendAnnual[r.department]  = (m.deptSpendAnnual[r.department]  || 0) + annual;
      }
      if (r.autoRenew === 'Yes') m.counts.autoRenew++;

      const d = daysUntilRenewal(r);
      if (d != null && d >= 0) {
        if (d <= 30) m.upcoming.d30++;
        if (d <= 60) m.upcoming.d60++;
        if (d <= 90) m.upcoming.d90++;
      }

      const cs = cancellationStatus(r);
      if (cs.state === 'window-open') {
        m.actions.push({
          severity: 'warn',
          name: r.name,
          id: r.id,
          msg: `Cancellation window now open · renews in ${d} day${d===1?'':'s'} · ${r.cancelNoticeDays}-day notice required`,
        });
      } else if (cs.state === 'deadline-passed') {
        m.actions.push({
          severity: 'danger',
          name: r.name,
          id: r.id,
          msg: `Cancellation deadline passed · ${Math.abs(cs.daysToDeadline)} day${Math.abs(cs.daysToDeadline)===1?'':'s'} ago · auto-renew likely`,
        });
      } else if (d != null && d >= 0 && d <= 30) {
        m.actions.push({
          severity: 'info',
          name: r.name,
          id: r.id,
          msg: `Renews in ${d} day${d===1?'':'s'}${r.autoRenew === 'Yes' ? ' · auto-renew on' : ''}`,
        });
      }

      if (Number(r.cancelNoticeDays) > 0 && !r.cancelEmail) {
        m.actions.push({
          severity: 'warn',
          name: r.name,
          id: r.id,
          msg: `Notice of ${r.cancelNoticeDays} days required but no termination email recorded`,
        });
      }
    }
  }
  return m;
}

// ---------- Toast / Modal ----------
function toast(msg, type = '') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast' + (type ? ' ' + type : '');
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 3000);
}

function confirmModal({ title, body, okText = 'Confirm', danger = true }) {
  return new Promise(resolve => {
    const modal = $('#modal');
    $('#modal-title').textContent = title;
    $('#modal-body').textContent = body;
    const okBtn = $('#modal-ok');
    okBtn.textContent = okText;
    okBtn.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');
    modal.classList.remove('hidden');

    const cleanup = (result) => {
      modal.classList.add('hidden');
      okBtn.removeEventListener('click', onOk);
      $('#modal-cancel').removeEventListener('click', onCancel);
      modal.removeEventListener('click', onBg);
      resolve(result);
    };
    const onOk = () => cleanup(true);
    const onCancel = () => cleanup(false);
    const onBg = (e) => { if (e.target === modal) cleanup(false); };

    okBtn.addEventListener('click', onOk);
    $('#modal-cancel').addEventListener('click', onCancel);
    modal.addEventListener('click', onBg);
  });
}

// ---------- View switching ----------
function switchView(view) {
  currentView = view;
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  if (view === 'dashboard') renderDashboard();
  if (view === 'list') renderList();
  if (view === 'data') renderDataInfo();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------- Dashboard render ----------
function renderDashboard() {
  const m = computeMetrics();

  $('#kpi-active').textContent = m.counts.active;
  $('#kpi-new').textContent = m.counts.newReq;
  $('#kpi-soc').textContent = m.counts.pendingSoc;
  $('#kpi-final').textContent = m.counts.pendingFinal;
  $('#kpi-monthly').textContent = fmtMoney(m.monthlySpend);
  $('#kpi-annual').textContent = fmtMoney(m.annualSpend);

  $('#renew-30').textContent = m.upcoming.d30;
  $('#renew-60').textContent = m.upcoming.d60;
  $('#renew-90').textContent = m.upcoming.d90;
  $('#renew-auto').textContent = m.counts.autoRenew;

  // Status breakdown bars
  const statusEl = $('#status-breakdown');
  const statusEntries = Object.entries(m.byStatus).sort((a, b) => b[1] - a[1]);
  const maxStatus = Math.max(1, ...statusEntries.map(e => e[1]));
  statusEl.innerHTML = statusEntries.length
    ? statusEntries.map(([s, n]) => `
      <div class="bar-row">
        <span class="bar-label">${escapeHTML(s)}</span>
        <span class="bar-track"><span class="bar-fill" style="width:${(n / maxStatus) * 100}%"></span></span>
        <span class="bar-value">${n}</span>
      </div>`).join('')
    : '<p class="action-empty">No records yet.</p>';

  // Department spend bars
  const deptEl = $('#dept-spend');
  const deptEntries = Object.entries(m.deptSpendMonthly).sort((a, b) => b[1] - a[1]);
  const maxDept = Math.max(1, ...deptEntries.map(e => e[1]));
  deptEl.innerHTML = deptEntries.length
    ? deptEntries.map(([d, monthly]) => {
        const annual = m.deptSpendAnnual[d] || (monthly * 12);
        return `
          <div class="bar-row">
            <span class="bar-label">${escapeHTML(d)}</span>
            <span class="bar-track"><span class="bar-fill" style="width:${(monthly / maxDept) * 100}%"></span></span>
            <span class="bar-value">${fmtMoney(monthly)}/mo<span class="sub">${fmtMoney(annual)}/yr</span></span>
          </div>`;
      }).join('')
    : '<p class="action-empty">No active subscriptions yet.</p>';

  // Clients
  const clientEl = $('#client-list');
  const clientEntries = Object.entries(m.byClient).sort((a, b) => b[1] - a[1]);
  const maxClient = Math.max(1, ...clientEntries.map(e => e[1]));
  clientEl.innerHTML = clientEntries.length
    ? clientEntries.map(([c, n]) => `
      <div class="bar-row">
        <span class="bar-label">${escapeHTML(c)}</span>
        <span class="bar-track"><span class="bar-fill" style="width:${(n / maxClient) * 100}%"></span></span>
        <span class="bar-value">${n}</span>
      </div>`).join('')
    : '<p class="action-empty">No client tags yet.</p>';

  // Action items
  const actionsEl = $('#action-items');
  const order = { danger: 0, warn: 1, info: 2 };
  m.actions.sort((a, b) => order[a.severity] - order[b.severity]);
  actionsEl.innerHTML = m.actions.length
    ? m.actions.map(a => `
      <div class="action-item ${a.severity}">
        <span class="action-name">${escapeHTML(a.name)}</span>
        <span class="action-msg">${escapeHTML(a.msg)}</span>
        <button class="action-action" data-edit="${a.id}">Open</button>
      </div>`).join('')
    : '<p class="action-empty">All clear — no pending action items.</p>';

  $$('.action-action', actionsEl).forEach(btn => {
    btn.addEventListener('click', () => editRecord(btn.dataset.edit));
  });
}

// ---------- List render ----------
function populateFilterOptions() {
  const statusSel = $('#filter-status');
  statusSel.innerHTML = '<option value="">All statuses</option>' +
    STATUSES.map(s => `<option value="${escapeHTML(s)}">${escapeHTML(s)}</option>`).join('');

  const deptSel = $('#filter-dept');
  const depts = Array.from(new Set(records.map(r => r.department).filter(Boolean))).sort();
  deptSel.innerHTML = '<option value="">All departments</option>' +
    depts.map(d => `<option value="${escapeHTML(d)}">${escapeHTML(d)}</option>`).join('');
}

function renderList() {
  populateFilterOptions();

  const q = $('#filter-search').value.trim().toLowerCase();
  const fStatus = $('#filter-status').value;
  const fDept = $('#filter-dept').value;
  const fAuto = $('#filter-auto').value;
  const sort = $('#filter-sort').value;

  let rows = records.slice();

  if (q) {
    rows = rows.filter(r => [
      r.name, r.department, r.staffName, r.client, r.staffEmail, r.signupEmail,
    ].filter(Boolean).some(v => String(v).toLowerCase().includes(q)));
  }
  if (fStatus) rows = rows.filter(r => r.status === fStatus);
  if (fDept) rows = rows.filter(r => r.department === fDept);
  if (fAuto) rows = rows.filter(r => (r.autoRenew || 'Unknown') === fAuto);

  const sorters = {
    'renewal-asc':  (a, b) => (a.renewalDate || '9999') > (b.renewalDate || '9999') ? 1 : -1,
    'renewal-desc': (a, b) => (a.renewalDate || '0000') < (b.renewalDate || '0000') ? 1 : -1,
    'name-asc':     (a, b) => (a.name || '').localeCompare(b.name || ''),
    'cost-desc':    (a, b) => (Number(b.costMonthly)||0) - (Number(a.costMonthly)||0),
    'cost-asc':     (a, b) => (Number(a.costMonthly)||0) - (Number(b.costMonthly)||0),
  };
  rows.sort(sorters[sort] || sorters['renewal-asc']);

  const tbody = $('#subscriptions-tbody');
  const empty = $('#empty-state');

  if (!rows.length) {
    tbody.innerHTML = '';
    empty.classList.remove('hidden');
    if (!records.length) {
      empty.querySelector('p').textContent = 'No subscriptions yet. Click "+ New Request" to add the first one, or load sample data from the Data tab.';
    } else {
      empty.querySelector('p').textContent = 'No subscriptions match your filters.';
    }
    return;
  }
  empty.classList.add('hidden');

  tbody.innerHTML = rows.map(r => {
    const d = daysUntilRenewal(r);
    const cs = cancellationStatus(r);
    let rowCls = '';
    if (isActive(r)) {
      if (cs.state === 'deadline-passed') rowCls = 'row-danger';
      else if (cs.state === 'window-open' || (d != null && d >= 0 && d <= 30)) rowCls = 'row-warn';
      else if (Number(r.cancelNoticeDays) > 0 && !r.cancelEmail) rowCls = 'row-warn';
    }
    let renewalCell = '<span class="secondary">—</span>';
    if (r.renewalDate) {
      const dl = d == null ? '' :
        d < 0 ? `<span style="color:var(--danger)">expired ${Math.abs(d)}d ago</span>` :
        d === 0 ? '<span style="color:var(--danger)">today</span>' :
        `<span style="color:${d <= 30 ? 'var(--c-orange)' : 'var(--ink-mute)'}">in ${d}d</span>`;
      renewalCell = `${fmtDate(r.renewalDate)}<br><span style="font-size:11px">${dl}</span>`;
    }

    const badgeCls = STATUS_BADGE_CLASS[r.status] || 'badge-new';

    return `
      <tr class="${rowCls}">
        <td class="saas-cell">
          ${escapeHTML(r.name)}
          ${r.url ? `<span class="saas-url">${escapeHTML(r.url.replace(/^https?:\/\//,''))}</span>` : ''}
        </td>
        <td class="secondary">${escapeHTML(r.department || '—')}</td>
        <td>
          ${escapeHTML(r.staffName || '—')}
          ${r.staffEmail ? `<br><span style="font-size:11px;color:var(--ink-mute)">${escapeHTML(r.staffEmail)}</span>` : ''}
        </td>
        <td class="secondary">${escapeHTML(r.client || '—')}</td>
        <td><span class="badge ${badgeCls}">${escapeHTML(r.status)}</span></td>
        <td>${renewalCell}</td>
        <td class="secondary">${escapeHTML(r.autoRenew || 'Unknown')}</td>
        <td class="num">${r.costMonthly ? fmtMoneyExact(r.costMonthly) : '—'}</td>
        <td><button class="icon-btn" data-edit="${r.id}">Open</button></td>
      </tr>`;
  }).join('');

  $$('button[data-edit]', tbody).forEach(btn =>
    btn.addEventListener('click', () => editRecord(btn.dataset.edit))
  );
}

// ---------- Form ----------
function clearForm() {
  $('#saas-form').reset();
  $('#f-id').value = '';
  $('#form-eyebrow').textContent = 'Onboarding';
  $('#form-title').textContent = 'New SaaS Request';
  $('#form-sub').textContent = 'Submit a SaaS subscription for review and approval';
  $('#btn-delete').classList.add('hidden');
  $('#f-status').value = 'New Request';
  $('#f-notice').value = '30';
  $('#f-auto').value = 'Unknown';
}

function fillForm(r) {
  $('#f-id').value = r.id;
  $('#f-name').value = r.name || '';
  $('#f-url').value = r.url || '';
  $('#f-purpose').value = r.purpose || '';
  $('#f-dept').value = r.department || '';
  $('#f-client').value = r.client || '';
  $('#f-staff').value = r.staffName || '';
  $('#f-staff-email').value = r.staffEmail || '';
  $('#f-signup-email').value = r.signupEmail || '';
  $('#f-term-type').value = r.termType || '';
  $('#f-payment').value = r.paymentMethod || '';
  $('#f-start').value = r.startDate || '';
  $('#f-renewal').value = r.renewalDate || '';
  $('#f-auto').value = r.autoRenew || 'Unknown';
  $('#f-notice').value = String(r.cancelNoticeDays != null ? r.cancelNoticeDays : 30);
  $('#f-cancel-email').value = r.cancelEmail || '';
  $('#f-cost-monthly').value = r.costMonthly || '';
  $('#f-cost-annual').value = r.costAnnual || '';
  $('#f-notes').value = r.notes || '';
  $('#f-status').value = r.status || 'New Request';
  $('#f-soc-name').value = r.socReviewer || '';
  $('#f-soc-date').value = r.socDate || '';
  $('#f-soc-comments').value = r.socComments || '';
  $('#f-final-name').value = r.finalApprover || '';
  $('#f-final-date').value = r.finalDate || '';
  $('#f-final-comments').value = r.finalComments || '';

  $('#form-eyebrow').textContent = 'Editing';
  $('#form-title').textContent = r.name || 'Edit Subscription';
  $('#form-sub').textContent = `Record · ${r.id}`;
  $('#btn-delete').classList.remove('hidden');
}

function readForm() {
  return {
    id: $('#f-id').value || uid(),
    name: $('#f-name').value.trim(),
    url: $('#f-url').value.trim(),
    purpose: $('#f-purpose').value.trim(),
    department: $('#f-dept').value.trim(),
    client: $('#f-client').value.trim(),
    staffName: $('#f-staff').value.trim(),
    staffEmail: $('#f-staff-email').value.trim(),
    signupEmail: $('#f-signup-email').value.trim(),
    termType: $('#f-term-type').value,
    paymentMethod: $('#f-payment').value.trim(),
    startDate: $('#f-start').value,
    renewalDate: $('#f-renewal').value,
    autoRenew: $('#f-auto').value,
    cancelNoticeDays: Number($('#f-notice').value) || 0,
    cancelEmail: $('#f-cancel-email').value.trim(),
    costMonthly: $('#f-cost-monthly').value ? Number($('#f-cost-monthly').value) : null,
    costAnnual: $('#f-cost-annual').value ? Number($('#f-cost-annual').value) : null,
    notes: $('#f-notes').value.trim(),
    status: $('#f-status').value,
    socReviewer: $('#f-soc-name').value.trim(),
    socDate: $('#f-soc-date').value,
    socComments: $('#f-soc-comments').value.trim(),
    finalApprover: $('#f-final-name').value.trim(),
    finalDate: $('#f-final-date').value,
    finalComments: $('#f-final-comments').value.trim(),
    updatedAt: new Date().toISOString(),
  };
}

function editRecord(id) {
  const r = records.find(x => x.id === id);
  if (!r) { toast('Record not found', 'error'); return; }
  clearForm();
  fillForm(r);
  switchView('form');
}

function newRecord() {
  clearForm();
  switchView('form');
}

function saveForm(e) {
  e.preventDefault();
  const data = readForm();

  if (!data.name) { toast('SaaS Name is required', 'error'); return; }
  if (!data.purpose) { toast('Business justification is required', 'error'); return; }
  if (!data.department) { toast('Department is required', 'error'); return; }
  if (!data.staffName) { toast('Staff name is required', 'error'); return; }
  if (!data.staffEmail) { toast('Staff email is required', 'error'); return; }
  if (!data.termType) { toast('Subscription term type is required', 'error'); return; }

  if (data.costMonthly && !data.costAnnual) data.costAnnual = data.costMonthly * 12;

  const idx = records.findIndex(r => r.id === data.id);
  if (idx >= 0) {
    data.createdAt = records[idx].createdAt || data.updatedAt;
    records[idx] = data;
    toast('Subscription updated', 'success');
  } else {
    data.createdAt = data.updatedAt;
    records.push(data);
    toast('Subscription saved', 'success');
  }
  saveRecords();
  switchView('list');
}

async function deleteCurrent() {
  const id = $('#f-id').value;
  if (!id) return;
  const r = records.find(x => x.id === id);
  const ok = await confirmModal({
    title: 'Delete subscription?',
    body: `This will permanently remove "${r ? r.name : 'this record'}" from your tracker.`,
    okText: 'Delete',
  });
  if (!ok) return;
  records = records.filter(x => x.id !== id);
  saveRecords();
  toast('Subscription deleted', 'success');
  switchView('list');
}

// ---------- Data view ----------
function renderDataInfo() {
  $('#storage-count').textContent = records.length;
  const bytes = new Blob([JSON.stringify(records)]).size;
  const kb = (bytes / 1024).toFixed(1);
  $('#storage-size').textContent = `${kb} KB`;
}

function exportJSON() {
  const payload = {
    exportedAt: new Date().toISOString(),
    appVersion: '1.0',
    records: records,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `kmc-saas-subscriptions-${new Date().toISOString().slice(0,10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast('Exported JSON file', 'success');
}

async function importJSON(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    let imported;
    if (Array.isArray(data)) imported = data;
    else if (data && Array.isArray(data.records)) imported = data.records;
    else { toast('JSON does not look like a tracker export', 'error'); return; }

    const ok = await confirmModal({
      title: 'Replace existing records?',
      body: `This will replace your current ${records.length} record(s) with ${imported.length} record(s) from the file.`,
      okText: 'Replace',
    });
    if (!ok) return;

    imported = imported.map(r => ({
      id: r.id || uid(),
      updatedAt: r.updatedAt || new Date().toISOString(),
      createdAt: r.createdAt || r.updatedAt || new Date().toISOString(),
      ...r,
    }));

    records = imported;
    saveRecords();
    toast(`Imported ${records.length} record(s)`, 'success');
    if (currentView === 'dashboard') renderDashboard();
    if (currentView === 'list') renderList();
    renderDataInfo();
  } catch (e) {
    console.error(e);
    toast('Failed to read JSON: ' + e.message, 'error');
  }
}

// ---------- CSV export / import ----------
function exportCSV() {
  const csv = recordsToCSV(records);
  // Prepend BOM so Excel detects UTF-8
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `kmc-saas-subscriptions-${new Date().toISOString().slice(0,10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast('Exported CSV file', 'success');
}

function downloadCSVTemplate() {
  const headerRow = CSV_FIELDS.join(',');
  // One example row to make field meanings obvious
  const example = {
    id: '',
    name: 'Example SaaS',
    url: 'https://example.com',
    purpose: 'Describe the business justification here',
    department: 'IT',
    client: 'Internal',
    staffName: 'Jane Doe',
    staffEmail: 'jane.doe@example.com',
    signupEmail: 'admin@example.com',
    termType: 'Annual by credit card',
    paymentMethod: 'Corporate Amex',
    startDate: '2026-01-01',
    renewalDate: '2027-01-01',
    autoRenew: 'Yes',
    cancelNoticeDays: 30,
    cancelEmail: 'billing@example.com',
    costMonthly: 100,
    costAnnual: 1200,
    notes: 'Optional notes',
    status: 'New Request',
    socReviewer: '',
    socDate: '',
    socComments: '',
    finalApprover: '',
    finalDate: '',
    finalComments: '',
    createdAt: '',
    updatedAt: '',
  };
  const exampleRow = CSV_FIELDS.map(f => csvEscape(example[f])).join(',');
  const csv = headerRow + '\r\n' + exampleRow;
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'kmc-saas-tracker-template.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast('Template downloaded', 'success');
}

async function importCSV(file) {
  try {
    const text = await file.text();
    const incoming = csvToRecords(text);
    if (!incoming.length) {
      toast('CSV had no data rows', 'error');
      return;
    }

    // Sort into updates vs new
    const byId = new Map(records.map(r => [r.id, r]));
    const updates = [];
    const adds = [];
    const skipped = [];
    for (const inc of incoming) {
      // Require at least a name to count as a real record
      if (!inc.name || !String(inc.name).trim()) {
        skipped.push(inc);
        continue;
      }
      if (inc.id && byId.has(inc.id)) {
        updates.push(inc);
      } else {
        adds.push(inc);
      }
    }

    const summary = [
      `${updates.length} update(s)`,
      `${adds.length} new record(s)`,
    ];
    if (skipped.length) summary.push(`${skipped.length} skipped (no name)`);

    const ok = await confirmModal({
      title: 'Apply CSV changes?',
      body: `From ${incoming.length} CSV row(s): ${summary.join(', ')}. Existing records not in the CSV will be kept unchanged.`,
      okText: 'Apply Changes',
      danger: false,
    });
    if (!ok) return;

    const now = new Date().toISOString();

    // Apply updates (merge — only overwrite fields present in CSV)
    for (const inc of updates) {
      const existing = byId.get(inc.id);
      const merged = { ...existing };
      for (const key of Object.keys(inc)) {
        // Only overwrite if CSV provided a non-empty value, except numeric 0 / null which we still respect
        const v = inc[key];
        if (v !== '' && v != null) merged[key] = v;
        else if (CSV_NUMERIC_FIELDS.has(key) && v === null) merged[key] = null;
      }
      merged.updatedAt = now;
      byId.set(inc.id, merged);
    }

    // Apply adds
    for (const inc of adds) {
      const newRec = {
        ...inc,
        id: inc.id && String(inc.id).trim() ? inc.id : uid(),
        createdAt: inc.createdAt || now,
        updatedAt: now,
        // sensible defaults if missing
        status: inc.status || 'New Request',
        autoRenew: inc.autoRenew || 'Unknown',
        cancelNoticeDays: inc.cancelNoticeDays != null ? inc.cancelNoticeDays : 0,
      };
      byId.set(newRec.id, newRec);
    }

    records = Array.from(byId.values());
    saveRecords();
    toast(`Applied: ${updates.length} updated, ${adds.length} added`, 'success');
    if (currentView === 'dashboard') renderDashboard();
    if (currentView === 'list') renderList();
    renderDataInfo();
  } catch (e) {
    console.error(e);
    toast('Failed to read CSV: ' + e.message, 'error');
  }
}

async function loadSample() {
  const ok = await confirmModal({
    title: 'Load sample data?',
    body: 'This will replace your current records with a sample dataset for demonstration.',
    okText: 'Load Sample',
  });
  if (!ok) return;
  try {
    const res = await fetch(SAMPLE_URL, { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const imported = Array.isArray(data) ? data : (data.records || []);
    records = imported.map(r => ({
      id: r.id || uid(),
      createdAt: r.createdAt || new Date().toISOString(),
      updatedAt: r.updatedAt || new Date().toISOString(),
      ...r,
    }));
    saveRecords();
    toast(`Loaded ${records.length} sample record(s)`, 'success');
    if (currentView === 'dashboard') renderDashboard();
    if (currentView === 'list') renderList();
    renderDataInfo();
  } catch (e) {
    console.error(e);
    toast('Could not load sample data. If running locally, ensure data/sample-subscriptions.json is reachable.', 'error');
  }
}

async function clearAll() {
  const ok = await confirmModal({
    title: 'Clear all data?',
    body: `Permanently delete all ${records.length} record(s) from this browser. This cannot be undone.`,
    okText: 'Clear Everything',
  });
  if (!ok) return;
  records = [];
  saveRecords();
  toast('All data cleared', 'success');
  if (currentView === 'dashboard') renderDashboard();
  if (currentView === 'list') renderList();
  renderDataInfo();
}

// ---------- Wire events ----------
function wire() {
  $$('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  $$('[data-go]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.go === 'form') newRecord();
      else switchView(btn.dataset.go);
    });
  });

  $('#saas-form').addEventListener('submit', saveForm);
  $('#btn-delete').addEventListener('click', deleteCurrent);

  ['#filter-search', '#filter-status', '#filter-dept', '#filter-auto', '#filter-sort']
    .forEach(sel => $(sel).addEventListener('input', renderList));

  $('#dash-refresh').addEventListener('click', () => {
    renderDashboard();
    toast('Dashboard refreshed');
  });

  $('#btn-export').addEventListener('click', exportJSON);
  $('#btn-import').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', e => {
    const f = e.target.files[0];
    if (f) importJSON(f);
    e.target.value = '';
  });

  $('#btn-export-csv').addEventListener('click', exportCSV);
  $('#btn-csv-template').addEventListener('click', downloadCSVTemplate);
  $('#btn-import-csv').addEventListener('click', () => $('#import-csv-file').click());
  $('#import-csv-file').addEventListener('change', e => {
    const f = e.target.files[0];
    if (f) importCSV(f);
    e.target.value = '';
  });

  $('#btn-sample').addEventListener('click', loadSample);
  $('#btn-clear').addEventListener('click', clearAll);

  $('#f-cost-monthly').addEventListener('blur', () => {
    const m = Number($('#f-cost-monthly').value);
    if (m && !$('#f-cost-annual').value) {
      $('#f-cost-annual').value = (m * 12).toFixed(2);
    }
  });
}

// ---------- Init ----------
function init() {
  loadRecords();
  wire();
  switchView('dashboard');
}

document.addEventListener('DOMContentLoaded', init);

})();
