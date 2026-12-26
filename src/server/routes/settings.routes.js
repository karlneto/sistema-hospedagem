// settings.routes.js — Configurações do sistema
import { query, queryOne, execute, now } from "../db.js";
import { logAudit } from "../services/auditService.js";
import { hasPermission } from "../utils/permissions.js";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

export async function handleSettings(req, url, user) {
  const path = url.pathname;

  // GET /api/settings
  if (path === "/api/settings" && req.method === "GET") {
    const settings = query("SELECT * FROM settings ORDER BY key");
    const obj = {};
    for (const s of settings) obj[s.key] = s.value;
    return json(obj);
  }

  // GET /api/settings/all (com metadados)
  if (path === "/api/settings/all" && req.method === "GET") {
    return json(query("SELECT * FROM settings ORDER BY key"));
  }

  // PUT /api/settings
  if (path === "/api/settings" && req.method === "PUT") {
    if (!hasPermission(user, "can_manage_settings")) return json({ error: "Sem permissão" }, 403);
    const b = await req.json();
    const before = {};
    const settings = query("SELECT * FROM settings");
    for (const s of settings) before[s.key] = s.value;

    for (const [key, value] of Object.entries(b)) {
      const existing = queryOne("SELECT * FROM settings WHERE key = ?", [key]);
      if (existing) {
        execute("UPDATE settings SET value = ?, updated_at = ? WHERE key = ?", [String(value), now(), key]);
      } else {
        execute("INSERT INTO settings (key, value, updated_at) VALUES (?,?,?)", [key, String(value), now()]);
      }
    }
    logAudit({ userId: user.id, actionType: "SETTINGS_EDIT", entityType: "settings", beforeJson: before, afterJson: b, description: "Configurações alteradas" });
    return json({ ok: true });
  }

  // GET /api/settings/payment-methods
  if (path === "/api/settings/payment-methods" && req.method === "GET") {
    return json(query("SELECT * FROM payment_methods WHERE active = 1 ORDER BY name"));
  }

  // GET /api/settings/room-types
  if (path === "/api/settings/room-types" && req.method === "GET") {
    return json(query("SELECT * FROM room_types WHERE active = 1 ORDER BY name"));
  }

  // POST /api/settings/room-types
  if (path === "/api/settings/room-types" && req.method === "POST") {
    if (!hasPermission(user, "can_manage_settings")) return json({ error: "Sem permissão" }, 403);
    const b = await req.json();
    const result = execute(
      `INSERT INTO room_types (name, base_price, overnight_price, surcharge_price, grace_minutes, surcharge_after_minutes, surcharge_interval_minutes, overnight_duration_minutes, active, notes, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [b.name, b.base_price || 0, b.overnight_price || 0, b.surcharge_price || 0,
       b.grace_minutes || 10, b.surcharge_after_minutes || 60, b.surcharge_interval_minutes || 30, b.overnight_duration_minutes || 720,
       1, b.notes || null, now(), now()]
    );
    return json(queryOne("SELECT * FROM room_types WHERE id = ?", [result.lastInsertRowid]), 201);
  }

  // PUT /api/settings/room-types/:id
  const rtMatch = path.match(/^\/api\/settings\/room-types\/(\d+)$/);
  if (rtMatch && req.method === "PUT") {
    if (!hasPermission(user, "can_manage_settings")) return json({ error: "Sem permissão" }, 403);
    const id = parseInt(rtMatch[1]);
    const b = await req.json();
    execute(
      `UPDATE room_types SET name=?, base_price=?, overnight_price=?, surcharge_price=?, grace_minutes=?, surcharge_after_minutes=?, surcharge_interval_minutes=?, overnight_duration_minutes=?, active=?, notes=?, updated_at=?
       WHERE id=?`,
      [b.name, b.base_price || 0, b.overnight_price || 0, b.surcharge_price || 0,
       b.grace_minutes || 10, b.surcharge_after_minutes || 60, b.surcharge_interval_minutes || 30, b.overnight_duration_minutes || 720,
       b.active ?? 1, b.notes || null, now(), id]
    );
    return json(queryOne("SELECT * FROM room_types WHERE id = ?", [id]));
  }

  // DELETE /api/settings/room-types/:id
  if (rtMatch && req.method === "DELETE") {
    if (!hasPermission(user, "can_manage_settings")) return json({ error: "Sem permissão" }, 403);
    const id = parseInt(rtMatch[1]);
    execute("UPDATE room_types SET active = 0, deleted_at = ? WHERE id = ?", [now(), id]);
    return json({ ok: true });
  }

  return null;
}
