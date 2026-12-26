// app.js — SPA router com separação admin/recepção
import { isLoggedIn, getUser, getSession, doLogout, renderLoginPage, bindLoginPage } from "./auth.js";
import { renderRoomsPage, bindRoomsPage, startRoomsAutoRefresh, stopRoomsAutoRefresh } from "./rooms.js";
import { renderAdminPanel, bindAdminPanel } from "./adminPanel.js";
import { api } from "./api.js";

import { 
  fmtCurrency, fmtDuration, fmtDateTime, fmtTime, diffMins, 
  toast, openModal, closeModal, confirmAction, showPrintPreviewModal 
} from "./ui.js";

export const router = {
  params: {},
  async navigate(view, params = {}) {
    if (!VIEWS[view]) { console.warn("View não encontrada:", view); return; }
    if (VIEWS[view].auth && !isLoggedIn()) { await this.navigate("login"); return; }
    
    const user = getUser();
    const isAdmin = user?.is_admin === 1;

    // Bloqueio de caixa aberto para a tela de quartos
    if (view === "rooms") {
      try {
        const data = await api.getCurrentSession();
        if (!data.session) {
          handleTopbarOpenCash(true);
          return;
        }
      } catch (e) {
        toast("Erro ao verificar sessão: " + e.message, "error");
        return;
      }
    }

    // Permitir admins acessarem quartos se quiserem, mas recepcionistas continuam presos aos quartos
    if (!isAdmin && view !== "rooms" && view !== "login") { await this.navigate("rooms"); return; }

    stopRoomsAutoRefresh();
    _currentView = view;
    this.params = params;
    await this._render(view, params);
  },
  async _render(view, params) {
    const content = document.getElementById("main-content");
    const topbar = document.getElementById("topbar");
    const user = getUser();
    const isAdmin = user?.is_admin === 1;

    // Reset floating menu
    const floatingMenu = document.getElementById("floating-reception-menu");
    if (floatingMenu) floatingMenu.remove();

    if (view === "login") {
      topbar.style.display = "none";
    } else if (isAdmin) {
      topbar.style.display = "flex";
      await renderTopbar(view);
    } else {
      topbar.style.display = "none";
      await renderReceptionMenu();
    }

    const { render, bind } = VIEWS[view];
    content.innerHTML = render(params);
    bind?.(params);
  }
};

const VIEWS = {
  login: { render: renderLoginPage, bind: (p) => bindLoginPage(p, { router }), auth: false },
  rooms: { render: renderRoomsPage, bind: bindRoomsPage, auth: true },
  admin: { render: renderAdminPanel, bind: bindAdminPanel, auth: true, adminOnly: true },
};

let _currentView = null;

// ── Topbar (Admin Only) ──────────────────────────────────────────
async function renderTopbar(currentView) {
  const user = getUser();
  const topbar = document.getElementById("topbar");
  
  topbar.innerHTML = `
    <div class="brand">🏨 Painel</div>
    <nav>
      <button data-view="admin" ${currentView === "admin" ? 'class="active"' : ""}>📊 Início</button>
    </nav>
    <div style="flex:1"></div>
    <div class="user-info" style="display:flex;align-items:center;gap:.5rem;margin-right:.5rem">
      <span class="badge badge-red" style="font-size:.65rem;padding:.1rem .3rem">ADMIN</span>
      <span style="font-size:.8rem">👤 <strong>${user?.username || "Admin"}</strong></span>
    </div>
    <div style="display:flex;gap:.25rem">
      <button id="btn-fullscreen" class="btn-secondary btn-sm" title="Tela Cheia" style="padding:.2rem .5rem">⛶</button>
      <button id="btn-logout" class="btn-danger btn-sm" title="Sair" style="padding:.2rem .5rem">⏻ Sair</button>
    </div>
  `;

  const btnAdmin = topbar.querySelector("button[data-view='admin']");
  if (btnAdmin) btnAdmin.onclick = () => router.navigate("admin");
  
  document.getElementById("btn-logout").onclick = handleLogout;
  document.getElementById("btn-fullscreen").onclick = toggleFullscreen;
}

// ── Reception Menu (Discrete X) ──────────────────────────────────
async function renderReceptionMenu() {
  const user = getUser();
  let session = null;
  try {
    const data = await api.getCurrentSession();
    session = data.session;
  } catch (e) {}

  const menu = document.createElement("div");
  menu.id = "floating-reception-menu";
  menu.innerHTML = `
    <button class="btn-x" id="btn-reception-x">👤</button>
    <div class="reception-actions" id="reception-actions" style="display:none">
      <div class="user-name" style="padding:.5rem .75rem;border-bottom:1px solid var(--color-border);font-weight:600">👤 ${user?.username || "Recepcionista"}</div>
      <button id="btn-history-reception" class="menu-item">📜 Histórico de Sessões</button>
      <button id="btn-fullscreen-reception" class="menu-item">⛶ Tela Cheia</button>
      <button id="btn-close-cash" class="menu-item">⏹ Fechar Caixa</button>
      <button id="btn-logout-reception" class="menu-item" style="color:var(--color-danger)">⏻ Sair</button>
    </div>
  `;
  document.body.appendChild(menu);

  const btnX = document.getElementById("btn-reception-x");
  const actions = document.getElementById("reception-actions");

  btnX.onclick = () => {
    actions.style.display = actions.style.display === "none" ? "block" : "none";
  };

  document.getElementById("btn-logout-reception").onclick = handleLogout;
  document.getElementById("btn-history-reception").onclick = openHistoryModal;
  document.getElementById("btn-fullscreen-reception").onclick = toggleFullscreen;
  document.getElementById("btn-close-cash").onclick = async () => {
    try {
      const data = await api.getCurrentSession();
      if (!data.session) {
        toast("Nenhum caixa aberto.", "error");
        return;
      }
      handleTopbarCloseCash(data.session);
    } catch (e) {
      toast("Erro ao verificar caixa: " + e.message, "error");
    }
  };
}

async function openHistoryModal() {
  document.getElementById("reception-actions").style.display = "none";
  let historyData = [];
  try {
    historyData = await api.getHistory(50);
  } catch (e) {
    toast("Erro ao carregar histórico: " + e.message, "error");
    return;
  }

  let tableRows = historyData.map(h => {
    const charge = h.history_snapshot_json ? JSON.parse(h.history_snapshot_json) : {};
    return `
      <tr class="history-row" data-id="${h.id}">
        <td>${fmtDateTime(h.ended_at)}</td>
        <td>${h.room_name || h.room_number}</td>
        <td>${fmtDuration(charge.time_minutes || 0)}</td>
        <td>${fmtCurrency(h.total_amount_snapshot)}</td>
      </tr>
    `;
  }).join("");

  if (historyData.length === 0) {
    tableRows = `<tr><td colspan="4" style="text-align:center;padding:1rem;">Nenhum histórico encontrado.</td></tr>`;
  }

  const overlay = openModal(`
    <div class="modal" style="max-width:700px; width: 95%;">
      <div class="modal-header"><h2>📜 Histórico de Sessões</h2><button class="modal-close">✕</button></div>
      <div class="table-container" style="max-height: 60vh; overflow-y: auto;">
        <table class="table">
          <thead>
            <tr>
              <th>Finalizado em</th>
              <th>Quarto</th>
              <th>Tempo</th>
              <th>Valor Total</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
    </div>
  `);

  overlay.querySelectorAll(".history-row").forEach(tr => {
    tr.style.cursor = "pointer";
    tr.onclick = async () => {
      const occId = tr.dataset.id;
      try {
        const details = await api.getHistoryDetails(occId);
        openHistoryDetailsModal(details);
      } catch (e) {
        toast("Erro ao carregar detalhes: " + e.message, "error");
      }
    };
  });
}

function openHistoryDetailsModal(history) {
  if (!history.history_snapshot_json) {
    toast("Detalhes não disponíveis para esta sessão antiga.", "error");
    return;
  }
  const charge = JSON.parse(history.history_snapshot_json);
  
  let productsHtml = "";
  if (charge.products && charge.products.length > 0) {
    productsHtml = `
      <h4 style="margin-top:1rem;margin-bottom:0.5rem">Produtos Consumidos</h4>
      <table class="table" style="font-size:0.9rem">
        <thead><tr><th>Qtd</th><th>Produto</th><th>V. Unit</th><th>Total</th></tr></thead>
        <tbody>
          ${charge.products.map(p => `
            <tr>
              <td>${p.quantity}x</td>
              <td>${p.name}</td>
              <td>${fmtCurrency(p.unit_price)}</td>
              <td>${fmtCurrency(p.total_price)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    `;
  }

  let payHtml = "";
  if (charge.payments && charge.payments.length > 0) {
    payHtml = `
      <h4 style="margin-top:1rem;margin-bottom:0.5rem">Pagamentos</h4>
      <ul style="list-style:none;padding:0;margin:0;font-size:0.9rem">
        ${charge.payments.map(p => `<li>💳 ${p.method_name}: <strong>${fmtCurrency(p.amount)}</strong> ${p.change_amount > 0 ? `(Troco: ${fmtCurrency(p.change_amount)})` : ''}</li>`).join("")}
      </ul>
    `;
  }

  const detailsOverlay = openModal(`
    <div class="modal" style="max-width:500px">
      <div class="modal-header"><h2>Detalhes da Sessão</h2><button class="modal-close">✕</button></div>
      <div style="font-size:0.9rem; line-height: 1.6; max-height: 60vh; overflow-y: auto; padding-right: 10px;">
        <p><strong>Quarto:</strong> ${charge.room_name || charge.room_number}</p>
        <p><strong>Entrada:</strong> ${fmtDateTime(charge.started_at)}</p>
        <p><strong>Saída:</strong> ${fmtDateTime(charge.ended_at)}</p>
        <p><strong>Tempo Total:</strong> ${fmtDuration(charge.time_minutes)}</p>
        <hr style="margin: 10px 0; border: 0; border-top: 1px solid var(--color-border);" />
        ${charge.calculation_details.map(d => `
          <div style="display:flex; justify-content:space-between;">
            <span>${d.label}</span>
            <strong>${fmtCurrency(d.amount)}</strong>
          </div>
        `).join("")}
        ${productsHtml}
        <hr style="margin: 10px 0; border: 0; border-top: 1px solid var(--color-border);" />
        <div style="display:flex; justify-content:space-between; font-size:1.1rem;">
          <span><strong>Total da Sessão:</strong></span>
          <span style="color:var(--color-success)"><strong>${fmtCurrency(charge.total_amount)}</strong></span>
        </div>
        ${payHtml}
      </div>
      <div class="modal-footer" style="margin-top:1.5rem">
        <button class="btn-secondary modal-close">Fechar</button>
        <button class="btn-primary" id="btn-print-history">🖨️ Imprimir</button>
      </div>
    </div>
  `);

  detailsOverlay.querySelector("#btn-print-history").onclick = async () => {
    try {
      const summary = await api.previewHistory(history.id);
      showPrintPreviewModal(summary.text, history.id, "history");
    } catch (e) {
      toast("Erro ao preparar impressão: " + e.message, "error");
    }
  };
}

async function handleLogout() {
  const ok = await confirmAction("Encerrar sessão?");
  if (!ok) return;
  await doLogout();
  router.navigate("login");
}

function toggleFullscreen() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen();
  else document.exitFullscreen();
}

async function handleTopbarOpenCash(force = false) {
  let maids = [];
  try { 
    maids = await api.getActiveMaids(); 
  } catch (e) {
    console.error("Erro ao carregar camareiras:", e);
  }

  const overlay = openModal(`
    <div class="modal" style="max-width:400px; padding: 2rem; text-align: center;">
      <div class="modal-header" style="justify-content: center; border: none; margin-bottom: 1.5rem;">
        <h2 style="font-size: 1.5rem;">🧹 Selecione a Camareira</h2>
      </div>
      
      <p style="margin-bottom: 1.5rem; color: var(--color-text-muted);">Para iniciar o plantão, informe quem é a camareira responsável hoje.</p>

      <div class="form-group">
        <select id="tb-maid-id" style="width: 100%; font-size: 1.1rem; padding: 0.75rem; border-radius: 8px; border: 2px solid var(--color-primary);">
          <option value="">-- Clique para escolher --</option>
          ${maids.map(m => `<option value="${m.id}">${m.name}</option>`).join("")}
        </select>
      </div>

      ${maids.length === 0 ? '<p style="color: var(--color-danger); font-size: 0.85rem; margin-top: 0.5rem;">⚠️ Nenhuma camareira cadastrada no Admin!</p>' : ''}

      <div class="modal-footer" style="margin-top: 2rem; border: none; padding: 0; justify-content: center;">
        <button class="btn-primary btn-lg" id="btn-tb-confirm-open" style="width: 100%;">Iniciar Turno Agora</button>
      </div>
    </div>
  `, { closeOnOverlayClick: false });

  overlay.querySelector("#btn-tb-confirm-open").onclick = async () => {
    const maid_id = overlay.querySelector("#tb-maid-id").value;
    if (!maid_id) { toast("A camareira é obrigatória.", "error"); return; }
    
    try {
      await api.openSession({ maid_id, opening_amount: 0 });
      toast("Caixa aberto!", "success");
      closeModal(overlay);
      const user = getUser();
      router.navigate(user?.is_admin === 1 ? "admin" : "rooms");
    } catch (e) { toast(e.message, "error"); }
  };
}

async function handleTopbarCloseCash(session) {
  let defaultAmount = "0.00";
  try {
    const settings = await api.getSettings();
    defaultAmount = settings.valor_troco_padrao || "0.00";
  } catch(e) {}

  const overlay = openModal(`
    <div class="modal" style="max-width:400px">
      <div class="modal-header"><h2>⏹ Fechar Caixa</h2><button class="modal-close">✕</button></div>
      <p class="mb-2">Deseja realmente fechar o caixa e encerrar seu turno?</p>
      <div class="form-group"><label>Observações</label><textarea id="tb-closing-notes" rows="2" placeholder="Opcional..."></textarea></div>
      <div class="modal-footer">
        <button class="btn-secondary modal-close">Cancelar</button>
        <button class="btn-primary" id="btn-tb-confirm-close">✅ Sim, Fechar Caixa</button>
      </div>
    </div>
  `);
  overlay.querySelector("#btn-tb-confirm-close").onclick = async () => {
    const counted_amount = parseFloat(defaultAmount) || 0;
    const notes = overlay.querySelector("#tb-closing-notes").value;
    try {
      // 1. Pegar texto ANTES de fechar para garantir acesso
      const summary = await api.previewSession(session.id);
      
      // 2. Fechar caixa no backend
      await api.closeSession({ session_id: session.id, counted_amount, notes });
      
      closeModal(overlay);
      toast("Caixa fechado com sucesso!", "success");
      
      // 3. Mostrar relatório e deslogar APENAS ao fechar o modal
      showPrintPreviewModal(summary.text, session.id, "session", async () => {
        await doLogout();
        router.navigate("login");
      });
      
    } catch (e) { toast(e.message, "error"); }
  };
}

// ── Init ───────────────────────────────────────────────────────
window.addEventListener("auth:expired", () => {
  toast("Sessão expirada. Faça login novamente.", "error");
  router.navigate("login");
});

document.addEventListener("DOMContentLoaded", async () => {
  if (isLoggedIn()) {
    const user = getUser();
    const isAdmin = user?.is_admin === 1;
    
    // Verificação de caixa obrigatória para entrar na tela de quartos
    try {
      const data = await api.getCurrentSession();
      if (!data.session) {
        handleTopbarOpenCash(true);
        return;
      }
    } catch (e) {
      // Se erro ao buscar sessão (ex: token inválido)
      await doLogout();
      router.navigate("login");
      return;
    }
    
    router.navigate(isAdmin ? "admin" : "rooms");
  } else {
    router.navigate("login");
  }
});
