import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'node:path';
import { getConfig } from './config/env.js';
import { buildAuthRouter } from './routes/auth.js';
import contactsRouter from './routes/contacts.js';
import sosRouter from './routes/sos.js';
import locationSharesRouter from './routes/locationShares.js';
import { buildPlacesRouter } from './routes/places.js';
import incidentsRouter from './routes/incidents.js';
import firstAidRouter from './routes/firstAid.js';
import emergencyContactsRouter from './routes/emergencyContacts.js';
import { buildDisasterAlertsRouter } from './routes/disasterAlerts.js';
import { buildCheckInsRouter } from './routes/checkIns.js';
import adminRouter from './routes/admin.js';
import dashboardRouter from './routes/dashboard.js';

export function createApp({
  forgotLimiter,
  customTransport = null,
  smsSender = null,
  placesFetch = fetch,
  disasterFetch = fetch,
} = {}) {
  const config = getConfig();
  const app = express();

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(
    cors({
      origin: config.clientOrigin,
      credentials: false,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'SafeLink Pakistan API',
      liveIntegrationsVerified: config.liveIntegrationsVerified,
      demoBanner:
        'DEMO — no emergency services are contacted until real integrations are approved and tested.',
    });
  });

  app.use('/api/auth', buildAuthRouter({ forgotLimiter, customTransport }));
  app.use('/api/contacts', contactsRouter);
  app.use('/api/sos', sosRouter);
  app.use('/api/location-shares', locationSharesRouter);
  app.use('/api/places', buildPlacesRouter({ fetchImpl: placesFetch }));
  app.use('/api/incidents', incidentsRouter);
  app.use('/api/first-aid', firstAidRouter);
  app.use('/api', emergencyContactsRouter);
  app.use('/api', buildDisasterAlertsRouter({ fetchImpl: disasterFetch }));
  app.use('/api/check-ins', buildCheckInsRouter({ customTransport, smsSender }));
  app.use('/api', adminRouter);
  app.use('/api/dashboard', dashboardRouter);

  // Serve built React client in production if present
  if (config.nodeEnv === 'production') {
    const clientDist = path.resolve(process.cwd(), '../client/dist');
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // Safe error handler
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    const message = status >= 500 ? 'Internal server error' : err.message;
    res.status(status).json({ error: message });
  });

  return app;
}
