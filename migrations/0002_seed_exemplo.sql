-- Seed fictício de demonstração. Senhas iniciais: admin/admin e recepcao/123456 — troque no primeiro acesso.
INSERT OR IGNORE INTO units (id, slug, name, fantasy_name) VALUES (1,'unidade1','Unidade Exemplo 1','Unidade Exemplo 1'),(2,'unidade2','Unidade Exemplo 2','Unidade Exemplo 2'),(3,'unidade3','Unidade Exemplo 3','Unidade Exemplo 3');
INSERT OR IGNORE INTO users (id, unit_id, name, username, password_hash, role, active, is_admin, must_change_password) VALUES (1,NULL,'Administrador','admin','sha256$troque-este-salt$6469cc762a29d7db61ad6798dc725876315f01fa0663b0ca7d1c1410a81707dd','superadmin',1,1,1),(2,1,'Recepção','recepcao','sha256$troque-este-salt$9555b2f646f946a1c91b90bdb5104afb84c686a5155b4c81cbdca8e6429db3fd','receptionist',1,0,1);
INSERT OR IGNORE INTO room_types (id, unit_id, name, base_price, overnight_price) VALUES (1,1,'Padrão',25,70),(2,1,'Luxo',60,150);
INSERT OR IGNORE INTO rooms (id, unit_id, room_type_id, number, name, status, active) VALUES (1,1,1,'101','Quarto 101','available',1),(2,1,2,'102','Quarto 102','available',1);
INSERT OR IGNORE INTO payment_methods (id, unit_id, name, type, active) VALUES (1,1,'Dinheiro','cash',1),(2,1,'Pix','pix',1),(3,1,'Cartão','card',1);
INSERT OR IGNORE INTO maids (id, unit_id, name, active) VALUES (1,1,'Camareira Exemplo',1);
