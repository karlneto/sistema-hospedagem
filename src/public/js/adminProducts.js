// adminProducts.js — Admin de produtos e estoque
import { api } from "./api.js";
import { fmtCurrency, toast, openModal, closeModal, confirmAction } from "./ui.js";

let _products = [], _categories = [];

export function renderAdminProducts() {
  return `
    <div class="page-header">
      <h1>📦 Produtos</h1>
      <div class="page-actions">
        <button class="btn-secondary" id="btn-manage-categories">🏷️ Categorias</button>
        <button class="btn-primary" id="btn-new-product">+ Novo Produto</button>
      </div>
    </div>
    <div class="search-bar">
      <input type="text" id="product-search" placeholder="Buscar produto...">
    </div>
    <div class="card"><div id="products-table">Carregando...</div></div>
  `;
}

export function bindAdminProducts() {
  loadProducts();
  document.getElementById("btn-new-product").addEventListener("click", () => showProductModal(null));
  document.getElementById("btn-manage-categories").addEventListener("click", showCategoriesModal);
  document.getElementById("product-search").addEventListener("input", function() {
    const q = this.value.toLowerCase();
    document.querySelectorAll("#products-table tbody tr").forEach(row => {
      row.style.display = row.textContent.toLowerCase().includes(q) ? "" : "none";
    });
  });
}

async function loadProducts() {
  try {
    [_products, _categories] = await Promise.all([api.getAllProducts(), api.getCategories()]);
    renderTable();
  } catch (e) { toast(e.message, "error"); }
}

function renderTable() {
  const el = document.getElementById("products-table");
  if (!_products.length) { el.innerHTML = "<p class='text-muted'>Nenhum produto.</p>"; return; }
  el.innerHTML = `<table>
    <thead><tr><th>Nome</th><th>Categoria</th><th>Preço</th><th>Estoque</th><th>Status</th><th>Ações</th></tr></thead>
    <tbody>
      ${_products.map(p => `<tr>
        <td><strong>${p.name}</strong>${p.sku ? `<br><span class="text-muted text-sm">${p.sku}</span>` : ""}</td>
        <td>${p.category_name || "—"}</td>
        <td>${fmtCurrency(p.sale_price)}</td>
        <td>
          <span class="stock-badge ${p.stock_qty <= p.min_stock ? "stock-low" : "stock-ok"}">${p.stock_qty} ${p.unit}</span>
        </td>
        <td><span class="badge ${p.active ? "badge-green" : "badge-gray"}">${p.active ? "Ativo" : "Inativo"}</span></td>
        <td>
          <button class="btn-secondary btn-sm" data-edit="${p.id}">✏️</button>
          <button class="btn-secondary btn-sm" data-stock="${p.id}">📦 Estoque</button>
        </td>
      </tr>`).join("")}
    </tbody>
  </table>`;
  el.querySelectorAll("[data-edit]").forEach(btn => {
    btn.addEventListener("click", () => showProductModal(_products.find(p => p.id == btn.dataset.edit)));
  });
  el.querySelectorAll("[data-stock]").forEach(btn => {
    btn.addEventListener("click", () => showStockModal(_products.find(p => p.id == btn.dataset.stock)));
  });
}

function showProductModal(product) {
  const isEdit = !!product;
  const overlay = openModal(`
    <div class="modal modal-lg">
      <div class="modal-header"><h2>${isEdit ? "Editar" : "Novo"} Produto</h2><button class="modal-close">✕</button></div>
      <div class="form-row">
        <div class="form-group"><label>Nome *</label><input id="pf-name" value="${product?.name || ""}"></div>
        <div class="form-group"><label>SKU</label><input id="pf-sku" value="${product?.sku || ""}"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Categoria</label>
          <select id="pf-cat">
            <option value="">—</option>
            ${_categories.map(c => `<option value="${c.id}" ${product?.category_id == c.id ? "selected" : ""}>${c.name}</option>`).join("")}
          </select>
        </div>
        <div class="form-group"><label>Unidade</label><input id="pf-unit" value="${product?.unit || "un"}"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Preço de venda</label><input type="number" id="pf-price" value="${product?.sale_price || 0}" step="0.01"></div>
        <div class="form-group"><label>Custo</label><input type="number" id="pf-cost" value="${product?.cost_price || 0}" step="0.01"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Estoque inicial</label><input type="number" id="pf-stock" value="${product?.stock_qty || 0}" ${isEdit ? "disabled" : ""}></div>
        <div class="form-group"><label>Estoque mínimo</label><input type="number" id="pf-minstk" value="${product?.min_stock || 0}"></div>
      </div>
      <div class="form-group">
        <label><input type="checkbox" id="pf-active" ${product?.active !== 0 ? "checked" : ""}> Ativo</label>
      </div>
      <div class="modal-footer">
        <button class="btn-secondary modal-close">Cancelar</button>
        <button class="btn-primary" id="btn-save-product">Salvar</button>
      </div>
    </div>
  `);

  overlay.querySelector("#btn-save-product").addEventListener("click", async () => {
    const data = {
      name: overlay.querySelector("#pf-name").value.trim(),
      sku: overlay.querySelector("#pf-sku").value.trim(),
      category_id: overlay.querySelector("#pf-cat").value || null,
      unit: overlay.querySelector("#pf-unit").value || "un",
      sale_price: parseFloat(overlay.querySelector("#pf-price").value) || 0,
      cost_price: parseFloat(overlay.querySelector("#pf-cost").value) || 0,
      stock_qty: parseFloat(overlay.querySelector("#pf-stock").value) || 0,
      min_stock: parseFloat(overlay.querySelector("#pf-minstk").value) || 0,
      active: overlay.querySelector("#pf-active").checked ? 1 : 0,
    };
    if (!data.name) { toast("Nome obrigatório", "error"); return; }
    try {
      if (isEdit) await api.updateProduct(product.id, data);
      else await api.createProduct(data);
      toast("Produto salvo!", "success");
      closeModal(overlay);
      loadProducts();
    } catch (e) { toast(e.message, "error"); }
  });
}

function showStockModal(product) {
  const overlay = openModal(`
    <div class="modal">
      <div class="modal-header"><h2>📦 Ajuste de Estoque — ${product.name}</h2><button class="modal-close">✕</button></div>
      <p class="text-muted mb-2">Estoque atual: <strong>${product.stock_qty} ${product.unit}</strong></p>
      <div class="form-group">
        <label>Tipo de ajuste</label>
        <select id="stock-type">
          <option value="add">Entrada (adicionar)</option>
          <option value="set">Definir novo total</option>
        </select>
      </div>
      <div class="form-group"><label id="stock-qty-label">Quantidade a adicionar</label><input type="number" id="stock-qty" min="0" step="1" value="1"></div>
      <div class="form-group"><label>Motivo</label><input id="stock-reason" value="Entrada de estoque"></div>
      <div class="modal-footer">
        <button class="btn-secondary modal-close">Cancelar</button>
        <button class="btn-primary" id="btn-save-stock">Salvar</button>
      </div>
    </div>
  `);

  const typeEl = overlay.querySelector("#stock-type");
  const labelEl = overlay.querySelector("#stock-qty-label");
  typeEl.addEventListener("change", () => {
    labelEl.textContent = typeEl.value === "add" ? "Quantidade a adicionar" : "Novo total em estoque";
  });

  overlay.querySelector("#btn-save-stock").addEventListener("click", async () => {
    const type = typeEl.value;
    const qty = parseFloat(overlay.querySelector("#stock-qty").value);
    const reason = overlay.querySelector("#stock-reason").value;
    try {
      if (type === "add") await api.stockAdjustment(product.id, { type: "add", quantity: qty, reason });
      else await api.stockAdjustment(product.id, { type: "set", new_qty: qty, reason });
      toast("Estoque atualizado!", "success");
      closeModal(overlay);
      loadProducts();
    } catch (e) { toast(e.message, "error"); }
  });
}

// ── Gerenciamento de Categorias ───────────────────────────────
async function showCategoriesModal() {
  let categories = [];
  try {
    categories = await api.getCategories();
  } catch (e) {
    toast(e.message, "error");
    return;
  }

  const overlay = openModal(`
    <div class="modal modal-lg">
      <div class="modal-header"><h2>🏷️ Categorias de Produtos</h2><button class="modal-close">✕</button></div>
      <div class="page-actions" style="margin-bottom:1rem">
        <button class="btn-primary" id="btn-new-category">+ Nova Categoria</button>
      </div>
      <div id="categories-list" style="max-height:400px;overflow-y:auto">
        ${categories.length === 0 
          ? '<p class="text-muted">Nenhuma categoria.</p>'
          : categories.map(cat => `
            <div style="padding:.75rem;border-bottom:1px solid var(--color-border);display:flex;justify-content:space-between;align-items:center">
              <span><strong>${cat.name}</strong> ${cat.active ? '' : '<span class="badge badge-gray">Inativo</span>'}</span>
              <button class="btn-secondary btn-sm" data-edit-cat="${cat.id}">✏️</button>
            </div>
          `).join('')}
      </div>
      <div class="modal-footer">
        <button class="btn-secondary modal-close">Fechar</button>
      </div>
    </div>
  `);

  overlay.querySelector("#btn-new-category").addEventListener("click", () => {
    showCategoryForm(null, () => {
      closeModal(overlay);
      showCategoriesModal();
    });
  });

  overlay.querySelectorAll("[data-edit-cat]").forEach(btn => {
    const catId = parseInt(btn.dataset.editCat);
    const cat = categories.find(c => c.id === catId);
    btn.addEventListener("click", () => {
      showCategoryForm(cat, () => {
        closeModal(overlay);
        showCategoriesModal();
      });
    });
  });
}

function showCategoryForm(category, onDone) {
  const isEdit = !!category;
  const overlay = openModal(`
    <div class="modal" style="max-width:400px">
      <div class="modal-header"><h2>${isEdit ? "Editar" : "Nova"} Categoria</h2><button class="modal-close">✕</button></div>
      <div class="form-group">
        <label>Nome *</label>
        <input id="cf-name" value="${category?.name || ''}" autofocus>
      </div>
      <div class="form-group">
        <label><input type="checkbox" id="cf-active" ${category?.active !== 0 ? 'checked' : ''}> Ativo</label>
      </div>
      <div class="modal-footer">
        <button class="btn-secondary modal-close">Cancelar</button>
        <button class="btn-primary" id="btn-save-category">Salvar</button>
      </div>
    </div>
  `);

  overlay.querySelector("#btn-save-category").addEventListener("click", async () => {
    const name = overlay.querySelector("#cf-name").value.trim();
    if (!name) {
      toast("Nome obrigatório", "error");
      return;
    }
    const data = { name, active: overlay.querySelector("#cf-active").checked ? 1 : 0 };
    try {
      if (isEdit) {
        await api.put(`/api/products/categories/${category.id}`, data);
        toast("Categoria atualizada!", "success");
      } else {
        await api.post("/api/products/categories", data);
        toast("Categoria criada!", "success");
      }
      closeModal(overlay);
      onDone?.();
    } catch (e) {
      toast(e.message, "error");
    }
  });
}
