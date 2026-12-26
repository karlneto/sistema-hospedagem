import { RoomSyncDO } from "./RoomSyncDO";
import { HISTORICAL_PRODUCT_SALES } from "./doSeed";
import {
  buildOccupationReceipt,
  buildSessionReceipt,
  buildDetailedReportReceipt,
} from "./receipts";

export { RoomSyncDO };

export interface Env {
  DB: D1Database;
  ROOM_SYNC: DurableObjectNamespace;
  ASSETS: Fetcher;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Unit-Id",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function nowIso(): string {
  return new Date().toISOString();
}

function todayBr(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

function diffMinutes(startIso: string, endIso?: string | null): number {
  const s = new Date(startIso.includes("T") ? startIso : startIso.replace(" ", "T") + "Z").getTime();
  const e = endIso
    ? new Date(endIso.includes("T") ? endIso : endIso.replace(" ", "T") + "Z").getTime()
    : Date.now();
  if (isNaN(s) || isNaN(e)) return 0;
  return Math.max(0, Math.floor((e - s) / 60000));
}

async function sha256Hash(password: string, salt = "troque-este-salt"): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `sha256$${salt}$${hex}`;
}

async function verifyPassword(
  env: Env,
  user: any,
  password: string
): Promise<boolean> {
  const storedHash = user.password_hash || "";
  const username = (user.username || "").trim();
  const pwd = password.trim();

  if (storedHash.startsWith("sha256$")) {
    const parts = storedHash.split("$");
    const salt = parts[1] || "troque-este-salt";
    const computed = await sha256Hash(pwd, salt);
    if (computed === storedHash) return true;
  }

  return false;
}

// SQLite Database Helpers via RoomSyncDO (immune to D1 free-tier daily row read limit)
function sanitizeParams(params: unknown[]): unknown[] {
  return params.map((p) => (p === undefined ? null : p));
}

async function dbAll<T = any>(env: Env, sql: string, params: unknown[] = []): Promise<T[]> {
  const id = env.ROOM_SYNC.idFromName("global-sync");
  const stub = env.ROOM_SYNC.get(id);
  const res = await stub.fetch("https://sync/sql", {
    method: "POST",
    body: JSON.stringify({ mode: "all", query: sql, params: sanitizeParams(params) }),
  });
  const data = await res.json<{ ok: boolean; results?: T[]; error?: string }>();
  if (!data.ok) {
    throw new Error(data.error || "SQL query error");
  }
  return data.results || [];
}

async function dbOne<T = any>(env: Env, sql: string, params: unknown[] = []): Promise<T | null> {
  const rows = await dbAll<T>(env, sql, params);
  return rows[0] ?? null;
}

async function dbRun(
  env: Env,
  sql: string,
  params: unknown[] = []
): Promise<{ lastInsertRowid: number; changes: number }> {
  const id = env.ROOM_SYNC.idFromName("global-sync");
  const stub = env.ROOM_SYNC.get(id);
  const res = await stub.fetch("https://sync/sql", {
    method: "POST",
    body: JSON.stringify({ mode: "run", query: sql, params: sanitizeParams(params) }),
  });
  const data = await res.json<{
    ok: boolean;
    lastInsertRowid?: number;
    changes?: number;
    error?: string;
  }>();
  if (!data.ok) {
    throw new Error(data.error || "SQL write error");
  }
  return {
    lastInsertRowid: Number(data.lastInsertRowid || 0),
    changes: Number(data.changes || 0),
  };
}

async function dbBatch(
  env: Env,
  statements: Array<{ query: string; params?: unknown[] }>
): Promise<any[]> {
  const id = env.ROOM_SYNC.idFromName("global-sync");
  const stub = env.ROOM_SYNC.get(id);
  const res = await stub.fetch("https://sync/sql-batch", {
    method: "POST",
    body: JSON.stringify({
      statements: statements.map((s) => ({
        query: s.query,
        params: sanitizeParams(s.params || []),
      })),
    }),
  });
  const data = await res.json<{ ok: boolean; results?: any[]; error?: string }>();
  if (!data.ok) {
    throw new Error(data.error || "SQL batch error");
  }
  return data.results || [];
}

async function broadcastEvent(env: Env, unitId: number | string, type: string, payload: unknown = {}) {
  try {
    const id = env.ROOM_SYNC.idFromName("global-sync");
    const stub = env.ROOM_SYNC.get(id);
    await stub.fetch("https://sync/broadcast", {
      method: "POST",
      body: JSON.stringify({ unit_id: unitId, type, payload }),
    });
  } catch {
    // Non-blocking broadcast
  }
}

async function logAudit(
  env: Env,
  opts: {
    unitId: number;
    userId?: number | null;
    sessionId?: number | null;
    actionType: string;
    entityType?: string | null;
    entityId?: number | null;
    roomId?: number | null;
    occupationId?: number | null;
    amount?: number | null;
    description?: string | null;
    beforeJson?: unknown;
    afterJson?: unknown;
  }
) {
  try {
    await dbRun(
      env,
      `INSERT INTO audit_logs (unit_id, timestamp, user_id, session_id, action_type, entity_type, entity_id, room_id, occupation_id, amount, description, before_json, after_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        opts.unitId || 1,
        nowIso(),
        opts.userId ?? null,
        opts.sessionId ?? null,
        opts.actionType,
        opts.entityType ?? null,
        opts.entityId ?? null,
        opts.roomId ?? null,
        opts.occupationId ?? null,
        opts.amount ?? null,
        opts.description ?? null,
        opts.beforeJson ? JSON.stringify(opts.beforeJson) : null,
        opts.afterJson ? JSON.stringify(opts.afterJson) : null,
        nowIso(),
      ]
    );
  } catch {}
}

// Auth Helper
async function getAuthUser(env: Env, req: Request, url: URL) {
  let token = "";
  const authHeader = req.headers.get("Authorization") || "";
  if (authHeader.startsWith("Bearer ")) {
    token = authHeader.slice(7).trim();
  } else if (url.searchParams.get("token")) {
    token = url.searchParams.get("token") || "";
  }
  if (!token) return null;

  const row = await dbOne<any>(
    env,
    `SELECT u.*, at.unit_id as token_unit_id,
            up.can_manage_rooms, up.can_manage_products, up.can_manage_users,
            up.can_manage_settings, up.can_cancel_after_grace, up.can_apply_discount,
            up.can_view_reports, up.can_close_cash, up.can_manage_stock
     FROM auth_tokens at
     JOIN users u ON u.id = at.user_id
     LEFT JOIN user_permissions up ON up.user_id = u.id
     WHERE at.token = ? AND at.invalidated = 0 AND u.active = 1 AND u.deleted_at IS NULL
     LIMIT 1`,
    [token]
  );
  return row;
}

function resolveUnitId(req: Request, url: URL, user: any): number {
  const headerUnit = req.headers.get("X-Unit-Id") || url.searchParams.get("unit_id");
  const requested = headerUnit ? parseInt(headerUnit, 10) : null;

  // Non-admin assigned to a specific unit is always locked to their unit
  if (user && user.is_admin !== 1 && user.unit_id) {
    return Number(user.unit_id);
  }
  if (requested && [1, 2, 3].includes(requested)) {
    return requested;
  }
  if (user?.token_unit_id && [1, 2, 3].includes(Number(user.token_unit_id))) {
    return Number(user.token_unit_id);
  }
  if (user?.unit_id && [1, 2, 3].includes(Number(user.unit_id))) {
    return Number(user.unit_id);
  }
  return 1;
}

// Billing Calculation Service
async function calculateRoomCharge(env: Env, occupationId: number, options: { forceMinCharge?: boolean } = {}) {
  const { forceMinCharge = false } = options;
  const occupation = await dbOne<any>(env, "SELECT * FROM occupations WHERE id = ?", [occupationId]);
  if (!occupation) throw { status: 404, message: "Ocupação não encontrada" };

  const room = await dbOne<any>(env, "SELECT * FROM rooms WHERE id = ?", [occupation.room_id]);
  const roomType = room?.room_type_id
    ? await dbOne<any>(env, "SELECT * FROM room_types WHERE id = ?", [room.room_type_id])
    : null;

  const tariff = {
    base_price: room?.base_price ?? roomType?.base_price ?? 0,
    overnight_price: room?.overnight_price ?? roomType?.overnight_price ?? 0,
    surcharge_price: room?.surcharge_price ?? roomType?.surcharge_price ?? 0,
    grace_minutes: room?.grace_minutes ?? roomType?.grace_minutes ?? 10,
    surcharge_after_minutes: room?.surcharge_after_minutes ?? roomType?.surcharge_after_minutes ?? 60,
    surcharge_interval_minutes: room?.surcharge_interval_minutes ?? roomType?.surcharge_interval_minutes ?? 60,
    overnight_duration_minutes: room?.overnight_duration_minutes ?? roomType?.overnight_duration_minutes ?? 720,
  };

  const endTime = occupation.ended_at || occupation.canceled_at || nowIso();
  const totalMinutes = diffMinutes(occupation.started_at, endTime);

  const details: Array<{ label: string; amount: number; minutes?: number; cycles?: number }> = [];
  let base_amount = 0;
  let surcharge_amount = 0;
  let overnight_amount = 0;

  if (occupation.status === "canceled") {
    details.push({ label: "Cancelado", amount: 0 });
  } else if (occupation.overnight_applied) {
    overnight_amount = round2(tariff.overnight_price);
    details.push({ label: "Pernoite", amount: overnight_amount });

    if (tariff.overnight_duration_minutes && totalMinutes > tariff.overnight_duration_minutes + tariff.grace_minutes) {
      const extraMinsWithGrace = totalMinutes - tariff.overnight_duration_minutes - tariff.grace_minutes;
      const cycles = Math.floor((extraMinsWithGrace - 1) / tariff.surcharge_interval_minutes) + 1;
      surcharge_amount = round2(tariff.surcharge_price * cycles);
      details.push({ label: `Adicional Pós-Pernoite (${cycles}x)`, amount: surcharge_amount, cycles });
    } else if (tariff.overnight_duration_minutes && totalMinutes > tariff.overnight_duration_minutes) {
      details.push({
        label: "Tolerância Pós-Pernoite",
        amount: 0,
        minutes: totalMinutes - tariff.overnight_duration_minutes,
      });
    }
  } else {
    if (totalMinutes >= tariff.grace_minutes || forceMinCharge) {
      base_amount = round2(tariff.base_price);
      details.push({ label: "Valor base (1ª Hora)", amount: base_amount, minutes: totalMinutes });

      if (totalMinutes > tariff.surcharge_after_minutes + tariff.grace_minutes) {
        const extraMinutesWithGrace = totalMinutes - tariff.surcharge_after_minutes - tariff.grace_minutes;
        const cycles = Math.floor((extraMinutesWithGrace - 1) / tariff.surcharge_interval_minutes) + 1;
        surcharge_amount = round2(tariff.surcharge_price * cycles);
        details.push({ label: `Hora Adicional (${cycles}x)`, amount: surcharge_amount, cycles });
      } else if (totalMinutes > tariff.surcharge_after_minutes) {
        details.push({
          label: "Tolerância do adicional",
          amount: 0,
          minutes: totalMinutes - tariff.surcharge_after_minutes,
        });
      }
    } else {
      details.push({ label: `Dentro da tolerância (${tariff.grace_minutes} min)`, amount: 0, minutes: totalMinutes });
    }
  }

  const occupationProducts = await dbAll<any>(
    env,
    `SELECT op.*, p.name as product_name
     FROM occupation_products op
     JOIN products p ON p.id = op.product_id
     WHERE op.occupation_id = ? AND op.canceled_at IS NULL
     ORDER BY op.id ASC`,
    [occupationId]
  );
  const products_amount = round2(occupationProducts.reduce((s, p) => s + (Number(p.total_price) || 0), 0));

  const payments = await dbAll<any>(
    env,
    `SELECT p.*, pm.name as method_name
     FROM payments p
     JOIN payment_methods pm ON pm.id = p.method_id
     WHERE p.occupation_id = ? AND p.status = 'paid'
     ORDER BY p.id ASC`,
    [occupationId]
  );
  const paid_amount = round2(payments.reduce((s, p) => s + (Number(p.amount) || 0), 0));

  const total_amount = round2(base_amount + surcharge_amount + overnight_amount + products_amount);
  const remaining_amount = round2(Math.max(0, total_amount - paid_amount));

  return {
    occupation_id: occupationId,
    unit_id: occupation.unit_id,
    room_id: occupation.room_id,
    room_number: room?.number,
    room_name: room?.name,
    room_type_name: roomType?.name,
    started_at: occupation.started_at,
    ended_at: occupation.ended_at,
    status: occupation.status,
    overnight_applied: !!occupation.overnight_applied,
    time_minutes: totalMinutes,
    tariff,
    base_amount,
    surcharge_amount,
    overnight_amount,
    products_amount,
    paid_amount,
    total_amount,
    remaining_amount,
    products: occupationProducts,
    payments,
    calculation_details: details,
  };
}

// Session Summary Helper
async function getSessionSummary(env: Env, sessionId: number) {
  const session = await dbOne<any>(
    env,
    `SELECT s.*, u.username as user_name, u.username, m.name as maid_name
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN maids m ON m.id = s.maid_id
     WHERE s.id = ?`,
    [sessionId]
  );
  if (!session) throw { status: 404, message: "Sessão não encontrada" };

  const endTimestamp = session.closed_at || nowIso();

  // Otimização de Alta Performance: Executa todas as 8 consultas em paralelo simultâneo
  const [
    payments,
    cancellations,
    openAtStart,
    openedDuring,
    stillOpen,
    closedRooms,
    canceledRooms,
    productsSold,
  ] = await Promise.all([
    dbAll<any>(
      env,
      `SELECT p.*, pm.name as method_name, pm.type as method_type
       FROM payments p
       JOIN payment_methods pm ON pm.id = p.method_id
       WHERE p.session_id = ? AND p.status = 'paid'`,
      [sessionId]
    ),
    dbOne<any>(
      env,
      "SELECT COUNT(*) as qty, SUM(total_amount_snapshot) as val FROM occupations WHERE session_id = ? AND status = 'canceled'",
      [sessionId]
    ),
    dbAll<any>(
      env,
      `SELECT o.id, r.number FROM occupations o JOIN rooms r ON r.id = o.room_id WHERE o.unit_id = ? AND o.started_at < ? AND (o.ended_at IS NULL OR o.ended_at > ?)`,
      [session.unit_id, session.opened_at, session.opened_at]
    ),
    dbAll<any>(
      env,
      `SELECT o.id, r.number FROM occupations o JOIN rooms r ON r.id = o.room_id WHERE o.session_id = ?`,
      [sessionId]
    ),
    dbAll<any>(
      env,
      `SELECT o.id, r.number FROM occupations o JOIN rooms r ON r.id = o.room_id WHERE o.unit_id = ? AND o.status = 'active' AND o.started_at <= ?`,
      [session.unit_id, endTimestamp]
    ),
    dbAll<any>(
      env,
      `SELECT o.id, r.number, o.started_at, o.ended_at, o.total_amount_snapshot FROM occupations o JOIN rooms r ON r.id = o.room_id WHERE o.session_id = ? AND o.status = 'finished'`,
      [sessionId]
    ),
    dbAll<any>(
      env,
      `SELECT o.id, r.number, o.started_at, o.canceled_at, o.cancel_reason FROM occupations o JOIN rooms r ON r.id = o.room_id WHERE o.session_id = ? AND o.status = 'canceled'`,
      [sessionId]
    ),
    dbAll<any>(
      env,
      `SELECT p.name, SUM(op.quantity) as total_qty, SUM(op.total_price) as total_revenue
       FROM occupation_products op
       JOIN products p ON p.id = op.product_id
       JOIN occupations o ON o.id = op.occupation_id
       WHERE o.session_id = ? AND op.canceled_at IS NULL
       GROUP BY p.id ORDER BY total_revenue DESC`,
      [sessionId]
    ),
  ]);

  const totals = { cash: 0, pix: 0, debit: 0, credit: 0, total: 0, change: 0, count: payments.length };
  const byMethod: Record<string, number> = {};
  for (const p of payments) {
    const amt = Number(p.amount) || 0;
    totals.total = round2(totals.total + amt);
    totals.change = round2(totals.change + (Number(p.change_amount) || 0));
    if (p.method_type === "cash") totals.cash = round2(totals.cash + amt);
    else if (p.method_type === "pix") totals.pix = round2(totals.pix + amt);
    else if (p.method_type === "debit") totals.debit = round2(totals.debit + amt);
    else if (p.method_type === "credit") totals.credit = round2(totals.credit + amt);

    byMethod[p.method_name] = round2((byMethod[p.method_name] || 0) + amt);
  }

  return {
    session,
    financial: {
      opening_amount: Number(session.opening_amount) || 0,
      cash_received: totals.cash,
      pix_received: totals.pix,
      debit_received: totals.debit,
      credit_received: totals.credit,
      change_given: totals.change,
      total_received: totals.total,
      expected_balance: round2((Number(session.opening_amount) || 0) + totals.cash),
      counted_amount: session.counted_amount,
      difference: round2((Number(session.counted_amount) || 0) - ((Number(session.opening_amount) || 0) + totals.cash)),
      sales_qty: totals.count,
      cancel_qty: Number(cancellations?.qty) || 0,
      cancel_val: Number(cancellations?.val) || 0,
    },
    methods: byMethod,
    products_sold: productsSold,
    rooms: {
      at_start: openAtStart,
      opened: openedDuring,
      closed: closedRooms,
      still_open: stillOpen,
      canceled: canceledRooms,
    },
  };
}

function formatSessionForAdmin(raw: any) {
  const productsTotal = (raw.products_sold || []).reduce((s: number, p: any) => s + (Number(p.total_revenue) || 0), 0);
  return {
    session: raw.session,
    financial: raw.financial,
    products_sold: raw.products_sold,
    rooms: raw.rooms,
    summary: {
      total_paid: raw.financial.total_received,
      total_products: round2(productsTotal),
      occupations_finished: raw.rooms.closed.length,
      occupations_canceled: raw.financial.cancel_qty,
      occupations_active: raw.rooms.still_open.length,
      by_method: raw.methods,
    },
  };
}

async function getActiveSessionForUnit(env: Env, unitId: number, userId: number) {
  // First check if this user has an open session in this unit
  let session = await dbOne<any>(
    env,
    `SELECT s.*, u.username as user_name, m.name as maid_name
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN maids m ON m.id = s.maid_id
     WHERE s.unit_id = ? AND s.user_id = ? AND s.status = 'open'
     ORDER BY s.opened_at DESC LIMIT 1`,
    [unitId, userId]
  );
  if (session) return session;

  // Or any open session in this unit (so shift handoffs or admin help in the unit work seamlessly)
  session = await dbOne<any>(
    env,
    `SELECT s.*, u.username as user_name, m.name as maid_name
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN maids m ON m.id = s.maid_id
     WHERE s.unit_id = ? AND s.status = 'open'
     ORDER BY s.opened_at DESC LIMIT 1`,
    [unitId]
  );
  return session;
}

export default {
  async fetch(req: Request, env: Env & { MASTER_NODE?: Fetcher }): Promise<Response> {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(req.url);
    const path = url.pathname;
    const host = url.hostname.toLowerCase();

    // Dynamic Screen-Specific PWA Manifest
    if (path === "/manifest.webmanifest") {
      const referer = (req.headers.get("Referer") || "").toLowerCase();
      const unitParam = url.searchParams.get("unit") || "";
      let appName = "Sistema de Hospedagem - Hospedagem";
      let shortName = "Hospedagem";
      let startUrl = "/";

      if (referer.includes("/admin") || url.searchParams.get("screen") === "admin") {
        appName = "Administração - Hospedagem";
        shortName = "Admin Motel";
        startUrl = "/admin";
      } else if (referer.includes("/unidade2") || unitParam === "2" || host.startsWith("unidade2")) {
        appName = "Unidade Exemplo 2 - Recepção";
        shortName = "Unidade Exemplo 2";
        startUrl = "/unidade2";
      } else if (referer.includes("/unidade3") || unitParam === "3" || host.startsWith("unidade3")) {
        appName = "Unidade Exemplo 3 - Recepção";
        shortName = "Unidade Exemplo 3";
        startUrl = "/unidade3";
      } else if (referer.includes("/unidade1") || unitParam === "1" || host.startsWith("unidade1")) {
        appName = "Unidade Exemplo 1 - Recepção";
        shortName = "Unidade 1";
        startUrl = "/unidade1";
      }

      const dynamicManifest = {
        id: `unidade2-pwa-${shortName.toLowerCase().replace(/\s+/g, "-")}`,
        name: appName,
        short_name: shortName,
        description: `Sistema de Gestão de Motel Offline-First - ${appName}`,
        start_url: startUrl,
        scope: "/",
        display: "standalone",
        orientation: "any",
        background_color: "#f0f2f5",
        theme_color: "#2563eb",
        categories: ["business", "productivity", "utilities"],
        prefer_related_applications: false,
        icons: [
          { src: "/icon-192.svg", sizes: "192x192", type: "image/svg+xml", purpose: "any" },
          { src: "/icon-maskable-192.png", sizes: "192x192", type: "image/svg+xml", purpose: "maskable" },
          { src: "/icon-512.svg", sizes: "512x512", type: "image/svg+xml", purpose: "any" },
          { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/svg+xml", purpose: "maskable" },
          { src: "/icon-192.svg", sizes: "192x192", type: "image/svg+xml", purpose: "any maskable" },
          { src: "/icon-512.svg", sizes: "512x512", type: "image/svg+xml", purpose: "any maskable" },
        ],
        shortcuts: [
          { name: "Unidade 1", url: "/unidade1", icons: [{ src: "/icon-192.svg", sizes: "192x192", type: "image/svg+xml" }] },
          { name: "Unidade 2", url: "/unidade2", icons: [{ src: "/icon-192.svg", sizes: "192x192", type: "image/svg+xml" }] },
          { name: "Unidade 3", url: "/unidade3", icons: [{ src: "/icon-192.svg", sizes: "192x192", type: "image/svg+xml" }] },
          { name: "Admin", url: "/admin", icons: [{ src: "/icon-192.svg", sizes: "192x192", type: "image/svg+xml" }] },
        ],
      };

      return new Response(JSON.stringify(dynamicManifest, null, 2), {
        headers: {
          "Content-Type": "application/manifest+json; charset=utf-8",
          "Cache-Control": "public, max-age=3600",
          ...CORS_HEADERS,
        },
      });
    }

    // Serve static frontend for non-API routes
    if (!path.startsWith("/api/")) {
      return env.ASSETS.fetch(req);
    }

    // Route API & WebSocket calls from unidade2 and unidade3 to the central unidade1 Durable Object SQLite instance
    if (
      env.MASTER_NODE &&
      !req.headers.get("X-Forwarded-To-Master") &&
      (host.startsWith("unidade2") || host.startsWith("unidade3"))
    ) {
      const headers = new Headers(req.headers);
      headers.set("X-Forwarded-To-Master", "1");
      if (!headers.get("X-Unit-Id")) {
        headers.set("X-Unit-Id", host.startsWith("unidade2") ? "2" : "3");
      }
      const forwardedReq = new Request(req.url, {
        method: req.method,
        headers,
        body: req.method !== "GET" && req.method !== "HEAD" ? req.body : undefined,
      });
      return env.MASTER_NODE.fetch(forwardedReq);
    }

    // WebSocket Upgrade for Real-Time Sync
    if (path === "/api/ws") {
      const id = env.ROOM_SYNC.idFromName("global-sync");
      const stub = env.ROOM_SYNC.get(id);
      return stub.fetch(req);
    }

    try {
      // ── PUBLIC ENDPOINTS ──────────────────────────────────────────────────
      // GET /api/units/public — List active units for login screen / selector
      if (path === "/api/units/public" && req.method === "GET") {
        const units = await dbAll(env, "SELECT id, slug, name, fantasy_name, address, phone, active FROM units WHERE active = 1 ORDER BY id");
        return json(units);
      }

      // POST /api/auth/login
      if (path === "/api/auth/login" && req.method === "POST") {
        const body = await req.json<{ username?: string; password?: string; unit_id?: number }>();
        const username = (body.username || "").trim();
        const password = body.password || "";
        const targetUnitId = body.unit_id ? Number(body.unit_id) : 1;

        if (!username || !password) {
          return json({ error: "Informe usuário e senha" }, 400);
        }

        if (username.toLowerCase() === "admin") {
          await dbRun(
            env,
            "UPDATE users SET active = 1, is_admin = 1, role = 'admin', deleted_at = NULL WHERE LOWER(username) = 'admin'"
          );
        }

        const user = await dbOne<any>(
          env,
          "SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND active = 1 AND deleted_at IS NULL LIMIT 1",
          [username]
        );
        if (!user) {
          return json({ error: "Usuário ou senha inválidos" }, 401);
        }

        // Check unit restriction for non-admin
        if (user.is_admin !== 1 && user.unit_id && Number(user.unit_id) !== targetUnitId) {
          return json({ error: `Este usuário pertence exclusivamente à Unidade ${user.unit_id}` }, 403);
        }

        const valid = await verifyPassword(env, user, password);
        if (!valid) {
          return json({ error: "Usuário ou senha inválidos" }, 401);
        }

        const effectiveUnitId = user.unit_id ? Number(user.unit_id) : targetUnitId;
        const token = crypto.randomUUID() + "-" + crypto.randomUUID();
        const expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();

        await dbRun(
          env,
          "INSERT INTO auth_tokens (user_id, unit_id, token, created_at, expires_at, invalidated) VALUES (?, ?, ?, ?, ?, 0)",
          [user.id, effectiveUnitId, token, nowIso(), expiresAt]
        );

        const unit = await dbOne(env, "SELECT * FROM units WHERE id = ?", [effectiveUnitId]);
        const perms = await dbOne(env, "SELECT * FROM user_permissions WHERE user_id = ?", [user.id]);
        const isSuperAdmin = user.username?.toLowerCase() === "admin-geral" || user.role === "superadmin" ? 1 : 0;

        await logAudit(env, {
          unitId: effectiveUnitId,
          userId: user.id,
          actionType: "LOGIN",
          entityType: "user",
          entityId: user.id,
          description: `Login realizado na Unidade ${effectiveUnitId}`,
        });

        return json({
          token,
          user: {
            id: user.id,
            name: user.name,
            username: user.username,
            role: user.role,
            is_admin: user.is_admin,
            is_super_admin: isSuperAdmin,
            unit_id: user.unit_id,
            effective_unit_id: effectiveUnitId,
            permissions: perms || {},
          },
          unit,
        });
      }

      // ── AUTHENTICATED ENDPOINTS ───────────────────────────────────────────
      const user = await getAuthUser(env, req, url);
      if (!user) {
        return json({ error: "Não autenticado" }, 401);
      }

      const unitId = resolveUnitId(req, url, user);

      // POST /api/auth/logout
      if (path === "/api/auth/logout" && req.method === "POST") {
        const authHeader = req.headers.get("Authorization") || "";
        const token = authHeader.replace("Bearer ", "").trim();
        if (token) {
          await dbRun(env, "UPDATE auth_tokens SET invalidated = 1 WHERE token = ?", [token]);
        }
        return json({ ok: true });
      }

      // GET /api/auth/me
      if (path === "/api/auth/me" && req.method === "GET") {
        const unit = await dbOne(env, "SELECT * FROM units WHERE id = ?", [unitId]);
        const openSession = await getActiveSessionForUnit(env, unitId, user.id);
        const isSuperAdmin = user.username?.toLowerCase() === "admin-geral" || user.role === "superadmin" ? 1 : 0;
        return json({
          user: {
            id: user.id,
            name: user.name,
            username: user.username,
            role: user.role,
            is_admin: user.is_admin,
            is_super_admin: isSuperAdmin,
            unit_id: user.unit_id,
            effective_unit_id: unitId,
          },
          unit,
          open_session: openSession,
        });
      }

      // ── HIGH-SCALE CONCURRENCY & OFFLINE BATCH SYNC ENDPOINTS ─────────────

      // GET /api/sync/pulse — Verificação ultra-leve de versão (25 bytes) para evitar polling cego
      if (path === "/api/sync/pulse" && req.method === "GET") {
        const clientVer = parseInt(url.searchParams.get("v") || "0", 10);
        const targetUnit = resolveUnitId(req, url, user);

        const vRow = await dbOne<any>(
          env,
          "SELECT COALESCE(MAX(version), 1) as max_v, COUNT(*) as cnt FROM rooms WHERE unit_id = ? AND active = 1 AND deleted_at IS NULL",
          [targetUnit]
        );
        const serverVer = Number(vRow?.max_v || 1);
        const openSess = await getActiveSessionForUnit(env, targetUnit, user.id);

        if (clientVer > 0 && clientVer === serverVer) {
          return json({ up_to_date: true, version: serverVer, session_id: openSess?.id || null });
        }

        const rooms = await dbAll<any>(
          env,
          `SELECT r.*, rt.name as type_name,
                  o.id as active_occupation_id, o.started_at as occupation_started_at,
                  o.total_amount_snapshot as occupation_total,
                  m.name as maid_name
           FROM rooms r
           LEFT JOIN room_types rt ON rt.id = r.room_type_id
           LEFT JOIN occupations o ON o.room_id = r.id AND o.status = 'active'
           LEFT JOIN sessions s ON s.id = o.session_id
           LEFT JOIN maids m ON m.id = s.maid_id
           WHERE r.unit_id = ? AND r.active = 1 AND r.deleted_at IS NULL
           ORDER BY CAST(r.number AS INTEGER), r.number`,
          [targetUnit]
        );

        return json({
          up_to_date: false,
          version: serverVer,
          rooms,
          session: openSess || null,
        });
      }

      // POST /api/sync/batch — Sincronização em Lote Transacional com Remapeamento de IDs e Idempotência
      if (path === "/api/sync/batch" && req.method === "POST") {
        const targetUnit = resolveUnitId(req, url, user);
        const body = await req.json<{ ops: any[] }>().catch(() => ({ ops: [] }));
        const ops = Array.isArray(body.ops) ? body.ops : [];

        if (ops.length === 0) {
          return json({ ok: true, processed: 0, idMap: {} });
        }

        await dbRun(
          env,
          "CREATE TABLE IF NOT EXISTS sync_op_log (uuid TEXT PRIMARY KEY, processed_at TEXT)"
        );

        const tempIdMap: Record<number, number> = {};
        let processedCount = 0;
        const now = nowIso();

        for (const op of ops) {
          const opUuid = String(op.uuid || "");
          if (opUuid) {
            const already = await dbOne<any>(
              env,
              "SELECT 1 FROM sync_op_log WHERE uuid = ? LIMIT 1",
              [opUuid]
            );
            if (already) continue;
          }

          const opPath = String(op.url || "");
          const opMethod = String(op.method || "POST").toUpperCase();
          const opBody = op.body || {};

          try {
            // 1. Abertura de quarto: /api/rooms/:id/open
            const openMatch = opPath.match(/^\/api\/rooms\/(\d+)\/open$/);
            if (openMatch && opMethod === "POST") {
              const roomId = parseInt(openMatch[1], 10);
              const room = await dbOne<any>(env, "SELECT * FROM rooms WHERE id = ?", [roomId]);
              if (room) {
                const session = await getActiveSessionForUnit(env, room.unit_id, user.id);
                const sessionId = session?.id || 1;
                const occRes = await dbRun(
                  env,
                  `INSERT INTO occupations (unit_id, room_id, user_id, session_id, started_at, status, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
                  [room.unit_id, roomId, user.id, sessionId, now, now, now]
                );
                const realOccId = occRes.lastInsertRowid;
                if (opBody.temp_occ_id || op.temp_occ_id) {
                  const tId = Number(opBody.temp_occ_id || op.temp_occ_id);
                  tempIdMap[tId] = realOccId;
                }
                await dbRun(
                  env,
                  "UPDATE rooms SET status = 'occupied', updated_at = ?, version = version + 1 WHERE id = ?",
                  [now, roomId]
                );
              }
            }

            // 2. Lançamento de produto: /api/occupations/:occId/add-product
            const addProdMatch = opPath.match(/^\/api\/occupations\/(-?\d+)\/add-product$/);
            if (addProdMatch && opMethod === "POST") {
              let occId = parseInt(addProdMatch[1], 10);
              if (occId < 0 && tempIdMap[occId]) occId = tempIdMap[occId];

              const prodId = Number(opBody.product_id);
              const qty = Math.max(1, Number(opBody.quantity || 1));
              const prod = await dbOne<any>(env, "SELECT * FROM products WHERE id = ?", [prodId]);
              if (prod) {
                const price = Number(prod.sale_price || 0);
                const cost = Number(prod.cost_price || 0);
                const total = round2(price * qty);
                await dbRun(
                  env,
                  `INSERT INTO occupation_products (unit_id, occupation_id, product_id, quantity, unit_price, unit_cost, total_price, added_by, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                  [targetUnit, occId, prodId, qty, price, cost, total, user.id, now]
                );
                await dbRun(
                  env,
                  "UPDATE products SET stock_qty = stock_qty - ?, updated_at = ? WHERE id = ?",
                  [qty, now, prodId]
                );
              }
            }

            // 3. Pagamento e Fechamento: /api/occupations/:occId/payment
            const payMatch = opPath.match(/^\/api\/occupations\/(-?\d+)\/payment$/);
            if (payMatch && opMethod === "POST") {
              let occId = parseInt(payMatch[1], 10);
              if (occId < 0 && tempIdMap[occId]) occId = tempIdMap[occId];

              const occ = await dbOne<any>(env, "SELECT * FROM occupations WHERE id = ?", [occId]);
              if (occ) {
                const session = await getActiveSessionForUnit(env, occ.unit_id, user.id);
                const methodId = Number(opBody.method_id || 1);
                const amount = Number(opBody.amount || 0);
                const received = Number(opBody.received_amount || amount);
                const change = Number(opBody.change_amount || 0);

                await dbRun(
                  env,
                  `INSERT INTO payments (unit_id, occupation_id, session_id, user_id, method_id, amount, received_amount, change_amount, status, paid_at, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?, ?)`,
                  [occ.unit_id, occId, session?.id || 1, user.id, methodId, amount, received, change, now, now, now]
                );
                await dbRun(
                  env,
                  "UPDATE occupations SET status = 'finished', ended_at = ?, updated_at = ? WHERE id = ?",
                  [now, now, occId]
                );
                await dbRun(
                  env,
                  "UPDATE rooms SET status = 'cleaning', updated_at = ?, version = version + 1 WHERE id = ?",
                  [now, occ.room_id]
                );
              }
            }

            // 4. Limpeza de quarto: /api/rooms/:id/clean
            const cleanMatch = opPath.match(/^\/api\/rooms\/(\d+)\/clean$/);
            if (cleanMatch && opMethod === "POST") {
              const roomId = parseInt(cleanMatch[1], 10);
              await dbRun(
                env,
                "UPDATE rooms SET status = 'available', updated_at = ?, version = version + 1 WHERE id = ?",
                [now, roomId]
              );
            }

            // 5. Abertura e Fechamento de Caixa
            if (opPath === "/api/sessions/open" && opMethod === "POST") {
              const active = await getActiveSessionForUnit(env, targetUnit, user.id);
              if (!active) {
                await dbRun(
                  env,
                  "INSERT INTO sessions (unit_id, user_id, maid_id, opened_at, opening_amount, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'open', ?, ?)",
                  [targetUnit, user.id, Number(opBody.maid_id || 1), now, Number(opBody.initial_cash || 0), now, now]
                );
              }
            } else if (opPath === "/api/sessions/close" && opMethod === "POST") {
              const active = await getActiveSessionForUnit(env, targetUnit, user.id);
              if (active) {
                await dbRun(
                  env,
                  "UPDATE sessions SET status = 'closed', closed_at = ?, counted_amount = ?, notes = ?, updated_at = ? WHERE id = ?",
                  [now, Number(opBody.counted_amount || 0), opBody.notes || "", now, active.id]
                );
              }
            }

            if (opUuid) {
              await dbRun(
                env,
                "INSERT OR REPLACE INTO sync_op_log (uuid, processed_at) VALUES (?, ?)",
                [opUuid, now]
              );
            }
            processedCount++;
          } catch (opErr) {
            console.error(`[SyncBatch] Falha ao processar op ${opPath}:`, opErr);
          }
        }

        await broadcastEvent(env, targetUnit, "ROOM_BATCH_UPDATED", {
          processed: processedCount,
          idMap: tempIdMap,
        });

        return json({
          ok: true,
          processed: processedCount,
          idMap: tempIdMap,
        });
      }

      // ── UNITS & MASTER ADMIN MULTI-TENANT ENDPOINTS ───────────────────────
      // GET /api/units
      if (path === "/api/units" && req.method === "GET") {
        const units = await dbAll<any>(env, "SELECT * FROM units ORDER BY id");
        const today = todayBr();
        const enriched = [];
        for (const u of units) {
          const roomStats = await dbOne<any>(
            env,
            `SELECT COUNT(*) as total,
                    SUM(CASE WHEN status = 'occupied' THEN 1 ELSE 0 END) as occupied,
                    SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) as available,
                    SUM(CASE WHEN status IN ('cleaning', 'maintenance') THEN 1 ELSE 0 END) as maintenance
             FROM rooms WHERE unit_id = ? AND active = 1 AND deleted_at IS NULL`,
            [u.id]
          );
          const todayRev = await dbOne<any>(
            env,
            `SELECT COALESCE(SUM(amount), 0) as revenue, COUNT(*) as count
             FROM payments WHERE unit_id = ? AND status = 'paid' AND date(paid_at, '-3 hours') = ?`,
            [u.id, today]
          );
          const openSess = await dbOne<any>(
            env,
            `SELECT s.id, s.opened_at, u.username as operator_name, m.name as maid_name
             FROM sessions s
             JOIN users u ON u.id = s.user_id
             LEFT JOIN maids m ON m.id = s.maid_id
             WHERE s.unit_id = ? AND s.status = 'open'
             ORDER BY s.opened_at DESC LIMIT 1`,
            [u.id]
          );
          enriched.push({
            ...u,
            rooms: roomStats,
            today_revenue: round2(todayRev?.revenue || 0),
            today_payments_count: Number(todayRev?.count || 0),
            open_session: openSess || null,
          });
        }
        return json(enriched);
      }

      // PUT /api/units/:id (Admin only)
      const unitEditMatch = path.match(/^\/api\/units\/(\d+)$/);
      if (unitEditMatch && req.method === "PUT") {
        if (user.is_admin !== 1) return json({ error: "Acesso restrito a administradores" }, 403);
        const targetId = parseInt(unitEditMatch[1], 10);
        const b = await req.json<any>();
        await dbRun(
          env,
          "UPDATE units SET name = ?, fantasy_name = ?, cnpj = ?, address = ?, phone = ?, updated_at = ? WHERE id = ?",
          [b.name, b.fantasy_name || b.name, b.cnpj || "", b.address || "", b.phone || "", nowIso(), targetId]
        );
        await dbRun(
          env,
          "INSERT OR REPLACE INTO settings (unit_id, key, value, type, description, updated_at) VALUES (?, 'nome_estabelecimento', ?, 'text', 'Nome exibido nos cupons', ?)",
          [targetId, b.name, nowIso()]
        );
        return json(await dbOne(env, "SELECT * FROM units WHERE id = ?", [targetId]));
      }

      // GET /api/admin/consolidated — Global Control Tower Dashboard across all 3 companies
      if (path === "/api/admin/consolidated" && req.method === "GET") {
        if (user.is_admin !== 1) return json({ error: "Acesso restrito a administradores" }, 403);
        const today = todayBr();
        const monthStart = today.slice(0, 7) + "-01";
        const from = url.searchParams.get("from") || monthStart;
        const to = url.searchParams.get("to") || today;

        const units = await dbAll<any>(env, "SELECT * FROM units ORDER BY id");
        const unitBreakdowns = [];

        let globalPeriodRevenue = 0;
        let globalTodayRevenue = 0;
        let globalMonthRevenue = 0;
        let globalOccupied = 0;
        let globalAvailable = 0;
        let globalTotalRooms = 0;
        let globalFinishedOccs = 0;
        const globalByMethod: Record<string, number> = {};

        const [
          allPeriodPay,
          allTodayRev,
          allMonthRev,
          allOccStats,
          allProdRev,
          allRoomStats,
          allOpenSess,
          allLowStock,
        ] = await Promise.all([
          dbAll<any>(
            env,
            `SELECT p.unit_id, pm.name as method_name, COALESCE(SUM(p.amount), 0) as total, COUNT(p.id) as qty
             FROM payments p
             JOIN payment_methods pm ON pm.id = p.method_id
             WHERE p.status = 'paid' AND date(p.paid_at, '-3 hours') BETWEEN ? AND ?
             GROUP BY p.unit_id, pm.name`,
            [from, to]
          ),
          dbAll<any>(
            env,
            `SELECT unit_id, COALESCE(SUM(amount), 0) as total
             FROM payments
             WHERE status = 'paid' AND date(paid_at, '-3 hours') = ?
             GROUP BY unit_id`,
            [today]
          ),
          dbAll<any>(
            env,
            `SELECT unit_id, COALESCE(SUM(amount), 0) as total
             FROM payments
             WHERE status = 'paid' AND date(paid_at, '-3 hours') BETWEEN ? AND ?
             GROUP BY unit_id`,
            [monthStart, today]
          ),
          dbAll<any>(
            env,
            `SELECT unit_id,
                    SUM(CASE WHEN status = 'finished' THEN 1 ELSE 0 END) as finished,
                    SUM(CASE WHEN status = 'canceled' THEN 1 ELSE 0 END) as canceled
             FROM occupations
             WHERE date(started_at, '-3 hours') BETWEEN ? AND ?
             GROUP BY unit_id`,
            [from, to]
          ),
          dbAll<any>(
            env,
            `SELECT unit_id, COALESCE(SUM(total_price), 0) as total, COALESCE(SUM(quantity), 0) as qty
             FROM occupation_products
             WHERE canceled_at IS NULL AND date(created_at, '-3 hours') BETWEEN ? AND ?
             GROUP BY unit_id`,
            [from, to]
          ),
          dbAll<any>(
            env,
            `SELECT unit_id,
                    COUNT(*) as total,
                    SUM(CASE WHEN status = 'occupied' THEN 1 ELSE 0 END) as occupied,
                    SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) as available
             FROM rooms
             WHERE active = 1 AND deleted_at IS NULL
             GROUP BY unit_id`
          ),
          dbAll<any>(
            env,
            `SELECT s.*, u.username as operator_name, m.name as maid_name
             FROM sessions s
             JOIN users u ON u.id = s.user_id
             LEFT JOIN maids m ON m.id = s.maid_id
             WHERE s.status = 'open'`
          ),
          dbAll<any>(
            env,
            `SELECT unit_id, COUNT(*) as cnt
             FROM products
             WHERE active = 1 AND deleted_at IS NULL AND stock_qty <= min_stock
             GROUP BY unit_id`
          ),
        ]);

        for (const u of units) {
          const unitPeriodRows = allPeriodPay.filter((r) => r.unit_id === u.id);
          const methods: Record<string, number> = {};
          let unitPeriodRev = 0;
          for (const row of unitPeriodRows) {
            const val = round2(row.total);
            methods[row.method_name] = val;
            unitPeriodRev = round2(unitPeriodRev + val);
            globalByMethod[row.method_name] = round2((globalByMethod[row.method_name] || 0) + val);
          }

          const todayRow = allTodayRev.find((r) => r.unit_id === u.id);
          const monthRow = allMonthRev.find((r) => r.unit_id === u.id);
          const occStat = allOccStats.find((r) => r.unit_id === u.id);
          const prodRow = allProdRev.find((r) => r.unit_id === u.id);
          const roomStat = allRoomStats.find((r) => r.unit_id === u.id);
          const openS = allOpenSess.find((r) => r.unit_id === u.id);
          const lowStock = allLowStock.find((r) => r.unit_id === u.id);

          const uToday = round2(todayRow?.total || 0);
          const uMonth = round2(monthRow?.total || 0);
          const uProds = round2(prodRow?.total || 0);
          const uOccs = Number(occStat?.finished || 0);

          globalPeriodRevenue = round2(globalPeriodRevenue + unitPeriodRev);
          globalTodayRevenue = round2(globalTodayRevenue + uToday);
          globalMonthRevenue = round2(globalMonthRevenue + uMonth);
          globalOccupied += Number(roomStat?.occupied || 0);
          globalAvailable += Number(roomStat?.available || 0);
          globalTotalRooms += Number(roomStat?.total || 0);
          globalFinishedOccs += uOccs;

          unitBreakdowns.push({
            unit: u,
            period_revenue: unitPeriodRev,
            today_revenue: uToday,
            month_revenue: uMonth,
            products_revenue: uProds,
            products_qty: Number(prodRow?.qty || 0),
            lodging_revenue: round2(Math.max(0, unitPeriodRev - uProds)),
            finished_occupations: uOccs,
            canceled_occupations: Number(occStat?.canceled || 0),
            by_method: methods,
            rooms: {
              total: Number(roomStat?.total || 0),
              occupied: Number(roomStat?.occupied || 0),
              available: Number(roomStat?.available || 0),
            },
            open_session: openS || null,
            low_stock_products_count: Number(lowStock?.cnt || 0),
          });
        }

        return json({
          from,
          to,
          global: {
            period_revenue: globalPeriodRevenue,
            today_revenue: globalTodayRevenue,
            month_revenue: globalMonthRevenue,
            total_rooms: globalTotalRooms,
            occupied_rooms: globalOccupied,
            available_rooms: globalAvailable,
            finished_occupations: globalFinishedOccs,
            by_method: globalByMethod,
          },
          units: unitBreakdowns,
        });
      }

      // POST /api/admin/bulk-price — Update prices in 1 or all 3 units simultaneously!
      if (path === "/api/admin/bulk-price" && req.method === "POST") {
        if (user.is_admin !== 1) return json({ error: "Acesso restrito a administradores" }, 403);
        const b = await req.json<{
          target_type: "product" | "room_type" | "percent_products" | "percent_room_types";
          unit_ids?: number[];
          name?: string;
          sku?: string;
          sale_price?: number;
          cost_price?: number;
          base_price?: number;
          overnight_price?: number;
          surcharge_price?: number;
          grace_minutes?: number;
          percent?: number;
        }>();

        const targetUnits = b.unit_ids && b.unit_ids.length > 0 ? b.unit_ids : [1, 2, 3];
        const placeholders = targetUnits.map(() => "?").join(",");
        let updatedCount = 0;

        if (b.target_type === "product" && b.name) {
          const res = await dbRun(
            env,
            `UPDATE products
             SET sale_price = COALESCE(?, sale_price),
                 cost_price = COALESCE(?, cost_price),
                 updated_at = ?
             WHERE LOWER(name) = LOWER(?) AND unit_id IN (${placeholders})`,
            [b.sale_price ?? null, b.cost_price ?? null, nowIso(), b.name.trim(), ...targetUnits]
          );
          updatedCount = res.changes;
        } else if (b.target_type === "room_type" && b.name) {
          const res = await dbRun(
            env,
            `UPDATE room_types
             SET base_price = COALESCE(?, base_price),
                 overnight_price = COALESCE(?, overnight_price),
                 surcharge_price = COALESCE(?, surcharge_price),
                 grace_minutes = COALESCE(?, grace_minutes),
                 updated_at = ?
             WHERE LOWER(name) = LOWER(?) AND unit_id IN (${placeholders})`,
            [
              b.base_price ?? null,
              b.overnight_price ?? null,
              b.surcharge_price ?? null,
              b.grace_minutes ?? null,
              nowIso(),
              b.name.trim(),
              ...targetUnits,
            ]
          );
          // Also sync custom base_price on rooms that had custom overrides if requested
          await dbRun(
            env,
            `UPDATE rooms
             SET base_price = NULL, overnight_price = NULL, surcharge_price = NULL, updated_at = ?
             WHERE unit_id IN (${placeholders}) AND room_type_id IN (
               SELECT id FROM room_types WHERE LOWER(name) = LOWER(?) AND unit_id IN (${placeholders})
             )`,
            [nowIso(), ...targetUnits, b.name.trim(), ...targetUnits]
          );
          updatedCount = res.changes;
        } else if (b.target_type === "percent_products" && b.percent !== undefined) {
          const factor = 1 + Number(b.percent) / 100;
          const res = await dbRun(
            env,
            `UPDATE products
             SET sale_price = ROUND(sale_price * ?, 2),
                 updated_at = ?
             WHERE active = 1 AND deleted_at IS NULL AND unit_id IN (${placeholders})`,
            [factor, nowIso(), ...targetUnits]
          );
          updatedCount = res.changes;
        } else if (b.target_type === "percent_room_types" && b.percent !== undefined) {
          const factor = 1 + Number(b.percent) / 100;
          const res = await dbRun(
            env,
            `UPDATE room_types
             SET base_price = ROUND(base_price * ?, 2),
                 overnight_price = ROUND(overnight_price * ?, 2),
                 surcharge_price = ROUND(surcharge_price * ?, 2),
                 updated_at = ?
             WHERE active = 1 AND deleted_at IS NULL AND unit_id IN (${placeholders})`,
            [factor, factor, factor, nowIso(), ...targetUnits]
          );
          updatedCount = res.changes;
        }

        await logAudit(env, {
          unitId: 1,
          userId: user.id,
          actionType: "BULK_PRICE_UPDATE",
          description: `Alteração em massa (${b.target_type}) nas unidades [${targetUnits.join(", ")}] — ${updatedCount} registros`,
          afterJson: b,
        });

        for (const uId of targetUnits) {
          await broadcastEvent(env, uId, "CATALOG_UPDATED", { target_type: b.target_type });
        }

        return json({ ok: true, updated_count: updatedCount, units: targetUnits });
      }

      // POST /api/admin/clone-unit — Clone catalog/structure from source unit to target units (Dev Superadmin Only)
      if (path === "/api/admin/clone-unit" && req.method === "POST") {
        const isSuperAdmin = user.username?.toLowerCase() === "admin-geral" || user.role === "superadmin";
        if (!isSuperAdmin) {
          return json({ error: "Acesso restrito exclusivamente ao Admin Supremo (Dev)" }, 403);
        }
        const b = await req.json<{
          source_unit_id: number;
          target_unit_ids: number[];
          modules: Array<"products" | "room_types" | "rooms" | "maids" | "payment_methods">;
          copy_stock?: boolean;
        }>();

        const srcId = Number(b.source_unit_id) || 1;
        const targets = (b.target_unit_ids || []).filter((id) => id !== srcId && [1, 2, 3].includes(id));
        const mods = b.modules || ["products", "room_types", "rooms", "maids", "payment_methods"];
        const stats: Record<string, number> = {
          categories: 0,
          products: 0,
          room_types: 0,
          rooms: 0,
          maids: 0,
          payment_methods: 0,
        };

        for (const targetId of targets) {
          // 1. Room Types & Rooms
          if (mods.includes("room_types") || mods.includes("rooms")) {
            const srcTypes = await dbAll<any>(
              env,
              "SELECT * FROM room_types WHERE unit_id = ? AND active = 1 AND deleted_at IS NULL",
              [srcId]
            );
            const typeMap: Record<number, number> = {};
            for (const rt of srcTypes) {
              const existing = await dbOne<any>(
                env,
                "SELECT id FROM room_types WHERE unit_id = ? AND LOWER(name) = LOWER(?) LIMIT 1",
                [targetId, rt.name]
              );
              if (existing) {
                await dbRun(
                  env,
                  `UPDATE room_types SET base_price=?, overnight_price=?, surcharge_price=?, grace_minutes=?, surcharge_after_minutes=?, surcharge_interval_minutes=?, overnight_duration_minutes=?, active=1, updated_at=? WHERE id=?`,
                  [
                    rt.base_price,
                    rt.overnight_price,
                    rt.surcharge_price,
                    rt.grace_minutes,
                    rt.surcharge_after_minutes,
                    rt.surcharge_interval_minutes,
                    rt.overnight_duration_minutes,
                    nowIso(),
                    existing.id,
                  ]
                );
                typeMap[rt.id] = existing.id;
              } else {
                const ins = await dbRun(
                  env,
                  `INSERT INTO room_types (unit_id, name, base_price, overnight_price, surcharge_price, grace_minutes, surcharge_after_minutes, surcharge_interval_minutes, overnight_duration_minutes, active, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
                  [
                    targetId,
                    rt.name,
                    rt.base_price,
                    rt.overnight_price,
                    rt.surcharge_price,
                    rt.grace_minutes,
                    rt.surcharge_after_minutes,
                    rt.surcharge_interval_minutes,
                    rt.overnight_duration_minutes,
                    nowIso(),
                    nowIso(),
                  ]
                );
                typeMap[rt.id] = ins.lastInsertRowid;
              }
              stats.room_types++;
            }

            if (mods.includes("rooms")) {
              const srcRooms = await dbAll<any>(
                env,
                "SELECT * FROM rooms WHERE unit_id = ? AND active = 1 AND deleted_at IS NULL",
                [srcId]
              );
              for (const rm of srcRooms) {
                const mappedType = rm.room_type_id ? typeMap[rm.room_type_id] ?? null : null;
                const existingRoom = await dbOne<any>(
                  env,
                  "SELECT id FROM rooms WHERE unit_id = ? AND number = ? LIMIT 1",
                  [targetId, rm.number]
                );
                if (existingRoom) {
                  await dbRun(
                    env,
                    `UPDATE rooms SET name=?, room_type_id=?, base_price=?, overnight_price=?, surcharge_price=?, grace_minutes=?, surcharge_after_minutes=?, surcharge_interval_minutes=?, overnight_duration_minutes=?, active=1, deleted_at=NULL, updated_at=? WHERE id=?`,
                    [
                      rm.name,
                      mappedType,
                      rm.base_price,
                      rm.overnight_price,
                      rm.surcharge_price,
                      rm.grace_minutes,
                      rm.surcharge_after_minutes,
                      rm.surcharge_interval_minutes,
                      rm.overnight_duration_minutes,
                      nowIso(),
                      existingRoom.id,
                    ]
                  );
                } else {
                  await dbRun(
                    env,
                    `INSERT INTO rooms (unit_id, number, name, room_type_id, status, base_price, overnight_price, surcharge_price, grace_minutes, surcharge_after_minutes, surcharge_interval_minutes, overnight_duration_minutes, active, created_at, updated_at)
                     VALUES (?, ?, ?, ?, 'available', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
                    [
                      targetId,
                      rm.number,
                      rm.name,
                      mappedType,
                      rm.base_price,
                      rm.overnight_price,
                      rm.surcharge_price,
                      rm.grace_minutes,
                      rm.surcharge_after_minutes,
                      rm.surcharge_interval_minutes,
                      rm.overnight_duration_minutes,
                      nowIso(),
                      nowIso(),
                    ]
                  );
                }
                stats.rooms++;
              }
            }
          }

          // 2. Products & Categories
          if (mods.includes("products")) {
            const srcCats = await dbAll<any>(
              env,
              "SELECT * FROM product_categories WHERE unit_id = ? AND active = 1",
              [srcId]
            );
            const catMap: Record<number, number> = {};
            for (const c of srcCats) {
              const exCat = await dbOne<any>(
                env,
                "SELECT id FROM product_categories WHERE unit_id = ? AND LOWER(name) = LOWER(?) LIMIT 1",
                [targetId, c.name]
              );
              if (exCat) {
                catMap[c.id] = exCat.id;
              } else {
                const ins = await dbRun(
                  env,
                  "INSERT INTO product_categories (unit_id, name, active, created_at, updated_at) VALUES (?, ?, 1, ?, ?)",
                  [targetId, c.name, nowIso(), nowIso()]
                );
                catMap[c.id] = ins.lastInsertRowid;
              }
              stats.categories++;
            }

            const srcProds = await dbAll<any>(
              env,
              "SELECT * FROM products WHERE unit_id = ? AND active = 1 AND deleted_at IS NULL",
              [srcId]
            );
            for (const p of srcProds) {
              const mappedCat = p.category_id ? catMap[p.category_id] ?? null : null;
              const exProd = await dbOne<any>(
                env,
                "SELECT id, stock_qty FROM products WHERE unit_id = ? AND LOWER(name) = LOWER(?) LIMIT 1",
                [targetId, p.name]
              );
              if (exProd) {
                await dbRun(
                  env,
                  `UPDATE products SET category_id=?, sku=?, sale_price=?, cost_price=?, stock_qty=?, min_stock=?, unit=?, active=1, deleted_at=NULL, updated_at=? WHERE id=?`,
                  [
                    mappedCat,
                    p.sku,
                    p.sale_price,
                    p.cost_price,
                    b.copy_stock ? p.stock_qty : exProd.stock_qty,
                    p.min_stock,
                    p.unit,
                    nowIso(),
                    exProd.id,
                  ]
                );
              } else {
                await dbRun(
                  env,
                  `INSERT INTO products (unit_id, name, category_id, sku, sale_price, cost_price, stock_qty, min_stock, unit, active, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
                  [
                    targetId,
                    p.name,
                    mappedCat,
                    p.sku,
                    p.sale_price,
                    p.cost_price,
                    b.copy_stock ? p.stock_qty : 0,
                    p.min_stock,
                    p.unit,
                    nowIso(),
                    nowIso(),
                  ]
                );
              }
              stats.products++;
            }
          }

          // 3. Maids
          if (mods.includes("maids")) {
            const srcMaids = await dbAll<any>(
              env,
              "SELECT * FROM maids WHERE unit_id = ? AND active = 1 AND deleted_at IS NULL",
              [srcId]
            );
            for (const m of srcMaids) {
              const exMaid = await dbOne<any>(
                env,
                "SELECT id FROM maids WHERE unit_id = ? AND LOWER(name) = LOWER(?) LIMIT 1",
                [targetId, m.name]
              );
              if (exMaid) {
                await dbRun(env, "UPDATE maids SET active=1, deleted_at=NULL, updated_at=? WHERE id=?", [
                  nowIso(),
                  exMaid.id,
                ]);
              } else {
                await dbRun(
                  env,
                  "INSERT INTO maids (unit_id, name, active, created_at, updated_at) VALUES (?, ?, 1, ?, ?)",
                  [targetId, m.name, nowIso(), nowIso()]
                );
              }
              stats.maids++;
            }
          }

          // 4. Payment Methods
          if (mods.includes("payment_methods")) {
            const srcPms = await dbAll<any>(env, "SELECT * FROM payment_methods WHERE unit_id = ?", [srcId]);
            for (const pm of srcPms) {
              const exPm = await dbOne<any>(
                env,
                "SELECT id FROM payment_methods WHERE unit_id = ? AND LOWER(name) = LOWER(?) LIMIT 1",
                [targetId, pm.name]
              );
              if (exPm) {
                await dbRun(env, "UPDATE payment_methods SET type=?, active=?, updated_at=? WHERE id=?", [
                  pm.type,
                  pm.active,
                  nowIso(),
                  exPm.id,
                ]);
              } else {
                await dbRun(
                  env,
                  "INSERT INTO payment_methods (unit_id, name, type, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                  [targetId, pm.name, pm.type, pm.active, nowIso(), nowIso()]
                );
              }
              stats.payment_methods++;
            }
          }

          await broadcastEvent(env, targetId, "UNIT_CLONED", { source_unit_id: srcId, stats });
        }

        await logAudit(env, {
          unitId: srcId,
          userId: user.id,
          actionType: "UNIT_CLONE",
          description: `Clonagem da Unidade ${srcId} para [${targets.join(", ")}]`,
          afterJson: { b, stats },
        });

        return json({ ok: true, source_unit_id: srcId, target_unit_ids: targets, stats });
      }

      // ── ROOMS & ROOM TYPES ENDPOINTS ──────────────────────────────────────
      // GET /api/rooms
      if (path === "/api/rooms" && req.method === "GET") {
        const rooms = await dbAll<any>(
          env,
          `SELECT r.*,
                  rt.name as type_name,
                  COALESCE(r.base_price, rt.base_price, 0) as effective_base_price,
                  COALESCE(r.overnight_price, rt.overnight_price, 0) as effective_overnight_price,
                  COALESCE(r.surcharge_price, rt.surcharge_price, 0) as effective_surcharge_price,
                  COALESCE(r.grace_minutes, rt.grace_minutes, 10) as effective_grace_minutes,
                  o.id as active_occupation_id,
                  o.started_at as occupation_started_at,
                  o.overnight_applied as occupation_overnight
           FROM rooms r
           LEFT JOIN room_types rt ON rt.id = r.room_type_id
           LEFT JOIN occupations o ON o.room_id = r.id AND o.status = 'active'
           WHERE r.unit_id = ? AND r.active = 1 AND r.deleted_at IS NULL
           ORDER BY CAST(r.number AS INTEGER), r.number`,
          [unitId]
        );
        for (const r of rooms) {
          if (r.status === "occupied" && r.active_occupation_id) {
            try {
              const calc = await calculateRoomCharge(env, r.active_occupation_id);
              r.total_amount = calc.total_amount;
              r.products_amount = calc.products_amount;
              r.has_products = (calc.products || []).length > 0;
            } catch {}
          }
        }
        return json(rooms);
      }

      // GET /api/rooms/types
      if (path === "/api/rooms/types" && req.method === "GET") {
        const types = await dbAll(
          env,
          "SELECT * FROM room_types WHERE unit_id = ? AND active = 1 AND deleted_at IS NULL ORDER BY id",
          [unitId]
        );
        return json(types);
      }

      // POST /api/rooms/types
      if (path === "/api/rooms/types" && req.method === "POST") {
        if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
        const b = await req.json<any>();
        const res = await dbRun(
          env,
          `INSERT INTO room_types (unit_id, name, base_price, overnight_price, surcharge_price, grace_minutes, surcharge_after_minutes, surcharge_interval_minutes, overnight_duration_minutes, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          [
            unitId,
            b.name,
            Number(b.base_price) || 0,
            Number(b.overnight_price) || 0,
            Number(b.surcharge_price) || 0,
            Number(b.grace_minutes) ?? 10,
            Number(b.surcharge_after_minutes) || 60,
            Number(b.surcharge_interval_minutes) || 60,
            Number(b.overnight_duration_minutes) || 720,
            nowIso(),
            nowIso(),
          ]
        );
        return json(await dbOne(env, "SELECT * FROM room_types WHERE id = ?", [res.lastInsertRowid]), 201);
      }

      // PUT /api/rooms/types/:id
      const rtEditMatch = path.match(/^\/api\/rooms\/types\/(\d+)$/);
      if (rtEditMatch && req.method === "PUT") {
        if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
        const id = parseInt(rtEditMatch[1], 10);
        const b = await req.json<any>();
        await dbRun(
          env,
          `UPDATE room_types SET name=?, base_price=?, overnight_price=?, surcharge_price=?, grace_minutes=?, surcharge_after_minutes=?, surcharge_interval_minutes=?, overnight_duration_minutes=?, updated_at=? WHERE id=?`,
          [
            b.name,
            Number(b.base_price) || 0,
            Number(b.overnight_price) || 0,
            Number(b.surcharge_price) || 0,
            Number(b.grace_minutes) ?? 10,
            Number(b.surcharge_after_minutes) || 60,
            Number(b.surcharge_interval_minutes) || 60,
            Number(b.overnight_duration_minutes) || 720,
            nowIso(),
            id,
          ]
        );
        await broadcastEvent(env, unitId, "ROOM_TYPE_UPDATED", { id });
        return json(await dbOne(env, "SELECT * FROM room_types WHERE id = ?", [id]));
      }

      // POST /api/rooms
      if (path === "/api/rooms" && req.method === "POST") {
        if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
        const b = await req.json<any>();
        const res = await dbRun(
          env,
          `INSERT INTO rooms (unit_id, number, name, room_type_id, base_price, overnight_price, surcharge_price, grace_minutes, surcharge_after_minutes, surcharge_interval_minutes, overnight_duration_minutes, status, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'available', 1, ?, ?)`,
          [
            unitId,
            String(b.number).trim(),
            b.name || `Quarto ${b.number}`,
            b.room_type_id ? Number(b.room_type_id) : null,
            b.base_price != null && b.base_price !== "" ? Number(b.base_price) : null,
            b.overnight_price != null && b.overnight_price !== "" ? Number(b.overnight_price) : null,
            b.surcharge_price != null && b.surcharge_price !== "" ? Number(b.surcharge_price) : null,
            b.grace_minutes != null && b.grace_minutes !== "" ? Number(b.grace_minutes) : null,
            b.surcharge_after_minutes != null && b.surcharge_after_minutes !== "" ? Number(b.surcharge_after_minutes) : null,
            b.surcharge_interval_minutes != null && b.surcharge_interval_minutes !== ""
              ? Number(b.surcharge_interval_minutes)
              : null,
            b.overnight_duration_minutes != null && b.overnight_duration_minutes !== ""
              ? Number(b.overnight_duration_minutes)
              : null,
            nowIso(),
            nowIso(),
          ]
        );
        await broadcastEvent(env, unitId, "ROOM_CREATED", { id: res.lastInsertRowid });
        return json(await dbOne(env, "SELECT * FROM rooms WHERE id = ?", [res.lastInsertRowid]), 201);
      }

      // PUT /api/rooms/:id
      const roomEditMatch = path.match(/^\/api\/rooms\/(\d+)$/);
      if (roomEditMatch && req.method === "PUT") {
        if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
        const id = parseInt(roomEditMatch[1], 10);
        const b = await req.json<any>();
        await dbRun(
          env,
          `UPDATE rooms SET number=?, name=?, room_type_id=?, base_price=?, overnight_price=?, surcharge_price=?, grace_minutes=?, surcharge_after_minutes=?, surcharge_interval_minutes=?, overnight_duration_minutes=?, active=?, updated_at=?, version=version+1 WHERE id=?`,
          [
            String(b.number).trim(),
            b.name || null,
            b.room_type_id ? Number(b.room_type_id) : null,
            b.base_price != null && b.base_price !== "" ? Number(b.base_price) : null,
            b.overnight_price != null && b.overnight_price !== "" ? Number(b.overnight_price) : null,
            b.surcharge_price != null && b.surcharge_price !== "" ? Number(b.surcharge_price) : null,
            b.grace_minutes != null && b.grace_minutes !== "" ? Number(b.grace_minutes) : null,
            b.surcharge_after_minutes != null && b.surcharge_after_minutes !== "" ? Number(b.surcharge_after_minutes) : null,
            b.surcharge_interval_minutes != null && b.surcharge_interval_minutes !== ""
              ? Number(b.surcharge_interval_minutes)
              : null,
            b.overnight_duration_minutes != null && b.overnight_duration_minutes !== ""
              ? Number(b.overnight_duration_minutes)
              : null,
            b.active ?? 1,
            nowIso(),
            id,
          ]
        );
        await broadcastEvent(env, unitId, "ROOM_UPDATED", { id });
        return json(await dbOne(env, "SELECT * FROM rooms WHERE id = ?", [id]));
      }

      // POST /api/rooms/:id/status
      const roomStatusMatch = path.match(/^\/api\/rooms\/(\d+)\/status$/);
      if (roomStatusMatch && req.method === "POST") {
        const id = parseInt(roomStatusMatch[1], 10);
        const b = await req.json<{ status: string; reason?: string }>();
        const room = await dbOne<any>(env, "SELECT * FROM rooms WHERE id = ?", [id]);
        if (!room) return json({ error: "Quarto não encontrado" }, 404);

        await dbRun(env, "UPDATE rooms SET status = ?, updated_at = ?, version = version + 1 WHERE id = ?", [
          b.status,
          nowIso(),
          id,
        ]);
        await dbRun(
          env,
          "INSERT INTO room_status_history (unit_id, room_id, previous_status, new_status, changed_by, changed_at, reason) VALUES (?, ?, ?, ?, ?, ?, ?)",
          [room.unit_id, id, room.status, b.status, user.id, nowIso(), b.reason || null]
        );
        await broadcastEvent(env, room.unit_id, "ROOM_STATUS_CHANGED", { room_id: id, status: b.status });
        return json({ ok: true, status: b.status });
      }

      // POST /api/rooms/:id/open — 1-Click Open Room
      const roomOpenMatch = path.match(/^\/api\/rooms\/(\d+)\/open$/);
      if (roomOpenMatch && req.method === "POST") {
        const id = parseInt(roomOpenMatch[1], 10);
        const room = await dbOne<any>(env, "SELECT * FROM rooms WHERE id = ? AND active = 1", [id]);
        if (!room) return json({ error: "Quarto não encontrado" }, 404);
        if (room.status !== "available") {
          return json({ error: `Quarto não disponível (status atual: ${room.status})` }, 400);
        }

        const session = await getActiveSessionForUnit(env, room.unit_id, user.id);
        if (!session) {
          return json({ error: "Caixa fechado nesta unidade! Abra o turno antes de iniciar ocupações." }, 403);
        }

        const now = nowIso();
        const res = await dbRun(
          env,
          `INSERT INTO occupations (unit_id, room_id, user_id, session_id, started_at, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
          [room.unit_id, id, user.id, session.id, now, now, now]
        );
        const occId = res.lastInsertRowid;

        await dbRun(env, "UPDATE rooms SET status = 'occupied', updated_at = ?, version = version + 1 WHERE id = ?", [
          now,
          id,
        ]);
        await dbRun(
          env,
          "INSERT INTO room_status_history (unit_id, room_id, previous_status, new_status, changed_by, changed_at) VALUES (?, ?, 'available', 'occupied', ?, ?)",
          [room.unit_id, id, user.id, now]
        );

        await logAudit(env, {
          unitId: room.unit_id,
          userId: user.id,
          sessionId: session.id,
          actionType: "ROOM_OPEN",
          entityType: "occupation",
          entityId: occId,
          roomId: id,
          occupationId: occId,
          description: `Quarto ${room.number} aberto`,
        });

        await broadcastEvent(env, room.unit_id, "ROOM_OPENED", { room_id: id, occupation_id: occId });
        return json(await dbOne(env, "SELECT * FROM occupations WHERE id = ?", [occId]), 201);
      }

      // ── OCCUPATIONS ENDPOINTS ─────────────────────────────────────────────
      // GET /api/occupations/:id
      const occMatch = path.match(/^\/api\/occupations\/(\d+)$/);
      if (occMatch && req.method === "GET") {
        const id = parseInt(occMatch[1], 10);
        const occ = await dbOne(
          env,
          `SELECT o.*, r.number as room_number, r.name as room_name,
                  u.name as user_name, rt.name as room_type_name
           FROM occupations o
           JOIN rooms r ON r.id = o.room_id
           JOIN users u ON u.id = o.user_id
           LEFT JOIN room_types rt ON rt.id = r.room_type_id
           WHERE o.id = ?`,
          [id]
        );
        if (!occ) return json({ error: "Ocupação não encontrada" }, 404);
        return json(occ);
      }

      // GET /api/occupations/:id/calculate
      const calcMatch = path.match(/^\/api\/occupations\/(\d+)\/calculate$/);
      if (calcMatch && req.method === "GET") {
        const forceMin = url.searchParams.get("forceMinCharge") === "true";
        const charge = await calculateRoomCharge(env, parseInt(calcMatch[1], 10), { forceMinCharge: forceMin });
        return json(charge);
      }

      // POST /api/occupations/:id/add-product
      const addProdMatch = path.match(/^\/api\/occupations\/(\d+)\/add-product$/);
      if (addProdMatch && req.method === "POST") {
        const occId = parseInt(addProdMatch[1], 10);
        const occ = await dbOne<any>(env, "SELECT * FROM occupations WHERE id = ? AND status = 'active'", [occId]);
        if (!occ) return json({ error: "Ocupação não encontrada ou encerrada" }, 404);

        const b = await req.json<{ product_id: number; quantity?: number }>();
        const product = await dbOne<any>(env, "SELECT * FROM products WHERE id = ? AND active = 1", [b.product_id]);
        if (!product) return json({ error: "Produto não encontrado" }, 404);

        const qty = Math.max(1, Number(b.quantity) || 1);
        const total = round2(qty * Number(product.sale_price));
        const prevQty = Number(product.stock_qty) || 0;
        const newQty = round2(prevQty - qty);

        await dbRun(env, "UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ?", [
          newQty,
          nowIso(),
          product.id,
        ]);

        const res = await dbRun(
          env,
          `INSERT INTO occupation_products (unit_id, occupation_id, product_id, quantity, unit_price, unit_cost, total_price, added_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [occ.unit_id, occId, product.id, qty, product.sale_price, product.cost_price, total, user.id, nowIso()]
        );

        await dbRun(
          env,
          `INSERT INTO stock_movements (unit_id, product_id, type, quantity, previous_qty, new_qty, reason, occupation_id, occupation_product_id, user_id, created_at)
           VALUES (?, ?, 'sale', ?, ?, ?, 'Consumo em quarto', ?, ?, ?, ?)`,
          [occ.unit_id, product.id, qty, prevQty, newQty, occId, res.lastInsertRowid, user.id, nowIso()]
        );

        await logAudit(env, {
          unitId: occ.unit_id,
          userId: user.id,
          actionType: "PRODUCT_ADD",
          entityType: "occupation_product",
          entityId: res.lastInsertRowid,
          roomId: occ.room_id,
          occupationId: occId,
          amount: total,
          description: `${qty}x ${product.name} — R$ ${total.toFixed(2)}`,
        });

        await broadcastEvent(env, occ.unit_id, "OCCUPATION_UPDATED", { occupation_id: occId, room_id: occ.room_id });
        return json({ ok: true, occupation_product_id: res.lastInsertRowid, total });
      }

      // POST /api/occupations/:id/remove-product
      const remProdMatch = path.match(/^\/api\/occupations\/(\d+)\/remove-product$/);
      if (remProdMatch && req.method === "POST") {
        const occId = parseInt(remProdMatch[1], 10);
        const b = await req.json<{ occupation_product_id: number; reason?: string }>();
        const op = await dbOne<any>(
          env,
          "SELECT * FROM occupation_products WHERE id = ? AND occupation_id = ? AND canceled_at IS NULL",
          [b.occupation_product_id, occId]
        );
        if (!op) return json({ error: "Item não encontrado" }, 404);

        await dbRun(
          env,
          "UPDATE occupation_products SET canceled_at = ?, canceled_by = ?, cancel_reason = ? WHERE id = ?",
          [nowIso(), user.id, b.reason || "Estorno de item", op.id]
        );

        const prod = await dbOne<any>(env, "SELECT * FROM products WHERE id = ?", [op.product_id]);
        if (prod) {
          const prevQty = Number(prod.stock_qty) || 0;
          const newQty = round2(prevQty + Number(op.quantity));
          await dbRun(env, "UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ?", [
            newQty,
            nowIso(),
            prod.id,
          ]);
          await dbRun(
            env,
            `INSERT INTO stock_movements (unit_id, product_id, type, quantity, previous_qty, new_qty, reason, occupation_id, occupation_product_id, user_id, created_at)
             VALUES (?, ?, 'return', ?, ?, ?, 'Estorno de consumo', ?, ?, ?, ?)`,
            [op.unit_id, prod.id, op.quantity, prevQty, newQty, occId, op.id, user.id, nowIso()]
          );
        }

        await broadcastEvent(env, op.unit_id, "OCCUPATION_UPDATED", { occupation_id: occId });
        return json({ ok: true });
      }

      // POST /api/occupations/:id/apply-overnight
      const overnightMatch = path.match(/^\/api\/occupations\/(\d+)\/apply-overnight$/);
      if (overnightMatch && req.method === "POST") {
        const occId = parseInt(overnightMatch[1], 10);
        const occ = await dbOne<any>(env, "SELECT * FROM occupations WHERE id = ? AND status = 'active'", [occId]);
        if (!occ) return json({ error: "Ocupação inativa" }, 404);

        const nextVal = occ.overnight_applied ? 0 : 1;
        await dbRun(
          env,
          "UPDATE occupations SET overnight_applied = ?, overnight_applied_at = ?, overnight_applied_by = ?, updated_at = ? WHERE id = ?",
          [nextVal, nextVal ? nowIso() : null, nextVal ? user.id : null, nowIso(), occId]
        );

        await logAudit(env, {
          unitId: occ.unit_id,
          userId: user.id,
          actionType: "OVERNIGHT_APPLY",
          entityType: "occupation",
          entityId: occId,
          roomId: occ.room_id,
          occupationId: occId,
          description: nextVal ? "Pernoite aplicada" : "Pernoite removida",
        });

        await broadcastEvent(env, occ.unit_id, "OCCUPATION_UPDATED", { occupation_id: occId, room_id: occ.room_id });
        return json({ ok: true, overnight_applied: !!nextVal });
      }

      // POST /api/occupations/:id/payment — Paga e Fecha Quarto automaticamente quando quitado
      const payMatch = path.match(/^\/api\/occupations\/(\d+)\/payment$/);
      if (payMatch && req.method === "POST") {
        const occId = parseInt(payMatch[1], 10);
        const occ = await dbOne<any>(env, "SELECT * FROM occupations WHERE id = ? AND status = 'active'", [occId]);
        if (!occ) return json({ error: "Ocupação inativa" }, 404);

        const session = await getActiveSessionForUnit(env, occ.unit_id, user.id);
        if (!session) {
          return json({ error: "Abra o turno de caixa antes de receber pagamentos." }, 400);
        }

        const b = await req.json<{
          method_id: number;
          method_name?: string;
          amount: number;
          received_amount?: number;
        }>();
        const amount = round2(Number(b.amount) || 0);
        const received = round2(Number(b.received_amount) || amount);
        const change = round2(Math.max(0, received - amount));
        const now = nowIso();

        const payRes = await dbRun(
          env,
          `INSERT INTO payments (unit_id, occupation_id, session_id, user_id, method_id, amount, received_amount, change_amount, status, paid_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?, ?)`,
          [occ.unit_id, occId, session.id, user.id, b.method_id, amount, received, change, now, now, now]
        );

        await logAudit(env, {
          unitId: occ.unit_id,
          userId: user.id,
          sessionId: session.id,
          actionType: "PAYMENT",
          entityType: "payment",
          entityId: payRes.lastInsertRowid,
          roomId: occ.room_id,
          occupationId: occId,
          amount,
          description: `Pgto R$ ${amount.toFixed(2)} — ${b.method_name || ""}`,
        });

        const charge = await calculateRoomCharge(env, occId, { forceMinCharge: true });
        let closed = false;
        let receiptText = "";

        if (charge.remaining_amount <= 0) {
          const endedAt = nowIso();
          const occWithData = await dbOne<any>(
            env,
            `SELECT o.*, r.number as room_number, r.name as room_name, u.name as user_name, rt.name as room_type_name
             FROM occupations o
             JOIN rooms r ON r.id = o.room_id
             JOIN users u ON u.id = o.user_id
             LEFT JOIN room_types rt ON rt.id = r.room_type_id
             WHERE o.id = ?`,
            [occId]
          );

          const historySnapshot = {
            room_number: occWithData?.room_number,
            room_name: occWithData?.room_name,
            started_at: occ.started_at,
            ended_at: endedAt,
            time_minutes: charge.time_minutes,
            calculation_details: charge.calculation_details,
            products: charge.products.map((p: any) => ({
              product_id: p.product_id,
              name: p.product_name,
              quantity: p.quantity,
              unit_price: p.unit_price,
              total_price: p.total_price,
            })),
            payments: charge.payments.map((p: any) => ({
              method_name: p.method_name,
              amount: p.amount,
              change_amount: p.change_amount,
            })),
            base_amount: charge.base_amount,
            surcharge_amount: charge.surcharge_amount,
            overnight_amount: charge.overnight_amount,
            products_amount: charge.products_amount,
            total_amount: charge.total_amount,
            paid_amount: charge.paid_amount,
            user_name: user.name,
          };

          await dbRun(
            env,
            `UPDATE occupations
             SET status = 'finished', ended_at = ?, total_amount_snapshot = ?, history_snapshot_json = ?, updated_at = ?
             WHERE id = ?`,
            [endedAt, charge.total_amount, JSON.stringify(historySnapshot), endedAt, occId]
          );

          await dbRun(env, "UPDATE rooms SET status = 'available', updated_at = ?, version = version + 1 WHERE id = ?", [
            endedAt,
            occ.room_id,
          ]);

          await dbRun(
            env,
            "INSERT INTO room_status_history (unit_id, room_id, previous_status, new_status, changed_by, changed_at) VALUES (?, ?, 'occupied', 'available', ?, ?)",
            [occ.unit_id, occ.room_id, user.id, endedAt]
          );

          const unit = await dbOne<any>(env, "SELECT * FROM units WHERE id = ?", [occ.unit_id]);
          receiptText = buildOccupationReceipt({
            unitName: unit?.name || `Unidade Exemplo 2 - Unidade ${occ.unit_id}`,
            cnpj: unit?.cnpj,
            address: unit?.address,
            phone: unit?.phone,
            roomNumber: occWithData?.room_number || String(occ.room_id),
            roomTypeName: occWithData?.room_type_name,
            occupationId: occId,
            userName: user.name,
            startedAt: occ.started_at,
            endedAt,
            timeMinutes: charge.time_minutes,
            calculationDetails: charge.calculation_details,
            products: charge.products,
            payments: charge.payments,
            totalAmount: charge.total_amount,
            paidAmount: charge.paid_amount,
          });

          await dbRun(
            env,
            "INSERT INTO print_jobs (unit_id, type, entity_id, text_content, status, printed_by, printed_at, created_at) VALUES (?, 'occupation', ?, ?, 'printed', ?, ?, ?)",
            [occ.unit_id, occId, receiptText, user.id, endedAt, endedAt]
          );

          await logAudit(env, {
            unitId: occ.unit_id,
            userId: user.id,
            sessionId: session.id,
            actionType: "ROOM_CLOSE",
            entityType: "occupation",
            entityId: occId,
            roomId: occ.room_id,
            occupationId: occId,
            amount: charge.total_amount,
            description: `Quarto ${occWithData?.room_number} encerrado — Total R$ ${charge.total_amount.toFixed(2)}`,
          });

          closed = true;
        }

        await broadcastEvent(env, occ.unit_id, closed ? "ROOM_CLOSED" : "PAYMENT_ADDED", {
          room_id: occ.room_id,
          occupation_id: occId,
        });

        return json({
          ok: true,
          payment_id: payRes.lastInsertRowid,
          change_amount: change,
          closed,
          remaining: charge.remaining_amount,
          receipt_text: receiptText,
        });
      }

      // POST /api/occupations/:id/cancel
      const cancelMatch = path.match(/^\/api\/occupations\/(\d+)\/cancel$/);
      if (cancelMatch && req.method === "POST") {
        const occId = parseInt(cancelMatch[1], 10);
        const occ = await dbOne<any>(env, "SELECT * FROM occupations WHERE id = ? AND status = 'active'", [occId]);
        if (!occ) return json({ error: "Ocupação não encontrada" }, 404);

        const b = await req.json<{ reason?: string }>();
        const reason = (b.reason || "").trim();
        if (!reason) return json({ error: "Informe o motivo do cancelamento" }, 400);

        const prods = await dbAll<any>(
          env,
          "SELECT * FROM occupation_products WHERE occupation_id = ? AND canceled_at IS NULL",
          [occId]
        );
        for (const p of prods) {
          const prod = await dbOne<any>(env, "SELECT * FROM products WHERE id = ?", [p.product_id]);
          if (prod) {
            const prevQty = Number(prod.stock_qty) || 0;
            const newQty = round2(prevQty + Number(p.quantity));
            await dbRun(env, "UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ?", [
              newQty,
              nowIso(),
              prod.id,
            ]);
            await dbRun(
              env,
              `INSERT INTO stock_movements (unit_id, product_id, type, quantity, previous_qty, new_qty, reason, occupation_id, user_id, created_at)
               VALUES (?, ?, 'return', ?, ?, ?, 'Cancelamento de quarto', ?, ?, ?)`,
              [occ.unit_id, prod.id, p.quantity, prevQty, newQty, occId, user.id, nowIso()]
            );
          }
        }

        const now = nowIso();
        await dbRun(
          env,
          "UPDATE payments SET status = 'canceled', canceled_at = ?, canceled_by = ? WHERE occupation_id = ? AND status = 'paid'",
          [now, user.id, occId]
        );
        await dbRun(
          env,
          "UPDATE occupations SET status = 'canceled', canceled_at = ?, canceled_by = ?, cancel_reason = ?, ended_at = ?, updated_at = ? WHERE id = ?",
          [now, user.id, reason, now, now, occId]
        );
        await dbRun(env, "UPDATE rooms SET status = 'available', updated_at = ?, version = version + 1 WHERE id = ?", [
          now,
          occ.room_id,
        ]);
        await dbRun(
          env,
          "INSERT INTO room_status_history (unit_id, room_id, previous_status, new_status, changed_by, changed_at, reason) VALUES (?, ?, 'occupied', 'available', ?, ?, ?)",
          [occ.unit_id, occ.room_id, user.id, now, reason]
        );

        await broadcastEvent(env, occ.unit_id, "ROOM_CANCELED", { room_id: occ.room_id, occupation_id: occId });
        return json({ ok: true });
      }

      // ── HISTORY ENDPOINT ──────────────────────────────────────────────────
      if (path === "/api/history" && req.method === "GET") {
        const limit = Math.min(200, parseInt(url.searchParams.get("limit") || "50", 10));
        const rows = await dbAll<any>(
          env,
          `SELECT o.*, r.number as room_number, r.name as room_name, u.name as user_name, m.name as maid_name
           FROM occupations o
           JOIN rooms r ON r.id = o.room_id
           JOIN users u ON u.id = o.user_id
           LEFT JOIN sessions s ON s.id = o.session_id
           LEFT JOIN maids m ON m.id = s.maid_id
           WHERE o.unit_id = ? AND o.status IN ('finished', 'canceled')
           ORDER BY COALESCE(o.ended_at, o.started_at) DESC
           LIMIT ?`,
          [unitId, limit]
        );
        return json(rows);
      }

      // ── PRODUCTS & STOCK ENDPOINTS ────────────────────────────────────────
      if (path === "/api/products/categories" && req.method === "GET") {
        return json(
          await dbAll(env, "SELECT * FROM product_categories WHERE unit_id = ? AND active = 1 ORDER BY name", [unitId])
        );
      }

      if (path === "/api/products/categories" && req.method === "POST") {
        if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
        const b = await req.json<{ name: string }>();
        const res = await dbRun(
          env,
          "INSERT INTO product_categories (unit_id, name, active, created_at, updated_at) VALUES (?, ?, 1, ?, ?)",
          [unitId, b.name.trim(), nowIso(), nowIso()]
        );
        return json(await dbOne(env, "SELECT * FROM product_categories WHERE id = ?", [res.lastInsertRowid]), 201);
      }

      if (path === "/api/products" && req.method === "GET") {
        const products = await dbAll<any>(
          env,
          `SELECT p.*, pc.name as category_name,
                  COALESCE(op_totals.sold_qty, 0) as recent_sold_qty
           FROM products p
           LEFT JOIN product_categories pc ON pc.id = p.category_id
           LEFT JOIN (
             SELECT product_id, SUM(quantity) as sold_qty
             FROM occupation_products
             WHERE unit_id = ? AND canceled_at IS NULL
             GROUP BY product_id
           ) op_totals ON op_totals.product_id = p.id
           WHERE p.unit_id = ? AND p.deleted_at IS NULL`,
          [unitId, unitId]
        );
        for (const p of products) {
          const hist = HISTORICAL_PRODUCT_SALES[String(p.name || "").toLowerCase()] || 0;
          p.unit_sold_qty = Number(p.recent_sold_qty || 0) + hist;
        }
        products.sort(
          (a: any, b: any) =>
            b.unit_sold_qty - a.unit_sold_qty || String(a.name).localeCompare(String(b.name))
        );
        return json(products);
      }

      if (path === "/api/products" && req.method === "POST") {
        if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
        const b = await req.json<any>();
        const res = await dbRun(
          env,
          `INSERT INTO products (unit_id, name, category_id, sku, sale_price, cost_price, stock_qty, min_stock, unit, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          [
            unitId,
            b.name.trim(),
            b.category_id ? Number(b.category_id) : null,
            b.sku || null,
            Number(b.sale_price) || 0,
            Number(b.cost_price) || 0,
            Number(b.stock_qty) || 0,
            Number(b.min_stock) || 0,
            b.unit || "un",
            nowIso(),
            nowIso(),
          ]
        );
        return json(await dbOne(env, "SELECT * FROM products WHERE id = ?", [res.lastInsertRowid]), 201);
      }

      const prodEditMatch = path.match(/^\/api\/products\/(\d+)$/);
      if (prodEditMatch && req.method === "PUT") {
        if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
        const id = parseInt(prodEditMatch[1], 10);
        const b = await req.json<any>();
        await dbRun(
          env,
          `UPDATE products SET name=?, category_id=?, sku=?, sale_price=?, cost_price=?, stock_qty=?, min_stock=?, unit=?, active=?, updated_at=? WHERE id=?`,
          [
            b.name.trim(),
            b.category_id ? Number(b.category_id) : null,
            b.sku || null,
            Number(b.sale_price) || 0,
            Number(b.cost_price) || 0,
            Number(b.stock_qty) || 0,
            Number(b.min_stock) || 0,
            b.unit || "un",
            b.active ?? 1,
            nowIso(),
            id,
          ]
        );
        return json(await dbOne(env, "SELECT * FROM products WHERE id = ?", [id]));
      }

      const prodStockMatch = path.match(/^\/api\/products\/(\d+)\/stock$/);
      if (prodStockMatch && req.method === "POST") {
        const id = parseInt(prodStockMatch[1], 10);
        const prod = await dbOne<any>(env, "SELECT * FROM products WHERE id = ?", [id]);
        if (!prod) return json({ error: "Produto não encontrado" }, 404);
        const b = await req.json<{ type: "in" | "out" | "adjust"; quantity: number; reason?: string }>();
        const qty = Number(b.quantity) || 0;
        const prevQty = Number(prod.stock_qty) || 0;
        let newQty = prevQty;
        if (b.type === "in") newQty = round2(prevQty + qty);
        else if (b.type === "out") newQty = round2(prevQty - qty);
        else newQty = round2(qty);

        await dbRun(env, "UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ?", [newQty, nowIso(), id]);
        await dbRun(
          env,
          `INSERT INTO stock_movements (unit_id, product_id, type, quantity, previous_qty, new_qty, reason, user_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [prod.unit_id, id, b.type, qty, prevQty, newQty, b.reason || "Ajuste manual", user.id, nowIso()]
        );
        return json({ ok: true, previous_qty: prevQty, new_qty: newQty });
      }

      // ── PAYMENT METHODS ENDPOINTS ─────────────────────────────────────────
      if (path === "/api/payment-methods" && req.method === "GET") {
        return json(
          await dbAll(env, "SELECT * FROM payment_methods WHERE unit_id = ? AND active = 1 ORDER BY id", [unitId])
        );
      }

      // ── MAIDS ENDPOINTS ───────────────────────────────────────────────────
      if (path === "/api/maids" && req.method === "GET") {
        const allUnits = url.searchParams.get("all_units") === "true" && user.is_admin === 1;
        if (allUnits) {
          return json(
            await dbAll(
              env,
              `SELECT m.*, un.name as unit_name
               FROM maids m
               LEFT JOIN units un ON un.id = m.unit_id
               WHERE m.deleted_at IS NULL
               ORDER BY m.unit_id, m.name`
            )
          );
        }
        return json(
          await dbAll(
            env,
            "SELECT * FROM maids WHERE unit_id = ? AND active = 1 AND deleted_at IS NULL ORDER BY name",
            [unitId]
          )
        );
      }

      if (path === "/api/maids" && req.method === "POST") {
        if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
        const b = await req.json<{ name: string; unit_id?: number; all_units?: boolean }>();
        if (b.all_units) {
          const created = [];
          for (const uId of [1, 2, 3]) {
            const res = await dbRun(
              env,
              "INSERT INTO maids (unit_id, name, active, created_at, updated_at) VALUES (?, ?, 1, ?, ?)",
              [uId, b.name.trim().toUpperCase(), nowIso(), nowIso()]
            );
            created.push(res.lastInsertRowid);
          }
          return json({ ok: true, ids: created }, 201);
        }
        const targetUnit = b.unit_id ? Number(b.unit_id) : unitId;
        const res = await dbRun(
          env,
          "INSERT INTO maids (unit_id, name, active, created_at, updated_at) VALUES (?, ?, 1, ?, ?)",
          [targetUnit, b.name.trim().toUpperCase(), nowIso(), nowIso()]
        );
        return json(await dbOne(env, "SELECT * FROM maids WHERE id = ?", [res.lastInsertRowid]), 201);
      }

      const maidEditMatch = path.match(/^\/api\/maids\/(\d+)$/);
      if (maidEditMatch && (req.method === "PUT" || req.method === "DELETE")) {
        if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
        const id = parseInt(maidEditMatch[1], 10);
        if (req.method === "DELETE") {
          await dbRun(env, "UPDATE maids SET active = 0, deleted_at = ?, updated_at = ? WHERE id = ?", [
            nowIso(),
            nowIso(),
            id,
          ]);
          return json({ ok: true });
        }
        const b = await req.json<any>();
        await dbRun(env, "UPDATE maids SET name = ?, unit_id = COALESCE(?, unit_id), active = ?, updated_at = ? WHERE id = ?", [
          b.name.trim().toUpperCase(),
          b.unit_id ? Number(b.unit_id) : null,
          b.active ?? 1,
          nowIso(),
          id,
        ]);
        return json(await dbOne(env, "SELECT * FROM maids WHERE id = ?", [id]));
      }

      // ── USERS ENDPOINTS (Admin) ───────────────────────────────────────────
      if (path === "/api/users" && req.method === "GET") {
        if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
        const isSuperAdmin = user.username?.toLowerCase() === "admin-geral" || user.role === "superadmin";
        const rows = await dbAll<any>(
          env,
          `SELECT u.id, u.unit_id, u.name, u.username, u.role, u.active, u.is_admin, u.created_at,
                  un.name as unit_name
           FROM users u
           LEFT JOIN units un ON un.id = u.unit_id
           WHERE u.deleted_at IS NULL
           ORDER BY u.is_admin DESC, u.username ASC`
        );
        return json(
          isSuperAdmin
            ? rows
            : rows.filter((r) => r.username?.toLowerCase() !== "admin-geral" && r.role !== "superadmin")
        );
      }

      if (path === "/api/users" && req.method === "POST") {
        if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
        const b = await req.json<{
          name: string;
          username: string;
          password?: string;
          is_admin?: number;
          unit_id?: number | null;
        }>();
        if (b.username.trim().toLowerCase() === "admin-geral") {
          return json({ error: "Usuário reservado ao sistema" }, 403);
        }
        if (!b.password) return json({ error: "Senha obrigatória para novo usuário" }, 400);
        const pwdHash = await sha256Hash(b.password);
        const isAdm = b.is_admin ? 1 : 0;
        const assignedUnit = b.unit_id ? Number(b.unit_id) : null;
        const res = await dbRun(
          env,
          `INSERT INTO users (unit_id, name, username, password_hash, role, active, is_admin, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`,
          [
            assignedUnit,
            b.name.trim(),
            b.username.trim(),
            pwdHash,
            isAdm ? "admin" : "receptionist",
            isAdm,
            nowIso(),
            nowIso(),
          ]
        );
        await dbRun(
          env,
          `INSERT OR REPLACE INTO user_permissions (user_id, can_manage_rooms, can_manage_products, can_manage_users, can_manage_settings, can_cancel_after_grace, can_apply_discount, can_view_reports, can_close_cash, can_manage_stock)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
          [res.lastInsertRowid, isAdm, isAdm, isAdm, isAdm, isAdm, isAdm, isAdm, isAdm]
        );
        return json(
          await dbOne(env, "SELECT id, unit_id, name, username, role, active, is_admin FROM users WHERE id = ?", [
            res.lastInsertRowid,
          ]),
          201
        );
      }

      const userEditMatch = path.match(/^\/api\/users\/(\d+)$/);
      if (userEditMatch && req.method === "PUT") {
        if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
        const id = parseInt(userEditMatch[1], 10);
        const targetUser = await dbOne<any>(env, "SELECT * FROM users WHERE id = ?", [id]);
        const isSuperAdmin = user.username?.toLowerCase() === "admin-geral" || user.role === "superadmin";
        if (
          (targetUser?.username?.toLowerCase() === "admin-geral" || targetUser?.role === "superadmin") &&
          !isSuperAdmin
        ) {
          return json({ error: "Apenas o Admin Supremo (Dev) pode alterar este usuário" }, 403);
        }
        const b = await req.json<any>();
        const isAdm = b.is_admin ? 1 : 0;
        const nextRole =
          targetUser?.role === "superadmin" ? "superadmin" : isAdm ? "admin" : "receptionist";
        await dbRun(
          env,
          `UPDATE users SET name = ?, username = ?, unit_id = ?, is_admin = ?, role = ?, active = ?, updated_at = ? WHERE id = ?`,
          [
            b.name.trim(),
            b.username.trim(),
            b.unit_id ? Number(b.unit_id) : null,
            isAdm,
            nextRole,
            b.active ?? 1,
            nowIso(),
            id,
          ]
        );
        if (b.password && String(b.password).trim().length > 0) {
          const pwdHash = await sha256Hash(String(b.password).trim());
          await dbRun(env, "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?", [pwdHash, nowIso(), id]);
        }
        return json(
          await dbOne(env, "SELECT id, unit_id, name, username, role, active, is_admin FROM users WHERE id = ?", [id])
        );
      }

      // ── SESSIONS & REPORTS ENDPOINTS ──────────────────────────────────────
      if (path === "/api/reports/current-session" && req.method === "GET") {
        const session = await getActiveSessionForUnit(env, unitId, user.id);
        if (!session) {
          const today = todayBr();
          const sessions = await dbAll<any>(
            env,
            "SELECT id FROM sessions WHERE unit_id = ? AND date(opened_at, '-3 hours') = ?",
            [unitId, today]
          );
          let total_paid = 0,
            total_products = 0,
            occupations_finished = 0,
            occupations_canceled = 0,
            occupations_active = 0;
          const by_method: Record<string, number> = {};
          for (const s of sessions) {
            try {
              const raw = await getSessionSummary(env, s.id);
              const sum = formatSessionForAdmin(raw).summary;
              total_paid = round2(total_paid + sum.total_paid);
              total_products = round2(total_products + sum.total_products);
              occupations_finished += sum.occupations_finished;
              occupations_canceled += sum.occupations_canceled;
              occupations_active += sum.occupations_active;
              for (const [m, v] of Object.entries(sum.by_method || {})) {
                by_method[m] = round2((by_method[m] || 0) + Number(v));
              }
            } catch {}
          }
          return json({
            session: null,
            general_summary: {
              user_name: "Geral (Hoje)",
              opened_at: today + " 00:00:00",
              summary: {
                total_paid,
                total_products,
                occupations_finished,
                occupations_canceled,
                occupations_active,
                by_method,
              },
            },
          });
        }
        return json(formatSessionForAdmin(await getSessionSummary(env, session.id)));
      }

      const sessRepMatch = path.match(/^\/api\/reports\/session\/(\d+)$/);
      if (sessRepMatch && req.method === "GET") {
        const raw = await getSessionSummary(env, parseInt(sessRepMatch[1], 10));
        return json(formatSessionForAdmin(raw));
      }

      if (path === "/api/reports/sessions" && req.method === "GET") {
        const sessions = await dbAll(
          env,
          `SELECT s.*, u.name as user_name, u.username, m.name as maid_name
           FROM sessions s
           JOIN users u ON u.id = s.user_id
           LEFT JOIN maids m ON m.id = s.maid_id
           WHERE s.unit_id = ?
           ORDER BY s.opened_at DESC LIMIT 60`,
          [unitId]
        );
        return json(sessions);
      }

      if (path === "/api/sessions/open" && req.method === "POST") {
        const b = await req.json<{ maid_id: number; opening_amount?: number }>();
        if (!b.maid_id) {
          return json({ error: "Selecione a Camareira para abrir o plantão." }, 400);
        }
        const existing = await getActiveSessionForUnit(env, unitId, user.id);
        if (existing) return json(existing);

        const now = nowIso();
        const res = await dbRun(
          env,
          `INSERT INTO sessions (unit_id, user_id, maid_id, opened_at, opening_amount, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'open', ?, ?)`,
          [unitId, user.id, Number(b.maid_id), now, Number(b.opening_amount) || 0, now, now]
        );
        await logAudit(env, {
          unitId,
          userId: user.id,
          sessionId: res.lastInsertRowid,
          actionType: "SESSION_OPEN",
          entityType: "session",
          entityId: res.lastInsertRowid,
          description: `Plantão aberto na Unidade ${unitId}`,
        });
        await broadcastEvent(env, unitId, "SESSION_OPENED", { session_id: res.lastInsertRowid });
        return json(await getActiveSessionForUnit(env, unitId, user.id));
      }

      if (path === "/api/sessions/close" && req.method === "POST") {
        const b = await req.json<{ session_id?: number; counted_amount: number; notes?: string }>();
        const active = b.session_id
          ? await dbOne<any>(env, "SELECT * FROM sessions WHERE id = ? AND status = 'open'", [b.session_id])
          : await getActiveSessionForUnit(env, unitId, user.id);

        if (!active) return json({ error: "Nenhuma sessão aberta encontrada" }, 404);

        const [cashRows, unit] = await Promise.all([
          dbAll<any>(
            env,
            `SELECT p.amount FROM payments p JOIN payment_methods pm ON pm.id = p.method_id
             WHERE p.session_id = ? AND p.status = 'paid' AND pm.type = 'cash'`,
            [active.id]
          ),
          dbOne<any>(env, "SELECT * FROM units WHERE id = ?", [active.unit_id]),
        ]);

        const totalCash = cashRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
        const expectedBalance = round2((Number(active.opening_amount) || 0) + totalCash);
        const counted = round2(Number(b.counted_amount) || 0);
        const now = nowIso();

        await dbRun(
          env,
          `UPDATE sessions SET status = 'closed', closed_at = ?, closing_amount = ?, counted_amount = ?, notes = ?, updated_at = ? WHERE id = ?`,
          [now, expectedBalance, counted, b.notes || null, now, active.id]
        );

        const summary = await getSessionSummary(env, active.id);
        const receiptText = buildSessionReceipt(summary, unit?.name || `Unidade Exemplo 2 - Unidade ${active.unit_id}`);

        // Gravação assíncrona do job de impressão e broadcast para liberar resposta imediata
        dbRun(
          env,
          "INSERT INTO print_jobs (unit_id, type, entity_id, text_content, status, printed_by, printed_at, created_at) VALUES (?, 'session', ?, ?, 'printed', ?, ?, ?)",
          [active.unit_id, active.id, receiptText, user.id, now, now]
        ).catch(() => {});

        broadcastEvent(env, active.unit_id, "SESSION_CLOSED", { session_id: active.id });

        return json({ ...summary, receipt_text: receiptText });
      }

      // GET /api/reports/detailed
      if (path === "/api/reports/detailed" && req.method === "GET") {
        const today = todayBr();
        const from = url.searchParams.get("from") || today;
        const to = url.searchParams.get("to") || today;

        const sessions = await dbAll(
          env,
          `SELECT s.*, u.username, m.name as maid_name
           FROM sessions s
           JOIN users u ON u.id = s.user_id
           LEFT JOIN maids m ON m.id = s.maid_id
           WHERE s.unit_id = ? AND date(s.opened_at, '-3 hours') BETWEEN ? AND ?
           ORDER BY s.opened_at ASC`,
          [unitId, from, to]
        );

        const occupations = await dbAll(
          env,
          `SELECT o.id, o.started_at, o.ended_at, o.status, o.total_amount_snapshot, r.number as room_number,
                  u.username as opened_by, m.name as maid_name, s.id as session_id
           FROM occupations o
           JOIN rooms r ON r.id = o.room_id
           JOIN sessions s ON s.id = o.session_id
           JOIN users u ON u.id = s.user_id
           LEFT JOIN maids m ON m.id = s.maid_id
           WHERE o.unit_id = ? AND date(o.started_at, '-3 hours') BETWEEN ? AND ?
           ORDER BY o.started_at ASC`,
          [unitId, from, to]
        );

        const products = await dbAll(
          env,
          `SELECT op.id, op.quantity, op.total_price, op.created_at, p.name as product_name, r.number as room_number, o.id as occupation_id
           FROM occupation_products op
           JOIN products p ON p.id = op.product_id
           JOIN occupations o ON o.id = op.occupation_id
           JOIN rooms r ON r.id = o.room_id
           WHERE op.unit_id = ? AND op.canceled_at IS NULL AND date(op.created_at, '-3 hours') BETWEEN ? AND ?
           ORDER BY op.created_at ASC`,
          [unitId, from, to]
        );

        const paymentBreakdownRows = await dbAll<any>(
          env,
          `SELECT pm.name as method_name, COALESCE(SUM(p.amount), 0) as total
           FROM payments p
           JOIN payment_methods pm ON pm.id = p.method_id
           WHERE p.unit_id = ? AND p.status = 'paid' AND date(p.paid_at, '-3 hours') BETWEEN ? AND ?
           GROUP BY pm.name`,
          [unitId, from, to]
        );
        const paymentsByMethod: Record<string, number> = {};
        for (const row of paymentBreakdownRows) {
          paymentsByMethod[row.method_name] = round2(row.total);
        }

        const unit = await dbOne<any>(env, "SELECT * FROM units WHERE id = ?", [unitId]);
        const receipt_text = buildDetailedReportReceipt({
          unitName: unit?.name || `Unidade Exemplo 2 - Unidade ${unitId}`,
          from,
          to,
          sessions,
          occupations,
          products,
          paymentsByMethod,
        });

        return json({ from, to, sessions, occupations, products, paymentsByMethod, receipt_text });
      }

      // GET /api/reports/audit
      if (path === "/api/reports/audit" && req.method === "GET") {
        const logs = await dbAll(
          env,
          `SELECT al.*, u.name as user_name, un.name as unit_name
           FROM audit_logs al
           LEFT JOIN users u ON u.id = al.user_id
           LEFT JOIN units un ON un.id = al.unit_id
           WHERE al.unit_id = ?
           ORDER BY al.id DESC LIMIT 200`,
          [unitId]
        );
        return json(logs);
      }

      // POST /api/print/occupation/:id — Generate 40-col receipt on demand
      const printOccMatch = path.match(/^\/api\/print\/occupation\/(\d+)$/);
      if (printOccMatch && req.method === "POST") {
        const occId = parseInt(printOccMatch[1], 10);
        const occ = await dbOne<any>(
          env,
          `SELECT o.*, r.number as room_number, r.name as room_name, u.name as user_name, rt.name as room_type_name
           FROM occupations o
           JOIN rooms r ON r.id = o.room_id
           JOIN users u ON u.id = o.user_id
           LEFT JOIN room_types rt ON rt.id = r.room_type_id
           WHERE o.id = ?`,
          [occId]
        );
        if (!occ) return json({ error: "Ocupação não encontrada" }, 404);
        const charge = await calculateRoomCharge(env, occId, { forceMinCharge: true });
        const unit = await dbOne<any>(env, "SELECT * FROM units WHERE id = ?", [occ.unit_id]);
        const text = buildOccupationReceipt({
          unitName: unit?.name || `Unidade Exemplo 2 - Unidade ${occ.unit_id}`,
          cnpj: unit?.cnpj,
          address: unit?.address,
          phone: unit?.phone,
          roomNumber: occ.room_number,
          roomTypeName: occ.room_type_name,
          occupationId: occId,
          userName: occ.user_name,
          startedAt: occ.started_at,
          endedAt: occ.ended_at,
          timeMinutes: charge.time_minutes,
          calculationDetails: charge.calculation_details,
          products: charge.products,
          payments: charge.payments,
          totalAmount: charge.total_amount,
          paidAmount: charge.paid_amount,
        });
        return json({ ok: true, text_content: text });
      }

      // POST /api/print/session/:id — Generate 40-col session receipt on demand
      const printSessMatch = path.match(/^\/api\/print\/session\/(\d+)$/);
      if (printSessMatch && req.method === "POST") {
        const sessId = parseInt(printSessMatch[1], 10);
        const summary = await getSessionSummary(env, sessId);
        const unit = await dbOne<any>(env, "SELECT * FROM units WHERE id = ?", [summary.session.unit_id]);
        const text = buildSessionReceipt(summary, unit?.name || `Unidade Exemplo 2 - Unidade ${summary.session.unit_id}`);
        return json({ ok: true, text_content: text });
      }

      // Settings GET/PUT
      if (path === "/api/settings" && req.method === "GET") {
        const rows = await dbAll<any>(env, "SELECT * FROM settings WHERE unit_id = ?", [unitId]);
        const map: Record<string, string> = {};
        for (const r of rows) map[r.key] = r.value;
        return json({ settings: map, raw: rows });
      }

      if (path === "/api/settings" && req.method === "PUT") {
        if (user.is_admin !== 1) return json({ error: "Sem permissão" }, 403);
        const b = await req.json<Record<string, string>>();
        for (const [k, v] of Object.entries(b)) {
          await dbRun(
            env,
            "INSERT OR REPLACE INTO settings (unit_id, key, value, type, updated_at) VALUES (?, ?, ?, 'text', ?)",
            [unitId, k, String(v), nowIso()]
          );
        }
        return json({ ok: true });
      }

      return json({ error: `Rota não encontrada: ${req.method} ${path}` }, 404);
    } catch (err: any) {
      return json(
        { error: err?.message || "Erro interno no servidor", details: String(err) },
        err?.status || 500
      );
    }
  },
};
