// web/offline/db.ts — Camada de persistência local com IndexedDB nativo

const DB_NAME = "hospedagem_offline_db";
const DB_VERSION = 1;

export interface QueuedOp {
  id?: number;
  uuid: string;
  createdAt: number;
  unitId: number;
  url: string;
  method: string;
  headers?: Record<string, string>;
  body?: any;
  description: string;
  status: "pending" | "syncing" | "failed";
  retries: number;
  lastError?: string;
}

export interface CachedSnapshot<T = any> {
  key: string;
  data: T;
  updatedAt: number;
}

let dbInstance: IDBDatabase | null = null;

export function openOfflineDB(): Promise<IDBDatabase> {
  if (dbInstance) {
    return Promise.resolve(dbInstance);
  }

  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB não disponível no ambiente"));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
      const db = (event.target as IDBOpenDBRequest).result;

      // Store para dados locais de leitura rápida offline (quartos, produtos, camareiras, etc.)
      if (!db.objectStoreNames.contains("snapshots")) {
        db.createObjectStore("snapshots", { keyPath: "key" });
      }

      // Store para fila de operações pendentes (Sync Queue)
      if (!db.objectStoreNames.contains("sync_queue")) {
        const queueStore = db.createObjectStore("sync_queue", {
          keyPath: "id",
          autoIncrement: true,
        });
        queueStore.createIndex("status", "status", { unique: false });
        queueStore.createIndex("createdAt", "createdAt", { unique: false });
        queueStore.createIndex("uuid", "uuid", { unique: true });
      }
    };

    request.onsuccess = () => {
      dbInstance = request.result;
      dbInstance.onclose = () => {
        dbInstance = null;
      };
      resolve(dbInstance);
    };

    request.onerror = () => {
      reject(request.error || new Error("Erro ao abrir IndexedDB"));
    };
  });
}

// ---------------- SNAPSHOTS ----------------

export async function saveSnapshot<T = any>(key: string, data: T): Promise<void> {
  try {
    const db = await openOfflineDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("snapshots", "readwrite");
      const store = tx.objectStore("snapshots");
      const item: CachedSnapshot<T> = {
        key,
        data,
        updatedAt: Date.now(),
      };
      const req = store.put(item);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn(`[IndexedDB] Falha ao salvar snapshot ${key}:`, err);
  }
}

export async function getSnapshot<T = any>(key: string): Promise<T | null> {
  try {
    const db = await openOfflineDB();
    return new Promise((resolve) => {
      const tx = db.transaction("snapshots", "readonly");
      const store = tx.objectStore("snapshots");
      const req = store.get(key);
      req.onsuccess = () => {
        if (req.result && req.result.data !== undefined) {
          resolve(req.result.data as T);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

// ---------------- SYNC QUEUE ----------------

export async function enqueueOp(
  op: Omit<QueuedOp, "id" | "createdAt" | "status" | "retries">
): Promise<number> {
  const db = await openOfflineDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("sync_queue", "readwrite");
    const store = tx.objectStore("sync_queue");
    const newOp: QueuedOp = {
      ...op,
      createdAt: Date.now(),
      status: "pending",
      retries: 0,
    };
    const req = store.add(newOp);
    req.onsuccess = () => resolve(req.result as number);
    req.onerror = () => reject(req.error);
  });
}

export async function getPendingOps(): Promise<QueuedOp[]> {
  try {
    const db = await openOfflineDB();
    return new Promise((resolve) => {
      const tx = db.transaction("sync_queue", "readonly");
      const store = tx.objectStore("sync_queue");
      const req = store.getAll();
      req.onsuccess = () => {
        const list: QueuedOp[] = req.result || [];
        // Ordena por ordem cronológica (FIFO)
        list.sort((a, b) => a.createdAt - b.createdAt);
        resolve(list);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function updateOpStatus(
  id: number,
  status: QueuedOp["status"],
  lastError?: string
): Promise<void> {
  try {
    const db = await openOfflineDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("sync_queue", "readwrite");
      const store = tx.objectStore("sync_queue");
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const item: QueuedOp = getReq.result;
        if (!item) return resolve();
        item.status = status;
        if (lastError) item.lastError = lastError;
        if (status === "failed") item.retries = (item.retries || 0) + 1;
        const putReq = store.put(item);
        putReq.onsuccess = () => resolve();
        putReq.onerror = () => reject(putReq.error);
      };
      getReq.onerror = () => reject(getReq.error);
    });
  } catch {}
}

export async function removeOp(id: number): Promise<void> {
  try {
    const db = await openOfflineDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("sync_queue", "readwrite");
      const store = tx.objectStore("sync_queue");
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {}
}

export async function countPendingOps(): Promise<number> {
  try {
    const ops = await getPendingOps();
    return ops.length;
  } catch {
    return 0;
  }
}
