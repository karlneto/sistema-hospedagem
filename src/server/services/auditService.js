// auditService.js — Registro de logs de auditoria
import { execute, now } from "../db.js";

export function logAudit({
  userId = null,
  sessionId = null,
  actionType,
  entityType = null,
  entityId = null,
  roomId = null,
  occupationId = null,
  amount = null,
  description = "",
  beforeJson = null,
  afterJson = null,
  metadataJson = null,
}) {
  try {
    execute(
      `INSERT INTO audit_logs
        (timestamp, user_id, session_id, action_type, entity_type, entity_id,
         room_id, occupation_id, amount, description, before_json, after_json, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        now(),
        userId,
        sessionId,
        actionType,
        entityType,
        entityId,
        roomId,
        occupationId,
        amount,
        description,
        beforeJson ? JSON.stringify(beforeJson) : null,
        afterJson ? JSON.stringify(afterJson) : null,
        metadataJson ? JSON.stringify(metadataJson) : null,
        now(),
      ]
    );
  } catch (e) {
    console.error("Falha ao registrar audit log:", e.message);
  }
}

export default { logAudit };
