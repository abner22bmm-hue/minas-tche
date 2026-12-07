# STATUS.md — Projeto Minas Tchê (ROV Soluções Inteligentes)

**Última atualização:** 2026-12-06  
**Repositório:** `abner22bmm-hue/minas-tche`  
**Arquitetura do Agente:** **ROV Core (100% Python 3.12)** — legado TypeScript (`agent/`) migrado e removido.

---

## 1. Matriz de Status

Legenda oficial: **`feito`** (implementado, revisado e validado) · **`mock`** (estrutura pronta operando com dados/adapters simulados `[PREENCHER]`) · **`bloqueado`** (aguardando credencial, acesso externo ou confirmação fora deste ambiente).

### Frente 1 — Dashboard de Demonstração (`src/`, raiz Vercel)

| Item | Status | Detalhes / Observações |
| :--- | :---: | :--- |
| Next.js + Tailwind, 7 abas interativas | **feito** + **mock** | Painel demonstrativo Next.js 16 + Tailwind v4 em `src/` com dados simulados em `src/data/minasTcheData.ts` marcados com `[PREENCHER]`/`[CONFIRMAR]`. |
| Link de preview público na Vercel | **bloqueado** | Aguardando `VERCEL_TOKEN` / vínculo GitHub↔Vercel (`vercel.json` pronto na raiz). |

### Frente 2 — Agente WhatsApp na Arquitetura ROV Core (100% Python)

| Item | Status | Detalhes / Observações |
| :--- | :---: | :--- |
| Núcleo Python desacoplado (`rov_core/`) + Vertical (`configs/minas_tche/`) | **feito** | Fragmentação TypeScript/Node (`agent/`) eliminada. Toda lógica de atendimento, webhooks, follow-up, coexistência, guardrails e persistência roda exclusivamente em Python 3.12 (`pyproject.toml`, `app.py`). |
| Persistência de funil em banco (`SQLiteStorage` + `SupabaseMirroredStorage`) | **feito** | `rov_core/persistence.py` persiste `status_funil`, `ultima_interacao`, `nivel_intencao`, `etapa_followup`, `handoff_realizado`, `human_takeover`, `opt_out`, `funnel_events`, `followup_jobs`, `handoff_logs`, `media_cache`, `blocked_templates` e deduplicação de webhooks. `SupabaseMirroredStorage` espelha via PostgREST quando configurado no ambiente. |
| Filtro de intenção (Sérios vs. Brincalhões/Spam) | **feito** | `rov_core/intent_filter.py` classifica dinamicamente (`ALTO`, `MEDIO`, `BAIXO`, `BRINCALHAO_SPAM`), respondendo brincalhões/spam de forma econômica sem gastar tokens de LLM, sem agendar follow-ups e sem poluir o handoff humano. |
| Eficiência de tokens (Sumarização Progressiva + Prompt Enxuto + `OpenAICompatibleLLMProvider`) | **feito** | `rov_core/llm_engine.py`: `ProgressiveContextManager` comprime turnos antigos no SQLite, `LeanPromptBuilder` aplica orçamento `max_prompt_tokens_budget` e `OpenAICompatibleLLMProvider` faz HTTP real com retry 429/5xx, telemetria de uso e fallback determinístico. |
| Motor de Follow-up em 2 etapas (`24h` + `36h–48h`) com mídia em cache | **feito** | `rov_core/followup.py` + `rov_core/meta_client.py`: Etapa 1 (`<24h`) retoma ponto exato com imagem mapeada reutilizada do cache (`media_cache` TTL 29d, sem campo `image.view_once` no JSON da Cloud API para evitar HTTP 400); Etapa 2 (`36h–48h`) usa **exclusivamente Template Oficial da Meta** sanitizado contra `#132018`. |
| Handoff humano com `human_takeover=True` + **vCard** + **Resumo Executivo** | **feito** | `rov_core/handoff.py`: pausa bot imediatamente (`human_takeover=True`), cancela follow-ups pendentes e dispara para o WhatsApp do vendedor (padrão de teste `5534997418649`, e Geison em casos críticos) **vCard oficial** (`type: contacts`) + resumo estruturado, com fallback para template no erro `131047`. |
| Guardrails determinísticos (LGPD, CDC, Meta Anti-Ban) | **feito** | `rov_core/guardrails.py`: opt-out imediato sem falso positivo em `"não quero cebola"`/`"não quero"`, redação automática de CPF/cartão/CVV/RG com ou sem acentos, bloqueio CDC completo (preços/descontos/delivery/Pix), relógio 24h Meta, respeito a `HUMAN_ECHO_PAUSED`, rate limit e bloqueio persistente no erro `132015`. |
| Servidor HTTP FastAPI + CLI `test-handoff` | **feito** | `rov_core/api.py` + `app.py` (`/webhook/meta` com challenge GET e HMAC-SHA256, `/followups/run`, `/leads`, `/metrics`, CLI `test-handoff`). |
| Integração Yunes (`LiveYunesHttpAdapter` + `MockYunesAdapter`) | **feito** + **bloqueado** | `configs/minas_tche/yunes_adapter.py`: cliente HTTP real `LiveYunesHttpAdapter` pronto (`/v1/orders`, `/health`, `/v1/catalog`) com fallback para `MockYunesAdapter` quando credenciais reais da loja ainda estiverem com `[PREENCHER]` (`MATERIAL-PENDENTE.md` P0). |
| Suíte automatizada Python (`pytest` + `unittest` + `ruff` + `mypy`) | **feito** | Cobertura completa de especificação Meta Cloud API, clientes HTTP reais, guardrails, follow-up, handoff para `5534997418649`, filtro de intenção, sumarização, persistência SQLite/Supabase, FastAPI ASGI e pico de 300 conversas. |

### Frente 3 — Estoque Fase 2 (`docs/`)

| Item | Status | Detalhes / Observações |
| :--- | :---: | :--- |
| Especificação e DDL PostgreSQL (`estoque.md`, `estoque.sql`, `estoque.schema.json`) | **feito** | 12 tabelas, 3 views, triggers append-only e trava estrutural impedindo ordem de compra sem aprovação de `geison` ou `lucas`. |

---

## 2. Como Trocar os Mocks para Produção

| Área | Implementação Atual (Dev/Mock) | Como Ativar em Produção |
| :--- | :--- | :--- |
| **Meta Cloud API** | `MockMetaWhatsAppClient` em dev (`LiveMetaWhatsAppClient` validado em `rov_core/meta_client.py`) | Ativar `ROV_LIVE_META_CLIENT=true` e configurar `META_SYSTEM_USER_TOKEN`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `MINAS_TCHE_WABA_ID`, `MINAS_TCHE_PHONE_NUMBER_ID` e `META_HANDOFF_ALERT_TEMPLATE`. |
| **Integração Yunes** | `MockYunesAdapter` quando credenciais estão em `[PREENCHER]` (`LiveYunesHttpAdapter` pronto) | Configurar `YUNES_API_BASE_URL`, `YUNES_API_KEY` e `YUNES_STORE_CODE` (ativação automática em `create_yunes_adapter()` ou `ROV_LIVE_YUNES_ADAPTER=true`). |
| **Cardápio, Mídia e Contatos** | `configs/minas_tche/catalog.py`, `brand.py`, `contacts.py` | Substituir campos `[PREENCHER]`, URLs/`meta_media_id` reais das fotos do catálogo, templates aprovados na Meta e ajustar `MINAS_TCHE_LUCAS_PHONE` (teste atual `5534997418649`), `MINAS_TCHE_GEISON_PHONE` e `MINAS_TCHE_TALIENE_PHONE`. |
| **Banco em Nuvem (Supabase)** | `SQLiteStorage` local (`ROV_SQLITE_PATH`) | Definir `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` para ativar automaticamente `SupabaseMirroredStorage` mantendo durabilidade transacional em SQLite local. |
