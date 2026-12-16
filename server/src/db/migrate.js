import { openDatabase } from './database.js';
import { fileURLToPath } from 'node:url';

export function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'responder', 'admin')),
      responder_role TEXT CHECK (responder_role IS NULL OR responder_role IN ('medical', 'fire', 'flood', 'traffic', 'security', 'general')),
      region TEXT NOT NULL DEFAULT 'Islamabad',
      token_version INTEGER NOT NULL DEFAULT 1,
      push_opt_in INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_prt_user ON password_reset_tokens(user_id);
    CREATE INDEX IF NOT EXISTS idx_prt_expires ON password_reset_tokens(expires_at);

    CREATE TABLE IF NOT EXISTS trusted_contacts (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      relationship TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT,
      linked_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      notify_consent INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_tc_owner ON trusted_contacts(owner_id);
    CREATE INDEX IF NOT EXISTS idx_tc_linked ON trusted_contacts(linked_user_id);

    CREATE TABLE IF NOT EXISTS sos_alerts (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      note TEXT,
      latitude REAL,
      longitude REAL,
      location_consent INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'acknowledged', 'resolved', 'cancelled')),
      assigned_responder_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sos_owner ON sos_alerts(owner_id);
    CREATE INDEX IF NOT EXISTS idx_sos_status ON sos_alerts(status);

    CREATE TABLE IF NOT EXISTS location_shares (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      selected_contact_ids TEXT NOT NULL,
      consent INTEGER NOT NULL CHECK (consent IN (0, 1)),
      duration_minutes INTEGER NOT NULL,
      started_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      stopped_at TEXT,
      status TEXT NOT NULL CHECK (status IN ('active', 'stopped', 'expired')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ls_owner ON location_shares(owner_id);
    CREATE INDEX IF NOT EXISTS idx_ls_status_exp ON location_shares(status, expires_at);

    CREATE TABLE IF NOT EXISTS location_updates (
      id TEXT PRIMARY KEY,
      share_id TEXT NOT NULL REFERENCES location_shares(id) ON DELETE CASCADE,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      accuracy REAL,
      recorded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lu_share_time ON location_updates(share_id, recorded_at DESC);

    CREATE TABLE IF NOT EXISTS incident_reports (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('medical', 'fire', 'flood', 'traffic', 'security', 'other')),
      description TEXT NOT NULL,
      location_consent INTEGER NOT NULL DEFAULT 0,
      approximate_area TEXT,
      latitude REAL,
      longitude REAL,
      incident_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'under_review', 'assigned', 'resolved', 'withdrawn')),
      required_responder_role TEXT NOT NULL DEFAULT 'general',
      assigned_responder_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ir_owner ON incident_reports(owner_id);
    CREATE INDEX IF NOT EXISTS idx_ir_role_status ON incident_reports(required_responder_role, status);
    CREATE INDEX IF NOT EXISTS idx_ir_assigned ON incident_reports(assigned_responder_id);

    CREATE TABLE IF NOT EXISTS incident_attachments (
      id TEXT PRIMARY KEY,
      incident_id TEXT NOT NULL REFERENCES incident_reports(id) ON DELETE CASCADE,
      secure_file_key TEXT NOT NULL UNIQUE,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      uploaded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ia_incident ON incident_attachments(incident_id);

    CREATE TABLE IF NOT EXISTS first_aid_articles (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      summary TEXT NOT NULL,
      warning_signs TEXT NOT NULL,
      steps TEXT NOT NULL,
      when_to_seek_help TEXT NOT NULL,
      content_version TEXT NOT NULL,
      reviewed_by TEXT NOT NULL,
      reviewed_at TEXT NOT NULL,
      offline_available INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS emergency_contacts (
      id TEXT PRIMARY KEY,
      region TEXT NOT NULL,
      label TEXT NOT NULL,
      phone_number TEXT NOT NULL,
      source_name TEXT NOT NULL,
      source_url TEXT NOT NULL,
      verified_at TEXT,
      verified INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      reported_incorrect INTEGER NOT NULL DEFAULT 0,
      report_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ec_region ON emergency_contacts(region, verified, active);

    CREATE TABLE IF NOT EXISTS disaster_alerts (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL UNIQUE,
      region TEXT NOT NULL,
      alert_type TEXT NOT NULL CHECK (alert_type IN ('flood', 'earthquake', 'severe_weather', 'other')),
      severity TEXT NOT NULL CHECK (severity IN ('info', 'advisory', 'warning', 'critical')),
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      source TEXT NOT NULL,
      issued_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_da_region_exp ON disaster_alerts(region, expires_at);

    CREATE TABLE IF NOT EXISTS disaster_region_subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      region TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(user_id, region)
    );

    CREATE TABLE IF NOT EXISTS disaster_alert_reads (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      alert_id TEXT NOT NULL REFERENCES disaster_alerts(id) ON DELETE CASCADE,
      read_at TEXT NOT NULL,
      dismissed INTEGER NOT NULL DEFAULT 0,
      UNIQUE(user_id, alert_id)
    );

    CREATE TABLE IF NOT EXISTS check_in_schedules (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      frequency TEXT NOT NULL CHECK (frequency IN ('hourly', 'every_4_hours', 'every_12_hours', 'daily', 'custom_minutes')),
      interval_minutes INTEGER NOT NULL,
      next_due_at TEXT NOT NULL,
      grace_period_minutes INTEGER NOT NULL DEFAULT 15,
      selected_contact_ids TEXT NOT NULL,
      consent INTEGER NOT NULL CHECK (consent IN (0, 1)),
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cis_owner ON check_in_schedules(owner_id);
    CREATE INDEX IF NOT EXISTS idx_cis_active_due ON check_in_schedules(active, next_due_at);

    CREATE TABLE IF NOT EXISTS check_in_events (
      id TEXT PRIMARY KEY,
      schedule_id TEXT NOT NULL REFERENCES check_in_schedules(id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      due_at TEXT NOT NULL,
      completed_at TEXT,
      status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'grace_period', 'missed')),
      notification_status TEXT NOT NULL DEFAULT 'not_applicable' CHECK (notification_status IN ('not_applicable', 'queued', 'sent', 'failed', 'unknown')),
      notification_detail TEXT,
      notified_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cie_schedule ON check_in_events(schedule_id, status);
    CREATE INDEX IF NOT EXISTS idx_cie_owner ON check_in_events(owner_id);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      actor_role TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
  `);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const db = openDatabase();
  runMigrations(db);
  console.log('SafeLink Pakistan database migrations completed successfully.');
  db.close();
}
