// history.routes.js — Rotas para consulta do histórico de ocupações finalizadas
import { query, queryOne } from "../db.js";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

export async function handleHistory(req, url, user) {
  const path = url.pathname;

  // GET /api/history/occupations
  if (path === "/api/history/occupations" && req.method === "GET") {
    const limit = parseInt(url.searchParams.get("limit")) || 50;
    const history = query(`
      SELECT o.id, o.room_id, r.number as room_number, r.name as room_name,
             o.started_at, o.ended_at, o.total_amount_snapshot, o.history_snapshot_json,
             u.name as user_name
      FROM occupations o
      JOIN rooms r ON r.id = o.room_id
      JOIN users u ON u.id = o.user_id
      WHERE o.status = 'finished'
      ORDER BY o.ended_at DESC
      LIMIT ?
    `, [limit]);

    return json(history);
  }

  // GET /api/history/occupations/:id
  const matchId = path.match(/^\/api\/history\/occupations\/(\d+)$/);
  if (matchId && req.method === "GET") {
    const occId = parseInt(matchId[1]);
    const history = queryOne(`
      SELECT o.id, o.room_id, r.number as room_number, o.started_at, o.ended_at, 
             o.history_snapshot_json
      FROM occupations o
      JOIN rooms r ON r.id = o.room_id
      WHERE o.id = ? AND o.status = 'finished'
    `, [occId]);

    if (!history) return json({ error: "Histórico não encontrado" }, 404);
    return json(history);
  }

  return null;
}
