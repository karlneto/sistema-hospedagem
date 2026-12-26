// maids.routes.js — Gerenciamento de Camareiras
import { query, queryOne, execute, now } from "../db.js";
import { hasPermission } from "../utils/permissions.js";
import { logAudit } from "../services/auditService.js";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

export async function handleMaids(req, url, user) {
  const path = url.pathname;

  // GET /api/maids
  if (path === "/api/maids" && req.method === "GET") {
    return json(query("SELECT * FROM maids WHERE deleted_at IS NULL ORDER BY name"));
  }

  // GET /api/maids/active
  if (path === "/api/maids/active" && req.method === "GET") {
    return json(query("SELECT * FROM maids WHERE active = 1 AND deleted_at IS NULL ORDER BY name"));
  }

  // POST /api/maids
  if (path === "/api/maids" && req.method === "POST") {
    if (user.is_admin !== 1 && !hasPermission(user, "can_manage_users")) return json({ error: "Sem permissão" }, 403);
    const b = await req.json();
    if (!b.name) return json({ error: "Nome obrigatório" }, 400);

    const result = execute(
      "INSERT INTO maids (name, active, created_at, updated_at) VALUES (?, ?, ?, ?)",
      [b.name, b.active ?? 1, now(), now()]
    );
    const newMaid = queryOne("SELECT * FROM maids WHERE id = ?", [result.lastInsertRowid]);
    logAudit({ userId: user.id, actionType: "MAID_CREATE", entityType: "maid", entityId: newMaid.id, description: `Camareira ${b.name} cadastrada` });
    return json(newMaid, 201);
  }

  // PUT /api/maids/:id
  const matchId = path.match(/^\/api\/maids\/(\d+)$/);
  if (matchId && req.method === "PUT") {
    if (user.is_admin !== 1 && !hasPermission(user, "can_manage_users")) return json({ error: "Sem permissão" }, 403);
    const id = parseInt(matchId[1]);
    const b = await req.json();
    
    execute(
      "UPDATE maids SET name = ?, active = ?, updated_at = ? WHERE id = ?",
      [b.name, b.active ?? 1, now(), id]
    );
    logAudit({ userId: user.id, actionType: "MAID_EDIT", entityType: "maid", entityId: id, description: `Camareira ID ${id} editada` });
    return json(queryOne("SELECT * FROM maids WHERE id = ?", [id]));
  }

  // DELETE /api/maids/:id
  if (matchId && req.method === "DELETE") {
    if (user.is_admin !== 1 && !hasPermission(user, "can_manage_users")) return json({ error: "Sem permissão" }, 403);
    const id = parseInt(matchId[1]);
    execute("UPDATE maids SET deleted_at = ?, active = 0 WHERE id = ?", [now(), id]);
    logAudit({ userId: user.id, actionType: "MAID_DELETE", entityType: "maid", entityId: id, description: `Camareira ID ${id} removida` });
    return json({ ok: true });
  }

  return null;
}
