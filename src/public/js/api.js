// api.js — Wrapper de fetch para a API local
const BASE = "";

function getToken() {
  return localStorage.getItem("auth_token") || "";
}

async function request(method, path, body = null) {
  const opts = {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${getToken()}`,
    },
  };
  if (body !== null) opts.body = JSON.stringify(body);

  const res = await fetch(BASE + path, opts);
  if (res.status === 401) {
    localStorage.removeItem("auth_token");
    localStorage.removeItem("auth_user");
    window.dispatchEvent(new CustomEvent("auth:expired"));
    throw new Error("Sessão expirada. Faça login novamente.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro HTTP ${res.status}`);
  return data;
}

export const api = {
  request,
  get:    (path)         => request("GET",    path),
  post:   (path, body)   => request("POST",   path, body),
  put:    (path, body)   => request("PUT",    path, body),
  delete: (path)         => request("DELETE", path),

  // Auth
  login: (username, password) => request("POST", "/api/login", { username, password }),
  logout: () => request("POST", "/api/logout"),
  me: () => request("GET", "/api/me"),

  // Rooms
  getRooms: ()           => request("GET", "/api/rooms"),
  getRoomCurrent: (id)   => request("GET", `/api/rooms/${id}/current`),
  openRoom: (id)         => request("POST", `/api/rooms/${id}/open`),
  markCleaning: (id)     => request("POST", `/api/rooms/${id}/mark-cleaning`),
  markAvailable: (id)    => request("POST", `/api/rooms/${id}/mark-available`),
  markMaintenance: (id)  => request("POST", `/api/rooms/${id}/mark-maintenance`),
  createRoom: (data)     => request("POST", "/api/rooms", data),
  updateRoom: (id, data) => request("PUT", `/api/rooms/${id}`, data),
  getRoomTypes: ()       => request("GET", "/api/rooms/types"),

  // Occupations
  getOccupation: (id)    => request("GET", `/api/occupations/${id}`),
  calculate: (id, forceMin = false) => request("GET", `/api/occupations/${id}/calculate${forceMin ? '?forceMinCharge=true' : ''}`),
  addProduct: (id, data) => request("POST", `/api/occupations/${id}/add-product`, data),
  removeProduct: (id, data) => request("POST", `/api/occupations/${id}/remove-product`, data),
  applyOvernight: (id)   => request("POST", `/api/occupations/${id}/apply-overnight`),
  removeOvernight: (id)  => request("POST", `/api/occupations/${id}/remove-overnight`),
  payment: (id, data)    => request("POST", `/api/occupations/${id}/payment`, data),
  finalizeOccupation: (id, data) => request("POST", `/api/occupations/${id}/finalize`, data),
  cancelOccupation: (id, data)   => request("POST", `/api/occupations/${id}/cancel`, data),
  transferRoom: (id, data) => request("POST", `/api/occupations/${id}/transfer-room`, data),

  // Products
  getProducts: ()            => request("GET", "/api/products"),
  getAllProducts: ()          => request("GET", "/api/products/all"),
  getCategories: ()          => request("GET", "/api/products/categories"),
  createProduct: (data)      => request("POST", "/api/products", data),
  updateProduct: (id, data)  => request("PUT", `/api/products/${id}`, data),
  stockAdjustment: (id, data) => request("POST", `/api/products/${id}/stock-adjustment`, data),
  stockHistory: (id)         => request("GET", `/api/products/${id}/stock-history`),

  // Users
  getUsers: ()               => request("GET", "/api/users"),
  createUser: (data)         => request("POST", "/api/users", data),
  updateUser: (id, data)     => request("PUT", `/api/users/${id}`, data),

  // Settings
  getSettings: ()            => request("GET", "/api/settings"),
  updateSettings: (data)     => request("PUT", "/api/settings", data),
  getRoomTypes: ()           => request("GET", "/api/settings/room-types"),
  createRoomType: (data)     => request("POST", "/api/settings/room-types", data),
  updateRoomType: (id, data) => request("PUT", `/api/settings/room-types/${id}`, data),
  getPaymentMethods: ()      => request("GET", "/api/settings/payment-methods"),

  // Reports
  getCurrentSession: ()      => request("GET", "/api/reports/current-session"),
  getSession: (id)           => request("GET", `/api/reports/session/${id}`),
  getSessions: ()            => request("GET", "/api/reports/sessions"),
  getSalesReport: (from, to) => request("GET", `/api/reports/sales?from=${from}&to=${to}`),
  getProductsReport: (from, to) => request("GET", `/api/reports/products?from=${from}&to=${to}`),
  getAuditLog: (from, to)   => request("GET", `/api/reports/audit?from=${from}&to=${to}`),
  getStockReport: ()         => request("GET", "/api/reports/stock"),

  // Print
  previewOccupation: (id)    => request("GET", `/api/print/preview/occupation/${id}`),
  printOccupation: (id)      => request("POST", `/api/print/occupation/${id}`),
  previewSession: (id)       => request("GET", `/api/print/preview/session/${id}`),
  printSession: (id)         => request("POST", `/api/print/session/${id}`),
  previewHistory: (id)       => request("GET", `/api/print/preview/history/${id}`),
  printHistory: (id)         => request("POST", `/api/print/history/${id}`),
  testPrinter: ()            => request("POST", "/api/print/test"),

  // Session/Cash
  openSession: (data)        => request("POST", "/api/sessions/open", data),
  closeSession: (data)       => request("POST", "/api/sessions/close", data),
  getDailyReport: (date)     => request("GET", `/api/reports/daily?date=${date || ""}`),
  exportBackup: ()           => request("POST", "/api/backup/export"),
  
  // Settings
  getSettings: ()            => request("GET", "/api/settings"),

  // Historico
  getHistory: (limit = 50)   => request("GET", `/api/history/occupations?limit=${limit}`),
  getHistoryDetails: (id)    => request("GET", `/api/history/occupations/${id}`),

  // Camareiras
  getMaids: ()               => request("GET", "/api/maids"),
  getActiveMaids: ()         => request("GET", "/api/maids/active"),
  createMaid: (data)         => request("POST", "/api/maids", data),
  updateMaid: (id, data)     => request("PUT", `/api/maids/${id}`, data),
  deleteMaid: (id)           => request("DELETE", `/api/maids/${id}`),

  // Relatórios Avançados
  getDetailedReport: (from, to) => request("GET", `/api/reports/detailed?from=${from}&to=${to}`),
  printDetailedReport: (data, preview = false) => request("POST", "/api/print/detailed-report", { data, preview }),
};

window.api = api;
