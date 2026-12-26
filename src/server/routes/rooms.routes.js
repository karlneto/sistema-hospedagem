// rooms.routes.js — CRUD e operações de quartos
import { query, queryOne, execute, now } from "../db.js";
import { getAuthUser, hasPermission } from "../utils/permissions.js";
import { logAudit } from "../services/auditService.js";
import { getOpenSession, openSession } from "../services/sessionService.js";
import { getEffectiveTariff } from "../services/billingService.js";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

export async function handleRooms(req, url, user) {
  const path = url.pathname;
  const parts = path.split("/").filter(Boolean); // ['api','rooms',...]

  // GET /api/rooms
  if (path === "/api/rooms" && req.method === "GET") {
    const rooms = query(`
      SELECT r.*, rt.name as type_name,
        (SELECT id FROM occupations WHERE room_id = r.id AND status = 'active' LIMIT 1) as active_occupation_id,
        (SELECT started_at FROM occupations WHERE room_id = r.id AND status = 'active' LIMIT 1) as occupation_started_at
      FROM rooms r
      LEFT JOIN room_types rt ON rt.id = r.room_type_id
      WHERE r.active = 1 AND r.deleted_at IS NULL
      ORDER BY r.number
    `);
    return json(rooms);
  }

  // GET /api/rooms/types
  if (path === "/api/rooms/types" && req.method === "GET") {
    return json(query("SELECT * FROM room_types WHERE active = 1 ORDER BY name"));
  }

  // POST /api/rooms (admin only)
  if (path === "/api/rooms" && req.method === "POST") {
    if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
    const b = await req.json();
    const result = execute(
      `INSERT INTO rooms (number, name, room_type_id, base_price, overnight_price, surcharge_price, grace_minutes, surcharge_after_minutes, surcharge_interval_minutes, overnight_duration_minutes, status, active, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [b.number, b.name || null, b.room_type_id || null, b.base_price, b.overnight_price, b.surcharge_price, b.grace_minutes, b.surcharge_after_minutes, b.surcharge_interval_minutes, b.overnight_duration_minutes, "available", 1, now(), now()]
    );
    logAudit({ userId: user.id, actionType: "ROOM_CREATE", entityType: "room", entityId: result.lastInsertRowid, description: `Quarto ${b.number} criado` });
    return json(queryOne("SELECT * FROM rooms WHERE id = ?", [result.lastInsertRowid]), 201);
  }

  // PUT /api/rooms/:id (admin only)
  const editMatch = path.match(/^\/api\/rooms\/(\d+)$/);
  if (editMatch && req.method === "PUT") {
    if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
    const id = parseInt(editMatch[1]);
    const before = queryOne("SELECT * FROM rooms WHERE id = ?", [id]);
    const b = await req.json();
    execute(
      `UPDATE rooms SET number=?, name=?, room_type_id=?, base_price=?, overnight_price=?, surcharge_price=?, grace_minutes=?, surcharge_after_minutes=?, surcharge_interval_minutes=?, overnight_duration_minutes=?, active=?, updated_at=?, version=version+1
       WHERE id=?`,
      [b.number, b.name || null, b.room_type_id || null, b.base_price, b.overnight_price, b.surcharge_price, b.grace_minutes, b.surcharge_after_minutes, b.surcharge_interval_minutes, b.overnight_duration_minutes, b.active ?? 1, now(), id]
    );
    logAudit({ userId: user.id, actionType: "ROOM_EDIT", entityType: "room", entityId: id, beforeJson: before, afterJson: b, description: `Quarto ${b.number} editado` });
    return json(queryOne("SELECT * FROM rooms WHERE id = ?", [id]));
  }

  // GET /api/rooms/:id/current
  const currentMatch = path.match(/^\/api\/rooms\/(\d+)\/current$/);
  if (currentMatch && req.method === "GET") {
    const id = parseInt(currentMatch[1]);
    const room = queryOne("SELECT r.*, rt.name as type_name FROM rooms r LEFT JOIN room_types rt ON rt.id = r.room_type_id WHERE r.id = ?", [id]);
    if (!room) return json({ error: "Quarto não encontrado" }, 404);
    const occ = queryOne("SELECT * FROM occupations WHERE room_id = ? AND status = 'active' LIMIT 1", [id]);
    return json({ room, occupation: occ });
  }

  // POST /api/rooms/:id/open (receptionist or admin)
  const openMatch = path.match(/^\/api\/rooms\/(\d+)\/open$/);
  if (openMatch && req.method === "POST") {
    // Permitir admins operarem se necessário
    
    const id = parseInt(openMatch[1]);
    const room = queryOne("SELECT * FROM rooms WHERE id = ? AND active = 1", [id]);
    if (!room) return json({ error: "Quarto não encontrado" }, 404);
    if (room.status !== "available") return json({ error: `Quarto não disponível (status: ${room.status})` }, 400);

    const session = getOpenSession(user.id);
    if (!session) return json({ error: "Sessão de caixa fechada. Abra o caixa antes de iniciar ocupações." }, 403);

    const result = execute(
      `INSERT INTO occupations (room_id, user_id, session_id, started_at, status, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?)`,
      [id, user.id, session.id, now(), "active", now(), now()]
    );
    const occId = result.lastInsertRowid;

    execute("UPDATE rooms SET status = 'occupied', updated_at = ?, version = version+1 WHERE id = ?", [now(), id]);
    execute("INSERT INTO room_status_history (room_id, previous_status, new_status, changed_by, changed_at) VALUES (?,?,?,?,?)",
      [id, "available", "occupied", user.id, now()]);

    logAudit({ userId: user.id, sessionId: session.id, actionType: "ROOM_OPEN", entityType: "occupation", entityId: occId, roomId: id, description: `Quarto ${room.number} aberto` });

    return json(queryOne("SELECT * FROM occupations WHERE id = ?", [occId]), 201);
  }

  return null;
}

function changeRoomStatus(roomId, newStatus, user) {
  const room = queryOne("SELECT * FROM rooms WHERE id = ?", [roomId]);
  if (!room) return new Response(JSON.stringify({ error: "Quarto não encontrado" }), { status: 404, headers: { "Content-Type": "application/json" } });
  const prev = room.status;
  execute("UPDATE rooms SET status = ?, updated_at = ?, version = version+1, sync_status='pending' WHERE id = ?", [newStatus, now(), roomId]);
  execute("INSERT INTO room_status_history (room_id, previous_status, new_status, changed_by, changed_at) VALUES (?,?,?,?,?)",
    [roomId, prev, newStatus, user.id, now()]);
  logAudit({ userId: user.id, actionType: "ROOM_STATUS", entityType: "room", entityId: roomId, roomId, description: `${prev} → ${newStatus}` });
  return new Response(JSON.stringify({ ok: true, status: newStatus }), { headers: { "Content-Type": "application/json" } });
}
