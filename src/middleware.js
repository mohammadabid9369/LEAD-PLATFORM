'use strict';
const { verifyToken } = require('./lib/auth');
const { HttpError } = require('./lib/http');

// Every protected route calls this first. Throws 401 on any problem with the
// token rather than trusting anything the client claims about itself.
function authenticate(req, repo) {
  const header = req.headers['authorization'] || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    throw new HttpError(401, 'Missing or malformed Authorization header');
  }
  let payload;
  try {
    payload = verifyToken(token);
  } catch (err) {
    throw new HttpError(401, `Invalid token: ${err.message}`);
  }
  const user = repo.getUserById(payload.sub);
  if (!user) throw new HttpError(401, 'User no longer exists');
  return user; // { id, name, email, role, created_at }
}

// Server-side role gate. The frontend also hides admin-only controls, but
// that's UX only — this is the actual enforcement boundary.
function requireRole(user, ...allowedRoles) {
  if (!allowedRoles.includes(user.role)) {
    throw new HttpError(403, `Requires role: ${allowedRoles.join(' or ')}`);
  }
}

module.exports = { authenticate, requireRole };
