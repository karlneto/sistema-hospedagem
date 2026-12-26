// migrate.js — Executa schema e garante banco pronto
import { initSchema } from "./db.js";

console.log("🗄️  Inicializando banco de dados...");
initSchema();
console.log("✅  Schema aplicado com sucesso.");
