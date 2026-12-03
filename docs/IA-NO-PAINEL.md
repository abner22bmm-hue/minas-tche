# IA-NO-PAINEL.md — Arquitetura do Assistente Operacional Embutido

**Cliente:** Minas Tchê (Uberlândia - MG) · Consultoria: **ROV Soluções Inteligentes**  
**Branch:** `agente/dark-ux-ia`  
**Status atual:** Pronto para operação com **`MockAssistantProvider`** (zero chaves ou SDKs externos no repositório).

---

## 1. Arquitetura Geral

O assistente de IA atua sobre a **mesma camada de operações** (`OperationsProvider`) usada pelos cliques humanos na interface. Isso garante que toda regra de negócio, validação `zod` e trilha de auditoria no **"Pulso da operação"** se apliquem de forma idêntica, seja a ação disparada por um botão da tela ou proposta pelo assistente.

```mermaid
flowchart LR
  UI["UI do Painel (7 Abas + Drawers)"] --> OPS["OperationsProvider (src/lib/operations/store.tsx)"]
  AIUI["AssistantDrawer (⌘K / Ctrl+K)"] --> CTX["buildSafeDashboardContext (sem PII)"]
  CTX --> API["POST /api/assistant (Zod + NDJSON Stream)"]
  API --> PROV["AssistantProvider (MockAssistantProvider por padrão)"]
  PROV -- "Texto em streaming + Proposals" --> AIUI
  AIUI -- "auto (imediato) / confirmar (HITL)" --> OPS
  AIUI -- "somente-humano (bloqueado)" --> BLOCK["Card de Bloqueio -> Aba Estoque (Geison/Lucas)"]
  OPS --> YUNES["YunesAdapter (mock isolado)"]
  OPS --> PULSO["Pulso da Operação (tag IA + quem confirmou)"]
```

### Arquivos da camada de IA e operações

| Camada | Arquivo | Responsabilidade |
| :--- | :--- | :--- |
| Tipos e alinhamento | `src/lib/operations/types.ts` | Contratos operacionais + espelho semântico de `agent/src/flows/internal.ts` (`InternalApprover`, `GovernanceSuggestionStatus`, `AgentHandoffReasonCode`). |
| Estado compartilhado | `src/lib/operations/store.tsx` | `OperationsProvider` + `useOperations()` + `executeAiAction()` com validação `zod` e trava programática contra compras autônomas. |
| Registro de ações | `src/lib/ai/actions.ts` | Catálogo das 11 ações, schemas `zod`, metadados de reversibilidade/alcance e os 3 níveis de permissão. |
| Contexto sem PII | `src/lib/ai/context.ts` | `buildSafeDashboardContext()` + `SafeDashboardContextSchema` removendo nomes e telefones de clientes. |
| Provedor desacoplado | `src/lib/ai/provider.ts` | Interface `AssistantProvider`, `MockAssistantProvider` determinístico com streaming e `resolveAssistantProvider()`. |
| Route Handler | `src/app/api/assistant/route.ts` | Endpoint `POST` (compatível com Next.js 16.5 `cacheComponents: true`), validação `zod`, streaming NDJSON e simulação opcional de erro. |
| Interface do Assistente | `src/components/assistant/AssistantDrawer.tsx` | Drawer acessível (`FocusTrapDrawer`), atalho `⌘K`/`Ctrl+K`, sugestões contextuais por aba, cards `Auto` / `Confirmar` / `Somente humano`, estados vazio/streaming/erro. |

---

## 2. Catálogo de Ações e Política de Permissões (3 Níveis)

Baseada na skill `human-in-the-loop-design` (reversibilidade × alcance) e nas regras invioláveis da Minas Tchê:

| Ação (`name`) | Nível | Reversibilidade | Alcance | Contrato `zod` (`input`) | Comportamento no Painel |
| :--- | :---: | :---: | :---: | :--- | :--- |
| `navegar_aba` | **`auto`** | Reversível | Visualização | `{ tab: TabKey }` | Executa imediatamente, atualiza `?aba=` e registra `IA` no Pulso. |
| `trocar_periodo` | **`auto`** | Reversível | Visualização | `{ periodo: 'sexta' \| 'semana' \| 'mes' }` | Executa imediatamente, atualiza `?periodo=` e registra `IA` no Pulso. |
| `filtrar_lista` | **`auto`** | Reversível | Visualização | `{ alvo: 'alertas' \| 'pedidos' \| 'repasses' \| 'fefo', valor: string }` | Aplica o filtro, navega para a aba e registra `IA` no Pulso. |
| `resumir_tela` | **`auto`** | Reversível | Visualização | `{ foco?: 'executivo' \| 'operacional' }` | Gera resumo da tela atual com base no contexto sem PII e registra `IA` no Pulso. |
| `abrir_drawer_integracao` | **`auto`** | Reversível | Visualização | `{ drawer: 'yunes' \| 'stone' \| 'checklist' }` | Abre o painel técnico correspondente para consulta. |
| `avancar_pedido` | **`confirmar`** | Moderada | Operação turno | `{ orderCode: string, stoneMethod?: StonePaymentMethod }` | Exibe card HITL com código e próximo estágio; só sincroniza via `YunesAdapter` após clique em **Confirmar** por Lucas ou Geison. |
| `resolver_repasse` | **`confirmar`** | Moderada | Operação turno | `{ handoffCode: string }` | Exibe card HITL; só marca repasse como resolvido após confirmação humana. |
| `converter_repasse_em_regra` | **`confirmar`** | Moderada | Operação turno | `{ handoffCode: string }` | Exibe card HITL; só incorpora aprendizado à IA após confirmação humana. |
| `ajustar_quantidade_compra` | **`confirmar`** | Reversível | Operação turno | `{ suggestionId: string, itemLabel?: string, novaQuantidade: number }` | Altera apenas o rascunho de quantidade na aba Estoque após confirmação humana; **mantém status pendente** (nunca aprova). |
| `aprovar_compra` | **`somente-humano`** | Bloqueada p/ IA | Financeiro | `{ suggestionId?, itemLabel? }` | **Bloqueada no registro e no store.** Exibe card de governança (*"O agente sugere, nunca compra"*) e atalho seguro para a aba `Estoque`. |
| `recusar_compra` | **`somente-humano`** | Bloqueada p/ IA | Financeiro | `{ suggestionId?, itemLabel? }` | **Bloqueada no registro e no store.** Redireciona Geison/Lucas para decisão manual na aba `Estoque`. |

---

## 3. Privacidade: Contexto Estritamente Sem PII

Antes de qualquer chamada a `POST /api/assistant`, o cliente monta o snapshot via `buildSafeDashboardContext()` (`src/lib/ai/context.ts`).

**O que entra no contexto enviado ao servidor/provedor:**
- Aba ativa (`activeTab`), período (`scenarioKey`) e filtros visuais ativos.
- KPIs agregados (pedidos, receita estimada, ticket médio, tempo de resposta, taxa de conversão, taxa de repasse, opt-out respeitado).
- Fila operacional sanitizada contendo **somente códigos, status, horários e totais** (ex.: `#MT-4821`, `#RP-108`, `pur-1`, `#L-409`).

**O que NUNCA entra no contexto enviado à IA:**
- `customerName` (nomes de clientes de pedidos ou repasses).
- `customerPhoneMasked` ou qualquer número de telefone/WhatsApp.
- Mensagens privadas ou dados sensíveis de pagamento.

---

## 4. Trilha de Auditoria ("Pulso da operação")

Toda ação disparada ou bloqueada pelo assistente registra uma entrada cronológica no card **"Pulso da operação"** (`Visão geral`) com:
- Badge visual **`IA`** (`isAiAction: true`).
- Tag de categoria e nível (`Auto · Navegação`, `Confirmado · Cozinha`, `Confirmado · Estoque`, `Somente humano`).
- Campo **`Confirmado por`** indicando quem aprovou (`Automático (leitura)`, `Lucas (Gestor)`, `Geison (Dono)` ou `Bloqueado pela governança`).

---

## 5. Como Plugar um Provedor Real de LLM no Futuro

A interface `AssistantProvider` em `src/lib/ai/provider.ts` desacopla totalmente o painel de qualquer fornecedor de modelo:

```ts
export interface AssistantProvider {
  readonly id: string;
  readonly label: string;
  readonly mode: 'mock' | 'live';
  streamResponse(request: AssistantRequest): AsyncGenerator<AssistantStreamEvent>;
}
```

Passos para ativar um provedor real (Anthropic, OpenAI ou Gemini) após autorização do cliente:
1. Criar uma classe (ex.: `src/lib/ai/providers/liveProvider.ts`) implementando `AssistantProvider` e traduzindo `AI_ACTION_REGISTRY` para tool calling nativo do provedor escolhido.
2. Configurar variáveis de ambiente **somente no servidor** (Vercel / ambiente de produção, nunca em `NEXT_PUBLIC_*` nem commitadas no Git):
   - `ASSISTANT_PROVIDER` (`anthropic` | `openai` | `gemini` | `mock`)
   - `ASSISTANT_API_KEY` (chave do provedor escolhido)
   - `ASSISTANT_MODEL` (identificador do modelo)
3. Atualizar `resolveAssistantProvider()` em `src/lib/ai/provider.ts` para instanciar o provedor real quando `ASSISTANT_PROVIDER` e `ASSISTANT_API_KEY` estiverem presentes, mantendo fallback automático para `MockAssistantProvider` caso contrário.
4. **Manter intactos os guardrails no cliente e no servidor:**
   - **Nunca** registrar `aprovar_compra` ou `recusar_compra` como ferramentas executáveis no modelo (manter `somente-humano` fora da execução, conforme `human-in-the-loop-design`).
   - Sempre revalidar cada proposta retornada pelo modelo com `validateActionInput()` (`zod`) antes de oferecer confirmação ou executar `auto`.
   - Preservar `buildSafeDashboardContext()` para que nenhum dado pessoal (PII) seja enviado ao provedor externo.

---

## 6. Limites de Segurança e Regras Invioláveis da Minas Tchê

1. **0% delivery / 100% retirada no balcão:** o assistente não cria nem sugere fluxos de entrega ou motoboy.
2. **Pagamento apenas presencial na Stone:** o assistente nunca gera link de pagamento ou Pix online no WhatsApp.
3. **0% autonomia de compra:** `decidePurchase()` em `src/lib/operations/store.tsx` recusa programaticamente qualquer chamada com `origin.actor === 'ia'`, mesmo se um provedor futuro tentar forjar o evento.
4. **Coexistência no mesmo número:** repasses resolvidos pelo assistente mantêm a conversa no número oficial da Minas Tchê.
5. **Alinhamento com o Agente de WhatsApp (`/agent`):** os estados de aprovação (`PENDING_APPROVAL` / `APPROVED` / `REJECTED`), aprovadores (`geison` / `lucas`) e códigos de motivo de repasse (`COMPLAINT`, `OUT_OF_MENU`, `ORDER_ISSUE`, `REQUESTED_HUMAN`) espelham `agent/src/flows/internal.ts` e `agent/src/domain/types.ts`.
6. **Zero chaves no repositório:** nenhuma credencial, token real ou SDK proprietário é instalado ou salvo neste repositório.
