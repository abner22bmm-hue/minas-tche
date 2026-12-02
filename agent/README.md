# Agente de WhatsApp — Minas Tchê (Fase 1)

Módulo isolado da **Frente 2** para atendimento receptivo, repasse humano com coexistência, fluxo ativo ético e governança interna do cliente **Minas Tchê** (Uberlândia - MG), projetado e operado pela **ROV Soluções Inteligentes**.

> **Nota sobre Fase 1 e Isolamento:** Nenhuma chamada real à Meta Cloud API ou ao sistema Yunes é realizada neste pacote. Todas as integrações externas ficam isoladas atrás de interfaces desacopladas (`MetaWhatsAppClient` e `YunesAdapter`) com implementações mockadas em memória.

---

## Regras Críticas de Negócio

1. **Somente Retirada no Balcão (`COUNTER_PICKUP`):** O Minas Tchê **não faz delivery**. Qualquer solicitação de entrega é recusada com educação, orientando o cliente e oferecendo agendar horário de retirada.
2. **Pagamento Somente na Maquininha Stone (`STONE_ON_PICKUP`):** O agente nunca gera chave Pix, link de pagamento ou cobrança no app; informa claramente que o pagamento ocorre exclusivamente na maquininha Stone no momento da retirada.
3. **Sem Invenção de Dados Reais (`[PREENCHER]`):** Cardápio real, preços finais, endereço completo em Uberlândia, horários exatos, WABA ID, tokens Meta, credenciais Yunes e telefones internos estão explicitamente marcados com `[PREENCHER]`.
4. **Governança Estrita:** Sugestões de alteração operacional entram sempre como `PENDING_APPROVAL` e **nunca** modificam cardápio, regras ou textos sem aprovação explícita de **Geison** ou **Lucas**.

---

## Arquitetura de Coexistência (Meta Cloud API + Tech Provider ROV)

A arquitetura usa a **API Oficial da Meta (WhatsApp Cloud API)** com a **ROV Soluções Inteligentes** atuando como **Tech Provider**, mantendo o número oficial atual da casa em **Coexistência** com o WhatsApp Business App:

- Quando um cliente envia mensagem, o webhook oficial (`field: "messages"`) passa pelo `WhatsAppAgentOrchestrator`.
- Se um humano da equipe responder diretamente pelo **WhatsApp Business App** no mesmo número, a Meta envia o evento `field: "smb_message_echoes"`. O `CoexistenceManager` detecta o eco e pausa o agente automaticamente (`HUMAN_ECHO_PAUSED`), evitando respostas duplicadas ou conflitantes.
- Se um gatilho de repasse (`COMPLAINT`, `OUT_OF_MENU`, `ORDER_ISSUE`, `REQUESTED_HUMAN`) for acionado, o bot envia resposta empática e muda a conversa para `HUMAN_HANDOFF` no mesmo número, registrando o motivo no `HandoffRepository` e notificando **Lucas** (e **Geison** em casos críticos).

```mermaid
flowchart TD
    W["Webhook Oficial Meta Cloud API<br/>(X-Hub-Signature-256 + hub.verify_token)"] --> E{"Tipo de Evento"}
    E -- "smb_message_echoes<br/>(Humano respondeu no WhatsApp Business App)" --> ECHO["CoexistenceManager: HUMAN_ECHO_PAUSED"]
    E -- "messages (Cliente)" --> OPT{"Opt-out?<br/>(PARAR / SAIR)"}
    OPT -- Sim --> OPTOUT["Marca optedOut=true e confirma descadastro"]
    OPT -- Não --> COEX{"Estado da Conversa"}
    COEX -- "HUMAN_HANDOFF ou<br/>HUMAN_ECHO_PAUSED" --> SILENT["Bot permanece em silêncio<br/>(Registra histórico para equipe)"]
    COEX -- "AI_ACTIVE" --> HOFF{"Gatilho de Repasse?<br/>COMPLAINT / ORDER_ISSUE /<br/>OUT_OF_MENU / REQUESTED_HUMAN"}
    HOFF -- Sim --> PAUSE["Pausa bot (HUMAN_HANDOFF)<br/>Responde com empatia no mesmo número<br/>Registra HandoffRepository + Alerta Interno"]
    HOFF -- Não --> INBOUND["Fluxo Receptivo"]
```

### Fluxo de Pedido Receptivo e Integração Yunes

```mermaid
flowchart LR
    M["Mensagem do Cliente"] --> V{"Validação de Regras"}
    V -- "Delivery?" --> DR["Recusa educada + oferece retirada"]
    V -- "Pix/Link?" --> PR["Reforça Stone na retirada"]
    V -- "Erro (qtd<=0, fora do menu,<br/>horário inválido)" --> ER["Orienta sem enviar à Yunes<br/>(ou escala OUT_OF_MENU)"]
    V -- "Ambíguo (ex: queijo e calabresa<br/>sem meio-a-meio / sem horário /<br/>obs. contraditória)" --> AMB["Pergunta objetiva de esclarecimento"]
    V -- "Itens + Horário válidos" --> SUM["Resumo completo + aviso Stone<br/>Aguarda confirmação explícita"]
    SUM -- "Sim / Confirmo" --> YUN["YunesAdapter.submitPickupOrder<br/>(clientOrderId idempotente + retry)"]
    YUN -- "Sucesso" --> OK["Código MT-XXXX + Horário + Endereço"]
    YUN -- "Falha após retries" --> ESC["Fallback seguro + ORDER_ISSUE<br/>+ Alerta crítico Lucas & Geison"]
```

---

## Estrutura de Pastas (`/agent`)

```text
agent/
├── package.json
├── tsconfig.json
├── tsconfig.build.json
├── vitest.config.ts
├── README.md
├── src/
│   ├── index.ts
│   ├── orchestrator.ts                # Orquestrador central (Meta + Coexistência + Fluxos + Métricas)
│   ├── config/
│   │   ├── restaurant.ts              # Config Minas Tchê + Meta Tech Provider + Yunes ([PREENCHER])
│   │   ├── catalog.ts                 # Cardápio mockado realista ([PREENCHER]) + aliases PT-BR
│   │   └── index.ts
│   ├── domain/
│   │   ├── types.ts                   # Sessões, pedidos rascunho, clientes, handoffs, governança
│   │   ├── phone.ts                   # Normalização de telefone e texto
│   │   ├── repositories.ts            # Repositórios em memória (isolamento por cliente)
│   │   └── index.ts
│   ├── meta/
│   │   ├── types.ts                   # Tipos oficiais Meta Webhook (messages, smb_message_echoes)
│   │   ├── webhook.ts                 # hub.verify_token + HMAC-SHA256 (X-Hub-Signature-256)
│   │   ├── client.ts                  # Interface MetaWhatsAppClient + MockMetaWhatsAppClient
│   │   ├── coexistence.ts             # CoexistenceManager (AI_ACTIVE / HUMAN_HANDOFF / HUMAN_ECHO_PAUSED)
│   │   └── index.ts
│   ├── adapters/yunes/
│   │   ├── types.ts                   # Interface YunesAdapter + contrato YunesPickupOrderPayload
│   │   ├── mock-yunes-adapter.ts      # MockYunesAdapter (fila, validação, idempotência, falhas/retry)
│   │   └── index.ts
│   └── flows/
│       ├── inbound.ts                 # Fluxo receptivo completo + parser + esclarecimentos
│       ├── handoff.ts                 # Detector determinístico/sentimento + repasse mesmo número
│       ├── outbound.ts                # Fluxo ativo ético (base própria, recorrente, opt-out, anti-manipulação)
│       ├── internal.ts                # Canal interno Geison (executivo) & Lucas (operacional) + governança
│       └── index.ts
└── tests/
    ├── friday-peak.test.ts            # Simulação de 300 conversas simultâneas/sequenciais de sexta
    ├── order-errors.test.ts           # Delivery, fora do cardápio, qtd/horário inválidos, Pix, falhas Yunes
    ├── ambiguous-order.test.ts        # Queijo e calabresa, mesma de sempre, obs. contraditória, sem horário
    ├── angry-customer.test.ts         # Cliente irritado, caps lock, empatia, silêncio após repasse
    └── outbound-and-internal.test.ts  # Recorrente, opt-out, anti-manipulação, smb_message_echoes, governança
```

---

## Variáveis e Campos `[PREENCHER]` Antes de Produção

### 1. Dados do Restaurante (`src/config/restaurant.ts`)
- `legalName`: Razão Social / CNPJ do Minas Tchê
- `address`: Endereço completo em Uberlândia - MG para retirada no balcão
- `pickupCounterInstructions`: Orientação física do balcão de retirada
- `googleMapsUrl`: Link do Google Maps
- `whatsappDisplayNumber`: Número oficial WhatsApp Business (`+55 34 ...`)
- `acceptedStoneMethodsText`: Bandeiras/modalidades exatas aceitas na maquininha Stone
- `dineInRodizioSummary`: Valor e dias do rodízio presencial
- `openingHours`: Dias, abertura, fechamento e último horário de retirada
- `minPrepLeadMinutes`, `pickupSlotIntervalMinutes`, `maxPizzasPerOrder`
- `contacts.geison.whatsappPhone`, `contacts.lucas.whatsappPhone`, `contacts.taliene.whatsappPhone`

### 2. Meta Cloud API & ROV Tech Provider (`src/config/restaurant.ts`)
- `meta.techProviderAppId`: App ID da ROV como Tech Provider na Meta
- `meta.wabaId`: WhatsApp Business Account ID do Minas Tchê
- `meta.phoneNumberId`: Phone Number ID do número em coexistência
- `meta.businessPortfolioId`: Business Portfolio ID
- `meta.webhookVerifyToken`: Segredo do challenge GET
- `meta.appSecret`: App Secret para validação HMAC-SHA256 (`X-Hub-Signature-256`)
- `meta.echoPauseCooldownMinutes`: Tempo de pausa após eco humano no Business App
- `outbound.recurringTemplateName` e `outbound.promoTemplateName`: Nomes dos templates aprovados pela Meta

### 3. Cardápio e Yunes (`src/config/catalog.ts` & `src/config/restaurant.ts`)
- `yunes.baseUrl`, `yunes.apiKey`, `yunes.storeCode`, `yunes.stoneTerminalLabel`
- Todos os sabores, preços (`priceLargeBrl`), regra de meio-a-meio (`HIGHEST_FLAVOR` vs `AVERAGE_FLAVOR`), bordas recheadas, adicionais, bebidas e códigos SKU/PDV correspondentes no Yunes.

---

## Como Trocar os Mocks pelas Integrações Reais

### 1. Substituindo `MockYunesAdapter` pela API Real do Yunes
Crie uma classe implementando `YunesAdapter` (em `src/adapters/yunes/live-yunes-adapter.ts`):
- `submitPickupOrder(payload)`: enviar `POST` para `${yunes.baseUrl}/orders` com `Authorization: Bearer ${yunes.apiKey}`, mantendo `clientOrderId` no cabeçalho/payload para idempotência e garantindo `fulfillmentType: 'COUNTER_PICKUP'` e `paymentMethod: 'STONE_ON_PICKUP'`.
- `getOrderStatus(idOrCode)`: consultar status da comanda na cozinha.
- `healthCheck()`: ping leve no endpoint de saúde do PDV/ponte local.
- `getCatalogSnapshot()`: sincronizar itens, preços e disponibilidade direto do PDV Yunes.

Injete no orquestrador:
```ts
const orchestrator = new WhatsAppAgentOrchestrator({
  yunesAdapter: new LiveYunesAdapter(config.yunes),
  metaClient: new LiveMetaWhatsAppClient(config.meta),
});
```

### 2. Substituindo `MockMetaWhatsAppClient` pela Meta Graph API
Implemente `MetaWhatsAppClient` fazendo `POST https://graph.facebook.com/v22.0/${phoneNumberId}/messages` com o token de sistema do Tech Provider da ROV e mantenha a verificação `verifyWebhookChallenge` + `verifyWebhookSignature` no servidor HTTP que recebe os webhooks da Meta.

---

## Como Executar

```bash
cd agent
npm install
npm run typecheck
npm run build
npm test
```
