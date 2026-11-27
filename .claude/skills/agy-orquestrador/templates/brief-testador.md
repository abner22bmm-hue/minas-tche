# Brief {{ID}} (Papel: Testador)

## Objetivo
<!-- Descreva em 1-3 frases o escopo de testes e validações adversariais a construir. -->

## Responsabilidades do papel
- Criar ou alterar SOMENTE arquivos de teste.
- Cobrir casos nominais, limites e adversariais (entradas inválidas, códigos de saída `64`/erro, falhas simuladas, concorrência/timeout quando aplicável).
- Usar exclusivamente `AGY_BIN` falso e diretórios/repositórios temporários (nunca chamar o `agy` real nem tocar em `/root/.gemini` ou `/root/agy-flash`).
- **Nunca mascarar bug alterando código de produção**: se encontrar falha no código sob teste, registre no relatório e reporte `STATUS: BLOQUEADO` (ou falhe o teste correspondente conforme o critério).

## Arquivos que você pode criar/alterar (exclusivos)
<!-- Somente arquivos de teste. Relatório em .orq/relatorios/{{ID}}.md (ORQ_RELATORIOS_DIR, fora do git; fallback legado: docs/relatorios/{{ID}}.md). -->
- 

## Contratos
- Leia e siga integralmente `docs/CONTRATOS.md` (não altere esse arquivo).
- Bash com `#!/usr/bin/env bash` e `set -euo pipefail`; scripts de teste executáveis (`chmod +x`).

## Critérios de pronto verificáveis
1. Todos os cenários previstos no brief cobertos em `test_*.sh` autocontido.
2. Execução via `bash .claude/skills/agy-orquestrador/tests/run.sh` verificada e registrada com contagens reais no relatório.

## Condição de parada
- Tudo dos critérios de pronto concluído, testado e commitado; OU bloqueio por bug de produção / dependência ausente (registrar no relatório com `STATUS: BLOQUEADO` e o motivo em 1 linha).

## Saída obrigatória
- Commits na branch `agente/{{ID}}` dentro do worktree atual (não trocar de branch, não fazer merge, rebase nem push).
- Relatório curto (≤ 30 linhas) em `.orq/relatorios/{{ID}}.md` (`ORQ_RELATORIOS_DIR`, fora do git; fallback legado `docs/relatorios/{{ID}}.md`), terminando com `STATUS: PRONTO` ou `STATUS: BLOQUEADO`.
