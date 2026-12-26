// web/offline/optimistic.ts — Aplicação otimista em snapshots locais durante operação offline
import { getSnapshot, saveSnapshot } from "./db";

export async function applyOptimisticUpdate(
  path: string,
  method: string,
  unitId: number,
  payload: any
): Promise<any> {
  const roomsKey = `rooms_${unitId}`;
  const sessionKey = `session_${unitId}`;

  try {
    // 1. Abrir Quarto: POST /api/rooms/:id/open
    const openMatch = path.match(/^\/api\/rooms\/(\d+)\/open$/);
    if (openMatch && method === "POST") {
      const roomId = Number(openMatch[1]);
      const rooms = (await getSnapshot<any[]>(roomsKey)) || [];
      const tempOccId = -Date.now();
      const now = new Date().toISOString();

      const updated = rooms.map((r) => {
        if (r.id === roomId) {
          return {
            ...r,
            status: "occupied",
            active_occupation_id: tempOccId,
            occupation_started_at: now,
            occupation_total: Number(r.base_price || 50),
          };
        }
        return r;
      });
      await saveSnapshot(roomsKey, updated);
      return { ok: true, occupation_id: tempOccId, temp_occ_id: tempOccId, _offline: true };
    }

    // 2. Encerrar Ocupação / Pagamento: POST /api/occupations/:id/payment
    const payMatch = path.match(/^\/api\/occupations\/(-?\d+)\/payment$/);
    if (payMatch && method === "POST") {
      const occId = Number(payMatch[1]);
      const rooms = (await getSnapshot<any[]>(roomsKey)) || [];
      const updated = rooms.map((r) => {
        if (r.active_occupation_id === occId) {
          return {
            ...r,
            status: "cleaning",
            active_occupation_id: null,
            occupation_started_at: null,
          };
        }
        return r;
      });
      await saveSnapshot(roomsKey, updated);
      return {
        ok: true,
        _offline: true,
        receipt_text: `================================\n   COMPROVANTE OFFLINE\n================================\nQuarto Finalizado (Local)\nValor: R$ ${Number(payload?.amount || 0).toFixed(2)}\n================================`,
      };
    }

    // 3. Limpeza / Liberar Quarto: POST /api/rooms/:id/clean
    const cleanMatch = path.match(/^\/api\/rooms\/(\d+)\/clean$/);
    if (cleanMatch && method === "POST") {
      const roomId = Number(cleanMatch[1]);
      const rooms = (await getSnapshot<any[]>(roomsKey)) || [];
      const updated = rooms.map((r) => {
        if (r.id === roomId) {
          return {
            ...r,
            status: "available",
            active_occupation_id: null,
            occupation_started_at: null,
          };
        }
        return r;
      });
      await saveSnapshot(roomsKey, updated);
      return { ok: true, _offline: true, status: "available" };
    }

    // 4. Adicionar Produto / Consumo: POST /api/occupations/:id/add-product
    const addProdMatch = path.match(/^\/api\/occupations\/(-?\d+)\/add-product$/);
    if (addProdMatch && method === "POST") {
      const occId = Number(addProdMatch[1]);
      const rooms = (await getSnapshot<any[]>(roomsKey)) || [];
      const updated = rooms.map((r) => {
        if (r.active_occupation_id === occId) {
          return {
            ...r,
            occupation_total: (r.occupation_total || 0) + 15,
          };
        }
        return r;
      });
      await saveSnapshot(roomsKey, updated);
      return { ok: true, _offline: true, item: payload };
    }

    // 5. Remover Produto / Estorno: POST /api/occupations/:id/remove-product
    const remProdMatch = path.match(/^\/api\/occupations\/(-?\d+)\/remove-product$/);
    if (remProdMatch && method === "POST") {
      return { ok: true, _offline: true };
    }

    // 6. Abrir Caixa: POST /api/sessions/open
    if (path === "/api/sessions/open" && method === "POST") {
      const fakeSession = {
        session: {
          id: -Date.now(),
          unit_id: unitId,
          user_id: payload?.user_id || 1,
          opened_at: new Date().toISOString(),
          initial_cash: Number(payload?.initial_cash || 0),
          maid_name: payload?.maid_name || "Camareira Offline",
          status: "open",
        },
      };
      await saveSnapshot(sessionKey, fakeSession);
      return { ok: true, _offline: true, ...fakeSession };
    }

    // 7. Fechar Caixa: POST /api/sessions/close
    if (path === "/api/sessions/close" && method === "POST") {
      await saveSnapshot(sessionKey, { session: null });
      return {
        ok: true,
        _offline: true,
        receipt_text: `================================\n   FECHAMENTO DE CAIXA (OFFLINE)\n================================\nGravado na fila local para sync\nTotal Contado: R$ ${Number(payload?.counted_amount || 0).toFixed(2)}\nData: ${new Date().toLocaleString("pt-BR")}\n================================`,
      };
    }
  } catch (err) {
    console.warn("[OptimisticUpdate] Falha ao aplicar otimista:", err);
  }

  return { ok: true, _offline: true };
}
