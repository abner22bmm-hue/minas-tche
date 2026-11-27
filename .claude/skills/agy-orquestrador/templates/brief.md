# Brief {{ID}}

## Objetivo
<!-- Descreva em 1-3 frases o que este agente deve construir ou alterar. -->

## Decisões fechadas
<!-- Lista objetiva de decisões que não devem ser reabertas pelo agente. -->
- 

## Alternativas descartadas
<!-- Uma linha por alternativa, indicando o motivo do descarte. -->
- 

## Arquivos que você pode criar/alterar (exclusivos)
<!-- O agente só pode criar/alterar os arquivos listados aqui. O relatório vai para .orq/relatorios/{{ID}}.md (ORQ_RELATORIOS_DIR, fora do git; fallback legado: docs/relatorios/{{ID}}.md). -->
- 

## Contratos
- Leia e siga integralmente `docs/CONTRATOS.md` (especificação obrigatória das interfaces; não altere esse arquivo).

## Critérios de pronto verificáveis
<!-- Condições objetivas e testáveis para considerar a tarefa concluída. -->
1. 

## Condição de parada
- Tudo dos critérios de pronto concluído, testado e commitado; OU um bloqueio impossível de resolver (registrar em `.orq/relatorios/{{ID}}.md` via `ORQ_RELATORIOS_DIR`, ou fallback legado `docs/relatorios/{{ID}}.md`, com `STATUS: BLOQUEADO` e o motivo em 1 linha). Não faça perguntas: decida pelo contrato.

## Saída obrigatória
- Commits na branch `agente/{{ID}}` dentro do worktree atual (não trocar de branch, não fazer merge, rebase nem push).
- Relatório curto (≤ 30 linhas) em `.orq/relatorios/{{ID}}.md` (`ORQ_RELATORIOS_DIR`, fora do git; fallback legado `docs/relatorios/{{ID}}.md`), terminando com `STATUS: PRONTO` ou `STATUS: BLOQUEADO`.
