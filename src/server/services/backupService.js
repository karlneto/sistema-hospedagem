// backupService.js — Backup e restauração do banco SQLite
import { getDb, execute, queryOne, now } from "../db.js";
import { existsSync, mkdirSync, copyFileSync, statSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { logAudit } from "./auditService.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, "../../../data");
const DB_PATH = process.env.DB_PATH || join(DATA_DIR, "hospedagem.db");

export function exportBackup(userId = null) {
  const backupDir = join(DATA_DIR, "backups");
  mkdirSync(backupDir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-").substring(0, 19);
  const filename = `backup_${timestamp}.db`;
  const destPath = join(backupDir, filename);

  try {
    // Flush WAL antes de copiar
    const db = getDb();
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    copyFileSync(DB_PATH, destPath);
    const size = statSync(destPath).size;

    const result = execute(
      "INSERT INTO backups (filename, path, size_bytes, status, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [filename, destPath, size, "completed", userId, now()]
    );
    logAudit({ userId, actionType: "BACKUP_EXPORT", entityType: "backup", entityId: result.lastInsertRowid, description: filename });
    return { success: true, filename, path: destPath, size_bytes: size };
  } catch (e) {
    execute("INSERT INTO backups (filename, path, status, notes, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [filename, destPath, "failed", e.message, userId, now()]);
    throw { status: 500, message: "Falha no backup: " + e.message };
  }
}

export function listBackups() {
  const db = getDb();
  return db.prepare("SELECT * FROM backups ORDER BY created_at DESC LIMIT 50").all();
}

export default { exportBackup, listBackups };
