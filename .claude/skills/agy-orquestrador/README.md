# agy-orquestrador

Skill para orquestrar agentes `agy` (Antigravity CLI) em paralelo nas contas configuradas em `.orq/config.json` (ou fallback `gemini4` e `flash`), mantendo o estado em arquivos, cada agente em seu `git worktree` e revisão independente (`gemini-4-neon-high`) antes do merge.

## Pré-requisitos

- `agy` (Antigravity CLI)
- `git`, `bash`, `jq`, `tmux`, `timeout` (coreutils)

## Instalação em outro repositório

1. Copie a pasta `.claude/skills/agy-orquestrador/` para o mesmo caminho no repositório de destino.
2. Adicione `.orq/` ao `.gitignore` do repositório de destino (onde ficam worktrees, briefs, relatórios, logs, status, cotas, revisões e estado).
3. Crie `.orq/config.json` com o comando de testes do projeto (`testes` é obrigatório para `integrar.sh` e `leva.sh`) e as N contas desejadas:
   ```json
   {
     "testes": "pytest -q",
     "remoto": "origin",
     "briefs_dir": ".orq/briefs",
     "relatorios_dir": ".orq/relatorios",
     "idle_timeout": 300,
     "contas": {
       "gemini4": {
         "home": "/root",
         "modelos": {
           "construtor": "gemini-4-hydrogen-medium",
           "revisor": "gemini-4-neon-high",
           "revisor_doc": "gemini-4-neon-high",
           "smoke": "gemini-4-hydrogen-low"
         }
       },
       "flash": {
         "home": "/root/agy-flash",
         "modelos": {
           "construtor": "gemini-4-hydrogen-medium",
           "revisor": "gemini-4-neon-high",
           "smoke": "gemini-4-hydrogen-low"
         }
       }
     }
   }
   ```
   > Modelos `claude-*` e `gpt-*` não são permitidos nos scripts (`exit 64`). Se `.orq/config.json` for omitido, valem `gemini4` (`AGY_HOME_GEMINI4=/root`) e `flash` (`AGY_HOME_FLASH=/root/agy-flash`), mas você precisará definir `ORQ_TESTES` ou `--testes` ao integrar.

## Execução com `leva.sh`

A partir da raiz do repositório:
```bash
SK=.claude/skills/agy-orquestrador
bash "$SK/scripts/contas.sh" check
bash "$SK/scripts/fila.sh" validar --plano .orq/plano.json
bash "$SK/scripts/leva.sh" --plano .orq/plano.json
```

Para modelos `high`/`xhigh` em despachos manuais via `despachar.sh`, ajuste `--idle-timeout 0` ou `--idle-timeout 1200` (padrão `300` s).

## Retomada após `/clear` ou queda de container

O estado da execução fica salvo no ref Git `refs/heads/orq/estado` e as branches dos agentes em `agente/<ID>`. Para retomar em uma nova sessão:
```bash
SK=.claude/skills/agy-orquestrador
bash "$SK/scripts/estado.sh" restaurar --id-plano <ID_PLANO>
bash "$SK/scripts/leva.sh" --plano .orq/plano.json --retomar
```

## Estrutura da skill

- `SKILL.md`: protocolo completo de orquestração (invariantes, `leva.sh`, scripts granulares, códigos de saída).
- `scripts/`: scripts Bash determinísticos (`contas.sh`, `login.sh`, `cota.sh`, `fila.sh`, `estado.sh`, `worktree.sh`, `despachar.sh`, `status.sh`, `fronteira.sh`, `revisar.sh`, `integrar.sh`, `leva.sh`).
- `templates/`: modelos base (`brief.md`, `relatorio.md`, `revisao.md`, `revisao-lote.md`) e papéis (`brief-construtor.md`, `brief-testador.md`, `brief-arquiteto.md`, `brief-revisor.md`, `brief-correcao.md`).
- `tests/`: suíte autocontida com `AGY_BIN` falso.

## Rodar os testes

Os testes nunca chamam o `agy` real nem acessam `/root/.gemini` ou `/root/agy-flash`. Rode a partir da raiz do repositório:
```bash
SK=.claude/skills/agy-orquestrador
bash "$SK/tests/run.sh"
```
