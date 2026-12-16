import { Router } from 'express';
import { getDb } from '../db/database.js';
import { getConfig } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { expireStaleShares } from './locationShares.js';
import { processDueCheckIns } from '../services/checkInScheduler.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const db = getDb();
  const config = getConfig();
  expireStaleShares(db);
  await processDueCheckIns(db);

  const nowIso = new Date().toISOString();

  const activeShares = db
    .prepare("SELECT COUNT(*) as c FROM location_shares WHERE owner_id = ? AND status = 'active'")
    .get(req.user.id).c;

  const myIncidents = db
    .prepare("SELECT COUNT(*) as c FROM incident_reports WHERE owner_id = ? AND status != 'withdrawn'")
    .get(req.user.id).c;

  const firstAidCount = db
    .prepare('SELECT COUNT(*) as c FROM first_aid_articles WHERE offline_available = 1')
    .get().c;

  const verifiedContactsCount = db
    .prepare('SELECT COUNT(*) as c FROM emergency_contacts WHERE verified = 1 AND active = 1')
    .get().c;

  const activeAlertsCount = db
    .prepare('SELECT COUNT(*) as c FROM disaster_alerts WHERE expires_at > ?')
    .get(nowIso).c;

  const nextSchedule = db
    .prepare("SELECT id, label, next_due_at FROM check_in_schedules WHERE owner_id = ? AND active = 1 ORDER BY next_due_at ASC LIMIT 1")
    .get(req.user.id);

  const trustedContactsCount = db
    .prepare('SELECT COUNT(*) as c FROM trusted_contacts WHERE owner_id = ?')
    .get(req.user.id).c;

  const activeSosCount = db
    .prepare("SELECT COUNT(*) as c FROM sos_alerts WHERE owner_id = ? AND status = 'active'")
    .get(req.user.id).c;

  res.json({
    demoNotice: config.liveIntegrationsVerified
      ? 'Live integrations enabled and verified.'
      : 'DEMO — no emergency services are contacted until real integrations are approved and tested.',
    liveIntegrationsVerified: config.liveIntegrationsVerified,
    cards: {
      locationSharing: {
        activeCount: activeShares,
        statusLabel: activeShares > 0 ? `${activeShares} active share(s)` : 'Inactive',
      },
      nearbyHelp: {
        provider: config.places.provider === 'google' && config.places.googleApiKey ? 'Google Places' : 'OpenStreetMap',
        statusLabel: 'Ready (live query)',
      },
      myReports: {
        count: myIncidents,
        statusLabel: `${myIncidents} active report(s)`,
      },
      firstAid: {
        count: firstAidCount,
        statusLabel: `${firstAidCount} reviewed topics`,
      },
      emergencyContacts: {
        count: verifiedContactsCount,
        statusLabel: `${verifiedContactsCount} verified numbers`,
      },
      disasterAlerts: {
        configured: Boolean(config.disasterFeed.url),
        activeCount: activeAlertsCount,
        statusLabel: config.disasterFeed.url ? `${activeAlertsCount} active alert(s)` : 'Feed unavailable (unconfigured)',
      },
      safetyCheckIn: {
        nextDueAt: nextSchedule?.next_due_at || null,
        label: nextSchedule?.label || null,
        statusLabel: nextSchedule ? `Next: ${nextSchedule.label}` : 'No active schedule',
      },
    },
    core: {
      trustedContactsCount,
      activeSosCount,
    },
  });
});

export default router;
