import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { newId } from '../utils/crypto.js';
import { recordAudit } from '../utils/audit.js';

const router = Router();
router.use(requireAuth);

const contactSchema = z.object({
  name: z.string().trim().min(2, 'Contact name is required').max(100),
  relationship: z.string().trim().min(2, 'Relationship is required').max(60),
  phone: z.string().trim().min(7, 'Valid phone number is required').max(25),
  email: z.string().trim().email('Valid email is required').toLowerCase().optional().or(z.literal('')),
  notifyConsent: z.boolean().optional().default(true),
});

function resolveLinkedUser(db, email, phone) {
  if (email) {
    const byEmail = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email.toLowerCase());
    if (byEmail) return byEmail.id;
  }
  if (phone) {
    const byPhone = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone);
    if (byPhone) return byPhone.id;
  }
  return null;
}

function mapContact(row) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    relationship: row.relationship,
    phone: row.phone,
    email: row.email,
    linkedUserId: row.linked_user_id,
    notifyConsent: Boolean(row.notify_consent),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

router.get('/', (req, res) => {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM trusted_contacts WHERE owner_id = ? ORDER BY created_at DESC')
    .all(req.user.id);
  res.json({ contacts: rows.map(mapContact) });
});

router.post('/', (req, res) => {
  const parsed = contactSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const db = getDb();
  const { name, relationship, phone, email, notifyConsent } = parsed.data;
  const linkedUserId = resolveLinkedUser(db, email, phone);
  const now = new Date().toISOString();
  const id = newId();

  db.prepare(`
    INSERT INTO trusted_contacts (id, owner_id, name, relationship, phone, email, linked_user_id, notify_consent, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.user.id, name, relationship, phone, email || null, linkedUserId, notifyConsent ? 1 : 0, now, now);

  const created = db.prepare('SELECT * FROM trusted_contacts WHERE id = ?').get(id);
  recordAudit(db, {
    actorId: req.user.id,
    actorRole: req.user.role,
    action: 'trusted_contact_created',
    entityType: 'trusted_contact',
    entityId: id,
    ipAddress: req.ip,
  });

  res.status(201).json({ contact: mapContact(created) });
});

router.patch('/:id', (req, res) => {
  const parsed = contactSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const db = getDb();
  const existing = db.prepare('SELECT * FROM trusted_contacts WHERE id = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Trusted contact not found' });
  }
  if (existing.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied' });
  }

  const nextName = parsed.data.name ?? existing.name;
  const nextRel = parsed.data.relationship ?? existing.relationship;
  const nextPhone = parsed.data.phone ?? existing.phone;
  const nextEmail = parsed.data.email !== undefined ? parsed.data.email || null : existing.email;
  const nextConsent =
    parsed.data.notifyConsent !== undefined ? (parsed.data.notifyConsent ? 1 : 0) : existing.notify_consent;
  const linkedUserId = resolveLinkedUser(db, nextEmail, nextPhone);
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE trusted_contacts
    SET name = ?, relationship = ?, phone = ?, email = ?, linked_user_id = ?, notify_consent = ?, updated_at = ?
    WHERE id = ?
  `).run(nextName, nextRel, nextPhone, nextEmail, linkedUserId, nextConsent, now, existing.id);

  const updated = db.prepare('SELECT * FROM trusted_contacts WHERE id = ?').get(existing.id);
  res.json({ contact: mapContact(updated) });
});

router.delete('/:id', (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM trusted_contacts WHERE id = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Trusted contact not found' });
  }
  if (existing.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied' });
  }

  db.prepare('DELETE FROM trusted_contacts WHERE id = ?').run(existing.id);
  recordAudit(db, {
    actorId: req.user.id,
    actorRole: req.user.role,
    action: 'trusted_contact_deleted',
    entityType: 'trusted_contact',
    entityId: existing.id,
    ipAddress: req.ip,
  });

  res.json({ deleted: true });
});

export default router;
