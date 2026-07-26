'use strict';
const config = require('./config');
const { hashPassword } = require('./lib/auth');
const { createRepo } = require('./repo');

// Idempotent: only seeds if the users table is empty. Safe to call on every
// boot so a fresh deployment always has working credentials.
function seed(db) {
  const repo = createRepo(db);
  if (repo.countUsers() > 0) return { seeded: false };

  const admin = repo.createUser({
    name: 'Alex Admin',
    email: config.seedAdminEmail,
    passwordHash: hashPassword(config.seedAdminPassword),
    role: 'admin',
  });

  const member = repo.createUser({
    name: 'Sam Sales',
    email: config.seedMemberEmail,
    passwordHash: hashPassword(config.seedMemberPassword),
    role: 'member',
  });

  const lead1 = repo.createLead({
    name: 'Priya Sharma',
    email: 'priya@example.com',
    phone: '9876500001',
    company: 'Sharma Textiles',
    source: 'Website',
    status: 'new',
  });
  repo.logActivity(lead1.id, null, 'lead_created', 'Captured via public form');

  const lead2 = repo.createLead({
    name: 'Rohit Verma',
    email: 'rohit@example.com',
    phone: '9876500002',
    company: 'Verma Logistics',
    source: 'Referral',
    status: 'contacted',
    assignedTo: member.id,
  });
  repo.logActivity(lead2.id, admin.id, 'lead_assigned', `Assigned to ${member.name}`);
  repo.addNote(lead2.id, member.id, 'Left a voicemail, will follow up Thursday.');
  repo.logActivity(lead2.id, member.id, 'note_added', 'Left a voicemail, will follow up Thursday.');

  return { seeded: true, admin, member };
}

if (require.main === module) {
  const { getDb } = require('./db');
  const result = seed(getDb());
  if (result.seeded) {
    console.log('Seeded database with demo admin, member, and sample leads.');
    console.log(`Admin login:  ${config.seedAdminEmail} / ${config.seedAdminPassword}`);
    console.log(`Member login: ${config.seedMemberEmail} / ${config.seedMemberPassword}`);
  } else {
    console.log('Database already has users — skipped seeding.');
  }
}

module.exports = { seed };
