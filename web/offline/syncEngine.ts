// web/offline/syncEngine.ts — Motor de sincronização Offline-First (Sync Engine)
import {
  countPendingOps,
  getPendingOps,
  removeOp,
  updateOpStatus,
  QueuedOp,
} from "./db";
import { getStoredToken } from "../api";

export type SyncListener = (state: SyncState) => void;

export interface SyncState {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  lastSyncedAt: Date | null;
  lastError: string | null;
}

class SyncEngine {
  private isOnline: boolean = typeof navigator !== "undefined" ? navigator.onLine : true;
  private isSyncing: boolean = false;
  private pendingCount: number = 0;
  private lastSyncedAt: Date | null = null;
  private lastError: string | null = null;
  private listeners: Set<SyncListener> = new Set();
  private heartbeatTimer: any = null;

  constructor() {
    if (typeof window !== "undefined") {
      this.init();
    }
  }

  private async init() {
    window.addEventListener("online", () => this.handleNetworkChange(true));
    window.addEventListener("offline", () => this.handleNetworkChange(false));

    // Mensagens vindas do Service Worker (Background Sync)
    if (navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener("message", (event) => {
        if (event.data?.type === "TRIGGER_BACKGROUND_SYNC") {
          this.processQueue();
        }
      });
    }

    // Inicializa contagem
    this.pendingCount = await countPendingOps();
    this.notify();

    // Heartbeat a cada 25 segundos para checar se a internet realmente está respondendo
    this.startHeartbeat();

    // Se inicializou com itens pendentes e está online, tenta processar
    if (this.isOnline && this.pendingCount > 0) {
      this.processQueue();
    }
  }

  private startHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(async () => {
      if (this.isSyncing) return;
      const reachable = await this.checkConnectivity();
      if (reachable !== this.isOnline) {
        this.handleNetworkChange(reachable);
      } else if (reachable && this.pendingCount > 0) {
        this.processQueue();
      }
    }, 25000);
  }

  private async checkConnectivity(): Promise<boolean> {
    if (!navigator.onLine) return false;
    try {
      const res = await fetch("/api/units/public", {
        method: "GET",
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  private async handleNetworkChange(online: boolean) {
    this.isOnline = online;
    this.pendingCount = await countPendingOps();
    this.notify();

    if (online) {
      this.processQueue();
    }
  }

  public subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getState(): SyncState {
    return {
      isOnline: this.isOnline,
      isSyncing: this.isSyncing,
      pendingCount: this.pendingCount,
      lastSyncedAt: this.lastSyncedAt,
      lastError: this.lastError,
    };
  }

  private notify() {
    const state = this.getState();
    this.listeners.forEach((listener) => {
      try {
        listener(state);
      } catch (err) {
        console.error("[SyncEngine] Erro no listener:", err);
      }
    });
  }

  public async refreshCount(): Promise<number> {
    this.pendingCount = await countPendingOps();
    this.notify();
    return this.pendingCount;
  }

  public async registerBackgroundSync() {
    if ("serviceWorker" in navigator && "SyncManager" in window) {
      try {
        const reg = await navigator.serviceWorker.ready;
        await (reg as any).sync.register("sync-offline-queue");
      } catch (e) {
        // Fallback silencioso caso não suportado
      }
    }
  }

  /**
   * Processa itens pendentes da fila (FIFO)
   */
  public async processQueue(): Promise<void> {
    if (this.isSyncing) return;

    const ops = await getPendingOps();
    this.pendingCount = ops.length;
    if (ops.length === 0) {
      this.notify();
      return;
    }

    this.isSyncing = true;
    this.lastError = null;
    this.notify();

    const token = getStoredToken();
    const unitId = Number(localStorage.getItem("hospedagem_unit_id") || ops[0]?.unitId || 1);

    // 1. Tentativa de Sincronização em Lote Atômica (Batch Sync)
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Unit-Id": String(unitId),
      };
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }

      const res = await fetch("/api/sync/batch", {
        method: "POST",
        headers,
        body: JSON.stringify({ ops }),
      });

      if (res.ok) {
        const batchData = await res.json().catch(() => ({}));
        // Remove todos os itens sincronizados em lote
        for (const op of ops) {
          if (op.id) await removeOp(op.id);
        }

        this.pendingCount = await countPendingOps();
        this.isSyncing = false;
        this.lastSyncedAt = new Date();
        window.dispatchEvent(
          new CustomEvent("hospedagem-sync-completed", { detail: batchData })
        );
        this.notify();
        return;
      }
    } catch (batchErr: any) {
      if (!navigator.onLine) {
        this.isOnline = false;
        this.isSyncing = false;
        this.lastError = "Sem conexão para sincronizar";
        this.notify();
        return;
      }
    }

    // 2. Fallback: Envio individual sequencial caso o endpoint batch não esteja disponível
    for (const op of ops) {
      if (!op.id) continue;

      try {
        await updateOpStatus(op.id, "syncing");

        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          "X-Unit-Id": String(op.unitId || 1),
          "X-Sync-Op-Id": op.uuid,
          ...(op.headers || {}),
        };
        if (token) {
          headers["Authorization"] = `Bearer ${token}`;
        }

        const res = await fetch(op.url, {
          method: op.method,
          headers,
          body: op.body ? JSON.stringify(op.body) : undefined,
        });

        if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) {
          await removeOp(op.id);
        } else {
          const errText = `Servidor retornou HTTP ${res.status}`;
          await updateOpStatus(op.id, "failed", errText);
          this.lastError = errText;
          break;
        }
      } catch (networkErr: any) {
        this.isOnline = false;
        await updateOpStatus(op.id, "failed", networkErr.message || "Erro de rede");
        this.lastError = "Sem conexão para sincronizar";
        break;
      }
    }

    this.pendingCount = await countPendingOps();
    this.isSyncing = false;
    if (this.pendingCount === 0 && !this.lastError) {
      this.lastSyncedAt = new Date();
      // Dispara evento para telas recarregarem dados novos do D1
      window.dispatchEvent(new CustomEvent("hospedagem-sync-completed"));
    }
    this.notify();
  }

  public async triggerSync(): Promise<void> {
    this.isOnline = navigator.onLine;
    await this.processQueue();
  }
}

export const syncEngine = new SyncEngine();
