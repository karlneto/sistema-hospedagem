// index.js — Servidor principal Bun
import { initSchema } from "./db.js";
import { getAuthUser } from "./utils/permissions.js";
import { handleAuth } from "./routes/auth.routes.js";
import { handleRooms } from "./routes/rooms.routes.js";
import { handleOccupations } from "./routes/occupations.routes.js";
import { handleProducts } from "./routes/products.routes.js";
import { handleUsers } from "./routes/users.routes.js";
import { handleSettings } from "./routes/settings.routes.js";
import { handleReports } from "./routes/reports.routes.js";
import { handlePrint } from "./routes/print.routes.js";
import { handleSync } from "./routes/sync.routes.js";
import { handleHistory } from "./routes/history.routes.js";
import { handleMaids } from "./routes/maids.routes.js";
import { readFileSync, existsSync } from "fs";
import { join, dirname, extname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, "../public");
const PORT = parseInt(process.env.PORT || "3000");

// Inicializar banco
console.log("🗄️  Inicializando banco...");
await initSchema();
console.log("✅  Banco pronto.");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function serveStatic(urlPath) {
  const safePath = urlPath === "/" ? "/index.html" : urlPath;
  const filePath = join(PUBLIC_DIR, safePath);
  if (!existsSync(filePath)) return null;
  const content = readFileSync(filePath);
  const ext = extname(filePath);
  return new Response(content, {
    headers: { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" },
  });
}

// Rotas públicas (sem auth)
const PUBLIC_ROUTES = ["/api/login"];

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;

    // CORS para desenvolvimento
    if (req.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
        },
      });
    }

    // ── API Routes ──────────────────────────────────────────
    if (path.startsWith("/api/")) {
      // Rotas públicas
      if (path === "/api/login" || path === "/api/logout") {
        try {
          const res = await handleAuth(req, url);
          if (res) return addCors(res);
        } catch (e) {
          return addCors(json({ error: e.message || "Erro interno" }, e.status || 500));
        }
      }

      // Verificar autenticação
      const user = getAuthUser(req);
      if (!user) return addCors(json({ error: "Não autenticado" }, 401));

      try {
        let res = null;

        if (path.startsWith("/api/auth") || path === "/api/me") {
          res = await handleAuth(req, url, user);
        } else if (path.startsWith("/api/rooms")) {
          res = await handleRooms(req, url, user);
        } else if (path.startsWith("/api/occupations")) {
          res = await handleOccupations(req, url, user);
        } else if (path.startsWith("/api/products")) {
          res = await handleProducts(req, url, user);
        } else if (path.startsWith("/api/users")) {
          res = await handleUsers(req, url, user);
        } else if (path.startsWith("/api/settings") || path.startsWith("/api/settings/room-types")) {
          res = await handleSettings(req, url, user);
        } else if (path.startsWith("/api/reports") || path.startsWith("/api/sessions")) {
          res = await handleReports(req, url, user);
        } else if (path.startsWith("/api/print")) {
          res = await handlePrint(req, url, user);
        } else if (path.startsWith("/api/backup") || path.startsWith("/api/sync")) {
          res = await handleSync(req, url, user);
        } else if (path.startsWith("/api/history")) {
          res = await handleHistory(req, url, user);
        } else if (path.startsWith("/api/maids")) {
          res = await handleMaids(req, url, user);
        }

        if (res) return addCors(res);
        return addCors(json({ error: "Rota não encontrada" }, 404));

      } catch (e) {
        console.error("Erro na rota:", e);
        return addCors(json({ error: e.message || "Erro interno do servidor" }, e.status || 500));
      }
    }

    // ── Arquivos estáticos ─────────────────────────────────
    const staticRes = serveStatic(path);
    if (staticRes) return staticRes;

    // SPA fallback → index.html
    const indexPath = join(PUBLIC_DIR, "index.html");
    if (existsSync(indexPath)) {
      return new Response(readFileSync(indexPath), {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }

    return new Response("Not Found", { status: 404 });
  },
});

function addCors(res) {
  res.headers.set("Access-Control-Allow-Origin", "*");
  return res;
}

console.log(`\n🏨  Sistema de Hospedagem rodando em http://localhost:${PORT}\n`);
