# Animação de entrada — Painel Operacional Minas Tchê

Documentação técnica da tela de entrada (`IntroGate`), arquitetura sem flash em Next.js 16.5 (`cacheComponents: true`), áudio em Web Audio API, acessibilidade e guia de manutenção.

---

## 1. Arquivos envolvidos

| Arquivo | Papel |
| :--- | :--- |
| `src/components/brand/MinasTcheLogo.tsx` | Componente SVG inline com `<g id="ring">` e `<g id="monogram">` usando as strings `d` copiadas sem alteração de `public/brand/minas-tche-logo.svg` (`viewBox="-200 -200 400 400"`, `11.137` + `482` caracteres). |
| `src/components/BrandMark.tsx` | `MinasTcheMark` atualizado na sidebar do painel: quadrado arredondado vermelho da marca (`#D84B37`) com monograma preto (`#232323`) reutilizando `MONOGRAM_PATH_D`. |
| `src/app/icon.svg` | Favicon com o mesmo visual oficial da marca (`#D84B37` + `#232323`). |
| `src/lib/intro.ts` | Constantes de tempo, script inline pré-hidratação (`INTRO_PREHYDRATION_SCRIPT`), leitura de parâmetros/storage (`mt:intro-vista`, `mt:intro-som`), espera de fontes e `hero-oven-poster.webp`, e helpers de Web Audio API. |
| `src/components/intro/IntroGate.tsx` | Camada fixa de entrada (`IntroGate`) sobre o painel e envoltório (`IntroShell`) que gerencia `data-intro`, atributo `inert`, estados da animação e foco pós-entrada em `#conteudo`. |
| `public/assets/intro-marmore-desktop.webp` | Fundo da porta em telas paisagem (`2560×1440`, `243,6 KB`, gerado por IA e calibrado para luminância próxima de `#161311`). |
| `public/assets/intro-marmore-mobile.webp` | Recorte retrato `9:16` da mesma placa de mármore (`1080×1920`, `149,2 KB`) para telas estreitas/retrato. |
| `src/app/layout.tsx` | Injeta `INTRO_PREHYDRATION_SCRIPT` no `<head>`, pré-carrega os WebPs com `ReactDOM.preload` (`fetchPriority="high"` e `media` exclusivos) e envolve `{children}` em `<IntroShell>`. |
| `src/app/globals.css` | Tokens `--color-intro-basalt`, `--color-intro-cream`, `--color-intro-cta`, `--color-brand-red`, `--color-brand-black`; `.intro-gate__basalt` com imagem de mármore + fallback `#161311` + scrim radial leve; regra pré-hidratação `html[data-intro="pular"]`; retenção sincronizada de `.tab-enter` / `.count-in`; overrides de `@media (prefers-reduced-motion: reduce)`. |

---

## 2. Máquina de estados e roteiro de tempos

A máquina de estados em `IntroGate` segue estritamente:

```
porta ──(clique em Entrar)──▶ carregando ──(se >=1800ms sem prontidão)──▶ aguardando
                                  │                                           │
                                  └──────(tudo pronto OU 6000ms máx.)─────────┘
                                                      ▼
                                                  impacto (T)
                                                      ▼ (T+700ms)
                                                   pronto
                                                      ▼ (T+1300ms)
                                                  revelando
                                                      ▼ (T+1900ms)
                                                     fim (unmount + foco em #conteudo)
```

### Tempos exatos a partir do clique em **Entrar**

| Fase / Marco | Janela | Comportamento visual, sonoro e de acessibilidade |
| :--- | :--- | :--- |
| **`porta`** | Antes do clique | Parede de mármore escuro fosco e áspero (`intro-marmore-desktop.webp` ou recorte retrato `intro-marmore-mobile.webp` com `background-size: cover`, fallback `#161311` e scrim radial leve `8% → 28%`). Logo centralizada (`min(56vmin, 420px)` no desktop, `min(72vw, 420px)` em telas `<=639px`). Anel `#EFE7DC` girando a `30 s/volta` (WAAPI). Monograma apenas contornado (`#D84B37`, `stroke-width: 2.6`, `25%` de opacidade). Botão `Entrar` (`#B82914`, branco, `>=44px` altura) com foco inicial + legenda `"Central IA · Painel da operação"`. Botão `Som ligado/desligado` (`aria-pressed`) no canto superior direito. |
| **`carregando`** | `0 ms` a `>=1800 ms` | Região recebe `aria-busy="true"` e anuncia `"Carregando painel…"` via `aria-live="polite"`. Botão `Entrar` some em `150 ms`; em `150 ms` entra o botão `Pular` (tecla `Esc` também pula). O anel acelera suavemente de `1×` (`30 s`) para `3,75×` (`8 s/volta`) via `playbackRate` sem salto de ângulo. O contorno do monograma desenha de `0%` a `100%` (`stroke-dasharray`/`getTotalLength`), mantendo teto de `~94%` enquanto as dependências reais não concluem (`document.fonts.ready`, decode de `/assets/hero-oven-poster.webp` e `AudioBuffer` decodificado, cada um com timeout de `3500 ms` e teto global de `6000 ms`). |
| **`aguardando`** | `>1800 ms` até pronto (máx. `6000 ms`) | Caso algum recurso ainda esteja pendente após `1800 ms`, o traço pulsa suavemente entre opacidade `0,6` e `1,0` em ciclo de `1,2 s` até a conclusão ou o timeout máximo de `6000 ms`. |
| **`impacto` (`T`)** | `T` a `T+700 ms` | No mesmo frame: (1) dispara `intro-sizzle.mp3` via `BufferSource -> GainNode(0.8)` se o som estiver ligado e decodificado; (2) monograma preenche em `#232323` e remove o contorno em `120 ms` (`var(--ease-out)`); (3) círculo vermelho `#D84B37` se expande do centro da logo até o canto mais distante da viewport em `420 ms` (`var(--ease-out)`); (4) logo aplica `scale(1 -> 1.04 -> 1)` em `180 ms`; (5) anel muda de `#EFE7DC` para `#232323` em `200 ms` e desacelera do ângulo atual até parar alinhado em `0°` em `700 ms` (`"MINAS TCHÊ"` no topo); (6) 4 fios de vapor creme (`blur(2.5px)`) sobem do topo do MT (`translateY 0 -> -70px`, `scaleX 1 -> 1.3`, opacidade `0 -> 0.7 -> 0` em `900 ms`, escalonados de `70 em 70 ms`). |
| **`pronto`** | `T+700 ms` a `T+1300 ms` | Pausa de leitura de `600 ms` com a marca oficial completa em `#D84B37` + `#232323` e anúncio `"Painel pronto"` na região `aria-live`. |
| **`revelando`** | `T+1300 ms` a `T+1900 ms` | `html[data-intro]` alterna para `"revelando"`, liberando imediatamente as animações de entrada do painel (`.tab-enter` e `.count-in`) sincronizadas com a abertura. Simultaneamente, toda a camada fecha em íris circular centrada na logo até `0px` em `600 ms` (`cubic-bezier(0.77, 0, 0.175, 1)`). |
| **`fim`** | `T+1900 ms` | Grava `sessionStorage['mt:intro-vista'] = '1'`, oculta e desmonta o `IntroGate` do DOM, remove `inert` do `[data-intro-app-shell]` e move o foco (via `useEffect` pós-commit) para `<main id="conteudo">`. |

---

## 3. Persistência, parâmetros de URL e pré-hidratação (Next.js 16.5)

### Chaves de armazenamento (todas protegidas com `try/catch`)
- `sessionStorage['mt:intro-vista']`: gravada como `'1'` ao completar ou pular a intro. Recarregar a aba na mesma sessão pula a camada imediatamente sem flash.
- `localStorage['mt:intro-som']`: persiste a preferência de som (`'1'` ligado por padrão, `'0'` desligado). O botão superior direito reflete o estado via `aria-pressed`.

### Parâmetros de URL
- `?intro=0`: pula a entrada mesmo na primeira abertura da sessão.
- `?intro=1`: força a exibição da entrada mesmo quando `mt:intro-vista` já está gravada na sessão.

> **Detalhe de navegação interna (`router.replace`):** `readInitialShouldSkipIntro()` memoriza em módulo a decisão inicial por carregamento de documento. Assim, trocar de aba no painel preservando `?intro=1` na query string não reabre a intro durante o uso.

### Arquitetura sem FOUC + `cacheComponents: true`
1. Como o projeto usa `cacheComponents: true` em `next.config.ts`, o `RootLayout` permanece estático e cacheável: o servidor envia `<IntroShell>` com a porta visível no primeiro pixel (SSR snapshot `initialSkip = false`).
2. Um script síncrono bloqueante inline no `<head>` (`INTRO_PREHYDRATION_SCRIPT`) roda antes da primeira pintura e seta `data-intro="pular"` no `<html>` quando `?intro=0` ou `mt:intro-vista` estiver presente (ou `"ativo"` caso contrário).
3. A regra CSS `html[data-intro="pular"] [data-intro-gate] { display: none !important; }` esconde a porta instantaneamente antes de qualquer pintura, evitando flash em recargas, enquanto `useSyncExternalStore` hidrata sem divergência com o servidor.
4. Enquanto `IntroGate` está montado, `[data-intro-app-shell]` recebe `inert` (React 19), bloqueando foco de teclado e leitura por leitores de tela no painel subjacente.
5. Enquanto `html[data-intro="ativo"]`, `.tab-enter` e `.count-in` permanecem ocultos (`animation: none !important; opacity: 0`) e são iniciados apenas no instante em que `data-intro` passa para `"revelando"`.

---

## 4. Áudio (Web Audio API)

- **Pré-busca antecipada:** Ao montar a porta, `fetchIntroAudioBuffer` baixa `/assets/intro-sizzle.mp3` (`ArrayBuffer`).
- **Desbloqueio no gesto:** No `onClick` de **Entrar**, `unlockAndDecodeIntroAudio` cria/retoma sincronamente o `AudioContext` singleton antes de qualquer `await` e decodifica uma cópia (`arrayBuffer.slice(0)`) via `decodeAudioData` (com timeout próprio de `3500 ms` no modo completo ou `900 ms` em movimento reduzido).
- **Reprodução sincronizada:** No frame exato de **`impacto`**, `playIntroSizzle` conecta `AudioBufferSourceNode -> GainNode(0.8) -> ctx.destination` e dispara `start(0)`.
- **Resiliência:** Erros de rede, bloqueios de `AudioContext`, ausência de suporte ou áudio corrompido falham silenciosamente (retornando `null`), sem bloquear a transição nem registrar erros no console.

---

## 5. Acessibilidade e `prefers-reduced-motion: reduce`

- Região semântica `role="region"` com `aria-label="Entrada do painel"` e `aria-busy` dinâmico durante `carregando`/`aguardando`.
- Região `role="status"` (`aria-live="polite" aria-atomic="true"`) anuncia `"Carregando painel…"` ao iniciar e `"Painel pronto"` ao atingir o estado completo.
- Foco inicial em **Entrar**; foco migra para **Pular** após `150 ms` de carregamento (ou tecla `Esc`); foco final vai para `#conteudo` apenas depois que React remove `inert` no `useEffect` pós-commit.
- **Sob `prefers-reduced-motion: reduce`:**
  - Não há rotação do anel, desenho progressivo do traço, escala de pulso, círculo expansivo nem fios de vapor.
  - A porta já exibe a marca final oficial (`#D84B37` fundo, `#232323` anel e monograma preenchido).
  - Controles pequenos (`Som ligado/desligado` e legenda `"Central IA · Painel da operação"`) ganham apoio escuro em `#161311` para garantir contraste acima de `14:1` (já que branco/preto sobre `#D84B37` têm razão `4,22:1` e `3,73:1`), mantendo 0 violações WCAG 2.1 AA no Axe.
  - Ao clicar em **Entrar**, aguarda até `900 ms` pela decodificação do som, reproduz o chiado (se habilitado) e realiza fade-out simples de `300 ms`.

---

## 6. Guia rápido de manutenção (fundo, áudio e marca)

### Fundo de mármore escuro (gerado por IA)
- **Origem:** Imagem gerada via ferramenta de geração por IA (`generate_image` via subagente `image-generator` do Antigravity, modelo `gemini-3.1-flash-image`), escolhida a **Candidata 2** entre 3 candidatas arquivadas em `.orq/prints/intro/fundo/candidata-{1,2,3}.jpg`.
- **Prompt usado (Candidata 2):**
  > `Overhead flat frontal close-up photograph of a raw rough-honed dark espresso-black marble stone wall (#161311 tonal range), matte tactile unpolished mineral texture with subtle micro-pores and coarse stone grain. Subtle organic low-contrast muted umber and dusty taupe hairline veining dispersed gently near the sides, calm uniform middle zone. Flat even diffused lighting, no glossy reflections, no bright highlights, no gold metallic veins, no strong shadows or vignetting, no perspective distortion, no objects, no text, no frame, 16:9.`
- **Arquivos finais e calibração (Pillow + UnsharpMask + WebP `method=6`):**
  - Desktop (`public/assets/intro-marmore-desktop.webp`): `2560×1440` (recorte 16:9 central), `243,6 KB` (`q=86`), luminância média `0,00674` (alvo `#161311` = `0,00677`).
  - Mobile/Retrato (`public/assets/intro-marmore-mobile.webp`): `1080×1920` (recorte `9:16` deslocado em `x=120` para manter veios discretos na borda e centro calmo), `149,2 KB` (`q=88`), luminância média `0,00763`.
  - **Contraste AA medido diretamente nos pixels renderizados (mármore + scrim radial leve):** legenda `"Central IA · Painel da operação"` em `#EFE7DC` atinge `15,80:1` na média (`15,07:1` no percentil 99) no desktop e `15,30:1` (`14,14:1` no p99) no mobile; botão `Entrar` mede `5,96:1` texto-sobre-fundo (`6,24:1` teórico) e `3,11:1` botão-sobre-mármore.
- **Como trocar o fundo:**
  1. Gere/prepare novas imagens calibradas próximas ao tom `#161311` e exporte nos caminhos `public/assets/intro-marmore-desktop.webp` (`2560×1440`, ideal ≤ 250 KB) e `public/assets/intro-marmore-mobile.webp` (`1080×1920`, ideal ≤ 160 KB).
  2. Se alterar nomes ou rotas, atualize ambos os URLs tanto em `.intro-gate__basalt` (`src/app/globals.css`) quanto nas chamadas `preload(...)` de `src/app/layout.tsx`.
  3. Revalide o contraste com Playwright + `@axe-core/playwright` após a troca.

### Trocar o áudio de impacto
1. Substitua o arquivo `public/assets/intro-sizzle.mp3` (ou atualize `INTRO_AUDIO_URL` em `src/lib/intro.ts`).
2. Prefira MP3 ou AAC curto (`~1–2 s`, ataque próximo ao início) para que o pico coincida com os `~350 ms` da expansão do círculo e saída do vapor.
3. Revalide em produção executando o teste de tolerância à falha de áudio e verificando o peso de transferência.

### Atualizar a logo vetorial
1. Gere/edite o vetor mestre em `public/brand/minas-tche-logo.svg` mantendo `viewBox="-200 -200 400 400"`, `<g id="ring">` e `<g id="monogram">` como único `<path>` fechado.
2. Copie literalmente as duas strings `d` de `#ring` e `#monogram` para `RING_PATH_D` e `MONOGRAM_PATH_D` em `src/components/brand/MinasTcheLogo.tsx` (sem simplificar ou alterar coordenadas).
3. Atualize o `<path>` em `src/app/icon.svg` caso o contorno do monograma mude (`MinasTcheMark` já consome `MONOGRAM_PATH_D` automaticamente).

---

## 7. Decisões técnicas e desvios documentados

1. **Raio `farthest-corner` em pixels nas íris de `impacto` e `revelando`:** A especificação conceitual cita `circle(0% -> 150%)` e `circle(150% -> 0%)`. Na especificação CSS Shapes, porém, porcentagens em `circle()` são relativas à diagonal normalizada (`hypot(w, h)/sqrt(2)`), fazendo com que os cantos da tela fiquem em apenas `~71%` do centro. Com `150% -> 0%`, mais da metade dos `600 ms` de `revelando` aconteceria fora da viewport antes de a íris tocar a borda da tela. Calibramos o raio máximo dinamicamente via `Math.ceil(Math.hypot(maxRx, maxRy)) + 4` em pixels (`getLogoCenterOrigin()`), preservando exatamente os `420 ms` (`--ease-out`) e `600 ms` (`cubic-bezier(0.77, 0, 0.175, 1)`) com movimento visível em toda a curva.
2. **Prevenção de flash de 1 frame ao desmontar:** Ao chamar `clearAllTimersAndAnimations()` antes de React desmontar `<IntroGate>`, animações WAAPI com `fill: 'forwards'` eram canceladas sincronamente e revertiam `clip-path` para o estado base `#161311` por 1 frame antes da remoção do nó. Aplicamos `visibility: hidden; opacity: 0` em `gateRef` antes de limpar animações e chamar `onComplete()`.
3. **Transferência de foco após remoção de `inert`:** Chamar `#conteudo.focus()` no mesmo `requestAnimationFrame` do `onComplete()` ocorria antes do commit React que remove `inert` do `[data-intro-app-shell]`, fazendo o navegador ignorar o foco. Movemos a transferência para `useEffect` reativo a `effectivePhase === 'fim'` em `IntroShell`.
4. **Correção acessória WCAG 2.5.3 no painel (`src/components/ui/BannerMedia.tsx`):** A auditoria `@axe-core/playwright` após a entrada identificou `label-content-name-mismatch` no botão `"Pausar fundo"` (cujo `aria-label` era `"Pausar vídeo de fundo"`, não contendo o texto visível contíguo). Ajustamos o `aria-label`/`title` para `"Pausar fundo em vídeo"`, zerando violações `serious`/`critical` em todo o painel.
5. **Orçamento de bundle:** O chunk JS compilado contendo `IntroGate`, `MinasTcheLogo` (paths verbatim completos) e `src/lib/intro.ts` resultou em **12,3 KB gzip** (`12.639` bytes), abaixo do teto de `15 KB gzip`.
6. **Gravação de vídeo no ambiente sem `ffmpeg-1013`:** Como `/opt/pw-browsers/ffmpeg-1013/ffmpeg-linux` não existe neste container (sem baixar binários extras), os vídeos em `.orq/prints/intro/` foram capturados via CDP `Page.startScreencast` com timestamps reais e codificados localmente com `/usr/bin/ffmpeg` (`libx264`).
7. **Preload condicional por media query sem vírgula no header HTTP:** Na chamada `ReactDOM.preload` do `src/app/layout.tsx` (emitida pelo Next 16.5 como cabeçalho HTTP `Link` na resposta SSR inicial), substituímos a vírgula por `or` em `(max-width: 639px) or (orientation: portrait)` para evitar escape `%2C` pelo serializador HTTP e assegurar que cada viewport baixe apenas a imagem correspondente (desktop ou retrato), validado via inspeção de rede no Chromium.
