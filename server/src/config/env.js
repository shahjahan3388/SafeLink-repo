import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '../..');
const repoRoot = path.resolve(serverRoot, '..');

// Load .env from server root or repo root if present
dotenv.config({ path: path.join(repoRoot, '.env') });
dotenv.config({ path: path.join(serverRoot, '.env'), override: true });

export function getConfig() {
  return {
    port: Number(process.env.PORT || 5000),
    nodeEnv: process.env.NODE_ENV || 'development',
    databasePath: process.env.DATABASE_PATH
      ? path.resolve(serverRoot, process.env.DATABASE_PATH)
      : path.join(serverRoot, 'data', 'safelink.db'),
    jwtSecret:
      process.env.JWT_SECRET ||
      'dev-only-safelink-pakistan-secret-change-in-production',
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
    clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
    appBaseUrl: process.env.APP_BASE_URL || 'http://localhost:5173',
    uploadDir: process.env.UPLOAD_DIR
      ? path.resolve(serverRoot, process.env.UPLOAD_DIR)
      : path.join(serverRoot, 'uploads'),
    maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES || 5 * 1024 * 1024),
    smtp: {
      host: process.env.SMTP_HOST || '',
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      user: process.env.SMTP_USER || '',
      pass: process.env.SMTP_PASS || '',
      from:
        process.env.SMTP_FROM || 'SafeLink Pakistan <no-reply@safelink.example>',
    },
    places: {
      provider: process.env.PLACES_PROVIDER || 'osm',
      overpassUrl:
        process.env.OVERPASS_API_URL ||
        'https://overpass-api.de/api/interpreter',
      nominatimUrl:
        process.env.NOMINATIM_API_URL ||
        'https://nominatim.openstreetmap.org/search',
      googleApiKey: process.env.GOOGLE_PLACES_API_KEY || '',
    },
    disasterFeed: {
      url: process.env.DISASTER_FEED_URL || '',
      format: process.env.DISASTER_FEED_FORMAT || 'json',
      sourceName: process.env.DISASTER_FEED_SOURCE_NAME || '',
    },
    sms: {
      providerUrl: process.env.SMS_PROVIDER_URL || '',
      providerToken: process.env.SMS_PROVIDER_TOKEN || '',
    },
    push: {
      vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '',
      vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || '',
    },
    liveIntegrationsVerified: process.env.LIVE_INTEGRATIONS_VERIFIED === 'true',
  };
}
