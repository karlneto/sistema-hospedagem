// web/api.ts — Cliente HTTP + Offline-First (IndexedDB + Sync Queue) + Utilitários
import { getSnapshot, saveSnapshot, enqueueOp } from "./offline/db";
import { applyOptimisticUpdate } from "./offline/optimistic";
import { syncEngine } from "./offline/syncEngine";

export function getStoredToken(): string | null {
  return localStorage.getItem("hospedagem_token");
}

export function setStoredAuth(token: string, user: any, unitId: number) {
  localStorage.setItem("hospedagem_token", token);
  localStorage.setItem("hospedagem_user", JSON.stringify(user));
  localStorage.setItem("hospedagem_unit_id", String(unitId));
}

export function clearStoredAuth() {
  localStorage.removeItem("hospedagem_token");
  localStorage.removeItem("hospedagem_user");
}

export function getStoredUser(): any | null {
  try {
    const raw = localStorage.getItem("hospedagem_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getSnapshotKeyForPath(path: string, unitId: number): string | null {
  if (path.startsWith("/api/rooms")) return `rooms_${unitId}`;
  if (path.startsWith("/api/products")) return `products_${unitId}`;
  if (path.startsWith("/api/maids")) return `maids_${unitId}`;
  if (path.startsWith("/api/sessions/current")) return `session_${unitId}`;
  if (path.startsWith("/api/units/public")) return `units_public`;
  if (path.startsWith("/api/payment-methods")) return `pms_${unitId}`;
  if (path.startsWith("/api/occupations/closed-recent")) return `closed_recent_${unitId}`;
  return null;
}

function describeOperation(path: string, method: string, body?: any): string {
  if (path.includes("/occupations/start")) return `Entrada Quarto ${body?.room_id || ""}`;
  if (path.includes("/close")) return `Fechamento Quarto ${body?.room_id || ""}`;
  if (path.includes("/items")) return `Lançamento de Produto`;
  if (path.includes("/clean")) return `Limpeza de Quarto`;
  if (path.includes("/maintenance")) return `Manutenção Quarto`;
  if (path.includes("/sessions/open")) return `Abertura de Caixa`;
  if (path.includes("/sessions/close")) return `Fechamento de Caixa`;
  return `${method} ${path}`;
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit & { unitId?: number } = {}
): Promise<T> {
  const method = (options.method || "GET").toUpperCase();
  const token = getStoredToken();
  const unitId = options.unitId ?? Number(localStorage.getItem("hospedagem_unit_id") || 1);
  const snapKey = getSnapshotKeyForPath(path, unitId);

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Unit-Id": String(unitId),
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  // --- MODO LEITURA (GET) ---
  if (method === "GET") {
    // Se o navegador estiver sabidamente offline, busca direto do IndexedDB
    if (!navigator.onLine && snapKey) {
      const cached = await getSnapshot<T>(snapKey);
      if (cached !== null) {
        return cached;
      }
    }

    // Tratamento especial para /api/auth/me quando offline
    if (!navigator.onLine && path === "/api/auth/me") {
      const u = getStoredUser();
      if (u) return { user: u } as any;
    }

    try {
      const res = await fetch(path, {
        ...options,
        headers,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || `Erro HTTP ${res.status}`);
      }

      // Salva snapshot no IndexedDB com os dados mais frescos do servidor
      if (snapKey) {
        saveSnapshot(snapKey, data);
      }

      return data as T;
    } catch (err: any) {
      // Se a conexão falhou (queda súbita de rede), tenta ler do cache local IndexedDB
      if (snapKey) {
        const cached = await getSnapshot<T>(snapKey);
        if (cached !== null) {
          console.info(`[Offline-First] Servindo ${path} via cache IndexedDB local.`);
          return cached;
        }
      }

      if (path === "/api/auth/me") {
        const u = getStoredUser();
        if (u) return { user: u } as any;
      }

      throw err;
    }
  }

  // --- MODO ESCRITA (POST, PUT, DELETE, PATCH) ---
  // Endpoints de autenticação exigem servidor online
  if (path.startsWith("/api/auth/login")) {
    const res = await fetch(path, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || `Erro HTTP ${res.status}`);
    return data as T;
  }

  // Se o navegador já está offline, enfileira diretamente sem esperar timeout de rede
  if (!navigator.onLine) {
    return handleOfflineEnqueue<T>(path, method, unitId, headers, options.body);
  }

  try {
    const res = await fetch(path, {
      ...options,
      headers,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || `Erro HTTP ${res.status}`);
    }
    return data as T;
  } catch (err: any) {
    // Se deu erro de rede (internet caiu durante a requisição)
    const isNetworkError =
      !navigator.onLine ||
      err.name === "TypeError" ||
      err.message?.includes("Failed to fetch") ||
      err.message?.includes("NetworkError");

    if (isNetworkError) {
      return handleOfflineEnqueue<T>(path, method, unitId, headers, options.body);
    }

    throw err;
  }
}

async function handleOfflineEnqueue<T>(
  path: string,
  method: string,
  unitId: number,
  headers: Record<string, string>,
  rawBody: any
): Promise<T> {
  let parsedBody: any = null;
  if (typeof rawBody === "string") {
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      parsedBody = rawBody;
    }
  } else {
    parsedBody = rawBody;
  }

  const opUuid = "op_" + Date.now() + "_" + Math.random().toString(36).substring(2, 8);
  const description = describeOperation(path, method, parsedBody);

  // Se for abertura de quarto offline, injeta temp_occ_id para rastreabilidade
  if (path.match(/\/api\/rooms\/\d+\/open/) && method === "POST") {
    const tempOccId = -Date.now();
    parsedBody = { ...(parsedBody || {}), temp_occ_id: tempOccId };
  }

  // 1. Enfileira na fila do IndexedDB
  await enqueueOp({
    uuid: opUuid,
    unitId,
    url: path,
    method,
    headers,
    body: parsedBody,
    description,
  });

  // 2. Registra background sync no navegador se disponível
  syncEngine.registerBackgroundSync();
  await syncEngine.refreshCount();

  // 3. Aplica atualização otimista nos dados locais do IndexedDB
  const optimisticResult = await applyOptimisticUpdate(path, method, unitId, parsedBody);

  return optimisticResult as T;
}

export function formatBRL(val: number | string | null | undefined): string {
  const n = Number(val) || 0;
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function formatDateTimeBr(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatTimeOnlyBr(iso: string | null | undefined): string {
  if (!iso) return "--:--";
  const d = new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
  if (isNaN(d.getTime())) return "--:--";
  return d.toLocaleTimeString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatElapsed(startedAtIso: string | null | undefined): string {
  if (!startedAtIso) return "0min";
  const start = new Date(
    startedAtIso.includes("T") ? startedAtIso : startedAtIso.replace(" ", "T") + "Z"
  ).getTime();
  if (isNaN(start)) return "0min";
  const mins = Math.max(0, Math.floor((Date.now() - start) / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}min`;
}

export function todayBrIso(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}
