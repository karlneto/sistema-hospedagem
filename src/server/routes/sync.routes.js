// sync.routes.js — Fila de sincronização Firebase
import { getPendingSync } from "../services/syncService.js";
import { exportBackup } from "../services/backupService.js";
import { hasPermission } from "../utils/permissions.js";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

export async function handleSync(req, url, user) {
  const path = url.pathname;

  // GET /api/sync/pending
  if (path === "/api/sync/pending" && req.method === "GET") {
    return json(getPendingSync());
  }

  // POST /api/backup/export
  if (path === "/api/backup/export" && req.method === "POST") {
    if (!hasPermission(user, "can_manage_settings")) return json({ error: "Sem permissão" }, 403);
    try { return json(exportBackup(user.id)); }
    catch (e) { return json({ error: e.message }, 500); }
  }

  return null;
}
