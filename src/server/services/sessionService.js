// sessionService.js — Controle de turno/caixa por usuário
import { query, queryOne, execute, now } from "../db.js";
import { logAudit } from "./auditService.js";
import { round2 } from "../utils/money.js";

export function getOpenSession(userId) {
  return queryOne("SELECT * FROM sessions WHERE user_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1", [userId]);
}

export function openSession({ userId, maidId, openingAmount = 0 }) {
  const existing = getOpenSession(userId);
  if (existing) return existing;
  const result = execute(
    "INSERT INTO sessions (user_id, maid_id, opened_at, opening_amount, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?)",
    [userId, maidId || null, now(), openingAmount, "open", now(), now()]
  );
  const sessionId = result.lastInsertRowid;
  logAudit({ userId, sessionId, actionType: "SESSION_OPEN", entityType: "session", entityId: sessionId, description: `Sessão aberta com Camareira ID ${maidId}` });
  return queryOne("SELECT * FROM sessions WHERE id = ?", [sessionId]);
}

export function closeSession({ sessionId, userId, countedAmount = 0, notes = null }) {
  const session = queryOne("SELECT * FROM sessions WHERE id = ? AND status = 'open'", [sessionId]);
  if (!session) throw { status: 404, message: "Sessão não encontrada ou já fechada" };
  
  const user = queryOne("SELECT is_admin FROM users WHERE id = ?", [userId]);
  if (session.user_id !== userId && user?.is_admin !== 1) {
    throw { status: 403, message: "Sem permissão para fechar sessão de outro usuário" };
  }

  // Calcular saldo final esperado no momento do fechamento
  const payments = query("SELECT amount, change_amount FROM payments p JOIN payment_methods pm ON pm.id = p.method_id WHERE p.session_id = ? AND p.status = 'paid' AND pm.type = 'cash'", [sessionId]);
  const totalCash = payments.reduce((s, p) => s + p.amount, 0);
  const expectedBalance = round2(session.opening_amount + totalCash);

  execute("UPDATE sessions SET status = 'closed', closed_at = ?, closing_amount = ?, counted_amount = ?, notes = ?, updated_at = ? WHERE id = ?",
    [now(), expectedBalance, countedAmount, notes, now(), sessionId]);
  
  logAudit({ userId, sessionId, actionType: "SESSION_CLOSE", entityType: "session", entityId: sessionId, description: `Sessão fechada. Esperado: ${expectedBalance}, Contado: ${countedAmount}` });
  return queryOne("SELECT * FROM sessions WHERE id = ?", [sessionId]);
}

export function getSessionSummary(sessionId) {
  const session = queryOne(
    `SELECT s.*, u.username as user_name, u.username, m.name as maid_name 
     FROM sessions s 
     JOIN users u ON u.id = s.user_id 
     LEFT JOIN maids m ON m.id = s.maid_id
     WHERE s.id = ?`,
    [sessionId]
  );
  if (!session) throw { status: 404, message: "Sessão não encontrada" };

  const endTimestamp = session.closed_at || now();

  // Pagamentos
  const payments = query(
    `SELECT p.*, pm.name as method_name, pm.type as method_type
     FROM payments p
     JOIN payment_methods pm ON pm.id = p.method_id
     WHERE p.session_id = ? AND p.status = 'paid'`,
    [sessionId]
  );

  const totals = { cash: 0, pix: 0, debit: 0, credit: 0, total: 0, change: 0, count: payments.length };
  const byMethod = {};
  for (const p of payments) {
    totals.total = round2(totals.total + p.amount);
    totals.change = round2(totals.change + (p.change_amount || 0));
    if (p.method_type === 'cash') totals.cash = round2(totals.cash + p.amount);
    else if (p.method_type === 'pix') totals.pix = round2(totals.pix + p.amount);
    else if (p.method_type === 'debit') totals.debit = round2(totals.debit + p.amount);
    else if (p.method_type === 'credit') totals.credit = round2(totals.credit + p.amount);

    byMethod[p.method_name] = round2((byMethod[p.method_name] || 0) + p.amount);
  }

  // Cancelamentos
  const cancellations = query("SELECT COUNT(*) as qty, SUM(total_amount_snapshot) as val FROM occupations WHERE session_id = ? AND status = 'canceled'", [sessionId])[0];

  // Controle de Quartos
  const openAtStart = query(`SELECT o.id, r.number FROM occupations o JOIN rooms r ON r.id = o.room_id WHERE o.started_at < ? AND (o.ended_at IS NULL OR o.ended_at > ?)`, [session.opened_at, session.opened_at]);
  const openedDuring = query(`SELECT o.id, r.number FROM occupations o JOIN rooms r ON r.id = o.room_id WHERE o.session_id = ?`, [sessionId]);
  const stillOpen = query(`SELECT o.id, r.number FROM occupations o JOIN rooms r ON r.id = o.room_id WHERE o.status = 'active' AND o.started_at <= ?`, [endTimestamp]);

  // Produtos Vendidos na Sessão
  const productsSold = query(`
    SELECT p.name, SUM(op.quantity) as total_qty, SUM(op.total_price) as total_revenue
    FROM occupation_products op
    JOIN products p ON p.id = op.product_id
    JOIN occupations o ON o.id = op.occupation_id
    WHERE o.session_id = ? AND op.canceled_at IS NULL
    GROUP BY p.id ORDER BY total_revenue DESC
  `, [sessionId]);

  return {
    session,
    financial: {
      opening_amount: session.opening_amount,
      cash_received: totals.cash,
      pix_received: totals.pix,
      debit_received: totals.debit,
      credit_received: totals.credit,
      change_given: totals.change,
      total_received: totals.total,
      expected_balance: round2(session.opening_amount + totals.cash),
      counted_amount: session.counted_amount,
      difference: round2((session.counted_amount || 0) - (session.opening_amount + totals.cash)),
      sales_qty: totals.count,
      cancel_qty: cancellations.qty || 0,
      cancel_val: cancellations.val || 0
    },
    methods: byMethod,
    products_sold: productsSold,
    rooms: {
      at_start: openAtStart,
      opened: openedDuring,
      closed: query(`SELECT o.id, r.number, o.started_at, o.ended_at, o.total_amount_snapshot FROM occupations o JOIN rooms r ON r.id = o.room_id WHERE o.session_id = ? AND o.status = 'finished'`, [sessionId]),
      still_open: stillOpen,
      canceled: query(`SELECT o.id, r.number, o.started_at, o.canceled_at, o.cancel_reason FROM occupations o JOIN rooms r ON r.id = o.room_id WHERE o.session_id = ? AND o.status = 'canceled'`, [sessionId])
    }
  };
}

export default { getOpenSession, openSession, closeSession, getSessionSummary };
