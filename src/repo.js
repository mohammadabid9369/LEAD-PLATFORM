'use strict';

// All data-access logic lives here, deliberately kept out of route handlers
// (this is the exact separation Task B's "inherit and improve" section asks
// teams to move toward: no direct DB calls from the frontend, and no business
// logic buried inside route handlers either).

function createRepo(db) {
  return {
    // ---------- users ----------
    createUser({ name, email, passwordHash, role }) {
      const stmt = db.prepare(
        `INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)`
      );
      const info = stmt.run(name, email, passwordHash, role);
      return this.getUserById(Number(info.lastInsertRowid));
    },

    getUserByEmail(email) {
      return db.prepare(`SELECT * FROM users WHERE email = ?`).get(email) || null;
    },

    getUserById(id) {
      return (
        db
          .prepare(`SELECT id, name, email, role, created_at FROM users WHERE id = ?`)
          .get(id) || null
      );
    },

    listUsers() {
      return db
        .prepare(`SELECT id, name, email, role, created_at FROM users ORDER BY name`)
        .all();
    },

    countUsers() {
      return db.prepare(`SELECT COUNT(*) AS n FROM users`).get().n;
    },

    // ---------- leads ----------
    createLead({ name, email, phone, company, source, status = 'new', assignedTo = null }) {
      const stmt = db.prepare(
        `INSERT INTO leads (name, email, phone, company, source, status, assigned_to)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      const info = stmt.run(name, email, phone || null, company || null, source || null, status, assignedTo);
      return this.getLeadById(Number(info.lastInsertRowid));
    },

    getLeadById(id) {
      return db.prepare(`SELECT * FROM leads WHERE id = ?`).get(id) || null;
    },

    updateLead(id, fields) {
      const allowed = ['name', 'email', 'phone', 'company', 'source', 'status', 'assigned_to'];
      const sets = [];
      const values = [];
      for (const key of Object.keys(fields)) {
        if (!allowed.includes(key)) continue;
        sets.push(`${key} = ?`);
        values.push(fields[key]);
      }
      if (sets.length === 0) return this.getLeadById(id);
      sets.push(`updated_at = datetime('now')`);
      values.push(id);
      db.prepare(`UPDATE leads SET ${sets.join(', ')} WHERE id = ?`).run(...values);
      return this.getLeadById(id);
    },

    deleteLead(id) {
      db.prepare(`DELETE FROM leads WHERE id = ?`).run(id);
    },

    // Central place that builds the WHERE clause for list + count, so
    // pagination and filtering can never drift apart from each other.
    listLeads({ status, assignedTo, search, memberScopeUserId, page = 1, limit = 20 }) {
      const clauses = [];
      const values = [];

      if (status) {
        clauses.push('status = ?');
        values.push(status);
      }
      if (assignedTo === 'unassigned') {
        clauses.push('assigned_to IS NULL');
      } else if (assignedTo) {
        clauses.push('assigned_to = ?');
        values.push(assignedTo);
      }
      if (search) {
        clauses.push('(name LIKE ? OR email LIKE ? OR company LIKE ?)');
        const like = `%${search}%`;
        values.push(like, like, like);
      }
      // Members only ever see leads assigned to them or unclaimed leads.
      if (memberScopeUserId) {
        clauses.push('(assigned_to = ? OR assigned_to IS NULL)');
        values.push(memberScopeUserId);
      }

      const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const total = db.prepare(`SELECT COUNT(*) AS n FROM leads ${where}`).get(...values).n;

      const safePage = Math.max(1, page);
      const safeLimit = Math.min(100, Math.max(1, limit));
      const offset = (safePage - 1) * safeLimit;

      const rows = db
        .prepare(
          `SELECT * FROM leads ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`
        )
        .all(...values, safeLimit, offset);

      return {
        data: rows,
        pagination: {
          page: safePage,
          limit: safeLimit,
          total,
          totalPages: Math.max(1, Math.ceil(total / safeLimit)),
        },
      };
    },

    // ---------- notes ----------
    addNote(leadId, userId, body) {
      const info = db
        .prepare(`INSERT INTO notes (lead_id, user_id, body) VALUES (?, ?, ?)`)
        .run(leadId, userId, body);
      return db.prepare(`SELECT * FROM notes WHERE id = ?`).get(Number(info.lastInsertRowid));
    },

    listNotes(leadId) {
      return db
        .prepare(
          `SELECT notes.*, users.name AS author_name
           FROM notes LEFT JOIN users ON users.id = notes.user_id
           WHERE lead_id = ? ORDER BY notes.created_at ASC`
        )
        .all(leadId);
    },

    // ---------- activity ----------
    logActivity(leadId, userId, action, details) {
      db.prepare(
        `INSERT INTO activity_log (lead_id, user_id, action, details) VALUES (?, ?, ?, ?)`
      ).run(leadId, userId, action, details || null);
    },

    listActivity(leadId) {
      return db
        .prepare(
          `SELECT activity_log.*, users.name AS actor_name
           FROM activity_log LEFT JOIN users ON users.id = activity_log.user_id
           WHERE lead_id = ? ORDER BY activity_log.created_at ASC`
        )
        .all(leadId);
    },
  };
}

module.exports = { createRepo };
