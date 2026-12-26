// reports.routes.js — Relatórios e fechamento de caixa
import { query, queryOne } from "../db.js";
import { getSessionSummary, getOpenSession, closeSession, openSession } from "../services/sessionService.js";
import { hasPermission } from "../utils/permissions.js";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

export async function handleReports(req, url, user) {
  const path = url.pathname;
  const params = url.searchParams;

  // Helper para formatar o resumo para o frontend admin
  function formatSessionForAdmin(raw) {
    const productsTotal = (raw.products_sold || []).reduce((s, p) => s + (p.total_revenue || 0), 0);
    return {
      session: raw.session,
      summary: {
        total_paid: raw.financial.total_received,
        total_products: productsTotal,
        occupations_finished: raw.rooms.closed.length,
        occupations_canceled: raw.financial.cancel_qty,
        occupations_active: raw.rooms.still_open.length,
        by_method: raw.methods
      }
    };
  }

  // GET /api/reports/session/:id
  const sessMatch = path.match(/^\/api\/reports\/session\/(\d+)$/);
  if (sessMatch && req.method === "GET") {
    try { 
      const raw = getSessionSummary(parseInt(sessMatch[1])); 
      return json(formatSessionForAdmin(raw));
    }
    catch (e) { return json({ error: e.message }, e.status || 500); }
  }

  // GET /api/reports/current-session
  if (path === "/api/reports/current-session" && req.method === "GET") {
    const session = getOpenSession(user.id);
    if (!session) {
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
      const sessions = query("SELECT id FROM sessions WHERE date(opened_at, '-3 hours') = ?", [today]);
      let total_paid = 0, total_products = 0, occupations_finished = 0, occupations_canceled = 0, occupations_active = 0;
      const by_method = {};
      
      for (const s of sessions) {
        try {
          const raw = getSessionSummary(s.id);
          const sum = formatSessionForAdmin(raw).summary;
          total_paid += sum.total_paid;
          total_products += sum.total_products;
          occupations_finished += sum.occupations_finished;
          occupations_canceled += sum.occupations_canceled;
          occupations_active += sum.occupations_active;
          Object.entries(sum.by_method || {}).forEach(([m, v]) => {
            by_method[m] = (by_method[m] || 0) + v;
          });
        } catch (e) {}
      }
      return json({ 
        session: null, 
        general_summary: { 
          user_name: "Geral (Hoje)", 
          opened_at: today + " 00:00:00",
          summary: { total_paid, total_products, occupations_finished, occupations_canceled, occupations_active, by_method }
        }
      });
    }
    return json(formatSessionForAdmin(getSessionSummary(session.id)));
  }

  // GET /api/reports/sessions
  if (path === "/api/reports/sessions" && req.method === "GET") {
    if (user.is_admin !== 1) return json({ error: "Acesso restrito a administradores." }, 403);
    const sessions = query(`
      SELECT s.*, u.name as user_name
      FROM sessions s JOIN users u ON u.id = s.user_id
      ORDER BY s.opened_at DESC LIMIT 50
    `);
    return json(sessions);
  }

  // POST /api/sessions/open
  if (path === "/api/sessions/open" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    if (!b.maid_id) return json({ error: "É obrigatório selecionar uma Camareira para abrir o plantão." }, 400);
    try {
      const session = openSession({ userId: user.id, maidId: parseInt(b.maid_id), openingAmount: parseFloat(b.opening_amount) || 0 });
      return json(session);
    } catch (e) {
      return json({ error: e.message }, 500);
    }
  }

  // POST /api/sessions/close
  if (path === "/api/sessions/close" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    if (b.counted_amount === undefined) return json({ error: "Valor contado no caixa é obrigatório." }, 400);
    try {
      const result = closeSession({ sessionId: b.session_id, userId: user.id, countedAmount: parseFloat(b.counted_amount) || 0, notes: b.notes });
      return json(result);
    } catch (e) {
      return json({ error: e.message }, e.status || 500);
    }
  }

  // POST /api/sessions/force-reset
  if (path === "/api/sessions/force-reset" && req.method === "POST") {
    // Força o fechamento de qualquer sessão aberta do usuário para destravar o sistema
    const db = await import("../db.js");
    db.execute("UPDATE sessions SET status = 'closed', closed_at = ?, notes = ? WHERE user_id = ? AND status = 'open'", [db.now(), "Resgate de Emergência (Forçado pelo Admin)", user.id]);
    return json({ ok: true });
  }

  // Outros relatórios (admin only)
  if (path.startsWith("/api/reports/")) {
    if (user.is_admin !== 1) return json({ error: "Acesso restrito a administradores." }, 403);

    if (path === "/api/reports/sales" && req.method === "GET") {
      const todayBr = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
      const weekAgo = new Date(Date.now() - 7 * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
      const from = params.get("from") || weekAgo;
      const to = params.get("to") || todayBr;
      const payments = query(`
        SELECT p.*, pm.name as method_name, u.name as user_name, r.number as room_number
        FROM payments p
        JOIN payment_methods pm ON pm.id = p.method_id
        JOIN users u ON u.id = p.user_id
        JOIN occupations o ON o.id = p.occupation_id
        JOIN rooms r ON r.id = o.room_id
        WHERE p.status = 'paid' AND date(p.paid_at, '-3 hours') BETWEEN ? AND ?
        ORDER BY p.paid_at DESC
      `, [from, to]);
      const total = payments.reduce((s, p) => s + p.amount, 0);
      return json({ from, to, payments, total });
    }

    if (path === "/api/reports/products" && req.method === "GET") {
      const todayBr = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
      const weekAgo = new Date(Date.now() - 7 * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
      const from = params.get("from") || weekAgo;
      const to = params.get("to") || todayBr;
      return json(query(`
        SELECT p.name, SUM(op.quantity) as total_qty, SUM(op.total_price) as total_revenue
        FROM occupation_products op
        JOIN products p ON p.id = op.product_id
        JOIN occupations o ON o.id = op.occupation_id
        WHERE op.canceled_at IS NULL AND date(op.created_at, '-3 hours') BETWEEN ? AND ?
        GROUP BY p.id ORDER BY total_revenue DESC
      `, [from, to]));
    }

    if (path === "/api/reports/audit" && req.method === "GET") {
      const todayBr = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
      const yesterdayBr = new Date(Date.now() - 86400000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
      const from = params.get("from") || yesterdayBr;
      const to = params.get("to") || todayBr;
      const type = params.get("type") || null;
      const search = params.get("search") || null;
      
      let sql = `SELECT al.*, u.name as user_name FROM audit_logs al LEFT JOIN users u ON u.id = al.user_id WHERE al.timestamp >= ? AND al.timestamp <= ?`;
      const args = [from + " 00:00:00", to + " 23:59:59"];
      
      if (type) { sql += " AND al.action_type = ?"; args.push(type); }
      if (search) { sql += " AND (al.description LIKE ? OR u.name LIKE ?)"; args.push(`%${search}%`, `%${search}%`); }
      
      sql += " ORDER BY al.timestamp DESC LIMIT 500";
      return json(query(sql, args));
    }

    if (path === "/api/reports/stock" && req.method === "GET") {
      return json(query(`
        SELECT p.id, p.name, p.stock_qty, p.min_stock, p.unit, pc.name as category_name,
               CASE WHEN p.stock_qty <= p.min_stock THEN 1 ELSE 0 END as low_stock
        FROM products p LEFT JOIN product_categories pc ON pc.id = p.category_id
        WHERE p.active = 1 AND p.deleted_at IS NULL ORDER BY low_stock DESC, p.name
      `));
    }

    if (path === "/api/reports/daily" && req.method === "GET") {
      const date = params.get("date") || new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
      const sessions = query("SELECT id FROM sessions WHERE date(opened_at, '-3 hours') = ?", [date]);
      
      let total = 0;
      let sessions_count = sessions.length;
      const byMethod = {};

      for (const s of sessions) {
        try {
          const raw = getSessionSummary(s.id);
          total += raw.financial.total_received;
          Object.entries(raw.methods).forEach(([m, v]) => {
            byMethod[m] = (byMethod[m] || 0) + v;
          });
        } catch (e) {}
      }
      return json({ date, total, sessions_count, byMethod });
    }

    if (path === "/api/reports/detailed" && req.method === "GET") {
      const todayBr = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
      const from = params.get("from") || todayBr;
      const to = params.get("to") || todayBr;
      
      // Busca sessões do período considerando fuso horário
      const sessions = query(`
        SELECT s.*, u.username, m.name as maid_name 
        FROM sessions s 
        JOIN users u ON u.id = s.user_id 
        LEFT JOIN maids m ON m.id = s.maid_id
        WHERE date(s.opened_at, '-3 hours') BETWEEN ? AND ?
        ORDER BY s.opened_at ASC
      `, [from, to]);

      // Busca todas as ocupações do período considerando fuso horário
      const occupations = query(`
        SELECT o.id, o.started_at, o.ended_at, o.status, o.total_amount_snapshot, r.number as room_number, 
               u.username as opened_by, m.name as maid_name, s.id as session_id
        FROM occupations o
        JOIN rooms r ON r.id = o.room_id
        JOIN sessions s ON s.id = o.session_id
        JOIN users u ON u.id = s.user_id
        LEFT JOIN maids m ON m.id = s.maid_id
        WHERE date(o.started_at, '-3 hours') BETWEEN ? AND ?
        ORDER BY o.started_at ASC
      `, [from, to]);

      // Busca todos os produtos consumidos no período considerando fuso horário
      const products = query(`
        SELECT op.id, op.quantity, op.total_price, op.created_at, p.name as product_name, r.number as room_number, o.id as occupation_id
        FROM occupation_products op
        JOIN products p ON p.id = op.product_id
        JOIN occupations o ON o.id = op.occupation_id
        JOIN rooms r ON r.id = o.room_id
        WHERE op.canceled_at IS NULL AND date(op.created_at, '-3 hours') BETWEEN ? AND ?
        ORDER BY op.created_at ASC
      `, [from, to]);

      return json({
        from, to,
        sessions,
        occupations,
        products
      });
    }
  }

  return null;
}
