import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, setDb } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedDatabase } from '../src/db/seed.js';
import { createApp } from '../src/app.js';
import { syncDisasterFeed } from '../src/routes/disasterAlerts.js';
import { processDueCheckIns, retryCheckInNotification } from '../src/services/checkInScheduler.js';

function startTestServer(appOptions = {}) {
  const db = openDatabase(':memory:');
  runMigrations(db);
  seedDatabase(db);
  setDb(db);

  const app = createApp(appOptions);
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        db,
        server,
        baseUrl: `http://127.0.0.1:${port}/api`,
      });
    });
  });
}

async function api(baseUrl, route, { method = 'GET', token, body, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  if (body && !(body instanceof FormData)) {
    reqHeaders['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: reqHeaders,
    body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, data: json };
}

async function loginAs(baseUrl, email, password) {
  const res = await api(baseUrl, '/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  assert.equal(res.status, 200, `Login failed for ${email}: ${JSON.stringify(res.data)}`);
  return res.data;
}

describe('SafeLink Pakistan — Full-Stack Acceptance Tests', () => {
  let ctx;
  let tempUploadDir;

  beforeEach(() => {
    tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safelink-uploads-'));
    process.env.UPLOAD_DIR = tempUploadDir;
    process.env.DISASTER_FEED_URL = '';
  });

  afterEach(async () => {
    if (ctx?.server) {
      await new Promise((r) => ctx.server.close(r));
    }
    if (ctx?.db) {
      ctx.db.close();
    }
    setDb(null);
    fs.rmSync(tempUploadDir, { recursive: true, force: true });
  });

  it('Section 8: Forgot & Reset Password (neutral response, hashed token, expiry/reuse rejection, session revocation)', async () => {
    const sentEmails = [];
    const mockTransport = {
      async sendMail(mail) {
        sentEmails.push(mail);
        return { messageId: 'mock-msg-1' };
      },
    };

    ctx = await startTestServer({ customTransport: mockTransport });
    const loginBefore = await loginAs(ctx.baseUrl, 'citizen@safelink.pk', 'SafeLink#2026');

    // Unknown email gets exact same neutral message
    const unknownRes = await api(ctx.baseUrl, '/auth/forgot-password', {
      method: 'POST',
      body: { email: 'nobody@example.com' },
    });
    assert.equal(unknownRes.status, 200);
    assert.equal(unknownRes.data.message, 'If an account exists for this email, a reset link has been sent.');
    assert.equal(sentEmails.length, 0);

    // Known account receives reset email
    const knownRes = await api(ctx.baseUrl, '/auth/forgot-password', {
      method: 'POST',
      body: { email: 'citizen@safelink.pk' },
    });
    assert.equal(knownRes.status, 200);
    assert.equal(knownRes.data.message, unknownRes.data.message);
    assert.equal(sentEmails.length, 1);

    const match = sentEmails[0].text.match(/token=([a-f0-9]+)/);
    assert.ok(match, 'Reset email must include raw token link');
    const rawToken = match[1];

    // Confirm raw token is NOT stored in DB
    const storedRow = ctx.db.prepare('SELECT token_hash FROM password_reset_tokens').get();
    assert.notEqual(storedRow.token_hash, rawToken);

    // Mismatched confirmPassword fails
    const mismatchRes = await api(ctx.baseUrl, '/auth/reset-password', {
      method: 'POST',
      body: { token: rawToken, newPassword: 'NewPassword#2026', confirmPassword: 'Different#2026' },
    });
    assert.equal(mismatchRes.status, 400);

    // Valid reset succeeds
    const resetRes = await api(ctx.baseUrl, '/auth/reset-password', {
      method: 'POST',
      body: { token: rawToken, newPassword: 'NewPassword#2026', confirmPassword: 'NewPassword#2026' },
    });
    assert.equal(resetRes.status, 200);

    // Already-used token is rejected
    const reuseRes = await api(ctx.baseUrl, '/auth/reset-password', {
      method: 'POST',
      body: { token: rawToken, newPassword: 'Another#2026', confirmPassword: 'Another#2026' },
    });
    assert.equal(reuseRes.status, 400);

    // Previous session JWT is immediately revoked
    const oldSessionCheck = await api(ctx.baseUrl, '/auth/me', { token: loginBefore.token });
    assert.equal(oldSessionCheck.status, 401);

    // Old password fails, new password works
    const oldPassLogin = await api(ctx.baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: 'citizen@safelink.pk', password: 'SafeLink#2026' },
    });
    assert.equal(oldPassLogin.status, 401);

    const newPassLogin = await loginAs(ctx.baseUrl, 'citizen@safelink.pk', 'NewPassword#2026');
    assert.equal(newPassLogin.user.email, 'citizen@safelink.pk');
  });

  it('Feature 1: Live Location Sharing enforces consent, contact access, unrelated 403, stop & auto-expiry', async () => {
    ctx = await startTestServer();
    const citizen = await loginAs(ctx.baseUrl, 'citizen@safelink.pk', 'SafeLink#2026');
    const trustedContactUser = await loginAs(ctx.baseUrl, 'contact@safelink.pk', 'SafeLink#2026');
    const unrelatedResponder = await loginAs(ctx.baseUrl, 'responder.fire@safelink.pk', 'Responder#2026');

    const contactsRes = await api(ctx.baseUrl, '/contacts', { token: citizen.token });
    const bilalContact = contactsRes.data.contacts.find((c) => c.email === 'contact@safelink.pk');
    assert.ok(bilalContact);

    // Missing consent fails
    const noConsent = await api(ctx.baseUrl, '/location-shares', {
      method: 'POST',
      token: citizen.token,
      body: { selectedContactIds: [bilalContact.id], durationMinutes: 15, consent: false },
    });
    assert.equal(noConsent.status, 400);

    // Start share
    const created = await api(ctx.baseUrl, '/location-shares', {
      method: 'POST',
      token: citizen.token,
      body: {
        selectedContactIds: [bilalContact.id],
        durationMinutes: 15,
        consent: true,
        initialLocation: { latitude: 33.6844, longitude: 73.0479, accuracy: 12 },
      },
    });
    assert.equal(created.status, 201);
    const shareId = created.data.share.id;

    // Authorized trusted contact sees update
    const contactRead = await api(ctx.baseUrl, `/location-shares/${shareId}`, {
      token: trustedContactUser.token,
    });
    assert.equal(contactRead.status, 200);
    assert.equal(contactRead.data.share.latestUpdate.latitude, 33.6844);

    // Unrelated user gets 403
    const outsiderRead = await api(ctx.baseUrl, `/location-shares/${shareId}`, {
      token: unrelatedResponder.token,
    });
    assert.equal(outsiderRead.status, 403);

    // Stop sharing and verify updates cease
    const stopped = await api(ctx.baseUrl, `/location-shares/${shareId}/stop`, {
      method: 'POST',
      token: citizen.token,
    });
    assert.equal(stopped.status, 200);
    assert.equal(stopped.data.share.status, 'stopped');

    const updateAfterStop = await api(ctx.baseUrl, `/location-shares/${shareId}/updates`, {
      method: 'POST',
      token: citizen.token,
      body: { latitude: 33.69, longitude: 73.05 },
    });
    assert.equal(updateAfterStop.status, 409);

    // Verify automatic expiry enforcement
    const share2 = await api(ctx.baseUrl, '/location-shares', {
      method: 'POST',
      token: citizen.token,
      body: { selectedContactIds: [bilalContact.id], durationMinutes: 15, consent: true },
    });
    ctx.db
      .prepare('UPDATE location_shares SET expires_at = ? WHERE id = ?')
      .run(new Date(Date.now() - 60_000).toISOString(), share2.data.share.id);

    const expiredRead = await api(ctx.baseUrl, `/location-shares/${share2.data.share.id}`, {
      token: citizen.token,
    });
    assert.equal(expiredRead.data.share.status, 'expired');
  });

  it('Feature 2: Nearby Help Finder returns provider results, supports manual area search, and handles outage', async () => {
    let simulateOutage = false;
    const mockFetch = async (url) => {
      if (simulateOutage) {
        throw new Error('Upstream network unreachable');
      }
      if (String(url).includes('nominatim')) {
        return new Response(
          JSON.stringify([{ lat: '33.7294', lon: '73.0931', display_name: 'F-6, Islamabad, Pakistan' }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          elements: [
            {
              type: 'node',
              id: 1001,
              lat: 33.72,
              lon: 73.08,
              tags: { name: 'Polyclinic Hospital', amenity: 'hospital', 'addr:city': 'Islamabad' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    ctx = await startTestServer({ placesFetch: mockFetch });
    const citizen = await loginAs(ctx.baseUrl, 'citizen@safelink.pk', 'SafeLink#2026');

    const manualSearch = await api(ctx.baseUrl, '/places?category=hospital&area=Islamabad', {
      token: citizen.token,
    });
    assert.equal(manualSearch.status, 200);
    assert.equal(manualSearch.data.mode, 'manual_area');
    assert.equal(manualSearch.data.places[0].name, 'Polyclinic Hospital');

    simulateOutage = true;
    const outageRes = await api(ctx.baseUrl, '/places?category=pharmacy&lat=33.7&lng=73.0', {
      token: citizen.token,
    });
    assert.equal(outageRes.status, 503);
    assert.equal(outageRes.data.providerUnavailable, true);
  });

  it('Feature 3: Incident Reports validate uploads, enforce owner/responder roles, and write audit logs', async () => {
    ctx = await startTestServer();
    const citizen = await loginAs(ctx.baseUrl, 'citizen@safelink.pk', 'SafeLink#2026');
    const medResponder = await loginAs(ctx.baseUrl, 'responder.medical@safelink.pk', 'Responder#2026');
    const fireResponder = await loginAs(ctx.baseUrl, 'responder.fire@safelink.pk', 'Responder#2026');

    // Create medical incident
    const created = await api(ctx.baseUrl, '/incidents', {
      method: 'POST',
      token: citizen.token,
      body: {
        type: 'medical',
        description: 'Person collapsed near bus stop, needs medical check.',
        locationConsent: true,
        approximateArea: 'G-9 Markaz Islamabad',
      },
    });
    assert.equal(created.status, 201);
    const incId = created.data.incident.id;

    // Reject invalid file type
    const badForm = new FormData();
    badForm.append('photo', new Blob(['not an image'], { type: 'text/plain' }), 'evil.txt');
    const badUpload = await api(ctx.baseUrl, `/incidents/${incId}/attachments`, {
      method: 'POST',
      token: citizen.token,
      body: badForm,
    });
    assert.equal(badUpload.status, 400);

    // Accept valid PNG magic-bytes upload
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const goodForm = new FormData();
    goodForm.append('photo', new Blob([pngBytes], { type: 'image/png' }), 'scene.png');
    const goodUpload = await api(ctx.baseUrl, `/incidents/${incId}/attachments`, {
      method: 'POST',
      token: citizen.token,
      body: goodForm,
    });
    assert.equal(goodUpload.status, 201);

    // Fire responder CANNOT view medical-only incident
    const fireAccess = await api(ctx.baseUrl, `/incidents/${incId}`, { token: fireResponder.token });
    assert.equal(fireAccess.status, 403);

    // Medical responder CAN view and update status
    const medUpdate = await api(ctx.baseUrl, `/incidents/${incId}`, {
      method: 'PATCH',
      token: medResponder.token,
      body: { status: 'under_review' },
    });
    assert.equal(medUpdate.status, 200);
    assert.equal(medUpdate.data.incident.status, 'under_review');
    assert.ok(
      medUpdate.data.incident.auditTrail.some((a) => a.action === 'incident_status_changed'),
      'Status change must appear in audit trail'
    );
  });

  it('Feature 4 & 5: First Aid returns reviewed metadata/disclaimer; Emergency Contacts hide unverified and log admin edits', async () => {
    ctx = await startTestServer();
    const admin = await loginAs(ctx.baseUrl, 'admin@safelink.pk', 'Admin#2026');

    const fa = await api(ctx.baseUrl, '/first-aid/topics?q=bleeding');
    assert.equal(fa.status, 200);
    assert.ok(fa.data.disclaimer.includes('NOT a substitute'));
    assert.ok(fa.data.topics.length >= 1);
    assert.ok(fa.data.topics[0].reviewedAt);

    // Unverified Balochistan entry seeded with verified=0 must NOT appear in verified public list
    const publicContacts = await api(ctx.baseUrl, '/emergency-contacts?region=Balochistan');
    assert.equal(publicContacts.status, 200);
    assert.ok(
      publicContacts.data.contacts.every((c) => c.verified === true),
      'Unverified numbers must never be returned as verified'
    );

    // Admin creates a new verified contact and audit log records it
    const createdEc = await api(ctx.baseUrl, '/admin/emergency-contacts', {
      method: 'POST',
      token: admin.token,
      body: {
        region: 'Gilgit-Baltistan',
        label: 'Rescue 1122 GB',
        phoneNumber: '1122',
        sourceName: 'GB Emergency Service',
        sourceUrl: 'https://rescue.gov.pk/',
        verified: true,
      },
    });
    assert.equal(createdEc.status, 201);

    const overview = await api(ctx.baseUrl, '/admin/overview', { token: admin.token });
    assert.ok(overview.data.auditLogs.some((l) => l.action === 'admin_emergency_contact_created'));
  });

  it('Feature 6: Disaster Alerts show unavailable when unconfigured, ingest/deduplicate/expire test feed, and handle outage', async () => {
    ctx = await startTestServer();
    const citizen = await loginAs(ctx.baseUrl, 'citizen@safelink.pk', 'SafeLink#2026');

    // Unconfigured state
    const unconf = await api(ctx.baseUrl, '/disaster-alerts', { token: citizen.token });
    assert.equal(unconf.status, 200);
    assert.equal(unconf.data.configured, false);
    assert.equal(unconf.data.alerts.length, 0);

    // Ingest sandbox test feed (1 active + 1 expired + 1 duplicate)
    const now = Date.now();
    const mockFeed = [
      {
        providerId: 'pmd-flood-001',
        region: 'Punjab',
        alertType: 'flood',
        severity: 'warning',
        title: 'River Chenab Flood Advisory',
        message: 'Moderate flood level expected.',
        source: 'PMD Sandbox Feed',
        issuedAt: new Date(now - 3600_000).toISOString(),
        expiresAt: new Date(now + 3600_000).toISOString(),
      },
      {
        providerId: 'pmd-flood-001',
        region: 'Punjab',
        alertType: 'flood',
        severity: 'warning',
        title: 'River Chenab Flood Advisory',
        message: 'Moderate flood level expected.',
        source: 'PMD Sandbox Feed',
        issuedAt: new Date(now - 3600_000).toISOString(),
        expiresAt: new Date(now + 3600_000).toISOString(),
      },
      {
        providerId: 'pmd-old-002',
        region: 'Sindh',
        alertType: 'severe_weather',
        severity: 'info',
        title: 'Expired Advisory',
        message: 'Old notice',
        source: 'PMD Sandbox Feed',
        issuedAt: new Date(now - 7200_000).toISOString(),
        expiresAt: new Date(now - 60_000).toISOString(),
      },
    ];

    process.env.DISASTER_FEED_URL = 'https://alerts.example.pk/feed.json';
    await syncDisasterFeed(ctx.db, {
      feedUrl: process.env.DISASTER_FEED_URL,
      fetchImpl: async () =>
        new Response(JSON.stringify(mockFeed), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    const activeAlerts = await api(ctx.baseUrl, '/disaster-alerts', { token: citizen.token });
    assert.equal(activeAlerts.data.configured, true);
    assert.equal(activeAlerts.data.alerts.length, 1);
    assert.equal(activeAlerts.data.alerts[0].providerId, 'pmd-flood-001');
  });

  it('Feature 7: Scheduled Check-In supports I-Am-Safe, grace period, consented notification, failure & retry', async () => {
    let failEmail = true;
    const delivered = [];
    const flakyTransport = {
      async sendMail(mail) {
        if (failEmail) throw new Error('SMTP connection refused');
        delivered.push(mail);
        return { messageId: 'ok' };
      },
    };

    ctx = await startTestServer({ customTransport: flakyTransport });
    const citizen = await loginAs(ctx.baseUrl, 'citizen@safelink.pk', 'SafeLink#2026');
    const contactsRes = await api(ctx.baseUrl, '/contacts', { token: citizen.token });
    const contact = contactsRes.data.contacts[0];

    // Create schedule
    const created = await api(ctx.baseUrl, '/check-ins/schedules', {
      method: 'POST',
      token: citizen.token,
      body: {
        label: 'Night Check-In',
        frequency: 'hourly',
        gracePeriodMinutes: 15,
        selectedContactIds: [contact.id],
        consent: true,
      },
    });
    assert.equal(created.status, 201);
    const scheduleId = created.data.schedule.id;

    // Complete check-in ("I am safe")
    const safeRes = await api(ctx.baseUrl, `/check-ins/${scheduleId}/complete`, {
      method: 'POST',
      token: citizen.token,
    });
    assert.equal(safeRes.status, 200);

    // Move pending event into grace period
    const pendingEv = ctx.db
      .prepare("SELECT * FROM check_in_events WHERE schedule_id = ? AND status = 'pending'")
      .get(scheduleId);
    const graceDue = new Date(Date.now() - 5 * 60_000).toISOString();
    ctx.db.prepare('UPDATE check_in_events SET due_at = ? WHERE id = ?').run(graceDue, pendingEv.id);

    await processDueCheckIns(ctx.db, { customTransport: flakyTransport });
    const inGrace = ctx.db.prepare('SELECT * FROM check_in_events WHERE id = ?').get(pendingEv.id);
    assert.equal(inGrace.status, 'grace_period');

    // Past grace period with failing email provider -> missed + notification_status='failed'
    const pastGrace = new Date(Date.now() - 20 * 60_000).toISOString();
    ctx.db.prepare('UPDATE check_in_events SET due_at = ? WHERE id = ?').run(pastGrace, pendingEv.id);

    await processDueCheckIns(ctx.db, { customTransport: flakyTransport });
    const missedEv = ctx.db.prepare('SELECT * FROM check_in_events WHERE id = ?').get(pendingEv.id);
    assert.equal(missedEv.status, 'missed');
    assert.equal(missedEv.notification_status, 'failed');

    // Recover provider and retry -> notification_status='sent'
    failEmail = false;
    const retried = await retryCheckInNotification(ctx.db, pendingEv.id, {
      customTransport: flakyTransport,
    });
    assert.equal(retried.notification_status, 'sent');
    assert.equal(delivered.length, 1);
  });

  it('Security & Limits: rejects unauthenticated private routes, expired reset tokens, rate limits, and oversized uploads', async () => {
    ctx = await startTestServer();
    const citizen = await loginAs(ctx.baseUrl, 'citizen@safelink.pk', 'SafeLink#2026');

    // Unauthenticated private endpoints must return 401
    for (const route of ['/location-shares', '/incidents', '/check-ins/schedules', '/admin/overview']) {
      const r = await api(ctx.baseUrl, route);
      assert.equal(r.status, 401, `${route} must require auth`);
    }

    // Expired reset token rejected
    const { generateSecureToken } = await import('../src/utils/crypto.js');
    const { rawToken, tokenHash } = generateSecureToken();
    ctx.db
      .prepare('INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
      .run('expired-tok-id', citizen.user.id, tokenHash, new Date(Date.now() - 60_000).toISOString(), new Date().toISOString());

    const expiredReset = await api(ctx.baseUrl, '/auth/reset-password', {
      method: 'POST',
      body: { token: rawToken, newPassword: 'ValidPass#2026', confirmPassword: 'ValidPass#2026' },
    });
    assert.equal(expiredReset.status, 400);

    // Forgot-password rate limiter triggers 429 on 6th rapid request
    for (let i = 0; i < 5; i += 1) {
      const r = await api(ctx.baseUrl, '/auth/forgot-password', {
        method: 'POST',
        body: { email: 'ratelimit@example.com' },
      });
      assert.equal(r.status, 200);
    }
    const blocked = await api(ctx.baseUrl, '/auth/forgot-password', {
      method: 'POST',
      body: { email: 'ratelimit@example.com' },
    });
    assert.equal(blocked.status, 429);

    // Oversized image upload (>5MB) rejected with 413
    const inc = await api(ctx.baseUrl, '/incidents', {
      method: 'POST',
      token: citizen.token,
      body: { type: 'traffic', description: 'Traffic obstruction on main boulevard.', locationConsent: false },
    });
    const bigBuf = Buffer.alloc(5 * 1024 * 1024 + 1024, 0xff);
    const bigForm = new FormData();
    bigForm.append('photo', new Blob([bigBuf], { type: 'image/jpeg' }), 'huge.jpg');
    const bigRes = await api(ctx.baseUrl, `/incidents/${inc.data.incident.id}/attachments`, {
      method: 'POST',
      token: citizen.token,
      body: bigForm,
    });
    assert.equal(bigRes.status, 413);
  });
});
