// verificar-banco.js — integridade + contagens de um SQLite, somente leitura.
// Uso: bun ferramentas/verificar-banco.js <arquivo.db>
// Saída: linhas "chave=valor" (integrity, fk_violations, tabela=N ou tabela=ausente)
import { Database } from "bun:sqlite";

const path = process.argv[2];
if (!path) { console.error("uso: bun ferramentas/verificar-banco.js <arquivo.db>"); process.exit(2); }

const TABLES = ["users","maids","sessions","room_types","rooms","occupations",
  "products","product_categories","payment_methods","payments","settings",
  "audit_logs","print_jobs","backups"];

const db = new Database(path, { readonly: true });
const integrity = db.prepare("PRAGMA integrity_check").get();
console.log(`integrity=${Object.values(integrity)[0]}`);
const fk = db.prepare("PRAGMA foreign_key_check").all();
console.log(`fk_violations=${fk.length}`);
const existing = new Set(
  db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name)
);
for (const t of TABLES) {
  if (!existing.has(t)) { console.log(`${t}=ausente`); continue; }
  console.log(`${t}=${db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c}`);
}
db.close();
