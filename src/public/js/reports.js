// reports.js — Relatórios e fechamento de caixa
import { api } from "./api.js";
import { fmtCurrency, fmtDateTime, toast, openModal, closeModal, showPrintPreviewModal } from "./ui.js";
import { getSession } from "./auth.js";

export function renderReports() {
  const today = new Date().toISOString().substring(0, 10);
  return `
    <div class="page-header">
      <h1>📊 Relatórios & Caixa</h1>
      <div class="page-actions">
        <button class="btn-primary" id="btn-close-cash">⏹ Fechar Caixa</button>
      </div>
    </div>
    <div class="section-tabs">
      <button class="section-tab active" data-tab="current-session">Turno Atual</button>
      <button class="section-tab" data-tab="sales">Vendas</button>
      <button class="section-tab" data-tab="products">Produtos</button>
      <button class="section-tab" data-tab="stock">Estoque</button>
      <button class="section-tab" data-tab="audit">Auditoria</button>
    </div>
    <div id="reports-content">Carregando...</div>
  `;
}

export function bindReports() {
  const today = new Date().toISOString().substring(0, 10);
  document.querySelectorAll(".section-tab[data-tab]").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".section-tab").forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      loadTab(tab.dataset.tab);
    });
  });
  document.getElementById("btn-close-cash").addEventListener("click", closeCashHandler);
  loadTab("current-session");
}

async function loadTab(tab) {
  const el = document.getElementById("reports-content");
  el.innerHTML = `<div class="flex items-center gap-2"><div class="spinner"></div><span>Carregando...</span></div>`;
  try {
    if (tab === "current-session") await loadCurrentSession(el);
    else if (tab === "sales") await loadSales(el);
    else if (tab === "products") await loadProductsReport(el);
    else if (tab === "stock") await loadStockReport(el);
    else if (tab === "audit") await loadAuditReport(el);
  } catch (e) { el.innerHTML = `<div class="alert alert-error">${e.message}</div>`; }
}

async function loadCurrentSession(el) {
  const data = await api.getCurrentSession();
  if (!data.session) {
    el.innerHTML = `<div class="alert alert-info">Nenhuma sessão de caixa aberta para o seu usuário. Abra o caixa para iniciar as operações.</div>`;
    return;
  }
  const s = data.session;
  const sum = data.summary;
  el.innerHTML = `
    <div class="stat-grid">
      <div class="stat-card"><span class="stat-value">${fmtCurrency(sum.total_paid)}</span><span class="stat-label">Total Arrecadado</span></div>
      <div class="stat-card"><span class="stat-value">${fmtCurrency(sum.total_products)}</span><span class="stat-label">Em Produtos</span></div>
      <div class="stat-card"><span class="stat-value">${sum.occupations_finished}</span><span class="stat-label">Quartos Finalizados</span></div>
      <div class="stat-card"><span class="stat-value">${sum.occupations_canceled}</span><span class="stat-label">Cancelamentos</span></div>
      <div class="stat-card"><span class="stat-value">${sum.occupations_active}</span><span class="stat-label">Em Aberto</span></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem">
      <div class="card">
        <h3 class="mb-2">Por Forma de Pagamento</h3>
        ${Object.entries(sum.by_method || {}).map(([m, v]) => `
          <div class="flex justify-between" style="padding:.3rem 0;border-bottom:1px solid var(--color-border)">
            <span>${m}</span><strong>${fmtCurrency(v)}</strong>
          </div>`).join("") || "<p class='text-muted'>Nenhum pagamento.</p>"}
      </div>
      <div class="card">
        <h3 class="mb-2">Sessão</h3>
        <p class="text-sm">Operador: <strong>${s.user_name}</strong></p>
        <p class="text-sm">Abertura: ${fmtDateTime(s.opened_at)}</p>
        <p class="text-sm">Status: <strong>${s.status === "open" ? "🟢 Aberta" : "🔴 Fechada"}</strong></p>
        <div class="mt-2">
          <button class="btn-secondary btn-sm" id="btn-preview-session">🖨️ Prévia Cupom</button>
        </div>
      </div>
    </div>
    <div class="card mt-2">
      <h3 class="mb-2">Ocupações do Turno</h3>
      ${data.occupations.length === 0 ? "<p class='text-muted'>Nenhuma.</p>" : `
      <table><thead><tr><th>Quarto</th><th>Entrada</th><th>Status</th><th>Total</th></tr></thead><tbody>
        ${data.occupations.map(o => `<tr>
          <td>${o.room_number}</td>
          <td>${fmtDateTime(o.started_at)}</td>
          <td>${o.status}</td>
          <td>${fmtCurrency(o.total_amount_snapshot)}</td>
        </tr>`).join("")}
      </tbody></table>`}
    </div>
  `;
  document.getElementById("btn-preview-session")?.addEventListener("click", async () => {
    const { text } = await api.previewSession(s.id);
    showPrintPreviewModal(text, s.id, "session");
  });
}

async function loadSales(el) {
  const today = new Date().toISOString().substring(0, 10);
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().substring(0, 10);
  el.innerHTML = `
    <div class="card mb-2">
      <div class="flex gap-2 items-center">
        <div class="form-group" style="margin:0"><label>De</label><input type="date" id="sales-from" value="${weekAgo}"></div>
        <div class="form-group" style="margin:0"><label>Até</label><input type="date" id="sales-to" value="${today}"></div>
        <button class="btn-primary btn-sm" style="margin-top:1.2rem" id="btn-load-sales">Filtrar</button>
      </div>
    </div>
    <div id="sales-result"></div>
  `;
  const doLoad = async () => {
    const from = document.getElementById("sales-from").value;
    const to = document.getElementById("sales-to").value;
    const data = await api.getSalesReport(from, to);
    const resultEl = document.getElementById("sales-result");
    resultEl.innerHTML = `
      <div class="card"><strong>Total: ${fmtCurrency(data.total)}</strong>
      <table class="mt-1"><thead><tr><th>Data</th><th>Quarto</th><th>Método</th><th>Valor</th></tr></thead><tbody>
        ${data.payments.map(p => `<tr><td>${fmtDateTime(p.paid_at)}</td><td>${p.room_number}</td><td>${p.method_name}</td><td>${fmtCurrency(p.amount)}</td></tr>`).join("") || "<tr><td colspan='4' class='text-muted'>Nenhum.</td></tr>"}
      </tbody></table></div>`;
  };
  document.getElementById("btn-load-sales").addEventListener("click", doLoad);
  await doLoad();
}

async function loadProductsReport(el) {
  const today = new Date().toISOString().substring(0, 10);
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().substring(0, 10);
  const data = await api.getProductsReport(weekAgo, today);
  el.innerHTML = `<div class="card"><h3 class="mb-2">Produtos Vendidos (últimos 7 dias)</h3>
    <table><thead><tr><th>Produto</th><th>Qtd</th><th>Total</th></tr></thead><tbody>
      ${data.map(p => `<tr><td>${p.name}</td><td>${p.total_qty}</td><td>${fmtCurrency(p.total_revenue)}</td></tr>`).join("") || "<tr><td colspan='3' class='text-muted'>Nenhum.</td></tr>"}
    </tbody></table></div>`;
}

async function loadStockReport(el) {
  const data = await api.getStockReport();
  el.innerHTML = `<div class="card"><h3 class="mb-2">Estoque Atual</h3>
    <table><thead><tr><th>Produto</th><th>Categoria</th><th>Estoque</th><th>Mínimo</th></tr></thead><tbody>
      ${data.map(p => `<tr>
        <td><strong>${p.name}</strong></td><td>${p.category_name || "—"}</td>
        <td><span class="stock-badge ${p.low_stock ? "stock-low" : "stock-ok"}">${p.stock_qty} ${p.unit}</span></td>
        <td>${p.min_stock}</td>
      </tr>`).join("")}
    </tbody></table></div>`;
}

async function loadAuditReport(el) {
  const today = new Date().toISOString().substring(0, 10);
  const data = await api.getAuditLog(today, today);
  el.innerHTML = `<div class="card"><h3 class="mb-2">Auditoria Hoje</h3>
    <table><thead><tr><th>Hora</th><th>Ação</th><th>Usuário</th><th>Descrição</th></tr></thead><tbody>
      ${data.map(l => `<tr>
        <td class="font-mono">${(l.timestamp||"").substring(11,16)}</td>
        <td><code>${l.action_type}</code></td>
        <td>${l.user_name||"—"}</td>
        <td>${l.description||""}</td>
      </tr>`).join("") || "<tr><td colspan='4' class='text-muted'>Nenhum log.</td></tr>"}
    </tbody></table></div>`;
}

async function closeCashHandler() {
  const session = getSession();
  if (!session) { toast("Nenhuma sessão aberta", "error"); return; }

  let defaultAmount = "0.00";
  try {
    const settings = await api.getSettings();
    defaultAmount = settings.valor_troco_padrao || "0.00";
  } catch(e) {}

  const overlay = openModal(`
    <div class="modal" style="max-width:400px">
      <div class="modal-header"><h2>⏹ Fechar Caixa</h2><button class="modal-close">✕</button></div>
      <p class="mb-2">Deseja realmente fechar o caixa e encerrar seu turno?</p>
      <div class="form-group"><label>Observações</label><textarea id="closing-notes" rows="3" placeholder="Opcional..."></textarea></div>
      <div class="modal-footer">
        <button class="btn-secondary modal-close">Cancelar</button>
        <button class="btn-primary" id="btn-confirm-close">✅ Sim, Fechar Caixa</button>
      </div>
    </div>
  `);
  overlay.querySelector("#btn-confirm-close").addEventListener("click", async () => {
    const notes = overlay.querySelector("#closing-notes").value;
    try {
      const { text } = await api.previewSession(session.id);
      await api.closeSession({ session_id: session.id, counted_amount: parseFloat(defaultAmount) || 0, notes });
      closeModal(overlay);
      toast("Caixa fechado com sucesso!", "success");
      showPrintPreviewModal(text, session.id, "session", () => {
        window.location.reload(); 
      });
    } catch (e) { toast(e.message, "error"); }
  });
}

