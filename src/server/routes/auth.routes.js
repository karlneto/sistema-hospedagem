// auth.routes.js — Login, logout, sessão
import { queryOne, execute, now } from "../db.js";
import { logAudit } from "../services/auditService.js";
import { openSession } from "../services/sessionService.js";

function generateToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(16).padStart(2, "0")).join("");
}

export async function handleAuth(req, url) {
  const path = url.pathname;

  // POST /api/login
  if (path === "/api/login" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const { username, password } = body;
    if (!username || !password) return json({ error: "Usuário e senha obrigatórios" }, 400);

    const user = queryOne("SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND active = 1 AND deleted_at IS NULL", [username]);
    if (!user) return json({ error: "Usuário ou senha inválidos" }, 401);

    const valid = await Bun.password.verify(password, user.password_hash);
    if (!valid) return json({ error: "Usuário ou senha inválidos" }, 401);

    // Invalidar tokens anteriores
    execute("UPDATE auth_tokens SET invalidated = 1 WHERE user_id = ?", [user.id]);

    const token = generateToken();
    const expires = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(); // 12h
    execute("INSERT INTO auth_tokens (user_id, token, created_at, expires_at) VALUES (?,?,?,?)",
      [user.id, token, now(), expires]);

    logAudit({ userId: user.id, actionType: "LOGIN", entityType: "user", entityId: user.id, description: `Login: ${user.username}` });

    const { password_hash, ...safeUser } = user;
    return json({ token, user: safeUser });
  }

  // POST /api/logout
  if (path === "/api/logout" && req.method === "POST") {
    const token = (req.headers.get("Authorization") || "").replace("Bearer ", "").trim();
    if (token) {
      const tokenRow = queryOne("SELECT * FROM auth_tokens WHERE token = ?", [token]);
      if (tokenRow) {
        execute("UPDATE auth_tokens SET invalidated = 1 WHERE token = ?", [token]);
        logAudit({ userId: tokenRow.user_id, actionType: "LOGOUT", entityType: "user", entityId: tokenRow.user_id, description: "Logout" });
      }
    }
    return json({ ok: true });
  }

  // GET /api/me
  if (path === "/api/me" && req.method === "GET") {
    const token = (req.headers.get("Authorization") || "").replace("Bearer ", "").trim();
    if (!token) return json({ error: "Não autenticado" }, 401);
    const tokenRow = queryOne("SELECT * FROM auth_tokens WHERE token = ? AND invalidated = 0 AND expires_at > datetime('now')", [token]);
    if (!tokenRow) return json({ error: "Token inválido ou expirado" }, 401);
    const user = queryOne("SELECT * FROM users WHERE id = ? AND active = 1", [tokenRow.user_id]);
    if (!user) return json({ error: "Usuário não encontrado" }, 401);
    const { password_hash, ...safeUser } = user;
    return json({ user: safeUser });
  }

  return null;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
