// adminPanel.js — Painel Administrativo Unificado
import { api } from "./api.js";
import { fmtCurrency, fmtDateTime, toast, openModal, closeModal, showPrintPreviewModal } from "./ui.js";
import { renderAdminProducts, bindAdminProducts } from "./adminProducts.js";
import { renderAdminRooms, bindAdminRooms } from "./adminRooms.js";
import { renderAdminUsers, bindAdminUsers } from "./adminUsers.js";
import { renderSettings, bindSettings } from "./settings.js";

export function renderAdminPanel() {
  return `
    <div class="admin-layout">
      <aside class="admin-sidebar">
        <button class="admin-tab active" data-tab="overview">📊 Visão Geral / Caixa</button>
        <button class="admin-tab" data-tab="rooms-view" style="background: var(--color-primary); color: white; margin-bottom: 1rem; border-radius: 4px;">🏨 Ir para Recepção</button>
        <button class="admin-tab" data-tab="audit">📝 Auditoria</button>
        <button class="admin-tab" data-tab="stock-logs">🔄 Movimentação de Estoque</button>
        <button class="admin-tab" data-tab="rooms">🛏️ Quartos</button>
        <button class="admin-tab" data-tab="products">📦 Produtos / Estoque</button>
        <button class="admin-tab" data-tab="users">👤 Equipe</button>
        <button class="admin-tab" data-tab="settings">⚙️ Configurações</button>
      </aside>
      <section class="admin-content" id="admin-content">
        <!-- Conteúdo injetado via JS -->
      </section>
    </div>
  `;
}

export function bindAdminPanel() {
  document.querySelectorAll(".admin-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".admin-tab").forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      loadAdminTab(tab.dataset.tab);
    });
  });
  // Load default tab
  loadAdminTab("overview");
}

async function loadAdminTab(tab) {
  if (tab === "rooms-view") {
    window.location.hash = "#rooms";
    return;
  }
  const content = document.getElementById("admin-content");
  content.innerHTML = `<div class="flex items-center gap-2" style="padding:2rem"><div class="spinner"></div><span>Carregando...</span></div>`;

  try {
    if (tab === "overview") {
      content.innerHTML = renderOverview();
      await bindOverview();
    } else if (tab === "audit") {
      content.innerHTML = renderAudit();
      await bindAudit();
    } else if (tab === "stock-logs") {
      content.innerHTML = renderStockLogs();
      await bindStockLogs();
    } else if (tab === "rooms") {
      content.innerHTML = renderAdminRooms();
      bindAdminRooms();
    } else if (tab === "products") {
      content.innerHTML = renderAdminProducts();
      bindAdminProducts();
    } else if (tab === "users") {
      content.innerHTML = renderAdminUsers();
      bindAdminUsers();
    } else if (tab === "settings") {
      content.innerHTML = renderSettings();
      await bindSettings();
    }
  } catch (e) {
    content.innerHTML = `<div class="alert alert-error">Erro ao carregar aba: ${e.message}</div>`;
  }
}

// ── Visão Geral / Caixa ───────────────────────────────────────
function renderOverview() {
  return `
    <div class="page-header">
      <h1>📊 Visão Geral do Dia / Caixa</h1>
      <div class="page-actions" style="display:flex;gap:.5rem">
        <button class="btn-secondary" id="btn-daily-report">📅 Resumo do Dia</button>
        <button class="btn-primary" id="btn-detailed-report-admin">📜 Relatório Detalhado</button>
        <span id="cash-action-container"></span>
      </div>
    </div>
    <div id="overview-content">Carregando métricas...</div>
  `;
}

async function bindOverview() {
  const el = document.getElementById("overview-content");
  const actionContainer = document.getElementById("cash-action-container");
  
  try {
    const data = await api.getCurrentSession();
    const s = data.session || data.general_summary;
    if (!s) throw new Error("Nenhuma informação de caixa disponível");

    const sum = data.session ? data.summary : data.general_summary.summary;
    const isGeneral = !data.session;
    
    actionContainer.innerHTML = isGeneral ? `<button class="btn-primary" id="btn-open-cash-admin">▶ Abrir Meu Caixa</button>` : "";
    
    el.innerHTML = `
      ${isGeneral ? '<div class="alert alert-info mb-2">Exibindo resumo geral de todos os turnos de hoje. Para operar quartos, você precisa abrir seu próprio caixa.</div>' : ''}
      <div class="stat-grid">
        <div class="stat-card"><span class="stat-value">${fmtCurrency(sum.total_paid)}</span><span class="stat-label">Total Arrecadado</span></div>
        <div class="stat-card"><span class="stat-value">${fmtCurrency(sum.total_products)}</span><span class="stat-label">Em Produtos</span></div>
        <div class="stat-card"><span class="stat-value">${sum.occupations_finished}</span><span class="stat-label">Quartos Finalizados</span></div>
        <div class="stat-card"><span class="stat-value">${sum.occupations_canceled}</span><span class="stat-label">Cancelamentos</span></div>
        <div class="stat-card"><span class="stat-value">${sum.occupations_active}</span><span class="stat-label">Em Aberto</span></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:1.25rem;margin-top:1.25rem">
        <div class="card">
          <h3 class="mb-2">Por Forma de Pagamento</h3>
          ${Object.entries(sum.by_method || {}).map(([m, v]) => `
            <div class="flex justify-between" style="padding:.5rem 0;border-bottom:1px solid var(--color-border)">
              <span>${m}</span><strong>${fmtCurrency(v)}</strong>
            </div>`).join("") || "<p class='text-muted'>Nenhum pagamento registrado.</p>"}
        </div>
        <div class="card">
          <h3 class="mb-2">${isGeneral ? "Resumo Geral" : "Status da Minha Sessão"}</h3>
          <div class="detail-row"><span>Operador</span><strong>${isGeneral ? "Todos (Geral)" : s.user_name}</strong></div>
          <div class="detail-row"><span>Referência</span><strong>${fmtDateTime(s.opened_at)}</strong></div>
          <div class="detail-row"><span>Status</span><strong>${isGeneral ? "📊 Consolidado" : "🟢 Aberta"}</strong></div>
          ${!isGeneral ? `<button class="btn-secondary btn-sm mt-2" id="btn-print-session">🖨️ Prévia Fechamento</button>` : ""}
        </div>
      </div>
    `;

    if (!isGeneral) {
      document.getElementById("btn-print-session")?.addEventListener("click", async () => {
        const { text } = await api.previewSession(s.id);
        showPrintPreviewModal(text, s.id, "session");
      });
    } else {
      document.getElementById("btn-open-cash-admin").onclick = handleOpenCash;
    }
  } catch (e) {
    el.innerHTML = `<div class="alert alert-error">${e.message}</div>`;
  }

  document.getElementById("btn-daily-report").addEventListener("click", showDailyReport);
  document.getElementById("btn-detailed-report-admin").addEventListener("click", showDetailedReportModal);
}

async function handleOpenCash() {
  let maids = [];
  try { maids = await api.getActiveMaids(); } catch (e) {}

  const overlay = openModal(`
    <div class="modal" style="max-width:400px">
      <div class="modal-header"><h2>▶ Abrir Caixa</h2><button class="modal-close">✕</button></div>
      <div class="form-group">
        <label>Selecione a Camareira (Obrigatório)</label>
        <select id="opening-maid-id">
          <option value="">-- Selecione --</option>
          ${maids.map(m => `<option value="${m.id}">${m.name}</option>`).join("")}
        </select>
      </div>
      <div class="modal-footer">
        <button class="btn-secondary modal-close">Cancelar</button>
        <button class="btn-primary" id="btn-confirm-open">Iniciar Turno</button>
      </div>
    </div>
  `);

  overlay.querySelector("#btn-confirm-open").addEventListener("click", async () => {
    const maid_id = overlay.querySelector("#opening-maid-id").value;
    if (!maid_id) { toast("Selecione uma camareira", "error"); return; }
    
    try {
      await api.openSession({ maid_id, opening_amount: 0 });
      toast("Caixa aberto!", "success");
      closeModal(overlay);
      bindOverview();
    } catch (e) { toast(e.message, "error"); }
  });
}

async function handleCloseCash(session) {
  const overlay = openModal(`
    <div class="modal">
      <div class="modal-header"><h2>⏹ Fechar Caixa</h2><button class="modal-close">✕</button></div>
      <p class="mb-2 text-muted">A sessão atual de ${session.user_name} será encerrada e um cupom gerado.</p>
      <div class="form-group"><label>Saldo final físico (dinheiro)</label><input type="number" id="closing-amount" step="0.01" min="0"></div>
      <div class="form-group"><label>Observações</label><textarea id="closing-notes" rows="3"></textarea></div>
      <div class="modal-footer">
        <button class="btn-secondary modal-close">Cancelar</button>
        <button class="btn-primary" id="btn-confirm-close">Fechar Caixa</button>
      </div>
    </div>
  `);

  overlay.querySelector("#btn-confirm-close").addEventListener("click", async () => {
    const closing_amount = parseFloat(overlay.querySelector("#closing-amount").value) || 0;
    const notes = overlay.querySelector("#closing-notes").value;
    try {
      await api.closeSession({ session_id: session.id, closing_amount, notes });
      toast("Caixa fechado!", "success");
      closeModal(overlay);
      const { text } = await api.previewSession(session.id);
      showPrintPreviewModal(text, session.id, "session");
      bindOverview();
    } catch (e) { toast(e.message, "error"); }
  });
}

async function showDailyReport() {
  const today = new Date().toISOString().substring(0, 10);
  const data = await api.getDailyReport(today);
  
  const overlay = openModal(`
    <div class="modal modal-lg">
      <div class="modal-header"><h2>📅 Relatório Diário — ${fmtDateTime(today).split(" ")[0]}</h2><button class="modal-close">✕</button></div>
      <div class="stat-grid mb-2">
        <div class="stat-card"><span class="stat-value">${fmtCurrency(data.total)}</span><span class="stat-label">Total do Dia</span></div>
        <div class="stat-card"><span class="stat-value">${data.sessions_count}</span><span class="stat-label">Turnos Encerrados</span></div>
      </div>
      <div class="card">
        <h3>Por Forma de Pagamento</h3>
        ${Object.entries(data.byMethod || {}).map(([m, v]) => `
          <div class="flex justify-between" style="padding:.5rem 0;border-bottom:1px solid var(--color-border)">
            <span>${m}</span><strong>${fmtCurrency(v)}</strong>
          </div>`).join("") || "<p class='text-muted'>Nenhum pagamento registrado no dia.</p>"}
      </div>
      <div class="modal-footer">
        <button class="btn-secondary modal-close">Fechar</button>
        <button class="btn-primary" id="btn-print-daily-detailed">🖨️ Imprimir Detalhado do Dia</button>
      </div>
    </div>
  `);

  overlay.querySelector("#btn-print-daily-detailed")?.addEventListener("click", async () => {
    try {
      const detailedData = await api.getDetailedReport(today, today);
      const { text } = await api.printDetailedReport(detailedData, true);
      showPrintPreviewModal(text, detailedData, "detailed_report", null, async () => {
        return await api.printDetailedReport(detailedData, false);
      });
    } catch (e) {
      toast(e.message, "error");
    }
  });
}

// ── Auditoria ────────────────────────────────────────────────
function renderAudit() {
  const today = new Date().toISOString().substring(0, 10);
  return `
    <div class="page-header">
      <h1>📝 Logs de Auditoria</h1>
    </div>
    <div class="card mb-2">
      <div class="flex items-center gap-2 wrap">
        <div class="form-group" style="margin:0"><label>Data Início</label><input type="date" id="audit-start" value="${today}"></div>
        <div class="form-group" style="margin:0"><label>Data Fim</label><input type="date" id="audit-end" value="${today}"></div>
        <div class="form-group" style="margin:0; flex:1"><label>Buscar (ação, usuário, descrição...)</label><input type="text" id="audit-search" placeholder="Ex: login, quarto 5, admin..."></div>
        <button class="btn-primary" id="btn-load-audit" style="margin-top:1.2rem">🔎 Filtrar</button>
      </div>
    </div>
    <div class="card">
      <div id="audit-table-container">Carregando...</div>
    </div>
  `;
}

async function bindAudit() {
  const loadLogs = async () => {
    const el = document.getElementById("audit-table-container");
    el.innerHTML = `<div class="spinner"></div>`;
    const start = document.getElementById("audit-start").value;
    const end = document.getElementById("audit-end").value;
    const search = document.getElementById("audit-search").value;
    try {
      const logs = await api.request("GET", `/api/reports/audit?from=${start}&to=${end}&search=${encodeURIComponent(search)}`);
      if (!logs.length) {
        el.innerHTML = `<p class="text-muted">Nenhum registro no período.</p>`;
        return;
      }
      el.innerHTML = `
        <table class="audit-table">
          <thead><tr><th>Hora</th><th>Ação</th><th>Usuário</th><th>Descrição</th><th>Detalhes</th></tr></thead>
          <tbody>
            ${logs.map(l => `
              <tr>
                <td class="font-mono text-sm">${(l.timestamp || "").substring(11, 16)}</td>
                <td><span class="badge badge-gray">${l.action_type}</span></td>
                <td>${l.user_name || "Sistema"}</td>
                <td>${l.description || ""}</td>
                <td><button class="btn-ghost btn-sm" data-log-id="${l.id}">Ver JSON</button></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
      // JSON Viewer
      const rawLogs = logs;
      el.querySelectorAll("[data-log-id]").forEach(btn => {
        btn.addEventListener("click", () => {
          const log = rawLogs.find(x => x.id == btn.dataset.logId);
          if (log) {
            openModal(`
              <div class="modal">
                <div class="modal-header"><h2>Detalhes da Auditoria</h2><button class="modal-close">✕</button></div>
                <div class="form-row">
                  <div class="form-group"><label>Antes</label><textarea readonly rows="8">${log.before_json || "{}"}</textarea></div>
                  <div class="form-group"><label>Depois</label><textarea readonly rows="8">${log.after_json || "{}"}</textarea></div>
                </div>
              </div>
            `);
          }
        });
      });
    } catch (e) {
      el.innerHTML = `<div class="alert alert-error">${e.message}</div>`;
    }
  };
  
  document.getElementById("btn-load-audit").addEventListener("click", loadLogs);
  await loadLogs();
}

// ── Movimentação de Estoque ──────────────────────────────────
function renderStockLogs() {
  const today = new Date().toISOString().substring(0, 10);
  return `
    <div class="page-header"><h1>🔄 Movimentação de Estoque</h1></div>
    <div class="card mb-2">
      <div class="flex items-center gap-2">
        <div class="form-group" style="margin:0"><label>Início</label><input type="date" id="stock-start" value="${today}"></div>
        <div class="form-group" style="margin:0"><label>Fim</label><input type="date" id="stock-end" value="${today}"></div>
        <button class="btn-primary btn-sm" id="btn-load-stock-logs" style="margin-top:1.2rem">Filtrar</button>
      </div>
    </div>
    <div class="card"><div id="stock-logs-container">Carregando...</div></div>
  `;
}

async function bindStockLogs() {
  const load = async () => {
    const el = document.getElementById("stock-logs-container");
    el.innerHTML = `<div class="spinner"></div>`;
    const start = document.getElementById("stock-start").value;
    const end = document.getElementById("stock-end").value;
    try {
      // Busca logs gerais de auditoria para capturar STOCK_IN, STOCK_ADJUST e PRODUCT_EDIT
      const logs = await api.getAuditLog(start, end);
      const filtered = logs.filter(l => 
        ["STOCK_IN", "STOCK_ADJUST", "STOCK_RETURN", "PRODUCT_EDIT", "PRODUCT_CREATE"].includes(l.action_type)
      );

      if (!filtered.length) { el.innerHTML = `<p class="text-muted">Nenhuma movimentação ou alteração no período.</p>`; return; }
      el.innerHTML = `
        <table class="table">
          <thead><tr><th>Data/Hora</th><th>Produto</th><th>Ação</th><th>Detalhes</th><th>Usuário</th></tr></thead>
          <tbody>
            ${filtered.map(l => {
              const metaBefore = l.before_json ? JSON.parse(l.before_json) : {};
              const metaAfter = l.after_json ? JSON.parse(l.after_json) : {};
              
              let details = l.description;
              if (l.action_type === "PRODUCT_EDIT") {
                const changes = [];
                if (metaBefore.unit !== metaAfter.unit) changes.push(`Unidade: ${metaBefore.unit} -> ${metaAfter.unit}`);
                if (metaBefore.sale_price !== metaAfter.sale_price) changes.push(`Preço: ${fmtCurrency(metaBefore.sale_price)} -> ${fmtCurrency(metaAfter.sale_price)}`);
                if (changes.length > 0) details = `Alteração: ${changes.join(", ")}`;
              }
              
              const productStr = l.description.includes("Produto") ? "" : ` (${l.entity_id})`;

              return `
                <tr>
                  <td>${fmtDateTime(l.timestamp)}</td>
                  <td><strong>${l.description.split(":").pop().trim()} ${productStr}</strong></td>
                  <td><span class="badge ${l.action_type.startsWith('STOCK') ? 'badge-green' : 'badge-blue'}">${l.action_type}</span></td>
                  <td>${details}</td>
                  <td>${l.user_name || "—"}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      `;
    } catch (e) { el.innerHTML = `<div class="alert alert-error">${e.message}</div>`; }
  };
  document.getElementById("btn-load-stock-logs").onclick = load;
  load();
}

async function showDetailedReportModal() {
  const today = new Date().toISOString().substring(0, 10);
  const overlay = openModal(`
    <div class="modal" style="max-width:400px">
      <div class="modal-header"><h2>📜 Relatório Detalhado</h2><button class="modal-close">✕</button></div>
      <p class="mb-2">Gera um cupom longo com absolutamente todos os dados do período.</p>
      <div class="form-group"><label>Data Início</label><input type="date" id="det-start" value="${today}"></div>
      <div class="form-group"><label>Data Fim</label><input type="date" id="det-end" value="${today}"></div>
      <div class="modal-footer">
        <button class="btn-secondary modal-close">Cancelar</button>
        <button class="btn-primary" id="btn-gen-detailed">Imprimir / Visualizar</button>
      </div>
    </div>
  `);

  overlay.querySelector("#btn-gen-detailed").onclick = async () => {
    const from = overlay.querySelector("#det-start").value;
    const to = overlay.querySelector("#det-end").value;
    try {
      const data = await api.getDetailedReport(from, to);
      const { text } = await api.printDetailedReport(data, true);
      showPrintPreviewModal(text, data, "detailed_report", null, async () => {
        return await api.printDetailedReport(data, false);
      });
    } catch (e) { toast(e.message, "error"); }
  };
}
