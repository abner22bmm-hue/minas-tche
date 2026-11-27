# Brief {{ID}} (Papel: Construtor)

## Objetivo
<!-- Descreva em 1-3 frases o módulo/funcionalidade que este agente deve implementar. -->

## Responsabilidades do papel
- Implementar fielmente as interfaces, códigos de saída, formatos de stdout e tratamento de erros definidos em `docs/CONTRATOS.md`.
- Escrever ou atualizar os testes unitários/funcionais do módulo usando `AGY_BIN` falso e diretórios temporários (nunca chamar o `agy` real nem tocar em `/root/.gemini` ou `/root/agy-flash`).
- Não sobre-engenhar: implemente o contrato, nada além.

## Arquivos que você pode criar/alterar (exclusivos)
<!-- O agente só pode criar/alterar os arquivos listados aqui. Relatório em .orq/relatorios/{{ID}}.md (ORQ_RELATORIOS_DIR, fora do git; fallback legado: docs/relatorios/{{ID}}.md). -->
- 

## Contratos
- Leia e siga integralmente `docs/CONTRATOS.md` (não altere esse arquivo).
- Bash com `#!/usr/bin/env bash` e `set -euo pipefail`; scripts executáveis (`chmod +x`). Nunca `eval`, nunca `shell=True`, cite variáveis (`"$x"`).

## Critérios de pronto verificáveis
1. Implementação em conformidade integral com `docs/CONTRATOS.md`.
2. Testes do módulo e suíte aplicável executados e passando após a última edição.

## Condição de parada
- Tudo dos critérios de pronto concluído, testado e commitado; OU um bloqueio impossível de resolver (registrar no relatório com `STATUS: BLOQUEADO` e o motivo em 1 linha). Não faça perguntas: decida pelo contrato.

## Saída obrigatória
- Commits na branch `agente/{{ID}}` dentro do worktree atual (não trocar de branch, não fazer merge, rebase nem push).
- Relatório curto (≤ 30 linhas) em `.orq/relatorios/{{ID}}.md` (`ORQ_RELATORIOS_DIR`, fora do git; fallback legado `docs/relatorios/{{ID}}.md`), terminando com `STATUS: PRONTO` ou `STATUS: BLOQUEADO`.
