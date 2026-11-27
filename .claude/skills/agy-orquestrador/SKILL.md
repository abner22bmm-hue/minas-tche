---
name: agy-orquestrador
description: Orquestra agentes agy/Antigravity em paralelo nas contas configuradas (ORQ_CONFIG ou gemini4/flash) usando git worktrees, scripts determinísticos, leva.sh e revisão independente (Neon), poupando tokens do orquestrador. Use ao coordenar implementações multi-tarefa no repositório.
---

# Orquestrador Multi-Agente `agy`

## Invariantes (leitura obrigatória)

1. **Orquestrador magro:** só planeja, escreve plano/briefs, executa `leva.sh` (ou scripts granulares), lê resumo/relatório curto (`.orq/relatorios/<ID>.md`, fallback `docs/relatorios/<ID>.md`) e veredito, e integra. Nunca lê código-fonte, diffs nem saída bruta (`log=`).
2. **Estado só em arquivos:** coordenação fica em `.orq/` (`briefs/`, `relatorios/`, `estado/`, `status/`, `revisoes/`, `cotas/`) e `docs/CONTRATOS.md`; nunca em histórico de conversa ou MCP.
3. **Isolamento Git:** um `git worktree` (`.orq/wt/<ID>`) e uma branch (`agente/<ID>`) por tarefa.
4. **Escritor único por arquivo:** tarefas paralelas têm arquivos exclusivos; interseções viram dependência sequencial no DAG (`fila.sh validar`).
5. **Revisão independente obrigatória:** todo **código** exige `VEREDITO: PASS` de `gemini-4-neon-high` (papel `revisor` das contas configuradas, com fallback automático) em **1 chamada `--lote` por leva** após `fronteira.sh` + testes locais; tarefas só de doc e re-revisões de triagem usam `revisor_doc` (`gemini-4-neon-high`). Modelos `claude-*`/`gpt-*` são proibidos nos scripts (`exit 64`).
6. **Limite de correções:** no máximo **2 correções** por tarefa; estourou, pare e relate ao usuário.
7. **Integração sequencial:** integre uma branch por vez (`integrar.sh`), rodando a suíte configurada após cada merge.
8. **Cota esgotada:** fallback automático entre contas configuradas; se todas esgotarem (`exit 3`), pare e avise o usuário.
9. **Segredo fora do git:** nunca grave logins (`.gemini`, `agy-flash`), tokens OAuth, chaves ou e-mails no repositório.
10. **Aprovação de leva:** nenhuma leva nova é despachada sem aprovação explícita do usuário, salvo autonomia registrada na sessão.

> **Aviso de risco (Termos do Antigravity):** acionar login de consumidor por terceiros e automatizar troca de contas pode violar os Termos de Serviço do Antigravity. Use por conta e risco do usuário.

**Diretório de execução:** rode todos os comandos a partir da **raiz do repositório** principal:
```bash
SK=.claude/skills/agy-orquestrador
```

---

## 0) Preparação e Configuração (`.orq/config.json`)

1. Garanta `.orq/` no `.gitignore` do repositório.
2. Opcionalmente crie `.orq/config.json` (`ORQ_CONFIG`): define `testes` (obrigatório para `integrar.sh`/`leva.sh` se `ORQ_TESTES` não estiver setado), `remoto` (`origin`), `briefs_dir` (`.orq/briefs`), `relatorios_dir` (`.orq/relatorios`), `idle_timeout` (`300`) e `contas` (N contas com `home` e `modelos`: `construtor`, `revisor`, `revisor_doc`, `smoke`). Se ausente, usa `gemini4` (`AGY_HOME_GEMINI4=/root`) e `flash` (`AGY_HOME_FLASH=/root/agy-flash`).
3. Verifique login e saúde das contas:
   ```bash
   bash "$SK/scripts/contas.sh" check
   bash "$SK/scripts/contas.sh" smoke --timeout 60s
   ```
   - Se `SEM_LOGIN`, autentique via `tmux`:
     ```bash
     bash "$SK/scripts/login.sh" iniciar <conta>
     bash "$SK/scripts/login.sh" codigo <conta> "<CODIGO>"
     ```
   - Para testar login sem tocar nos HOMEs reais: `login.sh verificar <conta> --home-teste <dir> [--codigo <CODIGO>]`.

---

## 1) Caminho Principal: Execução em Turno Único (`leva.sh`)

1. Registre contratos compartilhados em `docs/CONTRATOS.md` (ou equivalente) antes de despachar.
2. Monte `<plano.json>` (`id_plano`, `base`, `testes`, `max_paralelo`, `tarefas[]` com `id`, `conta`, `tipo`, `complexidade`, `modelo`, `brief`, `arquivos`, `depende_de`), valide o DAG e peça aprovação ao usuário:
   ```bash
   bash "$SK/scripts/fila.sh" validar --plano <plano.json>
   ```
3. Execute toda a leva em turno único (poupando tokens do orquestrador):
   ```bash
   bash "$SK/scripts/leva.sh" --plano <plano.json> [--retomar] [--ate-onda N] [--sem-cota] [--sem-push]
   ```
   - Fluxo por onda: `cota.sh ler` -> `worktree.sh criar` -> `despachar.sh` paralelo (até `max_paralelo`) -> checkpoint (`worktree.sh salvar` + `estado.sh salvar`) -> gates locais (`fronteira.sh` + testes no worktree) -> até 2 correções (`brief-correcao.md`) -> revisão (`--escopo doc` Neon ou 1 chamada `revisar.sh --lote` Neon para código da onda) -> `integrar.sh` sequencial (acionando `worktree.sh sincronizar` em conflito `exit 2`) -> `cota.sh delta`.
   - Saída: apenas resumo final (`<= 25` linhas): `PLANO <id> status=<CONCLUIDO|PARCIAL|BLOQUEADO> ...`.
4. **Retomada após `/clear` ou queda de container:**
   ```bash
   bash "$SK/scripts/estado.sh" restaurar --id-plano <ID_PLANO>
   bash "$SK/scripts/leva.sh" --plano <plano.json> --retomar
   ```

---

## 2) Briefs, Templates e Relatórios (`.orq/`)

- **Briefs:** grave em `.orq/briefs/<ID>.md` (`ORQ_BRIEFS_DIR`, fallback de leitura `docs/briefs/<ID>.md`).
- **Relatórios:** agentes gravam em `.orq/relatorios/<ID>.md` (`ORQ_RELATORIOS_DIR`, fallback `docs/relatorios/<ID>.md`), com `<= 30` linhas e última linha `STATUS: PRONTO` ou `STATUS: BLOQUEADO`.
- **Templates em `"$SK/templates/"` (nível raso):**
  - Base: `brief.md`, `relatorio.md`, `revisao.md`, `revisao-lote.md`.
  - Papéis e correção: `brief-construtor.md`, `brief-testador.md`, `brief-arquiteto.md`, `brief-revisor.md`, `brief-correcao.md`.

---

## 3) Modelos, Heurística Hydrogen e Watchdog

- **Regra definitiva de modelos:** nenhum script aceita `claude-*` ou `gpt-*` via `agy` (recusa com `exit 64`). Toda revisão nos scripts usa `gemini-4-neon-high` (papéis `revisor` / `revisor_doc` com fallback automático entre contas configuradas). Revisão por outro fornecedor, quando estritamente necessária, é feita fora dos scripts pelo orquestrador.
- **Heurística Hydrogen (`fila.sh modelo`):**
  ```bash
  bash "$SK/scripts/fila.sh" modelo --tipo <codigo|doc|teste|arquitetura> --complexidade <baixa|media|alta|critica> [--arquivos-n N] [--correcao C]
  ```
  - `T=doc` e `K=baixa` e `C=0` -> `gemini-4-hydrogen-low`
  - (`K=baixa` e `N<=2` e `C=0`) ou (`T=doc` e `K=media` e `C=0`) -> `gemini-4-hydrogen-medium`
  - `K=critica` ou (`K=alta` e `C>=1`) -> `gemini-4-hydrogen-xhigh`
  - Demais casos (`K=media` com `N>=3` ou `C>=1`, `K=alta` com `C=0`) -> `gemini-4-hydrogen-high`
- **Watchdog de inatividade (`despachar.sh`):** `--idle-timeout` padrão é `300` s (`ORQ_IDLE_TIMEOUT`). Modelos `high`/`xhigh` podem pensar sem escrever arquivos por mais de 5 min; para esses modelos, use `--idle-timeout 0` ou `--idle-timeout 1200` (ou maior) para evitar falso positivo (`exit 5`).

---

## 4) Scripts Granulares (Diagnóstico e Operação Assistida)

| Script | Uso principal |
|---|---|
| `contas.sh` | `listar`, `home <conta>`, `modelo <conta> <papel>`, `check [conta]`, `smoke [conta] [--timeout 60s]` |
| `login.sh` | `iniciar <conta>`, `codigo <conta> <CODIGO>`, `verificar <conta> --home-teste <dir> [--codigo <C>]` |
| `cota.sh` | `ler [conta] [--salvar <arq>] [--timeout 20s]`, `delta --id ID --conta C --antes <j1> --depois <j2> [--tarefas id1,id2]` |
| `fila.sh` | `validar --plano <arq>`, `prontas --plano <arq> --estado <est.json> [--propagar-bloqueios]`, `modelo ...` |
| `estado.sh` | `iniciar --plano <arq> [--forcar]`, `atualizar ...`, `resumo --id-plano P`, `salvar --id-plano P [--remoto R]`, `restaurar --id-plano P [--remoto R]` |
| `worktree.sh` | `criar ID [base]`, `remover ID [--forcar]`, `salvar ID [--remoto R]`, `restaurar ID [--remoto R]`, `sincronizar ID [alvo]` |
| `despachar.sh` | `--conta C\|auto --modelo M --dir D --brief F --id ID [--timeout 45m] [--idle-timeout SEG] [--sem-fallback]` |
| `status.sh` | `[ID...]` (lê `.orq/status/*.json` sem abrir logs; assume `travado=false` em legado) |
| `fronteira.sh` | `--id ID --dir D --base REF [--arquivos "a,b,c"] [--brief F]` |
| `revisar.sh` | Individual (`--id ID --dir D --base REF [--escopo codigo\|doc\|triagem\|auto] ...`) ou lote (`--lote LEVA --base REF --tarefas ID1,ID2,...`) |
| `integrar.sh` | `ID [--testes "<comando>"] [--limpar-remoto]` |
| `leva.sh` | `--plano <plano.json> [--retomar] [--ate-onda N] [--sem-cota] [--sem-push]` |

---

## 5) Códigos de Saída

| Script | `0` | `1` | `2` | `3` | `4` | `5` | `64` |
|---|---|---|---|---|---|---|---|
| `contas.sh` | `OK` / `SMOKE_OK` | `SEM_LOGIN`, `COTA_ESGOTADA`, `ERRO` ou papel ausente | — | — | — | — | Uso/conta/papel inválido |
| `login.sh` | URL obtida / login `OK` | Timeout, tmux ausente ou falha OAuth | — | — | — | — | Uso/conta/`--home-teste` inválido |
| `cota.sh` | Cota lida / delta gravado | Falha ao ler cota | — | — | — | — | Uso/JSON inválido |
| `fila.sh` | `PLANO_OK` / prontas / modelo | — | — | — | — | — | Schema, ciclo ou colisão de arquivos |
| `estado.sh` | Operação `OK` | Estado ausente / já existe sem `--forcar` | — | — | — | — | Uso/JSON inválido |
| `worktree.sh` | Criado/removido/salvo/sincronizado | Erro git/remoto/ausente | Conflito no rebase (`brief` gerado) | — | — | — | Uso/ID inválido |
| `despachar.sh` | Sucesso | Erro genérico do `agy` | — | Cota esgotada | Sem login | **Agente travado** (watchdog) | Uso/modelo proibido |
| `status.sh` | Resumo impresso | JSON de status inválido | — | — | — | — | Uso inválido |
| `fronteira.sh` | `FRONTEIRA=OK` | `FRONTEIRA=VIOLADA` | `FRONTEIRA=SUJA` | `FRONTEIRA=SEM_COMMITS` | — | — | Uso ou sem lista de arquivos |
| `revisar.sh` | `VEREDITO: PASS` | `VEREDITO: FAIL` (ou template ausente) | `NENHUM` | Cota esgotada | — | — | Uso/modelo proibido |
| `integrar.sh` | Integrado e limpo | Árvore suja ou sem branch | Conflito (abortado) | Testes falharam (resetado) | — | — | Uso ou sem comando de testes |
| `leva.sh` | Plano `CONCLUIDO` | `PARCIAL` ou `BLOQUEADO` | — | Cota esgotada em todas contas | Sem login | — | Uso ou plano inválido |
