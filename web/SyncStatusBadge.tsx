import React, { useEffect, useState } from "react";
import { Cloud, CloudOff, RefreshCw, CheckCircle2 } from "lucide-react";
import { syncEngine, SyncState } from "./offline/syncEngine";

export const SyncStatusBadge: React.FC = () => {
  const [syncState, setSyncState] = useState<SyncState>(syncEngine.getState());
  const [isRotating, setIsRotating] = useState(false);

  useEffect(() => {
    const unsubscribe = syncEngine.subscribe((state) => {
      setSyncState(state);
    });
    return unsubscribe;
  }, []);

  const handleManualSync = async () => {
    setIsRotating(true);
    await syncEngine.triggerSync();
    setTimeout(() => setIsRotating(false), 800);
  };

  const { isOnline, isSyncing, pendingCount } = syncState;

  if (isSyncing || isRotating) {
    return (
      <div
        title="Sincronizando dados locais com o servidor na nuvem..."
        className="flex items-center gap-1.5 rounded-lg border border-[#bfdbfe] bg-[#eff6ff] px-2.5 py-1 text-xs font-semibold text-[#1d4ed8]"
      >
        <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#2563eb]" />
        <span>Sincronizando {pendingCount > 0 ? `(${pendingCount})` : ""}</span>
      </div>
    );
  }

  if (!isOnline) {
    return (
      <button
        onClick={handleManualSync}
        title="O sistema está operando em modo offline. As alterações estão salvas no navegador e serão enviadas quando a internet voltar. Clique para tentar sincronizar agora."
        className="flex items-center gap-1.5 rounded-lg border border-[#fde68a] bg-[#fffbeb] px-2.5 py-1 text-xs font-semibold text-[#b45309] hover:bg-[#fef3c7]"
      >
        <CloudOff className="h-3.5 w-3.5 text-[#d97706]" />
        <span>Offline {pendingCount > 0 ? `• ${pendingCount} na fila` : "• Modo Local"}</span>
      </button>
    );
  }

  if (pendingCount > 0) {
    return (
      <button
        onClick={handleManualSync}
        title="Conexão restabelecida. Clique para enviar as alterações pendentes da fila para o servidor."
        className="flex items-center gap-1.5 rounded-lg border border-[#fed7aa] bg-[#fff7ed] px-2.5 py-1 text-xs font-semibold text-[#c2410c] hover:bg-[#ffedd5]"
      >
        <RefreshCw className="h-3.5 w-3.5 text-[#ea580c]" />
        <span>Sincronizar {pendingCount} pendente{pendingCount > 1 ? "s" : ""}</span>
      </button>
    );
  }

  return (
    <div
      title="Sistema conectado ao Cloudflare e 100% sincronizado"
      className="hidden sm:flex items-center gap-1.5 rounded-lg border border-[#bbf7d0] bg-[#f0fdf4] px-2.5 py-1 text-xs font-medium text-[#15803d]"
    >
      <CheckCircle2 className="h-3.5 w-3.5 text-[#16a34a]" />
      <span>Online</span>
    </div>
  );
};
