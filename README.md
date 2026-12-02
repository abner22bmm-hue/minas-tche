# Minas Tchê — Central Operacional IA (ROV Soluções Inteligentes)

Projeto completo em 3 frentes para a pizzaria e rodízio **Minas Tchê** (Uberlândia - MG), desenvolvido pela **ROV Soluções Inteligentes**.

> **Regras operacionais fundamentais:** operação de **retirada no balcão (0% delivery)**, pagamento presencial **somente na maquininha Stone na retirada**, integração com o sistema **Yunes isolada atrás de adapter**, e governança humana estrita (na Fase 2, **o agente sugere compras, nunca compra sozinho**). Todos os dados dependentes do cliente estão marcados com `[PREENCHER]` ou `[CONFIRMAR]`.

---

## Estrutura do Repositório (e Branches por Frente)

| Frente | Branch | Localização | Escopo |
| :--- | :--- | :--- | :--- |
| **Frente 1 — Dashboard de Demonstração** | `dashboard` | Raiz (`src/`, `vercel.json`, `package.json`) | Painel executivo Next.js 16 + Tailwind v4 com 7 abas interativas, pronto para deploy na Vercel |
| **Frente 2 — Agente de WhatsApp (Fase 1)** | `agent` | [`agent/`](./agent/README.md) | Arquitetura Meta Cloud API (coexistência + ROV Tech Provider), `YunesAdapter`, fluxos receptivo/repasse/ativo/interno e suíte Vitest (20 testes, incluindo pico de 300 conversas) |
| **Frente 3 — Estoque (Fase 2 — Desenho)** | `docs/estoque` | [`docs/estoque.md`](./docs/estoque.md) e [`docs/schema/`](./docs/schema/) | Especificação completa, DDL PostgreSQL (`estoque.sql`), JSON Schema Draft 2020-12 e exemplos de fichas técnicas |

### Documentos de Controle e Próximos Passos
- [`MATERIAL-PENDENTE.md`](./MATERIAL-PENDENTE.md) — Lista priorizada do que pedir para Geison, Lucas e Taliene (começando por acesso/documentação da Yunes).
- [`STATUS.md`](./STATUS.md) — Status detalhado (`feito`, `mock` ou `bloqueado` com motivo) de cada item do briefing + guia para trocar os mocks por integrações reais.

---

## Como Executar Localmente

### Dashboard (Next.js)
```bash
npm install
npm run dev       # desenvolvimento em http://localhost:3000
npm run lint      # ESLint
npm run build     # build de produção (pronto para Vercel)
```

### Agente de WhatsApp (Fase 1 + Testes)
```bash
cd agent
npm install
npm run typecheck
npm run build
npm test          # roda os 20 testes (pico de sexta ~300, erros, ambíguo, irritado, outbound/interno)
```

---

## Deploy na Vercel (Dashboard)

O aplicativo Next.js está configurado na raiz do repositório com `vercel.json` (`{ "framework": "nextjs" }`). Basta importar o repositório `abner22bmm-hue/minas-tche` na Vercel (sem precisar alterar Root Directory) e clicar em **Deploy**.
