# Material Pendente — Minas Tchê (Uberlândia - MG)

**Consultoria:** ROV Soluções Inteligentes  
**Destinatários:** Geison (Dono) · Lucas (Gestor) · Taliene (Sócia)  
**Objetivo:** Coletar os dados reais e acessos necessários para substituir os mocks marcados com `[PREENCHER]` e validar as decisões de processo marcadas com `[CONFIRMAR]` antes de conectar qualquer componente do **ROV Core (Python)** em produção.

> **Importante:** Nenhum dado real foi inventado no repositório. Todos os preços, cardápio, horários, URLs de mídia, fornecedores e credenciais em uso nos testes do ROV Core e no dashboard demonstrativo estão sinalizados com `[PREENCHER]`.

---

## Prioridade 0 — BLOQUEADOR PRINCIPAL (Começar por aqui)

### 1. Acesso, Contato Técnico e Documentação da Yunes
**Responsáveis:** Geison (autorização comercial/técnica junto à Yunes) + Lucas (operação do PDV)  
**Onde entra no código:** `configs/minas_tche/yunes_adapter.py` e `configs/minas_tche/contacts.py`

- [ ] **Contato técnico / suporte da Yunes** com autorização do Geison para a ROV solicitar documentação da API/integração.
- [ ] **Documentação oficial da API da Yunes** (REST, webhook, ponte local no caixa ou fila de pedidos).
- [ ] **Credenciais de homologação/sandbox e produção (`[PREENCHER]`):** `YUNES_API_BASE_URL`, `YUNES_API_TOKEN`, `YUNES_STORE_ID`, `YUNES_PDV_COD_RETIRADA_BALCAO` (`0% delivery`) e `YUNES_STONE_PAYMENT_CODE`.
- [ ] **`[CONFIRMAR]` Status de cozinha na Yunes:** se expõe status em tempo real (`na fila` → `no forno` → `pronto p/ retirada` → `retirado/pago`).
- [ ] **`[CONFIRMAR]` Rodízio passa pela Yunes?** Cenário A (item-a-item na Yunes) vs Cenário B (Plano B, contagem por turno pelo Lucas).

---

## Prioridade 1 — Essencial para Go-Live da Fase 1 (ROV Core Python + WhatsApp)

### 2. Cardápio Oficial, Imagens de Catálogo e Regras de Pedido (Lucas + Geison)
**Onde entra no código:** `configs/minas_tche/catalog.py` e `src/data/minasTcheData.ts`

- [ ] **Cardápio completo de retirada (`[PREENCHER]`):** lista oficial de sabores de pizza grande, descrições e preços exatos em R$.
- [ ] **Fotos oficiais do catálogo (`[PREENCHER]`):** URLs hospedadas e/ou `meta_media_id` em cache para reutilização em visualização única no follow-up 24h e apresentação de cardápio (`CatalogConfig.media_assets`).
- [ ] **Regra de pizza meio-a-meio (`[PREENCHER]`):** maior sabor (`HIGHEST_FLAVOR`) ou média (`AVERAGE_FLAVOR`).
- [ ] **Bordas recheadas, adicionais e bebidas (`[PREENCHER]`):** nomes, volumes e preços.
- [ ] **Códigos SKU / IDs dos itens na Yunes (`[PREENCHER]`):** mapeamento 1-para-1 para `yunes_item_id`.
- [ ] **Limites operacionais (`[PREENCHER]`):** `min_prep_lead_minutes`, `pickup_slot_interval_minutes` e `max_items_per_order`.

### 3. Dados da Casa, Retirada e Maquininha Stone (Geison + Lucas)
**Onde entra no código:** `configs/minas_tche/brand.py` e `src/data/minasTcheData.ts`

- [ ] **Razão social / CNPJ (`[PREENCHER]`):** obrigatório também para verificação na Meta.
- [ ] **Endereço completo em Uberlândia - MG (`[PREENCHER]`):** rua, número, bairro, ponto de referência e link oficial do Google Maps.
- [ ] **Instruções do balcão de retirada (`[PREENCHER]`)** e **horários oficiais de funcionamento (`[PREENCHER]`)**.
- [ ] **Bandeiras e modalidades aceitas na maquininha Stone (`[PREENCHER]`)** (zero link de pagamento online).
- [ ] **Resumo informativo do rodízio presencial (`[PREENCHER]`)**.

### 4. Meta Cloud API, Coexistência e Templates Oficiais (Geison)
**Onde entra no código:** `configs/minas_tche/contacts.py` e `rov_core/meta_client.py`

- [ ] **Número oficial de WhatsApp Business atual (`[PREENCHER]`):** número em coexistência com WhatsApp Business App.
- [ ] **Meta Business Portfolio (`[PREENCHER]`):** `business_portfolio_id`, `waba_id`, `phone_number_id`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` e `META_SYSTEM_USER_TOKEN`.
- [ ] **Tempo de pausa em eco humano (`[PREENCHER]`):** `echo_pause_cooldown_minutes` (padrão inicial: 45 min).
- [ ] **Templates oficiais aprovados na Meta (`[PREENCHER]`):**
  - `stage2_template_name` (follow-up 36h–48h fora da janela de 24h)
  - `recurring_template_name` (lembrete gentil para recorrentes)
  - `promo_template_name` (promoções para base própria)
  - `META_HANDOFF_ALERT_TEMPLATE` (alerta de handoff para vendedor caso janela 24h dele esteja fechada — erro `131047`)

### 5. Canal Interno, Vendedores do Handoff e Regras de Repasse (Geison + Lucas + Taliene)
**Onde entra no código:** `configs/minas_tche/contacts.py`, `rov_core/handoff.py`, `rov_core/governance.py`

- [ ] **Telefones de WhatsApp internos (`[PREENCHER]`):**
  - `MINAS_TCHE_LUCAS_PHONE` (padrão de teste configurado: `5534997418649`; recebe vCard + resumo executivo dos repasses operacionais/vendas e alertas do turno)
  - `MINAS_TCHE_GEISON_PHONE` (recebe resumo executivo diário e alertas críticos / reclamações graves)
  - `MINAS_TCHE_TALIENE_PHONE` (sócia)
- [ ] **Base histórica própria de clientes (`[PREENCHER]`):** exportação autorizada apenas de clientes da casa para campanhas éticas.
- [ ] **Critérios finos de handoff (`[CONFIRMAR]`):** confirmar transferência imediata em reservas de rodízio para grupos, pedidos de desconto e exceções fora do cardápio.

---

## Prioridade 2 — Pré-requisitos para Ativação da Fase 2 (Estoque e Compras Assistidas)

### 6. Fichas Técnicas, Fornecedores, FEFO e Alçadas (`docs/estoque.md` & `docs/schema/estoque.sql`)
- [ ] **`[CONFIRMAR]`** Controle de massa por bola/disco pronto ou insumos brutos.
- [ ] **`[PREENCHER]`** Pesagem real das fichas técnicas, embalagens `COUNTER_PICKUP_ONLY`, quebra técnica e fornecedores de Uberlândia.
- [ ] **`[CONFIRMAR]`** Alçadas de aprovação entre Geison e Lucas e perfil da Taliene no Dashboard.
