import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { getConfig } from '../config/env.js';
import {
  generateSecureToken,
  hashPassword,
  hashToken,
  newId,
  verifyPassword,
} from '../utils/crypto.js';
import { recordAudit } from '../utils/audit.js';
import { requireAuth, signAuthToken } from '../middleware/auth.js';
import { isEmailConfigured, sendEmail } from '../services/emailService.js';

const router = Router();

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password too long')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[0-9]/, 'Password must include at least one number');

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  phone: z.string().trim().min(7).max(20).optional().or(z.literal('')),
  password: passwordSchema,
  region: z.string().trim().min(2).max(60).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

const forgotSchema = z.object({
  email: z.string().trim().email('Valid email address is required').toLowerCase(),
});

const resetSchema = z
  .object({
    token: z.string().min(20, 'Invalid reset token'),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export function createForgotPasswordLimiter() {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      return `${req.ip}:${email}`;
    },
    message: { error: 'Too many password reset requests. Please try again later.' },
  });
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait and try again.' },
});

function sanitizeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    responderRole: user.responder_role,
    region: user.region,
    pushOptIn: Boolean(user.push_opt_in),
    createdAt: user.created_at,
  };
}

function validateSafeResetUrl(baseUrl) {
  try {
    const parsed = new URL(baseUrl);
    const isProd = getConfig().nodeEnv === 'production';
    if (isProd && parsed.protocol !== 'https:') {
      return null;
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

router.post('/register', (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message, issues: parsed.error.issues });
  }

  const db = getDb();
  const { name, email, phone, password, region } = parsed.data;
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists' });
  }

  const now = new Date().toISOString();
  const id = newId();
  const passwordHash = hashPassword(password);

  db.prepare(`
    INSERT INTO users (id, name, email, phone, password_hash, role, responder_role, region, token_version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'user', NULL, ?, 1, ?, ?)
  `).run(id, name, email, phone || null, passwordHash, region || 'Islamabad', now, now);

  // Link any existing trusted_contacts that match this email or phone
  if (email) {
    db.prepare('UPDATE trusted_contacts SET linked_user_id = ? WHERE LOWER(email) = ? AND linked_user_id IS NULL').run(
      id,
      email
    );
  }
  if (phone) {
    db.prepare('UPDATE trusted_contacts SET linked_user_id = ? WHERE phone = ? AND linked_user_id IS NULL').run(
      id,
      phone
    );
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  const token = signAuthToken(user);
  recordAudit(db, {
    actorId: id,
    actorRole: user.role,
    action: 'user_registered',
    entityType: 'user',
    entityId: id,
    ipAddress: req.ip,
  });

  res.status(201).json({ token, user: sanitizeUser(user) });
});

router.post('/login', loginLimiter, (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const db = getDb();
  const { email, password } = parsed.data;
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);

  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  const token = signAuthToken(user);
  recordAudit(db, {
    actorId: user.id,
    actorRole: user.role,
    action: 'user_logged_in',
    entityType: 'user',
    entityId: user.id,
    ipAddress: req.ip,
  });

  res.json({ token, user: sanitizeUser(user) });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
});

router.patch('/me', requireAuth, (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().min(7).max(20).optional().or(z.literal('')),
    region: z.string().trim().min(2).max(60).optional(),
    pushOptIn: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const db = getDb();
  const current = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const now = new Date().toISOString();
  const nextName = parsed.data.name ?? current.name;
  const nextPhone = parsed.data.phone !== undefined ? parsed.data.phone || null : current.phone;
  const nextRegion = parsed.data.region ?? current.region;
  const nextPush = parsed.data.pushOptIn !== undefined ? (parsed.data.pushOptIn ? 1 : 0) : current.push_opt_in;

  db.prepare(`
    UPDATE users SET name = ?, phone = ?, region = ?, push_opt_in = ?, updated_at = ?
    WHERE id = ?
  `).run(nextName, nextPhone, nextRegion, nextPush, now, req.user.id);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: sanitizeUser(updated) });
});

router.get('/password-reset-config', (_req, res) => {
  res.json({
    emailConfigured: isEmailConfigured(),
    requiredEnvVars: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'APP_BASE_URL'],
  });
});

async function handleForgotPassword(req, res, customTransport = null) {
  const parsed = forgotSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const neutralMessage = 'If an account exists for this email, a reset link has been sent.';
  const db = getDb();
  const nowIso = new Date().toISOString();

  // Periodically remove expired tokens
  db.prepare('DELETE FROM password_reset_tokens WHERE expires_at <= ?').run(nowIso);

  const user = db.prepare('SELECT id, name, email FROM users WHERE email = ?').get(parsed.data.email);

  if (!user) {
    return res.json({
      message: neutralMessage,
      emailConfigured: Boolean(customTransport) || isEmailConfigured(),
    });
  }

  if (!customTransport && !isEmailConfigured()) {
    recordAudit(db, {
      actorId: user.id,
      action: 'password_reset_requested_unconfigured',
      entityType: 'password_reset',
      ipAddress: req.ip,
    });
    return res.json({
      message: neutralMessage,
      emailConfigured: false,
    });
  }

  const config = getConfig();
  const safeOrigin = validateSafeResetUrl(config.appBaseUrl);
  if (!safeOrigin) {
    return res.status(500).json({ error: 'Invalid APP_BASE_URL configuration for password reset' });
  }

  // Invalidate any unused prior tokens for this user
  db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(
    nowIso,
    user.id
  );

  const { rawToken, tokenHash } = generateSecureToken();
  const expiresAt = new Date(Date.now() + 20 * 60 * 1000).toISOString(); // 20 minutes

  db.prepare(`
    INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, used_at, created_at)
    VALUES (?, ?, ?, ?, NULL, ?)
  `).run(newId(), user.id, tokenHash, expiresAt, nowIso);

  const resetUrl = `${safeOrigin}/reset-password?token=${encodeURIComponent(rawToken)}`;

  await sendEmail({
    to: user.email,
    subject: 'SafeLink Pakistan — Password Reset Request',
    text: `Hello ${user.name},\n\nWe received a request to reset your SafeLink Pakistan password. Use the one-time link below within 20 minutes:\n\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
    html: `<p>Hello ${user.name},</p><p>We received a request to reset your SafeLink Pakistan password. Click the one-time link below within 20 minutes:</p><p><a href="${resetUrl}">${resetUrl}</a></p><p>If you did not request this, you can safely ignore this email.</p>`,
    customTransport,
  });

  recordAudit(db, {
    actorId: user.id,
    action: 'password_reset_link_dispatched',
    entityType: 'password_reset',
    ipAddress: req.ip,
  });

  return res.json({
    message: neutralMessage,
    emailConfigured: true,
  });
}

export function buildAuthRouter({ forgotLimiter = createForgotPasswordLimiter(), customTransport = null } = {}) {
  const r = Router();
  r.use(router);
  r.post('/forgot-password', forgotLimiter, (req, res) => handleForgotPassword(req, res, customTransport));
  r.post('/resend-reset-link', forgotLimiter, (req, res) => handleForgotPassword(req, res, customTransport));

  r.post('/reset-password', async (req, res) => {
    const parsed = resetSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0].message, issues: parsed.error.issues });
    }

    const db = getDb();
    const tokenHash = hashToken(parsed.data.token);
    const nowIso = new Date().toISOString();

    const record = db
      .prepare('SELECT * FROM password_reset_tokens WHERE token_hash = ?')
      .get(tokenHash);

    if (!record || record.used_at !== null || record.expires_at <= nowIso) {
      return res.status(400).json({ error: 'Reset link is invalid or has expired. Please request a new one.' });
    }

    const user = db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(record.user_id);
    if (!user) {
      return res.status(400).json({ error: 'Reset link is invalid or has expired.' });
    }

    const newHash = hashPassword(parsed.data.newPassword);

    db.exec('BEGIN');
    try {
      db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?').run(nowIso, record.id);
      db.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1, updated_at = ? WHERE id = ?').run(
        newHash,
        nowIso,
        user.id
      );
      db.prepare('DELETE FROM password_reset_tokens WHERE expires_at <= ?').run(nowIso);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    recordAudit(db, {
      actorId: user.id,
      actorRole: user.role,
      action: 'password_reset_completed',
      entityType: 'user',
      entityId: user.id,
      ipAddress: req.ip,
    });

    // Notify account owner if email provider is configured
    if (customTransport || isEmailConfigured()) {
      await sendEmail({
        to: user.email,
        subject: 'SafeLink Pakistan — Your Password Was Changed',
        text: `Hello ${user.name},\n\nYour SafeLink Pakistan password was successfully reset and all previous active sessions have been signed out. If you did not perform this change, contact support immediately.`,
        customTransport,
      });
    }

    res.json({ message: 'Password has been reset successfully. You can now log in with your new password.' });
  });

  return r;
}

export default buildAuthRouter();
