// rooms.js — Dashboard da recepção: grid one-click, cards ricos, tempo real
import { api } from "./api.js";
import { fmtCurrency, fmtDuration, fmtTime, diffMins, toast, openModal, closeModal } from "./ui.js";
import { showRoomDetailModal } from "./roomDetails.js";

let _refreshTimer = null;
let _timerInterval = null;
let _calcRefreshTimer = null;
let _rooms = [];
let _filter = "all";
let _calcCache = {}; // cache de cálculos por occupation_id

export function stopRoomsAutoRefresh() {
  if (_refreshTimer)     { clearTimeout(_refreshTimer);  _refreshTimer = null; }
  if (_timerInterval)    { clearInterval(_timerInterval); _timerInterval = null; }
  if (_calcRefreshTimer) { clearTimeout(_calcRefreshTimer); _calcRefreshTimer = null; }
}

export function renderRoomsPage() {
  return `
    <div style="display:flex;align-items:center;gap:.75rem;margin-bottom:1.5rem">
      <div style="font-size:1.25rem;font-weight:700;color:var(--color-text)">📋 Quartos</div>
      <div style="flex:1"></div>
      <span id="last-update" style="font-size:.75rem;color:var(--color-text-muted)"></span>
    </div>
    <div class="rooms-grid" id="rooms-grid">
      <div class="flex items-center gap-2" style="grid-column:1/-1"><div class="spinner"></div><span>Carregando quartos...</span></div>
    </div>
  `;
}

export async function bindRoomsPage() {
  loadRooms();
  startRoomsAutoRefresh();
}



export function startRoomsAutoRefresh() {
  // Timer visual — atualiza tempo nos cards a cada 1s
  _timerInterval = setInterval(updateTimers, 1000);

  // Recalcular valores (backend) a cada 30s
  const calcInterval = parseInt(localStorage.getItem("refresh_calculo_segundos") || "30") * 1000;
  function scheduleCalcRefresh() {
    _calcRefreshTimer = setTimeout(async () => {
      await refreshCalcs();
      scheduleCalcRefresh();
    }, calcInterval);
  }
  scheduleCalcRefresh();

  // Recarregar lista de quartos a cada 15s
  const gridInterval = parseInt(localStorage.getItem("refresh_grid_segundos") || "15") * 1000;
  function scheduleGridRefresh() {
    _refreshTimer = setTimeout(async () => {
      await loadRooms(true);
      scheduleGridRefresh();
    }, gridInterval);
  }
  scheduleGridRefresh();
}

async function loadRooms(silent = false) {
  try {
    _rooms = await api.getRooms();
    // Pré-carregar configurações de refresh
    try {
      const settings = await api.getSettings();
      if (settings.refresh_calculo_segundos) localStorage.setItem("refresh_calculo_segundos", settings.refresh_calculo_segundos);
      if (settings.refresh_grid_segundos) localStorage.setItem("refresh_grid_segundos", settings.refresh_grid_segundos);
    } catch (_) {}
    renderGrid();
    const el = document.getElementById("last-update");
    if (el) el.textContent = new Date().toLocaleTimeString("pt-BR");
  } catch (e) {
    if (!silent) toast("Erro ao carregar quartos: " + e.message, "error");
  }
}

// Recarregar cálculos dos quartos ocupados
async function refreshCalcs() {
  const occupiedRooms = _rooms.filter(r => r.status === "occupied" && r.active_occupation_id);
  for (const room of occupiedRooms) {
    try {
      const charge = await api.calculate(room.active_occupation_id);
      _calcCache[room.active_occupation_id] = charge;
      updateCardValue(room.id, charge.total_amount);
    } catch (_) {}
  }
}

function updateCardValue(roomId, totalAmount) {
  const valueEl = document.querySelector(`[data-room-id="${roomId}"] .card-value`);
  if (valueEl) valueEl.textContent = fmtCurrency(totalAmount);
}

export function renderGrid() {
  const grid = document.getElementById("rooms-grid");
  if (!grid) return;
  const filtered = _filter === "all" ? _rooms : _rooms.filter(r => r.status === _filter);
  if (!filtered.length) {
    grid.innerHTML = `<p class="text-muted" style="grid-column:1/-1;padding:2rem;text-align:center">Nenhum quarto encontrado.</p>`;
    return;
  }
  grid.innerHTML = filtered.map(room => renderCard(room)).join("");

  // Bind cliques
  grid.querySelectorAll(".room-card").forEach(card => {
    card.addEventListener("click", () => handleCardClick(parseInt(card.dataset.roomId)));
  });
}

function renderCard(room) {
  const status = room.status;
  const typeClass = room.room_type_id ? `type-${room.room_type_id % 3}` : "";

  if (status === "available") {
    return `
      <div class="room-card status-available ${typeClass}" data-room-id="${room.id}" data-status="available">
        <div class="card-number">${room.number}</div>
        <div class="card-status-label">Disponível</div>
        <div class="card-hint">Clique para abrir</div>
      </div>`;
  }

  if (status === "occupied" && room.occupation_started_at) {
    const cached = _calcCache[room.active_occupation_id];
    const mins = diffMins(room.occupation_started_at);
    const hasProducts = cached ? cached.products?.length > 0 : false;
    const isOvernight = cached ? cached.overnight_applied : false;
    const isPaid = cached ? cached.paid_amount > 0 && cached.remaining_amount > 0 : false;
    return `
      <div class="room-card status-occupied ${typeClass}" data-room-id="${room.id}" data-status="occupied" data-occ-id="${room.active_occupation_id}">
        <div class="card-number">${room.number}</div>
        <div class="card-status-label">Ocupado</div>
        <div class="card-entry">Ent: ${fmtTime(room.occupation_started_at)}</div>
        <div class="card-timer" data-started="${room.occupation_started_at}">${fmtDuration(mins)}</div>
        <div class="card-value">${cached ? fmtCurrency(cached.total_amount) : "—"}</div>
        <div class="card-indicators">
          ${hasProducts ? `<span class="ci ci-prod">🛒</span>` : ""}
          ${isOvernight ? `<span class="ci ci-night">🌙</span>` : ""}
          ${isPaid ? `<span class="ci ci-partial">💵</span>` : ""}
        </div>
      </div>`;
  }

  // cleaning / maintenance / other
  const statusLabel = { cleaning: "Limpeza", maintenance: "Manutenção", blocked: "Bloqueado" }[status] || status;
  const statusCss = { cleaning: "status-cleaning", maintenance: "status-maintenance", blocked: "status-maintenance" }[status] || "";
  return `
    <div class="room-card ${statusCss} ${typeClass}" data-room-id="${room.id}" data-status="${status}">
      <div class="card-number">${room.number}</div>
      <div class="card-status-label">${statusLabel}</div>
    </div>`;
}

function updateTimers() {
  document.querySelectorAll(".card-timer[data-started]").forEach(el => {
    el.textContent = fmtDuration(diffMins(el.dataset.started));
  });
}

async function handleCardClick(roomId) {
  const room = _rooms.find(r => r.id === roomId);
  if (!room) return;

  if (room.status === "available") {
    // Um clique: abrir imediatamente
    await openRoomDirect(room);
  } else if (room.status === "occupied") {
    // Abrir modal de detalhes
    await showRoomDetailModal(room, () => loadRooms());
  }
  // cleaning/maintenance: sem ação na recepção
}

async function openRoomDirect(room) {
  const card = document.querySelector(`[data-room-id="${room.id}"]`);
  if (card) {
    card.style.opacity = "0.5";
    card.style.pointerEvents = "none";
  }
  try {
    await api.openRoom(room.id);
    toast(`Quarto ${room.number} aberto.`, "success");
    await loadRooms();
  } catch (e) {
    toast(e.message, "error");
    if (card) { card.style.opacity = ""; card.style.pointerEvents = ""; }
  }
}

// Atualizar um card individualmente após ação
export async function refreshRoom(roomId) {
  try {
    const updated = await api.getRooms();
    _rooms = updated;
    renderGrid();
  } catch (_) {}
}
