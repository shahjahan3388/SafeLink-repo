import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { newId } from '../utils/crypto.js';
import { recordAudit } from '../utils/audit.js';

const router = Router();
router.use(requireAuth);

const createShareSchema = z.object({
  selectedContactIds: z.array(z.string().min(1)).min(1, 'Select at least one trusted contact'),
  durationMinutes: z.number().int().min(5).max(480),
  consent: z.literal(true, { errorMap: () => ({ message: 'Explicit location sharing consent is required' }) }),
  initialLocation: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      accuracy: z.number().min(0).max(100000).optional().nullable(),
    })
    .optional(),
});

const updateLocationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100000).optional().nullable(),
});

export function expireStaleShares(db) {
  const nowIso = new Date().toISOString();
  db.prepare(`
    UPDATE location_shares
    SET status = 'expired', stopped_at = COALESCE(stopped_at, expires_at)
    WHERE status = 'active' AND expires_at <= ?
  `).run(nowIso);
}

function isAuthorizedContactForShare(db, share, user) {
  let selectedIds = [];
  try {
    selectedIds = JSON.parse(share.selected_contact_ids);
  } catch {
    return false;
  }
  if (!selectedIds.length) return false;

  const placeholders = selectedIds.map(() => '?').join(',');
  const contacts = db
    .prepare(`SELECT id, email, phone, linked_user_id FROM trusted_contacts WHERE id IN (${placeholders})`)
    .all(...selectedIds);

  return contacts.some(
    (c) =>
      c.linked_user_id === user.id ||
      (c.email && user.email && c.email.toLowerCase() === user.email.toLowerCase()) ||
      (c.phone && user.phone && c.phone === user.phone)
  );
}

function formatShare(db, row) {
  const contactIds = JSON.parse(row.selected_contact_ids);
  let contacts = [];
  if (contactIds.length) {
    const ph = contactIds.map(() => '?').join(',');
    contacts = db
      .prepare(`SELECT id, name, relationship, phone, email FROM trusted_contacts WHERE id IN (${ph})`)
      .all(...contactIds);
  }
  const latestUpdate = db
    .prepare('SELECT id, latitude, longitude, accuracy, recorded_at FROM location_updates WHERE share_id = ? ORDER BY recorded_at DESC LIMIT 1')
    .get(row.id);

  const owner = db.prepare('SELECT id, name FROM users WHERE id = ?').get(row.owner_id);

  return {
    id: row.id,
    ownerId: row.owner_id,
    ownerName: owner?.name || 'User',
    selectedContactIds: contactIds,
    selectedContacts: contacts,
    consent: Boolean(row.consent),
    durationMinutes: row.duration_minutes,
    startedAt: row.started_at,
    expiresAt: row.expires_at,
    stoppedAt: row.stopped_at,
    status: row.status,
    latestUpdate: latestUpdate
      ? {
          id: latestUpdate.id,
          latitude: latestUpdate.latitude,
          longitude: latestUpdate.longitude,
          accuracy: latestUpdate.accuracy,
          recordedAt: latestUpdate.recorded_at,
        }
      : null,
  };
}

router.get('/', (req, res) => {
  const db = getDb();
  expireStaleShares(db);

  const owned = db
    .prepare('SELECT * FROM location_shares WHERE owner_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(req.user.id);

  const allOther = db
    .prepare('SELECT * FROM location_shares WHERE owner_id != ? ORDER BY created_at DESC LIMIT 100')
    .all(req.user.id);

  const sharedWithMe = allOther.filter((s) => isAuthorizedContactForShare(db, s, req.user));

  res.json({
    myShares: owned.map((s) => formatShare(db, s)),
    sharedWithMe: sharedWithMe.map((s) => formatShare(db, s)),
  });
});

router.post('/', (req, res) => {
  const parsed = createShareSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const db = getDb();
  expireStaleShares(db);

  const { selectedContactIds, durationMinutes, initialLocation } = parsed.data;
  const uniqueIds = [...new Set(selectedContactIds)];
  const ph = uniqueIds.map(() => '?').join(',');
  const validContacts = db
    .prepare(`SELECT id FROM trusted_contacts WHERE owner_id = ? AND id IN (${ph})`)
    .all(req.user.id, ...uniqueIds);

  if (validContacts.length !== uniqueIds.length) {
    return res.status(400).json({ error: 'All selected contacts must belong to your trusted contacts list' });
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + durationMinutes * 60 * 1000).toISOString();
  const nowIso = now.toISOString();
  const shareId = newId();

  db.prepare(`
    INSERT INTO location_shares (id, owner_id, selected_contact_ids, consent, duration_minutes, started_at, expires_at, status, created_at)
    VALUES (?, ?, ?, 1, ?, ?, ?, 'active', ?)
  `).run(shareId, req.user.id, JSON.stringify(uniqueIds), durationMinutes, nowIso, expiresAt, nowIso);

  if (initialLocation) {
    db.prepare(`
      INSERT INTO location_updates (id, share_id, latitude, longitude, accuracy, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      newId(),
      shareId,
      initialLocation.latitude,
      initialLocation.longitude,
      initialLocation.accuracy ?? null,
      nowIso
    );
  }

  recordAudit(db, {
    actorId: req.user.id,
    actorRole: req.user.role,
    action: 'location_share_started',
    entityType: 'location_share',
    entityId: shareId,
    details: { durationMinutes, contactCount: uniqueIds.length },
    ipAddress: req.ip,
  });

  const created = db.prepare('SELECT * FROM location_shares WHERE id = ?').get(shareId);
  res.status(201).json({ share: formatShare(db, created) });
});

router.get('/:id', (req, res) => {
  const db = getDb();
  expireStaleShares(db);

  const share = db.prepare('SELECT * FROM location_shares WHERE id = ?').get(req.params.id);
  if (!share) {
    return res.status(404).json({ error: 'Location share not found' });
  }

  const isOwner = share.owner_id === req.user.id;
  const isContact = isAuthorizedContactForShare(db, share, req.user);

  if (!isOwner && !isContact) {
    return res.status(403).json({ error: 'You are not authorized to view this location share' });
  }

  res.json({ share: formatShare(db, share) });
});

router.post('/:id/stop', (req, res) => {
  const db = getDb();
  expireStaleShares(db);

  const share = db.prepare('SELECT * FROM location_shares WHERE id = ?').get(req.params.id);
  if (!share) {
    return res.status(404).json({ error: 'Location share not found' });
  }
  if (share.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'Only the owner can stop this location share' });
  }

  const nowIso = new Date().toISOString();
  if (share.status === 'active') {
    db.prepare("UPDATE location_shares SET status = 'stopped', stopped_at = ? WHERE id = ?").run(
      nowIso,
      share.id
    );
    recordAudit(db, {
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'location_share_stopped',
      entityType: 'location_share',
      entityId: share.id,
      ipAddress: req.ip,
    });
  }

  const updated = db.prepare('SELECT * FROM location_shares WHERE id = ?').get(share.id);
  res.json({ share: formatShare(db, updated) });
});

router.post('/:id/updates', (req, res) => {
  const parsed = updateLocationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const db = getDb();
  expireStaleShares(db);

  const share = db.prepare('SELECT * FROM location_shares WHERE id = ?').get(req.params.id);
  if (!share) {
    return res.status(404).json({ error: 'Location share not found' });
  }
  if (share.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'Only the owner can push location updates' });
  }
  if (share.status !== 'active') {
    return res.status(409).json({ error: `Cannot update location because sharing is ${share.status}` });
  }

  const nowIso = new Date().toISOString();
  const updateId = newId();
  db.prepare(`
    INSERT INTO location_updates (id, share_id, latitude, longitude, accuracy, recorded_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(updateId, share.id, parsed.data.latitude, parsed.data.longitude, parsed.data.accuracy ?? null, nowIso);

  // Retention limit: keep most recent 50 location updates per share
  db.prepare(`
    DELETE FROM location_updates
    WHERE share_id = ? AND id NOT IN (
      SELECT id FROM location_updates WHERE share_id = ? ORDER BY recorded_at DESC LIMIT 50
    )
  `).run(share.id, share.id);

  const updated = db.prepare('SELECT * FROM location_shares WHERE id = ?').get(share.id);
  res.json({ share: formatShare(db, updated) });
});

export default router;
