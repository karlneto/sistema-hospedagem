# Sistema de Hospedagem

Sistema de gestão para motéis/hotéis de curta permanência, multi-unidade e
offline-first: painel de quartos em tempo real, entrada/check-out com
tarifa por período e pernoite, produtos e estoque, caixa por turno,
camareiras, relatórios, impressão térmica ESC/POS e sincronização.

## Duas versões no mesmo repositório

- **Online** (`web/` + `worker/`): React + Vite no front, Cloudflare
  Workers + D1 + Durable Object (SQLite) no back, PWA instalável e
  funcionamento offline com fila de sincronização.
- **Local/offline** (`src/`): servidor Bun + SQLite embutido, interface
  web local, sem dependências externas. Instalação com `bash instalar.sh`.

## Começando (local)

Requer [Bun](https://bun.sh). Depois:

```bash
bash instalar.sh
bun src/server/index.js
```

Acesse http://localhost:3000 — usuários iniciais de demonstração
`admin/admin` e `recepcao/123456`. **Troque as senhas no primeiro acesso.**

## Começando (online / Cloudflare)

1. Copie `wrangler.toml.example` para `wrangler.toml` e preencha com o
   seu banco D1.
2. Aplique `migrations/0001_schema.sql` e, se quiser dados de exemplo,
   `migrations/0002_seed_exemplo.sql`.
3. Troque o salt de senha (`troque-este-salt`) por um valor próprio antes
   de criar usuários reais.
4. `npm install && npm run build && npx wrangler deploy`.

## Segurança

- Nenhum dado real acompanha este repositório: o seed é fictício.
- Banco de dados, `.env` e `wrangler.toml` estão no `.gitignore`.
- Senhas são guardadas com hash; nunca versione um banco em uso.
