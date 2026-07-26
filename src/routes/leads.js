'use strict';
const { HttpError } = require('../lib/http');
const { authenticate, requireRole } = require('../middleware');

const VALID_STATUSES = ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function canView(lead, user) {
  if (user.role === 'admin') return true;
  return lead.assigned_to === user.id || lead.assigned_to === null;
}

function register(router, repo) {
  // GET /api/leads?status=&assigned_to=&search=&page=&limit=
  router.get('/api/leads', async (req, res, ctx) => {
    const user = authenticate(req, repo);
    const q = ctx.query;
    const result = repo.listLeads({
      status: q.get('status') || undefined,
      assignedTo: q.get('assigned_to') || undefined,
      search: q.get('search') || undefined,
      memberScopeUserId: user.role === 'member' ? user.id : undefined,
      page: parseInt(q.get('page') || '1', 10),
      limit: parseInt(q.get('limit') || '20', 10),
    });
    return { status: 200, body: result };
  });

  // POST /api/leads — manual creation, admin only (members work leads that
  // arrive via the public form or get assigned to them).
  router.post('/api/leads', async (req, res, ctx) => {
    const user = authenticate(req, repo);
    requireRole(user, 'admin');

    const { name, email, phone, company, source, status, assigned_to } = ctx.body;
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      throw new HttpError(400, 'name is required (min 2 characters)');
    }
    if (!email || !EMAIL_RE.test(email)) {
      throw new HttpError(400, 'a valid email is required');
    }
    if (status && !VALID_STATUSES.includes(status)) {
      throw new HttpError(400, `status must be one of: ${VALID_STATUSES.join(', ')}`);
    }
    if (assigned_to != null && !repo.getUserById(assigned_to)) {
      throw new HttpError(400, 'assigned_to does not reference an existing user');
    }

    const lead = repo.createLead({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      phone,
      company,
      source: source || 'Manual entry',
      status: status || 'new',
      assignedTo: assigned_to || null,
    });
    repo.logActivity(lead.id, user.id, 'lead_created', `Created manually by ${user.name}`);
    return { status: 201, body: { lead } };
  });

  // GET /api/leads/:id
  router.get('/api/leads/:id', async (req, res, ctx) => {
    const user = authenticate(req, repo);
    const lead = repo.getLeadById(Number(ctx.params.id));
    if (!lead) throw new HttpError(404, 'Lead not found');
    if (!canView(lead, user)) throw new HttpError(403, 'Not permitted to view this lead');
    return { status: 200, body: { lead } };
  });

  // PATCH /api/leads/:id
  router.patch('/api/leads/:id', async (req, res, ctx) => {
    const user = authenticate(req, repo);
    const lead = repo.getLeadById(Number(ctx.params.id));
    if (!lead) throw new HttpError(404, 'Lead not found');

    const body = ctx.body;
    const restrictedFields = ['name', 'email', 'phone', 'company', 'source'];
    const updates = {};

    if (user.role === 'admin') {
      for (const f of restrictedFields) {
        if (body[f] !== undefined) updates[f] = body[f];
      }
      if (body.assigned_to !== undefined) {
        if (body.assigned_to !== null && !repo.getUserById(body.assigned_to)) {
          throw new HttpError(400, 'assigned_to does not reference an existing user');
        }
        updates.assigned_to = body.assigned_to;
      }
    } else {
      // member
      const attemptedRestricted = restrictedFields.some((f) => body[f] !== undefined);
      if (attemptedRestricted) {
        throw new HttpError(403, 'Members cannot edit lead contact details, only status and assignment claims');
      }
      if (body.assigned_to !== undefined) {
        const claimingSelf = body.assigned_to === user.id;
        const currentlyUnassigned = lead.assigned_to === null;
        if (!claimingSelf || !currentlyUnassigned) {
          throw new HttpError(403, 'Members may only claim unassigned leads for themselves');
        }
        updates.assigned_to = user.id;
      }
      if (body.status !== undefined) {
        const willBeAssignedToMe = updates.assigned_to === user.id || lead.assigned_to === user.id;
        if (!willBeAssignedToMe) {
          throw new HttpError(403, 'Members may only update status on leads assigned to them');
        }
      }
    }

    if (body.status !== undefined) {
      if (!VALID_STATUSES.includes(body.status)) {
        throw new HttpError(400, `status must be one of: ${VALID_STATUSES.join(', ')}`);
      }
      updates.status = body.status;
    }

    if (Object.keys(updates).length === 0) {
      throw new HttpError(400, 'No valid fields to update');
    }

    const updated = repo.updateLead(lead.id, updates);

    if (updates.status && updates.status !== lead.status) {
      repo.logActivity(lead.id, user.id, 'status_changed', `${lead.status} -> ${updates.status}`);
    }
    if (updates.assigned_to !== undefined && updates.assigned_to !== lead.assigned_to) {
      const assigneeName = updates.assigned_to ? repo.getUserById(updates.assigned_to)?.name : 'nobody';
      repo.logActivity(lead.id, user.id, 'lead_assigned', `Assigned to ${assigneeName}`);
    }

    return { status: 200, body: { lead: updated } };
  });

  // DELETE /api/leads/:id — admin only
  router.delete('/api/leads/:id', async (req, res, ctx) => {
    const user = authenticate(req, repo);
    requireRole(user, 'admin');
    const lead = repo.getLeadById(Number(ctx.params.id));
    if (!lead) throw new HttpError(404, 'Lead not found');
    repo.deleteLead(lead.id);
    return { status: 204, body: null };
  });

  // GET /api/leads/:id/notes
  router.get('/api/leads/:id/notes', async (req, res, ctx) => {
    const user = authenticate(req, repo);
    const lead = repo.getLeadById(Number(ctx.params.id));
    if (!lead) throw new HttpError(404, 'Lead not found');
    if (!canView(lead, user)) throw new HttpError(403, 'Not permitted to view this lead');
    return { status: 200, body: { notes: repo.listNotes(lead.id) } };
  });

  // POST /api/leads/:id/notes
  router.post('/api/leads/:id/notes', async (req, res, ctx) => {
    const user = authenticate(req, repo);
    const lead = repo.getLeadById(Number(ctx.params.id));
    if (!lead) throw new HttpError(404, 'Lead not found');
    if (!canView(lead, user)) throw new HttpError(403, 'Not permitted to add notes to this lead');

    const { body: text } = ctx.body;
    if (!text || typeof text !== 'string' || !text.trim()) {
      throw new HttpError(400, 'note body is required');
    }
    const note = repo.addNote(lead.id, user.id, text.trim());
    repo.logActivity(lead.id, user.id, 'note_added', text.trim().slice(0, 140));
    return { status: 201, body: { note } };
  });

  // GET /api/leads/:id/activity
  router.get('/api/leads/:id/activity', async (req, res, ctx) => {
    const user = authenticate(req, repo);
    const lead = repo.getLeadById(Number(ctx.params.id));
    if (!lead) throw new HttpError(404, 'Lead not found');
    if (!canView(lead, user)) throw new HttpError(403, 'Not permitted to view this lead');
    return { status: 200, body: { activity: repo.listActivity(lead.id) } };
  });
}

module.exports = { register };
