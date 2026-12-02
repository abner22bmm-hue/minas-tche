# Especificação Técnica e Arquitetura de Dados — Fase 2 (Estoque)

**Cliente:** Minas Tchê (Uberlândia - MG)  
**Parceiro Técnico:** ROV Soluções Inteligentes  
**Stakeholders:** Geison (Dono) · Lucas (Gestor) · Taliene (Sócia)  
**Escopo Operacional:** Retirada no balcão (pagamento na maquininha Stone na retirada; **não realiza delivery**) e salão de rodízio de pizza grande.

> [!IMPORTANT]
> **PRINCÍPIO INEGOCIÁVEL DA FASE 2 — O AGENTE SUGERE, NUNCA COMPRA SOZINHO**  
> Nenhuma sugestão gerada pelo motor de previsão pode ser convertida em pedido ou enviada a fornecedores de forma autônoma. Toda compra exige aprovação explícita do **Geison** ou do **Lucas** (via Dashboard ou Canal Interno no WhatsApp), com trava estrutural no banco de dados (`CHECK` + `FOREIGN KEY` composta + trigger) e trilha de auditoria imutável.

> [!WARNING]
> **CONVENÇÕES DE IMPLANTAÇÃO (`[PREENCHER]` e `[CONFIRMAR]`)**  
> Como ainda não foram coletadas fichas técnicas reais, fornecedores, custos ou pesagens do Minas Tchê:
> - **`[PREENCHER]`** indica qualquer quantidade, peso, custo, fornecedor, lead time, estoque mínimo ou limiar que depende de levantamento com Geison e Lucas.
> - **`[CONFIRMAR]`** indica decisões de processo ou integração com o PDV **Yunes** (especialmente o fluxo de lançamento do rodízio).

---

## 1. Visão Geral da Fase 2 e Conexão com a Fase 1

A Fase 1 estruturará a operação de atendimento e pedidos de retirada no balcão em três componentes isolados por contrato. A Fase 2 acopla a inteligência de estoque sobre essa mesma fundação, sem quebrar os fluxos de venda:

| Componente Fase 1 | Papel na Fase 1 | Extensão na Fase 2 (Estoque) | Contrato / Referência |
| :--- | :--- | :--- | :--- |
| **Yunes Adapter** | Recebe pedidos do WhatsApp para retirada no balcão (Stone na retirada) e consulta catálogo/status | Emite eventos normalizados (`EventoConsumoPedido`) com chave de idempotência para baixa teórica automática | `yunesMockAdapter` (`RODIZIO_PASSA_PELA_YUNES` `[CONFIRMAR]`) · [estoque.schema.json](./schema/estoque.schema.json) |
| **Agente de WhatsApp** | Atendimento a clientes (cardápio, meio-a-meio, bordas, bebidas, retirada) e alertas internos (`geison` / `lucas`) | Ganha fluxo de **Canal Interno** (restrito a Geison e Lucas): alertas FEFO de validade, cobrança rápida de fechamento do rodízio (Plano B `[CONFIRMAR]`) e aprovação/ajuste de sugestões de compra (`PHASE2_PURCHASING`) | `InternalRecipient = 'geison' \| 'lucas'` |
| **Dashboard Operacional** | Painel de pedidos de balcão, inbound/outbound, repasses e aba `estoque` | Consome `v_current_stock_by_ingredient`, `v_expiring_lots` e `v_pending_purchase_suggestions` para gestão de fichas técnicas, inventário cíclico, validade FEFO e aprovação de compras em 1 clique | `TabKey = 'estoque'` · [estoque.sql](./schema/estoque.sql) |

### 1.1 Modo de Ativação Gradual (Shadow → Assistido)
1. **Semana 1–2 (Modo Shadow / Calibração):** o motor recebe pedidos da Yunes e registra baixas teóricas em paralelo, sem disparar sugestões de compra, enquanto Lucas realiza a pesagem das fichas técnicas (`[PREENCHER]`) e o inventário físico inicial.
2. **Semana 3–4 (Modo Assistido):** ativação de alertas de validade FEFO e reconciliação semanal de inventário cíclico para ajustar o fator de quebra técnica (`[PREENCHER]`).
3. **Produção Plena Fase 2:** motor de previsão passa a emitir `purchase_suggestions` respeitando a regra anti-excesso, sempre aguardando aprovação humana de **Geison** ou **Lucas**.

---

## 2. Modelo de Ficha Técnica → Consumo por Pedido

Toda conversão de venda em consumo de estoque usa **unidades base canônicas** no catálogo `ingredients`:
- **Sólidos e massas:** gramas (`g`)
- **Líquidos a granel:** mililitros (`ml`)
- **Unidades discretas (bebidas, caixas, sachês):** unidade (`un`)

As compras junto a fornecedores ocorrem em embalagens comerciais (`Peça 4 kg`, `Saco 25 kg`, `Fardo 6x2 L` `[PREENCHER]`), convertidas na entrada de lote via `supplier_ingredients.conversion_to_base_qty`.

### 2.1 Estrutura de Receitas para Pizzas Grandes
Cada item vendável (`menu_items`) se desdobra em componentes (`recipe_components`) classificados por `portion_type` e `fraction_supported`:

| `portion_type` | Exemplo no Minas Tchê (`[PREENCHER]`) | `fraction_supported` | `applies_to_channel` | Regra de Explosão por Pedido |
| :--- | :--- | :--- | :--- | :--- |
| `WHOLE_PIZZA_BASE` | Bola de massa pizza grande (`[PREENCHER]` g), molho base (`[PREENCHER]` g) | `false` | `ALL` | Aplicado **1 vez por pizza física**, nunca duplicado na meio-a-meio |
| `HALF_OR_WHOLE_TOPPING` | Muçarela (`[PREENCHER]` g), calabresa (`[PREENCHER]` g), frango desfiado, cebola | `true` | `ALL` | Multiplica pela fração do sabor (`1.0` inteira; `0.5` cada metade) |
| `STUFFED_EDGE` | Borda de Catupiry, Cheddar, Cream Cheese ou Chocolate (`[PREENCHER]` g) | `false` | `ALL` | Aplicado **1 vez por pizza física** quando o modificador estiver presente |
| `ADDON` | Bacon extra, Catupiry extra, Mussarela extra (`[PREENCHER]` g) | `false` | `ALL` | Multiplica por `quantidade` do adicional selecionado |
| `PACKAGING` | Caixa de pizza grande, papel acoplado, sacola, sachês (`[PREENCHER]` un) | `false` | `COUNTER_PICKUP_ONLY` | Baixado **SOMENTE** na retirada no balcão; zerado no salão de rodízio |
| `BEVERAGE_UNIT` | Refrigerante 2L, Lata 350ml, Água 500ml (`[PREENCHER]` un) | `false` | `ALL` | Baixa unitária direta `1:1` por garrafa/lata |
| `RODIZIO_BATCH` | Mix médio ponderado por pizza grande assada no salão (`[CONFIRMAR]`) | `false` | `DINE_IN_RODIZIO_ONLY` | Usado exclusivamente no Plano B caso o rodízio não passe item-a-item na Yunes |

> [!NOTE]
> **Regra de Massa (`[CONFIRMAR]`):** Confirmar com Lucas se o controle da massa de pizza grande será feito por **disco/bola pronta** (produção em lote pré-serviço ou comprada pronta) ou diretamente pelos insumos brutos da massa (farinha de trigo, fermento, óleo, sal e açúcar `[PREENCHER]`). O schema `recipe_components` suporta ambos os modelos sem alteração estrutural.

### 2.2 Cálculo da Pizza Inteira vs. Meio-a-Meio (`0.5 + 0.5`)
Para cada pizza física na linha do pedido (`quantidade_unidades_fisicas = Q`):
1. **Componentes compartilhados (`fraction_supported = false`):** deduplicados por pizza física e canal. Para `Q = 1` pizza meio `Calabresa (0.5)` + meio `Frango com Catupiry (0.5)` retirada no balcão (`COUNTER_PICKUP`):
   - `1 × Massa Grande` (`WHOLE_PIZZA_BASE`)
   - `1 × Molho Base` (`WHOLE_PIZZA_BASE`)
   - `1 × Caixa Pizza Grande` (`PACKAGING`, pois `applies_to_channel = 'COUNTER_PICKUP_ONLY'`)
2. **Componentes fracionáveis (`fraction_supported = true`):** somam proporcionalmente às frações (`Σ fração_i = 1.0`):
   - `0.5 × (Muçarela Calabresa + Calabresa + Cebola)`
   - `0.5 × (Muçarela Frango + Frango Desfiado + Catupiry)`
3. **Modificadores acoplados:**
   - `+ 1.0 × Borda Recheada` (se houver)
   - `+ N × Adicionais` (se houver)

Essa modelagem garante que a muçarela e as coberturas variem fielmente por sabor (já que Quatro Queijos leva mais queijo que Calabresa), ao mesmo tempo em que **impede contagem dupla** de massa, molho ou caixa de papelão.

### 2.3 Bebidas
Itens com `item_type = 'BEBIDA'` e `portion_type = 'BEVERAGE_UNIT'` executam baixa unitária direta `1:1` por SKU (`bev_coca_2l`, `bev_coca_lata`, `bev_agua_500ml`, etc. `[PREENCHER]`). Caso o salão utilize acompanhamentos controláveis (ex.: limão/gelo `[CONFIRMAR]`), componentes adicionais podem ser vinculados com `applies_to_channel = 'DINE_IN_RODIZIO_ONLY'`.

### 2.4 Rodízio de Pizza Grande — Cenário A vs. Plano B (`[CONFIRMAR]`)
> [!WARNING]
> **PONTO CRÍTICO `[CONFIRMAR]`:** Ainda não está confirmado se as pizzas produzidas/consumidas no **salão de rodízio** são lançadas item-a-item na **Yunes** ou se a Yunes registra apenas a entrada/couvert por pessoa. A arquitetura já nasce preparada para os dois cenários.

| Critério | Cenário A — Rodízio passa item-a-item na Yunes `[CONFIRMAR]` | Cenário B (Plano B) — Yunes registra apenas pessoas/entradas `[CONFIRMAR]` |
| :--- | :--- | :--- |
| **Origem do evento** | `YUNES_ADAPTER` emite cada pizza lançada para o salão com `service_channel = 'DINE_IN_RODIZIO'` | Yunes informa `yunes_covers_count` (referência de público); Lucas informa no fechamento (`rodizio_shift_logs`) |
| **Ação operacional do Lucas** | Nenhuma digitação extra (apenas conferência semanal no inventário cíclico) | Apontamento rápido (< 60s) no Dashboard ou WhatsApp Interno ao fechar o turno: total de pizzas/massas assadas (`pizzas_produced_count`) e desvios fora do padrão |
| **Cálculo da baixa** | Mesma ficha técnica de `PIZZA_GRANDE` (`1.0` ou `0.5 + 0.5`), bloqueando `COUNTER_PICKUP_ONLY` (sem caixa) | Explosão por `RODIZIO_MIX_PADRAO` (curva ABC de sabores configurável `[PREENCHER]`) ou `custom_flavor_breakdown` informado |
| **Tipo no ledger (`stock_movements`)** | `THEORETICAL_YUNES_ORDER` com `service_channel = 'DINE_IN_RODIZIO'` | `RODIZIO_SHIFT_CONSUMPTION` vinculado a `rodizio_shift_logs.id` |

### 2.5 Quebra Técnica e Inventário Cíclico de Reconciliação
- **Fator de Perda / Quebra Técnica (`[PREENCHER]`):** aparas de frios/vegetais, sobra em bisnagas/baldes de molho ou eventual disco perdido no forno. Aplicado sobre o consumo líquido:
  $$\text{consumo\_teórico}_{c} = \text{quantidade\_base}_{c} \times \left(1 + \frac{\text{perda\_técnica\_pct}_{c}}{100}\right)$$
- **Inventário Cíclico de Reconciliação:**
  - Frequência sugerida (`[PREENCHER]`): contagem **semanal** para itens críticos de alta rotatividade (muçarela, massa/farinha, calabresa, frango, catupiry, caixas `[PREENCHER]`) e **quinzenal/mensal** para secos e bebidas (`[CONFIRMAR]`).
  - Cálculo de divergência:
    $$\text{divergência}_i = \text{estoque\_físico\_contado}_i - \text{estoque\_teórico\_sistema}_i$$
  - Gera movimento `INVENTORY_RECONCILIATION` no ledger `stock_movements` (corrigindo os lotes ativos) e apura a acuracidade. Se $|\text{divergência}_i|$ ultrapassar o limiar configurado (`[PREENCHER]`, ex.: `5%`), o sistema envia alerta ao Lucas indicando revisão da ficha técnica ou do rateio do rodízio.

---

## 3. Controle de Validade / Vencimento (FEFO — First Expired, First Out)

Todo recebimento de compra ou saldo inicial cria um registro em `stock_lots` com `lot_code`, `received_at`, `expires_at` (obrigatório para perecíveis) e `remaining_qty`.

### 3.1 Regra de Alocação FEFO
Nas baixas automáticas de consumo teórico:
1. Seleciona apenas lotes com `fefo_status = 'ACTIVE'`, `remaining_qty > 0` e `(expires_at IS NULL OR expires_at >= CURRENT_DATE)`.
2. Ordena estritamente por **`expires_at ASC NULLS LAST, received_at ASC`** (quem vence primeiro sai primeiro; não-perecíveis seguem FIFO).
3. Se um pedido consumir mais que o saldo do lote mais antigo, o motor **fraciona a baixa** entre os lotes subsequentes na mesma transação atômica, gravando uma linha por lote em `stock_movements`.
4. Lotes com `expires_at < CURRENT_DATE` passam para `EXPIRED`, são **bloqueados para consumo automático** e exibidos no painel para conferência física e descarte manual (`EXPIRED_DISPOSAL`) pelo Lucas.

### 3.2 Semáforo de Alertas Graduais (`[PREENCHER]`)

| Nível (`alert_level`) | Janela Padrão (`[PREENCHER]`) | Comportamento do Sistema |
| :--- | :--- | :--- |
| `OK` | `dias_para_vencer > 7` | Operação normal; consumo padrão FEFO |
| `ATTENTION` (Atenção) | `4 <= dias_para_vencer <= 7` (`[PREENCHER]`) | Destaque na view `v_expiring_lots` e resumo matinal para Lucas no Dashboard/WhatsApp |
| `CRITICAL` (Crítico) | `0 <= dias_para_vencer <= 3` (`[PREENCHER]`) | Alerta prioritário para Lucas e Geison com quantidade restante e valor financeiro em risco (`[PREENCHER]`) |
| `EXPIRED` (Vencido) | `dias_para_vencer < 0` | Bloqueado no FEFO automático; exige inspeção e baixa manual pelo Lucas |

### 3.3 Ações Sugeridas pela IA ao Lucas (Apenas Recomendação)
Quando existem lotes em `ATTENTION` ou `CRITICAL`, o agente **nunca descarta nem compra sozinho**, mas recomenda ações práticas:
- **Priorização no Rodízio da Sexta/Fim de Semana:** sugerir ao Lucas colocar sabores que consomem o lote próximo ao vencimento nas primeiras rodadas do salão (onde a vazão de saída é rápida e previsível).
- **Antecipação de Consumo na Cozinha:** sinalizar etiquetas/caixas específicas do lote prioritário para uso no turno da noite.
- **Trava de Recompra Redundante:** incluir o volume em risco no cálculo de cobertura líquida antes de sugerir nova compra ao fornecedor.

---

## 4. Motor de Previsão de Compra (Só Quando Necessária)

O motor evita dois erros opostos igualmente caros em pizzaria: **ruptura no pico de sexta-feira** (referência de ~300 atendimentos no dia + demanda do rodízio `[PREENCHER]`) e **excesso de estoque gerando perda por validade**.

### 4.1 Demanda Sazonal e Estoque Útil Projetado
1. **Demanda Diária Prevista (`demand_forecasts`):**  
   Para cada ingrediente $i$ e data futura $d$, a demanda prevista soma balcão + rodízio com peso sazonal do dia da semana (`seasonality_weight`, maior para **sexta e sábado** `[PREENCHER]`):
   $$\hat{D}_{i,d} = \text{predicted\_counter\_qty}_{i,d} + \text{predicted\_rodizio\_qty}_{i,d}$$
2. **Estoque Útil Considerando Validade (Corte FEFO):**  
   Um lote que vence em 1 dia não cobre demanda daqui a 5 dias. Assim, o saldo físico efetivamente utilizável dentro do horizonte de planejamento é limitado pelo que consegue ser consumido antes de vencer:
   $$\text{estoque\_util\_projetado}_i = \sum_{\ell \in \text{LotesAtivos}(i)} \min\Big(\text{remaining\_qty}(\ell),\; \text{consumo\_acumulável\_até}(\text{expires\_at}(\ell))\Big)$$
3. **Saldo Disponível Projetado:**  
   Soma o estoque útil físico com compras já aprovadas e em trânsito (`purchase_orders` com status `AUTHORIZED_TO_SEND`, `SENT_TO_SUPPLIER` ou `PARTIALLY_RECEIVED` previstas antes da ruptura):
   $$\text{saldo\_disponivel}_i = \text{estoque\_util\_projetado}_i + \text{em\_transito\_aprovado}_i$$

### 4.2 Cobertura Projetada e Regra Anti-Excesso (Gatilho Estrito)
Caminhando dia a dia sobre a curva sazonal `demand_forecasts` a partir de amanhã ($t+1$), calcula-se $\text{cobertura\_projetada}_i$ (em dias) como o horizonte contínuo coberto por $\text{saldo\_disponivel}_i$:

$$\text{cobertura\_projetada}_i = \max\left\{ h \in \mathbb{R}_{\ge 0} \;\middle|\; \sum_{d=t+1}^{t+\lfloor h \rfloor} \hat{D}_{i,d} + (h - \lfloor h \rfloor)\hat{D}_{i,t+\lfloor h \rfloor+1} \le \text{saldo\_disponivel}_i \right\}$$

**Regra Anti-Excesso Obrigatória (Gatilho):**  
Seja $\text{ponto\_ressuprimento\_dias}_i = \text{lead\_time\_days} + \text{safety\_margin\_days}$ (`[PREENCHER]`):

- **SE** $\text{cobertura\_projetada}_i < \text{lead\_time\_days} + \text{safety\_margin\_days}$ (e não houver sugestão `SUGGESTED` aberta): **GERA sugestão de compra**.
- **SE** $\text{cobertura\_projetada}_i \ge \text{lead\_time\_days} + \text{safety\_margin\_days}$: **NÃO gera sugestão** (zero ruído operacional).

> [!TIP]
> Essa mesma regra é garantida no banco PostgreSQL pela constraint `chk_anti_excess_trigger CHECK (projected_coverage_days < (lead_time_days + safety_margin_days))` na tabela `purchase_suggestions`.

### 4.3 Cálculo da Quantidade Sugerida
Quando o gatilho dispara, define-se uma janela alvo de cobertura $\text{H}_{\text{alvo}} = \text{lead\_time\_days} + \text{safety\_margin\_days} + \text{review\_cycle\_days}$ (`[PREENCHER]`):

$$\text{demanda\_alvo}_i = \sum_{d=t+1}^{t+\lceil \text{H}_{\text{alvo}} \rceil} \hat{D}_{i,d}$$

$$\text{necessidade\_líquida}_i = \max\Big(0,\; \text{demanda\_alvo}_i - \text{saldo\_disponivel}_i\Big)$$

Arredondando para a embalagem comercial do fornecedor (`conversion_to_base_qty`) e respeitando o pedido mínimo (`min_order_packs` `[PREENCHER]`):

$$\text{suggested\_packs} = \max\left(\text{min\_order\_packs},\; \left\lceil \frac{\text{necessidade\_líquida}_i}{\text{conversion\_to\_base\_qty}} \right\rceil\right)$$

$$\text{suggested\_qty\_base} = \text{suggested\_packs} \times \text{conversion\_to\_base\_qty}$$

**Trava Anti-Vencimento na Sugestão:** se $\text{suggested\_qty\_base}$ superar a demanda acumulada durante a vida útil média do insumo (`shelf_life_days_default` `[PREENCHER]`), o motor registra `expiry_risk_warning` explícito alertando Geison e Lucas para ajustarem o volume ou negociarem entrega fracionada.

---

## 5. Fluxo de Governança e Aprovação Humana

**Regra absoluta:** o agente de IA (`ai_forecast_agent`) cria registros **exclusivamente** no estado `SUGGESTED` com `execution_authorized = FALSE`. Apenas ações autenticadas de **Geison** ou **Lucas** podem autorizar uma compra.

### 5.1 Máquina de Estados de `purchase_suggestions`

| Estado (`status`) | `execution_authorized` | Quem Pode Transicionar | Regras e Efeitos |
| :--- | :--- | :--- | :--- |
| `SUGGESTED` | `false` | `ai_forecast_agent` | Estado inicial. Aguardando decisão de Geison ou Lucas dentro de `expires_at` |
| `APPROVED_BY_GEISON` | `true` | `geison` | Aprovação integral por Geison; libera criação de `purchase_orders` |
| `APPROVED_BY_LUCAS` | `true` | `lucas` | Aprovação integral por Lucas (respeitando alçada `[PREENCHER]`); libera `purchase_orders` |
| `ADJUSTED_AND_APPROVED` | `true` | `geison` ou `lucas` | Aprovação com alteração de quantidade, fornecedor ou entrega (`adjustment_reason` obrigatório) |
| `REJECTED` | `false` | `geison` ou `lucas` | Recusa explícita com `rejection_reason` obrigatório; nunca gera pedido |
| `EXPIRED` | `false` | `system` (scheduler) | Passou o horário de corte sem resposta humana; arquivada sem execução |

**Alinhamento com UI do Dashboard (`src/types/dashboard.ts`):**
- `pendente` ↔ `SUGGESTED`
- `aprovado-geison` ↔ `APPROVED_BY_GEISON` (ou `ADJUSTED_AND_APPROVED` com `approved_by = 'geison'`)
- `aprovado-lucas` ↔ `APPROVED_BY_LUCAS` (ou `ADJUSTED_AND_APPROVED` com `approved_by = 'lucas'`)
- `recusado` ↔ `REJECTED` (e `EXPIRED` exibido como histórico expirado)

### 5.2 Canais de Aprovação e Alçadas (`[PREENCHER]` / `[CONFIRMAR]`)
1. **Dashboard Operacional (`dashboard`):** fila `v_pending_purchase_suggestions` com memória de cálculo, cobertura em dias, lotes prestes a vencer e botões *Aprovar*, *Ajustar e Aprovar* e *Recusar*.
2. **Canal Interno WhatsApp (`whatsapp_interno`):** disparo direcionado exclusivamente aos números verificados de Geison e Lucas, exigindo comando explícito (ex.: `APROVAR SUG-2026-0001`, `AJUSTAR SUG-2026-0001 18` ou `RECUSAR SUG-2026-0001 estoque suficiente`) com validação de identidade (`[CONFIRMAR]` se haverá PIN adicional para valores altos).
3. **Limites e Alçadas (`[PREENCHER]` / `[CONFIRMAR]`):**
   - Até `R$ [PREENCHER]`: Lucas ou Geison podem aprovar individualmente.
   - Acima de `R$ [PREENCHER]`: aprovação reservada ao Geison (`[CONFIRMAR]`).
   - **Taliene (Sócia):** `[CONFIRMAR]` se terá perfil de visualização/auditoria no Dashboard ou se também poderá entrar na lista de aprovadores em evolução futura (no schema atual da Fase 2, apenas `'geison'` e `'lucas'` são aceitos conforme regra definida).

### 5.3 Defesa em Profundidade + Auditoria Imutável
- **Camada de Aplicação / JSON Schema:** `auto_execution_blocked: true` e regras condicionais `if/then` em [estoque.schema.json](file:///home/antigravity/worktrees/docs-estoque/docs/schema/estoque.schema.json).
- **Camada de Banco (PostgreSQL):**
  - Constraint `chk_no_auto_execution_without_human_approval` em `purchase_suggestions` exige `approved_by IN ('geison', 'lucas') AND approved_at IS NOT NULL`.
  - Tabela `purchase_orders` possui FK composta `FOREIGN KEY (suggestion_id, execution_authorized) REFERENCES purchase_suggestions(id, execution_authorized)` com `execution_authorized = TRUE`, somada ao trigger `fn_verify_po_human_approval()`.
  - Tabela `purchase_suggestion_audit` (assim como `stock_movements`) bloqueia `UPDATE` e `DELETE` via trigger `fn_prevent_immutable_log_mutation()`, garantindo trilha imutável de quem sugeriu, visualizou, ajustou, aprovou ou recusou.

---

## 6. Diagramas de Arquitetura e Dados

### 6.1 Fluxo de Dados End-to-End (Yunes → Consumo FEFO → Previsão → Aprovação Humana)

```mermaid
flowchart TD
    A["Yunes Adapter - Pedidos Balcao e Rodizio Cenario A CONFIRMAR"] -->|"EventoConsumoPedido idempotente"| C["Motor de Explosao de Ficha Tecnica"]
    B["Fechamento de Turno Rodizio - Plano B Lucas CONFIRMAR"] -->|"rodizio_shift_logs"| C
    C -->|"Baixa fracao 1.0 ou 0.5 mais quebra tecnica e canal"| D["Alocador FEFO - stock_lots e stock_movements"]
    D --> E["Monitor de Validade FEFO - v_expiring_lots"]
    E -->|"Alerta Critico ou Atencao PREENCHER"| F["Resumo ao Lucas - Dashboard e WhatsApp Interno"]
    D --> G["Posicao Atual e Em Transito - v_current_stock_by_ingredient"]
    H["Curva Sazonal - Sexta 300 atendimentos e Rodizio PREENCHER"] --> I["Motor de Previsao Anti-Excesso"]
    G --> I
    E -->|"Desconta lotes perto de vencer"| I
    I -->|"Cobertura maior ou igual a lead_time + margem"| J["Nao gera sugestao - Zero ruido"]
    I -->|"Cobertura menor que lead_time + margem"| K["Cria purchase_suggestions em SUGGESTED"]
    K -->|"Notifica sem executar"| L["Aprovacao Humana - Geison ou Lucas"]
    L -->|"Dashboard ou WhatsApp Interno"| M{"Decisao Humana"}
    M -->|"Aprovar ou Ajustar e Aprovar"| N["Atualiza status + Grava purchase_suggestion_audit"]
    N --> O["Libera purchase_orders autorizada"]
    M -->|"Recusar ou Expirar"| P["Encerra sem ordem + Grava purchase_suggestion_audit"]
```

### 6.2 Máquina de Estados da Sugestão de Compra

```mermaid
stateDiagram-v2
    [*] --> SUGGESTED : IA cria sugestao com regra anti-excesso
    SUGGESTED --> APPROVED_BY_GEISON : Geison aprova integralmente
    SUGGESTED --> APPROVED_BY_LUCAS : Lucas aprova dentro da alcada
    SUGGESTED --> ADJUSTED_AND_APPROVED : Geison ou Lucas ajusta quantidade ou fornecedor
    SUGGESTED --> REJECTED : Geison ou Lucas recusa com motivo
    SUGGESTED --> EXPIRED : Prazo expires_at vencido sem decisao

    APPROVED_BY_GEISON --> [*] : Autoriza purchase_orders
    APPROVED_BY_LUCAS --> [*] : Autoriza purchase_orders
    ADJUSTED_AND_APPROVED --> [*] : Autoriza purchase_orders
    REJECTED --> [*] : Encerrada sem compra
    EXPIRED --> [*] : Encerrada sem compra
```

### 6.3 Modelo Entidade-Relacionamento Resumido (PostgreSQL)

```mermaid
erDiagram
    ingredients ||--o{ supplier_ingredients : "fornecido_em"
    suppliers ||--o{ supplier_ingredients : "oferta"
    ingredients ||--o{ recipe_components : "compoe"
    menu_items ||--o{ recipe_components : "explode_em"
    ingredients ||--o{ demand_forecasts : "previsao_diaria"
    ingredients ||--o{ stock_lots : "controlado_por_lote"
    ingredients ||--o{ stock_movements : "movimenta"
    stock_lots ||--o{ stock_movements : "baixa_fefo"
    rodizio_shift_logs ||--o{ stock_movements : "baixa_plano_b"
    ingredients ||--o{ purchase_suggestions : "gera_sugestao"
    suppliers ||--o{ purchase_suggestions : "sugere_fornecedor"
    purchase_suggestions ||--o{ purchase_suggestion_audit : "audita_imutavel"
    purchase_suggestions ||--o| purchase_orders : "autoriza_se_aprovada"
    purchase_orders ||--o{ stock_lots : "origina_entrada"
```

---

## 7. Checklist de Pré-requisitos para Ativar a Fase 2

Para sair do modo ilustrativo e ligar a Fase 2 no ambiente real do Minas Tchê, a ROV Soluções Inteligentes precisa concluir este levantamento com **Geison**, **Lucas** e **Taliene**:

### A. Integração Yunes e Regras de Processo (`[CONFIRMAR]`)
- [ ] **`[CONFIRMAR]`** Verificar com Geison, Lucas e suporte da Yunes se o consumo do **salão de rodízio** é lançado pizza-a-pizza na Yunes (**Cenário A**) ou apenas por quantidade de rodízios/pessoas (**Cenário B — Plano B**).
- [ ] **`[CONFIRMAR]`** Obter credenciais e formato oficial do endpoint/gateway da Yunes (`YUNES_API_BASE_URL`, `YUNES_API_TOKEN`, `STORE_ID`, `PDV_COD_RETIRADA_BALCAO` `[PREENCHER]`).
- [ ] **`[CONFIRMAR]`** Validar com Lucas se o controle da massa de pizza grande será por **bola/disco pronto** ou por **insumos brutos da receita da massa** (farinha, fermento, óleo, sal).
- [ ] **`[CONFIRMAR]`** Definir com Geison e Taliene se a sócia **Taliene** terá apenas visão de auditoria no Dashboard ou se também entrará como aprovadora de compras na Fase 2.
- [ ] **`[CONFIRMAR]`** Validar mecanismo de confirmação no Canal Interno WhatsApp (ex.: whitelist de telefone + código curto de confirmação para aprovações).

### B. Levantamento de Fichas Técnicas (`[PREENCHER]` com Lucas / Cozinha)
- [ ] **`[PREENCHER]`** Mapear o `yunes_item_id` de cada pizza grande, borda recheada, adicional e bebida do cardápio real.
- [ ] **`[PREENCHER]`** Pesar em balança de cozinha a gramagem padrão (para pizza grande inteira) de massa, molho, muçarela, coberturas de todos os sabores, bordas recheadas e adicionais.
- [ ] **`[PREENCHER]`** Confirmar regra de fração `0.5 + 0.5` em todos os sabores meio-a-meio (incluindo pizzas doces).
- [ ] **`[PREENCHER]`** Listar embalagens exclusivas da retirada no balcão (caixas, papel acoplado, sacolas, sachês) garantindo que não sejam atribuídas ao rodízio.
- [ ] **`[PREENCHER]`** Definir percentual inicial de perda/quebra técnica (`technical_loss_pct`) por categoria de insumo.
- [ ] **`[PREENCHER]`** Caso adote o Plano B no rodízio, levantar o mix histórico aproximado (curva ABC de sabores) servido no salão.

### C. Fornecedores, Inventário Inicial e Parâmetros (`[PREENCHER]` com Geison / Lucas)
- [ ] **`[PREENCHER]`** Cadastrar fornecedores reais de Uberlândia/região, dias de entrega, horário de corte e `lead_time_days`.
- [ ] **`[PREENCHER]`** Informar embalagens de compra (`conversion_to_base_qty`), pedido mínimo (`min_order_packs`) e preços de referência (`reference_unit_price_brl`).
- [ ] **`[PREENCHER]`** Definir estoque de segurança (`safety_stock_qty` e `safety_margin_days`), janela de revisão (`review_cycle_days`) e alçadas de valor entre Lucas e Geison.
- [ ] **`[PREENCHER]`** Calibrar dias de alerta FEFO por categoria (`expiry_critical_days` e `expiry_warning_days`) e periodicidade do inventário cíclico.
- [ ] **`[PREENCHER]`** Executar contagem física inicial (Dia Zero) com datas de validade dos lotes abertos/fechados e importar histórico recente de sexta-feira (~300 atendimentos + rodízio) para calibrar os pesos sazonais.

---

## 8. Artefatos Entregues Nesta Frente

- Especificação executiva e técnica: [estoque.md](./estoque.md)
- Schema PostgreSQL completo (tabelas, constraints de governança humana, triggers de imutabilidade, índices e views): [estoque.sql](./schema/estoque.sql)
- Contrato JSON Schema (Draft 2020-12) para `FichaTecnica`, `EventoConsumoPedido` e `SugestaoCompra`: [estoque.schema.json](./schema/estoque.schema.json)
- Payloads de exemplo anotados com `[PREENCHER]` e `[CONFIRMAR]`: [ficha-tecnica.example.json](./schema/ficha-tecnica.example.json)
