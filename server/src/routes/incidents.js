import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { getConfig } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { newId } from '../utils/crypto.js';
import { recordAudit } from '../utils/audit.js';

const router = Router();
router.use(requireAuth);

const INCIDENT_TYPES = ['medical', 'fire', 'flood', 'traffic', 'security', 'other'];
const INCIDENT_STATUSES = ['submitted', 'under_review', 'assigned', 'resolved', 'withdrawn'];

const TYPE_TO_RESPONDER_ROLE = {
  medical: 'medical',
  fire: 'fire',
  flood: 'flood',
  traffic: 'traffic',
  security: 'security',
  other: 'general',
};

const createIncidentSchema = z.object({
  type: z.enum(INCIDENT_TYPES),
  description: z.string().trim().min(10, 'Description must be at least 10 characters').max(2000),
  locationConsent: z.boolean().default(false),
  approximateArea: z.string().trim().max(200).optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  incidentTime: z.string().datetime().optional(),
});

const patchIncidentSchema = z.object({
  description: z.string().trim().min(10).max(2000).optional(),
  approximateArea: z.string().trim().max(200).optional().nullable(),
  locationConsent: z.boolean().optional(),
  status: z.enum(INCIDENT_STATUSES).optional(),
  assignedResponderId: z.string().nullable().optional(),
});

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function verifyImageMagicBytes(buffer, mime) {
  if (!buffer || buffer.length < 12) return false;
  if (mime === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mime === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

function getUploadMiddleware() {
  const config = getConfig();
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxUploadBytes },
    fileFilter: (_req, file, cb) => {
      if (!ALLOWED_MIMES.has(file.mimetype)) {
        return cb(new Error('Only JPEG, PNG, and WEBP image uploads are permitted'));
      }
      cb(null, true);
    },
  });
}

function canResponderAccessIncident(user, incident) {
  if (user.role === 'admin') return true;
  if (user.role !== 'responder') return false;
  if (incident.assigned_responder_id && incident.assigned_responder_id === user.id) return true;
  if (user.responder_role === 'general') return true;
  return (
    incident.required_responder_role === user.responder_role ||
    incident.required_responder_role === 'general'
  );
}

function mapIncident(db, row) {
  const attachments = db
    .prepare('SELECT id, original_name, mime_type, size, uploaded_at FROM incident_attachments WHERE incident_id = ? ORDER BY uploaded_at DESC')
    .all(row.id)
    .map((a) => ({
      id: a.id,
      originalName: a.original_name,
      mimeType: a.mime_type,
      size: a.size,
      uploadedAt: a.uploaded_at,
    }));

  const auditLogs = db
    .prepare('SELECT id, actor_role, action, details, created_at FROM audit_logs WHERE entity_type = ? AND entity_id = ? ORDER BY created_at DESC LIMIT 20')
    .all('incident_report', row.id)
    .map((l) => ({
      id: l.id,
      actorRole: l.actor_role,
      action: l.action,
      details: l.details ? JSON.parse(l.details) : null,
      createdAt: l.created_at,
    }));

  return {
    id: row.id,
    ownerId: row.owner_id,
    type: row.type,
    description: row.description,
    locationConsent: Boolean(row.location_consent),
    approximateArea: row.location_consent ? row.approximate_area : null,
    latitude: row.location_consent ? row.latitude : null,
    longitude: row.location_consent ? row.longitude : null,
    incidentTime: row.incident_time,
    status: row.status,
    requiredResponderRole: row.required_responder_role,
    assignedResponderId: row.assigned_responder_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    attachments,
    auditTrail: auditLogs,
    dispatchNotice: 'Saved in SafeLink only — not automatically dispatched to police or rescue.',
  };
}

router.get('/', (req, res) => {
  const db = getDb();
  let rows;
  if (req.user.role === 'admin') {
    rows = db.prepare('SELECT * FROM incident_reports ORDER BY created_at DESC LIMIT 100').all();
  } else if (req.user.role === 'responder') {
    if (req.user.responder_role === 'general') {
      rows = db.prepare("SELECT * FROM incident_reports WHERE status != 'withdrawn' ORDER BY created_at DESC LIMIT 100").all();
    } else {
      rows = db
        .prepare(`
          SELECT * FROM incident_reports
          WHERE status != 'withdrawn'
            AND (assigned_responder_id = ? OR required_responder_role IN (?, 'general'))
          ORDER BY created_at DESC LIMIT 100
        `)
        .all(req.user.id, req.user.responder_role || 'general');
    }
    recordAudit(db, {
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'responder_incident_list_viewed',
      entityType: 'incident_report',
      details: { responderRole: req.user.responder_role },
      ipAddress: req.ip,
    });
  } else {
    rows = db
      .prepare('SELECT * FROM incident_reports WHERE owner_id = ? ORDER BY created_at DESC LIMIT 100')
      .all(req.user.id);
  }

  res.json({ incidents: rows.map((r) => mapIncident(db, r)) });
});

router.post('/', (req, res) => {
  const parsed = createIncidentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const db = getDb();
  const data = parsed.data;
  const now = new Date().toISOString();
  const id = newId();
  const requiredRole = TYPE_TO_RESPONDER_ROLE[data.type] || 'general';

  db.prepare(`
    INSERT INTO incident_reports (
      id, owner_id, type, description, location_consent, approximate_area,
      latitude, longitude, incident_time, status, required_responder_role, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?, ?)
  `).run(
    id,
    req.user.id,
    data.type,
    data.description,
    data.locationConsent ? 1 : 0,
    data.locationConsent ? data.approximateArea || null : null,
    data.locationConsent && typeof data.latitude === 'number' ? data.latitude : null,
    data.locationConsent && typeof data.longitude === 'number' ? data.longitude : null,
    data.incidentTime || now,
    requiredRole,
    now,
    now
  );

  recordAudit(db, {
    actorId: req.user.id,
    actorRole: req.user.role,
    action: 'incident_created',
    entityType: 'incident_report',
    entityId: id,
    details: { type: data.type, locationConsent: data.locationConsent },
    ipAddress: req.ip,
  });

  const created = db.prepare('SELECT * FROM incident_reports WHERE id = ?').get(id);
  res.status(201).json({ incident: mapIncident(db, created) });
});

router.get('/:id', (req, res) => {
  const db = getDb();
  const row = db.prepare('SELECT * FROM incident_reports WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Incident report not found' });

  const isOwner = row.owner_id === req.user.id;
  if (!isOwner && !canResponderAccessIncident(req.user, row)) {
    return res.status(403).json({ error: 'Not authorized to access this incident report' });
  }

  if (!isOwner) {
    recordAudit(db, {
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'incident_viewed_by_responder_or_admin',
      entityType: 'incident_report',
      entityId: row.id,
      ipAddress: req.ip,
    });
  }

  res.json({ incident: mapIncident(db, row) });
});

router.patch('/:id', (req, res) => {
  const parsed = patchIncidentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const db = getDb();
  const row = db.prepare('SELECT * FROM incident_reports WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Incident report not found' });

  const isOwner = row.owner_id === req.user.id;
  const isStaff = canResponderAccessIncident(req.user, row);
  if (!isOwner && !isStaff) {
    return res.status(403).json({ error: 'Not authorized to modify this incident report' });
  }

  const now = new Date().toISOString();
  const updates = parsed.data;

  // Owners may edit description/area or withdraw, NOT assign responders or mark resolved
  if (!isStaff && (updates.assignedResponderId !== undefined || (updates.status && updates.status !== 'withdrawn'))) {
    return res.status(403).json({ error: 'Only authorized responders or admins can change status or assignment' });
  }

  const nextDescription = isOwner && updates.description ? updates.description : row.description;
  const nextConsent =
    isOwner && updates.locationConsent !== undefined
      ? updates.locationConsent
        ? 1
        : 0
      : row.location_consent;
  const nextArea =
    isOwner && updates.approximateArea !== undefined
      ? nextConsent
        ? updates.approximateArea
        : null
      : nextConsent
        ? row.approximate_area
        : null;

  const nextStatus = updates.status ?? row.status;
  const nextAssigned =
    req.user.role === 'admin' && updates.assignedResponderId !== undefined
      ? updates.assignedResponderId
      : req.user.role === 'responder' && updates.status && !row.assigned_responder_id
        ? req.user.id
        : row.assigned_responder_id;

  db.prepare(`
    UPDATE incident_reports
    SET description = ?, location_consent = ?, approximate_area = ?,
        latitude = CASE WHEN ? = 0 THEN NULL ELSE latitude END,
        longitude = CASE WHEN ? = 0 THEN NULL ELSE longitude END,
        status = ?, assigned_responder_id = ?, updated_at = ?
    WHERE id = ?
  `).run(
    nextDescription,
    nextConsent,
    nextArea,
    nextConsent,
    nextConsent,
    nextStatus,
    nextAssigned,
    now,
    row.id
  );

  if (nextStatus !== row.status) {
    recordAudit(db, {
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'incident_status_changed',
      entityType: 'incident_report',
      entityId: row.id,
      details: { from: row.status, to: nextStatus },
      ipAddress: req.ip,
    });
  } else {
    recordAudit(db, {
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'incident_updated',
      entityType: 'incident_report',
      entityId: row.id,
      ipAddress: req.ip,
    });
  }

  const updated = db.prepare('SELECT * FROM incident_reports WHERE id = ?').get(row.id);
  res.json({ incident: mapIncident(db, updated) });
});

router.delete('/:id', (req, res) => {
  const db = getDb();
  const row = db.prepare('SELECT * FROM incident_reports WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Incident report not found' });
  if (row.owner_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only the report owner can withdraw this report' });
  }

  const now = new Date().toISOString();
  db.prepare("UPDATE incident_reports SET status = 'withdrawn', updated_at = ? WHERE id = ?").run(
    now,
    row.id
  );
  recordAudit(db, {
    actorId: req.user.id,
    actorRole: req.user.role,
    action: 'incident_withdrawn',
    entityType: 'incident_report',
    entityId: row.id,
    details: { from: row.status, to: 'withdrawn' },
    ipAddress: req.ip,
  });

  const updated = db.prepare('SELECT * FROM incident_reports WHERE id = ?').get(row.id);
  res.json({ incident: mapIncident(db, updated) });
});

router.post('/:id/attachments', (req, res) => {
  const upload = getUploadMiddleware().single('photo');
  upload(req, res, (err) => {
    if (err) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      return res.status(status).json({ error: err.message || 'Invalid file upload' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'Photo file is required under field "photo"' });
    }

    const db = getDb();
    const incident = db.prepare('SELECT * FROM incident_reports WHERE id = ?').get(req.params.id);
    if (!incident) {
      return res.status(404).json({ error: 'Incident report not found' });
    }
    if (incident.owner_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the report owner can upload attachments' });
    }

    if (!verifyImageMagicBytes(req.file.buffer, req.file.mimetype)) {
      return res.status(400).json({ error: 'Uploaded file contents do not match an allowed image format' });
    }

    const extMap = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
    const safeKey = `${newId()}${extMap[req.file.mimetype]}`;
    const config = getConfig();
    fs.mkdirSync(config.uploadDir, { recursive: true });
    fs.writeFileSync(path.join(config.uploadDir, safeKey), req.file.buffer);

    const attachmentId = newId();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO incident_attachments (id, incident_id, secure_file_key, original_name, mime_type, size, uploaded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      attachmentId,
      incident.id,
      safeKey,
      path.basename(req.file.originalname).slice(0, 120),
      req.file.mimetype,
      req.file.size,
      now
    );

    recordAudit(db, {
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'incident_attachment_uploaded',
      entityType: 'incident_report',
      entityId: incident.id,
      details: { attachmentId, mimeType: req.file.mimetype, size: req.file.size },
      ipAddress: req.ip,
    });

    res.status(201).json({
      attachment: {
        id: attachmentId,
        incidentId: incident.id,
        originalName: path.basename(req.file.originalname).slice(0, 120),
        mimeType: req.file.mimetype,
        size: req.file.size,
        uploadedAt: now,
      },
    });
  });
});

router.get('/:id/attachments/:attachmentId', (req, res) => {
  const db = getDb();
  const incident = db.prepare('SELECT * FROM incident_reports WHERE id = ?').get(req.params.id);
  if (!incident) return res.status(404).json({ error: 'Incident report not found' });

  const isOwner = incident.owner_id === req.user.id;
  if (!isOwner && !canResponderAccessIncident(req.user, incident)) {
    return res.status(403).json({ error: 'Not authorized to view this attachment' });
  }

  const att = db
    .prepare('SELECT * FROM incident_attachments WHERE id = ? AND incident_id = ?')
    .get(req.params.attachmentId, incident.id);
  if (!att) return res.status(404).json({ error: 'Attachment not found' });

  const config = getConfig();
  const filePath = path.join(config.uploadDir, path.basename(att.secure_file_key));
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Stored file not found' });
  }

  res.setHeader('Content-Type', att.mime_type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(filePath);
});

export default router;
