// adminRooms.js — Admin de quartos e tipos de quarto
import { api } from "./api.js";
import { fmtCurrency, toast, openModal, closeModal } from "./ui.js";

let _rooms = [], _types = [];

export function renderAdminRooms() {
  return `
    <div class="page-header">
      <h1>🛏 Quartos</h1>
      <div class="page-actions">
        <button class="btn-secondary" id="btn-manage-types">⚙️ Tipos</button>
        <button class="btn-primary" id="btn-new-room">+ Novo Quarto</button>
      </div>
    </div>
    <div class="card"><div id="rooms-admin-table">Carregando...</div></div>
  `;
}

export function bindAdminRooms() {
  load();
  document.getElementById("btn-new-room").addEventListener("click", () => showRoomModal(null));
  document.getElementById("btn-manage-types").addEventListener("click", showTypesModal);
}

async function load() {
  try {
    [_rooms, _types] = await Promise.all([api.get("/api/rooms"), api.getRoomTypes()]);
    renderTable();
  } catch (e) { toast(e.message, "error"); }
}

function renderTable() {
  const el = document.getElementById("rooms-admin-table");
  el.innerHTML = `<table>
    <thead><tr><th>Nº</th><th>Nome</th><th>Tipo</th><th>Status</th><th>Base</th><th>Pernoite</th><th>Ações</th></tr></thead>
    <tbody>
      ${_rooms.map(r => {
        const type = _types.find(t => t.id === r.room_type_id);
        const base = r.base_price ?? type?.base_price ?? 0;
        const overnight = r.overnight_price ?? type?.overnight_price ?? 0;
        return `<tr>
          <td><strong>${r.number}</strong></td>
          <td>${r.name || "—"}</td>
          <td>${r.type_name || "—"}</td>
          <td><span class="badge ${r.status === "available" ? "badge-green" : r.status === "occupied" ? "badge-red" : "badge-yellow"}">${r.status}</span></td>
          <td>${fmtCurrency(base)}</td>
          <td>${fmtCurrency(overnight)}</td>
          <td><button class="btn-secondary btn-sm" data-edit="${r.id}">✏️ Editar</button></td>
        </tr>`;
      }).join("")}
    </tbody>
  </table>`;
  el.querySelectorAll("[data-edit]").forEach(btn => {
    btn.addEventListener("click", () => showRoomModal(_rooms.find(r => r.id == btn.dataset.edit)));
  });
}

function showRoomModal(room) {
  const isEdit = !!room;
  const overlay = openModal(`
    <div class="modal modal-lg">
      <div class="modal-header"><h2>${isEdit ? "Editar" : "Novo"} Quarto</h2><button class="modal-close">✕</button></div>
      <div class="form-row">
        <div class="form-group"><label>Número *</label><input id="rf-number" value="${room?.number || ""}"></div>
        <div class="form-group"><label>Nome</label><input id="rf-name" value="${room?.name || ""}"></div>
      </div>
      <div class="form-group"><label>Tipo de Quarto</label>
        <select id="rf-type">
          <option value="">—Sem tipo (tarifa individual)—</option>
          ${_types.map(t => `<option value="${t.id}" ${room?.room_type_id == t.id ? "selected" : ""}>${t.name} (base: ${fmtCurrency(t.base_price)})</option>`).join("")}
        </select>
      </div>
      <p class="text-muted text-sm mb-1">Deixe em branco para herdar do tipo de quarto:</p>
      <div class="form-row-3">
        <div class="form-group"><label>Valor base</label><input type="number" id="rf-base" value="${room?.base_price ?? ""}" step="0.01" placeholder="Herdar"></div>
        <div class="form-group"><label>Pernoite</label><input type="number" id="rf-overnight" value="${room?.overnight_price ?? ""}" step="0.01" placeholder="Herdar"></div>
        <div class="form-group"><label>Acréscimo</label><input type="number" id="rf-surcharge" value="${room?.surcharge_price ?? ""}" step="0.01" placeholder="Herdar"></div>
      </div>
      <div class="form-row-3">
        <div class="form-group"><label>Tolerância (min)</label><input type="number" id="rf-grace" value="${room?.grace_minutes ?? ""}" placeholder="Herdar"></div>
        <div class="form-group"><label>Acréscimo após (min)</label><input type="number" id="rf-after" value="${room?.surcharge_after_minutes ?? ""}" placeholder="Herdar"></div>
        <div class="form-group"><label>Intervalo (min)</label><input type="number" id="rf-interval" value="${room?.surcharge_interval_minutes ?? ""}" placeholder="Herdar"></div>
      </div>
      <div class="form-group"><label>Duração da Pernoite (min)</label><input type="number" id="rf-overnight-duration" value="${room?.overnight_duration_minutes ?? ""}" placeholder="Ex: 720 (12h)"></div>
      <div class="form-group"><label><input type="checkbox" id="rf-active" ${room?.active !== 0 ? "checked" : ""}> Ativo</label></div>
      <div class="modal-footer">
        <button class="btn-secondary modal-close">Cancelar</button>
        <button class="btn-primary" id="btn-save-room">Salvar</button>
      </div>
    </div>
  `);

  overlay.querySelector("#btn-save-room").addEventListener("click", async () => {
    const num = (field) => { const v = overlay.querySelector(field).value; return v === "" ? null : parseFloat(v); };
    const data = {
      number: overlay.querySelector("#rf-number").value.trim(),
      name: overlay.querySelector("#rf-name").value.trim(),
      room_type_id: overlay.querySelector("#rf-type").value || null,
      base_price: num("#rf-base"), overnight_price: num("#rf-overnight"), surcharge_price: num("#rf-surcharge"),
      grace_minutes: num("#rf-grace"), surcharge_after_minutes: num("#rf-after"), surcharge_interval_minutes: num("#rf-interval"),
      overnight_duration_minutes: num("#rf-overnight-duration"),
      active: overlay.querySelector("#rf-active").checked ? 1 : 0,
    };
    if (!data.number) { toast("Número obrigatório", "error"); return; }
    try {
      if (isEdit) await api.updateRoom(room.id, data);
      else await api.createRoom(data);
      toast("Quarto salvo!", "success"); closeModal(overlay); load();
    } catch (e) { toast(e.message, "error"); }
  });
}

async function showTypesModal() {
  const loadTypes = async () => {
    const types = await api.getRoomTypes();
    const list = document.getElementById("types-list");
    if (!list) return;
    list.innerHTML = types.map(t => `
      <div class="admin-item" style="display:flex;justify-content:space-between;align-items:center;padding:.75rem;border-bottom:1px solid var(--color-border)">
        <div class="info">
          <strong style="display:block">${t.name}</strong>
          <span class="text-sm text-muted">Base: ${fmtCurrency(t.base_price)} | Pernoite: ${fmtCurrency(t.overnight_price)} | Acrés: ${fmtCurrency(t.surcharge_price)}</span>
        </div>
        <div style="display:flex;gap:.5rem">
          <button class="btn-secondary btn-sm" data-edit-type='${JSON.stringify(t)}'>✏️</button>
          <button class="btn-danger btn-sm" data-delete-type="${t.id}">🗑️</button>
        </div>
      </div>
    `).join("");

    list.querySelectorAll("[data-edit-type]").forEach(btn => {
      btn.onclick = () => {
        const t = JSON.parse(btn.dataset.editType);
        document.getElementById("tf-id").value = t.id;
        document.getElementById("tf-name").value = t.name;
        document.getElementById("tf-base").value = t.base_price;
        document.getElementById("tf-overnight").value = t.overnight_price;
        document.getElementById("tf-surcharge").value = t.surcharge_price;
        document.getElementById("tf-grace").value = t.grace_minutes;
        document.getElementById("tf-after").value = t.surcharge_after_minutes;
        document.getElementById("tf-interval").value = t.surcharge_interval_minutes;
        document.getElementById("tf-overnight-duration").value = t.overnight_duration_minutes || 720;
        document.getElementById("btn-save-type").textContent = "💾 Atualizar Tipo";
        document.getElementById("btn-cancel-edit-type").style.display = "inline-block";
        document.getElementById("type-form-title").textContent = "Editar Tipo";
      };
    });

    list.querySelectorAll("[data-delete-type]").forEach(btn => {
      btn.onclick = async () => {
        if (!confirm("Tem certeza que deseja remover este tipo?")) return;
        try {
          await api.delete(`/api/settings/room-types/${btn.dataset.deleteType}`);
          toast("Tipo removido!", "success");
          loadTypes();
          load(); // Refresh main table select
        } catch (e) { toast(e.message, "error"); }
      };
    });
  };

  const overlay = openModal(`
    <div class="modal modal-lg">
      <div class="modal-header"><h2>⚙️ Gerenciar Tipos de Quarto</h2><button class="modal-close">✕</button></div>
      <div id="types-list" style="max-height:300px;overflow-y:auto;background:var(--color-surface);border-radius:var(--radius);border:1px solid var(--color-border)">
        Carregando...
      </div>
      
      <div class="mt-2" id="type-form-area" style="background:var(--color-gray-light);padding:1rem;border-radius:var(--radius)">
        <h3 id="type-form-title">Novo Tipo</h3>
        <input type="hidden" id="tf-id" value="">
        <div class="form-row">
          <div class="form-group"><label>Nome</label><input id="tf-name" placeholder="Ex: Luxo, Casal..."></div>
          <div class="form-group"><label>Valor base</label><input type="number" id="tf-base" value="0" step="0.01"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Pernoite</label><input type="number" id="tf-overnight" value="0" step="0.01"></div>
          <div class="form-group"><label>Acréscimo</label><input type="number" id="tf-surcharge" value="0" step="0.01"></div>
        </div>
        <div class="form-row-3">
          <div class="form-group"><label>Tolerância (min)</label><input type="number" id="tf-grace" value="10"></div>
          <div class="form-group"><label>Cobrar após (min)</label><input type="number" id="tf-after" value="60"></div>
          <div class="form-group"><label>Intervalo (min)</label><input type="number" id="tf-interval" value="60"></div>
        </div>
        <div class="form-group"><label>Duração da Pernoite (min)</label><input type="number" id="tf-overnight-duration" value="720"></div>
        <div class="flex gap-2">
          <button class="btn-primary" id="btn-save-type">➕ Criar Tipo</button>
          <button class="btn-secondary" id="btn-cancel-edit-type" style="display:none">Cancelar Edição</button>
        </div>
      </div>
    </div>
  `);

  loadTypes();

  const resetForm = () => {
    overlay.querySelector("#tf-id").value = "";
    overlay.querySelector("#tf-name").value = "";
    overlay.querySelector("#tf-base").value = "0";
    overlay.querySelector("#tf-overnight").value = "0";
    overlay.querySelector("#tf-surcharge").value = "0";
    overlay.querySelector("#tf-grace").value = "10";
    overlay.querySelector("#tf-after").value = "60";
    overlay.querySelector("#tf-interval").value = "60";
    overlay.querySelector("#tf-overnight-duration").value = "720";
    overlay.querySelector("#btn-save-type").textContent = "➕ Criar Tipo";
    overlay.querySelector("#btn-cancel-edit-type").style.display = "none";
    overlay.querySelector("#type-form-title").textContent = "Novo Tipo";
  };

  overlay.querySelector("#btn-cancel-edit-type").onclick = resetForm;

  overlay.querySelector("#btn-save-type").addEventListener("click", async () => {
    const id = overlay.querySelector("#tf-id").value;
    const data = {
      name: overlay.querySelector("#tf-name").value.trim(),
      base_price: parseFloat(overlay.querySelector("#tf-base").value) || 0,
      overnight_price: parseFloat(overlay.querySelector("#tf-overnight").value) || 0,
      surcharge_price: parseFloat(overlay.querySelector("#tf-surcharge").value) || 0,
      grace_minutes: parseInt(overlay.querySelector("#tf-grace").value) || 10,
      surcharge_after_minutes: parseInt(overlay.querySelector("#tf-after").value) || 60,
      surcharge_interval_minutes: parseInt(overlay.querySelector("#tf-interval").value) || 60,
      overnight_duration_minutes: parseInt(overlay.querySelector("#tf-overnight-duration").value) || 720,
    };
    if (!data.name) { toast("Nome obrigatório", "error"); return; }
    try {
      if (id) await api.put(`/api/settings/room-types/${id}`, data);
      else await api.post(`/api/settings/room-types`, data);
      toast(id ? "Tipo atualizado!" : "Tipo criado!", "success");
      resetForm();
      loadTypes();
      load(); // Refresh main table
    } catch (e) { toast(e.message, "error"); }
  });
}
