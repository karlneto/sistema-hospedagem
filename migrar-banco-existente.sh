#!/usr/bin/env bash
# Migração reaproveitando banco existente — SEM seed.
# Uso: bash migrar-banco-existente.sh /caminho/do/hospedagem.db-antigo
# Faz: verifica integridade/contagens -> backup consistente (VACUUM INTO)
#      -> instala em data/hospedagem.db -> migrate (só schema) -> reverifica.
# Se algo falhar ou contagem diminuir: rollback automático para o backup.
set -euo pipefail
cd "$(dirname "$0")"

SRC="${1:-}"
if [ -z "$SRC" ] || [ ! -f "$SRC" ]; then
  echo "ERRO: informe o arquivo do banco existente. Ex.: bash migrar-banco-existente.sh /media/usb/hospedagem.db" >&2
  exit 2
fi
if ! command -v bun >/dev/null; then
  echo "Instalando Bun..."
  curl -fsSL https://bun.sh/install | bash
  export PATH="$HOME/.bun/bin:$PATH"
fi

mkdir -p data/backups
DEST="data/hospedagem.db"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="data/backups/pre-migracao-${STAMP}.db"
ANTES="data/backups/contagens-antes-${STAMP}.txt"
DEPOIS="data/backups/contagens-depois-${STAMP}.txt"

echo "== 1/5 Verificando banco de origem: $SRC"
bun ferramentas/verificar-banco.js "$SRC" | tee "$ANTES"
grep -qx "integrity=ok" "$ANTES" || { echo "ERRO: integrity_check falhou na origem. Nada foi alterado." >&2; exit 1; }

echo "== 2/5 Backup consistente em $BACKUP"
# VACUUM INTO gera cópia íntegra mesmo se a origem estiver em WAL.
SRC="$SRC" BACKUP="$BACKUP" bun -e 'import {Database} from "bun:sqlite"; const db=new Database(process.env.SRC,{readonly:true}); db.prepare("VACUUM INTO ?").run(process.env.BACKUP); db.close();'
command -v sha256sum >/dev/null && sha256sum "$BACKUP" | tee "${BACKUP}.sha256"

if [ -f "$DEST" ]; then
  echo "Banco já existia em $DEST — guardando cópia em data/backups/substituido-${STAMP}.db"
  cp "$DEST" "data/backups/substituido-${STAMP}.db"
fi

rollback() {
  echo "ROLLBACK: restaurando $BACKUP em $DEST" >&2
  rm -f "$DEST" "$DEST-wal" "$DEST-shm"
  cp "$BACKUP" "$DEST"
  echo "Banco restaurado ao estado pré-migração. O sistema antigo continua utilizável com este arquivo." >&2
}

echo "== 3/5 Instalando cópia em $DEST (origem não é tocada)"
rm -f "$DEST" "$DEST-wal" "$DEST-shm"
cp "$BACKUP" "$DEST"

echo "== 4/5 Aplicando schema/migrações (migrate, SEM seed)"
if ! bun run migrate; then
  rollback
  exit 1
fi

echo "== 5/5 Reverificando integridade e contagens"
bun ferramentas/verificar-banco.js "$DEST" | tee "$DEPOIS"
if ! grep -qx "integrity=ok" "$DEPOIS"; then
  echo "ERRO: integrity_check falhou depois da migração." >&2
  rollback
  exit 1
fi
# Nenhuma tabela que existia antes pode perder linhas.
FALHOU=0
while IFS='=' read -r tabela antes; do
  case "$tabela" in integrity|fk_violations) continue;; esac
  [ "$antes" = "ausente" ] && continue
  depois="$(grep -E "^${tabela}=" "$DEPOIS" | cut -d= -f2)"
  if [ -z "$depois" ] || [ "$depois" = "ausente" ] || [ "$depois" -lt "$antes" ]; then
    echo "ERRO: tabela $tabela tinha $antes linhas e ficou com ${depois:-?}." >&2
    FALHOU=1
  fi
done < "$ANTES"
if [ "$FALHOU" = "1" ]; then
  rollback
  exit 1
fi

echo ""
echo "Migração OK. Dados preservados (contagens em $ANTES e $DEPOIS)."
echo "Backup pré-migração: $BACKUP"
echo "Senhas e cadastros são os do banco existente — seed NÃO foi rodado."
echo "Para rodar:  bun src/server/index.js   ->  http://localhost:3000"
