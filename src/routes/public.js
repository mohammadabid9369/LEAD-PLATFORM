'use strict';
const { HttpError } = require('../lib/http');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Very small in-memory rate limiter: 10 submissions per IP per 10 minutes.
// Good enough for a training deployment; a real production deployment would
// move this to a shared store (e.g. Redis) since this resets on restart and
// doesn't work across multiple instances.
const submissionLog = new Map(); // ip -> [timestamps]
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 10;

function rateLimit(ip) {
  const now = Date.now();
  const timestamps = (submissionLog.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (timestamps.length >= MAX_PER_WINDOW) {
    throw new HttpError(429, 'Too many submissions from this address, try again later');
  }
  timestamps.push(now);
  submissionLog.set(ip, timestamps);
}

function register(router, repo) {
  // POST /api/public/leads — the public capture form. No auth required.
  router.post('/api/public/leads', async (req, res, ctx) => {
    rateLimit(req.socket.remoteAddress || 'unknown');

    const { name, email, phone, company, source } = ctx.body;
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      throw new HttpError(400, 'name is required (min 2 characters)');
    }
    if (!email || typeof email !== 'string' || !EMAIL_RE.test(email)) {
      throw new HttpError(400, 'a valid email is required');
    }

    const lead = repo.createLead({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      phone: phone ? String(phone).trim() : null,
      company: company ? String(company).trim() : null,
      source: source ? String(source).trim() : 'Public form',
      status: 'new',
    });
    repo.logActivity(lead.id, null, 'lead_created', `Captured via public form (source: ${lead.source})`);

    return { status: 201, body: { message: 'Thanks — our team will be in touch shortly.', leadId: lead.id } };
  });
}

module.exports = { register };
