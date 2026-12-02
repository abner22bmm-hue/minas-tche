# Material Pendente — Minas Tchê (Uberlândia - MG)

**Consultoria:** ROV Soluções Inteligentes  
**Destinatários:** Geison (Dono) · Lucas (Gestor) · Taliene (Sócia)  
**Objetivo:** Coletar os dados reais e acessos necessários para substituir os mocks marcados com `[PREENCHER]` e validar as decisões de processo marcadas com `[CONFIRMAR]` antes de conectar qualquer componente em produção.

> **Importante:** Nenhum dado real foi inventado no repositório. Todos os preços, cardápio, horários, fornecedores e credenciais em uso no dashboard de demonstração e na suíte de testes do agente são simulados e sinalizados com `[PREENCHER]`.

---

## Prioridade 0 — BLOQUEADOR PRINCIPAL (Começar por aqui)

### 1. Acesso, Contato Técnico e Documentação da Yunes
**Responsáveis:** Geison (autorização comercial/técnica junto à Yunes) + Lucas (operação do PDV)  
**Por que é P0:** Todo o fluxo de envio automático de pedidos de retirada (Fase 1) e a baixa de estoque por ficha técnica (Fase 2) dependem do contrato real atrás do `YunesAdapter`.

- [ ] **Contato técnico / suporte da Yunes** (nome, telefone/WhatsApp ou canal de tickets) com autorização do Geison para a ROV solicitar documentação da API/integração.
- [ ] **Documentação oficial da API da Yunes** (ou confirmação do modelo de integração: REST, webhook, ponte local no caixa ou fila de pedidos).
- [ ] **Credenciais de homologação/sandbox e produção (`[PREENCHER]`):**
  - `YUNES_API_BASE_URL` (endpoint oficial)
  - `YUNES_API_TOKEN` / chave de autenticação
  - `YUNES_STORE_ID` / código da unidade Minas Tchê Uberlândia
  - `YUNES_PDV_COD_RETIRADA_BALCAO` (código do tipo de venda "Retirada no Balcão" — garantindo `0% delivery`)
  - `YUNES_STONE_PAYMENT_CODE` (código/etiqueta de pagamento presencial na maquininha Stone na retirada)
- [ ] **`[CONFIRMAR]` Status de cozinha na Yunes:** A Yunes expõe status em tempo real (`na fila` → `no forno` → `pronto p/ retirada` → `retirado/pago`) via API ou webhook?
- [ ] **`[CONFIRMAR]` Rodízio passa pela Yunes?** As pizzas assadas no salão de rodízio são lançadas item-a-item na Yunes (**Cenário A** da Fase 2) ou a Yunes registra apenas a entrada/couvert por pessoa (**Cenário B — Plano B**, com apontamento rápido de fechamento pelo Lucas)?

---

## Prioridade 1 — Essencial para Go-Live da Fase 1 (Agente WhatsApp + Retirada)

### 2. Cardápio Oficial, Preços e Regras de Pedido (Lucas + Geison)
**Onde entra no código:** `agent/src/config/catalog.ts` e `src/data/minasTcheData.ts`

- [ ] **Cardápio completo de retirada (`[PREENCHER]`):** lista oficial de todos os sabores de pizza grande (salgadas e doces), descrições/ingredientes principais e preços exatos em R$.
- [ ] **Regra de pizza meio-a-meio (`[PREENCHER]`):** cobra pelo sabor mais caro (`HIGHEST_FLAVOR`) ou pela média (`AVERAGE_FLAVOR`)? Algum sabor não pode ser dividido?
- [ ] **Bordas recheadas, adicionais e bebidas (`[PREENCHER]`):** lista completa com nomes, tamanhos e preços (refrigerantes 2L, latas, águas, cervejas, etc.).
- [ ] **Códigos SKU / IDs dos itens na Yunes (`[PREENCHER]`):** mapeamento 1-para-1 entre cada sabor/borda/adicional/bebida do cardápio e seu `yunes_item_id`.
- [ ] **Limites e tempos operacionais (`[PREENCHER]`):**
  - Tempo mínimo de preparo para agendamento de retirada (ex.: 30–45 min em dia normal vs pico de sexta).
  - Intervalo dos horários de retirada (ex.: de 15 em 15 min) e capacidade máxima por janela.
  - Quantidade máxima de pizzas por pedido automático antes de acionar repasse humano (ex.: eventos/grupos grandes).

### 3. Dados da Casa, Retirada e Maquininha Stone (Geison + Lucas)
**Onde entra no código:** `agent/src/config/restaurant.ts` e `src/data/minasTcheData.ts`

- [ ] **Razão social / nome fantasia oficial e CNPJ (`[PREENCHER]`):** necessário também para verificação na Meta.
- [ ] **Endereço completo em Uberlândia - MG (`[PREENCHER]`):** rua, número, bairro, ponto de referência e link oficial do Google Maps.
- [ ] **Instruções do balcão de retirada (`[PREENCHER]`):** onde o cliente estaciona/retira e o que informa ao chegar (ex.: nome + código do pedido).
- [ ] **Horários oficiais de funcionamento (`[PREENCHER]`):** dias da semana abertos, abertura, fechamento e último horário aceito para retirada no balcão.
- [ ] **Bandeiras e modalidades aceitas na maquininha Stone (`[PREENCHER]`):** débito, crédito, vale-refeição/alimentação, Pix na maquininha presencial? *(Reforço: zero link de pagamento online, tudo presencial na retirada.)*
- [ ] **Resumo informativo do rodízio presencial (`[PREENCHER]`):** dias, horários e valor atual do rodízio (para quando o cliente perguntar no WhatsApp).

### 4. Meta Cloud API (Coexistência no Número Atual — ROV como Tech Provider) (Geison)
**Onde entra no código:** `agent/src/config/restaurant.ts` e `agent/src/meta/`

- [ ] **Número oficial de WhatsApp Business atual (`[PREENCHER]`):** número que recebe os ~300 clientes na sexta-feira (`+55 34 ...`) e confirmação de que está atualizado no WhatsApp Business App para ativação da coexistência.
- [ ] **Acesso ao Meta Business Portfolio do Minas Tchê (`[PREENCHER]`):** `businessPortfolioId`, `wabaId` e `phoneNumberId` para vinculação via Embedded Signup com a **ROV Soluções Inteligentes** como Tech Provider.
- [ ] **Tempo de pausa em eco humano (`[PREENCHER]`):** quando alguém da equipe responder direto no WhatsApp Business App (`smb_message_echoes`), por quantos minutos o agente deve ficar pausado naquela conversa antes de poder retomar? (Sugestão inicial: 60 min.)
- [ ] **Textos dos templates oficiais da Meta para Outbound (`[PREENCHER]`):** aprovação do Geison nos textos finais dos templates de (a) lembrete gentil para recorrente que não pediu no dia de costume e (b) promoções exclusivas para base própria.

### 5. Canal Interno, Base Própria e Regras de Repasse (Geison + Lucas + Taliene)
**Onde entra no código:** `agent/src/flows/internal.ts`, `agent/src/flows/outbound.ts`, `agent/src/flows/handoff.ts`

- [ ] **Telefones de WhatsApp internos (`[PREENCHER]`):** número do Geison (recebe resumo executivo e alertas críticos), número do Lucas (recebe alertas operacionais e pendências de cardápio/fila) e confirmação do número/papel da Taliene.
- [ ] **Horário do resumo diário (`[PREENCHER]`):** qual horário ideal após o fechamento para envio do resumo do dia para Geison e Lucas?
- [ ] **Base histórica própria de clientes (`[PREENCHER]`):** exportação (Yunes ou histórico autorizado) apenas de clientes que já compraram na casa + definição de dia habitual de pedido (para o fluxo ético de recorrentes).
- [ ] **Regras finas de repasse humano (`[CONFIRMAR]`):** confirmar os 4 gatilhos padrão (`Reclamação`, `Fora do cardápio`, `Problema no pedido`, `Cliente pediu pessoa`) e se orçamento de festas/eventos acima de X pessoas também repassa direto.

---

## Prioridade 2 — Pré-requisitos para Ativação da Fase 2 (Estoque e Compras Assistidas)

### 6. Fichas Técnicas e Balança na Cozinha (Lucas)
**Onde entra no projeto:** `docs/estoque.md`, `docs/schema/estoque.sql` e `docs/schema/ficha-tecnica.example.json`

- [ ] **`[CONFIRMAR]` Controle da massa:** será controlado por **bola/disco pronto** ou pelos insumos brutos da massa (farinha 00, fermento, óleo, sal, açúcar)?
- [ ] **Pesagem real das fichas técnicas (`[PREENCHER]`):** gramagem padrão (para pizza grande inteira) de massa, molho, muçarela e coberturas de cada sabor, bordas recheadas e adicionais.
- [ ] **Embalagens exclusivas de retirada (`[PREENCHER]`):** caixa grande, papel acoplado, sacola e sachês (garantindo baixa apenas em `COUNTER_PICKUP_ONLY`, nunca no rodízio).
- [ ] **Fator de quebra/perda técnica (`[PREENCHER]`):** percentual estimado por categoria (frios, hortifruti, massas/molhos).
- [ ] **Mix histórico do rodízio (`[PREENCHER]` — se Plano B):** curva ABC aproximada dos sabores assados no salão para baixa por lote de fechamento.

### 7. Fornecedores, Validades (FEFO), Inventário Inicial e Alçadas (Geison + Lucas + Taliene)
**Onde entra no projeto:** `docs/schema/estoque.sql` (`suppliers`, `supplier_ingredients`, `stock_lots`, `purchase_suggestions`)

- [ ] **Cadastro real de fornecedores de Uberlândia/região (`[PREENCHER]`):** razão social, contato/WhatsApp, dias de entrega, horário de corte e `lead_time_days`.
- [ ] **Embalagens de compra, lotes mínimos e preços de referência (`[PREENCHER]`):** ex. peça de muçarela 4 kg, saco de farinha 25 kg, fardo de refrigerante 6×2 L, preço unitário e pedido mínimo.
- [ ] **Parâmetros de ressuprimento e FEFO (`[PREENCHER]`):** estoque de segurança (quantidade e dias), janelas de alerta de vencimento (ex.: Crítico ≤ 3 dias, Atenção ≤ 7 dias) e periodicidade do inventário cíclico.
- [ ] **Alçadas de aprovação de compra (`[PREENCHER]` / `[CONFIRMAR]`):**
  - Até qual valor o **Lucas** pode aprovar sozinho e acima de qual valor exige aprovação do **Geison**?
  - **`[CONFIRMAR]` Papel da Taliene:** acesso somente de leitura/auditoria no Dashboard ou também permissão para aprovar sugestões de compra na Fase 2?
- [ ] **Inventário físico Dia Zero (`[PREENCHER]`):** contagem física inicial dos itens críticos com data de validade dos lotes em estoque para iniciar o modo Shadow (2 semanas de calibração antes das sugestões).

---

## Resumo Rápido por Pessoa (Para Enviar no WhatsApp)

| Pessoa | Itens Principais para destravar primeiro |
| :--- | :--- |
| **Geison (Dono)** | 1) Contato/autorização técnica da **Yunes** (P0) · 2) Acesso ao Meta Business Portfolio + número oficial em coexistência · 3) Horários, endereço, bandeiras Stone e alçadas de compra Fase 2 · 4) Aprovação dos textos de Outbound |
| **Lucas (Gestor)** | 1) Confirmar se **rodízio passa pela Yunes** (P0) · 2) Cardápio oficial com preços, bordas, adicionais, bebidas e regras de meio-a-meio · 3) Tempos de retirada no pico de sexta · 4) Pesagem das fichas técnicas, fornecedores e contagem inicial (Fase 2) |
| **Taliene (Sócia)** | 1) Confirmar perfil de acesso no Dashboard (visão executiva/auditoria) · 2) Confirmar se entra ou não na alçada de aprovação de compras da Fase 2 |
