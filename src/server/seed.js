// seed.js — Dados iniciais do sistema (ATUALIZADO)
import { initSchema, execute, queryOne } from "./db.js";
import { now } from "./db.js";

console.log("🌱  Iniciando seed...");
initSchema();

// ── Tipos de Quarto ─────────────────────────────────────────
const roomTypes = [
  { name: "Padrão",   base_price: 25, overnight_price: 70,  surcharge_price: 5,  grace_minutes: 10, surcharge_after_minutes: 60, surcharge_interval_minutes: 30 },
  { name: "Standard", base_price: 40, overnight_price: 100, surcharge_price: 8,  grace_minutes: 10, surcharge_after_minutes: 60, surcharge_interval_minutes: 30 },
  { name: "Luxo",     base_price: 60, overnight_price: 150, surcharge_price: 10, grace_minutes: 15, surcharge_after_minutes: 90, surcharge_interval_minutes: 30 },
];
const typeIds = {};
for (const rt of roomTypes) {
  const existing = queryOne("SELECT id FROM room_types WHERE name = ?", [rt.name]);
  if (!existing) {
    const r = execute(
      "INSERT INTO room_types (name, base_price, overnight_price, surcharge_price, grace_minutes, surcharge_after_minutes, surcharge_interval_minutes, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [rt.name, rt.base_price, rt.overnight_price, rt.surcharge_price, rt.grace_minutes, rt.surcharge_after_minutes, rt.surcharge_interval_minutes, 1, now(), now()]
    );
    typeIds[rt.name] = r.lastInsertRowid;
    console.log(`  ✅  Tipo: ${rt.name}`);
  } else {
    typeIds[rt.name] = existing.id;
  }
}

// ── Quartos ─────────────────────────────────────────────────
const rooms = [
  { number: "201", name: "Quarto 201", type: "Padrão" },
  { number: "202", name: "Quarto 202", type: "Padrão" },
  { number: "203", name: "Quarto 203", type: "Padrão" },
  { number: "204", name: "Quarto 204", type: "Standard" },
  { number: "212", name: "Quarto 212", type: "Standard" },
  { number: "213", name: "Quarto 213", type: "Luxo" },
];
for (const room of rooms) {
  const existing = queryOne("SELECT id FROM rooms WHERE number = ?", [room.number]);
  if (!existing) {
    execute("INSERT INTO rooms (number, name, room_type_id, status, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?)",
      [room.number, room.name, typeIds[room.type], "available", 1, now(), now()]);
    console.log(`  ✅  Quarto ${room.number} (${room.type})`);
  }
}

// ── Usuário Admin ────────────────────────────────────────────
let adminId;
const adminExists = queryOne("SELECT id FROM users WHERE username = 'admin'");
if (!adminExists) {
  const hash = await Bun.password.hash("admin");
  const r = execute("INSERT INTO users (name, username, password_hash, is_admin, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?)",
    ["Administrador", "admin", hash, 1, 1, now(), now()]);
  adminId = r.lastInsertRowid;
  console.log("  ✅  Admin: admin/admin");
} else {
  adminId = adminExists.id;
  console.log("  ⏩  Admin já existe");
}

// ── Recepcionista ─────────────────────────────────────────────
const recepExists = queryOne("SELECT id FROM users WHERE username = 'recepcao'");
if (!recepExists) {
  const hash = await Bun.password.hash("123456");
  const r = execute("INSERT INTO users (name, username, password_hash, is_admin, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?)",
    ["Recepcionista", "recepcao", hash, 0, 1, now(), now()]);
  const recepId = r.lastInsertRowid;
  console.log("  ✅  Recepção: recepcao/123456");
} else {
  // Atualizar senha para 123456
  const hash = await Bun.password.hash("123456");
  execute("UPDATE users SET password_hash = ? WHERE username = 'recepcao'", [hash]);
  console.log("  ✅  Senha de recepcao atualizada para 123456");
}

// ── Métodos de Pagamento (apenas os 4 operacionais) ──────────
const methods = [
  { name: "Dinheiro", type: "cash" },
  { name: "Pix",      type: "pix" },
  { name: "Débito",   type: "debit" },
  { name: "Crédito",  type: "credit" },
];
for (const m of methods) {
  const existing = queryOne("SELECT id FROM payment_methods WHERE name = ?", [m.name]);
  if (!existing) {
    execute("INSERT INTO payment_methods (name, type, active, created_at, updated_at) VALUES (?,?,?,?,?)",
      [m.name, m.type, 1, now(), now()]);
    console.log(`  ✅  Método: ${m.name}`);
  }
}
// Desativar Cortesia se existir
execute("UPDATE payment_methods SET active = 0 WHERE name = 'Cortesia'");

// ── Categoria e Produtos ─────────────────────────────────────
let catId;
const catExists = queryOne("SELECT id FROM product_categories WHERE name = 'Bebidas'");
if (!catExists) {
  const r = execute("INSERT INTO product_categories (name, active, created_at, updated_at) VALUES (?,?,?,?)", ["Bebidas", 1, now(), now()]);
  catId = r.lastInsertRowid;
} else { catId = catExists.id; }

const products = [
  { name: "Água Mineral 500ml", sku: "AGUA500", sale_price: 5.00, cost_price: 2.00, stock_qty: 50, min_stock: 10, unit: "un" },
  { name: "Refrigerante Lata",  sku: "REFRI1",  sale_price: 7.00, cost_price: 3.50, stock_qty: 30, min_stock: 5,  unit: "un" },
  { name: "Suco de Caixinha",   sku: "SUCO1",   sale_price: 6.00, cost_price: 2.50, stock_qty: 24, min_stock: 5,  unit: "un" },
  { name: "Produto Teste",      sku: "TST001",  sale_price: 10.00,cost_price: 5.00, stock_qty: 99, min_stock: 1,  unit: "un" },
];
for (const p of products) {
  const existing = queryOne("SELECT id FROM products WHERE sku = ?", [p.sku]);
  if (!existing) {
    execute("INSERT INTO products (name, category_id, sku, sale_price, cost_price, stock_qty, min_stock, unit, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      [p.name, catId, p.sku, p.sale_price, p.cost_price, p.stock_qty, p.min_stock, p.unit, 1, now(), now()]);
    console.log(`  ✅  Produto: ${p.name}`);
  }
}

// ── Camareira de exemplo (abrir caixa exige uma) ─────────────
const maidExists = queryOne("SELECT id FROM maids WHERE name = 'Camareira Exemplo'");
if (!maidExists) {
  execute("INSERT INTO maids (name, active, created_at, updated_at) VALUES (?,?,?,?)",
    ["Camareira Exemplo", 1, now(), now()]);
  console.log("  ✅  Camareira: Camareira Exemplo");
}

// ── Configurações ────────────────────────────────────────────
const settings = [
  ["nome_estabelecimento", "Pousada Exemplo", "text", "Nome do estabelecimento"],
  ["cnpj", "", "text", "CNPJ"],
  ["endereco", "", "text", "Endereço"],
  ["telefone", "", "text", "Telefone"],
  ["largura_cupom", "40", "number", "Largura do cupom"],
  ["nome_impressora", "", "text", "Impressora CUPS"],
  ["modo_impressao", "simulado", "text", "Modo de impressão"],
  ["tolerancia_cancelamento_minutos", "10", "number", "Tolerância cancelamento"],
  ["mensagem_cupom", "Obrigado pela preferência!", "text", "Mensagem final cupom"],
  ["refresh_calculo_segundos", "30", "number", "Intervalo recálculo (s)"],
  ["refresh_grid_segundos", "15", "number", "Intervalo atualização grid (s)"],
  ["backup_dir", "", "text", "Pasta de backup"],
];
for (const [key, value, type, description] of settings) {
  const existing = queryOne("SELECT key FROM settings WHERE key = ?", [key]);
  if (!existing) execute("INSERT INTO settings (key, value, type, description, updated_at) VALUES (?,?,?,?,?)", [key, value, type, description, now()]);
}
console.log("  ✅  Configurações OK");

console.log("\n✅  Seed concluído!\n");
console.log("   admin     → admin/admin");
console.log("   recepção  → recepcao/123456\n");
