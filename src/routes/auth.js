'use strict';
const { verifyPassword, signToken } = require('../lib/auth');
const { HttpError } = require('../lib/http');
const { authenticate } = require('../middleware');

function register(router, repo) {
  // POST /api/auth/login
  router.post('/api/auth/login', async (req, res, ctx) => {
    const { email, password } = ctx.body;
    if (!email || !password) {
      throw new HttpError(400, 'email and password are required');
    }
    const user = repo.getUserByEmail(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      // Same message for "no such user" and "wrong password" — never leak
      // which one it was.
      throw new HttpError(401, 'Invalid email or password');
    }
    const token = signToken({ sub: user.id, role: user.role });
    return {
      status: 200,
      body: {
        token,
        user: { id: user.id, name: user.name, email: user.email, role: user.role },
      },
    };
  });

  // GET /api/auth/me
  router.get('/api/auth/me', async (req, res, ctx) => {
    const user = authenticate(req, repo);
    return { status: 200, body: { user } };
  });
}

module.exports = { register };
