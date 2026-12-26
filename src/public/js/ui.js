// ui.js — Utilitários de UI e formatação (evita circular dependencies)
import { api } from "./api.js";

// ── Formatação ────────────────────────────────────────────────
export function fmtCurrency(v) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v || 0);
}
export function fmtDuration(mins) {
  if (!mins || mins < 0) return "0min";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}min` : `${m}min`;
}
export function fmtDateTime(dt) {
  if (!dt) return "—";
  return new Date(dt).toLocaleString("pt-BR");
}
export function fmtTime(dt) {
  if (!dt) return "—";
  return new Date(dt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}
export function diffMins(start) {
  return Math.floor((Date.now() - new Date(start).getTime()) / 60000);
}

// ── Toast ─────────────────────────────────────────────────────
export function toast(message, type = "success") {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

// ── Modal ─────────────────────────────────────────────────────
export function openModal(html, onClose = null) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML = html;
  document.body.appendChild(overlay);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) { closeModal(overlay); onClose?.(); }
  });
  const closeBtn = overlay.querySelector(".modal-close");
  if (closeBtn) closeBtn.addEventListener("click", () => { closeModal(overlay); onClose?.(); });
  return overlay;
}
export function closeModal(overlay) {
  if (overlay?.parentNode) overlay.parentNode.removeChild(overlay);
}

export function confirmAction(message) {
  return new Promise(resolve => {
    const overlay = openModal(`
      <div class="modal" style="max-width:360px">
        <div class="modal-header"><h2>Confirmar</h2><button class="modal-close">✕</button></div>
        <p style="margin-bottom:1.25rem">${message}</p>
        <div class="modal-footer">
          <button class="btn-secondary" id="confirm-no">Cancelar</button>
          <button class="btn-danger" id="confirm-yes">Confirmar</button>
        </div>
      </div>`);
    overlay.querySelector("#confirm-yes").onclick = () => { closeModal(overlay); resolve(true); };
    overlay.querySelector("#confirm-no").onclick = () => { closeModal(overlay); resolve(false); };
  });
}

// ── Impressão ─────────────────────────────────────────────────
export function showPrintPreviewModal(text, entityId, type = "session", onFinish = null, onPrint = null) {
  const overlay = openModal(`
    <div class="modal print-modal">
      <div class="modal-header"><h2>🖨️ Prévia do Cupom</h2><button class="modal-close">✕</button></div>
      <div class="print-preview-wrap"><pre class="print-preview">${(text || "").replace(/</g,"&lt;")}</pre></div>
      <div class="print-actions">
        <button class="btn-secondary modal-close">Fechar</button>
        <button class="btn-primary" id="btn-tb-print">🖨️ Confirmar Impressão</button>
      </div>
    </div>
  `, onFinish);
  overlay.querySelector("#btn-tb-print").onclick = async () => {
    try {
      let res;
      if (typeof onPrint === "function") {
        res = await onPrint();
      } else if (type === "session") {
        res = await api.printSession(entityId);
      } else if (type === "history") {
        res = await api.printHistory(entityId);
      } else if (type === "detailed_report") {
        res = await api.printDetailedReport(entityId, false);
      } else {
        res = await api.printOccupation(entityId);
      }

      if (res && typeof res === "object") {
        if (res.success === false) {
          toast(`Erro: ${res.error || "Falha na impressão"}`, "error");
          return;
        }
        toast(res.success ? "Comando enviado para impressora!" : "Impresso com sucesso!", "success");
      }

      closeModal(overlay);
      if (onFinish) onFinish();
    } catch (e) { toast(e.message, "error"); }
  };
}
