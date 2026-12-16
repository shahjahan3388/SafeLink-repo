import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { newId } from '../utils/crypto.js';
import { recordAudit } from '../utils/audit.js';

const router = Router();

const contactAdminSchema = z.object({
  region: z.string().trim().min(2).max(80),
  label: z.string().trim().min(2).max(160),
  phoneNumber: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s]{2,20}$/, 'Phone number must contain valid dialable digits'),
  sourceName: z.string().trim().min(2).max(160),
  sourceUrl: z.string().trim().url('A valid official source URL is required'),
  verifiedAt: z.string().trim().optional().nullable(),
  verified: z.boolean().default(false),
  active: z.boolean().default(true),
});

function mapEmergencyContact(row) {
  return {
    id: row.id,
    region: row.region,
    label: row.label,
    phoneNumber: row.phone_number,
    sourceName: row.source_name,
    sourceUrl: row.source_url,
    verifiedAt: row.verified_at,
    verified: Boolean(row.verified),
    active: Boolean(row.active),
    reportedIncorrect: Boolean(row.reported_incorrect),
    reportNote: row.report_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Public/user endpoint: ONLY verified and active numbers are returned!
router.get('/emergency-contacts', (req, res) => {
  const db = getDb();
  const region = req.query.region ? String(req.query.region).trim() : '';

  const regionsRows = db
    .prepare('SELECT DISTINCT region FROM emergency_contacts WHERE verified = 1 AND active = 1 ORDER BY region ASC')
    .all();

  let rows;
  if (region && region.toLowerCase() !== 'all') {
    rows = db
      .prepare(`
        SELECT * FROM emergency_contacts
        WHERE verified = 1 AND active = 1 AND (LOWER(region) = LOWER(?) OR LOWER(region) = 'national')
        ORDER BY CASE WHEN LOWER(region) = 'national' THEN 1 ELSE 0 END, label ASC
      `)
      .all(region);
  } else {
    rows = db
      .prepare('SELECT * FROM emergency_contacts WHERE verified = 1 AND active = 1 ORDER BY region ASC, label ASC')
      .all();
  }

  res.json({
    regions: regionsRows.map((r) => r.region),
    contacts: rows.map(mapEmergencyContact),
    notice: 'Tap a verified number to open your phone dialer. SafeLink never places silent calls.',
  });
});

// Signed-in user can report an incorrect number for admin review
router.post('/emergency-contacts/:id/report-incorrect', requireAuth, (req, res) => {
  const schema = z.object({
    note: z.string().trim().min(5, 'Please describe what is incorrect').max(400),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const db = getDb();
  const existing = db.prepare('SELECT * FROM emergency_contacts WHERE id = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Emergency contact not found' });
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE emergency_contacts SET reported_incorrect = 1, report_note = ?, updated_at = ? WHERE id = ?').run(
    parsed.data.note,
    now,
    existing.id
  );

  recordAudit(db, {
    actorId: req.user.id,
    actorRole: req.user.role,
    action: 'emergency_contact_reported_incorrect',
    entityType: 'emergency_contact',
    entityId: existing.id,
    details: { note: parsed.data.note },
    ipAddress: req.ip,
  });

  res.json({ reported: true, message: 'Report submitted for administrator review.' });
});

// Admin directory routes (includes unverified & inactive entries)
router.get('/admin/emergency-contacts', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM emergency_contacts ORDER BY reported_incorrect DESC, verified ASC, region ASC, label ASC')
    .all();
  res.json({ contacts: rows.map(mapEmergencyContact) });
});

router.post('/admin/emergency-contacts', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = contactAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const db = getDb();
  const d = parsed.data;
  const now = new Date().toISOString();
  const id = newId();
  const verifiedAt = d.verified ? d.verifiedAt || now.slice(0, 10) : null;

  db.prepare(`
    INSERT INTO emergency_contacts (
      id, region, label, phone_number, source_name, source_url, verified_at, verified, active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, d.region, d.label, d.phoneNumber, d.sourceName, d.sourceUrl, verifiedAt, d.verified ? 1 : 0, d.active ? 1 : 0, now, now);

  recordAudit(db, {
    actorId: req.user.id,
    actorRole: req.user.role,
    action: 'admin_emergency_contact_created',
    entityType: 'emergency_contact',
    entityId: id,
    details: { region: d.region, label: d.label, verified: d.verified },
    ipAddress: req.ip,
  });

  const created = db.prepare('SELECT * FROM emergency_contacts WHERE id = ?').get(id);
  res.status(201).json({ contact: mapEmergencyContact(created) });
});

router.patch('/admin/emergency-contacts/:id', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = contactAdminSchema.partial().extend({ clearReport: z.boolean().optional() }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const db = getDb();
  const existing = db.prepare('SELECT * FROM emergency_contacts WHERE id = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Emergency contact not found' });
  }

  const d = parsed.data;
  const now = new Date().toISOString();
  const nextVerified = d.verified !== undefined ? (d.verified ? 1 : 0) : existing.verified;
  const nextVerifiedAt =
    d.verifiedAt !== undefined
      ? d.verifiedAt
      : nextVerified === 1 && !existing.verified_at
        ? now.slice(0, 10)
        : nextVerified === 0
          ? null
          : existing.verified_at;

  const nextReported = d.clearReport ? 0 : existing.reported_incorrect;
  const nextReportNote = d.clearReport ? null : existing.report_note;

  db.prepare(`
    UPDATE emergency_contacts
    SET region = ?, label = ?, phone_number = ?, source_name = ?, source_url = ?,
        verified_at = ?, verified = ?, active = ?, reported_incorrect = ?, report_note = ?, updated_at = ?
    WHERE id = ?
  `).run(
    d.region ?? existing.region,
    d.label ?? existing.label,
    d.phoneNumber ?? existing.phone_number,
    d.sourceName ?? existing.source_name,
    d.sourceUrl ?? existing.source_url,
    nextVerifiedAt,
    nextVerified,
    d.active !== undefined ? (d.active ? 1 : 0) : existing.active,
    nextReported,
    nextReportNote,
    now,
    existing.id
  );

  recordAudit(db, {
    actorId: req.user.id,
    actorRole: req.user.role,
    action: 'admin_emergency_contact_updated',
    entityType: 'emergency_contact',
    entityId: existing.id,
    details: { verified: Boolean(nextVerified), clearReport: Boolean(d.clearReport) },
    ipAddress: req.ip,
  });

  const updated = db.prepare('SELECT * FROM emergency_contacts WHERE id = ?').get(existing.id);
  res.json({ contact: mapEmergencyContact(updated) });
});

router.delete('/admin/emergency-contacts/:id', requireAuth, requireRole('admin'), (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM emergency_contacts WHERE id = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Emergency contact not found' });
  }

  db.prepare('DELETE FROM emergency_contacts WHERE id = ?').run(existing.id);
  recordAudit(db, {
    actorId: req.user.id,
    actorRole: req.user.role,
    action: 'admin_emergency_contact_deleted',
    entityType: 'emergency_contact',
    entityId: existing.id,
    details: { label: existing.label, region: existing.region },
    ipAddress: req.ip,
  });

  res.json({ deleted: true });
});

export default router;
