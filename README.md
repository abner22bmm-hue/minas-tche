# Minas Tchê — Central Operacional IA & Arquitetura ROV Core (ROV Soluções Inteligentes)

Projeto completo para a pizzaria e rodízio **Minas Tchê** (Uberlândia - MG), desenvolvido pela **ROV Soluções Inteligentes**, com núcleo de atendimento **100% unificado em Python (`ROV Core`)**, dashboard executivo e especificação de estoque Fase 2.

> **Regras operacionais fundamentais:** operação de **retirada no balcão (0% delivery)**, pagamento presencial **somente na maquininha Stone na retirada**, integração com o sistema **Yunes isolada atrás de adapter**, guardrails determinísticos obrigatórios (**LGPD, CDC e Meta Anti-Ban**) e governança humana estrita (**o agente sugere compras, nunca compra sozinho**). Todos os dados dependentes do cliente estão marcados com `[PREENCHER]` ou `[CONFIRMAR]`.

---

## Arquitetura do Repositório

| Componente | Localização | Stack | Escopo |
| :--- | :--- | :--- | :--- |
| **ROV Core (Núcleo Reutilizável)** | [`rov_core/`](./rov_core/) e [`app.py`](./app.py) | **Python 3.12 + FastAPI + SQLite/Supabase** | Orquestrador, persistência de funil, espelho PostgREST, filtro de intenção (`ALTO`/`MEDIO`/`BAIXO`/`BRINCALHAO_SPAM`), sumarização progressiva + LLM HTTP, follow-up em 2 etapas (`24h` mídia cache + `36-48h` template), handoff com **vCard + Resumo Executivo**, guardrails **LGPD/CDC/Meta Anti-Ban** e coexistência Meta (`smb_message_echoes`) |
| **Vertical Minas Tchê** | [`configs/minas_tche/`](./configs/minas_tche/) | **Python 3.12** | Tom de voz, cardápio, mapeamento de mídias em cache, horários, regras `PICKUP_ONLY` + `STONE_ON_PICKUP`, vendedor de teste (`5534997418649`) e `LiveYunesHttpAdapter`/`MockYunesAdapter` |
| **Testes Automatizados** | [`tests/`](./tests/) | **pytest + unittest** | Suíte cobrindo especificação Meta Cloud API, clientes HTTP reais, guardrails (LGPD/CDC/Meta 24h), follow-up 2 etapas, handoff com vCard p/ `5534997418649`, filtro anti-spam/brincalhões, economia de tokens, persistência SQLite/Supabase, FastAPI webhooks e pico de 300 conversas |
| **Frente 1 — Dashboard Demo** | [`src/`](./src/), [`vercel.json`](./vercel.json) | Next.js 16 + Tailwind v4 | Painel executivo demonstrativo com 7 abas interativas pronto para preview na Vercel |
| **Frente 3 — Estoque (Fase 2)** | [`docs/estoque.md`](./docs/estoque.md) e [`docs/schema/`](./docs/schema/) | PostgreSQL 15+ / JSON Schema | Especificação técnica, DDL (`estoque.sql`), JSON Schema Draft 2020-12 e exemplos de fichas técnicas |

### Documentos de Controle e Arquitetura
- [`docs/rov-core.md`](./docs/rov-core.md) — Documentação técnica detalhada da arquitetura **ROV Core** em Python.
- [`MATERIAL-PENDENTE.md`](./MATERIAL-PENDENTE.md) — Lista priorizada do que coletar com Geison, Lucas e Taliene (começando por acesso/documentação da Yunes).
- [`STATUS.md`](./STATUS.md) — Status detalhado (`feito`, `mock` ou `bloqueado`) e guia para substituir mocks em produção.

---

## Como Executar Localmente

### 1. Agente ROV Core (Python 3.12)
```bash
# Instalar dependências da camada HTTP (o núcleo rov_core usa apenas stdlib Python)
pip install -r requirements.txt

# Executar testes automatizados completos
pytest
python3 -m unittest tests/test_api_webhook.py -v

# Validar fluxo completo de handoff (vCard + Resumo + human_takeover) para o vendedor de teste
python3 app.py test-handoff --vendor-phone 5534997418649

# Lint e tipagem estrita
ruff check rov_core configs tests app.py
mypy rov_core configs app.py

# Subir servidor FastAPI (webhooks Meta + métricas + agendador de follow-up)
uvicorn app:app --host 0.0.0.0 --port 8000

# Executar varredura manual da régua de follow-up
python3 app.py followup-tick
```

### 2. Dashboard Demonstrativo (Next.js)
```bash
npm install
npm run dev       # http://localhost:3000
npm run lint      # ESLint
npm run build     # build de produção (pronto para Vercel)
```
