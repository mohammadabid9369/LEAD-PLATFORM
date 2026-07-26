'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers');

test('auth rules and role permissions', async (t) => {
  const { close, api, loginAs, config } = await startTestServer();
  t.after(close);

  await t.test('login succeeds with correct credentials and returns a token + role', async () => {
    const res = await api('POST', '/api/auth/login', {
      body: { email: config.seedAdminEmail, password: config.seedAdminPassword },
    });
    assert.equal(res.status, 200);
    assert.ok(res.body.token, 'expected a token in the response');
    assert.equal(res.body.user.role, 'admin');
  });

  await t.test('login fails with wrong password (401, no info leak)', async () => {
    const res = await api('POST', '/api/auth/login', {
      body: { email: config.seedAdminEmail, password: 'wrong-password' },
    });
    assert.equal(res.status, 401);
    assert.match(res.body.error, /invalid email or password/i);
  });

  await t.test('login fails for unknown email with the same message', async () => {
    const res = await api('POST', '/api/auth/login', {
      body: { email: 'nobody@example.com', password: 'whatever123' },
    });
    assert.equal(res.status, 401);
    assert.match(res.body.error, /invalid email or password/i);
  });

  await t.test('login rejects missing fields with 400', async () => {
    const res = await api('POST', '/api/auth/login', { body: { email: 'a@b.com' } });
    assert.equal(res.status, 400);
  });

  await t.test('protected route rejects requests with no token (401)', async () => {
    const res = await api('GET', '/api/leads');
    assert.equal(res.status, 401);
  });

  await t.test('protected route rejects a garbage token (401)', async () => {
    const res = await api('GET', '/api/leads', { token: 'not-a-real-token' });
    assert.equal(res.status, 401);
  });

  await t.test('protected route rejects a token signed with the wrong secret (401)', async () => {
    // Forge a token shape but with a bogus signature segment.
    const fake = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjEsInJvbGUiOiJhZG1pbiJ9.deadbeef';
    const res = await api('GET', '/api/leads', { token: fake });
    assert.equal(res.status, 401);
  });

  await t.test('member cannot list users (admin-only route) — 403', async () => {
    const memberToken = await loginAs(config.seedMemberEmail, config.seedMemberPassword);
    const res = await api('GET', '/api/users', { token: memberToken });
    assert.equal(res.status, 403);
  });

  await t.test('admin can list users — 200', async () => {
    const adminToken = await loginAs(config.seedAdminEmail, config.seedAdminPassword);
    const res = await api('GET', '/api/users', { token: adminToken });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.users));
  });

  await t.test('member cannot create a lead manually (admin-only) — 403', async () => {
    const memberToken = await loginAs(config.seedMemberEmail, config.seedMemberPassword);
    const res = await api('POST', '/api/leads', {
      token: memberToken,
      body: { name: 'Test Lead', email: 'test@example.com' },
    });
    assert.equal(res.status, 403);
  });

  await t.test('member cannot delete a lead (admin-only) — 403', async () => {
    const adminToken = await loginAs(config.seedAdminEmail, config.seedAdminPassword);
    const created = await api('POST', '/api/leads', {
      token: adminToken,
      body: { name: 'Delete Me', email: 'delete@example.com' },
    });
    const memberToken = await loginAs(config.seedMemberEmail, config.seedMemberPassword);
    const res = await api('DELETE', `/api/leads/${created.body.lead.id}`, { token: memberToken });
    assert.equal(res.status, 403);
  });

  await t.test('member cannot edit another lead\'s contact details — 403', async () => {
    const adminToken = await loginAs(config.seedAdminEmail, config.seedAdminPassword);
    const created = await api('POST', '/api/leads', {
      token: adminToken,
      body: { name: 'Contact Edit', email: 'contact@example.com' },
    });
    const memberToken = await loginAs(config.seedMemberEmail, config.seedMemberPassword);
    const res = await api('PATCH', `/api/leads/${created.body.lead.id}`, {
      token: memberToken,
      body: { email: 'hacked@example.com' },
    });
    assert.equal(res.status, 403);
  });
});
