// settings.js — Configurações do sistema
import { api } from "./api.js";
import { toast } from "./ui.js";

export function renderSettings() {
  return `
    <div class="page-header"><h1>⚙️ Configurações</h1></div>
    <div id="settings-content">Carregando...</div>
  `;
}

export async function bindSettings() {
  try {
    const settings = await api.getSettings();
    renderSettingsForm(settings);
  } catch (e) { toast(e.message, "error"); }
}

function renderSettingsForm(s) {
  document.getElementById("settings-content").innerHTML = `
    <div style="max-width:640px">
      <div class="card mb-2">
        <div class="settings-section">
          <h3>Estabelecimento</h3>
          <div class="form-row">
            <div class="form-group"><label>Nome</label><input id="s-nome" value="${s.nome_estabelecimento || ""}"></div>
            <div class="form-group"><label>CNPJ</label><input id="s-cnpj" value="${s.cnpj || ""}"></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label>Telefone</label><input id="s-tel" value="${s.telefone || ""}"></div>
            <div class="form-group"><label>Endereço</label><input id="s-end" value="${s.endereco || ""}"></div>
          </div>
          <div class="form-group"><label>Mensagem final do cupom</label><input id="s-msg" value="${s.mensagem_cupom || ""}"></div>
        </div>
      </div>

      <div class="card mb-2">
        <div class="settings-section">
          <h3>Impressão</h3>
          <div class="form-row">
            <div class="form-group"><label>Largura do cupom (chars)</label>
              <select id="s-largura">
                <option value="32" ${s.largura_cupom == 32 ? "selected" : ""}>32 caracteres</option>
                <option value="40" ${s.largura_cupom == 40 ? "selected" : ""}>40 caracteres</option>
                <option value="48" ${s.largura_cupom == 48 ? "selected" : ""}>48 caracteres</option>
              </select>
            </div>
            <div class="form-group"><label>Modo de impressão</label>
              <select id="s-modo">
                <option value="simulado" ${s.modo_impressao === "simulado" ? "selected" : ""}>Simulado (console)</option>
                <option value="termica" ${s.modo_impressao === "termica" ? "selected" : ""}>Impressora Térmica (ESC/POS)</option>
                <option value="arquivo" ${s.modo_impressao === "arquivo" ? "selected" : ""}>Arquivo /tmp</option>
              </select>
            </div>
            <div class="form-group"><label>Espaçamento fim (linhas)</label>
              <input type="number" id="s-feed" value="${s.espacamento_fim_cupom || 6}" min="1" max="20">
            </div>
          </div>
          <div class="form-group"><label>Nome da Impressora no Sistema</label><input id="s-printer" value="${s.nome_impressora || ""}" placeholder="Ex: POS-58 ou Epson_TM20"></div>
        </div>
      </div>

      <div class="card mb-2">
        <div class="settings-section">
          <h3>Operação</h3>
          <div class="form-row">
            <div class="form-group"><label>Tolerância cancelamento (min)</label><input type="number" id="s-tolerancia" value="${s.tolerancia_cancelamento_minutos || 10}"></div>
            <div class="form-group"><label>Atualização dashboard (seg)</label><input type="number" id="s-refresh" value="${s.intervalo_atualizacao_segundos || 30}"></div>
          </div>
        </div>
      </div>

      <div class="card mb-2" style="border: 1px solid var(--color-danger-light); background: #fff5f5">
        <div class="settings-section">
          <h3 style="color: var(--color-danger)">🆘 Diagnóstico e Emergência</h3>
          <p class="text-sm text-muted mb-1">Use estes botões apenas se o sistema estiver travado ou apresentando erros de "caixa não aberto" mesmo após login.</p>
          <div class="flex gap-2">
            <button class="btn-danger btn-sm" id="btn-rescue-session">🔓 Destravar meu Caixa</button>
          </div>
        </div>
      </div>

      <div class="flex gap-2">
        <button class="btn-primary" id="btn-save-settings">💾 Salvar Configurações</button>
        <button class="btn-secondary" id="btn-test-printer">🖨️ Testar Impressão</button>
        <button class="btn-secondary" id="btn-export-backup">📥 Exportar Backup</button>
      </div>
      <div id="settings-msg" class="mt-1"></div>
    </div>
  `;

  document.getElementById("btn-save-settings").addEventListener("click", async () => {
    const data = {
      nome_estabelecimento: document.getElementById("s-nome").value,
      cnpj: document.getElementById("s-cnpj").value,
      telefone: document.getElementById("s-tel").value,
      endereco: document.getElementById("s-end").value,
      mensagem_cupom: document.getElementById("s-msg").value,
      largura_cupom: document.getElementById("s-largura").value,
      modo_impressao: document.getElementById("s-modo").value,
      espacamento_fim_cupom: document.getElementById("s-feed").value,
      nome_impressora: document.getElementById("s-printer").value,
      tolerancia_cancelamento_minutos: document.getElementById("s-tolerancia").value,
      intervalo_atualizacao_segundos: document.getElementById("s-refresh").value,
    };
    try {
      await api.updateSettings(data);
      localStorage.setItem("refresh_interval", data.intervalo_atualizacao_segundos);
      toast("Configurações salvas!", "success");
    } catch (e) { toast(e.message, "error"); }
  });

  document.getElementById("btn-test-printer").addEventListener("click", async () => {
    const res = await api.testPrinter();
    toast(res.success ? "Teste enviado! Modo: " + res.mode : "Erro: " + res.error, res.success ? "success" : "error");
  });

  document.getElementById("btn-export-backup").addEventListener("click", async () => {
    try {
      const res = await api.exportBackup();
      toast(`Backup criado: ${res.filename}`, "success");
    } catch (e) { toast(e.message, "error"); }
  });

  document.getElementById("btn-rescue-session").addEventListener("click", async () => {
    if (!confirm("Isso vai forçar o fechamento de qualquer sessão de caixa aberta no seu nome. Use apenas se estiver travado. Deseja continuar?")) return;
    try {
      await api.request("POST", "/api/sessions/force-reset");
      toast("Sessões resetadas! Você será deslogado para limpar o estado.", "success");
      setTimeout(() => {
        localStorage.clear();
        window.location.reload();
      }, 2000);
    } catch (e) { toast(e.message, "error"); }
  });
}
