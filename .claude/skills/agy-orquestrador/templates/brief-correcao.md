# Brief {{ID}} (Papel: Correção — tentativa {{TENTATIVA}})

## Objetivo
Corrigir exclusivamente os erros e apontamentos listados na causa abaixo, mantendo total conformidade com `docs/CONTRATOS.md`.

## Causa da falha
```
{{CAUSA}}
```

## Regras obrigatórias
- Foque exclusivamente em sanar os erros listados na causa acima; não refatore código não relacionado nem altere escopo fora dos arquivos da tarefa.
- Reexecute os testes relevantes após a correção para comprovar que passaram.

## Contratos
- Leia e siga integralmente `docs/CONTRATOS.md` (não altere esse arquivo).
- Bash com `#!/usr/bin/env bash` e `set -euo pipefail`; scripts executáveis (`chmod +x`). Nunca `eval`, nunca `shell=True`, cite variáveis (`"$x"`).

## Condição de parada
- Erros sanados, testes passando e commitados na branch `agente/{{ID}}`; OU bloqueio impossível de resolver (registrar no relatório com `STATUS: BLOQUEADO` e o motivo em 1 linha).

## Saída obrigatória
- Commits na branch `agente/{{ID}}` dentro do worktree atual (não trocar de branch, não fazer merge, rebase nem push).
- Relatório curto (≤ 30 linhas) em `.orq/relatorios/{{ID}}.md` (`ORQ_RELATORIOS_DIR`, fora do git; fallback legado `docs/relatorios/{{ID}}.md`), terminando com `STATUS: PRONTO` ou `STATUS: BLOQUEADO`.
