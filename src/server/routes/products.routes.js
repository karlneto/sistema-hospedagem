// products.routes.js — CRUD admin-only + consulta de produtos para recepção
import { query, queryOne, execute, now } from "../db.js";
import { logAudit } from "../services/auditService.js";
import { adjustStock, addStock } from "../services/stockService.js";
import { requireAdminRole } from "../utils/permissions.js";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

export async function handleProducts(req, url, user) {
  const path = url.pathname;

  // GET /api/products — recepção pode consultar para adicionar ao quarto
  if (path === "/api/products" && req.method === "GET") {
    return json(query(`
      SELECT p.*, pc.name as category_name
      FROM products p LEFT JOIN product_categories pc ON pc.id = p.category_id
      WHERE p.active = 1 AND p.deleted_at IS NULL ORDER BY p.name
    `));
  }

  // GET /api/products/categories
  if (path === "/api/products/categories" && req.method === "GET") {
    return json(query("SELECT * FROM product_categories WHERE active = 1 ORDER BY name"));
  }

  // ── Categorias de Produtos ──────────────────────────────────
  // POST /api/products/categories (admin)
  if (path === "/api/products/categories" && req.method === "POST") {
    if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
    const b = await req.json();
    const result = execute("INSERT INTO product_categories (name, active, created_at, updated_at) VALUES (?,?,?,?)", [b.name, 1, now(), now()]);
    return json(queryOne("SELECT * FROM product_categories WHERE id = ?", [result.lastInsertRowid]), 201);
  }

  // PUT /api/products/categories/:id (admin)
  const catEditMatch = path.match(/^\/api\/products\/categories\/(\d+)$/);
  if (catEditMatch && req.method === "PUT") {
    if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
    const id = parseInt(catEditMatch[1]);
    const b = await req.json();
    execute("UPDATE product_categories SET name=?, active=?, updated_at=? WHERE id=?", [b.name, b.active ?? 1, now(), id]);
    return json(queryOne("SELECT * FROM product_categories WHERE id = ?", [id]));
  }

  // ── Admin-only abaixo ────────────────────────────────────────
  // GET /api/products/all
  if (path === "/api/products/all" && req.method === "GET") {
    if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
    return json(query(`
      SELECT p.*, pc.name as category_name FROM products p
      LEFT JOIN product_categories pc ON pc.id = p.category_id
      WHERE p.deleted_at IS NULL ORDER BY p.active DESC, p.name
    `));
  }

  // POST /api/products
  if (path === "/api/products" && req.method === "POST") {
    if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
    const b = await req.json();
    const result = execute(
      `INSERT INTO products (name, category_id, sku, sale_price, cost_price, stock_qty, min_stock, unit, active, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [b.name, b.category_id || null, b.sku || null, b.sale_price || 0, b.cost_price || 0,
       b.stock_qty || 0, b.min_stock || 0, b.unit || "un", 1, now(), now()]
    );
    logAudit({ userId: user.id, actionType: "PRODUCT_CREATE", entityType: "product", entityId: result.lastInsertRowid, description: `Produto criado: ${b.name}` });
    return json(queryOne("SELECT * FROM products WHERE id = ?", [result.lastInsertRowid]), 201);
  }

  // PUT /api/products/:id
  const editMatch = path.match(/^\/api\/products\/(\d+)$/);
  if (editMatch && req.method === "PUT") {
    if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
    const id = parseInt(editMatch[1]);
    const before = queryOne("SELECT * FROM products WHERE id = ?", [id]);
    const b = await req.json();
    execute(
      `UPDATE products SET name=?, category_id=?, sku=?, sale_price=?, cost_price=?, min_stock=?, unit=?, active=?, updated_at=?, version=version+1 WHERE id=?`,
      [b.name, b.category_id || null, b.sku || null, b.sale_price || 0, b.cost_price || 0,
       b.min_stock || 0, b.unit || "un", b.active ?? 1, now(), id]
    );
    logAudit({ userId: user.id, actionType: "PRODUCT_EDIT", entityType: "product", entityId: id, beforeJson: before, afterJson: b, description: `Produto editado: ${b.name}` });
    return json(queryOne("SELECT * FROM products WHERE id = ?", [id]));
  }

  // POST /api/products/:id/stock-adjustment
  const stockMatch = path.match(/^\/api\/products\/(\d+)\/stock-adjustment$/);
  if (stockMatch && req.method === "POST") {
    if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
    const id = parseInt(stockMatch[1]);
    const b = await req.json();
    if (b.type === "add") addStock({ productId: id, quantity: parseFloat(b.quantity), reason: b.reason, userId: user.id });
    else adjustStock({ productId: id, newQty: parseFloat(b.new_qty), reason: b.reason, userId: user.id });
    return json(queryOne("SELECT * FROM products WHERE id = ?", [id]));
  }

  // GET /api/products/:id/stock-history
  const histMatch = path.match(/^\/api\/products\/(\d+)\/stock-history$/);
  if (histMatch && req.method === "GET") {
    if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
    return json(query(
      "SELECT sm.*, u.name as user_name FROM stock_movements sm LEFT JOIN users u ON u.id = sm.user_id WHERE sm.product_id = ? ORDER BY sm.created_at DESC LIMIT 100",
      [parseInt(histMatch[1])]
    ));
  }

  // GET /api/products/stock-movements (geral, admin)
  if (path === "/api/products/stock-movements" && req.method === "GET") {
    if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
    return json(query(`
      SELECT sm.*, p.name as product_name, u.name as user_name
      FROM stock_movements sm
      JOIN products p ON p.id = sm.product_id
      LEFT JOIN users u ON u.id = sm.user_id
      ORDER BY sm.created_at DESC LIMIT 200
    `));
  }

  return null;
}
