import { getConfig } from '../config/env.js';
import { isEmailConfigured, sendEmail } from './emailService.js';
import { newId } from '../utils/crypto.js';
import { recordAudit } from '../utils/audit.js';

export function computeNextDue(fromDate, intervalMinutes) {
  return new Date(fromDate.getTime() + intervalMinutes * 60 * 1000).toISOString();
}

async function dispatchMissedCheckInNotifications(db, schedule, event, { customTransport = null, smsSender = null } = {}) {
  if (!schedule.consent) {
    return {
      status: 'not_applicable',
      detail: 'Contact notification skipped because user notification consent was not enabled.',
    };
  }

  let selectedIds = [];
  try {
    selectedIds = JSON.parse(schedule.selected_contact_ids);
  } catch {
    selectedIds = [];
  }
  if (!selectedIds.length) {
    return {
      status: 'not_applicable',
      detail: 'No trusted contacts were selected for this check-in schedule.',
    };
  }

  const ph = selectedIds.map(() => '?').join(',');
  const contacts = db
    .prepare(`SELECT * FROM trusted_contacts WHERE owner_id = ? AND id IN (${ph}) AND notify_consent = 1`)
    .all(schedule.owner_id, ...selectedIds);

  if (contacts.length === 0) {
    return {
      status: 'not_applicable',
      detail: 'Selected contacts have not opted into notifications.',
    };
  }

  const owner = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(schedule.owner_id);
  const config = getConfig();
  const hasEmail = Boolean(customTransport) || isEmailConfigured();
  const hasSms = Boolean(smsSender) || Boolean(config.sms.providerUrl && config.sms.providerToken);

  if (!hasEmail && !hasSms) {
    return {
      status: 'failed',
      detail: 'No email (SMTP_*) or SMS (SMS_PROVIDER_URL) provider configured. Notification could not be sent.',
    };
  }

  let sentCount = 0;
  let failureReasons = [];

  for (const contact of contacts) {
    let contactDelivered = false;

    if (hasEmail && contact.email) {
      const emailResult = await sendEmail({
        to: contact.email,
        subject: `SafeLink Pakistan — Missed Safety Check-In Notice for ${owner?.name || 'User'}`,
        text: `Hello ${contact.name},\n\n${owner?.name || 'A SafeLink user'} missed their scheduled safety check-in ("${schedule.label}") which was due at ${event.due_at} (grace period: ${schedule.grace_period_minutes} minutes).\n\nNote: This is an automated check-in notice from SafeLink Pakistan. Please try reaching out to ${owner?.name || 'them'} directly.`,
        customTransport,
      });
      if (emailResult.sent) {
        contactDelivered = true;
      } else {
        failureReasons.push(`Email to ${contact.name}: ${emailResult.reason}`);
      }
    }

    if (!contactDelivered && hasSms && contact.phone) {
      try {
        if (smsSender) {
          await smsSender({ to: contact.phone, ownerName: owner?.name, scheduleLabel: schedule.label });
          contactDelivered = true;
        } else {
          const smsRes = await fetch(config.sms.providerUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${config.sms.providerToken}`,
            },
            body: JSON.stringify({
              to: contact.phone,
              message: `SafeLink Check-In Alert: ${owner?.name || 'Your contact'} missed check-in "${schedule.label}" due at ${event.due_at}.`,
            }),
            signal: AbortSignal.timeout(8000),
          });
          if (smsRes.ok) {
            contactDelivered = true;
          } else {
            failureReasons.push(`SMS to ${contact.name}: HTTP ${smsRes.status}`);
          }
        }
      } catch (err) {
        failureReasons.push(`SMS to ${contact.name}: ${err?.message || 'failed'}`);
      }
    }

    if (contactDelivered) {
      sentCount += 1;
    }
  }

  if (sentCount > 0 && failureReasons.length === 0) {
    return {
      status: 'sent',
      detail: `Notification sent to ${sentCount} consented contact(s).`,
    };
  }
  if (sentCount > 0) {
    return {
      status: 'unknown',
      detail: `Partially delivered (${sentCount}/${contacts.length}). Errors: ${failureReasons.join('; ')}`,
    };
  }
  return {
    status: 'failed',
    detail: failureReasons.join('; ') || 'No reachable email/SMS channel for selected contacts.',
  };
}

/**
 * Server-side scheduler pass: transitions due events into grace_period or missed,
 * dispatches notifications only with consent & configured providers, and advances recurring schedules.
 */
export async function processDueCheckIns(db, { now = new Date(), customTransport = null, smsSender = null } = {}) {
  const nowIso = now.toISOString();

  const openEvents = db
    .prepare(`
      SELECT e.*, s.label, s.interval_minutes, s.grace_period_minutes, s.selected_contact_ids, s.consent, s.active
      FROM check_in_events e
      JOIN check_in_schedules s ON s.id = e.schedule_id
      WHERE e.status IN ('pending', 'grace_period') AND s.active = 1
    `)
    .all();

  const results = [];

  for (const row of openEvents) {
    const dueMs = new Date(row.due_at).getTime();
    const graceEndMs = dueMs + row.grace_period_minutes * 60 * 1000;
    const nowMs = now.getTime();

    if (nowMs >= dueMs && nowMs < graceEndMs) {
      if (row.status !== 'grace_period') {
        db.prepare("UPDATE check_in_events SET status = 'grace_period', updated_at = ? WHERE id = ?").run(
          nowIso,
          row.id
        );
        results.push({ eventId: row.id, status: 'grace_period' });
      }
      continue;
    }

    if (nowMs >= graceEndMs) {
      // Enter missed state & mark notification queued before dispatch
      db.prepare("UPDATE check_in_events SET status = 'missed', notification_status = 'queued', updated_at = ? WHERE id = ?").run(
        nowIso,
        row.id
      );

      const notif = await dispatchMissedCheckInNotifications(db, row, row, { customTransport, smsSender });
      const finishedIso = new Date().toISOString();

      db.prepare(`
        UPDATE check_in_events
        SET notification_status = ?, notification_detail = ?, notified_at = ?, updated_at = ?
        WHERE id = ?
      `).run(
        notif.status,
        notif.detail,
        notif.status === 'sent' ? finishedIso : null,
        finishedIso,
        row.id
      );

      // Advance recurring schedule to next future deadline and create next pending event
      let nextDue = new Date(dueMs + row.interval_minutes * 60 * 1000);
      while (nextDue.getTime() <= nowMs) {
        nextDue = new Date(nextDue.getTime() + row.interval_minutes * 60 * 1000);
      }
      const nextDueIso = nextDue.toISOString();
      db.prepare('UPDATE check_in_schedules SET next_due_at = ?, updated_at = ? WHERE id = ?').run(
        nextDueIso,
        finishedIso,
        row.schedule_id
      );
      db.prepare(`
        INSERT INTO check_in_events (id, schedule_id, owner_id, due_at, status, notification_status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'pending', 'not_applicable', ?, ?)
      `).run(newId(), row.schedule_id, row.owner_id, nextDueIso, finishedIso, finishedIso);

      recordAudit(db, {
        actorId: row.owner_id,
        action: 'check_in_missed',
        entityType: 'check_in_event',
        entityId: row.id,
        details: { notificationStatus: notif.status, detail: notif.detail },
      });

      results.push({ eventId: row.id, status: 'missed', notificationStatus: notif.status });
    }
  }

  return results;
}

export async function retryCheckInNotification(db, eventId, options = {}) {
  const row = db
    .prepare(`
      SELECT e.*, s.label, s.interval_minutes, s.grace_period_minutes, s.selected_contact_ids, s.consent
      FROM check_in_events e
      JOIN check_in_schedules s ON s.id = e.schedule_id
      WHERE e.id = ?
    `)
    .get(eventId);

  if (!row) return null;
  const nowIso = new Date().toISOString();
  db.prepare("UPDATE check_in_events SET notification_status = 'queued', updated_at = ? WHERE id = ?").run(
    nowIso,
    eventId
  );

  const notif = await dispatchMissedCheckInNotifications(db, row, row, options);
  const doneIso = new Date().toISOString();
  db.prepare(`
    UPDATE check_in_events
    SET notification_status = ?, notification_detail = ?, notified_at = COALESCE(?, notified_at), updated_at = ?
    WHERE id = ?
  `).run(notif.status, notif.detail, notif.status === 'sent' ? doneIso : null, doneIso, eventId);

  return db.prepare('SELECT * FROM check_in_events WHERE id = ?').get(eventId);
}
