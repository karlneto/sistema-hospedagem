#!/usr/bin/env bash
# Instalação offline do Sistema de Hospedagem (Bun + SQLite)
# - Banco novo: migrate + seed.
# - Se data/hospedagem.db já existir: só migrate, seed NÃO roda
#   (seed resetaria a senha de recepcao e criaria quartos/produtos de exemplo).
# - Reaproveitando banco de outra máquina: use migrar-banco-existente.sh
set -e
cd "$(dirname "$0")"
if ! command -v bun >/dev/null; then
  echo "Instalando Bun..."
  curl -fsSL https://bun.sh/install | bash
  export PATH="$HOME/.bun/bin:$PATH"
fi
mkdir -p data/backups
# Decidir ANTES do migrate: ele cria admin se a tabela estiver vazia.
BANCO_EXISTENTE=0
if [ -f data/hospedagem.db ]; then
  USERS="$(bun ferramentas/verificar-banco.js data/hospedagem.db 2>/dev/null | grep -E '^users=' | cut -d= -f2 || true)"
  if [ -n "$USERS" ] && [ "$USERS" != "0" ] && [ "$USERS" != "ausente" ]; then
    BANCO_EXISTENTE=1
  fi
fi
# Sem dependências externas no servidor local: não precisa bun install
bun run migrate
if [ "$BANCO_EXISTENTE" = "1" ]; then
  echo ""
  echo "Banco existente detectado: seed NÃO executado (dados e senhas preservados)."
  echo "Para rodar:  bun src/server/index.js"
  echo "Acesse: http://localhost:3000  (logins são os do banco existente)"
else
  bun run seed
  echo ""
  echo "Instalado. Para rodar:  bun src/server/index.js"
  echo "Acesse: http://localhost:3000"
  echo "Login inicial: admin / admin   (troque a senha no primeiro acesso)"
  echo "Recepção:      recepcao / 123456"
fi
