# Arquitetura ROV Core (100% Python) — Vertical Minas Tchê

Este documento descreve a arquitetura unificada **ROV Core** em Python 3.12 para atendimento, qualificação de funil, reengajamento em 2 etapas, transbordo humano com vCard e governança de conformidade da **Minas Tchê** (Uberlândia - MG).

---

## 1. Visão Geral e Separação Modular

O código do agente, webhooks, agendador de follow-up, cliente WhatsApp, persistência e adaptadores foi consolidado **exclusivamente em Python**, eliminado qualquer fragmentação anterior com TypeScript/Node.js no agente (`agent/` removido).

- **`rov_core/` (Núcleo reutilizável — agnóstico de vertical):**
  - `config.py`: Contratos tipados (`VerticalConfig`, `CatalogConfig`, `MediaAsset`, `VendorContact`, `FollowUpConfig`, `GuardrailsConfig`, `LLMConfig`).
  - `persistence.py`: Persistência transacional em **SQLite** (`leads`, `conversation_messages`, `funnel_events`, `followup_jobs`, `handoff_logs`, `coexistence_states`, `outbound_rate_limits`, `processed_webhooks`, `media_cache`, `blocked_templates`, `governance_alerts`, `governance_suggestions`) + `FunnelLogger`.
  - `supabase_client.py`: Adaptador PostgREST real (`SupabaseLeadMirror` + `SupabaseMirroredStorage` com retry 429/5xx e fallback local seguro em SQLite).
  - `intent_filter.py`: Classificação dinâmica (`IntentFilter`) separando leads sérios (`ALTO`/`MEDIO`), curiosos (`BAIXO`) e brincalhões/spam (`BRINCALHAO_SPAM`).
  - `llm_engine.py`: `ProgressiveContextManager` (sumarização progressiva de turnos antigos no SQLite) + `LeanPromptBuilder` (envio do subconjunto relevante com teto `max_prompt_tokens_budget`) + `OpenAICompatibleLLMProvider` (HTTP com retry e telemetria real de tokens) + `DeterministicFallbackProvider`.
  - `guardrails.py`: Travas determinísticas obrigatórias de **LGPD** (sem falso positivo em `"não quero cebola"` / `"não quero"`), **CDC** (preços, descontos, delivery, Pix) e **Meta Anti-Ban** (janela 24h, pausa por eco humano e bloqueio persistente de templates no erro `132015`).
  - `meta_client.py`: Validação GET/HMAC-SHA256, `validate_meta_message_payload` estrito conforme WhatsApp Cloud API (sem `image.view_once` no JSON wire para evitar HTTP 400), upload multipart `/media`, cache TTL de 29 dias com fallback de ID expirado, retry HTTP 429/5xx, `LiveMetaWhatsAppClient` e `MockMetaWhatsAppClient`.
  - `coexistence.py`: Controle de pausa automática (`HUMAN_HANDOFF`, `HUMAN_ECHO_PAUSED`, `AI_ACTIVE`) em UTC persistido no SQLite.
  - `followup.py`: Motor de reengajamento em 2 etapas (`24h` e `36h–48h`) + campanhas éticas para base própria com tratamento de `MetaAPIError` e sanitização `#132018`.
  - `handoff.py`: Transbordo imediato (`human_takeover = True`), cancelamento de follow-ups, envio de vCard + Resumo Executivo estruturado para o WhatsApp do vendedor/proprietário e fallback por template oficial em erro `131047`.
  - `governance.py`: Canal interno para **Geison** (executivo) e **Lucas** (operacional) e trava `PENDING_APPROVAL`.
  - `orchestrator.py`: Pipeline principal `ROVCoreOrchestrator` incluindo tratamento de `MESSAGE_STATUS` com códigos Meta assíncronos.
  - `api.py`: Servidor HTTP **FastAPI** (`/webhook/meta`, `/followups/run`, `/conversations/{phone}/resume`, `/leads`, `/metrics`, `/health`).

- **`configs/minas_tche/` (Configuração específica da vertical):**
  - `brand.py`: Identidade, tom de voz, horários e regras comerciais (`PICKUP_ONLY`, `STONE_ON_PICKUP`).
  - `catalog.py`: Cardápio da Minas Tchê (sabores, bordas, adicionais, bebidas) e mapa de imagens em cache (`MediaAsset` com política lógica `view_once=True`).
  - `contacts.py`: Contatos de Lucas (padrão de teste `5534997418649`), Geison e Taliene, templates aprovados da Meta e variáveis de ambiente.
  - `yunes_adapter.py`: Interface `YunesAdapter`, `LiveYunesHttpAdapter` (HTTP `/v1/orders`, `/health`, `/v1/catalog`), `MockYunesAdapter` e fábrica `create_yunes_adapter`.
  - `vertical.py`: `MinasTcheVerticalHandler` implementando a máquina de estados determinística de pedidos (meio-a-meio, bordas, contradições, horários e emissão `MT-XXXX`).

---

## 2. Pipeline de Atendimento e Funil (SQLite)

```mermaid
flowchart TD
    W["POST /webhook/meta (HMAC-SHA256)"] --> D["Deduplicação persistente SQLite"]
    D --> L1["LGPD Pré-check: Opt-out? PII sensível?"]
    L1 -- "Opt-out" --> OPT["opt_out=True | Cancela follow-ups | status_funil=OPT_OUT"]
    L1 -- "PII (CPF/Cartão)" --> RED["Redige PII antes de salvar | Alerta segurança LGPD"]
    L1 -- "Limpo" --> COEX{"Coexistência / human_takeover?"}
    COEX -- "Pausado" --> SIL["Registra histórico em silêncio"]
    COEX -- "AI_ACTIVE" --> INT["IntentFilter: Sério vs Curioso vs Brincalhão/Spam"]
    INT -- "BRINCALHAO_SPAM" --> SPAM["Resposta econômica | Sem LLM | Sem follow-up | Sem handoff"]
    INT -- "Sério" --> HOFF{"Gatilho de Handoff?"}
    HOFF -- "Sim" --> HV["human_takeover=True | vCard + Resumo p/ Vendedor"]
    HOFF -- "Não" --> VERT["MinasTcheVerticalHandler / AIEngine Enxuto"]
    VERT --> CDC["Guardrails CDC + Relógio 24h Meta"]
    CDC --> SEND["Resposta WhatsApp + Atualiza status_funil"]
    SEND --> FUP["Agenda Follow-up (Etapa 1 <24h, Etapa 2 36-48h)"]
```

### Colunas Principais da Tabela `leads`
- `status_funil`: `NOVO`, `EM_ATENDIMENTO`, `QUALIFICADO`, `AGUARDANDO_HORARIO`, `AGUARDANDO_CONFIRMACAO`, `CONVERTIDO`, `TRANSBORDO_HUMANO`, `PERDIDO_INATIVIDADE`, `OPT_OUT`, `DESCARTADO_SPAM`.
- `ultima_interacao`: Timestamp UTC da última interação.
- `nivel_intencao`: `ALTO`, `MEDIO`, `BAIXO`, `BRINCALHAO_SPAM`.
- `etapa_followup`: `0` (inicial), `1` (janela 24h enviada), `2` (template 36–48h enviado).
- `handoff_realizado` / `human_takeover`: Flags booleanas persistentes de transbordo humano.
- `opt_out`: Flag permanente de descadastro LGPD.
- `context_summary`: Resumo progressivo compacto dos turnos antigos já comprimidos.

---

## 3. Régua de Follow-up em 2 Etapas e Mídia Econômica

1. **Etapa 1 (Janela gratuita `< 24h`, padrão `+2h`):**
   - Só dispara se `opt_out=False`, `human_takeover=False`, `nivel_intencao` sério (`ALTO`/`MEDIO`), sem pausa por eco humano e `(now - last_inbound_at) < 24h`.
   - Retoma o ponto exato do funil/rascunho e anexa a **imagem mapeada do catálogo** via `send_catalog_image_view_once()`, reutilizando `meta_media_id` da tabela `media_cache` (TTL 29 dias, zero reupload) em payload oficial `type: "image"` (sem enviar `image.view_once` no JSON para evitar HTTP 400 na Cloud API).
2. **Etapa 2 (Janela `36h` a `48h`, padrão `+38h`):**
   - Fora da janela de 24h, o guardrail bloqueia texto livre e exige envio exclusivamente via `send_template_message()` com **Template Oficial aprovado pela Meta** (parâmetros sanitizados contra `#132018` e respeito automático a bloqueios `#132015`).
   - Se ultrapassar `48h` sem resposta, registra `PERDIDO_INATIVIDADE`.

---

## 4. Handoff Humano (vCard + Resumo Executivo)

Ao detectar fechamento (`CLOSING_READY`), solicitação de humano (`REQUESTED_HUMAN`), negociação fora de alçada (`NEGOTIATION_OUT_OF_SCOPE`), reclamação (`COMPLAINT`), item fora do cardápio (`OUT_OF_MENU`) ou erro no pedido (`ORDER_ISSUE`/`YUNES_FAILURE`):
1. Grava `human_takeover = True` e `handoff_realizado = True` no SQLite e cancela follow-ups pendentes.
2. Envia mensagem acolhedora ao cliente no mesmo número oficial.
3. Dispara no WhatsApp do vendedor/proprietário (`Lucas` — teste configurado em `5534997418649`, e `Geison` em casos críticos), com fallback automático para template oficial (`META_HANDOFF_ALERT_TEMPLATE`) se ocorrer erro `131047`:
   - **vCard oficial** (`type: "contacts"` estrito conforme Graph API + payload `.vcf` 3.0) com telefone e nome do lead.
   - **Resumo Executivo estruturado**: Nome, Produtos/Interesse exato, Objeções levantadas, Urgência e Próximo passo sugerido.

---

## 5. Como Executar e Trocar Mocks em Produção

### Executar Servidor e Testes Localmente
```bash
# Testes automatizados (núcleo + fluxos Minas Tchê + integrações HTTP reais + FastAPI)
pytest
python3 -m unittest tests/test_api_webhook.py -v

# Teste completo de handoff via HTTP local contra vendedor 5534997418649
python3 app.py test-handoff --vendor-phone 5534997418649

# Lint e tipagem estrita
ruff check rov_core configs tests app.py
mypy rov_core configs app.py

# Servidor webhook FastAPI
uvicorn app:app --host 0.0.0.0 --port 8000

# Varredura manual da fila de follow-up
python3 app.py followup-tick
```

### Variáveis de Ambiente para Produção
- `ROV_SQLITE_PATH`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ROV_SUPABASE_MIRROR`.
- `ROV_LIVE_META_CLIENT`: `true` para ativar `LiveMetaWhatsAppClient` na Meta Graph API `v22.0`.
- `ROV_VERIFY_META_SIGNATURE`: `true` para exigir `X-Hub-Signature-256`.
- `META_SYSTEM_USER_TOKEN`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `MINAS_TCHE_WABA_ID`, `MINAS_TCHE_PHONE_NUMBER_ID`, `META_HANDOFF_ALERT_TEMPLATE`.
- `ROV_LLM_API_KEY`, `ROV_LLM_ENABLED`, `ROV_LLM_MODEL`, `ROV_LLM_API_BASE_URL`: ativam `OpenAICompatibleLLMProvider` (com proteção pós-LLM ativa).
- `MINAS_TCHE_LUCAS_PHONE` (padrão `5534997418649`), `MINAS_TCHE_GEISON_PHONE`, `MINAS_TCHE_TALIENE_PHONE`.
- `YUNES_API_BASE_URL`, `YUNES_API_KEY`, `YUNES_STORE_CODE`, `ROV_LIVE_YUNES_ADAPTER`.
