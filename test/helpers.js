'use strict';
const http = require('node:http');
const { createTestDb } = require('../src/db');
const { createApp } = require('../src/app');
const { seed } = require('../src/seed');
const config = require('../src/config');

// Boots a fresh in-memory-SQLite server on a random free port. Every test
// file gets its own isolated database — no shared state, no test order
// dependence.
async function startTestServer() {
  const db = createTestDb();
  seed(db); // creates admin@digitalheroesco.com / Admin123! and member/Member123!
  const app = createApp(db);
  const server = http.createServer(app);

  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const baseUrl = `http://localhost:${port}`;

  async function close() {
    await new Promise((resolve) => server.close(resolve));
  }

  async function api(method, path, { token, body } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let json = null;
    const text = await res.text();
    if (text) {
      try { json = JSON.parse(text); } catch { json = text; }
    }
    return { status: res.status, body: json };
  }

  async function loginAs(email, password) {
    const res = await api('POST', '/api/auth/login', { body: { email, password } });
    return res.body.token;
  }

  return { db, baseUrl, close, api, loginAs, config };
}

module.exports = { startTestServer };
