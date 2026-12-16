import jwt from 'jsonwebtoken';
import { getConfig } from '../config/env.js';
import { getDb } from '../db/database.js';

export function signAuthToken(user) {
  const config = getConfig();
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      tv: user.token_version,
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

/**
 * Verifies JWT signature, checks user exists and token_version matches (supporting session revocation).
 */
export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : req.query?.token && req.path.includes('/attachments/')
      ? String(req.query.token)
      : '';

  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const config = getConfig();
    const payload = jwt.verify(token, config.jwtSecret);
    const db = getDb();
    const user = db
      .prepare(
        'SELECT id, name, email, phone, role, responder_role, region, token_version, push_opt_in, created_at FROM users WHERE id = ?'
      )
      .get(payload.sub);

    if (!user || user.token_version !== payload.tv) {
      return res.status(401).json({ error: 'Session expired or revoked. Please sign in again.' });
    }

    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions for this action' });
    }
    next();
  };
}
