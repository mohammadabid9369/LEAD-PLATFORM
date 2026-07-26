'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Minimal .env loader so we don't need the `dotenv` npm package.
// Loads .env if present; real environment variables always win.
function loadEnvFile() {
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  const contents = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of contents.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadEnvFile();

const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  jwtSecret: process.env.JWT_SECRET || 'dev-only-insecure-secret-change-me',
  dbPath: process.env.DB_PATH || './data/leads.db',
  seedAdminEmail: process.env.SEED_ADMIN_EMAIL || 'admin@digitalheroesco.com',
  seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || 'Admin123!',
  seedMemberEmail: process.env.SEED_MEMBER_EMAIL || 'member@digitalheroesco.com',
  seedMemberPassword: process.env.SEED_MEMBER_PASSWORD || 'Member123!',
};

module.exports = config;
