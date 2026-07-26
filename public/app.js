'use strict';

// ---- tiny state ----
const state = {
  token: sessionStorage.getItem('token') || null,
  user: JSON.parse(sessionStorage.getItem('user') || 'null'),
  page: 1,
  limit: 10,
  currentLeadId: null,
  usersCache: [],
};

// NOTE: hiding buttons/tabs based on role here is UX only. Every one of
// these actions is re-checked and enforced by the server (see src/middleware.js
// and src/routes/leads.js) — a member who forges a request directly against
// the API still gets a 403, never just a hidden button.

async function api(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.token) headers['Authorization'] = `Bearer ${state.token}`;
  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  const text = await res.text();
  if (text) { try { data = JSON.parse(text); } catch { data = text; } }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// ---- tab / view switching ----
function showTab(tab) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('main > section').forEach((s) => s.classList.add('hidden'));
  document.getElementById(`view-${tab}`).classList.remove('hidden');
  if (tab === 'dashboard') loadLeads();
  if (tab === 'team') loadTeam();
}

document.getElementById('tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-tab]');
  if (!btn || btn.classList.contains('hidden')) return;
  showTab(btn.dataset.tab);
});

function renderWhoAmI() {
  const el = document.getElementById('whoami');
  const loginTab = document.getElementById('tab-login');
  const dashTab = document.getElementById('tab-dashboard');
  const teamTab = document.getElementById('tab-team');

  if (!state.user) {
    el.innerHTML = '';
    loginTab.classList.remove('hidden');
    dashTab.classList.add('hidden');
    teamTab.classList.add('hidden');
    return;
  }
  loginTab.classList.add('hidden');
  dashTab.classList.remove('hidden');
  teamTab.classList.toggle('hidden', state.user.role !== 'admin');
  document.getElementById('filter-assigned-wrap').classList.toggle('hidden', state.user.role !== 'admin');
  document.getElementById('new-lead-btn').classList.toggle('hidden', state.user.role !== 'admin');

  el.innerHTML = `
    <span>${state.user.name}</span>
    <span class="role-badge">${state.user.role}</span>
    <button id="logout-btn">Log out</button>
  `;
  document.getElementById('logout-btn').addEventListener('click', logout);
}

function logout() {
  state.token = null;
  state.user = null;
  sessionStorage.removeItem('token');
  sessionStorage.removeItem('user');
  renderWhoAmI();
  showTab('capture');
}

// ---- public capture form ----
document.getElementById('capture-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const msg = document.getElementById('capture-msg');
  const data = Object.fromEntries(new FormData(form).entries());
  try {
    const res = await api('POST', '/public/leads', data);
    msg.innerHTML = `<div class="msg ok">${res.message}</div>`;
    form.reset();
  } catch (err) {
    msg.innerHTML = `<div class="msg err">${err.message}</div>`;
  }
});

// ---- login ----
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const msg = document.getElementById('login-msg');
  const data = Object.fromEntries(new FormData(form).entries());
  try {
    const res = await api('POST', '/auth/login', data);
    state.token = res.token;
    state.user = res.user;
    sessionStorage.setItem('token', state.token);
    sessionStorage.setItem('user', JSON.stringify(state.user));
    form.reset();
    msg.innerHTML = '';
    renderWhoAmI();
    showTab('dashboard');
  } catch (err) {
    msg.innerHTML = `<div class="msg err">${err.message}</div>`;
  }
});

// ---- dashboard: leads list ----
async function loadAssignedFilterOptions() {
  if (state.user.role !== 'admin') return;
  try {
    const res = await api('GET', '/users');
    state.usersCache = res.users;
    const sel = document.getElementById('filter-assigned');
    const existing = new Set(['', 'unassigned']);
    [...sel.options].forEach((o) => { if (!existing.has(o.value)) o.remove(); });
    res.users.forEach((u) => {
      const opt = document.createElement('option');
      opt.value = u.id; opt.textContent = u.name;
      sel.appendChild(opt);
    });
  } catch { /* member: ignore, route is admin-only */ }
}

function statusPill(status) {
  return `<span class="status-pill status-${status}">${status}</span>`;
}

async function loadLeads() {
  await loadAssignedFilterOptions();
  const status = document.getElementById('filter-status').value;
  const assigned = document.getElementById('filter-assigned').value;
  const search = document.getElementById('filter-search').value;
  const qs = new URLSearchParams({ page: state.page, limit: state.limit });
  if (status) qs.set('status', status);
  if (assigned) qs.set('assigned_to', assigned);
  if (search) qs.set('search', search);

  const res = await api('GET', `/leads?${qs.toString()}`);
  const tbody = document.getElementById('leads-tbody');
  tbody.innerHTML = res.data.map((lead) => `
    <tr class="lead-row" data-id="${lead.id}">
      <td>${escapeHtml(lead.name)}</td>
      <td>${escapeHtml(lead.company || '—')}</td>
      <td>${statusPill(lead.status)}</td>
      <td>${assignedLabel(lead.assigned_to)}</td>
      <td>${new Date(lead.created_at + 'Z').toLocaleDateString()}</td>
    </tr>
  `).join('') || `<tr><td colspan="5" style="color:var(--text-dim)">No leads found.</td></tr>`;

  tbody.querySelectorAll('tr.lead-row').forEach((row) => {
    row.addEventListener('click', () => openLead(row.dataset.id));
  });

  document.getElementById('page-info').textContent =
    `Page ${res.pagination.page} of ${res.pagination.totalPages} (${res.pagination.total} leads)`;
  document.getElementById('prev-page').disabled = res.pagination.page <= 1;
  document.getElementById('next-page').disabled = res.pagination.page >= res.pagination.totalPages;
}

function assignedLabel(id) {
  if (!id) return '<span style="color:var(--text-dim)">Unassigned</span>';
  const u = state.usersCache.find((u) => u.id === id);
  return u ? escapeHtml(u.name) : (id === state.user.id ? 'You' : `User #${id}`);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

document.getElementById('apply-filters').addEventListener('click', () => { state.page = 1; loadLeads(); });
document.getElementById('prev-page').addEventListener('click', () => { state.page--; loadLeads(); });
document.getElementById('next-page').addEventListener('click', () => { state.page++; loadLeads(); });

document.getElementById('new-lead-btn').addEventListener('click', async () => {
  const name = prompt('Lead name?');
  if (!name) return;
  const email = prompt('Lead email?');
  if (!email) return;
  try {
    await api('POST', '/leads', { name, email });
    loadLeads();
  } catch (err) { alert(err.message); }
});

// ---- lead detail modal ----
async function openLead(id) {
  state.currentLeadId = id;
  const [leadRes, notesRes, activityRes] = await Promise.all([
    api('GET', `/leads/${id}`),
    api('GET', `/leads/${id}/notes`),
    api('GET', `/leads/${id}/activity`),
  ]);
  const lead = leadRes.lead;

  document.getElementById('modal-title').textContent = lead.name;
  document.getElementById('modal-status-pill').outerHTML = statusPill(lead.status).replace('span', 'span id="modal-status-pill"');
  document.getElementById('modal-detail').innerHTML = `
    <div><span class="k">Email</span>${escapeHtml(lead.email)}</div>
    <div><span class="k">Phone</span>${escapeHtml(lead.phone || '—')}</div>
    <div><span class="k">Company</span>${escapeHtml(lead.company || '—')}</div>
    <div><span class="k">Source</span>${escapeHtml(lead.source || '—')}</div>
    <div><span class="k">Assigned to</span>${assignedLabel(lead.assigned_to)}</div>
    <div><span class="k">Created</span>${new Date(lead.created_at + 'Z').toLocaleString()}</div>
  `;

  const canEditStatus = state.user.role === 'admin' || lead.assigned_to === state.user.id;
  const canClaim = state.user.role === 'member' && lead.assigned_to === null;

  let controls = '';
  if (canEditStatus) {
    controls += `<label>Update status</label>
      <select id="status-select">
        ${['new','contacted','qualified','proposal','won','lost'].map(s =>
          `<option value="${s}" ${s === lead.status ? 'selected' : ''}>${s}</option>`).join('')}
      </select>`;
  }
  if (state.user.role === 'admin') {
    controls += `<div style="margin-top:10px"><label>Reassign</label>
      <select id="assign-select">
        <option value="">Unassigned</option>
        ${state.usersCache.map(u => `<option value="${u.id}" ${u.id === lead.assigned_to ? 'selected' : ''}>${u.name}</option>`).join('')}
      </select></div>
      <button class="btn btn-small danger" id="delete-lead-btn" style="margin-top:12px">Delete lead</button>`;
  } else if (canClaim) {
    controls += `<button class="btn btn-small" id="claim-lead-btn" style="margin-top:10px">Claim this lead</button>`;
  }
  document.getElementById('modal-controls').innerHTML = controls;

  const statusSel = document.getElementById('status-select');
  if (statusSel) statusSel.addEventListener('change', async (e) => {
    try { await api('PATCH', `/leads/${id}`, { status: e.target.value }); openLead(id); loadLeads(); }
    catch (err) { alert(err.message); }
  });
  const assignSel = document.getElementById('assign-select');
  if (assignSel) assignSel.addEventListener('change', async (e) => {
    try {
      await api('PATCH', `/leads/${id}`, { assigned_to: e.target.value ? Number(e.target.value) : null });
      openLead(id); loadLeads();
    } catch (err) { alert(err.message); }
  });
  const claimBtn = document.getElementById('claim-lead-btn');
  if (claimBtn) claimBtn.addEventListener('click', async () => {
    try { await api('PATCH', `/leads/${id}`, { assigned_to: state.user.id }); openLead(id); loadLeads(); }
    catch (err) { alert(err.message); }
  });
  const delBtn = document.getElementById('delete-lead-btn');
  if (delBtn) delBtn.addEventListener('click', async () => {
    if (!confirm('Delete this lead permanently?')) return;
    try { await api('DELETE', `/leads/${id}`); closeModal(); loadLeads(); }
    catch (err) { alert(err.message); }
  });

  document.getElementById('modal-notes').innerHTML = notesRes.notes.map((n) => `
    <li>${escapeHtml(n.body)}<span class="ts">${escapeHtml(n.author_name || 'Unknown')} · ${new Date(n.created_at + 'Z').toLocaleString()}</span></li>
  `).join('') || '<li style="color:var(--text-dim)">No notes yet.</li>';

  document.getElementById('modal-activity').innerHTML = activityRes.activity.map((a) => `
    <li>${describeActivity(a)}<span class="ts">${new Date(a.created_at + 'Z').toLocaleString()}</span></li>
  `).join('');

  document.getElementById('modal-overlay').classList.remove('hidden');
}

function describeActivity(a) {
  const actor = a.actor_name || 'System';
  const labels = {
    lead_created: 'Lead created',
    lead_assigned: 'Reassigned',
    status_changed: 'Status changed',
    note_added: 'Note added',
  };
  const label = labels[a.action] || a.action;
  return `<strong>${label}</strong> — ${escapeHtml(a.details || '')} <span style="color:var(--text-dim)">(${escapeHtml(actor)})</span>`;
}

document.getElementById('note-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const body = new FormData(form).get('body');
  try {
    await api('POST', `/leads/${state.currentLeadId}/notes`, { body });
    form.reset();
    openLead(state.currentLeadId);
  } catch (err) { alert(err.message); }
});

function closeModal() { document.getElementById('modal-overlay').classList.add('hidden'); }
document.getElementById('modal-close').addEventListener('click', closeModal);
document.getElementById('modal-overlay').addEventListener('click', (e) => {
  if (e.target.id === 'modal-overlay') closeModal();
});

// ---- team management (admin) ----
async function loadTeam() {
  const res = await api('GET', '/users');
  state.usersCache = res.users;
  document.getElementById('users-tbody').innerHTML = res.users.map((u) => `
    <tr><td>${escapeHtml(u.name)}</td><td>${escapeHtml(u.email)}</td><td>${u.role}</td></tr>
  `).join('');
}

document.getElementById('new-user-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const msg = document.getElementById('new-user-msg');
  const data = Object.fromEntries(new FormData(form).entries());
  try {
    await api('POST', '/users', data);
    msg.innerHTML = `<div class="msg ok">Created ${data.name}.</div>`;
    form.reset();
    loadTeam();
  } catch (err) {
    msg.innerHTML = `<div class="msg err">${err.message}</div>`;
  }
});

// ---- init ----
renderWhoAmI();
showTab(state.user ? 'dashboard' : 'capture');
