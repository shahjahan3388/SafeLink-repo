import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { getConfig } from '../config/env.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { newId } from '../utils/crypto.js';
import { recordAudit } from '../utils/audit.js';

const feedItemSchema = z.object({
  providerId: z.string().min(1),
  region: z.string().min(1),
  alertType: z.enum(['flood', 'earthquake', 'severe_weather', 'other']).default('other'),
  severity: z.enum(['info', 'advisory', 'warning', 'critical']).default('advisory'),
  title: z.string().min(2),
  message: z.string().min(2),
  source: z.string().min(2),
  issuedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
});

/**
 * Normalizes either a standard SafeLink JSON alert array/object or USGS Earthquake GeoJSON feed.
 */
export function parseFeedPayload(payload, fallbackSource = 'Authorized Disaster Feed') {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid disaster feed payload');
  }

  // USGS GeoJSON format support
  if (payload.type === 'FeatureCollection' && Array.isArray(payload.features)) {
    return payload.features.slice(0, 30).map((f) => {
      const issued = f.properties?.time ? new Date(f.properties.time).toISOString() : new Date().toISOString();
      const expires = new Date(new Date(issued).getTime() + 48 * 3600 * 1000).toISOString();
      const mag = Number(f.properties?.mag || 0);
      const severity = mag >= 6 ? 'critical' : mag >= 5 ? 'warning' : mag >= 4 ? 'advisory' : 'info';
      return feedItemSchema.parse({
        providerId: `usgs:${f.id}`,
        region: f.properties?.place || 'Regional',
        alertType: 'earthquake',
        severity,
        title: f.properties?.title || `Earthquake M${mag}`,
        message: `Magnitude ${mag} seismic event reported near ${f.properties?.place || 'unknown location'}.`,
        source: payload.metadata?.title || fallbackSource,
        issuedAt: issued,
        expiresAt: expires,
      });
    });
  }

  const rawItems = Array.isArray(payload) ? payload : Array.isArray(payload.alerts) ? payload.alerts : null;
  if (!rawItems) {
    throw new Error('Disaster feed payload does not contain an alerts array');
  }

  return rawItems.map((item) => feedItemSchema.parse(item));
}

/**
 * Fetches, validates, deduplicates, and caches alerts from a configured official/authorized feed URL.
 */
export async function syncDisasterFeed(db, { feedUrl, sourceName, fetchImpl = fetch } = {}) {
  const url = feedUrl ?? getConfig().disasterFeed.url;
  if (!url) {
    return {
      configured: false,
      syncedCount: 0,
      error: 'No official disaster alert feed URL is configured (set DISASTER_FEED_URL).',
    };
  }

  const res = await fetchImpl(url, {
    headers: { 'User-Agent': 'SafeLinkPakistan/2.0' },
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    throw new Error(`Disaster feed provider returned HTTP ${res.status}`);
  }

  const json = await res.json();
  const items = parseFeedPayload(json, sourceName || getConfig().disasterFeed.sourceName || 'Official Feed');
  const nowIso = new Date().toISOString();

  // Deduplicate by provider_id via upsert
  const upsert = db.prepare(`
    INSERT INTO disaster_alerts (id, provider_id, region, alert_type, severity, title, message, source, issued_at, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(provider_id) DO UPDATE SET
      region = excluded.region,
      alert_type = excluded.alert_type,
      severity = excluded.severity,
      title = excluded.title,
      message = excluded.message,
      source = excluded.source,
      issued_at = excluded.issued_at,
      expires_at = excluded.expires_at
  `);

  let activeSynced = 0;
  db.exec('BEGIN');
  try {
    for (const item of items) {
      upsert.run(
        newId(),
        item.providerId,
        item.region,
        item.alertType,
        item.severity,
        item.title,
        item.message,
        item.source,
        item.issuedAt,
        item.expiresAt,
        nowIso
      );
      if (item.expiresAt > nowIso) activeSynced += 1;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    configured: true,
    totalReceived: items.length,
    syncedCount: activeSynced,
    syncedAt: nowIso,
  };
}

export function buildDisasterAlertsRouter({ fetchImpl = fetch } = {}) {
  const router = Router();

  router.get('/disaster-alerts', requireAuth, (req, res) => {
    const db = getDb();
    const config = getConfig();
    const nowIso = new Date().toISOString();
    const region = req.query.region ? String(req.query.region).trim() : '';

    const subscriptions = db
      .prepare('SELECT region FROM disaster_region_subscriptions WHERE user_id = ? ORDER BY region ASC')
      .all(req.user.id)
      .map((s) => s.region);

    let sql = `
      SELECT da.*, dar.read_at, dar.dismissed
      FROM disaster_alerts da
      LEFT JOIN disaster_alert_reads dar ON dar.alert_id = da.id AND dar.user_id = ?
      WHERE da.expires_at > ?
    `;
    const params = [req.user.id, nowIso];

    if (region && region.toLowerCase() !== 'all') {
      sql += ' AND LOWER(da.region) = LOWER(?)';
      params.push(region);
    }
    sql += ' ORDER BY da.issued_at DESC LIMIT 100';

    const rows = db.prepare(sql).all(...params);
    const hasConfiguredFeed = Boolean(config.disasterFeed.url);

    res.json({
      configured: hasConfiguredFeed,
      pushConfigured: Boolean(config.push.vapidPublicKey && config.push.vapidPrivateKey),
      sourceName: config.disasterFeed.sourceName || (hasConfiguredFeed ? 'Configured Official Feed' : null),
      unavailableReason: !hasConfiguredFeed
        ? 'No official disaster alert feed is configured (DISASTER_FEED_URL is empty). Live alerts are unavailable.'
        : null,
      subscriptions,
      alerts: rows.map((r) => ({
        id: r.id,
        providerId: r.provider_id,
        region: r.region,
        alertType: r.alert_type,
        severity: r.severity,
        title: r.title,
        message: r.message,
        source: r.source,
        issuedAt: r.issued_at,
        expiresAt: r.expires_at,
        readAt: r.read_at || null,
        dismissed: Boolean(r.dismissed),
      })),
    });
  });

  router.post('/disaster-alerts/subscriptions', requireAuth, (req, res) => {
    const schema = z.object({
      regions: z.array(z.string().trim().min(2).max(80)).max(20),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0].message });
    }

    const db = getDb();
    const now = new Date().toISOString();
    const uniqueRegions = [...new Set(parsed.data.regions)];

    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM disaster_region_subscriptions WHERE user_id = ?').run(req.user.id);
      const ins = db.prepare(
        'INSERT INTO disaster_region_subscriptions (id, user_id, region, created_at) VALUES (?, ?, ?, ?)'
      );
      for (const r of uniqueRegions) {
        ins.run(newId(), req.user.id, r, now);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.json({ subscriptions: uniqueRegions });
  });

  router.post('/disaster-alerts/:id/read', requireAuth, (req, res) => {
    const schema = z.object({ dismissed: z.boolean().optional().default(false) });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request' });

    const db = getDb();
    const alert = db.prepare('SELECT id FROM disaster_alerts WHERE id = ?').get(req.params.id);
    if (!alert) return res.status(404).json({ error: 'Disaster alert not found' });

    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO disaster_alert_reads (id, user_id, alert_id, read_at, dismissed)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, alert_id) DO UPDATE SET
        read_at = excluded.read_at,
        dismissed = excluded.dismissed
    `).run(newId(), req.user.id, alert.id, now, parsed.data.dismissed ? 1 : 0);

    res.json({ ok: true, readAt: now, dismissed: parsed.data.dismissed });
  });

  router.post('/admin/disaster-alerts/sync', requireAuth, requireRole('admin'), async (req, res) => {
    const db = getDb();
    const config = getConfig();
    if (!config.disasterFeed.url) {
      return res.status(503).json({
        configured: false,
        error: 'Cannot sync: DISASTER_FEED_URL is not configured. Live disaster alerts are unavailable.',
      });
    }

    try {
      const result = await syncDisasterFeed(db, {
        feedUrl: config.disasterFeed.url,
        sourceName: config.disasterFeed.sourceName,
        fetchImpl,
      });
      recordAudit(db, {
        actorId: req.user.id,
        actorRole: req.user.role,
        action: 'disaster_alerts_synced',
        entityType: 'disaster_alert',
        details: result,
        ipAddress: req.ip,
      });
      res.json(result);
    } catch (err) {
      recordAudit(db, {
        actorId: req.user.id,
        actorRole: req.user.role,
        action: 'disaster_alerts_sync_failed',
        entityType: 'disaster_alert',
        details: { error: err?.message },
        ipAddress: req.ip,
      });
      res.status(503).json({
        configured: true,
        providerUnavailable: true,
        error: `Disaster feed provider unavailable (${err?.message || 'upstream error'}).`,
      });
    }
  });

  return router;
}

export default buildDisasterAlertsRouter();
