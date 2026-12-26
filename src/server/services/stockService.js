// stockService.js — Movimentações de estoque
import { queryOne, execute, now } from "../db.js";
import { logAudit } from "./auditService.js";

function adjustProductQty(productId, delta) {
  const product = queryOne("SELECT * FROM products WHERE id = ?", [productId]);
  if (!product) throw { status: 404, message: "Produto não encontrado" };
  const prev = product.stock_qty;
  const next = prev + delta;
  execute("UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ?", [next, now(), productId]);
  return { prev, next };
}

export function addStock({ productId, quantity, reason = "Entrada manual", userId = null, notes = null }) {
  const { prev, next } = adjustProductQty(productId, quantity);
  const result = execute(
    "INSERT INTO stock_movements (product_id, type, quantity, previous_qty, new_qty, reason, user_id, notes, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    [productId, "in", quantity, prev, next, reason, userId, notes, now()]
  );
  logAudit({ userId, actionType: "STOCK_IN", entityType: "product", entityId: productId, amount: quantity, description: reason });
  return result.lastInsertRowid;
}

export function consumeStock({ productId, quantity, occupationId = null, occupationProductId = null, userId = null }) {
  const product = queryOne("SELECT * FROM products WHERE id = ?", [productId]);
  if (!product) throw { status: 404, message: "Produto não encontrado" };
  if (product.stock_qty < quantity) throw { status: 400, message: `Estoque insuficiente. Disponível: ${product.stock_qty}` };
  const { prev, next } = adjustProductQty(productId, -quantity);
  execute(
    "INSERT INTO stock_movements (product_id, type, quantity, previous_qty, new_qty, reason, occupation_id, occupation_product_id, user_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    [productId, "out", quantity, prev, next, "Venda", occupationId, occupationProductId, userId, now()]
  );
}

export function returnStock({ productId, quantity, occupationId = null, userId = null, reason = "Devolução" }) {
  const { prev, next } = adjustProductQty(productId, quantity);
  execute(
    "INSERT INTO stock_movements (product_id, type, quantity, previous_qty, new_qty, reason, occupation_id, user_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    [productId, "in", quantity, prev, next, reason, occupationId, userId, now()]
  );
  logAudit({ userId, actionType: "STOCK_RETURN", entityType: "product", entityId: productId, amount: quantity, description: reason });
}

export function adjustStock({ productId, newQty, reason, userId = null, notes = null }) {
  const product = queryOne("SELECT * FROM products WHERE id = ?", [productId]);
  if (!product) throw { status: 404, message: "Produto não encontrado" };
  const prev = product.stock_qty;
  const delta = newQty - prev;
  execute("UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ?", [newQty, now(), productId]);
  execute(
    "INSERT INTO stock_movements (product_id, type, quantity, previous_qty, new_qty, reason, user_id, notes, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    [productId, "adjustment", delta, prev, newQty, reason || "Ajuste", userId, notes, now()]
  );
  logAudit({ userId, actionType: "STOCK_ADJUST", entityType: "product", entityId: productId, beforeJson: { qty: prev }, afterJson: { qty: newQty }, description: reason });
}

export default { addStock, consumeStock, returnStock, adjustStock };
