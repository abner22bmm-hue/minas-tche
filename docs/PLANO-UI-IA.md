# PLANO-UI-IA.md — Diagnóstico, Plano e Decisões (Modo Escuro, UI/UX e IA no Painel)

**Repositório:** `abner22bmm-hue/minas-tche`  
**Branch de trabalho:** `agente/dark-ux-ia`  
**Cliente:** Minas Tchê (Uberlândia - MG) · Consultoria: ROV Soluções Inteligentes  
**Fonte da verdade de design:** [`DESIGN.md`](../DESIGN.md) e skills auditadas em `.claude/skills/`  
**Referência Next.js 16.5:** `AGENTS.md` + `node_modules/next/dist/docs/` (`cacheComponents: true`, `partialPrefetching: true`)

---

## 1. Diagnóstico do Painel Atual vs `DESIGN.md`

Auditoria realizada sobre a base herdada de `claude/great-cannon-23xmsv` antes das alterações das frentes A, B e C.

### 1.1 Hardcode de cores HEX e ausência de modo escuro (Frente A)

Foram encontrados **770 códigos hexadecimais hardcoded** em `src/components/` (além de `src/app/layout.tsx` e `src/app/globals.css`), bloqueando completamente o modo escuro:

| Arquivo | Ocorrências HEX | Principais pontos (`arquivo:linha`) |
| :--- | :---: | :--- |
| `src/components/tabs/InventoryTab.tsx` | 123 | Banner escuro, KPIs, cards de aprovação, FEFO, Recharts `BarChart` e tabela (`InventoryTab.tsx:82-538`) |
| `src/components/tabs/OverviewTab.tsx` | 108 | Hero Antes×Agora, 4 KPIs, Recharts `ComposedChart`, Central de Alertas e Pulso (`OverviewTab.tsx:58-496`) |
| `src/components/tabs/EvolutionTab.tsx` | 96 | Banner, timeline interativa, comparativo, simulador e Recharts `AreaChart` (`EvolutionTab.tsx:45-440`) |
| `src/components/tabs/HandoffsTab.tsx` | 92 | Banner de coexistência, 2 gráficos Recharts e fila de repasses (`HandoffsTab.tsx:52-391`) |
| `src/components/tabs/OutboundTab.tsx` | 74 | Aviso base própria, 4 KPIs, cards de campanha e prévia WhatsApp (`OutboundTab.tsx:42-311`) |
| `src/components/tabs/OrdersTab.tsx` | 73 | Banner retirada, barra de filtros e cartões de pedido (`OrdersTab.tsx:46-329`) |
| `src/components/tabs/InboundTab.tsx` | 72 | 4 KPIs, Recharts `BarChart`, funil inline `style={{ backgroundColor }}` e tabela (`InboundTab.tsx:40-335`) |
| `src/components/IntegrationDrawers.tsx` | 65 | Backdrop, superfície do drawer, cards Yunes/Stone/Checklist (`IntegrationDrawers.tsx:69-299`) |
| `src/components/DashboardClient.tsx` | 55 | Sidebar, topbar, seletor de período, botões Yunes/Stone e footer (`DashboardClient.tsx:400-672`) |
| `src/components/ui/FillTag.tsx` | 6 | Cores claras fixas para variantes `confirmar` e `preencher` (`FillTag.tsx:25-30`) |
| `src/components/BrandMark.tsx` | 6 | Emblema SVG da marca Minas Tchê (`BrandMark.tsx:12-30`) — **exceção controlada** |
| **Total em `src/components/`** | **770** | — |

Outros desvios críticos na camada de tema:
- `src/app/globals.css:4-38`: define apenas 14 variáveis de modo claro em `:root`; não há bloco `.dark`, não há `@custom-variant dark (&:where(.dark, .dark *))`, faltam tokens semânticos de `DESIGN.md` §2.1 (`--color-bg-raised`, `--color-text-on-solid`, `--color-border-strong`, `--color-accent-text`, `--color-accent-subtle`, `--color-danger-*`, `--color-warning-*`, `--color-success-*`, `--color-info-*`, `--color-chart-1..5`, `--shadow-floating`, `--shadow-drawer`). `html { color-scheme: light; }` está travado em claro (`globals.css:36-38`).
- `src/app/globals.css:94-99` e `globals.css:227-230`: `.page-texture` usa apenas `surface-stone-grain.webp` com gradiente claro, e scrollbar thumb usa `#d0c8bc` fixo.
- `src/app/layout.tsx:38-44`: não há script bloqueante pré-hidratação em `<head>`, não há `suppressHydrationWarning` em `<html>`, e `<body>` hardcoda `bg-[#F7F5F0] text-[#181512]`.
- `src/components/DashboardClient.tsx:565-613`: topbar não possui seletor de tema (`Claro` / `Escuro` / `Sistema`).

### 1.2 Desvios de UI, UX, Acessibilidade e Densidade (Frente B)

- **Estado não sincronizado com URL (`DESIGN.md` §5.4):** `src/components/DashboardClient.tsx:108-109` mantém `activeTab` e `scenarioKey` apenas em `useState`; falta sincronização com `?aba=` e `?periodo=` (com `<Suspense>` em `src/app/page.tsx:3-5`, obrigatório no Next.js 16.5 com `cacheComponents: true`).
- **Navegação por teclado incompleta (`DESIGN.md` §5.4):** `src/components/DashboardClient.tsx:419-462` usa `<nav>` com `aria-current="page"` sem `role="tablist"`, `role="tab"`, `aria-selected`, roving `tabIndex`, `ArrowUp`/`ArrowDown`/`ArrowLeft`/`ArrowRight`/`Home`/`End`, `aria-controls` nem `role="tabpanel"` em `<main>`.
- **Focus trap ausente em overlays e drawers (`better-accessibility`):**
  - Menu mobile (`DashboardClient.tsx:510-530`) não tem `role="dialog"`, `aria-modal="true"`, handler de `Escape`, focus trap nem restauração de foco.
  - `IntegrationDrawers.tsx:68-77` trata `Escape`, mas não tem `aria-labelledby`, não prende foco (`Tab` vaza para o fundo), não aplica `overscroll-behavior: contain` nem devolve foco ao botão disparador ao fechar.
- **Vídeos em loop sem controle de pausa (WCAG 2.2.2 / `DESIGN.md` §4):** `src/components/ui/BannerMedia.tsx:30-43` reproduz vídeos > 5s (`hero-oven-loop.mp4`, `evolution-peel-loop.mp4`) sem botão discreto de pausar/reproduzir e sem pausa automática quando `document.hidden`.
- **Acessibilidade de formulários e foco:**
  - `src/components/tabs/EvolutionTab.tsx:328-355`: os 2 sliders `<input type="range">` não possuem `<label htmlFor>` nem `aria-label` (violação WCAG 1.3.1 / 4.1.2).
  - `src/components/tabs/InventoryTab.tsx:286`: `focus:outline-none` sem substituto `focus-visible` verificado.
  - `src/components/tabs/InventoryTab.tsx:106`: `<span className="font-mono-num text-[#EFECE6]"></span>` vazio sobrando no banner.
- **Gráficos sem acessibilidade tabular nem estados (`DESIGN.md` §5.2 e §5.5):**
  - Os 5 gráficos Recharts (`OverviewTab.tsx:321`, `InboundTab.tsx:182`, `HandoffsTab.tsx:153`, `HandoffsTab.tsx:229`, `InventoryTab.tsx:456`, `EvolutionTab.tsx:379`) não possuem container acessível `role="img"` + `<title>`/`<desc>`, não oferecem botão `"Ver tabela de dados"`, nem estados de carregamento sem salto de layout, vazio e erro.
- **Regra de densidade (1 destaque + 3–5 KPIs) e equilíbrio visual entre abas (`DESIGN.md` §3):**
  - `OrdersTab.tsx`: possui banner com foto (`counter-pickup-editorial.webp`), mas **0 cards de KPI** (apenas filtros).
  - `InboundTab.tsx`, `OutboundTab.tsx` e `HandoffsTab.tsx`: não têm o mesmo nível visual editorial das demais abas (sem `BannerMedia` no topo). Como não existem fotos/vídeos dedicados para essas 3 abas em `public/assets/`, será usado `BannerMedia` em modo textura basalto (`surface-basalt-grain.webp`, sem inventar arquivos) e registrados 3 novos prompts no formato do Google Flow em `DESIGN.md` §6.
  - `HandoffsTab.tsx`: apenas 2 números no banner; falta a faixa de 4 KPIs prevista em `DESIGN.md` §3.
  - `InventoryTab.tsx`: 3 métricas dentro do banner; falta consolidar os 4 KPIs (`Sugestões pendentes`, `Aprovado no turno`, `Lotes FEFO críticos`, `Autonomia de compra 0%`).
  - `EvolutionTab.tsx`: banner com 1 número + métricas dispersas; consolidar faixa explícita de 3 KPIs.
- **Sentence case (`DESIGN.md` §2.3 / §5.1):** títulos e rótulos em Title Case em várias telas (`Pedidos de Retirada`, `Faturamento Balcão`, `Tempo Médio de Resposta`, `Central de Alertas Inteligentes`, `Pulso da Operação`, `Volume de Contatos WhatsApp`, `Simular Novo Pedido WhatsApp`, `Integração Sistema Yunes`, `Pagamento Presencial Stone`, `Controle de Vencimento`, `Simulador de Impacto Mensal`, etc.).
- **Estados vazio/carregando/erro (`DESIGN.md` §5.5):** listas filtráveis (`OverviewTab` alertas filtrados, `HandoffsTab` fila filtrada, `InventoryTab` lotes FEFO filtrados, `OutboundTab`) não tratam estado vazio amigável nem estado de erro/carregamento reutilizável.

### 1.3 Ausência de camada de operações e IA embutida (Frente C)

- Todo estado operacional (`orders`, `handoffs`, `purchaseSuggestions`, `pulseEvents`, `activeTab`, `scenarioKey`, `openDrawer`) está acoplado localmente dentro de `src/components/DashboardClient.tsx:108-341`, impedindo reuso por um assistente de IA.
- Não existe registro de ações tipadas com `zod`, política de permissões em 3 níveis (`auto` / `confirmar` / `somente-humano`), construtor de contexto sem PII, interface `AssistantProvider` + mock determinístico, Route Handler `/api/assistant`, painel de assistente (`⌘K`/`Ctrl+K`) nem trilha de auditoria `IA` no `"Pulso da operação"`.
- Tipos de governança do dashboard (`PurchaseApprovalStatus`, `HumanHandoff`) ainda não possuem mapeamento explícito com `agent/src/flows/internal.ts` (`InternalRecipient`, `SuggestionStatus`, `HandoffReason`).

---

## 2. Plano de Execução por Frente

### Frente A — Modo escuro completo
- [x] **A1. Tokens semânticos Tailwind v4 (`src/app/globals.css`):** definir todos os tokens de `DESIGN.md` §2.1 via `@theme` (cores dinâmicas) + `@theme inline` (fontes `next/font`) + `@custom-variant dark (&:where(.dark, .dark *))` + bloco `.dark` + `color-scheme: light` / `dark` + `.page-texture` adaptativa (`surface-stone-grain.webp` no claro, `surface-basalt-grain.webp` no escuro) + scrollbar e sombras.
- [x] **A2. Mecanismo único sem flash (`src/lib/theme.ts`, `src/components/ThemeProvider.tsx`, `src/components/ThemeToggle.tsx`, `src/app/layout.tsx`):** script bloqueante inline no `<head>` lendo `localStorage` (`minas-tche:theme:v1`) com `try/catch`, aplicando `.dark` e `color-scheme` antes da hidratação; seletor de 3 opções (`Claro` / `Escuro` / `Sistema`) na topbar.
- [x] **A3. Migração dos 770 hex hardcoded:** migrar `layout.tsx`, `DashboardClient.tsx`, `IntegrationDrawers.tsx`, `FillTag.tsx` e todas as 7 abas (incluindo Recharts via `var(--color-chart-1..5)` e tokens de eixo/tooltip/grid) para tokens semânticos.
- [x] **A4. Verificação de exceções HEX e contraste AA:** validar `grep -rEo '#[0-9A-Fa-f]{6}' src/components` contendo apenas a exceção documentada de `BrandMark.tsx`.

### Frente B — UI, UX e Acessibilidade em todas as abas
- [x] **B1. Sincronização de URL (`?aba=` e `?periodo=`):** leitura e escrita via `useSearchParams` + `router.replace`, com `<Suspense fallback={<DashboardSkeleton />}>` em `src/app/page.tsx`.
- [x] **B2. Acessibilidade de navegação e foco:** `role="tablist"`, `role="tab"`, `aria-selected`, roving `tabIndex`, setas + `Home`/`End`, `role="tabpanel"` em `#conteudo`; `FocusTrapDrawer` reutilizável para menu mobile, `IntegrationDrawers` e painel da IA (`Escape`, focus trap, `overscroll-behavior: contain`, restauração de foco).
- [x] **B3. `BannerMedia` + `AccessibleChart` + `StateFeedback`:**
  - `BannerMedia.tsx`: suporte a modo textura basalto (sem inventar imagem/vídeo) + controle discreto de pausar/reproduzir vídeo (WCAG 2.2.2) + pausa em `document.hidden`.
  - `AccessibleChart.tsx`: título, 1 frase de conclusão, `role="img"` + `<title>`/`<desc>`, botão `"Ver tabela de dados"`, estados de carregamento (sem CLS), vazio e erro.
  - `StateFeedback.tsx`: componentes padronizados para vazio, carregando e erro.
- [x] **B4. Revisão das 7 abas:** regra de densidade (1 destaque + 3–5 KPIs + detalhes sob demanda), sentence case em rótulos e títulos, elevação visual de `Atendimento`, `Reativação` e `Repasses` com `BannerMedia`, correção de sliders em `EvolutionTab` (`<label htmlFor>`), correção de `focus:outline-none` e `<span>` vazio em `InventoryTab`, estados vazios nas filas/alertas e preservação das animações (`tab-enter`, `reveal`, `count-in`, `live-dot`) + `prefers-reduced-motion`.

### Frente C — IA dentro do painel (sem provedor real)
- [x] **C1. Camada de operações compartilhada (`src/lib/operations/`):** extrair estado e handlers de `DashboardClient.tsx` para `OperationsProvider` + `useOperations()`, com metadados de auditoria (`actor`, `confirmedBy`) e alinhamento semântico com `agent/src/flows/internal.ts` (`InternalRecipient`, `SuggestionStatus`, `HandoffReason`).
- [x] **C2. Registro de ações, permissões e contexto seguro (`src/lib/ai/`):**
  - `actions.ts`: registro com schemas `zod` e 3 níveis (`auto`, `confirmar`, `somente-humano`).
  - `context.ts`: construtor de contexto da tela atual **sem PII** (remove nomes e telefones de clientes).
  - `provider.ts`: interface `AssistantProvider` + `MockAssistantProvider` determinístico (respostas baseadas nos mocks, streaming simulado, cobertura dos 3 níveis de permissão e gatilho opcional de erro).
- [x] **C3. Route Handler (`src/app/api/assistant/route.ts`):** validação `zod`, fallback automático para `MockAssistantProvider` quando não houver provedor configurado, resposta em streaming (NDJSON/SSE), zero chaves no repo, compatível com `cacheComponents: true` (sem `export const dynamic`).
- [x] **C4. Interface do Assistente (`src/components/assistant/AssistantDrawer.tsx`):** drawer lateral + atalho `⌘K`/`Ctrl+K`, sugestões contextuais por aba, cards de confirmação HITL (com seleção do aprovador `Lucas`/`Geison` e resumo explícito do impacto), card educativo/bloqueado para `somente-humano` ("O agente sugere, nunca compra"), estados vazio/digitando/streaming/erro, trilha com tag `IA` no `"Pulso da operação"`.
- [x] **C5. Documentação:** criar `docs/IA-NO-PAINEL.md`, atualizar `DESIGN.md` (incluindo 3 novos prompts Google Flow em §6 e nomes reais dos assets em `public/assets/`) e atualizar este `docs/PLANO-UI-IA.md`.

### Verificação Final
- [x] `npm run lint` e `npm run build` com 0 erros.
- [x] `cd agent && npm test` com 20/20 testes passando.
- [x] Auditoria `grep` de hex em `src/components/` apenas com exceções documentadas (`BrandMark.tsx`: 6 linhas do emblema vetorial).
- [x] Prints das 7 abas em `1440px` e `390px`, claro e escuro, em `.orq/prints/` (30 arquivos: 28 das abas + 2 do assistente aberto).
- [x] Auditoria `@axe-core/playwright` em claro e escuro com 0 violações sérias ou críticas (17 auditorias WCAG 2.0/2.1/2.2 A+AA, 0 violações).
- [x] Push da branch `agente/dark-ux-ia` para `origin`.

---

## 3. Exceções Documentadas de Cores HEX em `src/components/`

| Arquivo | Linhas | Motivo técnico da exceção |
| :--- | :---: | :--- |
| `src/components/BrandMark.tsx` | 12–30 | Logotipo vetorial fixo da marca **Minas Tchê** (emblema de forno a lenha e chama). Por diretriz de identidade visual e isenção WCAG 1.4.3/1.4.11 para logotipos, as 6 cores do emblema permanecem constantes nos dois temas. |

*(Nenhum outro componente em `src/components/` mantém hex hardcoded.)*

---

## 4. Registro de Decisões Técnicas

1. **Tema sem biblioteca externa (sem `next-themes`):** optou-se por script inline bloqueante no `<head>` + `ThemeProvider` nativo (chave `localStorage`: `minas-tche:theme:v1` com `try/catch`). Evita dependência adicional, elimina FOUC no SSR/hidratação do Next.js 16.5 e garante mecanismo único `.dark` + `color-scheme`.
2. **Tailwind v4 `@theme` vs `@theme inline`:** todos os tokens de cor semânticos vão em `@theme` (para gerar `var(--color-*)` reativos a `.dark`), enquanto apenas as famílias tipográficas de `next/font/google` permanecem em `@theme inline`.
3. **Banners de `Atendimento`, `Reativação` e `Repasses` sem inventar arquivos:** como `public/assets/` não possui foto/vídeo dedicados para essas 3 abas, `BannerMedia` ganha modo `textureOnly` usando a textura existente `surface-basalt-grain.webp` com scrim direcional e gradiente quente contido, e os 3 prompts correspondentes foram formalizados em `DESIGN.md` §6 para futura geração no Google Flow.
4. **Compatibilidade com Next.js 16.5 `cacheComponents: true`:**
   - `src/app/page.tsx` envolve `DashboardClient` em `<Suspense fallback={<DashboardSkeleton />}>` por conta de `useSearchParams()`.
   - `src/app/api/assistant/route.ts` usa exclusivamente `POST` (nunca cacheado) sem `export const dynamic` (proibido quando `cacheComponents: true`).
5. **Regras de negócio invioláveis no Assistente de IA:**
   - Ações `aprovar_compra` e `recusar_compra` pertencem ao nível `somente-humano`: o registro de ações recusa execução pela IA por código (nunca modifica estado de compra) e orienta o usuário diretamente para a aprovação explícita de Geison ou Lucas na aba `Estoque`.
   - O contexto enviado a `/api/assistant` passa por `buildSafeDashboardContext`, removendo nomes e telefones de clientes (PII-free por construção).
6. **Alinhamento semântico com `agent/src/flows/internal.ts`:** os tipos `InternalApprover` (`'geison' | 'lucas'`), `GovernanceSuggestionStatus` (`'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED'`) e o mapeamento de motivos de repasse (`COMPLAINT`, `OUT_OF_MENU`, `ORDER_ISSUE`, `REQUESTED_HUMAN`) ficam espelhados em `src/lib/operations/types.ts` sem alterar a estrutura nem quebrar os 20 testes de `agent/`.
7. **Sem novas dependências npm:** mantemos apenas as dependências já justificadas na preparação (`zod`, `playwright`, `@axe-core/playwright`).

---

## 5. Registro de Execução e Verificação Final

- **Etapa 0:** Concluída (`9fc455c`). Diagnóstico completo com `arquivo:linha`, 770 hex mapeados, baseline de 20/20 testes em `agent/` verificado.
- **Frente A:** Concluída (`723b3d5`). Tokens semânticos Tailwind v4 + `.dark`, script pré-hidratação sem FOUC, `ThemeToggle` (`Claro` / `Escuro` / `Sistema`), 770 → 6 hex em `src/components/` (apenas `BrandMark.tsx`), `npm run lint` e `npm run build` com 0 erros.
- **Frente B:** Concluída (`d23ee76`). URL sync (`?aba=`/`?periodo=`) com `<Suspense>` sem CLS, `role="tablist"` + navegação por setas/`Home`/`End`, `FocusTrapDrawer` em menu mobile e drawers, `BannerMedia` com pausa WCAG 2.2.2 e modo textura basalto para `Atendimento`/`Reativação`/`Repasses`, `AccessibleChart` com tabela de dados nos 6 gráficos, 1 destaque + 3–4 KPIs em todas as 7 abas, sentence case e estados vazio/carregando/erro.
- **Frente C:** Concluída (`a8f944f`). `OperationsProvider` compartilhado, 11 ações tipadas com `zod` em 3 níveis (`auto` / `confirmar` / `somente-humano`), contexto estritamente sem PII, `MockAssistantProvider` em streaming, `POST /api/assistant`, `AssistantDrawer` (`⌘K` / `Ctrl+K`), auditoria `IA` no `"Pulso da operação"`, `docs/IA-NO-PAINEL.md` e `DESIGN.md` atualizados (com 3 novos prompts Google Flow).
- **Verificação final (Playwright + axe + build + testes):** Concluída.
  - `npm run lint`: 0 erros, 0 warnings.
  - `npm run build`: compilação Turbopack + TypeScript com 0 erros (`○ /`, `ƒ /api/assistant`).
  - `cd agent && npm test`: 5/5 suítes, 20/20 testes aprovados.
  - `grep -rEo '#[0-9A-Fa-f]{6}' src/components`: apenas 6 ocorrências documentadas em `src/components/BrandMark.tsx`.
  - `@axe-core/playwright`: 17 auditorias WCAG 2.0/2.1/2.2 A+AA (7 abas claro/escuro + drawer Yunes + Assistente claro/escuro) com **0 violações sérias ou críticas** (após correção de `scrollable-region-focusable` no Pulso).
  - E2E Playwright: 12/12 asserções aprovadas (persistência pré-hidratação, tema `Sistema`, teclado `ArrowDown`/`End`/`Home` + URL `?aba=`, tabela em gráficos, `Escape` nos drawers, `Ctrl+K`, níveis `auto` / `confirmar` / `somente-humano`, erro `503` simulado, auditoria no Pulso e **0 vazamento de PII** em `/api/assistant`).
  - Prints salvos em `.orq/prints/` (30 arquivos PNG em `1440px` e `390px`, claro e escuro).
