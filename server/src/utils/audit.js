import { newId } from './crypto.js';

/**
 * Write an entry to the audit_logs table for sensitive operations and responder/admin access.
 */
export function recordAudit(
  db,
  { actorId = null, actorRole = null, action, entityType, entityId = null, details = null, ipAddress = null }
) {
  const stmt = db.prepare(`
    INSERT INTO audit_logs (id, actor_id, actor_role, action, entity_type, entity_id, details, ip_address, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    newId(),
    actorId,
    actorRole,
    action,
    entityType,
    entityId,
    details ? JSON.stringify(details) : null,
    ipAddress,
    new Date().toISOString()
  );
}
