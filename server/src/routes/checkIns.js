import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { newId } from '../utils/crypto.js';
import { recordAudit } from '../utils/audit.js';
import {
  computeNextDue,
  processDueCheckIns,
  retryCheckInNotification,
} from '../services/checkInScheduler.js';
import { isEmailConfigured } from '../services/emailService.js';
import { getConfig } from '../config/env.js';

const FREQUENCY_TO_MINUTES = {
  hourly: 60,
  every_4_hours: 240,
  every_12_hours: 720,
  daily: 1440,
};

const createScheduleSchema = z.object({
  label: z.string().trim().min(2, 'Schedule label is required').max(120),
  frequency: z.enum(['hourly', 'every_4_hours', 'every_12_hours', 'daily', 'custom_minutes']),
  customMinutes: z.number().int().min(5).max(10080).optional(),
  gracePeriodMinutes: z.number().int().min(1).max(240).default(15),
  selectedContactIds: z.array(z.string().min(1)).default([]),
  consent: z.boolean().default(false),
  firstDueInMinutes: z.number().int().min(1).max(10080).optional(),
});

const patchScheduleSchema = z.object({
  label: z.string().trim().min(2).max(120).optional(),
  gracePeriodMinutes: z.number().int().min(1).max(240).optional(),
  selectedContactIds: z.array(z.string().min(1)).optional(),
  consent: z.boolean().optional(),
  active: z.boolean().optional(),
});

function mapSchedule(db, row) {
  const events = db
    .prepare('SELECT * FROM check_in_events WHERE schedule_id = ? ORDER BY created_at DESC LIMIT 10')
    .all(row.id)
    .map(mapEvent);

  return {
    id: row.id,
    ownerId: row.owner_id,
    label: row.label,
    frequency: row.frequency,
    intervalMinutes: row.interval_minutes,
    nextDueAt: row.next_due_at,
    gracePeriodMinutes: row.grace_period_minutes,
    selectedContactIds: JSON.parse(row.selected_contact_ids),
    consent: Boolean(row.consent),
    active: Boolean(row.active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    events,
  };
}

function mapEvent(e) {
  return {
    id: e.id,
    scheduleId: e.schedule_id,
    ownerId: e.owner_id,
    dueAt: e.due_at,
    completedAt: e.completed_at,
    status: e.status,
    notificationStatus: e.notification_status,
    notificationDetail: e.notification_detail,
    notifiedAt: e.notified_at,
    createdAt: e.created_at,
  };
}

export function buildCheckInsRouter({ customTransport = null, smsSender = null } = {}) {
  const router = Router();
  router.use(requireAuth);

  router.get('/schedules', async (req, res) => {
    const db = getDb();
    await processDueCheckIns(db, { customTransport, smsSender });

    const schedules = db
      .prepare('SELECT * FROM check_in_schedules WHERE owner_id = ? ORDER BY created_at DESC')
      .all(req.user.id);

    const events = db
      .prepare('SELECT * FROM check_in_events WHERE owner_id = ? ORDER BY created_at DESC LIMIT 25')
      .all(req.user.id);

    const config = getConfig();
    res.json({
      providerStatus: {
        emailConfigured: Boolean(customTransport) || isEmailConfigured(),
        smsConfigured: Boolean(smsSender) || Boolean(config.sms.providerUrl && config.sms.providerToken),
      },
      schedules: schedules.map((s) => mapSchedule(db, s)),
      timeline: events.map(mapEvent),
    });
  });

  router.post('/schedules', (req, res) => {
    const parsed = createScheduleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0].message });
    }

    const db = getDb();
    const d = parsed.data;
    const intervalMinutes =
      d.frequency === 'custom_minutes' ? d.customMinutes || 60 : FREQUENCY_TO_MINUTES[d.frequency];

    const uniqueContacts = [...new Set(d.selectedContactIds)];
    if (uniqueContacts.length > 0) {
      const ph = uniqueContacts.map(() => '?').join(',');
      const owned = db
        .prepare(`SELECT id FROM trusted_contacts WHERE owner_id = ? AND id IN (${ph})`)
        .all(req.user.id, ...uniqueContacts);
      if (owned.length !== uniqueContacts.length) {
        return res.status(400).json({ error: 'All selected contacts must belong to your trusted contacts list' });
      }
    }

    if (uniqueContacts.length > 0 && !d.consent) {
      return res.status(400).json({
        error: 'Explicit notification consent is required when selecting trusted contacts for missed check-in alerts.',
      });
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const firstDueIso = computeNextDue(now, d.firstDueInMinutes ?? intervalMinutes);
    const scheduleId = newId();

    db.exec('BEGIN');
    try {
      db.prepare(`
        INSERT INTO check_in_schedules (
          id, owner_id, label, frequency, interval_minutes, next_due_at,
          grace_period_minutes, selected_contact_ids, consent, active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      `).run(
        scheduleId,
        req.user.id,
        d.label,
        d.frequency,
        intervalMinutes,
        firstDueIso,
        d.gracePeriodMinutes,
        JSON.stringify(uniqueContacts),
        d.consent ? 1 : 0,
        nowIso,
        nowIso
      );

      db.prepare(`
        INSERT INTO check_in_events (id, schedule_id, owner_id, due_at, status, notification_status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'pending', 'not_applicable', ?, ?)
      `).run(newId(), scheduleId, req.user.id, firstDueIso, nowIso, nowIso);

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    recordAudit(db, {
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'check_in_schedule_created',
      entityType: 'check_in_schedule',
      entityId: scheduleId,
      ipAddress: req.ip,
    });

    const created = db.prepare('SELECT * FROM check_in_schedules WHERE id = ?').get(scheduleId);
    res.status(201).json({ schedule: mapSchedule(db, created) });
  });

  router.patch('/schedules/:id', (req, res) => {
    const parsed = patchScheduleSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });

    const db = getDb();
    const row = db.prepare('SELECT * FROM check_in_schedules WHERE id = ?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Check-in schedule not found' });
    if (row.owner_id !== req.user.id) return res.status(403).json({ error: 'Access denied' });

    const d = parsed.data;
    const nowIso = new Date().toISOString();
    const nextContacts = d.selectedContactIds ?? JSON.parse(row.selected_contact_ids);
    const nextConsent = d.consent !== undefined ? (d.consent ? 1 : 0) : row.consent;

    db.prepare(`
      UPDATE check_in_schedules
      SET label = ?, grace_period_minutes = ?, selected_contact_ids = ?, consent = ?, active = ?, updated_at = ?
      WHERE id = ?
    `).run(
      d.label ?? row.label,
      d.gracePeriodMinutes ?? row.grace_period_minutes,
      JSON.stringify(nextContacts),
      nextConsent,
      d.active !== undefined ? (d.active ? 1 : 0) : row.active,
      nowIso,
      row.id
    );

    const updated = db.prepare('SELECT * FROM check_in_schedules WHERE id = ?').get(row.id);
    res.json({ schedule: mapSchedule(db, updated) });
  });

  router.delete('/schedules/:id', (req, res) => {
    const db = getDb();
    const row = db.prepare('SELECT * FROM check_in_schedules WHERE id = ?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Check-in schedule not found' });
    if (row.owner_id !== req.user.id) return res.status(403).json({ error: 'Access denied' });

    db.prepare('DELETE FROM check_in_schedules WHERE id = ?').run(row.id);
    res.json({ deleted: true });
  });

  // Complete check-in ("I am safe"): accepts either schedule ID or event ID
  router.post('/:id/complete', (req, res) => {
    const db = getDb();
    let schedule = db.prepare('SELECT * FROM check_in_schedules WHERE id = ?').get(req.params.id);
    let targetEvent = null;

    if (!schedule) {
      targetEvent = db.prepare('SELECT * FROM check_in_events WHERE id = ?').get(req.params.id);
      if (targetEvent) {
        schedule = db.prepare('SELECT * FROM check_in_schedules WHERE id = ?').get(targetEvent.schedule_id);
      }
    }

    if (!schedule) return res.status(404).json({ error: 'Check-in schedule or event not found' });
    if (schedule.owner_id !== req.user.id) return res.status(403).json({ error: 'Access denied' });

    if (!targetEvent) {
      targetEvent = db
        .prepare(
          "SELECT * FROM check_in_events WHERE schedule_id = ? AND status IN ('pending', 'grace_period') ORDER BY created_at DESC LIMIT 1"
        )
        .get(schedule.id);
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const nextDueIso = computeNextDue(now, schedule.interval_minutes);

    db.exec('BEGIN');
    try {
      if (targetEvent && ['pending', 'grace_period'].includes(targetEvent.status)) {
        db.prepare(`
          UPDATE check_in_events
          SET status = 'completed', completed_at = ?, notification_status = 'not_applicable', updated_at = ?
          WHERE id = ?
        `).run(nowIso, nowIso, targetEvent.id);
      } else {
        db.prepare(`
          INSERT INTO check_in_events (id, schedule_id, owner_id, due_at, completed_at, status, notification_status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 'completed', 'not_applicable', ?, ?)
        `).run(newId(), schedule.id, req.user.id, nowIso, nowIso, nowIso, nowIso);
      }

      db.prepare('UPDATE check_in_schedules SET next_due_at = ?, updated_at = ? WHERE id = ?').run(
        nextDueIso,
        nowIso,
        schedule.id
      );

      db.prepare(`
        INSERT INTO check_in_events (id, schedule_id, owner_id, due_at, status, notification_status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'pending', 'not_applicable', ?, ?)
      `).run(newId(), schedule.id, req.user.id, nextDueIso, nowIso, nowIso);

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    recordAudit(db, {
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'check_in_completed',
      entityType: 'check_in_schedule',
      entityId: schedule.id,
      ipAddress: req.ip,
    });

    const updated = db.prepare('SELECT * FROM check_in_schedules WHERE id = ?').get(schedule.id);
    res.json({ schedule: mapSchedule(db, updated), message: 'Check-in completed. Next deadline scheduled.' });
  });

  router.post('/events/:eventId/retry-notification', async (req, res) => {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM check_in_events WHERE id = ?').get(req.params.eventId);
    if (!existing) return res.status(404).json({ error: 'Check-in event not found' });
    if (existing.owner_id !== req.user.id) return res.status(403).json({ error: 'Access denied' });

    const updated = await retryCheckInNotification(db, existing.id, { customTransport, smsSender });
    res.json({ event: mapEvent(updated) });
  });

  return router;
}

export default buildCheckInsRouter();
