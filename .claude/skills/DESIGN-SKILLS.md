# Skills de Design, UX, React e IA Instaladas — Claude Code

Catálogo das **11 skills** instaladas em `.claude/skills/` neste repositório (5 skills originais de design + 4 skills do Lote 2 para modo escuro/Tailwind v4, acessibilidade de dashboards, boas práticas React/Next.js e human-in-the-loop para IA embutida + 2 skills do Lote 3 para coreografia multi-etapa/traço SVG e Web Audio API/UX).

Todas foram selecionadas de fontes públicas reconhecidas e mantidas, **lidas integralmente antes da instalação** e verificadas quanto à segurança: **100% Markdown/JSON declarativo (zero scripts executáveis, zero downloads em runtime, zero pedidos de credenciais e zero acesso fora do repositório)**.

> A skill existente `.claude/skills/agy-orquestrador/` não foi modificada.

---

## Resumo Rápido

| # | Skill | Área Principal | Origem (Repositório) | Commit Fixado |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `frontend-design` | Design de interface/dashboard, direção estética e tipografia editorial | `anthropics/skills` | `6e83444` |
| 2 | `web-design-guidelines` | Auditoria de acessibilidade, UX, tipografia, formulários e performance | `vercel-labs/agent-skills` | `5a37a63` |
| 3 | `better-colors` | Sistemas de cores, rampas OKLCH, tokens semânticos, contraste WCAG/APCA e dark mode | `jakubkrehel/skills` | `672ae44` |
| 4 | `emil-design-eng` | Animação e motion (transições, scroll reveals, microinterações, springs e GPU) | `emilkowalski/skills` | `f2a50de` |
| 5 | `data-visualization` | Visualização de dados, dashboards, escolha de gráficos e acessibilidade em charts | `NTCoding/claude-skillz` | `21c6101` |
| 6 | `tailwind-design-system` | Temas e modo escuro em Tailwind v4 (`@theme`, `@custom-variant dark`, `.dark`, React 19) | `wshobson/agents` | `e66c24f` |
| 7 | `better-accessibility` | UX e acessibilidade WCAG 2.2 de dashboards (teclado, foco, drawers, formulários, leitores de tela) | `jakubkrehel/skills` | `672ae44` |
| 8 | `vercel-react-best-practices` | Boas práticas React/Next.js: performance, hidratação sem flash, re-renders, estado e bundle | `vercel-labs/agent-skills` | `5a37a63` |
| 9 | `human-in-the-loop-design` | IA embutida: níveis de permissão, confirmação anti-rubber-stamp, timeouts seguros e auditoria | `mohitagw15856/pm-claude-skills` | `c6f237f` |
| 10 | `choreograph` | Coreografia multi-etapa, sincronização de impacto, traço SVG (`stroke-dasharray`/`pathLength`) e interrupção | `emilkowalski/skills` | `f2a50de` |
| 11 | `userinterface-wiki` | Web Audio API (`AudioContext`, pré-carregamento, ganho, limpeza de nós), feedback sonoro acessível, staging e UX | `raphaelsalaja/userinterface-wiki` | `256a954` |

---

## Detalhamento — Skills Originais (Lote 1)

### 1. `frontend-design`
- **Pasta local:** `.claude/skills/frontend-design/`
- **Origem:** https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/frontend-design
- **Commit:** `6e83444ffacecd38b93d1be8381967de84a427f6`
- **Para que serve:** Orienta a criação e remodelagem de interfaces web e dashboards com identidade visual intencional — processo em duas etapas (plano de tokens/tipografia/layout → revisão contra o brief → implementação e autocrítica), princípios de tipografia, copy de interface e antídotos explícitos contra clichês genéricos de UI gerada por IA.
- **Por que foi escolhida:** Skill oficial de design da própria Anthropic (203k+ estrelas no repositório), leve, direta, sem scripts e excelente como base estratégica para qualquer página ou dashboard do projeto.

### 2. `web-design-guidelines`
- **Pasta local:** `.claude/skills/web-design-guidelines/`
- **Origem:** https://github.com/vercel-labs/agent-skills/tree/5a37a6329fbad3666c3207392a6a7c0110e92efb/skills/web-design-guidelines
- **Commit:** `5a37a6329fbad3666c3207392a6a7c0110e92efb`
- **Para que serve:** Revisa e audita código de UI contra as *Web Interface Guidelines* da Vercel (empacotadas localmente em `references/command.md`, sem busca na rede): acessibilidade (ARIA, semântica, teclado), estados de foco (`:focus-visible`), formulários, tipografia (`tabular-nums`, `text-wrap`, pontuação), touch/interação, dark mode, hidratação React/Next.js e anti-patterns, gerando achados objetivos no formato `arquivo:linha`.
- **Por que foi escolhida:** Repositório oficial da Vercel (35k+ estrelas), perfeitamente alinhado à stack Next.js + Tailwind do projeto, com regras 100% offline (`Do not fetch rules from the network`).

### 3. `better-colors`
- **Pasta local:** `.claude/skills/better-colors/`
- **Origem:** https://github.com/jakubkrehel/skills/tree/672ae44ace6aaed65b86cbb1e2fd6fbea0e79578/skills/better-colors
- **Commit:** `672ae44ace6aaed65b86cbb1e2fd6fbea0e79578`
- **Para que serve:** Projeta e audita sistemas de cores completos com 7 guias de referência (`palette-structure.md`, `palette-generation.md`, `token-naming.md`, `color-formats.md`, `color-usage.md`, `contrast.md`, `reporting.md`): rampas perceptuais em OKLCH, separação de tokens primitivos vs semânticos (com guia específico para Tailwind v4 `@theme`), contraste rigoroso WCAG 2 (4.5:1 / 3:1) e APCA, adaptação para dark mode, `prefers-contrast` e Display P3.
- **Por que foi escolhida:** Repositório open-source MIT popular e mantido (13k+ estrelas) que aprofunda o pilar de cores, tokens e contraste em um nível técnico que nenhuma outra skill cobre.

### 4. `emil-design-eng`
- **Pasta local:** `.claude/skills/emil-design-eng/`
- **Origem:** https://github.com/emilkowalski/skills/tree/f2a50de0df80919bea4a498af1c7d2b38bce5ebf/skills/emil-design-eng
- **Commit:** `f2a50de0df80919bea4a498af1c7d2b38bce5ebf`
- **Para que serve:** Codifica a engenharia de motion e microinterações de Emil Kowalski (criador de Sonner e Vaul; ex-Vercel/Linear): framework para decidir quando animar ou não, curvas `cubic-bezier` customizadas, durações por elemento (<300ms), física de springs, transições interrompíveis vs keyframes, `clip-path`, gestos com momento, performance em GPU (`transform`/`opacity` + compositor), `@media (hover: hover)` em touch e `prefers-reduced-motion`.
- **Por que foi escolhida:** Referência de mercado para animação e polimento de UI (62k+ estrelas, licença MIT), 100% Markdown puro sem scripts.

### 5. `data-visualization`
- **Pasta local:** `.claude/skills/data-visualization/`
- **Origem:** https://github.com/NTCoding/claude-skillz/tree/21c61010e6081ced1eac8e45e3f788b2c4358bcf/data-visualization
- **Commit:** `21c61010e6081ced1eac8e45e3f788b2c4358bcf`
- **Para que serve:** Guia visual e técnico de visualização de dados para dashboards: hierarquia perceptual de Cleveland & McGill, mantra de Shneiderman (*overview → zoom/filter → details on demand*), seleção de gráficos por pergunta e volume de dados, paletas seguras para daltonismo e WCAG, escolha entre SVG/Canvas/WebGL, orientação para Recharts e D3, composição, anotações e anti-patterns.
- **Por que foi escolhida:** Mantida por Nick Tune (`NTCoding`), 100% Markdown puro sem scripts, diretamente aplicável aos gráficos em Recharts e KPIs do dashboard.

---

## Detalhamento — Novas Skills (Lote 2: Modo Escuro, UX/Acessibilidade, React/Next.js e IA Embutida)

### 6. `tailwind-design-system`
- **Pasta local:** `.claude/skills/tailwind-design-system/` (`SKILL.md`, `references/details.md`, `references/advanced-patterns.md`)
- **Origem:** https://github.com/wshobson/agents/tree/e66c24f24d475dff3d34cc3042038b4003ced44e/plugins/frontend-mobile-development/skills/tailwind-design-system
- **Commit:** `e66c24f24d475dff3d34cc3042038b4003ced44e`
- **Para que serve:** Padrões modernos de Tailwind CSS v4 (CSS-first) para sistemas de tema e modo escuro: `@theme`, `@theme inline`, `@custom-variant dark (&:where(.dark, .dark *))`, overrides semânticos em `.dark`, `ThemeProvider` com persistência e `meta[name="theme-color"]`, componentes compostos em React 19 (sem `forwardRef`), `@starting-style` e migração de valores hardcoded para tokens semânticos.
- **Por que foi escolhida:** Repositório consolidado e mantido ativamente (43k+ estrelas, licença MIT), 100% Markdown puro sem scripts, complementando `better-colors` na camada prática de implementação Tailwind v4 + React 19 para eliminar os ~770 hexes hardcoded do painel.

### 7. `better-accessibility`
- **Pasta local:** `.claude/skills/better-accessibility/` (`SKILL.md` + 7 guias: `focus-and-keyboard.md`, `forms.md`, `hit-areas.md`, `motion-and-zoom.md`, `reporting.md`, `screen-readers.md`, `semantics-and-aria.md`)
- **Origem:** https://github.com/jakubkrehel/skills/tree/672ae44ace6aaed65b86cbb1e2fd6fbea0e79578/skills/better-accessibility
- **Commit:** `672ae44ace6aaed65b86cbb1e2fd6fbea0e79578`
- **Para que serve:** Implementação e auditoria WCAG 2.2 para dashboards complexos: roving tabindex e navegação por setas/Home/End em abas, `:focus-visible`, focus trap e restauração de foco em `<dialog>`/drawers (menu mobile e drawers Yunes/Stone) com `inert`, skip link, áreas de toque (`24×24` / `40×40` / `44×44px`), regiões vivas estáveis (`role="status"` / `role="alert"`), formulários com `aria-describedby`, tabelas/gráficos acessíveis a leitores de tela e reflow 320px / zoom 200%.
- **Por que foi escolhida:** Mesma coleção confiável e coerente de `better-colors` (13k+ estrelas, MIT), cobrindo com receitas prontas todas as lacunas de acessibilidade identificadas no painel e integrando-se à auditoria automatizada com `@axe-core/playwright`.

### 8. `vercel-react-best-practices`
- **Pasta local:** `.claude/skills/vercel-react-best-practices/` (`SKILL.md`, `AGENTS.md`, `metadata.json`)
- **Origem:** https://github.com/vercel-labs/agent-skills/tree/5a37a6329fbad3666c3207392a6a7c0110e92efb/skills/react-best-practices
- **Commit:** `5a37a6329fbad3666c3207392a6a7c0110e92efb`
- **Para que serve:** Guia oficial da Vercel Engineering com 70 regras priorizadas para React 19 e Next.js: eliminação de waterfalls, otimização de bundle (`next/dynamic`, `optimizePackageImports`), re-renders e estado (`rerender-derived-state-no-effect`, `rerender-functional-setstate`, `rerender-transitions`, `rerender-use-deferred-value`), versionamento seguro de `localStorage`, **hidratação sem flash (`rendering-hydration-no-flicker` — padrão exato do script inline pré-hidratação para tema)**, `content-visibility: auto`, `useTransition` e `useEffectEvent`.
- **Por que foi escolhida:** Fonte oficial da própria equipe do Next.js/Vercel (35k+ estrelas, licença MIT), 100% Markdown compilado em `AGENTS.md` (zero scripts), trazendo exatamente as práticas de estado, performance e hidratação sem FOUC necessárias para evoluir `DashboardClient.tsx` no Next.js 16.5.

### 9. `human-in-the-loop-design`
- **Pasta local:** `.claude/skills/human-in-the-loop-design/` (`SKILL.md`)
- **Origem:** https://github.com/mohitagw15856/pm-claude-skills/tree/c6f237f13ea3c6a92b548b2cc5a6896c1aba9c82/skills/human-in-the-loop-design
- **Commit:** `c6f237f13ea3c6a92b548b2cc5a6896c1aba9c82`
- **Para que serve:** Projeta a superfície de supervisão humana para interfaces com IA embutida: política de 4 níveis de permissão (`Auto` / `Notify` / `Approve` / `Forbidden`), orçamento de aprovações, UX de confirmação anti-rubber-stamp (exibir decisão, impacto, diff e anomalia em vez de log bruto), fricção proporcional à consequência, expiração segura em timeout (nunca auto-executa), protocolo de recusa/escalonamento e requisitos de trilha de auditoria reconstruível.
- **Por que foi escolhida:** Repositório mantido e popular (1.6k+ estrelas, licença MIT, listado no diretório de plugins da Anthropic), 100% Markdown puro sem acoplamento a nenhum SDK de provedor de IA, alinhando-se diretamente às regras críticas do Minas Tchê (agente sugere e nunca compra; só Geison/Lucas aprovam; ações proibidas removidas do conjunto de ferramentas).

---

## Detalhamento — Novas Skills (Lote 3: Animação de Traço SVG, Coreografia e Web Audio API)

### 10. `choreograph`
- **Pasta local:** `.claude/skills/choreograph/` (`SKILL.md`, `RECIPES.md`)
- **Origem:** https://github.com/emilkowalski/skills/tree/f2a50de0df80919bea4a498af1c7d2b38bce5ebf/skills/choreograph
- **Commit:** `f2a50de0df80919bea4a498af1c7d2b38bce5ebf`
- **Para que serve:** Orquestra sequências multi-etapa e animações coordenadas: papéis (`Lead` / `Support` / `Decoration` / `Static`), relações temporais (`Together`, `Overlap`, `Sequence`, `Carry`), sincronização de efeitos secundários no instante exato do impacto, receita de desenho progressivo de traço em SVG (`pathLength`, `stroke-dasharray`, `stroke-dashoffset`, compensação subpixel `[1.05, 0]`, `animation-fill-mode: both`), cancelamento seguro contra empilhamento e colapso de coreografia sob `prefers-reduced-motion`.
- **Por que foi escolhida:** Preenche a lacuna de desenho de traço SVG (`stroke-dasharray`/`stroke-dashoffset`) e orquestração em etapas a partir do mesmo repositório oficial e altamente mantido de `emil-design-eng` (62k+ estrelas, licença MIT), 100% Markdown puro sem scripts.

### 11. `userinterface-wiki`
- **Pasta local:** `.claude/skills/userinterface-wiki/` (`SKILL.md`, `AGENTS.md`, `metadata.json`, `rules/*.md`)
- **Origem:** https://github.com/raphaelsalaja/userinterface-wiki/tree/256a954080c8bcf1b1ceb1e2a4079d1f24cf593a/skills
- **Commit:** `256a954080c8bcf1b1ceb1e2a4079d1f24cf593a`
- **Para que serve:** Guia de 152 regras com foco nas lacunas de áudio na interface e Web Audio API: reutilização de `AudioContext` único (`context-reuse-single`), `ctx.resume()` após gesto do usuário (`context-resume-suspended`), desconexão de nós em `onended` (`context-cleanup-nodes`), pré-carregamento de áudio (`impl-preload-audio`), volume padrão sutil e ganho seguro (`impl-default-subtle`, `param-reasonable-gain`, decaimento exponencial sem alvo zero), equivalência visual e respeito a `prefers-reduced-motion` para som (`a11y-visual-equivalent`, `a11y-reduced-motion-check`, `a11y-toggle-setting`), além de regras de *staging* (foco único, hierarquia de `z-index`), *Laws of UX* (Doherty <400ms, *Peak-End Rule*) e pseudo-elementos CSS.
- **Por que foi escolhida:** Preenche a lacuna completa de Web Audio API e acessibilidade sonora usando fonte confiável, pública e mantida (Raphael Salaja, ~965 estrelas, licença MIT, referenciada em `ui-skills` e `skills.sh`), 100% Markdown/JSON declarativo sem scripts.

---

## Auditoria de Segurança e Skills Recusadas

Todas as 11 skills instaladas foram lidas integralmente e escaneadas antes da cópia:
- **Zero scripts executáveis** (`.sh`, `.py`, `.js`, binários).
- **Zero comandos de rede em runtime** (`curl`, `wget`, `fetch`, `npx`, `pip install`).
- **Zero solicitação de credenciais**, chaves de API ou leitura/escrita fora do repositório.

### Recusadas (Lote 1, Lote 2 e Lote 3)

| Repositório / Skill | Motivo da Recusa |
| :--- | :--- |
| `pbakaus/impeccable` | Inclui scripts e executáveis em `scripts/` (`impeccable`, `live-browser.js`, automação de browser), violando a política de skills declarativas puras. |
| `nextlevelbuilder/ui-ux-pro-max-skill` | Depende de múltiplos scripts Python executáveis em `scripts/` e sobrepõe o papel de `frontend-design` + `better-colors`. |
| `shadcn-ui/ui` (`skills/shadcn`) | Contém diretório `scripts/` e instrui execução de CLI com download em runtime (`npx shadcn@latest`). |
| `vercel/ai` (`skills/ai-sdk`) | Instrui chamadas de rede em runtime (`curl https://ai-gateway.vercel.sh/v1/models`), exige `AI_GATEWAY_API_KEY` e instalação do pacote `ai` (SDK de provedor de IA). |
| `PatternsDev/skills` (`react/ai-ui-patterns`) | Exemplos defasados (AI SDK v2 / `openai-edge` / `gpt-3.5-turbo`), exige chave `OPENAI_API_KEY` e instalação do SDK `ai`. |
| `davila7/claude-code-templates` (`tailwind-patterns`) | Mistura padrões legados da v3 (`selector`, `transition-all`, `animate-ping`) em conflito com `DESIGN.md` e `emil-design-eng`; superada pela skill Tailwind v4 de `wshobson/agents`. |
| `vercel-labs/ui` (`ui-sdk-write-code`) | Skill marcada como `metadata.internal: true`, específica para a estrutura interna do monorepo `vercel-labs/ui`. |
| `sickn33/agentic-awesome-skills` (`llm-application-dev-ai-assistant` e `chat-widget`) | Sinalizadas no próprio frontmatter como `risk: critical` e descritas como esboços conceituais com provedores indefinidos. |
| `Benyoumen/agent-design-principles` (`agentic-ux`) | Repositório sem histórico/adoção comunitária (0 estrelas), recusado pelo critério de fontes consolidadas e conhecidas. |
| `vercel-labs/agent-skills` (`composition-patterns`) | Passou na auditoria de segurança (100% Markdown), mas ficou fora do corte de 4 skills porque `vercel-react-best-practices` cobre um espectro mais amplo (Next.js, hidratação sem flash, re-renders, bundle e estado) e `tailwind-design-system` já cobre componentes compostos em React 19. |
| `iart-ai/web-animation-skills` (`svg-animation`) | Apesar da licença MIT e foco em `stroke-dasharray`, o `SKILL.md` instrui execução de scripts auxiliares (`scripts/seek-shot.sh`, `scripts/contact-sheet.sh`), `npx playwright` e carregamento de GSAP via CDN; repositório ainda pequeno (~125 estrelas). |
| `supermemoryai/skills` (`svg-animations`) | Sem arquivo de licença explícito no repositório e baixa adoção (~118 estrelas). |
| `wshobson/agents` (`interaction-design`) | Recomenda padrões em conflito com `DESIGN.md` e `emil-design-eng` (`animate-ripple`, `whileTap: 0.9`, `initial: { scale: 0 }`) e depende de `framer-motion`. |
| `raphaelsalaja/skill` (`defaults`) | Repositório com poucas estrelas (~37) e scripts/HTML auxiliares; os mesmos padrões de Web Audio API e UX estão na fonte principal `raphaelsalaja/userinterface-wiki` (~965 estrelas, MIT, 100% Markdown/JSON). |
| `jakubkrehel/skills` (`better-motion`) | Passou na auditoria de segurança, mas sobrepõe `emil-design-eng` e `better-accessibility` sem cobrir `stroke-dasharray` ou Web Audio API. |
| `EMBLEM-NLP/svg-motion-skills` e `dannyjpwilliams/ui-sound-design-skill` | Repositórios recentes com baixa adoção comunitária e sem histórico consolidado de manutenção. |
