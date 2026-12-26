// permissions.js — Verificação de permissões (atualizado)
import { queryOne } from "../db.js";

export function isAdmin(user) {
  return user?.is_admin === 1;
}

export function hasPermission(user, permission) {
  const is_admin = isAdmin(user);
  
  // Administrative permissions (Admin only)
  const adminPermissions = [
    'can_manage_rooms', 'can_manage_products', 'can_manage_users', 
    'can_manage_settings', 'can_view_reports', 'can_manage_stock', 'can_view_audit'
  ];
  if (adminPermissions.includes(permission)) return is_admin;
  
  // Operational permissions (Receptionist only)
  const operationalPermissions = [
    'can_open_room', 'can_add_product', 'can_close_room', 'can_cancel_room', 'can_operate_reception'
  ];
  if (operationalPermissions.includes(permission)) return !is_admin;

  return true;
}

export function requirePermission(user, permission) {
  if (!hasPermission(user, permission)) {
    throw { status: 403, message: `Acesso negado para esta ação.` };
  }
}

export function requireAdmin(user) {
  if (!isAdmin(user)) {
    throw { status: 403, message: "Acesso restrito a administradores." };
  }
}

export const requireAdminRole = requireAdmin;

export function getAuthUser(request) {
  const header = request.headers.get("Authorization") || "";
  const token = header.replace("Bearer ", "").trim();
  if (!token) return null;
  const tokenRow = queryOne(
    "SELECT * FROM auth_tokens WHERE token = ? AND invalidated = 0 AND expires_at > datetime('now')",
    [token]
  );
  if (!tokenRow) return null;
  return queryOne("SELECT * FROM users WHERE id = ? AND active = 1", [tokenRow.user_id]);
}

export default { isAdmin, hasPermission, requirePermission, requireAdmin, getAuthUser };
