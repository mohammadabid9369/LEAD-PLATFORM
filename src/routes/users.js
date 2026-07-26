'use strict';
const { HttpError } = require('../lib/http');
const { authenticate, requireRole } = require('../middleware');
const { hashPassword } = require('../lib/auth');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function register(router, repo) {
  // GET /api/users — admin only; used to populate the assignment dropdown.
  router.get('/api/users', async (req, res, ctx) => {
    const user = authenticate(req, repo);
    requireRole(user, 'admin');
    return { status: 200, body: { users: repo.listUsers() } };
  });

  // POST /api/users — admin only; create a new team member or admin.
  router.post('/api/users', async (req, res, ctx) => {
    const user = authenticate(req, repo);
    requireRole(user, 'admin');

    const { name, email, password, role } = ctx.body;
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      throw new HttpError(400, 'name is required (min 2 characters)');
    }
    if (!email || !EMAIL_RE.test(email)) {
      throw new HttpError(400, 'a valid email is required');
    }
    if (!password || password.length < 8) {
      throw new HttpError(400, 'password must be at least 8 characters');
    }
    if (!['admin', 'member'].includes(role)) {
      throw new HttpError(400, "role must be 'admin' or 'member'");
    }
    if (repo.getUserByEmail(email.trim().toLowerCase())) {
      throw new HttpError(409, 'A user with this email already exists');
    }

    const newUser = repo.createUser({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      passwordHash: hashPassword(password),
      role,
    });
    return { status: 201, body: { user: newUser } };
  });
}

module.exports = { register };
