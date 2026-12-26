// adminUsers.js — Admin de usuários e permissões
import { api } from "./api.js";
import { toast, openModal, closeModal } from "./ui.js";

let _users = [];

export function renderAdminUsers() {
  return `
      <h1>👤 Equipe (Usuários e Camareiras)</h1>
      <div class="page-actions">
        <button class="btn-secondary" id="btn-manage-maids">🧹 Gerenciar Camareiras</button>
        <button class="btn-primary" id="btn-new-user">+ Novo Usuário</button>
      </div>
    <div class="card"><div id="users-table">Carregando...</div></div>
  `;
}

export function bindAdminUsers() {
  loadUsers();
  document.getElementById("btn-new-user").addEventListener("click", () => showUserModal(null));
  document.getElementById("btn-manage-maids").addEventListener("click", showMaidsModal);
}

async function loadUsers() {
  try {
    _users = await api.getUsers();
    renderTable();
  } catch (e) { toast(e.message, "error"); }
}

function renderTable() {
  const el = document.getElementById("users-table");
  el.innerHTML = `<table>
    <thead><tr><th>Usuário</th><th>Perfil</th><th>Status</th><th>Ações</th></tr></thead>
    <tbody>
      ${_users.map(u => `<tr>
        <td><code>${u.username}</code></td>
        <td>${u.is_admin === 1 ? "👑 Admin" : "👤 Recepcionista"}</td>
        <td><span class="badge ${u.active ? "badge-green" : "badge-gray"}">${u.active ? "Ativo" : "Inativo"}</span></td>
        <td><button class="btn-secondary btn-sm" data-edit="${u.id}">✏️ Editar</button></td>
      </tr>`).join("")}
    </tbody>
  </table>`;
  el.querySelectorAll("[data-edit]").forEach(btn => {
    btn.addEventListener("click", () => showUserModal(_users.find(u => u.id == btn.dataset.edit)));
  });
}

function showUserModal(user) {
  const isEdit = !!user;
  const p = user || {};
  const overlay = openModal(`
    <div class="modal" style="max-width:320px">
      <div class="modal-header"><h2>${isEdit ? "Editar" : "Novo"} Usuário</h2><button class="modal-close">✕</button></div>
      <div class="form-group"><label>Usuário *</label><input id="uf-username" value="${p.username || ""}" ${isEdit ? "disabled" : ""}></div>
      <div class="form-group"><label>${isEdit ? "Nova senha (vazio p/ manter)" : "Senha *"}</label><input type="password" id="uf-password"></div>
      
      <div class="form-group"><label><input type="checkbox" id="uf-is-admin" ${p.is_admin === 1 ? "checked" : ""}> É Administrador?</label></div>
      <div class="form-group"><label><input type="checkbox" id="uf-active" ${p.active !== 0 ? "checked" : ""}> Conta Ativa</label></div>

      <div class="modal-footer">
        <button class="btn-secondary modal-close">Cancelar</button>
        <button class="btn-primary" id="btn-save-user">Salvar</button>
      </div>
    </div>
  `);

  overlay.querySelector("#btn-save-user").addEventListener("click", async () => {
    const data = {
      username: overlay.querySelector("#uf-username").value.trim(),
      is_admin: overlay.querySelector("#uf-is-admin").checked ? 1 : 0,
      active: overlay.querySelector("#uf-active").checked ? 1 : 0,
    };
    const pwd = overlay.querySelector("#uf-password").value;
    if (pwd) data.password = pwd;
    if (!data.username) { toast("Usuário obrigatório", "error"); return; }
    if (!isEdit && !pwd) { toast("Senha obrigatória", "error"); return; }
    try {
      if (isEdit) await api.updateUser(user.id, data);
      else await api.createUser(data);
      toast("Usuário salvo!", "success"); closeModal(overlay); loadUsers();
    } catch (e) { toast(e.message, "error"); }
  });
}

async function showMaidsModal() {
  const loadMaids = async () => {
    const maids = await api.getMaids();
    const list = document.getElementById("maids-list");
    if (!list) return;
    list.innerHTML = maids.map(m => `
      <div class="admin-item" style="display:flex;justify-content:space-between;align-items:center;padding:.75rem;border-bottom:1px solid var(--color-border)">
        <div class="info">
          <strong style="display:block">${m.name}</strong>
          <span class="text-sm ${m.active ? 'text-success' : 'text-muted'}">${m.active ? "Ativa" : "Inativa"}</span>
        </div>
        <div style="display:flex;gap:.5rem">
          <button class="btn-secondary btn-sm" data-edit-maid='${JSON.stringify(m)}'>✏️</button>
          <button class="btn-danger btn-sm" data-delete-maid="${m.id}">🗑️</button>
        </div>
      </div>
    `).join("");

    list.querySelectorAll("[data-edit-maid]").forEach(btn => {
      btn.onclick = () => {
        const m = JSON.parse(btn.dataset.editMaid);
        document.getElementById("mf-id").value = m.id;
        document.getElementById("mf-name").value = m.name;
        document.getElementById("mf-active").checked = m.active === 1;
        document.getElementById("btn-save-maid").textContent = "💾 Atualizar";
        document.getElementById("btn-cancel-edit-maid").style.display = "inline-block";
        document.getElementById("maid-form-title").textContent = "Editar Camareira";
      };
    });

    list.querySelectorAll("[data-delete-maid]").forEach(btn => {
      btn.onclick = async () => {
        if (!confirm("Tem certeza que deseja remover esta camareira?")) return;
        try {
          await api.deleteMaid(btn.dataset.deleteMaid);
          toast("Camareira removida!", "success");
          loadMaids();
        } catch (e) { toast(e.message, "error"); }
      };
    });
  };

  const overlay = openModal(`
    <div class="modal modal-md">
      <div class="modal-header"><h2>🧹 Gerenciar Camareiras</h2><button class="modal-close">✕</button></div>
      <div id="maids-list" style="max-height:300px;overflow-y:auto;background:var(--color-surface);border-radius:var(--radius);border:1px solid var(--color-border);margin-bottom:1rem">
        Carregando...
      </div>
      
      <div id="maid-form-area" style="background:var(--color-gray-light);padding:1rem;border-radius:var(--radius)">
        <h3 id="maid-form-title">Nova Camareira</h3>
        <input type="hidden" id="mf-id" value="">
        <div class="form-row">
          <div class="form-group"><label>Nome</label><input id="mf-name" placeholder="Ex: Maria..."></div>
        </div>
        <div class="form-group"><label><input type="checkbox" id="mf-active" checked> Camareira Ativa</label></div>
        <div class="flex gap-2 mt-1">
          <button class="btn-primary" id="btn-save-maid">➕ Adicionar</button>
          <button class="btn-secondary" id="btn-cancel-edit-maid" style="display:none">Cancelar</button>
        </div>
      </div>
    </div>
  `);

  loadMaids();

  const resetForm = () => {
    overlay.querySelector("#mf-id").value = "";
    overlay.querySelector("#mf-name").value = "";
    overlay.querySelector("#mf-active").checked = true;
    overlay.querySelector("#btn-save-maid").textContent = "➕ Adicionar";
    overlay.querySelector("#btn-cancel-edit-maid").style.display = "none";
    overlay.querySelector("#maid-form-title").textContent = "Nova Camareira";
  };

  overlay.querySelector("#btn-cancel-edit-maid").onclick = resetForm;

  overlay.querySelector("#btn-save-maid").addEventListener("click", async () => {
    const id = overlay.querySelector("#mf-id").value;
    const data = {
      name: overlay.querySelector("#mf-name").value.trim(),
      active: overlay.querySelector("#mf-active").checked ? 1 : 0
    };
    if (!data.name) { toast("Nome obrigatório", "error"); return; }
    try {
      if (id) await api.updateMaid(id, data);
      else await api.createMaid(data);
      toast(id ? "Camareira atualizada!" : "Camareira adicionada!", "success");
      resetForm();
      loadMaids();
    } catch (e) { toast(e.message, "error"); }
  });
}
