// syncService.js — Abstração de sincronização Firebase (preparação futura)
// O sistema NUNCA depende desta camada para funcionar.
// Esta camada é apenas preparação para sincronização futura.

import { query, execute, now } from "../db.js";

export function queueForSync(tableName, recordId, action, payload = null) {
  try {
    execute(
      "INSERT INTO sync_queue (table_name, record_id, action, payload_json, status, created_at) VALUES (?,?,?,?,?,?)",
      [tableName, recordId, action, payload ? JSON.stringify(payload) : null, "pending", now()]
    );
  } catch (e) {
    console.warn("Falha ao enfileirar sync:", e.message);
  }
}

export function getPendingSync(limit = 100) {
  return query("SELECT * FROM sync_queue WHERE status = 'pending' ORDER BY created_at ASC LIMIT ?", [limit]);
}

export function markSynced(id) {
  execute("UPDATE sync_queue SET status = 'synced', synced_at = ? WHERE id = ?", [now(), id]);
}

export function markSyncFailed(id, error) {
  execute(
    "UPDATE sync_queue SET status = 'failed', attempts = attempts + 1, last_attempt_at = ?, error_message = ? WHERE id = ?",
    [now(), error, id]
  );
}

// Placeholder: implementar quando Firebase for configurado
export async function syncPending() {
  console.log("[SyncService] Firebase não configurado. Sincronização desabilitada.");
  return { synced: 0, failed: 0, pending: getPendingSync().length };
}

export default { queueForSync, getPendingSync, markSynced, markSyncFailed, syncPending };
