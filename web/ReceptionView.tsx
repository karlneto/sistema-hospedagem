import React, { useEffect, useState, useCallback } from "react";
import {
  Clock,
  LogOut,
  Moon,
  Plus,
  Printer,
  Search,
  Trash2,
  History,
  Wallet,
  X,
} from "lucide-react";
import {
  apiFetch,
  formatBRL,
  formatDateTimeBr,
  formatElapsed,
  formatTimeOnlyBr,
} from "./api";
import { PrintModal } from "./PrintModal";
import { SyncStatusBadge } from "./SyncStatusBadge";
import { PWAInstallButton } from "./PWAInstallButton";

interface ReceptionViewProps {
  unitId: number;
  unitTitle?: string;
  user: any;
  onLogout: () => void;
  onCashSessionClosed?: (receiptText: string, sessionId?: number | string) => void;
}

export const ReceptionView: React.FC<ReceptionViewProps> = ({
  unitId,
  unitTitle,
  user,
  onLogout,
  onCashSessionClosed,
}) => {
  const [rooms, setRooms] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<any[]>([]);
  const [maids, setMaids] = useState<any[]>([]);
  const [sessionData, setSessionData] = useState<any>(null);
  const [historyRows, setHistoryRows] = useState<any[]>([]);
  const [activeView, setActiveView] = useState<"rooms" | "history" | "cash">("rooms");
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ msg: string; type: "ok" | "err" } | null>(null);

  // Room Detail Modal State
  const [selectedRoom, setSelectedRoom] = useState<any | null>(null);
  const [chargeData, setChargeData] = useState<any | null>(null);
  const [prodSearch, setProdSearch] = useState("");
  const [selectedMethodId, setSelectedMethodId] = useState<number | null>(null);
  const [payAmount, setPayAmount] = useState<string>("");
  const [receivedAmount, setReceivedAmount] = useState<string>("");
  const [cancelReason, setCancelReason] = useState("");
  const [showCancelBox, setShowCancelBox] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Open / Close Cash Modals
  const [showOpenCashModal, setShowOpenCashModal] = useState(false);
  const [selectedMaidId, setSelectedMaidId] = useState<number | "">("");
  const [openingCash, setOpeningCash] = useState("0");
  const [countedCash, setCountedCash] = useState("");
  const [closingNotes, setClosingNotes] = useState("");

  // Thermal Print Modal
  const [printModal, setPrintModal] = useState<{
    title: string;
    content: string;
    closeButtonText?: string;
    onCloseCallback?: () => void;
  } | null>(null);
  const [, setTick] = useState(0);

  const notify = (msg: string, type: "ok" | "err" = "ok") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const roomsVersionRef = React.useRef<number>(0);

  const loadAll = useCallback(async () => {
    try {
      const [roomsRes, prodsRes, pmsRes, maidsRes, sessRes] = await Promise.all([
        apiFetch("/api/rooms", { unitId }),
        apiFetch("/api/products", { unitId }),
        apiFetch("/api/payment-methods", { unitId }),
        apiFetch("/api/maids", { unitId }),
        apiFetch("/api/reports/current-session", { unitId }),
      ]);
      setRooms(roomsRes || []);
      setProducts((prodsRes || []).filter((p: any) => p.active === 1));
      setPaymentMethods(pmsRes || []);
      setMaids(maidsRes || []);
      setSessionData(sessRes || null);
      if (pmsRes?.length > 0 && !selectedMethodId) {
        setSelectedMethodId(pmsRes[0].id);
      }
      if (!sessRes?.session) {
        setShowOpenCashModal(true);
      }
    } catch (e: any) {
      notify(e.message, "err");
    } finally {
      setLoading(false);
    }
  }, [unitId, selectedMethodId]);

  // Polling leve e binário: verifica versão (25 bytes) a cada 15s em vez de 5 requests pesados
  const pollPulse = useCallback(async () => {
    try {
      const pulse = await apiFetch(`/api/sync/pulse?v=${roomsVersionRef.current}`, { unitId });
      if (pulse && !pulse.up_to_date && pulse.rooms) {
        roomsVersionRef.current = pulse.version;
        setRooms(pulse.rooms);
        if (pulse.session !== undefined) {
          setSessionData((prev: any) => ({ ...prev, session: pulse.session }));
        }
      }
    } catch {
      // Falha silenciosa em caso de offline momentâneo
    }
  }, [unitId]);

  const loadRoomCalculation = useCallback(
    async (occId: number) => {
      try {
        const calc = await apiFetch(`/api/occupations/${occId}/calculate?forceMinCharge=true`, {
          unitId,
        });
        setChargeData(calc);
        setPayAmount(String(calc.remaining_amount.toFixed(2)));
        setReceivedAmount(String(calc.remaining_amount.toFixed(2)));
      } catch (e: any) {
        notify(e.message, "err");
      }
    },
    [unitId]
  );

  useEffect(() => {
    loadAll();
    const timer = setInterval(() => {
      setTick((t) => t + 1);
    }, 1000);
    const refresh = setInterval(pollPulse, 15000);
    const handleSyncDone = () => {
      loadAll();
    };
    window.addEventListener("hospedagem-sync-completed", handleSyncDone);

    return () => {
      clearInterval(timer);
      clearInterval(refresh);
      window.removeEventListener("hospedagem-sync-completed", handleSyncDone);
    };
  }, [loadAll, pollPulse]);

  useEffect(() => {
    if (activeView === "history") {
      apiFetch("/api/history?limit=60", { unitId })
        .then((r) => setHistoryRows(r || []))
        .catch(() => {});
    }
  }, [activeView, unitId]);

  useEffect(() => {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/api/ws?unit_id=${unitId}`);
    ws.onmessage = () => {
      loadAll();
      if (selectedRoom?.active_occupation_id) {
        loadRoomCalculation(selectedRoom.active_occupation_id);
      }
    };
    return () => ws.close();
  }, [unitId, loadAll, selectedRoom, loadRoomCalculation]);

  const handleCardClick = async (room: any) => {
    if (room.status === "available") {
      if (!sessionData?.session) {
        setShowOpenCashModal(true);
        return;
      }
      try {
        setSubmitting(true);
        await apiFetch(`/api/rooms/${room.id}/open`, { method: "POST", unitId });
        notify(`Quarto ${room.number} aberto.`);
        await loadAll();
      } catch (e: any) {
        notify(e.message, "err");
      } finally {
        setSubmitting(false);
      }
    } else if (room.status === "occupied") {
      setSelectedRoom(room);
      setShowCancelBox(false);
      setCancelReason("");
      if (room.active_occupation_id) {
        await loadRoomCalculation(room.active_occupation_id);
      }
    }
  };

  const handleAddProduct = async (product: any) => {
    if (!selectedRoom?.active_occupation_id) return;
    try {
      await apiFetch(`/api/occupations/${selectedRoom.active_occupation_id}/add-product`, {
        method: "POST",
        unitId,
        body: JSON.stringify({ product_id: product.id, quantity: 1 }),
      });
      await loadRoomCalculation(selectedRoom.active_occupation_id);
      await loadAll();
    } catch (e: any) {
      notify(e.message, "err");
    }
  };

  const handleRemoveProduct = async (occProdId: number) => {
    if (!selectedRoom?.active_occupation_id) return;
    try {
      await apiFetch(`/api/occupations/${selectedRoom.active_occupation_id}/remove-product`, {
        method: "POST",
        unitId,
        body: JSON.stringify({ occupation_product_id: occProdId, reason: "Estorno" }),
      });
      await loadRoomCalculation(selectedRoom.active_occupation_id);
      await loadAll();
    } catch (e: any) {
      notify(e.message, "err");
    }
  };

  const handleToggleOvernight = async () => {
    if (!selectedRoom?.active_occupation_id) return;
    try {
      await apiFetch(`/api/occupations/${selectedRoom.active_occupation_id}/apply-overnight`, {
        method: "POST",
        unitId,
      });
      await loadRoomCalculation(selectedRoom.active_occupation_id);
      await loadAll();
    } catch (e: any) {
      notify(e.message, "err");
    }
  };

  const handleConfirmPayment = async () => {
    if (!selectedRoom?.active_occupation_id || !selectedMethodId) return;
    const amt = parseFloat(payAmount.replace(",", ".")) || 0;
    const rec = parseFloat(receivedAmount.replace(",", ".")) || amt;
    if (amt <= 0) return notify("Valor inválido", "err");

    const methodObj = paymentMethods.find((m) => m.id === selectedMethodId);
    try {
      setSubmitting(true);
      const res = await apiFetch(`/api/occupations/${selectedRoom.active_occupation_id}/payment`, {
        method: "POST",
        unitId,
        body: JSON.stringify({
          method_id: selectedMethodId,
          method_name: methodObj?.name || "",
          amount: amt,
          received_amount: rec,
        }),
      });

      if (res.closed) {
        const roomNum = selectedRoom.number;
        setSelectedRoom(null);
        setChargeData(null);
        await loadAll();
        if (res.receipt_text) {
          setPrintModal({
            title: `Cupom — Quarto ${roomNum}`,
            content: res.receipt_text,
          });
        }
      } else {
        await loadRoomCalculation(selectedRoom.active_occupation_id);
        await loadAll();
      }
    } catch (e: any) {
      notify(e.message, "err");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelOccupation = async () => {
    if (!selectedRoom?.active_occupation_id || !cancelReason.trim()) {
      return notify("Informe o motivo", "err");
    }
    try {
      setSubmitting(true);
      await apiFetch(`/api/occupations/${selectedRoom.active_occupation_id}/cancel`, {
        method: "POST",
        unitId,
        body: JSON.stringify({ reason: cancelReason }),
      });
      setSelectedRoom(null);
      setChargeData(null);
      await loadAll();
    } catch (e: any) {
      notify(e.message, "err");
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenCashSession = async () => {
    if (!selectedMaidId) return notify("Selecione a camareira", "err");
    try {
      setSubmitting(true);
      await apiFetch("/api/sessions/open", {
        method: "POST",
        unitId,
        body: JSON.stringify({
          maid_id: Number(selectedMaidId),
          opening_amount: parseFloat(openingCash.replace(",", ".")) || 0,
        }),
      });
      setShowOpenCashModal(false);
      await loadAll();
    } catch (e: any) {
      notify(e.message, "err");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseCashSession = async () => {
    if (!sessionData?.session || countedCash === "") {
      return notify("Informe o valor contado na gaveta", "err");
    }
    try {
      setSubmitting(true);
      const res = await apiFetch("/api/sessions/close", {
        method: "POST",
        unitId,
        body: JSON.stringify({
          session_id: sessionData.session.id,
          counted_amount: parseFloat(countedCash.replace(",", ".")) || 0,
          notes: closingNotes,
        }),
      });
      setCountedCash("");
      setClosingNotes("");
      if (onCashSessionClosed) {
        onCashSessionClosed(res.receipt_text, res.session?.id || sessionData.session.id);
      } else {
        onLogout();
      }
    } catch (e: any) {
      notify(e.message, "err");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrintOccupation = async (occId: number, roomNumber: string) => {
    try {
      const res = await apiFetch(`/api/print/occupation/${occId}`, {
        method: "POST",
        unitId,
      });
      if (res.text_content) {
        setPrintModal({
          title: `Cupom Quarto ${roomNumber}`,
          content: res.text_content,
        });
      }
    } catch (e: any) {
      notify(e.message, "err");
    }
  };

  const filteredProducts = products.filter(
    (p) => !prodSearch.trim() || p.name.toLowerCase().includes(prodSearch.toLowerCase())
  );

  const selectedMethod = paymentMethods.find((m) => m.id === selectedMethodId);
  const isCashPayment = selectedMethod?.type === "cash";
  const calculatedChange = Math.max(
    0,
    (parseFloat(receivedAmount.replace(",", ".")) || 0) -
      (parseFloat(payAmount.replace(",", ".")) || 0)
  );

  return (
    <div className="min-h-screen bg-[#f0f2f5] text-[#1a1d23]">
      {toast && (
        <div
          className={`fixed right-5 top-5 z-50 rounded-lg px-4 py-3 text-xs font-semibold text-white shadow-md ${
            toast.type === "err" ? "bg-[#dc2626]" : "bg-[#16a34a]"
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Clean Minimalist Topbar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[#dde1e7] bg-white px-5 shadow-xs">
        <div className="flex items-center gap-4">
          <span className="text-base font-bold text-[#1a1d23]">{unitTitle}</span>
          <nav className="flex items-center gap-1">
            <button
              onClick={() => setActiveView("rooms")}
              className={`h-9 rounded-lg px-3 text-xs font-semibold transition ${
                activeView === "rooms"
                  ? "bg-[#dbeafe] text-[#2563eb]"
                  : "text-[#6b7280] hover:bg-[#f3f4f6] hover:text-[#1a1d23]"
              }`}
            >
              Quartos
            </button>
            <button
              onClick={() => setActiveView("cash")}
              className={`flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
                activeView === "cash"
                  ? "bg-[#dbeafe] text-[#2563eb]"
                  : "text-[#6b7280] hover:bg-[#f3f4f6] hover:text-[#1a1d23]"
              }`}
            >
              <Wallet className="h-3.5 w-3.5" />
              Caixa
            </button>
            <button
              onClick={() => setActiveView("history")}
              className={`flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
                activeView === "history"
                  ? "bg-[#dbeafe] text-[#2563eb]"
                  : "text-[#6b7280] hover:bg-[#f3f4f6] hover:text-[#1a1d23]"
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Histórico
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-2.5 text-xs">
          <SyncStatusBadge />
          <PWAInstallButton unitName={unitTitle} />
          <span className="text-[#6b7280]">
            Operador: <strong className="text-[#1a1d23]">{user.username}</strong>
            {sessionData?.session?.maid_name && (
              <>
                {" "}
                • Camareira: <strong className="text-[#1a1d23]">{sessionData.session.maid_name}</strong>
              </>
            )}
          </span>
          {!sessionData?.session && (
            <button
              onClick={() => setShowOpenCashModal(true)}
              className="h-9 rounded-lg bg-[#16a34a] px-3 text-xs font-semibold text-white hover:bg-[#15803d]"
            >
              Abrir Caixa
            </button>
          )}
          <button
            onClick={onLogout}
            className="flex h-9 items-center gap-1 rounded-lg border border-[#dde1e7] bg-[#f3f4f6] px-3 text-xs font-medium text-[#1a1d23] hover:bg-[#dde1e7]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sair
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] p-5">
        {/* VIEW 1: ROOMS GRID — OPÇÃO C (Bloco Lateral Sólido Colorido + Painel Horizontal) */}
        {activeView === "rooms" && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {loading ? (
              <p className="col-span-full py-12 text-center text-sm text-[#6b7280]">
                Carregando quartos...
              </p>
            ) : (
              rooms.map((room) => {
                const isOccupied = room.status === "occupied";
                const isAvailable = room.status === "available";
                const formattedType = (room.type_name || room.name || "Suíte Simples")
                  .toLowerCase()
                  .replace(/(?:^|\s)\S/g, (a: string) => a.toUpperCase());

                return (
                  <div
                    key={room.id}
                    onClick={() => handleCardClick(room)}
                    className="group flex min-h-[146px] cursor-pointer select-none overflow-hidden rounded-xl border border-[#dde1e7] bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
                  >
                    {/* Left 36% Solid Colored Block */}
                    <div
                      className={`flex w-[36%] shrink-0 flex-col items-center justify-center px-3 py-4 text-white ${
                        isOccupied
                          ? "bg-[#dc2626]"
                          : isAvailable
                          ? "bg-[#16a34a]"
                          : "bg-[#d97706]"
                      }`}
                    >
                      <span className="text-5xl font-black leading-none tracking-tight text-white">
                        {room.number}
                      </span>
                      <span className="mt-2 text-xs font-extrabold uppercase tracking-wider text-white">
                        {isOccupied ? "OCUPADO" : isAvailable ? "LIVRE" : room.status}
                      </span>
                    </div>

                    {/* Right 64% White Horizontal Info Block */}
                    <div className="flex flex-1 flex-col justify-between bg-white p-3.5">
                      {isOccupied ? (
                        <>
                          {/* Top Row: Tempo | Entrada */}
                          <div className="flex items-center justify-between border-b border-[#e5e7eb] pb-2.5">
                            <div className="flex items-center gap-2">
                              <Clock className="h-5 w-5 shrink-0 text-[#1a1d23]" />
                              <div>
                                <span className="block text-[11px] font-medium leading-tight text-[#6b7280]">
                                  Tempo:
                                </span>
                                <strong className="text-base font-extrabold tabular-nums text-[#1a1d23]">
                                  {formatElapsed(room.occupation_started_at)}
                                </strong>
                              </div>
                            </div>

                            <div className="mx-2 h-8 w-px bg-[#e5e7eb]" />

                            <div className="pr-1 text-left">
                              <span className="block text-[11px] font-medium leading-tight text-[#6b7280]">
                                Entrada:
                              </span>
                              <strong className="text-base font-extrabold tabular-nums text-[#1a1d23]">
                                {formatTimeOnlyBr(room.occupation_started_at)}
                              </strong>
                            </div>
                          </div>

                          {/* Bottom Row: Total Atual | Consumo */}
                          <div className="flex items-center justify-between pt-2.5">
                            <div>
                              <span className="block text-[11px] font-medium leading-tight text-[#6b7280]">
                                Total Atual:
                              </span>
                              <strong className="text-lg font-black text-[#1d4ed8]">
                                {room.total_amount != null ? formatBRL(room.total_amount) : "—"}
                              </strong>
                            </div>

                            <div className="rounded-lg bg-[#f1f5f9] px-2.5 py-1.5 text-center">
                              <span className="block text-[10px] font-medium leading-tight text-[#64748b]">
                                Consumo:
                              </span>
                              <strong className="text-xs font-extrabold text-[#1e293b]">
                                {formatBRL(room.products_amount || 0)}
                              </strong>
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            <h3 className="truncate text-base font-bold text-[#1a1d23]">
                              {formattedType}
                            </h3>
                            <p className="mt-1 text-xs text-[#6b7280]">
                              Inicial (1h):{" "}
                              <strong className="text-sm font-extrabold text-[#1a1d23]">
                                {formatBRL(room.effective_base_price || 0)}
                              </strong>
                            </p>
                          </div>

                          <div className="mt-2 flex h-8 w-full items-center justify-center rounded-lg border border-[#d1d5db] bg-white text-xs font-semibold text-[#1a1d23] transition group-hover:border-[#16a34a] group-hover:bg-[#f0fdf4] group-hover:text-[#16a34a]">
                            Iniciar Entrada
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* VIEW 2: CASH SESSION */}
        {activeView === "cash" && (
          <div className="mx-auto max-w-3xl rounded-xl border border-[#dde1e7] bg-white p-6 shadow-xs">
            <h2 className="mb-4 text-lg font-bold text-[#1a1d23]">Controle de Caixa</h2>
            {sessionData?.session ? (
              <div className="space-y-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-[#dde1e7] bg-[#f9fafb] p-3.5">
                    <span className="text-xs text-[#6b7280]">Total Recebido</span>
                    <p className="mt-1 text-lg font-bold text-[#16a34a]">
                      {formatBRL(sessionData.financial?.total_received)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#dde1e7] bg-[#f9fafb] p-3.5">
                    <span className="text-xs text-[#6b7280]">Dinheiro Esperado</span>
                    <p className="mt-1 text-lg font-bold text-[#1a1d23]">
                      {formatBRL(sessionData.financial?.expected_balance)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#dde1e7] bg-[#f9fafb] p-3.5">
                    <span className="text-xs text-[#6b7280]">Pix</span>
                    <p className="mt-1 text-lg font-bold text-[#2563eb]">
                      {formatBRL(sessionData.financial?.pix_received)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#dde1e7] bg-[#f9fafb] p-3.5">
                    <span className="text-xs text-[#6b7280]">Cartões</span>
                    <p className="mt-1 text-lg font-bold text-[#1a1d23]">
                      {formatBRL(
                        (sessionData.financial?.debit_received || 0) +
                          (sessionData.financial?.credit_received || 0)
                      )}
                    </p>
                  </div>
                </div>

                <div className="border-t border-[#dde1e7] pt-4">
                  <label className="mb-1.5 block text-xs font-medium text-[#1a1d23]">
                    Valor Contado em Dinheiro na Gaveta (R$)
                  </label>
                  <div className="flex gap-3">
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0,00"
                      value={countedCash}
                      onChange={(e) => setCountedCash(e.target.value)}
                      className="h-11 max-w-xs rounded-lg border border-[#dde1e7] px-3 text-sm"
                    />
                    <button
                      disabled={submitting}
                      onClick={handleCloseCashSession}
                      className="h-11 rounded-lg bg-[#dc2626] px-5 text-sm font-semibold text-white transition hover:bg-[#b91c1c] disabled:opacity-50"
                    >
                      {submitting ? "Fechando Caixa e Saindo..." : "Fechar Caixa e Sair"}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                onClick={() => setShowOpenCashModal(true)}
                className="h-11 rounded-lg bg-[#2563eb] px-5 text-sm font-semibold text-white"
              >
                Abrir Turno de Caixa
              </button>
            )}
          </div>
        )}

        {/* VIEW 3: HISTORY */}
        {activeView === "history" && (
          <div className="overflow-hidden rounded-xl border border-[#dde1e7] bg-white shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde1e7] bg-[#f9fafb] text-[#6b7280] uppercase">
                <tr>
                  <th className="px-4 py-3">Quarto</th>
                  <th className="px-4 py-3">Entrada</th>
                  <th className="px-4 py-3">Saída</th>
                  <th className="px-4 py-3">Operador</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Cupom</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#dde1e7]">
                {historyRows.map((row) => (
                  <tr key={row.id} className="hover:bg-[#f9fafb]">
                    <td className="px-4 py-3 font-bold">Quarto {row.room_number}</td>
                    <td className="px-4 py-3 text-[#6b7280]">{formatDateTimeBr(row.started_at)}</td>
                    <td className="px-4 py-3 text-[#6b7280]">{formatDateTimeBr(row.ended_at)}</td>
                    <td className="px-4 py-3 text-[#6b7280]">{row.user_name}</td>
                    <td className="px-4 py-3 text-right font-bold text-[#16a34a]">
                      {formatBRL(row.total_amount_snapshot)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => handlePrintOccupation(row.id, row.room_number)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#dde1e7] bg-[#f3f4f6] px-3 text-xs font-medium text-[#1a1d23] hover:bg-[#dde1e7]"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Imprimir
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {/* MODAL: ROOM DETAILS, CONSUMPTION & CHECKOUT (Light System Palette) */}
      {selectedRoom && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#dde1e7] bg-white shadow-xl">
            <header className="flex items-center justify-between border-b border-[#dde1e7] px-6 py-4">
              <div>
                <h2 className="text-lg font-bold text-[#1a1d23]">
                  Quarto {selectedRoom.number} — {selectedRoom.type_name || "Suíte"}
                </h2>
                <p className="text-xs text-[#6b7280]">
                  Entrada: {formatDateTimeBr(chargeData?.started_at || selectedRoom.occupation_started_at)} •{" "}
                  Tempo: <strong>{formatElapsed(chargeData?.started_at || selectedRoom.occupation_started_at)}</strong>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleToggleOvernight}
                  className={`flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                    chargeData?.overnight_applied
                      ? "border-[#2563eb] bg-[#dbeafe] text-[#2563eb]"
                      : "border-[#dde1e7] bg-[#f3f4f6] text-[#1a1d23]"
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  {chargeData?.overnight_applied ? "Pernoite Ativa" : "Aplicar Pernoite"}
                </button>
                <button
                  onClick={() => {
                    setSelectedRoom(null);
                    setChargeData(null);
                  }}
                  className="rounded-lg p-1.5 text-[#6b7280] hover:bg-[#f3f4f6]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </header>

            <div className="grid flex-1 grid-cols-1 divide-y divide-[#dde1e7] overflow-y-auto lg:grid-cols-12 lg:divide-x lg:divide-y-0">
              {/* Left: Consumption (Sorted by Most Ordered in this Unit, No Category Bar) */}
              <div className="flex flex-col p-5 lg:col-span-7">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase text-[#6b7280]">
                    Adicionar Produto (Mais Pedidos)
                  </span>
                  <div className="relative w-56">
                    <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#6b7280]" />
                    <input
                      type="text"
                      placeholder="Buscar produto..."
                      value={prodSearch}
                      onChange={(e) => setProdSearch(e.target.value)}
                      className="h-8 w-full rounded-lg border border-[#dde1e7] pl-8 pr-2 text-xs"
                    />
                  </div>
                </div>

                <div className="grid max-h-[250px] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
                  {filteredProducts.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => handleAddProduct(p)}
                      className="flex items-center justify-between rounded-lg border border-[#dde1e7] bg-[#f9fafb] p-2.5 text-left hover:border-[#2563eb] hover:bg-[#dbeafe]/30"
                    >
                      <div className="min-w-0 pr-1">
                        <p className="truncate text-xs font-semibold text-[#1a1d23]">{p.name}</p>
                        <p className="text-xs font-bold text-[#16a34a]">{formatBRL(p.sale_price)}</p>
                      </div>
                      <Plus className="h-4 w-4 shrink-0 text-[#2563eb]" />
                    </button>
                  ))}
                </div>

                <div className="mt-4 flex-1 rounded-lg border border-[#dde1e7] bg-[#f9fafb] p-3">
                  <div className="mb-2 flex justify-between text-xs font-semibold text-[#6b7280]">
                    <span>Consumo ({chargeData?.products?.length || 0})</span>
                    <span>{formatBRL(chargeData?.products_amount || 0)}</span>
                  </div>
                  <div className="max-h-[140px] divide-y divide-[#dde1e7] overflow-y-auto text-xs">
                    {(chargeData?.products || []).map((item: any) => (
                      <div key={item.id} className="flex items-center justify-between py-1.5">
                        <span>
                          <strong>{item.quantity}x</strong> {item.product_name}
                        </span>
                        <div className="flex items-center gap-2">
                          <strong>{formatBRL(item.total_price)}</strong>
                          <button
                            onClick={() => handleRemoveProduct(item.id)}
                            className="text-[#dc2626] hover:opacity-75"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right: Billing & Payment */}
              <div className="flex flex-col justify-between bg-[#f9fafb] p-5 lg:col-span-5">
                <div className="space-y-4">
                  <div className="rounded-lg border border-[#dde1e7] bg-white p-4 text-sm">
                    {(chargeData?.calculation_details || []).map((d: any, i: number) => (
                      <div key={i} className="flex justify-between py-0.5 text-[#6b7280]">
                        <span>{d.label}</span>
                        <strong className="text-[#1a1d23]">{formatBRL(d.amount)}</strong>
                      </div>
                    ))}
                    <div className="flex justify-between py-0.5 text-[#6b7280]">
                      <span>Consumo</span>
                      <strong className="text-[#1a1d23]">
                        {formatBRL(chargeData?.products_amount || 0)}
                      </strong>
                    </div>
                    <div className="mt-2 flex items-center justify-between border-t border-[#dde1e7] pt-2">
                      <span className="font-bold text-[#1a1d23]">Total a Pagar</span>
                      <span className="text-2xl font-black text-[#2563eb]">
                        {formatBRL(chargeData?.remaining_amount || 0)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {paymentMethods.map((pm) => (
                      <button
                        key={pm.id}
                        onClick={() => setSelectedMethodId(pm.id)}
                        className={`h-10 rounded-lg border text-xs font-bold transition ${
                          selectedMethodId === pm.id
                            ? "border-[#2563eb] bg-[#2563eb] text-white"
                            : "border-[#dde1e7] bg-white text-[#1a1d23]"
                        }`}
                      >
                        {pm.name}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#6b7280]">
                        Valor (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        className="h-10 w-full rounded-lg border border-[#dde1e7] bg-white px-3 text-base font-bold"
                      />
                    </div>
                    {isCashPayment && (
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[#6b7280]">
                          Recebido (R$)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={receivedAmount}
                          onChange={(e) => setReceivedAmount(e.target.value)}
                          className="h-10 w-full rounded-lg border border-[#dde1e7] bg-white px-3 text-base font-bold"
                        />
                      </div>
                    )}
                  </div>

                  {isCashPayment && calculatedChange > 0 && (
                    <div className="flex items-center justify-between rounded-lg bg-[#dcfce7] px-3.5 py-2 text-xs font-bold text-[#16a34a]">
                      <span>Troco:</span>
                      <span className="text-base">{formatBRL(calculatedChange)}</span>
                    </div>
                  )}

                  {selectedRoom.active_occupation_id && (
                    <button
                      type="button"
                      onClick={() =>
                        handlePrintOccupation(selectedRoom.active_occupation_id, selectedRoom.number)
                      }
                      className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-[#2563eb] bg-[#eff6ff] text-xs font-bold text-[#2563eb] transition hover:bg-[#dbeafe]"
                    >
                      <Printer className="h-4 w-4" />
                      Ver / Imprimir Nota antes de Finalizar
                    </button>
                  )}

                  <button
                    disabled={submitting}
                    onClick={handleConfirmPayment}
                    className="h-12 w-full rounded-lg bg-[#16a34a] text-sm font-bold text-white hover:bg-[#15803d]"
                  >
                    Receber e Fechar Quarto
                  </button>

                  <div className="border-t border-[#dde1e7] pt-2">
                    {!showCancelBox ? (
                      <button
                        onClick={() => setShowCancelBox(true)}
                        className="w-full text-center text-xs text-[#dc2626] hover:underline"
                      >
                        Cancelar ocupação
                      </button>
                    ) : (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Motivo do cancelamento..."
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          className="h-9 flex-1 rounded-lg border border-[#dde1e7] bg-white px-2.5 text-xs"
                        />
                        <button
                          onClick={handleCancelOccupation}
                          className="h-9 rounded-lg bg-[#dc2626] px-3 text-xs font-semibold text-white"
                        >
                          Confirmar
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: OPEN CASH SHIFT */}
      {showOpenCashModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-[#dde1e7] bg-white p-6 shadow-xl">
            <h3 className="mb-4 text-base font-bold text-[#1a1d23]">Abrir Turno de Caixa</h3>
            <div className="mb-4">
              <label className="mb-1.5 block text-xs font-medium text-[#6b7280]">
                Camareira do Plantão
              </label>
              <div className="grid grid-cols-2 gap-2">
                {maids.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMaidId(m.id)}
                    className={`h-10 rounded-lg border text-xs font-semibold ${
                      selectedMaidId === m.id
                        ? "border-[#2563eb] bg-[#2563eb] text-white"
                        : "border-[#dde1e7] bg-[#f9fafb] text-[#1a1d23]"
                    }`}
                  >
                    {m.name}
                  </button>
                ))}
              </div>
            </div>
            <div className="mb-5">
              <label className="mb-1.5 block text-xs font-medium text-[#6b7280]">
                Fundo de Caixa Inicial (R$)
              </label>
              <input
                type="number"
                step="0.01"
                value={openingCash}
                onChange={(e) => setOpeningCash(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#dde1e7] px-3 text-sm"
              />
            </div>
            <button
              disabled={submitting}
              onClick={handleOpenCashSession}
              className="h-11 w-full rounded-lg bg-[#2563eb] text-sm font-semibold text-white hover:bg-[#1d4ed8]"
            >
              Iniciar Plantão
            </button>
          </div>
        </div>
      )}

      {printModal && (
        <PrintModal
          title={printModal.title}
          content={printModal.content}
          closeButtonText={printModal.closeButtonText}
          onClose={() => {
            const cb = printModal.onCloseCallback;
            setPrintModal(null);
            if (cb) cb();
          }}
        />
      )}
    </div>
  );
};
