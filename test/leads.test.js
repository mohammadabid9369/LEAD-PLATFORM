'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers');

test('core flow: public capture -> assignment -> status update -> notes -> activity trail', async (t) => {
  const { close, api, loginAs, config } = await startTestServer();
  t.after(close);

  const adminToken = await loginAs(config.seedAdminEmail, config.seedAdminPassword);
  const memberLogin = await api('POST', '/api/auth/login', {
    body: { email: config.seedMemberEmail, password: config.seedMemberPassword },
  });
  const memberToken = memberLogin.body.token;
  const memberId = memberLogin.body.user.id;

  // 1. Public capture — no auth required, returns 201.
  const capture = await api('POST', '/api/public/leads', {
    body: { name: 'Neha Gupta', email: 'neha@example.com', company: 'Gupta & Co', source: 'Landing page' },
  });
  assert.equal(capture.status, 201);
  const leadId = capture.body.leadId;

  // Public capture rejects invalid input.
  const badCapture = await api('POST', '/api/public/leads', { body: { name: 'X' } });
  assert.equal(badCapture.status, 400);

  // 2. New lead starts unassigned and status "new"; admin can see it.
  const detail1 = await api('GET', `/api/leads/${leadId}`, { token: adminToken });
  assert.equal(detail1.status, 200);
  assert.equal(detail1.body.lead.status, 'new');
  assert.equal(detail1.body.lead.assigned_to, null);

  // Member can also see it because it's unassigned.
  const memberSeesUnassigned = await api('GET', `/api/leads/${leadId}`, { token: memberToken });
  assert.equal(memberSeesUnassigned.status, 200);

  // 3. Admin assigns the lead to the member.
  const assign = await api('PATCH', `/api/leads/${leadId}`, {
    token: adminToken,
    body: { assigned_to: memberId },
  });
  assert.equal(assign.status, 200);
  assert.equal(assign.body.lead.assigned_to, memberId);

  // 4. Member updates the status on their own assigned lead.
  const statusUpdate = await api('PATCH', `/api/leads/${leadId}`, {
    token: memberToken,
    body: { status: 'contacted' },
  });
  assert.equal(statusUpdate.status, 200);
  assert.equal(statusUpdate.body.lead.status, 'contacted');

  // Invalid status value is rejected.
  const badStatus = await api('PATCH', `/api/leads/${leadId}`, {
    token: memberToken,
    body: { status: 'not-a-real-status' },
  });
  assert.equal(badStatus.status, 400);

  // 5. Member adds a timestamped note.
  const note = await api('POST', `/api/leads/${leadId}/notes`, {
    token: memberToken,
    body: { body: 'Spoke with Neha, sending proposal Friday.' },
  });
  assert.equal(note.status, 201);
  assert.ok(note.body.note.created_at, 'note should carry a timestamp');

  const notes = await api('GET', `/api/leads/${leadId}/notes`, { token: adminToken });
  assert.equal(notes.status, 200);
  assert.equal(notes.body.notes.length, 1);

  // 6. Activity trail recorded creation, assignment, status change, and note.
  const activity = await api('GET', `/api/leads/${leadId}/activity`, { token: adminToken });
  assert.equal(activity.status, 200);
  const actions = activity.body.activity.map((a) => a.action);
  assert.deepEqual(actions, ['lead_created', 'lead_assigned', 'status_changed', 'note_added']);

  // 7. A second, unrelated member-created-and-assigned-elsewhere lead is
  // invisible to this member once assigned to someone else.
  const otherLead = await api('POST', '/api/leads', {
    token: adminToken,
    body: { name: 'Other Lead', email: 'other@example.com' },
  });
  const otherAdmin2 = await api('POST', '/api/users', {
    token: adminToken,
    body: { name: 'Second Rep', email: 'rep2@example.com', password: 'Passw0rd!', role: 'member' },
  });
  await api('PATCH', `/api/leads/${otherLead.body.lead.id}`, {
    token: adminToken,
    body: { assigned_to: otherAdmin2.body.user.id },
  });
  const blocked = await api('GET', `/api/leads/${otherLead.body.lead.id}`, { token: memberToken });
  assert.equal(blocked.status, 403);
});

test('core flow: pagination and filtering on the leads list', async (t) => {
  const { close, api, loginAs, config } = await startTestServer();
  t.after(close);
  const adminToken = await loginAs(config.seedAdminEmail, config.seedAdminPassword);

  // Seed already has 2 leads; add 25 more so we can exercise pagination.
  for (let i = 0; i < 25; i++) {
    await api('POST', '/api/leads', {
      token: adminToken,
      body: {
        name: `Bulk Lead ${i}`,
        email: `bulk${i}@example.com`,
        status: i % 2 === 0 ? 'new' : 'qualified',
      },
    });
  }

  const page1 = await api('GET', '/api/leads?limit=10&page=1', { token: adminToken });
  assert.equal(page1.status, 200);
  assert.equal(page1.body.data.length, 10);
  assert.equal(page1.body.pagination.page, 1);
  assert.equal(page1.body.pagination.limit, 10);
  assert.ok(page1.body.pagination.total >= 27);

  const page2 = await api('GET', '/api/leads?limit=10&page=2', { token: adminToken });
  const ids1 = page1.body.data.map((l) => l.id);
  const ids2 = page2.body.data.map((l) => l.id);
  assert.equal(ids1.some((id) => ids2.includes(id)), false, 'pages should not overlap');

  const filtered = await api('GET', '/api/leads?status=qualified&limit=100', { token: adminToken });
  assert.ok(filtered.body.data.every((l) => l.status === 'qualified'));

  const searched = await api('GET', '/api/leads?search=Bulk Lead 3&limit=100', { token: adminToken });
  assert.ok(searched.body.data.some((l) => l.name.includes('Bulk Lead 3')));
});
