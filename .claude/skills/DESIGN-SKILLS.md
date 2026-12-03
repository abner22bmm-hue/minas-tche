# Skills de Design Instaladas — Claude Code

Catálogo das **5 skills de design** instaladas em `.claude/skills/` neste repositório. Todas foram selecionadas de fontes públicas reconhecidas e mantidas, lidas integralmente antes da instalação e verificadas quanto à segurança: **100% Markdown declarativo (zero scripts executáveis, zero downloads em runtime, zero pedidos de credenciais e zero acesso fora do repositório)**.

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

---

## Detalhamento por Skill

### 1. `frontend-design`
- **Pasta local:** `.claude/skills/frontend-design/`
- **Origem:** https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/frontend-design
- **Commit:** `6e83444ffacecd38b93d1be8381967de84a427f6`
- **Para que serve:** Orienta a criação e remodelagem de interfaces web e dashboards com identidade visual intencional — processo em duas etapas (plano de tokens/tipografia/layout → revisão contra o brief → implementação e autocrítica), princípios de tipografia, copy de interface e antídotos explícitos contra clichês genéricos de UI gerada por IA.
- **Por que foi escolhida:** É a skill oficial de design da própria Anthropic (203k+ estrelas no repositório), leve, direta, sem scripts e excelente como base estratégica para qualquer página ou dashboard do projeto.

### 2. `web-design-guidelines`
- **Pasta local:** `.claude/skills/web-design-guidelines/`
- **Origem:** https://github.com/vercel-labs/agent-skills/tree/5a37a6329fbad3666c3207392a6a7c0110e92efb/skills/web-design-guidelines
- **Commit:** `5a37a6329fbad3666c3207392a6a7c0110e92efb`
- **Para que serve:** Revisa e audita código de UI contra as *Web Interface Guidelines* da Vercel (empacotadas localmente em `references/command.md`, sem busca na rede): acessibilidade (ARIA, semântica, teclado), estados de foco (`:focus-visible`), formulários, tipografia (`tabular-nums`, `text-wrap`, pontuação), touch/interação, dark mode, hidratação React/Next.js e anti-patterns, gerando achados objetivos no formato `arquivo:linha`.
- **Por que foi escolhida:** Repositório oficial da Vercel (35k+ estrelas), perfeitamente alinhado à stack Next.js + Tailwind do projeto, com regras 100% offline (`Do not fetch rules from the network`) que cobrem acessibilidade, tipografia e qualidade de produção sem redundância com `frontend-design`.

### 3. `better-colors`
- **Pasta local:** `.claude/skills/better-colors/`
- **Origem:** https://github.com/jakubkrehel/skills/tree/672ae44ace6aaed65b86cbb1e2fd6fbea0e79578/skills/better-colors
- **Commit:** `672ae44ace6aaed65b86cbb1e2fd6fbea0e79578`
- **Para que serve:** Projeta e audita sistemas de cores completos com 7 guias de referência (`palette-structure.md`, `palette-generation.md`, `token-naming.md`, `color-formats.md`, `color-usage.md`, `contrast.md`, `reporting.md`): rampas perceptuais em OKLCH, separação de tokens primitivos vs semânticos (com guia específico para Tailwind v4 `@theme`), contraste rigoroso WCAG 2 (4.5:1 / 3:1) e APCA, adaptação para dark mode, `prefers-contrast` e Display P3.
- **Por que foi escolhida:** Repositório open-source MIT popular e mantido (13k+ estrelas) que aprofunda o pilar de cores, tokens e contraste em um nível técnico que nenhuma das outras 4 skills cobre.

### 4. `emil-design-eng`
- **Pasta local:** `.claude/skills/emil-design-eng/`
- **Origem:** https://github.com/emilkowalski/skills/tree/f2a50de0df80919bea4a498af1c7d2b38bce5ebf/skills/emil-design-eng
- **Commit:** `f2a50de0df80919bea4a498af1c7d2b38bce5ebf`
- **Para que serve:** Codifica a engenharia de motion e microinterações de Emil Kowalski (criador de Sonner e Vaul; ex-Vercel/Linear): framework para decidir quando animar ou não, curvas `cubic-bezier` customizadas, durações por elemento (<300ms), física de springs, transições interrompíveis vs keyframes, `clip-path` (inclusive reveals no scroll e tabs), gestos com momento, performance em GPU (`transform`/`opacity` + compositor), `@media (hover: hover)` em touch e `prefers-reduced-motion`.
- **Por que foi escolhida:** Referência de mercado para animação e polimento de UI (62k+ estrelas, licença MIT), 100% Markdown puro sem scripts, cobrindo scroll, transições e microinterações com rigor de engenharia.

### 5. `data-visualization`
- **Pasta local:** `.claude/skills/data-visualization/`
- **Origem:** https://github.com/NTCoding/claude-skillz/tree/21c61010e6081ced1eac8e45e3f788b2c4358bcf/data-visualization
- **Commit:** `21c61010e6081ced1eac8e45e3f788b2c4358bcf`
- **Para que serve:** Guia visual e técnico de visualização de dados para dashboards: hierarquia perceptual de Cleveland & McGill, mantra de Shneiderman (*overview → zoom/filter → details on demand*), seleção de gráficos por pergunta e volume de dados, paletas seguras para daltonismo e WCAG, escolha entre SVG/Canvas/WebGL, orientação para bibliotecas como Recharts e D3, composição de dashboards, anotações e anti-patterns (pizza >5 fatias, eixo Y truncado, 3D, etc.).
- **Por que foi escolhida:** Mantida por Nick Tune (`NTCoding`, autor e arquiteto reconhecido), 100% Markdown puro sem scripts, diretamente aplicável aos gráficos em Recharts e KPIs do dashboard do projeto.

---

## Auditoria de Segurança e Alternativas Recusadas

Todas as 5 skills instaladas foram lidas integralmente e escaneadas antes da cópia:
- **Zero scripts executáveis** (`.sh`, `.py`, `.js`, binários).
- **Zero comandos de rede em runtime** (`curl`, `wget`, `fetch`, `npx`, `pip install`).
- **Zero solicitação de credenciais** ou leitura/escrita fora do repositório.

Repositórios populares avaliados e **recusados** nesta seleção:
- `pbakaus/impeccable` — inclui scripts e executáveis em `scripts/` (`impeccable`, `live-browser.js`, automação de browser), fora do perfil declarativo puro exigido aqui.
- `nextlevelbuilder/ui-ux-pro-max-skill` — depende de múltiplos scripts Python em `scripts/` e sobrepõe o papel de `frontend-design` + `better-colors`.
