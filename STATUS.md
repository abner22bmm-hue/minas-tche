# STATUS.md — Projeto Minas Tchê (ROV Soluções Inteligentes)

**Última atualização:** 2026-12-02  
**Repositório:** `abner22bmm-hue/minas-tche`  
**Branches entregues:** `dashboard` · `agent` · `docs/estoque` · integradas via `--no-ff` em `main`

---

## 1. Matriz de Status por Item do Briefing

Legenda oficial: **`feito`** (implementado, revisado e validado) · **`mock`** (estrutura pronta operando com dados/adapters simulados `[PREENCHER]`) · **`bloqueado`** (aguardando credencial, acesso externo ou confirmação fora deste ambiente, com motivo explícito).

### Frente 1 — Dashboard de Demonstração (`branch: dashboard`, raiz do repo)

| Item do Briefing | Status | Detalhes / Observações |
| :--- | :---: | :--- |
| Next.js + Tailwind, visual premium com cores fortes | **feito** | Next.js 16.5.0 + Tailwind v4 + TypeScript + Recharts + Lucide; paleta forno a lenha (carvão `#171311`, brasa `#C81E1E`, âmbar `#D97706`, manjericão `#15803D`), fontes `Bricolage_Grotesque`, `Plus_Jakarta_Sans` e `JetBrains_Mono` (`tabular-nums`). `npm run lint` e `npm run build` com 0 erros. |
| Pronto para deploy na Vercel | **feito** | App Next.js na raiz do repositório com `vercel.json` (`{ "framework": "nextjs" }`) e build estático validado (`○ /`, `○ /_not-found`, `○ /icon.svg`). |
| Link de preview público na Vercel | **bloqueado** | **Motivo:** este ambiente de execução não possui CLI/token da Vercel (`VERCEL_TOKEN`) nem integração GitHub↔Vercel instalada no repositório (`deployments: []`). **Mitigação entregue:** repositório pronto para deploy em 1 clique na Vercel (`https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fabner22bmm-hue%2Fminas-tche`) + servidor Next.js em produção ativo na VM em `http://localhost:3000` (validado HTTP 200). |
| Aba 1 — Visão geral ("o cérebro") [capricho extra] | **feito** + **mock** | Comparativo executivo Antes (4h) vs Agora (18s), KPIs do dia (pedidos, faturamento, % IA, tempo de resposta), gráfico horário (17h–23h com pico de sexta 19h–21h30), Central de Alertas com navegação rápida e Pulso da Operação ao vivo. Dados simulados marcados com `[PREENCHER]`. |
| Aba 2 — Inbound | **feito** + **mock** | Volume (~304 sexta), tempo de resposta, conversão, ticket médio (~R$ 91), comparativo horário Sexta vs média Ter–Qui, funil completo até retirada/Stone e mix de pedidos `[PREENCHER]`. |
| Aba 3 — Pedidos (fila pra cozinha, só retirada + Stone) | **feito** + **mock** | Quadro interativo (`Na Fila` → `No Forno` → `Pronto p/ Retirada` → `Retirado & Pago Stone`), avanço de status ao vivo e simulador de novo pedido WhatsApp via `YunesAdapter`. Regra `0% delivery` explícita. |
| Aba 4 — Outbound | **feito** + **mock** | Dividido entre (A) recorrentes que não pediram no dia de costume e (B) promoções exclusivas para base própria, métricas de opt-out 100% respeitado e prévia das mensagens éticas. |
| Aba 5 — Repasses pra humano | **feito** + **mock** | Destaque de coexistência no mesmo número, gráfico de queda semana a semana (31,5% → 13,6%), motivos estruturados e simulação de resolução/aprendizado. |
| Aba 6 — Estoque e Compras (selo "Fase 2") [capricho extra] | **feito** + **mock** | Selo `FASE 2 — PROJEÇÃO & GOVERNANÇA`, regra "agente SUGERE, nunca compra", consumo por ficha técnica + `[CONFIRMAR]` rodízio na Yunes, radar FEFO de vencimento e aprovação interativa como Geison/Lucas com ajuste de quantidade e recálculo ao vivo. |
| Aba 7 — Evolução do agente [capricho extra] | **feito** + **mock** | Linha do tempo interativa (Fases 0 a 3), impacto na rotina de Geison/Lucas/Taliene, comparativo Antes vs Fase 1 vs Fase 2 e simulador mensal de impacto financeiro `[PREENCHER]`. |
| Status "Integração Yunes" e "Integração Stone" | **mock** | Sempre visíveis na barra superior com drawers interativos (`src/components/IntegrationDrawers.tsx`), ping simulado no `yunesMockAdapter` e checklist explícito `[PREENCHER]`/`[CONFIRMAR]`. |

### Frente 2 — Agente de WhatsApp Fase 1 (`branch: agent`, pasta `/agent`)

| Item do Briefing | Status | Detalhes / Observações |
| :--- | :---: | :--- |
| Arquitetura API Oficial Meta + Coexistência (ROV Tech Provider) | **feito** + **mock** | Contratos `messages` e `smb_message_echoes`, validação GET (`hub.verify_token`), HMAC-SHA256 (`X-Hub-Signature-256`), `CoexistenceManager` (`AI_ACTIVE` / `HUMAN_HANDOFF` / `HUMAN_ECHO_PAUSED`) e `MockMetaWhatsAppClient` isolado em memória (zero envio externo). |
| Receptivo (cardápio, variações, obs., adicionais, retirada, Stone) | **feito** + **mock** | Fluxo completo em `agent/src/flows/inbound.ts`: recusa educada de delivery, aviso obrigatório de pagamento só na Stone na retirada (nunca Pix/link), montagem inteira/meio-a-meio/bordas/adicionais/obs./bebidas, horário de retirada e confirmação explícita antes do envio. Cardápio e preços simulados `[PREENCHER]`. |
| Envio formatado para Yunes via adapter isolado | **mock** | Interface `YunesAdapter` (`agent/src/adapters/yunes/types.ts`) + `MockYunesAdapter` com idempotência por `clientOrderId`, validação estrita de payload, geração de código `MT-XXXX`, simulação de falhas e retry. API real **bloqueada** até recebimento da documentação Yunes (ver `MATERIAL-PENDENTE.md` P0). |
| Repasse pra humano no mesmo número com registro de motivo | **feito** | `agent/src/flows/handoff.ts`: detecta `COMPLAINT`, `OUT_OF_MENU`, `ORDER_ISSUE` e `REQUESTED_HUMAN`, pausa a IA no mesmo número, responde com empatia e registra motivo + contexto no `InMemoryHandoffRepository`. |
| Ativo ético (recorrente + promoções só base própria + opt-out) | **feito** + **mock** | `agent/src/flows/outbound.ts`: recorrente que não pediu no dia de costume, bloqueio de não-clientes, opt-out respeitado permanentemente (`PARAR`/`SAIR`), cooldown e validador anti-manipulação (`validateOutboundCopy`). Envio real via Meta **mock** (sem disparos externos). |
| Canal interno (tom Geison vs Lucas, resumo diário, aprovação humana) | **feito** + **mock** | `agent/src/flows/internal.ts`: tom executivo para Geison e operacional para Lucas, alertas de falta de info, resumo diário e trava de governança (`PENDING_APPROVAL` nunca aplica mudança sem `approveSuggestion(id, 'geison' | 'lucas')`). Telefones marcados com `[PREENCHER]`. |
| Suíte de testes rigorosa (pico sexta ~300, erro, ambíguo, irritado) | **feito** | **5 arquivos, 20 testes passando (0 falhas)** via Vitest: `friday-peak.test.ts` (300 conversas em lotes concorrentes, isolamento total, ticket ~R$ 90), `order-errors.test.ts`, `ambiguous-order.test.ts`, `angry-customer.test.ts` e `outbound-and-internal.test.ts`. |

### Frente 3 — Estoque Fase 2 (`branch: docs/estoque`, pasta `/docs`)

| Item do Briefing | Status | Detalhes / Observações |
| :--- | :---: | :--- |
| `/docs/estoque.md` (ficha técnica → consumo, rodízio `[CONFIRMAR]`, FEFO, previsão só quando necessária, governança) | **feito** | Especificação completa com modelo de pizza inteira/meio-a-meio (`0.5 + 0.5`), bebidas 1:1, embalagens `COUNTER_PICKUP_ONLY`, Cenário A e Plano B para o rodízio (`[CONFIRMAR]`), FEFO, regra anti-excesso e 3 diagramas Mermaid. |
| Schema estruturado (`/docs/schema/`) | **feito** | `docs/schema/estoque.sql` (PostgreSQL com 12 tabelas, 3 views, triggers append-only e FK composta + trigger impedindo ordem sem aprovação de `geison`/`lucas`), `docs/schema/estoque.schema.json` (Draft 2020-12 validado) e `docs/schema/ficha-tecnica.example.json` (todos os exemplos marcados `[PREENCHER]`/`[CONFIRMAR]`). |

### Entregáveis Finais e Governança

| Item do Briefing | Status | Detalhes / Observações |
| :--- | :---: | :--- |
| `MATERIAL-PENDENTE.md` priorizado (Yunes primeiro) | **feito** | Criado na raiz com P0 (Yunes + confirmação do rodízio), P1 (Fase 1 WhatsApp/cardápio/Meta/Stone) e P2 (Fase 2 fichas técnicas/fornecedores/alçadas), incluindo resumo por responsável. |
| `STATUS.md` completo (feito/mock/bloqueado + guia de troca) | **feito** | Este documento. |
| Conexões em produção / envio real de mensagens | **bloqueado** *(intencional)* | Proibido pelo briefing nesta etapa (modo demonstração e arquitetura; zero disparos reais). |

---

## 2. Decisões Autônomas Registradas pelo Orquestrador

1. **Dashboard Next.js na raiz do repositório (mantendo `/agent` e `/docs` isolados):** optou-se por colocar o Next.js na raiz (excluindo `agent/`, `docs/` e `.claude/` no `tsconfig.json`) para que o deploy na Vercel funcione de forma instantânea sem exigir configuração manual de Root Directory.
2. **Branches separadas + integração em `main`:** cada frente foi desenvolvida e revisada em seu worktree e branch dedicada (`dashboard`, `agent`, `docs/estoque`), todas publicadas em `origin`, e integradas via `git merge --no-ff` em `main` para preservar o histórico por frente e entregar um repositório único pronto para build e deploy.
3. **Seleção de modelo dos subagentes:** como o seletor de subagentes deste ambiente não expõe o identificador literal "Gemini 4 Hydrogen" (apenas `inherit`, `pro`, `flash` e `flash_lite`), os 3 subagentes foram despachados com o perfil **`pro`** (maior capacidade disponível), conforme transparência alinhada previamente.
4. **Preview na Vercel vs Preview Local:** sem `VERCEL_TOKEN` nem app Vercel conectado ao GitHub neste ambiente, o deploy público na Vercel foi registrado honestamente como **`bloqueado`**, entregando o app 100% validado (`npm run build` + `vercel.json`), o link de importação 1-clique na Vercel e um preview local ativo na VM (`http://localhost:3000`).

---

## 3. O Que É Mock e Como Trocar para Produção

| Área | Arquivo(s) Mock Atual(is) | Como Trocar Quando Chegar o Material Real |
| :--- | :--- | :--- |
| **Integração Yunes (Agente)** | `agent/src/adapters/yunes/mock-yunes-adapter.ts` | Criar `LiveYunesAdapter` implementando a interface `YunesAdapter` (`agent/src/adapters/yunes/types.ts`: `submitPickupOrder`, `getOrderStatus`, `healthCheck`, `getCatalogSnapshot`), configurar `YUNES_API_BASE_URL`, `YUNES_API_TOKEN` e `YUNES_STORE_ID` via variáveis de ambiente e injetar no construtor de `WhatsAppAgentOrchestrator`. |
| **Integração Yunes (Dashboard)** | `src/lib/adapters/yunes.ts` | Substituir `yunesMockAdapter` por chamadas a uma Route Handler Next.js (`src/app/api/yunes/*`) que converse server-side com o `LiveYunesAdapter` ou serviço backend do agente (nunca expor tokens Yunes no browser). |
| **Meta Cloud API (WhatsApp)** | `agent/src/meta/client.ts` (`MockMetaWhatsAppClient`) | Criar `LiveMetaWhatsAppClient` implementando `MetaWhatsAppClient` apontando para `https://graph.facebook.com/v22.0/${phoneNumberId}/messages` com o token de Tech Provider da ROV. Expor um endpoint HTTPS de webhook que delegue GET para `verifyWebhookChallenge` e POST para `verifyWebhookSignature` + `orchestrator.handleWebhookPayload`. |
| **Cardápio, Preços e Config da Casa** | `agent/src/config/catalog.ts`, `agent/src/config/restaurant.ts` | Substituir todos os blocos `[PREENCHER]` pelos sabores, preços, regra de meio-a-meio, endereço em Uberlândia, horários, bandeiras Stone e telefones reais de Geison/Lucas/Taliene (ou carregar dinamicamente via `yunesAdapter.getCatalogSnapshot()`). |
| **Dados do Dashboard** | `src/data/minasTcheData.ts` | Conectar os indicadores das 7 abas a endpoints reais (PostgreSQL do agente + views `v_current_stock_by_ingredient`, `v_expiring_lots` e `v_pending_purchase_suggestions` de `docs/schema/estoque.sql`), mantendo a camada de tipos em `src/types/dashboard.ts`. |
| **Repositórios em Memória (Agente)** | `agent/src/domain/repositories.ts` | Substituir `InMemorySessionRepository`, `InMemoryCustomerRepository`, `InMemoryHandoffRepository` e `InMemoryGovernanceRepository` por implementações PostgreSQL/Redis preservando as mesmas interfaces. |
| **Banco de Estoque (Fase 2)** | `docs/schema/estoque.sql`, `docs/schema/ficha-tecnica.example.json` | Provisionar PostgreSQL 15+, aplicar `docs/schema/estoque.sql`, cadastrar insumos/fornecedores reais coletados em `MATERIAL-PENDENTE.md` e rodar 2 semanas em modo Shadow antes de habilitar sugestões de compra. |

---

## 4. Evidências de Validação Técnica

- **Dashboard (`main` & `dashboard`):**
  - `npm run lint` → 0 erros, 0 warnings
  - `npm run build` (Next.js 16.5.0 Turbopack + TypeScript) → compilação e prerender estático com 0 erros
  - Verificação HTTP em produção (`next start`) → `200 OK`
- **Agente WhatsApp (`main` & `agent`):**
  - `npm --prefix agent run typecheck` → 0 erros
  - `npm --prefix agent run build` → 0 erros
  - `npm --prefix agent test` (Vitest) → **5/5 suítes, 20/20 testes aprovados** (incluindo pico de 300 conversas de sexta, pedido com erro, pedido ambíguo, cliente irritado, outbound ético, coexistência `smb_message_echoes` e governança Geison/Lucas)
- **Estoque Fase 2 (`main` & `docs/estoque`):**
  - `jq empty docs/schema/estoque.schema.json docs/schema/ficha-tecnica.example.json` → 0 erros de sintaxe
  - Validação estrutural do DDL PostgreSQL (12 tabelas, 3 views, constraints de aprovação humana + triggers de imutabilidade) e JSON Schema Draft 2020-12 → aprovado
