import { getConfig } from './config/env.js';
import { openDatabase } from './db/database.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';
import { createApp } from './app.js';
import { processDueCheckIns } from './services/checkInScheduler.js';

const config = getConfig();
const db = openDatabase();
runMigrations(db);
seedDatabase(db);

const app = createApp();

// Server-side scheduler for check-in deadlines & grace periods (every 30s)
const schedulerInterval = setInterval(() => {
  processDueCheckIns(db).catch((err) => {
    console.error('Check-in scheduler error:', err?.message || err);
  });
}, 30 * 1000);
schedulerInterval.unref();

app.listen(config.port, () => {
  console.log(`SafeLink Pakistan API listening on http://localhost:${config.port}`);
});
