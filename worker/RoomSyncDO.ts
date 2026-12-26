import { DurableObject } from "cloudflare:workers";
import { DO_SCHEMA_SQL, DO_INDEXES_SQL, DO_SEED_STMTS } from "./doSeed";

export class RoomSyncDO extends DurableObject {
  private initialized = false;

  private ensureInitialized() {
    if (this.initialized) return;
    try {
      const sql = this.ctx.storage.sql;
      const check = sql
        .exec("SELECT COUNT(*) as c FROM sqlite_master WHERE type='table' AND name='units'")
        .toArray();
      const hasUnitsTable = Number(check[0]?.c || 0) > 0;

      if (!hasUnitsTable) {
        this.ctx.storage.transactionSync(() => {
          const schemaStmts = DO_SCHEMA_SQL.split(";")
            .map((s) => s.trim())
            .filter((s) => s.length > 0 && !s.toUpperCase().startsWith("PRAGMA"));
          for (const st of schemaStmts) {
            sql.exec(st);
          }
          for (const idx of DO_INDEXES_SQL) {
            sql.exec(idx);
          }
          for (const seedSt of DO_SEED_STMTS) {
            sql.exec(seedSt);
          }
        });
      } else {
        // Ensure indexes
      }
      this.initialized = true;
    } catch (e) {
      console.error("DO SQLite init error:", e);
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.headers.get("Upgrade") === "websocket") {
      const unitId = url.searchParams.get("unit_id") || "all";
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      this.ctx.acceptWebSocket(server, [`unit:${unitId}`, "unit:all"]);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (request.method === "POST" && url.pathname === "/sql") {
      this.ensureInitialized();
      try {
        const body = await request.json<{
          mode: "all" | "run";
          query: string;
          params?: unknown[];
        }>();
        const sql = this.ctx.storage.sql;
        const params = (body.params || []).map((p) => (p === undefined ? null : p));

        if (body.mode === "run") {
          const cursor = sql.exec(body.query, ...params);
          const metaRow = sql
            .exec("SELECT last_insert_rowid() as last_row_id, changes() as changes")
            .toArray()[0];
          return new Response(
            JSON.stringify({
              ok: true,
              lastInsertRowid: Number(metaRow?.last_row_id || 0),
              changes: Number(metaRow?.changes || cursor.rowsWritten || 0),
            }),
            { headers: { "Content-Type": "application/json" } }
          );
        } else {
          const rows = sql.exec(body.query, ...params).toArray();
          return new Response(JSON.stringify({ ok: true, results: rows }), {
            headers: { "Content-Type": "application/json" },
          });
        }
      } catch (err: any) {
        return new Response(
          JSON.stringify({ ok: false, error: err?.message || String(err) }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        );
      }
    }

    if (request.method === "POST" && url.pathname === "/sql-batch") {
      this.ensureInitialized();
      try {
        const body = await request.json<{
          statements: Array<{ query: string; params?: unknown[] }>;
        }>();
        const sql = this.ctx.storage.sql;
        const results: any[] = [];

        this.ctx.storage.transactionSync(() => {
          for (const st of body.statements || []) {
            const params = (st.params || []).map((p) => (p === undefined ? null : p));
            const cursor = sql.exec(st.query, ...params);
            const meta = sql
              .exec("SELECT last_insert_rowid() as last_row_id, changes() as changes")
              .toArray()[0];
            results.push({
              lastInsertRowid: Number(meta?.last_row_id || 0),
              changes: Number(meta?.changes || cursor.rowsWritten || 0),
            });
          }
        });

        return new Response(JSON.stringify({ ok: true, results }), {
          headers: { "Content-Type": "application/json" },
        });
      } catch (err: any) {
        return new Response(
          JSON.stringify({ ok: false, error: err?.message || String(err) }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        );
      }
    }

    if (request.method === "POST" && url.pathname === "/broadcast") {
      const data = await request.json<{ unit_id?: number | string; type: string; payload?: unknown }>();
      const msg = JSON.stringify({
        ...data,
        timestamp: new Date().toISOString(),
      });

      const sockets = this.ctx.getWebSockets();
      for (const ws of sockets) {
        try {
          ws.send(msg);
        } catch {
          // Ignore closed sockets
        }
      }
      return new Response(JSON.stringify({ ok: true, clients: sockets.length }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response("Not found", { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (message === "ping") {
      try {
        ws.send(JSON.stringify({ type: "pong", timestamp: new Date().toISOString() }));
      } catch {}
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    try {
      ws.close(code, reason);
    } catch {}
  }
}
