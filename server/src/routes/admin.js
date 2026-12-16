import { Router } from 'express';
import { getDb } from '../db/database.js';
import { getConfig } from '../config/env.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { isEmailConfigured } from '../services/emailService.js';
import { recordAudit } from '../utils/audit.js';

const router = Router();
router.use(requireAuth);

router.get('/responder/summary', requireRole('responder', 'admin'), (req, res) => {
  const db = getDb();
  const sosAlerts = db
    .prepare(`
      SELECT s.*, u.name as owner_name
      FROM sos_alerts s
      JOIN users u ON u.id = s.owner_id
      ORDER BY s.created_at DESC
      LIMIT 30
    `)
    .all();

  let incidents;
  if (req.user.role === 'admin' || req.user.responder_role === 'general') {
    incidents = db
      .prepare("SELECT * FROM incident_reports WHERE status != 'withdrawn' ORDER BY created_at DESC LIMIT 50")
      .all();
  } else {
    incidents = db
      .prepare(`
        SELECT * FROM incident_reports
        WHERE status != 'withdrawn'
          AND (assigned_responder_id = ? OR required_responder_role IN (?, 'general'))
        ORDER BY created_at DESC LIMIT 50
      `)
      .all(req.user.id, req.user.responder_role || 'general');
  }

  recordAudit(db, {
    actorId: req.user.id,
    actorRole: req.user.role,
    action: 'responder_portal_accessed',
    entityType: 'responder_portal',
    ipAddress: req.ip,
  });

  res.json({
    responderRole: req.user.responder_role || (req.user.role === 'admin' ? 'admin_all' : 'general'),
    sosAlerts: sosAlerts.map((s) => ({
      id: s.id,
      ownerName: s.owner_name,
      note: s.note,
      status: s.status,
      locationConsent: Boolean(s.location_consent),
      latitude: s.location_consent ? s.latitude : null,
      longitude: s.location_consent ? s.longitude : null,
      createdAt: s.created_at,
    })),
    incidents: incidents.map((i) => ({
      id: i.id,
      type: i.type,
      description: i.description,
      status: i.status,
      requiredResponderRole: i.required_responder_role,
      assignedResponderId: i.assigned_responder_id,
      approximateArea: i.location_consent ? i.approximate_area : null,
      incidentTime: i.incident_time,
    })),
  });
});

router.get('/admin/overview', requireRole('admin'), (_req, res) => {
  const db = getDb();
  const config = getConfig();

  const stats = {
    users: db.prepare('SELECT COUNT(*) as c FROM users').get().c,
    responders: db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'responder'").get().c,
    activeSos: db.prepare("SELECT COUNT(*) as c FROM sos_alerts WHERE status = 'active'").get().c,
    incidents: db.prepare("SELECT COUNT(*) as c FROM incident_reports WHERE status != 'withdrawn'").get().c,
    verifiedEmergencyContacts: db
      .prepare('SELECT COUNT(*) as c FROM emergency_contacts WHERE verified = 1 AND active = 1')
      .get().c,
    reportedIncorrectContacts: db
      .prepare('SELECT COUNT(*) as c FROM emergency_contacts WHERE reported_incorrect = 1')
      .get().c,
    activeLocationShares: db
      .prepare("SELECT COUNT(*) as c FROM location_shares WHERE status = 'active'")
      .get().c,
  };

  const responders = db
    .prepare("SELECT id, name, email, responder_role, region FROM users WHERE role = 'responder' ORDER BY name ASC")
    .all();

  const auditLogs = db
    .prepare(`
      SELECT a.*, u.email as actor_email
      FROM audit_logs a
      LEFT JOIN users u ON u.id = a.actor_id
      ORDER BY a.created_at DESC
      LIMIT 60
    `)
    .all()
    .map((l) => ({
      id: l.id,
      actorEmail: l.actor_email || 'system',
      actorRole: l.actor_role,
      action: l.action,
      entityType: l.entity_type,
      entityId: l.entity_id,
      details: l.details ? JSON.parse(l.details) : null,
      createdAt: l.created_at,
    }));

  res.json({
    stats,
    responders,
    auditLogs,
    integrations: {
      emailConfigured: isEmailConfigured(),
      placesProvider: config.places.provider,
      disasterFeedConfigured: Boolean(config.disasterFeed.url),
      smsConfigured: Boolean(config.sms.providerUrl && config.sms.providerToken),
      pushConfigured: Boolean(config.push.vapidPublicKey && config.push.vapidPrivateKey),
      liveIntegrationsVerified: config.liveIntegrationsVerified,
    },
  });
});

export default router;
