// auth.js — Gerenciamento de autenticação no frontend
import { api } from "./api.js";
// Nota: router e toast são importados dinamicamente para evitar dependência circular

export function getUser() {
  try { return JSON.parse(localStorage.getItem("auth_user") || "null"); } catch { return null; }
}
export function getSession() {
  try { return JSON.parse(localStorage.getItem("auth_session") || "null"); } catch { return null; }
}
export function getPermissions() {
  try { return JSON.parse(localStorage.getItem("auth_permissions") || "null"); } catch { return null; }
}
export function isLoggedIn() { return !!localStorage.getItem("auth_token"); }

export function hasPermission(perm) {
  const user = getUser();
  if (user?.is_admin === 1) return true;
  // Algumas permissões são implícitas para recepcionistas
  const operational = ['can_open_room', 'can_add_product', 'can_close_room', 'can_cancel_room'];
  return operational.includes(perm);
}

export async function doLogin(username, password) {
  const data = await api.login(username, password);
  localStorage.setItem("auth_token", data.token);
  localStorage.setItem("auth_user", JSON.stringify(data.user));
  return data;
}

export async function doLogout() {
  try { await api.logout(); } catch (_) {}
  localStorage.removeItem("auth_token");
  localStorage.removeItem("auth_user");
}

export function renderLoginPage() {
  return `
    <div id="login-page">
      <div class="login-box">
        <div class="logo">
          <h1>🏨 Sistema</h1>
          <p>Controle de Hospedagem</p>
        </div>
        <div id="login-error"></div>
        <div class="form-group">
          <label for="login-username">Usuário</label>
          <input type="text" id="login-username" placeholder="Ex: admin" autocomplete="username" autofocus>
        </div>
        <div class="form-group">
          <label for="login-password">Senha</label>
          <input type="password" id="login-password" placeholder="••••••••" autocomplete="current-password">
        </div>
        <button class="btn-primary btn-lg btn-block" id="btn-login">Entrar</button>
      </div>
    </div>
  `;
}

export function bindLoginPage(_params, { router } = {}) {
  const usernameInput = document.getElementById("login-username");
  const passwordInput = document.getElementById("login-password");
  const btn = document.getElementById("btn-login");
  const errorEl = document.getElementById("login-error");

  async function tryLogin() {
    const username = usernameInput.value.trim();
    const password = passwordInput.value;
    if (!username || !password) { errorEl.textContent = "Preencha todos os campos."; return; }
    btn.disabled = true;
    btn.textContent = "Entrando...";
    errorEl.textContent = "";
    try {
      await doLogin(username, password);
      if (router) router.navigate("rooms");
    } catch (e) {
      errorEl.textContent = e.message;
      btn.disabled = false;
      btn.textContent = "Entrar";
    }
  }

  btn.addEventListener("click", tryLogin);
  passwordInput.addEventListener("keydown", (e) => { if (e.key === "Enter") tryLogin(); });
}
