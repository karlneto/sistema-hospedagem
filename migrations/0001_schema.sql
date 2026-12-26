-- ============================================================================
-- MIGRATION 0001: SCHEMA MULTI-EMPRESA (3 UNIDADES + MASTER ADMIN) - D1
-- ============================================================================

PRAGMA foreign_keys = OFF;

-- 1. Unidades / Empresas (Multi-Tenant)
CREATE TABLE IF NOT EXISTS units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  fantasy_name TEXT,
  cnpj TEXT DEFAULT '',
  address TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 2. Usuários
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER REFERENCES units(id), -- NULL = Acesso global / todas as unidades
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  legacy_hash TEXT,
  role TEXT NOT NULL DEFAULT 'receptionist',
  active INTEGER NOT NULL DEFAULT 1,
  is_admin INTEGER NOT NULL DEFAULT 0,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT,
  remote_id TEXT,
  sync_status TEXT NOT NULL DEFAULT 'synced',
  version INTEGER NOT NULL DEFAULT 1,
  last_synced_at TEXT
);

-- 3. Permissões de Usuário
CREATE TABLE IF NOT EXISTS user_permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
  can_manage_rooms INTEGER NOT NULL DEFAULT 0,
  can_manage_products INTEGER NOT NULL DEFAULT 0,
  can_manage_users INTEGER NOT NULL DEFAULT 0,
  can_manage_settings INTEGER NOT NULL DEFAULT 0,
  can_cancel_after_grace INTEGER NOT NULL DEFAULT 0,
  can_apply_discount INTEGER NOT NULL DEFAULT 0,
  can_view_reports INTEGER NOT NULL DEFAULT 0,
  can_close_cash INTEGER NOT NULL DEFAULT 1,
  can_manage_stock INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 4. Camareiras
CREATE TABLE IF NOT EXISTS maids (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- 5. Sessões de Caixa (Turnos)
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  maid_id INTEGER REFERENCES maids(id),
  opened_at TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at TEXT,
  opening_amount REAL NOT NULL DEFAULT 0,
  closing_amount REAL,
  counted_amount REAL,
  status TEXT NOT NULL DEFAULT 'open',
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  remote_id TEXT,
  sync_status TEXT NOT NULL DEFAULT 'synced',
  version INTEGER NOT NULL DEFAULT 1,
  last_synced_at TEXT
);

-- 6. Tipos de Quarto (Tarifas Base)
CREATE TABLE IF NOT EXISTS room_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  name TEXT NOT NULL,
  base_price REAL NOT NULL DEFAULT 0,
  overnight_price REAL NOT NULL DEFAULT 0,
  surcharge_price REAL NOT NULL DEFAULT 0,
  grace_minutes INTEGER NOT NULL DEFAULT 10,
  surcharge_after_minutes INTEGER NOT NULL DEFAULT 60,
  surcharge_interval_minutes INTEGER NOT NULL DEFAULT 60,
  overnight_duration_minutes INTEGER NOT NULL DEFAULT 720,
  active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT,
  remote_id TEXT,
  sync_status TEXT NOT NULL DEFAULT 'synced',
  version INTEGER NOT NULL DEFAULT 1,
  last_synced_at TEXT
);

-- 7. Quartos
CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  number TEXT NOT NULL,
  name TEXT,
  room_type_id INTEGER REFERENCES room_types(id),
  status TEXT NOT NULL DEFAULT 'available',
  base_price REAL,
  overnight_price REAL,
  surcharge_price REAL,
  grace_minutes INTEGER,
  surcharge_after_minutes INTEGER,
  surcharge_interval_minutes INTEGER,
  overnight_duration_minutes INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT,
  remote_id TEXT,
  sync_status TEXT NOT NULL DEFAULT 'synced',
  version INTEGER NOT NULL DEFAULT 1,
  last_synced_at TEXT,
  UNIQUE(unit_id, number)
);

-- 8. Histórico de Status de Quartos
CREATE TABLE IF NOT EXISTS room_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  room_id INTEGER NOT NULL REFERENCES rooms(id),
  previous_status TEXT,
  new_status TEXT NOT NULL,
  changed_by INTEGER REFERENCES users(id),
  changed_at TEXT NOT NULL DEFAULT (datetime('now')),
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 9. Ocupações (Hospedagens)
CREATE TABLE IF NOT EXISTS occupations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  room_id INTEGER NOT NULL REFERENCES rooms(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  overnight_applied INTEGER NOT NULL DEFAULT 0,
  overnight_applied_at TEXT,
  overnight_applied_by INTEGER REFERENCES users(id),
  canceled_at TEXT,
  canceled_by INTEGER REFERENCES users(id),
  cancel_reason TEXT,
  tariff_snapshot_json TEXT,
  total_amount_snapshot REAL,
  history_snapshot_json TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT,
  remote_id TEXT,
  sync_status TEXT NOT NULL DEFAULT 'synced',
  version INTEGER NOT NULL DEFAULT 1,
  last_synced_at TEXT
);

-- 10. Eventos de Ocupação
CREATE TABLE IF NOT EXISTS occupation_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  occupation_id INTEGER NOT NULL REFERENCES occupations(id),
  event_type TEXT NOT NULL,
  description TEXT,
  amount REAL,
  metadata_json TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 11. Categorias de Produtos
CREATE TABLE IF NOT EXISTS product_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 12. Produtos / Estoque
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  name TEXT NOT NULL,
  category_id INTEGER REFERENCES product_categories(id),
  sku TEXT,
  sale_price REAL NOT NULL DEFAULT 0,
  cost_price REAL NOT NULL DEFAULT 0,
  stock_qty REAL NOT NULL DEFAULT 0,
  min_stock REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'un',
  active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT,
  remote_id TEXT,
  sync_status TEXT NOT NULL DEFAULT 'synced',
  version INTEGER NOT NULL DEFAULT 1,
  last_synced_at TEXT
);

-- 13. Movimentações de Estoque
CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  type TEXT NOT NULL,
  quantity REAL NOT NULL,
  previous_qty REAL NOT NULL DEFAULT 0,
  new_qty REAL NOT NULL DEFAULT 0,
  reason TEXT,
  occupation_id INTEGER REFERENCES occupations(id),
  occupation_product_id INTEGER,
  user_id INTEGER REFERENCES users(id),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  remote_id TEXT,
  sync_status TEXT NOT NULL DEFAULT 'synced'
);

-- 14. Produtos Consumidos nas Ocupações
CREATE TABLE IF NOT EXISTS occupation_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  occupation_id INTEGER NOT NULL REFERENCES occupations(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity REAL NOT NULL DEFAULT 1,
  unit_price REAL NOT NULL DEFAULT 0,
  unit_cost REAL NOT NULL DEFAULT 0,
  total_price REAL NOT NULL DEFAULT 0,
  added_by INTEGER REFERENCES users(id),
  canceled_at TEXT,
  canceled_by INTEGER REFERENCES users(id),
  cancel_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  remote_id TEXT,
  sync_status TEXT NOT NULL DEFAULT 'synced'
);

-- 15. Formas de Pagamento
CREATE TABLE IF NOT EXISTS payment_methods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'other',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 16. Pagamentos
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  occupation_id INTEGER NOT NULL REFERENCES occupations(id),
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  method_id INTEGER NOT NULL REFERENCES payment_methods(id),
  amount REAL NOT NULL DEFAULT 0,
  received_amount REAL NOT NULL DEFAULT 0,
  change_amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'paid',
  notes TEXT,
  paid_at TEXT NOT NULL DEFAULT (datetime('now')),
  canceled_at TEXT,
  canceled_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  remote_id TEXT,
  sync_status TEXT NOT NULL DEFAULT 'synced',
  version INTEGER NOT NULL DEFAULT 1,
  last_synced_at TEXT
);

-- 17. Configurações por Unidade
CREATE TABLE IF NOT EXISTS settings (
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  key TEXT NOT NULL,
  value TEXT,
  type TEXT NOT NULL DEFAULT 'text',
  description TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (unit_id, key)
);

-- 18. Logs de Auditoria
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  timestamp TEXT NOT NULL DEFAULT (datetime('now')),
  user_id INTEGER REFERENCES users(id),
  session_id INTEGER REFERENCES sessions(id),
  action_type TEXT NOT NULL,
  entity_type TEXT,
  entity_id INTEGER,
  room_id INTEGER REFERENCES rooms(id),
  occupation_id INTEGER REFERENCES occupations(id),
  amount REAL,
  description TEXT,
  before_json TEXT,
  after_json TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  remote_id TEXT,
  sync_status TEXT NOT NULL DEFAULT 'synced'
);

-- 19. Jobs de Impressão
CREATE TABLE IF NOT EXISTS print_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1 REFERENCES units(id),
  type TEXT NOT NULL,
  entity_id INTEGER,
  text_content TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  printer_name TEXT,
  error_message TEXT,
  printed_by INTEGER REFERENCES users(id),
  printed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 20. Tokens de Autenticação
CREATE TABLE IF NOT EXISTS auth_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  unit_id INTEGER DEFAULT 1,
  token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  invalidated INTEGER NOT NULL DEFAULT 0
);

-- 21. Backups
CREATE TABLE IF NOT EXISTS backups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL DEFAULT 1,
  filename TEXT NOT NULL,
  path TEXT,
  size_bytes INTEGER,
  status TEXT NOT NULL DEFAULT 'completed',
  notes TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Índices de Performance Multi-Tenant
CREATE INDEX IF NOT EXISTS idx_rooms_unit_status ON rooms(unit_id, status, active);
CREATE INDEX IF NOT EXISTS idx_sessions_unit_status ON sessions(unit_id, status);
CREATE INDEX IF NOT EXISTS idx_occupations_unit_status ON occupations(unit_id, status);
CREATE INDEX IF NOT EXISTS idx_occupations_unit_started ON occupations(unit_id, started_at);
CREATE INDEX IF NOT EXISTS idx_occupations_session ON occupations(session_id);
CREATE INDEX IF NOT EXISTS idx_occupation_products_occ ON occupation_products(occupation_id);
CREATE INDEX IF NOT EXISTS idx_payments_unit_paid ON payments(unit_id, paid_at);
CREATE INDEX IF NOT EXISTS idx_payments_occ ON payments(occupation_id);
CREATE INDEX IF NOT EXISTS idx_payments_session ON payments(session_id);
CREATE INDEX IF NOT EXISTS idx_products_unit_cat ON products(unit_id, category_id, active);
CREATE INDEX IF NOT EXISTS idx_stock_movements_unit_prod ON stock_movements(unit_id, product_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_unit_ts ON audit_logs(unit_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_token ON auth_tokens(token, invalidated);
