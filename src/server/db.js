// db.js — Conexão SQLite singleton com bun:sqlite
import { Database } from "bun:sqlite";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.DB_PATH || join(__dirname, "../../data/hospedagem.db");

// Garantir que o diretório existe
import { mkdirSync } from "fs";
mkdirSync(join(__dirname, "../../data"), { recursive: true });

let _db = null;

export function getDb() {
  if (!_db) {
    _db = new Database(DB_PATH, { create: true });
    _db.exec("PRAGMA foreign_keys = ON");
    _db.exec("PRAGMA journal_mode = WAL");
    _db.exec("PRAGMA synchronous = NORMAL");
    _db.exec("PRAGMA cache_size = -8000");
  }
  return _db;
}

// Executar schema ao iniciar
export async function initSchema() {
  const schemaPath = join(__dirname, "schema.sql");
  const schema = readFileSync(schemaPath, "utf-8");
  const db = getDb();
  
  // 1. Executar schema básico (IF NOT EXISTS cuidará da maioria)
  try {
    db.exec(schema);
  } catch (e) {
    const statements = schema
      .replace(/--[^\n]*/g, "")
      .split(/;\s*\n/)
      .map(s => s.trim())
      .filter(s => s.length > 0);
    for (const stmt of statements) {
      try {
        db.exec(stmt + ";");
      } catch (e2) {
        if (!e2.message.includes("already exists") && !e2.message.includes("no such table")) {
          console.error("Schema error:", e2.message.substring(0, 100));
        }
      }
    }
  }

  // 2a. Migração genérica de colunas (pacote de instalação, 2026-12-25):
  // CREATE TABLE IF NOT EXISTS não adiciona coluna em tabela já existente;
  // banco antigo sem colunas novas (ex.: occupations.version) quebrava ao
  // abrir quarto. Aqui toda coluna do schema.sql que faltar é adicionada.
  try {
    const blocks = schema.matchAll(/CREATE TABLE IF NOT EXISTS\s+(\w+)\s*\(([\s\S]*?)\n\);/g);
    for (const [, table, body] of blocks) {
      const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));
      if (existing.size === 0) continue;
      for (const rawLine of body.split("\n")) {
        const line = rawLine.trim().replace(/,$/, "");
        const m = line.match(/^(\w+)\s+(.+)$/);
        if (!m) continue;
        const [, col, defRaw] = m;
        if (["PRIMARY", "FOREIGN", "UNIQUE", "CHECK", "CONSTRAINT"].includes(col.toUpperCase())) continue;
        if (existing.has(col)) continue;
        let def = defRaw
          .replace(/\bPRIMARY KEY\b/gi, "")
          .replace(/\bAUTOINCREMENT\b/gi, "")
          .replace(/\bUNIQUE\b/gi, "")
          .trim();
        if (/\bNOT NULL\b/i.test(def) && !/\bDEFAULT\b/i.test(def)) {
          def += /^(INTEGER|REAL|NUMERIC)/i.test(def) ? " DEFAULT 0" : " DEFAULT ''";
        }
        console.log(`⚠️  Migração: Adicionando '${col}' em '${table}'...`);
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
      }
    }
    // Colunas que o código usa mas o schema.sql não declara (rooms/products):
    // sem elas, abrir quarto/check-out quebra com "no such column: version"
    // tanto em banco antigo quanto em instalação nova.
    const extraCols = {
      rooms: [["version", "INTEGER NOT NULL DEFAULT 1"], ["sync_status", "TEXT NOT NULL DEFAULT 'pending'"], ["remote_id", "TEXT"]],
      products: [["version", "INTEGER NOT NULL DEFAULT 1"], ["sync_status", "TEXT NOT NULL DEFAULT 'pending'"], ["remote_id", "TEXT"]],
    };
    for (const [table, cols] of Object.entries(extraCols)) {
      const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));
      if (existing.size === 0) continue;
      for (const [col, def] of cols) {
        if (existing.has(col)) continue;
        console.log(`⚠️  Migração: Adicionando '${col}' em '${table}'...`);
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
      }
    }
  } catch (e) {
    console.error("Column migration error:", e.message);
  }

  // 2. Migrações manuais (Garantir colunas que podem faltar em bases antigas)
  try {
    // Verificar se is_admin existe
    const tableInfo = db.prepare("PRAGMA table_info(users)").all();
    const hasIsAdmin = tableInfo.some(col => col.name === "is_admin");
    if (!hasIsAdmin) {
      console.log("⚠️  Migração: Adicionando coluna 'is_admin' em 'users'...");
      db.exec("ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;");
    }

    // Verificar surcharge_interval_minutes
    const rtInfo = db.prepare("PRAGMA table_info(room_types)").all();
    const hasInterval = rtInfo.some(col => col.name === "surcharge_interval_minutes");
    if (!hasInterval) {
      console.log("⚠️  Migração: Adicionando 'surcharge_interval_minutes' em 'room_types'...");
      db.exec("ALTER TABLE room_types ADD COLUMN surcharge_interval_minutes INTEGER NOT NULL DEFAULT 60;");
    }

    // Verificar colunas de tarifa em rooms (overrides)
    const rInfo = db.prepare("PRAGMA table_info(rooms)").all();
    const roomCols = ["base_price", "overnight_price", "surcharge_price", "grace_minutes", "surcharge_after_minutes", "surcharge_interval_minutes", "overnight_duration_minutes"];
    for (const col of roomCols) {
      if (!rInfo.some(c => c.name === col)) {
        console.log(`⚠️  Migração: Adicionando '${col}' em 'rooms'...`);
        db.exec(`ALTER TABLE rooms ADD COLUMN ${col} ${col.includes("minutes") ? "INTEGER" : "REAL"};`);
      }
    }

    // Verificar overnight_duration_minutes em room_types
    if (!rtInfo.some(col => col.name === "overnight_duration_minutes")) {
      console.log("⚠️  Migração: Adicionando 'overnight_duration_minutes' em 'room_types'...");
      db.exec("ALTER TABLE room_types ADD COLUMN overnight_duration_minutes INTEGER NOT NULL DEFAULT 720;");
    }

    // Verificar counted_amount em sessions
    const sessInfo = db.prepare("PRAGMA table_info(sessions)").all();
    if (!sessInfo.some(col => col.name === "counted_amount")) {
      console.log("⚠️  Migração: Adicionando 'counted_amount' em 'sessions'...");
      db.exec("ALTER TABLE sessions ADD COLUMN counted_amount REAL;");
    }

    // Verificar deleted_at em room_types
    const rtTypesInfo = db.prepare("PRAGMA table_info(room_types)").all();
    if (!rtTypesInfo.some(col => col.name === "deleted_at")) {
      console.log("⚠️  Migração: Adicionando 'deleted_at' em 'room_types'...");
      db.exec("ALTER TABLE room_types ADD COLUMN deleted_at TEXT;");
    }

    // Verificar history_snapshot_json em occupations
    const occInfo = db.prepare("PRAGMA table_info(occupations)").all();
    if (!occInfo.some(col => col.name === "history_snapshot_json")) {
      console.log("⚠️  Migração: Adicionando 'history_snapshot_json' em 'occupations'...");
      db.exec("ALTER TABLE occupations ADD COLUMN history_snapshot_json TEXT;");
    }

    // Verificar tabela maids
    const maidsInfo = db.prepare("PRAGMA table_info(maids)").all();
    if (maidsInfo.length === 0) {
      console.log("⚠️  Migração: Criando tabela 'maids'...");
      db.exec(`
        CREATE TABLE IF NOT EXISTS maids (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          deleted_at TEXT
        );
      `);
    }

    // Verificar maid_id em sessions
    if (!sessInfo.some(col => col.name === "maid_id")) {
      console.log("⚠️  Migração: Adicionando 'maid_id' em 'sessions'...");
      db.exec("ALTER TABLE sessions ADD COLUMN maid_id INTEGER REFERENCES maids(id);");
    }

  } catch (e) {
    console.error("Migration error:", e.message);
  }

  // 3. Criar usuário admin padrão se não existir nenhum
  try {
    const userCount = db.prepare("SELECT COUNT(*) as count FROM users").get().count;
    if (userCount === 0) {
      console.log("👤 Criando usuário admin padrão (admin/admin)...");
      const hash = await Bun.password.hash("admin");
      db.prepare("INSERT INTO users (name, username, password_hash, is_admin) VALUES (?, ?, ?, ?)").run("Administrador", "admin", hash, 1);
    }
  } catch (e) {
    console.error("Default user error:", e.message);
  }
}

// Helper: query retorna array
export function query(sql, params = []) {
  const db = getDb();
  try {
    const stmt = db.prepare(sql);
    return stmt.all(...params);
  } catch (e) {
    console.error("Query error:", e.message, "\nSQL:", sql);
    throw e;
  }
}

// Helper: queryOne retorna primeiro resultado ou null
export function queryOne(sql, params = []) {
  const db = getDb();
  try {
    const stmt = db.prepare(sql);
    return stmt.get(...params) || null;
  } catch (e) {
    console.error("QueryOne error:", e.message, "\nSQL:", sql);
    throw e;
  }
}

// Helper: execute para INSERT/UPDATE/DELETE
export function execute(sql, params = []) {
  const db = getDb();
  try {
    const stmt = db.prepare(sql);
    return stmt.run(...params);
  } catch (e) {
    console.error("Execute error:", e.message, "\nSQL:", sql);
    throw e;
  }
}

// Helper: transaction
export function transaction(fn) {
  const db = getDb();
  const tx = db.transaction(fn);
  return tx();
}

// Timestamp ISO atual
export function now() {
  return new Date().toISOString();
}

export default { getDb, initSchema, query, queryOne, execute, transaction, now };
