// users.routes.js — CRUD de usuários e permissões
import { query, queryOne, execute, now } from "../db.js";
import { logAudit } from "../services/auditService.js";
import { hasPermission } from "../utils/permissions.js";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

export async function handleUsers(req, url, user) {
  const path = url.pathname;

  // GET /api/users
  if (path === "/api/users" && req.method === "GET") {
    if (!hasPermission(user, "can_manage_users")) return json({ error: "Sem permissão" }, 403);
    const users = query(`
      SELECT id, username, is_admin, active, created_at
      FROM users
      WHERE deleted_at IS NULL
      ORDER BY username
    `);
    return json(users);
  }

  // POST /api/users
  if (path === "/api/users" && req.method === "POST") {
    if (!hasPermission(user, "can_manage_users")) return json({ error: "Sem permissão" }, 403);
    const b = await req.json();
    if (!b.username || !b.password) return json({ error: "Usuário e senha obrigatórios" }, 400);
    const existing = queryOne("SELECT id FROM users WHERE username = ?", [b.username]);
    if (existing) return json({ error: "Usuário já existe" }, 400);
    const hash = await Bun.password.hash(b.password);
    const result = execute(
      "INSERT INTO users (username, password_hash, is_admin, active, created_at, updated_at, name) VALUES (?,?,?,?,?,?,?)",
      [b.username, hash, b.is_admin ? 1 : 0, 1, now(), now(), b.username]
    );
    const newId = result.lastInsertRowid;
    logAudit({ userId: user.id, actionType: "USER_CREATE", entityType: "user", entityId: newId, description: `Usuário ${b.username} criado` });
    return json({ id: newId, username: b.username }, 201);
  }

  // PUT /api/users/:id
  const editMatch = path.match(/^\/api\/users\/(\d+)$/);
  if (editMatch && req.method === "PUT") {
    if (!hasPermission(user, "can_manage_users")) return json({ error: "Sem permissão" }, 403);
    const id = parseInt(editMatch[1]);
    const b = await req.json();
    const before = queryOne("SELECT * FROM users WHERE id = ?", [id]);
    execute("UPDATE users SET is_admin=?, active=?, updated_at=? WHERE id=?",
      [b.is_admin ? 1 : 0, b.active ?? 1, now(), id]);
    if (b.password) {
      const hash = await Bun.password.hash(b.password);
      execute("UPDATE users SET password_hash=?, updated_at=? WHERE id=?", [hash, now(), id]);
    }
    logAudit({ userId: user.id, actionType: "USER_EDIT", entityType: "user", entityId: id, beforeJson: before, description: `Usuário ${id} editado` });
    return json({ ok: true });
  }

  return null;
}
