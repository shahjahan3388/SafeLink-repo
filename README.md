# SafeLink Pakistan — Emergency Safety Platform

Full-stack emergency safety platform built with React (Vite), Node.js / Express, and SQLite (`node:sqlite`), implementing the core SafeLink features, the 7 real-world feature upgrades, and end-to-end Forgot/Reset Password recovery.

> **Important Safety Notice:**
> **DEMO — no emergency services are contacted until real integrations are approved and tested.**
> Saving an SOS alert, incident report, or check-in does **not** dispatch police, Rescue 1122, ambulances, or hospitals.

---

## Implemented Features

### Core Features
- **Authentication & Role-Based Access**: Registration, login, JWT sessions with server-side `token_version` revocation, and roles (`user`, `responder`, `admin`).
- **Forgot & Reset Password (`/forgot-password`, `/reset-password`)**: Cryptographically random 32-byte tokens stored as SHA-256 hashes (`password_reset_tokens`), 20-minute expiry, one-time use, neutral anti-enumeration response, per-IP/email rate limiting, session revocation on reset, and SMTP email delivery (or explicit demo unconfigured notice when `SMTP_*` is absent).
- **Trusted Contacts**: Add/edit/remove trusted contacts with automatic linking to matching SafeLink accounts.
- **Manual SOS & Alert History**: Explicit confirmation prompt, optional GPS with consent, responder queue, and audit trail.
- **Responder Portal & Admin Dashboard**: Role-scoped incident & SOS triage, verified emergency directory management, disaster feed sync, and security audit logs.

### 7 Additional Features
1. **Consent-Based Live Location Sharing (`/location-sharing`)**: Select trusted contacts, duration (15 min – 4 hr), browser geolocation permission & preview, start/stop controls, server-enforced automatic expiry, and `403` protection against unrelated accounts.
2. **Nearby Help Finder (`/nearby-help`)**: Server-proxied live search via OpenStreetMap Overpass + Nominatim (or Google Places if configured), category filters, manual city/area fallback, source + timestamp display, and honest `503` provider-unavailable errors.
3. **Emergency Incident Reporting (`/incidents`)**: Create/edit/withdraw reports, consent-based approximate location, validated photo uploads (JPEG/PNG/WEBP magic-byte + 5MB limit stored outside public static), role-matched responder access, and audit timeline.
4. **Offline First Aid Library (`/first-aid`)**: Reviewed, versioned articles with reviewer/review-date metadata, medical disclaimer, Service Worker (`public/sw.js`) + `localStorage` offline pack for airplane-mode access and search.
5. **Verified Emergency Call Shortcuts (`/emergency-contacts`)**: Region filter, verified-only public directory with source name/URL/verification date, `tel:` dialer links, user "Report Incorrect" flagging, and audited admin review.
6. **Official Disaster Alerts (`/disaster-alerts`)**: Region subscriptions, read/dismiss state, expiry filtering, deduplication by `providerId`, and honest unavailable state when `DISASTER_FEED_URL` is unconfigured.
7. **Scheduled Safety Check-Ins (`/check-ins`)**: Recurring schedules, grace periods, "I Am Safe" completion, server-side scheduler (`checkInScheduler.js`), consented contact notifications via SMTP/SMS, accurate `queued`/`sent`/`failed`/`unknown` status, and retry action.

---

## Setup & Running Locally

### 1. Install Dependencies
```bash
npm install
npm --prefix server install
npm --prefix client install
```

### 2. Configure Environment
Copy `.env.example` to `.env` (at repo root or `server/.env`) and fill in values as needed:

| Variable | Purpose |
| --- | --- |
| `PORT` | Backend API port (default `5000`) |
| `DATABASE_PATH` | SQLite database file path (default `./data/safelink.db`) |
| `JWT_SECRET` | Strong random secret for signing JWTs |
| `CLIENT_ORIGIN` / `APP_BASE_URL` | Frontend origin (`http://localhost:5173`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Required for real password reset & check-in emails |
| `PLACES_PROVIDER`, `OVERPASS_API_URL`, `NOMINATIM_API_URL`, `GOOGLE_PLACES_API_KEY` | Nearby Help Finder provider settings (`osm` by default) |
| `DISASTER_FEED_URL`, `DISASTER_FEED_SOURCE_NAME` | Official/authorized JSON or GeoJSON disaster feed URL |
| `SMS_PROVIDER_URL`, `SMS_PROVIDER_TOKEN` | Optional SMS gateway for missed check-in alerts |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Optional Web Push keys |
| `LIVE_INTEGRATIONS_VERIFIED` | Keep `false` until real integrations are approved and tested |

### 3. Migrate, Seed & Run
```bash
npm run migrate
npm run seed
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:5000`

### 4. Lint, Test & Build
```bash
npm run lint
npm test
npm run build
```

---

## Demo Accounts (Seeded)
- **Citizen**: `citizen@safelink.pk` / `SafeLink#2026`
- **Trusted Contact**: `contact@safelink.pk` / `SafeLink#2026`
- **Medical Responder**: `responder.medical@safelink.pk` / `Responder#2026`
- **Fire Responder**: `responder.fire@safelink.pk` / `Responder#2026`
- **Administrator**: `admin@safelink.pk` / `Admin#2026`

---

## Real-World Limitations & Pre-Pilot Requirements
- **Browser Geolocation & Timers**: Browser apps require HTTPS + user permission and cannot track location continuously or send silent SMS when closed; background location/SMS requires a dedicated Android app with platform permissions.
- **Unconfigured Providers**: Without `SMTP_*`, `SMS_PROVIDER_*`, `VAPID_*`, or `DISASTER_FEED_URL`, password reset emails, missed check-in notifications, push alerts, and live disaster feeds explicitly report unconfigured/unavailable states rather than faking delivery.
- **Official Verification**: Public deployment requires security audit, HTTPS enforcement, official emergency authority approvals, and real-device field testing.
