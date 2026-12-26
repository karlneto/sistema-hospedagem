// roomDetails.js — Modal de detalhes do quarto (apenas recepção)
// Ações: Adicionar Produto, Pernoite, Pagamento (auto-fecha), Cancelar, Voltar
import { api } from "./api.js";
import { fmtCurrency, fmtDuration, fmtDateTime, fmtTime, diffMins, toast, openModal, closeModal, confirmAction, showPrintPreviewModal } from "./ui.js";

export async function showRoomDetailModal(room, onClose) {
  let occId = room.active_occupation_id;
  if (!occId) {
    const data = await api.getRoomCurrent(room.id);
    occId = data.occupation?.id;
  }
  if (!occId) { toast("Ocupação não encontrada", "error"); return; }

  let charge;
  try { charge = await api.calculate(occId); } catch (e) { toast(e.message, "error"); return; }
  const occ = await api.getOccupation(occId);

  const overlay = openModal(`
    <div class="modal modal-lg room-detail-modal">
      <div class="room-detail-topbar">
        <div>
          <span class="room-detail-num">${room.number}</span>
          <span class="room-detail-entry">Entrada: ${fmtTime(occ.started_at)}</span>
          <span class="room-detail-timer" id="detail-timer" data-started="${occ.started_at}">${fmtDuration(diffMins(occ.started_at))}</span>
        </div>
        <div style="display:flex;gap:.5rem">
          <button class="btn-secondary btn-sm" id="md-preview-client">👁️ Mostrar p/ Cliente</button>
          <button class="modal-close">✕ Voltar</button>
        </div>
      </div>

      <div class="room-detail-body">
        <!-- Col 1: Resumo financeiro -->
        <div class="detail-col">
          <div class="detail-section-title">Resumo</div>
          <div class="detail-row"><span>Quarto</span><strong>${fmtCurrency(occ.overnight_applied ? charge.overnight_amount : charge.base_amount)}</strong></div>
          <div class="detail-row"><span>Acréscimos</span><strong>${fmtCurrency(charge.surcharge_amount)}</strong></div>
          <div class="detail-row"><span>Pernoite</span><strong>${occ.overnight_applied ? "✅ Aplicada" : "Não aplicada"}</strong></div>
          <div class="detail-row"><span>Produtos</span><strong>${fmtCurrency(charge.products_amount)}</strong></div>
          <hr class="detail-divider">
          <div class="detail-row total-row"><span>TOTAL</span><strong class="total-big" id="md-total">${fmtCurrency(charge.total_amount)}</strong></div>
          ${charge.paid_amount > 0 ? `<div class="detail-row"><span>Pago</span><strong style="color:var(--color-success)">${fmtCurrency(charge.paid_amount)}</strong></div>` : ""}
          ${charge.remaining_amount > 0 ? `<div class="detail-row restante-row"><span>RESTANTE</span><strong id="md-remaining">${fmtCurrency(charge.remaining_amount)}</strong></div>` : `<div class="alert alert-success" style="margin-top:.5rem;padding:.4rem .75rem;font-size:.8rem">✅ Quitado</div>`}
          
          <button class="btn-secondary btn-sm btn-block mt-2" id="md-print-manual">🖨️ Imprimir Via</button>
        </div>

        <!-- Col 2: Produtos -->
        <div class="detail-col">
          <div class="detail-section-title">Produtos <button class="btn-primary btn-sm" id="md-add-prod" style="margin-left:.5rem">+ Adicionar</button></div>
          <div id="md-products">
            ${charge.products.length === 0
              ? `<p class="text-muted text-sm" style="margin-top:.5rem">Nenhum produto.</p>`
              : charge.products.map(p => `
                  <div class="detail-product">
                    <div style="display:flex; flex-direction:column">
                      <span style="font-weight:600">${p.quantity}x ${p.product_name}</span>
                      <small class="text-muted">${fmtCurrency(p.unit_price)}/un</small>
                    </div>
                    <div style="display:flex; align-items:center; gap:0.5rem">
                      <strong>${fmtCurrency(p.total_price)}</strong>
                      <button class="btn-ghost btn-sm text-danger btn-remove-prod" data-id="${p.id}" data-name="${p.product_name}" title="Remover item">✕</button>
                    </div>
                  </div>`).join("")}
          </div>
          ${charge.payments.length > 0 ? `
            <div class="detail-section-title" style="margin-top:1rem">Pagamentos</div>
            ${charge.payments.map(p => `
              <div class="detail-product">
                <span>${p.method_name}</span>
                <strong>${fmtCurrency(p.amount)}</strong>
              </div>`).join("")}
          ` : ""}
        </div>

        <!-- Col 3: Ações -->
        <div class="detail-col detail-actions-col">
          <div class="detail-section-title">Ações</div>
          <button class="btn-primary btn-lg btn-block" id="md-payment">💰 Pagamento</button>
          ${!occ.overnight_applied ? `<button class="btn-secondary btn-block" id="md-overnight">🌙 Aplicar Pernoite</button>` : `<button class="btn-secondary btn-block" id="md-overnight-info" disabled>🌙 Pernoite Aplicada</button>`}
          <hr class="detail-divider">
          <button class="btn-danger btn-block" id="md-cancel">✕ Cancelar Entrada</button>
        </div>
      </div>
    </div>
  `);

  // Timer visual
  const timerEl = overlay.querySelector("#detail-timer");
  const timerTick = setInterval(() => {
    if (timerEl) timerEl.textContent = fmtDuration(diffMins(occ.started_at));
    else clearInterval(timerTick);
  }, 1000);

  const closeAndRefresh = () => {
    clearInterval(timerTick);
    closeModal(overlay);
    onClose?.();
  };

  overlay.querySelector(".modal-close").addEventListener("click", closeAndRefresh);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) closeAndRefresh(); });

  // Adicionar Produto
  overlay.querySelector("#md-add-prod").addEventListener("click", async () => {
    await showAddProductModal(occId, async () => {
      clearInterval(timerTick);
      closeModal(overlay);
      await showRoomDetailModal(room, onClose);
    });
  });

  // Remover Produto
  overlay.querySelectorAll(".btn-remove-prod").forEach(btn => {
    btn.onclick = async () => {
      const opId = btn.dataset.id;
      const name = btn.dataset.name;
      const ok = await confirmAction(`Remover "${name}" da conta?`);
      if (!ok) return;
      
      const reason = prompt("Motivo da remoção:", "Erro de digitação / Desistência");
      if (reason === null) return;

      try {
        await api.removeProduct(occId, { occupation_product_id: opId, reason: reason || "Remoção manual" });
        toast("Produto removido!", "success");
        clearInterval(timerTick);
        closeModal(overlay);
        await showRoomDetailModal(room, onClose);
      } catch (e) { toast(e.message, "error"); }
    };
  });

  // Pernoite
  overlay.querySelector("#md-overnight")?.addEventListener("click", async () => {
    const ok = await confirmAction("Aplicar pernoite neste quarto?");
    if (!ok) return;
    try {
      await api.applyOvernight(occId);
      toast("Pernoite aplicada!", "success");
      clearInterval(timerTick);
      closeModal(overlay);
      await showRoomDetailModal(room, onClose);
    } catch (e) { toast(e.message, "error"); }
  });

  // Pagamento
  overlay.querySelector("#md-payment").addEventListener("click", async () => {
    try {
      // Forçar cálculo de 1 hora mínima ao abrir pagamento
      const paymentCharge = await api.calculate(occId, true);
      await showPaymentModal(occId, paymentCharge, () => {
        clearInterval(timerTick);
        closeModal(overlay);
        onClose?.();
      }, async () => {
        // Parcial: reabrir modal atualizado
        clearInterval(timerTick);
        closeModal(overlay);
        await showRoomDetailModal(room, onClose);
      });
    } catch (e) { toast(e.message, "error"); }
  });

  overlay.querySelector("#md-preview-client").addEventListener("click", async () => {
    const { text } = await api.previewOccupation(occId);
    showPrintPreviewModal(text, occId, "occupation");
  });

  overlay.querySelector("#md-print-manual").addEventListener("click", async () => {
    const { text } = await api.previewOccupation(occId);
    showPrintPreviewModal(text, occId, "occupation");
  });

  // Cancelar Entrada
  overlay.querySelector("#md-cancel").addEventListener("click", async () => {
    await showCancelModal(occId, room, () => {
      clearInterval(timerTick);
      closeModal(overlay);
      onClose?.();
    });
  });
}

// ── Modal de Adicionar Produto ────────────────────────────────
async function showAddProductModal(occId, onDone) {
  let products = [];
  try { products = await api.getProducts(); } catch (e) { toast(e.message, "error"); return; }

  const overlay = openModal(`
    <div class="modal" style="max-width:500px; padding:0; display:flex; flex-direction:column; max-height:85vh">
      <div class="modal-header" style="padding:1rem 1.5rem; border-bottom:1px solid var(--color-border); flex-shrink:0">
        <h2>🛒 Adicionar Produto</h2>
        <button class="modal-close">✕</button>
      </div>
      
      <div style="padding:1rem 1.5rem; overflow-y:auto; flex:1">
        <div class="form-group">
          <label>Pesquisar Produto</label>
          <input type="text" id="ap-search" placeholder="Digite o nome do produto..." autofocus style="font-size:1.1rem; padding:0.75rem">
        </div>

        <div id="ap-list" style="max-height:180px; overflow-y:auto; border:1px solid var(--color-border); border-radius:var(--radius); margin-bottom:1rem; background:white">
          <div class="text-muted" style="padding:1rem; text-align:center">Comece a digitar para buscar...</div>
        </div>

        <div id="ap-selection-area" style="display:none; border-top:1px dashed var(--color-border); padding-top:1rem">
          <div class="form-group">
            <label>Quantidade</label>
            <div style="display:flex; gap:0.5rem; align-items:center">
              <button class="btn-secondary" id="btn-qty-minus" style="padding:0.5rem 1rem; font-size:1.2rem; font-weight:bold">-</button>
              <input type="number" id="ap-qty" value="1" min="0.5" step="0.5" style="text-align:center; font-size:1.5rem; font-weight:bold; flex:1">
              <button class="btn-secondary" id="btn-qty-plus" style="padding:0.5rem 1rem; font-size:1.2rem; font-weight:bold">+</button>
            </div>
          </div>
          <div class="form-group">
            <label>Subtotal</label>
            <div id="ap-sub-display" style="font-size:1.8rem; font-weight:800; color:var(--color-primary); text-align:center; padding:0.5rem; background:var(--color-gray-light); border-radius:var(--radius)">R$ 0,00</div>
          </div>
        </div>
      </div>

      <div class="modal-footer" style="padding:1rem 1.5rem; background:var(--color-gray-light); border-top:1px solid var(--color-border); flex-shrink:0">
        <button class="btn-secondary modal-close">Cancelar</button>
        <button class="btn-primary btn-lg" id="btn-ap-confirm" disabled>✅ Confirmar</button>
      </div>
    </div>
  `);

  const searchInput = overlay.querySelector("#ap-search");
  const listEl = overlay.querySelector("#ap-list");
  const selectionArea = overlay.querySelector("#ap-selection-area");
  const qtyEl = overlay.querySelector("#ap-qty");
  const subDisplay = overlay.querySelector("#ap-sub-display");
  const confirmBtn = overlay.querySelector("#btn-ap-confirm");

  let selectedProduct = null;

  const normalizeStr = (str) => str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  const renderList = (term = "") => {
    const normTerm = normalizeStr(term);
    const filtered = products.filter(p => normalizeStr(p.name).includes(normTerm));
    if (filtered.length === 0) {
      listEl.innerHTML = `<div style="padding:1rem; text-align:center; color:var(--color-danger)">Nenhum produto encontrado.</div>`;
      return;
    }
    listEl.innerHTML = filtered.map(p => `
      <div class="ap-item" data-id="${p.id}" data-price="${p.sale_price}" data-name="${p.name}" 
        style="padding:0.75rem 1rem; border-bottom:1px solid var(--color-gray-light); cursor:pointer; display:flex; justify-content:space-between; align-items:center">
        <span>${p.name}</span>
        <strong>${fmtCurrency(p.sale_price)}</strong>
      </div>
    `).join("");

    listEl.querySelectorAll(".ap-item").forEach(item => {
      item.onclick = () => {
        listEl.querySelectorAll(".ap-item").forEach(i => i.style.background = "white");
        item.style.background = "var(--color-primary-light)";
        selectedProduct = { id: item.dataset.id, price: parseFloat(item.dataset.price), name: item.dataset.name };
        selectionArea.style.display = "block";
        confirmBtn.disabled = false;
        upd();
      };
    });
  };

  const upd = () => {
    if (!selectedProduct) return;
    const quantity = parseFloat(qtyEl.value || 0);
    subDisplay.textContent = fmtCurrency(selectedProduct.price * quantity);
  };

  searchInput.addEventListener("input", (e) => renderList(e.target.value));
  qtyEl.addEventListener("input", upd);
  overlay.querySelector("#btn-qty-minus").onclick = () => { qtyEl.value = Math.max(0.5, parseFloat(qtyEl.value) - 1); upd(); };
  overlay.querySelector("#btn-qty-plus").onclick = () => { qtyEl.value = parseFloat(qtyEl.value) + 1; upd(); };

  // Renderiza lista inicial
  renderList("");

  confirmBtn.addEventListener("click", async () => {
    if (!selectedProduct) return;
    const quantity = parseFloat(qtyEl.value);
    if (!quantity || quantity <= 0) { toast("Quantidade inválida", "error"); return; }
    try {
      await api.addProduct(occId, { product_id: selectedProduct.id, quantity });
      toast(`Adicionado: ${quantity}x ${selectedProduct.name}`, "success");
      closeModal(overlay);
      onDone?.();
    } catch (e) { toast(e.message, "error"); }
  });
}

// ── Modal de Pagamento ──────────────────────────────────────────
async function showPaymentModal(occId, charge, onClosed, onPartial) {
  let methods = [];
  try { methods = await api.getPaymentMethods(); } catch (_) {}
  const remaining = charge.remaining_amount;

  const overlay = openModal(`
    <div class="modal" style="max-width:500px">
      <div class="modal-header"><h2>💰 Pagamento</h2><button class="modal-close">✕</button></div>

      <div class="form-group">
        <label>Forma de Pagamento</label>
        <div class="payment-methods-grid" style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem" id="pm-methods">
          ${methods.map(m => `
            <button class="btn-payment-method" data-id="${m.id}" data-type="${m.type}" data-name="${m.name}" 
              style="padding:1rem; display:flex; flex-direction:column; align-items:center; gap:0.25rem; border:2px solid var(--color-border); border-radius:var(--radius); background:white; transition:all 0.2s">
              <span style="font-size:1.2rem; font-weight:700">${m.name}</span>
            </button>
          `).join("")}
        </div>
        <input type="hidden" id="pm-selected-method">
        <input type="hidden" id="pm-selected-type">
        <input type="hidden" id="pm-selected-name">
      </div>

      <div style="background:var(--color-surface); border:2px solid var(--color-border); border-radius:var(--radius); padding:1rem; margin-bottom:1rem">
        <div class="form-group" style="margin-bottom:0">
          <label id="pm-amount-label">Valor a Pagar</label>
          <div style="display:flex; align-items:center; gap:0.5rem">
            <span style="font-size:2rem; font-weight:800; color:var(--color-text)">R$</span>
            <input type="number" id="pm-amount" value="${remaining.toFixed(2)}" min="0.01" step="0.01" 
              style="font-size:2.5rem; font-weight:800; border:none; background:transparent; width:100%; color:var(--color-primary); outline:none">
          </div>
          <p class="text-xs text-muted" style="margin-top:0.25rem">Total Restante: ${fmtCurrency(remaining)}</p>
        </div>
      </div>

      <div class="form-group" id="pm-received-group" style="display:none; background:var(--color-gray-light); padding:1rem; border-radius:var(--radius)">
        <label>Valor Recebido (Dinheiro)</label>
        <input type="number" id="pm-received" step="0.01" min="0" placeholder="0.00" style="font-size:1.5rem; font-weight:700; width:100%">
        <div id="pm-change-info" style="font-size:1.2rem; font-weight:800; color:var(--color-success); margin-top:0.5rem; text-align:right"></div>
      </div>

      <div class="modal-footer" style="padding-top:0">
        <button class="btn-primary btn-lg btn-block" id="btn-pm-confirm" style="height:4rem; font-size:1.25rem">✅ Confirmar Recebimento</button>
      </div>
    </div>
  `);

  // Seleção visual de método
  overlay.querySelectorAll(".btn-payment-method").forEach(btn => {
    btn.addEventListener("click", () => {
      overlay.querySelectorAll(".btn-payment-method").forEach(b => {
        b.style.borderColor = "var(--color-border)";
        b.style.backgroundColor = "white";
        b.style.color = "var(--color-text)";
      });
      btn.style.borderColor = "var(--color-primary)";
      btn.style.backgroundColor = "var(--color-gray-light)";
      btn.style.color = "var(--color-primary)";
      
      overlay.querySelector("#pm-selected-method").value = btn.dataset.id;
      overlay.querySelector("#pm-selected-type").value = btn.dataset.type;
      overlay.querySelector("#pm-selected-name").value = btn.dataset.name;
      
      const isCash = btn.dataset.type === "cash";
      overlay.querySelector("#pm-received-group").style.display = isCash ? "" : "none";
      if (isCash) {
        const amt = overlay.querySelector("#pm-amount").value;
        overlay.querySelector("#pm-received").value = amt;
        overlay.querySelector("#pm-received").focus();
        overlay.querySelector("#pm-received").select();
      }
    });
  });

  // Troco automático
  const updateChange = () => {
    const rec = parseFloat(overlay.querySelector("#pm-received").value || 0);
    const amt = parseFloat(overlay.querySelector("#pm-amount").value || 0);
    const ch = rec - amt;
    overlay.querySelector("#pm-change-info").textContent = ch > 0 ? `Troco: ${fmtCurrency(ch)}` : "";
  };
  overlay.querySelector("#pm-received")?.addEventListener("input", updateChange);
  overlay.querySelector("#pm-amount").addEventListener("input", updateChange);

  overlay.querySelector("#btn-pm-confirm").addEventListener("click", async () => {
    const method_id = parseInt(overlay.querySelector("#pm-selected-method").value);
    const method_name = overlay.querySelector("#pm-selected-name").value;
    const method_type = overlay.querySelector("#pm-selected-type").value;
    const amount = parseFloat(overlay.querySelector("#pm-amount").value);
    const received = parseFloat(overlay.querySelector("#pm-received").value || amount);

    if (!method_id) { toast("Selecione a forma de pagamento", "error"); return; }
    if (!amount || amount <= 0) { toast("Valor inválido", "error"); return; }
    
    try {
      const res = await api.payment(occId, { method_id, method_name, amount, received_amount: method_type === "cash" ? received : amount });
      if (res.change_amount > 0) toast(`Troco: ${fmtCurrency(res.change_amount)}`, "success");
      else toast("Pagamento registrado!", "success");
      closeModal(overlay);
      if (res.closed) {
        toast(`Quarto fechado. ✅`, "success");
        onClosed?.();
      } else {
        // Pagamento parcial — reabrir modal do quarto
        onPartial?.();
      }
    } catch (e) { toast(e.message, "error"); }
  });
}

// ── Modal de Cancelar Entrada ─────────────────────────────────
async function showCancelModal(occId, room, onDone) {
  const overlay = openModal(`
    <div class="modal" style="max-width:400px">
      <div class="modal-header"><h2>✕ Cancelar Entrada</h2><button class="modal-close">✕</button></div>
      <div class="alert alert-warning">Atenção: esta ação não pode ser desfeita.</div>
      <div class="form-group" style="margin-top:1rem">
        <label>Motivo obrigatório</label>
        <input id="cancel-reason" placeholder="Ex: engano de cliente, quarto errado..." autofocus>
      </div>
      <div class="modal-footer">
        <button class="btn-secondary modal-close">Voltar</button>
        <button class="btn-danger" id="btn-cancel-confirm">Cancelar Entrada</button>
      </div>
    </div>
  `);
  overlay.querySelector("#btn-cancel-confirm").addEventListener("click", async () => {
    const reason = overlay.querySelector("#cancel-reason").value.trim();
    if (!reason) { toast("Informe o motivo", "error"); return; }
    try {
      await api.cancelOccupation(occId, { reason });
      toast(`Entrada cancelada — Quarto ${room.number} disponível.`, "success");
      closeModal(overlay);
      onDone?.();
    } catch (e) {
      // Fora da tolerância
      if (e.message.includes("Solicite ao administrador") || e.message.includes("fora do prazo")) {
        toast(e.message, "error");
      } else {
        toast(e.message, "error");
      }
    }
  });
}
