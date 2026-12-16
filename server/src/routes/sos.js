import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { newId } from '../utils/crypto.js';
import { recordAudit } from '../utils/audit.js';
import { getConfig } from '../config/env.js';

const router = Router();
router.use(requireAuth);

const createSosSchema = z.object({
  confirmed: z.literal(true, { errorMap: () => ({ message: 'Manual SOS confirmation is required' }) }),
  note: z.string().trim().max(500).optional(),
  locationConsent: z.boolean().optional().default(false),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
});

function mapSos(row) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    ownerName: row.owner_name || undefined,
    note: row.note,
    locationConsent: Boolean(row.location_consent),
    latitude: row.location_consent ? row.latitude : null,
    longitude: row.location_consent ? row.longitude : null,
    status: row.status,
    assignedResponderId: row.assigned_responder_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

router.get('/', (req, res) => {
  const db = getDb();
  if (req.user.role === 'admin' || req.user.role === 'responder') {
    const rows = db
      .prepare(`
        SELECT s.*, u.name as owner_name
        FROM sos_alerts s
        JOIN users u ON u.id = s.owner_id
        ORDER BY s.created_at DESC
        LIMIT 100
      `)
      .all();
    recordAudit(db, {
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'sos_alerts_viewed',
      entityType: 'sos_alert',
      ipAddress: req.ip,
    });
    return res.json({ alerts: rows.map(mapSos) });
  }

  const rows = db
    .prepare('SELECT * FROM sos_alerts WHERE owner_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(req.user.id);
  return res.json({ alerts: rows.map(mapSos) });
});

router.post('/', (req, res) => {
  const parsed = createSosSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const db = getDb();
  const { note, locationConsent, latitude, longitude } = parsed.data;
  const now = new Date().toISOString();
  const id = newId();

  db.prepare(`
    INSERT INTO sos_alerts (id, owner_id, note, latitude, longitude, location_consent, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `).run(
    id,
    req.user.id,
    note || null,
    locationConsent && typeof latitude === 'number' ? latitude : null,
    locationConsent && typeof longitude === 'number' ? longitude : null,
    locationConsent ? 1 : 0,
    now,
    now
  );

  const created = db.prepare('SELECT * FROM sos_alerts WHERE id = ?').get(id);
  recordAudit(db, {
    actorId: req.user.id,
    actorRole: req.user.role,
    action: 'manual_sos_triggered',
    entityType: 'sos_alert',
    entityId: id,
    ipAddress: req.ip,
  });

  const config = getConfig();
  res.status(201).json({
    alert: mapSos(created),
    liveEmergencyServicesContacted: config.liveIntegrationsVerified,
    notice: config.liveIntegrationsVerified
      ? 'Alert recorded.'
      : 'DEMO — SOS logged in SafeLink only. No police, ambulance, or rescue service was contacted.',
  });
});

router.post('/:id/cancel', (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM sos_alerts WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'SOS alert not found' });
  if (existing.owner_id !== req.user.id) return res.status(403).json({ error: 'Access denied' });

  const now = new Date().toISOString();
  db.prepare("UPDATE sos_alerts SET status = 'cancelled', updated_at = ? WHERE id = ?").run(now, existing.id);
  recordAudit(db, {
    actorId: req.user.id,
    actorRole: req.user.role,
    action: 'manual_sos_cancelled',
    entityType: 'sos_alert',
    entityId: existing.id,
    ipAddress: req.ip,
  });

  const updated = db.prepare('SELECT * FROM sos_alerts WHERE id = ?').get(existing.id);
  res.json({ alert: mapSos(updated) });
});

router.patch('/:id/status', requireRole('responder', 'admin'), (req, res) => {
  const schema = z.object({
    status: z.enum(['active', 'acknowledged', 'resolved', 'cancelled']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid status' });

  const db = getDb();
  const existing = db.prepare('SELECT * FROM sos_alerts WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'SOS alert not found' });

  const now = new Date().toISOString();
  db.prepare('UPDATE sos_alerts SET status = ?, assigned_responder_id = COALESCE(assigned_responder_id, ?), updated_at = ? WHERE id = ?').run(
    parsed.data.status,
    req.user.role === 'responder' ? req.user.id : null,
    now,
    existing.id
  );

  recordAudit(db, {
    actorId: req.user.id,
    actorRole: req.user.role,
    action: 'sos_status_updated',
    entityType: 'sos_alert',
    entityId: existing.id,
    details: { from: existing.status, to: parsed.data.status },
    ipAddress: req.ip,
  });

  const updated = db.prepare('SELECT * FROM sos_alerts WHERE id = ?').get(existing.id);
  res.json({ alert: mapSos(updated) });
});

export default router;
