// occupations.routes.js — Rotas de ocupação com pagamento que fecha quarto
import { query, queryOne, execute, now } from "../db.js";
import { logAudit } from "../services/auditService.js";
import { calculateRoomCharge } from "../services/billingService.js";
import { consumeStock, returnStock } from "../services/stockService.js";
import { diffMinutes } from "../utils/date.js";
import { hasPermission, requireAdminRole } from "../utils/permissions.js";
import { round2 } from "../utils/money.js";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

export async function handleOccupations(req, url, user) {
  const path = url.pathname;

  // GET /api/occupations/:id
  const baseMatch = path.match(/^\/api\/occupations\/(\d+)$/);
  if (baseMatch && req.method === "GET") {
    const id = parseInt(baseMatch[1]);
    const occ = queryOne(`
      SELECT o.*, r.number as room_number, r.name as room_name,
             u.name as user_name, rt.name as room_type_name
      FROM occupations o
      JOIN rooms r ON r.id = o.room_id
      JOIN users u ON u.id = o.user_id
      LEFT JOIN room_types rt ON rt.id = r.room_type_id
      WHERE o.id = ?`, [id]);
    if (!occ) return json({ error: "Ocupação não encontrada" }, 404);
    return json(occ);
  }

  // GET /api/occupations/:id/calculate
  const calcMatch = path.match(/^\/api\/occupations\/(\d+)\/calculate$/);
  if (calcMatch && req.method === "GET") {
    const forceMin = url.searchParams.get("forceMinCharge") === "true";
    try { return json(calculateRoomCharge(parseInt(calcMatch[1]), { forceMinCharge: forceMin })); }
    catch (e) { return json({ error: e.message }, e.status || 500); }
  }

  // POST /api/occupations/:id/add-product
  const addProdMatch = path.match(/^\/api\/occupations\/(\d+)\/add-product$/);
  if (addProdMatch && req.method === "POST") {
    const occId = parseInt(addProdMatch[1]);
    const occ = queryOne("SELECT * FROM occupations WHERE id = ? AND status = 'active'", [occId]);
    if (!occ) return json({ error: "Ocupação não encontrada ou inativa" }, 404);
    const b = await req.json();
    const product = queryOne("SELECT * FROM products WHERE id = ? AND active = 1", [b.product_id]);
    if (!product) return json({ error: "Produto não encontrado" }, 404);
    const qty = parseFloat(b.quantity) || 1;
    const total = round2(qty * product.sale_price);
    consumeStock({ productId: product.id, quantity: qty, occupationId: occId, userId: user.id });
    const result = execute(
      "INSERT INTO occupation_products (occupation_id, product_id, quantity, unit_price, unit_cost, total_price, added_by, created_at) VALUES (?,?,?,?,?,?,?,?)",
      [occId, product.id, qty, product.sale_price, product.cost_price, total, user.id, now()]
    );
    logAudit({ userId: user.id, actionType: "PRODUCT_ADD", entityType: "occupation_product", entityId: result.lastInsertRowid,
      roomId: occ.room_id, occupationId: occId, amount: total, description: `${qty}x ${product.name} — R$ ${total.toFixed(2)}` });
    return json({ ok: true, occupation_product_id: result.lastInsertRowid, total });
  }

  // POST /api/occupations/:id/remove-product (receptionist only)
  const remProdMatch = path.match(/^\/api\/occupations\/(\d+)\/remove-product$/);
  if (remProdMatch && req.method === "POST") {
    if (user.is_admin === 1) return json({ error: "Administradores não podem operar a recepção." }, 403);
    const occId = parseInt(remProdMatch[1]);
    const b = await req.json();
    const op = queryOne("SELECT * FROM occupation_products WHERE id = ? AND occupation_id = ? AND canceled_at IS NULL", [b.occupation_product_id, occId]);
    if (!op) return json({ error: "Item não encontrado" }, 404);
    execute("UPDATE occupation_products SET canceled_at = ?, canceled_by = ?, cancel_reason = ? WHERE id = ?",
      [now(), user.id, b.reason || "Cancelamento", op.id]);
    returnStock({ productId: op.product_id, quantity: op.quantity, occupationId: occId, userId: user.id });
    logAudit({ userId: user.id, actionType: "PRODUCT_REMOVE", entityType: "occupation_product", entityId: op.id,
      occupationId: occId, amount: op.total_price, description: `Produto removido: ${op.id}` });
    return json({ ok: true });
  }

  // POST /api/occupations/:id/apply-overnight (receptionist only)
  const overnightMatch = path.match(/^\/api\/occupations\/(\d+)\/apply-overnight$/);
  if (overnightMatch && req.method === "POST") {
    if (user.is_admin === 1) return json({ error: "Administradores não podem operar a recepção." }, 403);
    const occId = parseInt(overnightMatch[1]);
    const occ = queryOne("SELECT * FROM occupations WHERE id = ? AND status = 'active'", [occId]);
    if (!occ) return json({ error: "Ocupação inativa" }, 404);
    if (occ.overnight_applied) return json({ error: "Pernoite já aplicada" }, 400);
    execute("UPDATE occupations SET overnight_applied=1, overnight_applied_at=?, overnight_applied_by=?, updated_at=? WHERE id=?",
      [now(), user.id, now(), occId]);
    logAudit({ userId: user.id, actionType: "OVERNIGHT_APPLY", entityType: "occupation", entityId: occId,
      roomId: occ.room_id, occupationId: occId, description: "Pernoite aplicada" });
    return json({ ok: true });
  }

  // POST /api/occupations/:id/payment — PAGA E FECHA SE QUITADO (receptionist only)
  const payMatch = path.match(/^\/api\/occupations\/(\d+)\/payment$/);
  if (payMatch && req.method === "POST") {
    if (user.is_admin === 1) return json({ error: "Administradores não podem operar a recepção." }, 403);
    const occId = parseInt(payMatch[1]);
    const occ = queryOne("SELECT * FROM occupations WHERE id = ? AND status = 'active'", [occId]);
    if (!occ) return json({ error: "Ocupação inativa" }, 404);
    
    // IMPORTANTE: O pagamento deve ser registrado na sessão ATUAL do usuário que está recebendo
    const session = queryOne("SELECT * FROM sessions WHERE user_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1", [user.id]);
    if (!session) return json({ error: "Você precisa abrir o caixa para receber pagamentos." }, 400);

    const b = await req.json();
    const amount = round2(parseFloat(b.amount) || 0);
    const received = round2(parseFloat(b.received_amount) || amount);
    const change = round2(Math.max(0, received - amount));
    const payResult = execute(
      "INSERT INTO payments (occupation_id, session_id, user_id, method_id, amount, received_amount, change_amount, status, notes, paid_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      [occId, session.id, user.id, b.method_id, amount, received, change, "paid", null, now(), now(), now()]
    );
    logAudit({ userId: user.id, sessionId: session.id, actionType: "PAYMENT", entityType: "payment",
      entityId: payResult.lastInsertRowid, roomId: occ.room_id, occupationId: occId, amount,
      description: `Pgto R$ ${amount.toFixed(2)} — ${b.method_name || ""}` });

    // Verificar se o total foi quitado (forçando mínimo de 1h se houver pagamento)
    const charge = calculateRoomCharge(occId, { forceMinCharge: true });
    let closed = false;
    if (charge.remaining_amount <= 0) {
      // Fechar quarto automaticamente e gerar o snapshot de histórico
      const endedAt = now();
      const occWithData = queryOne(`
        SELECT o.*, r.number as room_number, r.name as room_name, u.name as user_name 
        FROM occupations o
        JOIN rooms r ON r.id = o.room_id
        JOIN users u ON u.id = o.user_id
        WHERE o.id = ?`, [occId]);

      const historySnapshot = {
        room_number: occWithData.room_number,
        room_name: occWithData.room_name,
        started_at: occWithData.started_at,
        ended_at: endedAt,
        time_minutes: charge.time_minutes,
        calculation_details: charge.calculation_details,
        products: charge.products.map(p => ({
          product_id: p.product_id,
          name: p.product_name,
          quantity: p.quantity,
          unit_price: p.unit_price,
          total_price: p.total_price
        })),
        payments: charge.payments.map(p => ({
          method_name: p.method_name,
          amount: p.amount,
          change_amount: p.change_amount
        })),
        base_amount: charge.base_amount,
        surcharge_amount: charge.surcharge_amount,
        overnight_amount: charge.overnight_amount,
        products_amount: charge.products_amount,
        total_amount: charge.total_amount,
        paid_amount: charge.paid_amount,
        user_name: occWithData.user_name
      };

      execute("UPDATE occupations SET status='finished', ended_at=?, total_amount_snapshot=?, history_snapshot_json=?, updated_at=? WHERE id=?",
        [endedAt, charge.total_amount, JSON.stringify(historySnapshot), endedAt, occId]);
      execute("UPDATE rooms SET status='available', updated_at=?, version=version+1 WHERE id=?", [now(), occ.room_id]);
      execute("INSERT INTO room_status_history (room_id, previous_status, new_status, changed_by, changed_at) VALUES (?,?,?,?,?)",
        [occ.room_id, "occupied", "available", user.id, now()]);
      logAudit({ userId: user.id, sessionId: session.id, actionType: "ROOM_CLOSE", entityType: "occupation",
        entityId: occId, roomId: occ.room_id, occupationId: occId, amount: charge.total_amount,
        description: "Quarto fechado por pagamento" });
      closed = true;
    }
    return json({ ok: true, payment_id: payResult.lastInsertRowid, change_amount: change, closed, remaining: charge.remaining_amount });
  }

  // POST /api/occupations/:id/cancel
  const cancelMatch = path.match(/^\/api\/occupations\/(\d+)\/cancel$/);
  if (cancelMatch && req.method === "POST") {
    if (user.is_admin === 1) return json({ error: "Administradores não podem operar a recepção." }, 403);
    const occId = parseInt(cancelMatch[1]);
    const occ = queryOne("SELECT * FROM occupations WHERE id = ? AND status = 'active'", [occId]);
    if (!occ) return json({ error: "Ocupação não encontrada" }, 404);
    const b = await req.json();
    if (!b.reason?.trim()) return json({ error: "Motivo obrigatório para cancelamento" }, 400);

    const elapsed = diffMinutes(occ.started_at);
    
    // Devolver produtos
    const prods = query("SELECT * FROM occupation_products WHERE occupation_id = ? AND canceled_at IS NULL", [occId]);
    for (const p of prods) returnStock({ productId: p.product_id, quantity: p.quantity, occupationId: occId, userId: user.id, reason: "Cancelamento" });

    // Cancelar pagamentos
    execute("UPDATE payments SET status='canceled', canceled_at=?, canceled_by=? WHERE occupation_id=? AND status='paid'", [now(), user.id, occId]);
    execute("UPDATE occupations SET status='canceled', canceled_at=?, canceled_by=?, cancel_reason=?, ended_at=?, updated_at=? WHERE id=?",
      [now(), user.id, b.reason.trim(), now(), now(), occId]);
    execute("UPDATE rooms SET status='available', updated_at=?, version=version+1 WHERE id=?", [now(), occ.room_id]);
    execute("INSERT INTO room_status_history (room_id, previous_status, new_status, changed_by, changed_at) VALUES (?,?,?,?,?)",
      [occ.room_id, "occupied", "available", user.id, now()]);

    const room = queryOne("SELECT number FROM rooms WHERE id = ?", [occ.room_id]);
    logAudit({ userId: user.id, actionType: "ROOM_CANCEL", entityType: "occupation", entityId: occId,
      roomId: occ.room_id, occupationId: occId,
      description: `Cancelado qto ${room?.number} após ${elapsed}min: ${b.reason.trim()}` });
    return json({ ok: true });
  }

  return null;
}
