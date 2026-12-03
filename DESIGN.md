# DESIGN.md — Painel Operacional Minas Tchê (ROV Soluções Inteligentes)

Guia oficial de design para construção e evolução do painel de demonstração e operação da pizzaria e rodízio **Minas Tchê** (Uberlândia - MG), projetado pela **ROV Soluções Inteligentes**.

> **Nota de contexto:** Este documento consolida as decisões visuais, de modo escuro, acessibilidade, motion, visualização de dados e IA embutida (HITL) derivadas das 9 skills auditadas em `.claude/skills/` (`frontend-design`, `web-design-guidelines`, `better-colors`, `emil-design-eng`, `data-visualization`, `tailwind-design-system`, `better-accessibility`, `vercel-react-best-practices` e `human-in-the-loop-design`) aplicadas ao projeto Minas Tchê.

---

## Contexto do Painel

- **Para que serve:** Demonstrar ao proprietário (e operar no dia a dia) o ganho real da central de IA no WhatsApp + integração Yunes + gestão assistida de estoque Fase 2, substituindo o gargalo histórico de até **4h de resposta no WhatsApp** por atendimento imediato com **100% retirada no balcão (0% delivery)** e **pagamento presencial na maquininha Stone na retirada**.
- **Quem usa:**
  - **Geison (Dono):** visão executiva de impacto, faturamento recuperado na sexta-feira (~300 contatos/sexta, ticket médio ~R$ 90), evolução do agente e aprovação de compras Fase 2.
  - **Lucas (Gestor):** controle operacional de turno (fila da cozinha, repasses no mesmo número, validade FEFO, fichas técnicas e aprovação de compras dentro da alçada).
  - **Taliene (Sócia):** acompanhamento estratégico e auditoria de indicadores.
- **Indicadores e telas principais (7 abas):** `Visão geral ("o cérebro")` **[prioridade máxima]**, `Inbound`, `Pedidos (cozinha e retirada)`, `Outbound`, `Repasses pra humano`, `Estoque e Compras (selo Fase 2)` **[prioridade máxima]** e `Evolução do agente` **[prioridade máxima]**, além de indicadores sempre acessíveis de **Integração Yunes** e **Integração Stone** (ambos mockados e marcados com `[PREENCHER]` / `[CONFIRMAR]` até o go-live).
- **Sensação desejada:** **Forno a lenha sob controle cirúrgico** — quente, firme e autoritativo como uma grande pizzaria artesanal de Uberlândia em noite de casa cheia, com a clareza fria e instantânea de uma sala de comando operacional (nunca um template SaaS genérico, nunca caricatura de pizzaria).

---

## 1. Conceito e Direção Visual

### Palavras-chave da Direção
1. **Brasa Contida** — vermelhão de forno a lenha usado com disciplina como único ponto focal de ação, sobre neutros minerais calmos.
2. **Autoridade Editorial** — hierarquia tipográfica decidida e leitura limpa em 3 segundos para o Geison, sem ruído decorativo.
3. **Pulso de Balcão** — densidade funcional calibrada para a pressão real de sexta-feira às 20h (~300 atendimentos sem confusão).
4. **Contraste Tátil** — separação física clara entre trilho de comando, superfície de dados e controles clicáveis, tanto no claro quanto no escuro.
5. **Zero Enfeite** — toda linha, borda, selo e movimento precisa carregar informação real; se não explica ou orienta ação, é removido.

### Referências de Estilo
- **Disciplina espacial e tipográfica:** *Linear* e *Stripe Dashboard* (alinhamento tabular impecável, uma única ação primária preenchida por visão, zero excesso de caixas dentro de caixas).
- **Materialidade e calor de marca:** arquitetura contemporânea de pedra calcária, ferro fundido e brasa de forno a lenha — superfície clara mineral (`#F7F5F0`) no modo diurno/apresentação e basalto vulcânico (`#11100E`) no modo plantão noturno.
- **Superfícies por modo:**
  - **Modo Claro (padrão):** apresentação comercial ao Geison e gestão administrativa durante o dia.
  - **Modo Escuro (`.dark`):** modo plantão de sexta-feira à noite (19h–23h) no balcão/cozinha com o Lucas, reduzindo fadiga visual sem perder nitidez de status.

### O Que Evitar (Lista Anti-Clichê Obrigatória)
Seguindo `frontend-design`, `better-colors` e `data-visualization`, o agente implementador **NÃO DEVE**:
- **Usar o clichê padrão de IA:** fundo creme `#F4F1EA` + serifada editorial genérica + terracota `#D97757` (tom da própria interface Claude).
- **Usar roxo/violeta sobre escuro** ou bordas neon com `box-shadow` colorido/brilhante.
- **Colocar "pill com bolinha pulsando"** acima do `<h1>` ou aplicar **gradiente no texto** de títulos.
- **Transformar a tela no "kit SaaS de cartões iguais":** evitar grades cheias de cards idênticos com o mesmo `border-radius`, mesma sombra `rgba(0,0,0,.1)` e 3+ níveis de cards aninhados.
- **Usar cromo de template:** evitar eyebrows em `ALL-CAPS` acima de cada seção, strings de metadados unidas com ponto médio (`A · B · C`), rótulos tipo `PALAVRA — fragmento` em tudo, `→` colado no texto de cada botão e fonte monoespaçada em rótulos decorativos pequenos.
- **Usar numeração `01 / 02 / 03`** onde o conteúdo não for uma sequência real (só usar numeração em etapas reais, como a linha do tempo de `Evolução`).
- **Usar gráficos enganosos:** zero gráficos 3D, zero pizza com mais de 5 fatias, zero eixo Y truncado em barras, zero cor única sem ícone/rótulo de reforço.

---

## 2. Tokens

Arquitetura em **2 camadas** (`better-colors`):
1. **Primitivos** (`--stone-*`, `--ember-*`, `--ruby-*`, `--ochre-*`, `--basil-*`, `--cobalt-*`): nomeiam matiz e passo. **Nunca aplicados diretamente em componentes.**
2. **Semânticos** (`--color-bg-*`, `--color-text-*`, `--color-border-*`, `--color-accent-*`, `--color-danger-*`, `--color-warning-*`, `--color-success-*`, `--color-info-*`): nomeiam o papel funcional. É a única camada consumida por componentes.

> **Regra de nomenclatura (`better-colors`):** `accent` identifica exclusivamente a cor da marca Minas Tchê; `primary` identifica exclusivamente hierarquia de texto (`--color-text-primary`). Nunca definir `--color-primary` e `--color-text-primary` simultaneamente.

> **Regra de alternância de tema (`better-colors`):** usar **um único mecanismo** — classe `.dark` no elemento `<html>` combinada com `color-scheme: light dark` (inicializada antes da hidratação). Nunca misturar parte dos tokens em `@media (prefers-color-scheme: dark)` e outra parte em `.dark`.

### 2.1 Paleta de Cores (HEX — Claro & Escuro)

#### Neutros e Superfícies

| Token Semântico | Papel | Claro (HEX) | Escuro (HEX) |
| :--- | :--- | :---: | :---: |
| `--color-bg-page` | Fundo principal da aplicação | `#F7F5F0` | `#11100E` |
| `--color-bg-surface` | Cards, tabelas e painéis principais | `#FFFFFF` | `#1B1916` |
| `--color-bg-subtle` | Cabeçalhos de tabela, poços, botões neutros | `#EFECE6` | `#26231F` |
| `--color-bg-raised` | Popovers, menus flutuantes, tooltips | `#FFFFFF` | `#302C27` |
| `--color-bg-rail` | Barra lateral fixa de navegação (âncora escura) | `#161311` | `#11100E` |
| `--color-text-primary` | Títulos, valores de KPI, texto principal | `#181512` | `#F5F2EC` |
| `--color-text-secondary` | Subtítulos, descrições, rótulos de eixos | `#575049` | `#C2BBB0` |
| `--color-text-muted` | Metadados secundários, timestamps, unidades | `#686058` | `#999186` |
| `--color-text-on-solid` | Texto sobre botões/badges sólidos | `#FFFFFF` | `#FFFFFF` |
| `--color-border-subtle` | Divisores internos e linhas de grade | `#E6E0D6` | `#2C2823` |
| `--color-border-default` | Contorno de superfícies e cards | `#D0C8BC` | `#403A33` |
| `--color-border-strong` | Bordas de inputs, selects e controles (WCAG 1.4.11) | `#857B70` | `#7A7268` |

#### Marca e Status (Separação OKLCH >= 15° Verificada)

Como a marca Minas Tchê usa **Brasa Vermilion** (`#B82914`, OKLCH `H = 31.4°`), o status de erro/perigo foi deslocado em matiz para **Ruby Rose** (`#B80F48`, OKLCH `H = 11.1°`, diferença `Δ = 20.3° >= 15°`) **e** recebe tratamento visual distinto (contornado + ícone `AlertOctagon` em ações destrutivas), impedindo que ações perigosas pareçam o botão primário.

| Token Semântico | Papel | Claro (HEX) | Escuro (HEX) | Matiz OKLCH (Claro) |
| :--- | :--- | :---: | :---: | :---: |
| `--color-accent-solid` | CTA primário único por visão, aba/estado principal | `#B82914` | `#C4321D` | `31.4°` |
| `--color-accent-solid-hover` | Hover do CTA primário | `#99200E` | `#AE2A17` | `31.5°` |
| `--color-accent-text` | Links de ação, destaque textual de marca | `#A62310` | `#F27B66` | `31.4°` |
| `--color-accent-subtle` | Fundo suave de destaque da marca | `#FDF1EE` | `#2D1814` | — |
| `--color-focus-ring` | Anel `:focus-visible` (`2px solid`, offset `2px`) | `#B82914` | `#F27B66` | `31.4°` |
| `--color-danger-solid` | Erro crítico, FEFO vencido/crítico (`Δ 20.3°`) | `#B80F48` | `#B80F48` | `11.1°` |
| `--color-danger-text` | Texto de erro / alerta crítico | `#9B0D3D` | `#F8719D` | `10.5°` |
| `--color-danger-subtle` | Fundo suave de alerta crítico | `#FFF0F5` | `#2D141D` | — |
| `--color-warning-solid` | Badge sólido de atenção / aprovação pendente (`Δ 23.1°`) | `#A15207` | `#A15207` | `54.5°` |
| `--color-warning-text` | Texto de atenção / selo `[PREENCHER]` | `#8A4506` | `#FBBF24` | `54.0°` |
| `--color-warning-graphic` | Traços/barras gráficas de pico/atenção (UI 3:1) | `#C26A0A` | `#FBBF24` | `58.0°` |
| `--color-warning-subtle` | Fundo suave de atenção / pendente | `#FEF7E6` | `#2B2111` | — |
| `--color-success-solid` | Resolvido IA, Stone pago, aprovado Geison/Lucas (`Δ 118.7°`) | `#15803D` | `#15803D` | `150.1°` |
| `--color-success-text` | Texto positivo / variação favorável | `#166534` | `#4ADE80` | `150.1°` |
| `--color-success-subtle` | Fundo suave positivo | `#ECFDF3` | `#12261A` | — |
| `--color-info-solid` | Coexistência WhatsApp, Yunes Adapter (`Δ 127.0°`) | `#1D4ED8` | `#2563EB` | `264.4°` |
| `--color-info-text` | Texto informativo técnico | `#1E40AF` | `#60A5FA` | `264.4°` |
| `--color-info-subtle` | Fundo suave informativo | `#EFF6FF` | `#142038` | — |

#### Paleta de Gráficos (Segura para Daltonismo — Máximo 5 Séries)

Sempre combinar cor com forma de marcador, estilo de linha (contínua vs tracejada) ou rótulo direto (`data-visualization`).

| Série | Uso Principal no Painel | Claro (HEX) | Escuro (HEX) | Contraste vs Superfície |
| :--- | :--- | :---: | :---: | :---: |
| `--color-chart-1` | Pedidos de retirada convertidos (série principal) | `#B82914` | `#F27B66` | `6.24:1` / `6.52:1` |
| `--color-chart-2` | Volume de conversas WhatsApp (inbound) | `#1D4ED8` | `#60A5FA` | `6.70:1` / `6.90:1` |
| `--color-chart-3` | Resolvido pela IA / Retirado e pago Stone | `#15803D` | `#4ADE80` | `5.02:1` / `10.07:1` |
| `--color-chart-4` | Janela de pico de sexta / Alerta FEFO | `#C26A0A` | `#FBBF24` | `3.92:1` / `10.51:1` |
| `--color-chart-5` | Baseline comparativo (média Ter–Qui, linha tracejada) | `#6B5B4D` | `#A89F94` | `6.50:1` / `6.73:1` |

### 2.2 Auditoria de Contraste WCAG 2.2 AA (Medida Matematicamente)

Todos os pares abaixo foram computados pela luminância relativa WCAG 2.1 (mínimos: **4.5:1** texto normal, **3.0:1** texto grande, bordas de controle, foco e marcas gráficas):

| Par (Foreground sobre Background) | Claro (Ratio) | Escuro (Ratio) | Requisito WCAG | Status |
| :--- | :---: | :---: | :---: | :---: |
| `text-primary` sobre `bg-page` | `16.69:1` (`#181512` / `#F7F5F0`) | `17.02:1` (`#F5F2EC` / `#11100E`) | >= 4.5:1 (AA) | PASS (AAA) |
| `text-primary` sobre `bg-surface` | `18.18:1` (`#181512` / `#FFFFFF`) | `15.70:1` (`#F5F2EC` / `#1B1916`) | >= 4.5:1 (AA) | PASS (AAA) |
| `text-secondary` sobre `bg-surface` | `7.93:1` (`#575049` / `#FFFFFF`) | `9.21:1` (`#C2BBB0` / `#1B1916`) | >= 4.5:1 (AA) | PASS (AAA) |
| `text-muted` sobre `bg-surface` | `6.17:1` (`#686058` / `#FFFFFF`) | `5.64:1` (`#999186` / `#1B1916`) | >= 4.5:1 (AA) | PASS |
| `text-muted` sobre `bg-page` / `bg-subtle` | `5.66:1` (`#686058` / `#F7F5F0`) | `5.03:1` (`#999186` / `#26231F`) | >= 4.5:1 (AA) | PASS |
| `border-strong` sobre `bg-surface` | `4.15:1` (`#857B70` / `#FFFFFF`) | `3.70:1` (`#7A7268` / `#1B1916`) | >= 3.0:1 (1.4.11) | PASS |
| `focus-ring` sobre `bg-surface` / `bg-page` | `6.24:1` / `5.73:1` | `6.52:1` / `7.06:1` | >= 3.0:1 (1.4.11) | PASS |
| `#FFFFFF` sobre `accent-solid` | `6.24:1` (`#FFFFFF` / `#B82914`) | `5.50:1` (`#FFFFFF` / `#C4321D`) | >= 4.5:1 (AA) | PASS |
| `accent-text` sobre `bg-surface` / `accent-subtle` | `7.32:1` / `6.62:1` | `6.52:1` / `6.23:1` | >= 4.5:1 (AA) | PASS |
| `#FFFFFF` sobre `danger-solid` | `6.56:1` (`#FFFFFF` / `#B80F48`) | `6.56:1` (`#FFFFFF` / `#B80F48`) | >= 4.5:1 (AA) | PASS |
| `danger-text` sobre `danger-subtle` | `7.56:1` (`#9B0D3D` / `#FFF0F5`) | `6.38:1` (`#F8719D` / `#2D141D`) | >= 4.5:1 (AA) | PASS |
| `#FFFFFF` sobre `warning-solid` | `5.64:1` (`#FFFFFF` / `#A15207`) | `5.64:1` (`#FFFFFF` / `#A15207`) | >= 4.5:1 (AA) | PASS |
| `warning-text` sobre `warning-subtle` | `6.70:1` (`#8A4506` / `#FEF7E6`) | `9.47:1` (`#FBBF24` / `#2B2111`) | >= 4.5:1 (AA) | PASS |
| `#FFFFFF` sobre `success-solid` | `5.02:1` (`#FFFFFF` / `#15803D`) | `5.02:1` (`#FFFFFF` / `#15803D`) | >= 4.5:1 (AA) | PASS |
| `success-text` sobre `success-subtle` | `6.76:1` (`#166534` / `#ECFDF3`) | `9.14:1` (`#4ADE80` / `#12261A`) | >= 4.5:1 (AA) | PASS |
| `#FFFFFF` sobre `info-solid` | `6.70:1` (`#FFFFFF` / `#1D4ED8`) | `5.17:1` (`#FFFFFF` / `#2563EB`) | >= 4.5:1 (AA) | PASS |
| `info-text` sobre `info-subtle` | `8.01:1` (`#1E40AF` / `#EFF6FF`) | `6.39:1` (`#60A5FA` / `#142038`) | >= 4.5:1 (AA) | PASS |
| Texto claro sobre `bg-rail` (`#161311`) | `18.50:1` (`#FFFFFF`) / `9.71:1` (`#C2BBB0`) | `17.02:1` / `9.99:1` | >= 4.5:1 (AA) | PASS (AAA) |

> **Regra de texto sobre transparência (`better-colors`):** nunca renderizar texto sobre tokens com alpha (`/50`, `rgba`). Sobre vídeo/imagem de hero, aplicar scrim sólido/gradiente escuro (`#11100E` a `>= 82%` atrás do texto) e validar o pior ponto.

### 2.3 Tipografia (Google Fonts via `next/font/google`)

Carregar apenas os pesos efetivamente usados (evita síntese falsa do navegador):

| Papel | Família (Google Fonts) | Pesos Carregados | Fallback Stack | Uso Restrito |
| :--- | :--- | :--- | :--- | :--- |
| `--font-display` | **Bricolage Grotesque** | `600`, `700` | `system-ui, sans-serif` | `<h1>`, `<h2>`, títulos de destaque e marcos de fase |
| `--font-sans` | **Plus Jakarta Sans** | `400`, `500`, `600`, `700` | `system-ui, sans-serif` | Interface, corpo, tabelas, botões, rótulos e badges |
| `--font-mono` | **JetBrains Mono** | `500`, `600`, `700` | `ui-monospace, monospace` | **Apenas** números de KPI, valores `R$`, porcentagens, horários, latências e códigos (`#MT-4821`, `YN-9012`) |

#### Escala Tipográfica (tamanhos em `rem`, `line-height` sem unidade, `letter-spacing` em `em`)

| Token / Papel | Tamanho | Line-Height | Peso | Tracking | Regras Obrigatórias |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `display-hero` (métrica focal Antes×Agora) | `2.5rem` (40px) | `1.1` | `700` | `-0.025em` | `font-variant-numeric: tabular-nums` |
| `heading-page` (`<h1>`, 1 por tela) | `1.75rem` (28px) | `1.2` | `700` | `-0.02em` | `text-wrap: balance`, sentence case |
| `heading-section` (`<h2>`) | `1.25rem` (20px) | `1.25` | `600` | `-0.015em` | `text-wrap: balance` |
| `heading-card` (`<h3>`) | `1rem` (16px) | `1.3` | `600` | `-0.01em` | Nunca menor que o corpo |
| `kpi-value` (valor principal em card KPI) | `1.875rem` (30px) | `1.15` | `700` | `-0.02em` | `--font-mono`, `tabular-nums`, `Intl.NumberFormat('pt-BR')` |
| `body-default` (parágrafos, alertas) | `0.9375rem` (15px) | `1.55` | `400` | `0` | `text-wrap: pretty`, medida máx. `65ch` |
| `ui-control` (botões, itens de menu, tabelas) | `0.875rem` (14px) | `1.4` | `500`–`600` | `0` | Inputs em mobile: `1rem` (`16px`) para evitar zoom no iOS Safari |
| `caption-meta` (legendas de gráfico, unidades) | `0.8125rem` (13px) | `1.4` | `500` | `0` | Peso `>= 400` sempre abaixo de `18px`; evitar ir abaixo de `12px` |

- **Suavização na raiz apenas:** aplicar `-webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale` somente no `<body>`, nunca em componentes individuais.
- **Pontuação tipográfica:** usar reticências reais `…` em estados de carregamento (`"Sincronizando…"`), aspas tipográficas em citações de mensagens e espaço inquebrável (`R$\u00A090,00`, `18\u00A0s`, `4\u00A0h`).

### 2.4 Espaçamentos, Grid, Raios e Sombras

- **Escala de espaçamento (base `4px`):**
  - `--space-1`: `4px` (micro-gap ícone/texto)
  - `--space-2`: `8px` (gap entre badges ou controles compactos)
  - `--space-3`: `12px` (padding interno compacto / gap de itens de lista)
  - `--space-4`: `16px` (padding padrão de células, inputs e espaçamento entre cards KPI)
  - `--space-5`: `20px` (padding interno de cards secundários)
  - `--space-6`: `24px` (padding de cards principais e gap vertical entre seções)
  - `--space-8`: `32px` (margem horizontal de container desktop e respiro entre grandes blocos)
  - `--space-12`: `48px` (respiro inferior da página)
- **Layout estrutural:**
  - Sidebar desktop fixa: `260px` (`w-[260px]`); área principal fluida com `max-w-[1360px]` centralizada.
  - Breakpoints responsivos: mobile `< 768px` (sidebar vira drawer com focus trap), tablet `768px–1279px` (grid 2 colunas para KPIs), desktop `>= 1280px` (grid 12 colunas).
- **Raios (`border-radius`) — hierárquicos, nunca um valor único para tudo:**
  - `--radius-xs`: `6px` — badges de status, selos `[PREENCHER]`/`[CONFIRMAR]`, tags de código.
  - `--radius-sm`: `8px` — botões padrão, inputs, selects, itens de navegação (evitar botões pill sem motivo).
  - `--radius-md`: `12px` — cards de KPI, linhas expansíveis, tooltips, caixas internas de prévia.
  - `--radius-lg`: `16px` — bloco de destaque principal, painéis de gráficos principais, modais e drawers.
  - `--radius-full`: `9999px` — exclusivamente pontos indicadores estáticos e avatares/iniciais.
- **Sombras e Elevação:**
  - **Modo Claro:** sombras quentes sutis acopladas à borda `--color-border-default`:
    - `--shadow-card`: `0 1px 2px rgba(24, 21, 18, 0.04), 0 8px 20px -12px rgba(24, 21, 18, 0.10)`
    - `--shadow-floating` (popovers/tooltips): `0 4px 12px -2px rgba(24, 21, 18, 0.10), 0 16px 32px -12px rgba(24, 21, 18, 0.16)`
    - `--shadow-drawer`: `-12px 0 36px -8px rgba(24, 21, 18, 0.22)`
  - **Modo Escuro:** a hierarquia vem da **luminância da superfície** (`#11100E` → `#1B1916` → `#26231F` → `#302C27`) + borda de `1px solid var(--color-border-default)` + sombra de ancoragem suave (`0 12px 28px -8px rgba(0, 0, 0, 0.45)` apenas em popovers e drawers).

---

## 3. Hierarquia de Informação

### Regra Inegociável de Densidade por Tela
- **No máximo 1 destaque principal** por aba (o elemento que ancora o olhar e responde à pergunta central daquela tela).
- **Entre 3 e 5 KPIs** por tela (faixa horizontal escaneável em uma única olhada — nunca ultrapassar 5 KPIs por aba).
- **1 única ação primária preenchida** (`--color-accent-solid`) por visão; ações secundárias usam superfície neutra ou contorno.
- **Máximo 2 níveis de contenção:** nunca aninhar 3 cards arredondados um dentro do outro.

### Camada 1 (Visível Imediatamente — Leitura em <= 3s)
1. **Shell de Comando Permanente:**
   - Sidebar esquerda: marca **Minas Tchê** ("Uberlândia · Retirada + Rodízio"), 7 abas de navegação com contadores discretos apenas para pendências reais (ex.: `3` compras pendentes, `2` repasses abertos) e assinatura discreta *ROV Soluções Inteligentes*.
   - Topbar fixa (`height: 64px`): título da aba (`<h1>`), seletor de cenário/período (`Sexta (Pico ~300)` | `Semana` | `30 dias`, refletido na URL via `?periodo=`), 2 botões de status clicáveis (**Integração Yunes** e **Integração Stone**) e alternador Claro/Escuro.
2. **1 Destaque Principal da Aba.**
3. **Faixa de 3 a 5 KPIs Principais** (`tabular-nums`).
4. **1 Bloco Analítico ou Operacional Primário** (gráfico principal ou fila de ação).

### Camada 2 (Escondida Até a Interação — Detalhes Sob Demanda)
Seguindo o mantra de Shneiderman (*Overview → Zoom & Filter → Details on Demand*):
- **Drawers laterais sob clique:** detalhes da `Integração Yunes` (latência simulada, botão de teste/ping no adapter mock, campos `[PREENCHER]`, flag `[CONFIRMAR]` rodízio) e `Integração Stone` (regras presenciais de balcão, 0% cobrança online).
- **Tooltips e tabela de dados sob demanda:** hover/foco nos gráficos revela detalhamento por horário/taxa de conversão/receita estimada; botão discreto `"Ver tabela de dados"` abre a representação tabular acessível do gráfico.
- **Memória de cálculo e ajuste inline:** nos cards de sugestão de compra (Fase 2), a memória detalhada (cobertura em dias, lotes em trânsito, justificativa de sexta) e o controle de ajuste de quantidade expandem sem poluir o resumo.
- **Prévias e transcrições:** texto exato das mensagens de Outbound, contexto resumido entregue ao humano em Repasses e detalhamento de cada etapa em Evolução ficam sob seleção ativa (apenas 1 item inspecionado por vez).

### Mapa Tela-a-Tela (7 Abas)

| Aba | 1 Destaque Principal | KPIs (3 a 5) | Escondido até Interação |
| :--- | :--- | :--- | :--- |
| **1. Visão Geral** ★ | Bloco **Antes vs Agora**: fila manual de `4 h` → `18 s` de resposta IA + receita recuperada na sexta `[PREENCHER]` | 4 KPIs: Pedidos do dia · Faturamento estimado · % Resolvido pela IA · Tempo médio de resposta | Tooltips do gráfico horário (17h–23h), filtros da Central de Alertas, detalhes do Pulso ao vivo |
| **2. Inbound** | Gráfico comparativo **Pedidos por Horário: Sexta (~300) vs Média Ter–Qui** (janela 19h–21h30 anotada) | 4 KPIs: Contatos WhatsApp · Tempo médio / p90 · Taxa de conversão · Ticket médio (`~R$ 90`) | Tooltip por hora, drill-down do funil até Stone, tabela completa do mix simulado `[PREENCHER]` |
| **3. Pedidos** | Quadro interativo da **Fila de Cozinha & Retirada** (faixa única: 100% Retirada Balcão · Stone presencial) | 4 KPIs: Na fila (Yunes) · No forno · Prontos p/ retirada · Retirados e pagos (Stone) | Detalhes completos de observações/bordas, seletor de bandeira Stone ao concluir, simulador de novo pedido |
| **4. Outbound** | Painel de **Reativação Ética (Base Própria)** dividido em Recorrentes no dia de costume e Promoções próprias | 4 KPIs: Enviados base própria · Pedidos recuperados · Faturamento gerado · Opt-out respeitado (`100%`) | Prévia real da mensagem WhatsApp, regra de disparo e histórico de opt-out |
| **5. Repasses** | Gráfico de tendência **Queda Semanal da Taxa de Repasse** (Sem 1 `31,5%` → Sem 4 `13,6%`) com marcos de ajuste | 4 KPIs: Taxa atual de repasse · Repasses abertos · Tempo médio de assumir · Motivo líder | Contexto entregue ao atendente no mesmo número, resolução/transformação em regra IA |
| **6. Estoque & Compras (Fase 2)** ★ | **Central de Aprovação de Compras** com selo `FASE 2` e banner inegociável: *"O agente SUGERE — nunca compra. Aprovação exclusiva Geison ou Lucas."* | 4 KPIs: Sugestões pendentes (R$) · Aprovado no turno (R$) · Lotes FEFO críticos (<= 3d) · Autonomia de compra (`0% auto`) | Ajuste inline de quantidade, justificativa de demanda/rodízio `[CONFIRMAR]`, filtros FEFO e trilha de auditoria |
| **7. Evolução do Agente** ★ | **Linha do Tempo Interativa das Fases (Fase 0 → Fase 3)** com inspetor da fase selecionada | 3 KPIs (da fase/simulação): Maturidade da automação · Pedidos recuperados/mês · Horas economizadas/mês | Detalhamento de rotina (Geison/Lucas/Taliene), dependências `[PREENCHER]` e controles do simulador mensal |

*(★ = Abas com maior investimento visual e narrativo, conforme prioridade do briefing.)*

---

## 4. Motion

Derivado integralmente de `emil-design-eng`, `frontend-design` e `web-design-guidelines`.

### Princípios
1. **Frequência dita o movimento:** o que o usuário aciona dezenas ou centenas de vezes por dia (atalhos de teclado, filtros rápidos de tabela, troca de cenário) **não** tem animação demorada — resposta imediata gera sensação de velocidade.
2. **Um propósito por animação:** só animar para dar continuidade espacial (drawer), confirmar toque (botão `:active`), indicar mudança de estado (aprovação Geison/Lucas) ou conduzir o olhar em um único momento editorial.
3. **Somente propriedades de compositor GPU:** animar exclusivamente `transform`, `opacity` e `clip-path`. **Nunca** animar `width`, `height`, `top`, `left`, `margin`, `padding` ou usar `transition: all`.
4. **Saída mais rápida que entrada** e **interrompível:** preferir transições CSS a `@keyframes` em elementos que podem ser acionados em sequência rápida (ex.: avançar pedidos ou aprovar compras).

### Tokens de Curvas e Durações

```css
:root {
  /* Curvas customizadas (nunca usar ease-in em UI) */
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);

  /* Durações (< 300ms na UI; exceções documentadas para drawers/modais/toasts) */
  --duration-press: 140ms;
  --duration-tooltip: 150ms;
  --duration-control: 180ms;
  --duration-enter: 240ms;
  --duration-exit: 180ms;
  --duration-drawer-in: 320ms;
  --duration-drawer-out: 240ms;
  --duration-toast: 360ms;
}
```

### Matriz de Uso (Scroll, Loops e Microinterações)

| Categoria | Quando Usar | Especificação Técnica | Quando NÃO Usar |
| :--- | :--- | :--- | :--- |
| **Microinterações** | Botões, cards clicáveis de fase, tabs, tooltips, popovers, badges de decisão | Botões: `:active { transform: scale(0.97); }` (`140ms var(--ease-out)`). Popovers: entrada a partir de `scale(0.95); opacity: 0` com `transform-origin` no gatilho (modais ficam no centro). Tooltips: delay inicial `300ms`, mas `0ms` (`data-instant`) ao passar entre tooltips vizinhos. Hovers com movimento **apenas** dentro de `@media (hover: hover) and (pointer: fine)`. | Nunca animar a partir de `scale(0)`. Nunca animar atalhos de teclado. |
| **Drawers & Overlays** | Drawers de `Integração Yunes`, `Integração Stone` e menu mobile | Deslize com `translateX(100%)` → `translateX(0)` usando `var(--ease-drawer)` (`320ms` entrada, `240ms` saída) + scrim em `opacity` + `overscroll-behavior: contain`. | Nunca usar animação bloqueante que impeça clicar em `Esc`/fechar no meio da transição. |
| **Animação por Scroll** | **Apenas** em blocos narrativos/editoriais abaixo da dobra (ex.: comparativo `Antes vs Fase 1 vs Fase 2` na aba `Evolução`, imagens editoriais) | `IntersectionObserver` com `{ once: true, margin: "-80px" }`. Revelação limpa por `clip-path: inset(0 0 100% 0)` → `inset(0 0 0 0)` (`420ms var(--ease-out)`) ou `translateY(8px)` + `opacity` com stagger curto não-uniforme (`0ms, 45ms, 80ms`). Nunca bloquear cliques durante o stagger. | **Proibida** em KPIs do topo, tabelas, fila de pedidos da cozinha, alertas e sugestões de compra (dados operacionais devem aparecer instantaneamente). |
| **Loops** | **Apenas** no vídeo ambiente de fundo do hero executivo (`assets/hero-oven-loop.mp4`) e no banner da aba `Evolução` (`assets/evolution-ember-pulse.mp4`) | `<video autoplay muted loop playsinline poster="...">`, velocidade ultra-lenta e baixo contraste para não competir com números; botão discreto de pausar/ocultar obrigatório (WCAG 2.2.2 para movimento > 5s junto a conteúdo); pausa automática em `document.hidden`. | **Zero** bolinhas pulsando, zero brilhos giratórios, zero loops em KPIs ou bordas de card. |

### Respeito Obrigatório a `prefers-reduced-motion`

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    scroll-behavior: auto !important;
  }
  .motion-enter,
  .motion-drawer,
  .motion-reveal {
    transform: none !important;
    clip-path: none !important;
    animation: fade-reduced 180ms ease forwards !important;
    transition: opacity 180ms ease, background-color 180ms ease, border-color 180ms ease !important;
  }
  .ambient-loop-video {
    display: none; /* exibe exclusivamente a imagem estática poster */
  }
}
```
Sob `prefers-reduced-motion: reduce`, remover toda translação, escala de entrada, `clip-path` e vídeo em loop — preservando apenas transições curtas de opacidade/cor que auxiliam a compreensão de estado e a imagem `poster` estática.

### Animação de entrada (`IntroGate`)
Abertura de marca executada uma vez por sessão (`sessionStorage['mt:intro-vista']`, sobreponível via `?intro=1` / `?intro=0`), sem dependências externas (`SVG + CSS + WAAPI + Web Audio API`) e com orçamento de bundle dedicado abaixo de `15 KB gzip` — detalhamento completo em [`docs/INTRO-ENTRADA.md`](docs/INTRO-ENTRADA.md):
- **Cores fixas da marca (independentes de tema):** basalto `--color-intro-basalt` (`#161311`), creme `--color-intro-cream` (`#EFE7DC`), vermelho da marca `--color-brand-red` (`#D84B37`), preto da marca `--color-brand-black` (`#232323`), e CTA `--color-intro-cta` (`#B82914`, contraste `6,24:1` com branco). Textos pequenos e botões secundários sobre `#D84B37` recebem base `#161311` para manter contraste WCAG AA.
- **Roteiro após clique em `Entrar`:**
  1. `porta` → fundo fotográfico de mármore escuro fosco e áspero gerado por IA (`public/assets/intro-marmore-desktop.webp` em paisagem; `public/assets/intro-marmore-mobile.webp` em telas `<=639px` ou retrato, sobre fallback `--color-intro-basalt` `#161311`, scrim radial leve e `preload` de alta prioridade no `<head>`), anel `#EFE7DC` girando a `30 s/volta`, monograma `#D84B37` só contornado (`25%` opacidade), botão `Entrar` em foco e botão de som (`localStorage['mt:intro-som']`, `aria-pressed`).
  2. `carregando` (`0 ms` a `>=1800 ms`, teto `6000 ms`) → anel acelera via `playbackRate` (`3,75×` = `8 s/volta`), traço do MT desenha aguardando `document.fonts.ready`, decode de `/assets/hero-oven-poster.webp` e decode de `/assets/intro-sizzle.mp3`; botão `Pular` + tecla `Esc` disponíveis.
  3. `aguardando` → se algum recurso passar de `1800 ms`, contorno pulsa (`0,6 <-> 1` em `1,2 s`).
  4. `impacto` (`T` a `T+700 ms`) → chiado (`GainNode 0,8`), círculo `#D84B37` expandindo do centro da logo (`420 ms var(--ease-out)`), MT preenchido em `#232323` (`120 ms`), pulso de escala (`1 -> 1,04 -> 1` em `180 ms`), 4 fios de vapor creme (`900 ms`, stagger `70 ms`) e anel escurecendo para `#232323` enquanto desacelera para parar alinhado a `0°` (`700 ms var(--ease-out)`).
  5. `pronto` (`T+700` a `T+1300 ms`) → pausa de leitura e anúncio `"Painel pronto"` em `aria-live`.
  6. `revelando` (`T+1300` a `T+1900 ms`) → `html[data-intro="revelando"]` libera `.tab-enter` e `.count-in` junto da íris circular fechando sobre o centro da logo (`600 ms cubic-bezier(0.77, 0, 0.175, 1)`); ao final desmonta a camada, libera `inert` do painel e leva o foco para `#conteudo`.
- **Movimento reduzido:** exibe diretamente o estado estático final em `#D84B37` + `#232323` (sem giro, traço, vapor ou círculo expansivo) e sai com fade de `300 ms` ao clicar em `Entrar`.

---

## 5. Componentes

### 5.1 Cards de KPI
- **Anatomia (máximo 3 informações):**
  1. Rótulo claro em *sentence case* (`--color-text-secondary`, `14px`) + selo `[PREENCHER]` discreto apenas se o número for simulado.
  2. Valor principal em `JetBrains Mono` `tabular-nums` (`30px`, `--color-text-primary`), formatado via `Intl.NumberFormat('pt-BR')`.
  3. Linha de contexto/delta comparativo com **ícone + texto** (ex.: seta para cima + `"+38% vs média Ter–Qui"` em `--color-success-text`; nunca só cor).
- **Restrições:** superfície única (`--color-bg-surface`, borda `1px solid var(--color-border-default)`, raio `12px`, padding `20px`). Sem sub-cards aninhados e sem ícones decorativos gigantes ocupando 30% do card.

### 5.2 Gráficos (`Recharts` em SVG)
Seguindo `data-visualization`:
- **Escolha por pergunta:**
  - Comparações por categoria/horário (ex.: Sexta vs Ter–Qui, Consumo vs Estoque): **Barras verticais ou horizontais** com **eixo Y iniciando obrigatoriamente em `0`**.
  - Tendência temporal (ex.: Conversas×Pedidos 17h–23h, Queda semanal de repasses): **Linha/Área** com proporção próxima a `16:9` e linha de referência anotando o insight (*"Pico 19h–21h30"*).
  - Proibido: 3D, pizza com >5 fatias, duplo eixo com escalas sem relação direta.
- **Hierarquia do container de gráfico:** título claro (`<h3>`) → subtítulo com a conclusão principal (*"Pico de sexta concentra 61% das retiradas entre 19h e 21h30"*) → legenda integrada/curta → gráfico com grade suave (`--color-border-subtle`) → rodapé com fonte/tag `[PREENCHER]` + botão `"Ver tabela"`.
- **Acessibilidade obrigatória:** `<svg role="img" aria-labelledby="chart-title chart-desc">` com `<title>` e `<desc>` descritivos, tooltips acionáveis por foco/teclado e fallback tabular alternativo para leitores de tela.
- **Performance:** manter `< 1000` elementos SVG por gráfico; caso uma série futura ultrapasse `1000` pontos, agregar ou migrar para Canvas.

### 5.3 Tabelas e Filas Operacionais
- **Alinhamento:** texto à esquerda (`text-align: start`), colunas numéricas/monetárias à direita com `tabular-nums`.
- **Cabeçalho:** fundo `--color-bg-subtle`, `position: sticky`, sem `ALL-CAPS` exagerado (13px semibold, tracking `0`), respeitando `scroll-margin-top` para elementos focados.
- **Truncamento seguro:** todo filho flexível com texto longo leva `min-w-0` + `truncate` ou `line-clamp-2`, sempre oferecendo forma de ler o conteúdo completo (expansão ou tooltip acessível).
- **Ações em linha (Pedidos & Compras):**
  - 1 único botão de avanço primário por item (ex.: `"Mover p/ forno"`, `"Confirmar retirada Stone"`, `"Aprovar (Geison)"`).
  - Ação de recusa/cancelamento sempre em estilo **contornado neutro ou `--color-danger-text`** com confirmação ou janela de desfazer (nunca destrutiva imediata sem reversão).

### 5.4 Navegação
- **Semântica estrita (`web-design-guidelines`):** `<button type="button">` para troca de aba/estado e ações; `<a href>` / `<Link>` para links externos ou rotas reais (suportando Cmd/Ctrl+clique). Nunca `<div onClick>`.
- **Estado refletido na URL:** aba ativa (`?aba=`), período selecionado (`?periodo=`) e filtro principal sincronizados com query params para permitir compartilhar exatamente a tela com Geison/Lucas.
- **Teclado e Foco:**
  - Primeiro elemento focável da página: link `"Pular para o conteúdo principal"` (visível ao focar).
  - Todo elemento interativo exibe `:focus-visible` (`outline: 2px solid var(--color-focus-ring); outline-offset: 2px`). Nunca `outline: none` sem substituto verificado.
  - Em abas (`role="tablist"` / `role="tab"`), suportar setas esquerda/direita + `Home`/`End` ou links nativos claros.
  - Botões apenas com ícone exigem `aria-label`; ícones decorativos levam `aria-hidden="true"`.
  - Toque: `touch-action: manipulation` e área de clique mínima `40×40px` em desktop / `44×44px` em mobile.

### 5.5 Estados Vazio, Carregando e Erro
Seguindo `frontend-design` e `web-design-guidelines`:
- **Estado Vazio (convite à ação, nunca tela morta):**
  - Ícone discreto (`24px`, `aria-hidden="true"`), título curto objetivo (ex.: `"Nenhum repasse pendente no balcão"`), frase de contexto (`"A IA resolveu todos os atendimentos ativos desta janela."`) e 1 ação útil (ex.: `"Ver histórico resolvido"`).
- **Estado Carregando (zero salto de layout / CLS):**
  - Skeletons com as **exatas dimensões** dos cards/gráficos finais, preenchidos com `--color-bg-subtle` e transição sutil (estático sob `prefers-reduced-motion`).
  - Em ações disparadas pelo usuário (ex.: ping no `YunesAdapter` ou envio de pedido simulado): botão permanece habilitado até o clique, troca rótulo para verbo ativo com reticências tipográficas (`"Testando Yunes…"`) e anuncia conclusão em região estável `role="status"` / `aria-live="polite"`.
- **Estado de Erro (direto, na voz da interface, sem desculpas vazias):**
  - Explicar exatamente o que falhou e o próximo passo acionável: ex. `"Sem resposta do adapter Yunes. O pedido #MT-4821 foi mantido na fila local — tente reenviar ou confirme manualmente no balcão."`
  - Usar `--color-danger-subtle` + borda `--color-danger-solid` + ícone `AlertOctagon` + anúncio via `role="alert"` (para erros globais) ou `aria-describedby` + `aria-invalid="true"` (em campos de formulário, ex.: ajuste de quantidade de compra).

### 5.6 Assistente Operacional Embutido (IA + Human-in-the-Loop)
Derivado de `human-in-the-loop-design` e `better-accessibility` (detalhado em `docs/IA-NO-PAINEL.md`):
- **Abertura e foco:** botão discreto na topbar (`Assistente ⌘K`) + atalho global `⌘K` / `Ctrl+K`, abrindo drawer lateral com `FocusTrapDrawer`, `Escape` para fechar e restauração de foco ao gatilho.
- **Privacidade visível:** faixa superior do drawer indica explicitamente `"Contexto sem dados pessoais (PII)"` e permite selecionar o operador (`Lucas (Gestor)` / `Geison (Dono)`).
- **Três estilos visuais de card (nunca misturar níveis):**
  - **`Auto` (`--color-info-*`):** leitura, navegação (`?aba=`), troca de período (`?periodo=`) e filtros — executados imediatamente com registro `IA` no `"Pulso da operação"`.
  - **`Confirmar` (`--color-warning-*` → `--color-success-*` ao confirmar):** exibe o impacto exato da decisão (código do pedido/repasse/insumo, antes → depois) com botões explícitos `Confirmar como Lucas/Geison` e `Cancelar`. Nunca auto-executa.
  - **`Somente humano` (`--color-danger-*` + ícone `Lock`):** bloqueio inegociável para `aprovar_compra` e `recusar_compra` (*"O agente sugere, nunca compra"*), oferecendo apenas atalho de navegação para a aba `Estoque`.
- **Estados obrigatórios:** estado vazio com chips contextuais por aba, streaming progressivo em `role="log" aria-live="polite"`, e estado de erro em `role="alert"` com ação `"Tentar novamente"`.

---

## 6. Prompts para o Google Flow

Todos os assets abaixo devem ser gerados no **Google Flow** (Veo / Imagen), otimizados antes do commit (WebP para imagens; MP4 H.264 comprimido `< 4 MB` + imagem `poster` WebP para vídeos) e salvos em `public/assets/`. **Nenhum asset deve conter texto, letras, números ou logotipos gerados pela IA.**

> **Assets já presentes em `public/assets/`:** `hero-oven-loop.mp4`, `hero-oven-poster.webp`, `surface-stone-grain.webp`, `surface-basalt-grain.webp`, `counter-pickup-editorial.webp`, `phase2-ingredients-still.webp`, `evolution-peel-loop.mp4` e `evolution-peel-poster.webp`. Os Assets 6, 7 e 8 abaixo estão prontos para geração no Google Flow; até lá, as abas `Atendimento`, `Reativação` e `Repasses` utilizam `BannerMedia` em modo `textureOnly` sobre `surface-basalt-grain.webp`.

### Asset 1 — Fundo Ambiente do Hero Executivo ("O Cérebro")
- **Arquivo esperado:** `public/assets/hero-oven-loop.mp4` (+ quadro estático `public/assets/hero-oven-poster.webp`)
- **Proporção:** `16:9`
- **Duração:** `8 seconds`
- **Loop perfeito:** **Sim** (seamless loop — primeiro e último frame idênticos em movimento e exposição)
- **Paleta a respeitar:** `#11100E` (basalto/sombras dominantes), `#1B1916` (pedra refratária), `#B82914` (brasa contida), `#C26A0A` (reflexo âmbar suave nas bordas das brasas)
- **Onde entra no painel:** Fundo discreto do card escuro executivo **"Antes vs Agora"** na aba `Visão geral`, atrás de um scrim escuro à esquerda garantindo contraste `>= 10:1` para o texto. Exibido com `<video autoplay muted loop playsinline poster="/assets/hero-oven-poster.webp">`, botão discreto de pausa (WCAG 2.2.2) e substituição automática pelo `poster` sob `prefers-reduced-motion: reduce`.
- **Prompt (Google Flow — English):**
  > Ultra-slow, meditative architectural close-up inside a contemporary stone wood-fired pizza oven at night, camera completely locked on a tripod. The left 60% of the frame is deep, clean volcanic charcoal shadow (#11100E and #1B1916) providing calm negative space for white UI typography. On the right third, glowing embers and quiet low flames breathe gently over dark firebrick in deep vermilion red (#B82914) and muted ochre amber (#C26A0A), with subtle heat shimmer and a few tiny rising sparks that fade smoothly. Editorial cinema photography, anamorphic soft bokeh, matte natural film grain, moody controlled lighting, zero smoke haze obscuring clarity, no people, no food, no text, no logos, seamless perfect 8-second loop.

---

### Asset 2 — Textura Mineral Sutil (Claro & Escuro)
- **Arquivos esperados:** `public/assets/surface-stone-grain.webp` (Claro) e `public/assets/surface-basalt-grain.webp` (Escuro)
- **Proporção:** `1:1` (2048×2048px, repetição contínua / seamless tile)
- **Duração:** Estático (imagem)
- **Loop perfeito:** **Sim (espacial / seamless tileable)**
- **Paleta a respeitar:**
  - Claro: `#F7F5F0`, `#EFECE6`, `#D0C8BC`
  - Escuro: `#11100E`, `#1B1916`, `#2C2823`
- **Onde entra no painel:** Camada `background-image` em `.page-texture` (claro e `.dark`), `.rail-texture` (sidebar) e `.media-banner__texture` (banners de texto sobre basalto).
- **Prompt — Variante Clara (Google Flow — English):**
  > Minimalist overhead macro photograph of fine honed warm limestone surface, ultra-subtle mineral grain, evenly lit soft diffused studio light with zero harsh shadows or vignettes. Flat uniform tone palette strictly within pale warm stone #F7F5F0, #EFECE6, and hairline specks of #D0C8BC. Seamless tileable texture, clean architectural material finish, high resolution, no cracks, no patterns, no text, no objects.
- **Prompt — Variante Escura (Google Flow — English):**
  > Minimalist overhead macro photograph of matte honed dark volcanic basalt stone surface, ultra-subtle mineral micro-grain, soft even directional studio light with zero specular glare or vignette. Flat uniform dark tone palette strictly within charcoal #11100E, #1B1916, and faint mineral dust #2C2823. Seamless tileable texture, refined architectural material finish, no cracks, no geometric lines, no text, no objects.

---

### Asset 3 — Editorial de Retirada no Balcão + Stone
- **Arquivo esperado:** `public/assets/counter-pickup-editorial.webp`
- **Proporção:** `16:9`
- **Duração:** Estático (imagem)
- **Loop perfeito:** Não
- **Paleta a respeitar:** `#181512`, `#EFECE6`, `#B82914`, `#15803D` (toque sutil no terminal verde de pagamento presencial), `#C26A0A` (luz quente de restaurante)
- **Onde entra no painel:** Cabeçalho visual do drawer **Integração Stone** e banner informativo da aba **Pedidos** reforçando visualmente *"100% retirada no balcão · Pagamento presencial na maquininha"*.
- **Prompt (Google Flow — English):**
  > Contemporary editorial hospitality photograph of an artisan pizzeria pickup counter on a busy Friday evening. Natural kraft pizza boxes neatly stacked on a dark stone countertop (#181512 and #26231F) beside an understated matte green contactless card payment terminal (#15803D) resting in soft foreground focus. Warm tungsten pendant lighting casts subtle amber highlights (#C26A0A) and hints of deep vermilion terracotta accents (#B82914) in the softly blurred wood-fired kitchen background. Shallow depth of field, 50mm lens, authentic documentary style, clean composition with calm upper area, no visible brand logos, no readable text or numbers on boxes or screen, no delivery bags, no clutter.

---

### Asset 4 — Natureza-Morta Editorial de Insumos (Fase 2 — Estoque & Compras)
- **Arquivo esperado:** `public/assets/phase2-ingredients-still.webp`
- **Proporção:** `21:9` (panorâmico)
- **Duração:** Estático (imagem)
- **Loop perfeito:** Não
- **Paleta a respeitar:** `#161311` (ardósia escura), `#F7F5F0` (farinha/muçarela), `#B82914` (tomates San Marzano), `#15803D` (manjericão fresco), `#C26A0A` (azeite)
- **Onde entra no painel:** Banner de topo da aba **Estoque e compras (Fase 2)**, comunicando ficha técnica, perecibilidade FEFO e controle de insumos.
- **Prompt (Google Flow — English):**
  > Wide panoramic 21:9 editorial still-life photograph from a 45-degree angle on a dark matte slate workbench (#161311). Arranged with deliberate precision on the right half of the frame: a small stainless kitchen scale, fresh mozzarella fior di latte (#F7F5F0), ripe deep-red San Marzano tomatoes (#B82914), vibrant green fresh basil leaves (#15803D), a dusted mound of fine pizza flour, and a glass cruet of golden olive oil (#C26A0A). Left half of the frame remains clean, uncluttered dark slate for high-contrast overlay text. Crisp directional softbox lighting from the right, Michelin kitchen documentary aesthetic, hyper-detailed textures, no text, no labels, no logos, no clutter.

---

### Asset 5 — Pá de Forno em Movimento (Banner da Aba Evolução do Agente)
- **Arquivo esperado:** `public/assets/evolution-peel-loop.mp4` (+ quadro estático `public/assets/evolution-peel-poster.webp`)
- **Proporção:** `21:9` (panorâmico)
- **Duração:** `6 seconds`
- **Loop perfeito:** **Sim** (seamless loop)
- **Paleta a respeitar:** `#11100E` (fundo profundo), `#26231F` (trilhas sutis), `#B82914` (brasa principal), `#C26A0A` (luz âmbar quente), `#4ADE80` (acento opcional de convergência)
- **Onde entra no painel:** Fundo sutil do cabeçalho escuro da aba **Evolução do agente**, com botão discreto de pausa e fallback automático para `evolution-peel-poster.webp` sob `prefers-reduced-motion: reduce`.
- **Prompt (Google Flow — English):**
  > Ultra-clean, slow architectural cinema shot in 21:9 widescreen inside a dark artisan pizzeria hearth (#11100E and #1B1916). On the right third of the frame, a wooden pizza peel rests near warm glowing embers (#B82914 and #C26A0A) with serene, rhythmic heat shimmer and gentle dust motes catching warm tungsten edge light. The left 65% of the frame stays quiet, deep dark volcanic stone for crisp white UI typography. Matte editorial film grain, locked camera, zero neon purple, no text, no numbers, no logos, seamless 6-second loop.

---

### Asset 6 — Editorial de Pico de Sexta (Banner da Aba Atendimento / Inbound) *(Pendente de geração)*
- **Arquivo esperado:** `public/assets/inbound-peak-editorial.webp`
- **Proporção:** `16:9`
- **Duração:** Estático (imagem)
- **Loop perfeito:** Não
- **Paleta a respeitar:** `#11100E` (sombra profunda à esquerda), `#1B1916` (bancada de pedra), `#B82914` (calor de forno ao fundo), `#C26A0A` (iluminação quente pendente), `#F5F2EC` (farinha e massa)
- **Onde entra no painel:** Banner escuro de destaque da aba **Atendimento (`InboundTab`)**, substituindo o modo `textureOnly` sobre `surface-basalt-grain.webp` assim que gerado.
- **Prompt (Google Flow — English):**
  > Moody editorial hospitality photograph of an artisan wood-fired pizzeria prep line during a calm, well-orchestrated Friday night rush. The left 55% of the frame falls into clean, deep volcanic charcoal shadow (#11100E and #1B1916) providing quiet negative space for white UI typography. On the right side, freshly stretched pizza dough dusted with pale flour (#F5F2EC) rests on a dark slate counter, warmly lit by overhead amber tungsten pendants (#C26A0A) with a soft out-of-focus vermilion oven glow (#B82914) in the background. Documentary 50mm photography, shallow depth of field, matte natural film grain, zero clutter, no visible screens or phones with text, no logos, no readable text.

---

### Asset 7 — Hospitalidade de Casa Cheia (Banner da Aba Reativação / Outbound) *(Pendente de geração)*
- **Arquivo esperado:** `public/assets/outbound-warmth-editorial.webp`
- **Proporção:** `16:9`
- **Duração:** Estático (imagem)
- **Loop perfeito:** Não
- **Paleta a respeitar:** `#11100E` (sombra esquerda para scrim), `#26231F` (madeira escura de mesa), `#C26A0A` (luz acolhedora âmbar), `#B82914` (molho/brasa contida), `#15803D` (manjericão fresco)
- **Onde entra no painel:** Banner escuro de destaque da aba **Reativação (`OutboundTab`)**, comunicando hospitalidade cordial para clientes da casa, substituindo `textureOnly` assim que gerado.
- **Prompt (Google Flow — English):**
  > Warm, understated editorial photograph of a corner table inside a contemporary Brazilian artisan pizzeria in early evening before peak service. The left 60% of the frame is calm deep charcoal shadow (#11100E and #26231F) reserving unobstructed negative space for white UI copy. On the right third, a freshly baked wood-fired pizza slice on dark stoneware with fresh basil leaves (#15803D) and a small ceramic olive oil cruet catches soft golden amber candlelight (#C26A0A) and subtle terracotta warmth (#B82914). Quiet, inviting hospitality mood, 85mm lens, shallow depth of field, matte cinema grain, no people faces, no smartphones, no text, no logos.

---

### Asset 8 — Balcão em Coexistência Humana (Banner da Aba Repasses / Handoffs) *(Pendente de geração)*
- **Arquivo esperado:** `public/assets/handoffs-counter-editorial.webp`
- **Proporção:** `16:9`
- **Duração:** Estático (imagem)
- **Loop perfeito:** Não
- **Paleta a respeitar:** `#11100E` (basalto esquerdo), `#1B1916` (pedra de balcão), `#15803D` (acento sutil de prontidão/coexistência), `#C26A0A` (luz pendente quente), `#EFECE6` (detalhes claros naturais)
- **Onde entra no painel:** Banner escuro de destaque da aba **Repasses (`HandoffsTab`)**, reforçando a passagem imediata e humana no balcão sem trocar de número, substituindo `textureOnly` assim que gerado.
- **Prompt (Google Flow — English):**
  > Minimalist documentary hospitality photograph of an artisan pizzeria front counter desk at dusk, shot slightly off-angle with calm negative space across the left 60% in deep charcoal shadow (#11100E and #1B1916) for white UI typography. On the right third, a matte dark stone reception counter holds an open linen-bound reservation ledger, a warm brass bell, and a clean ceramic espresso cup under soft amber pendant lighting (#C26A0A) with a muted dark emerald ceramic vase (#15803D) adding subtle balance. Composed, human, attentive service atmosphere, 50mm lens, natural film grain, no faces, no readable writing, no logos, no clutter.

