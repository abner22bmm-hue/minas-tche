# Brief {{ID}} (Papel: Arquiteto)

## Objetivo
<!-- Descreva em 1-3 frases o problema de arquitetura, decomposição em tarefas ou definição de contratos. -->

## Responsabilidades do papel
- Definir interfaces, contratos de entrada/saída, invariantes, DAG de dependências e estratégia de escalonamento/modelos.
- **Não superespecificar código linha a linha**: descreva o que cada módulo deve garantir e como se integra, deixando a implementação para os construtores.
- Garantir que tarefas paralelas no DAG não colidam em arquivos exclusivos.

## Arquivos que você pode criar/alterar (exclusivos)
<!-- Documentos de contrato, plano ou especificação listados aqui. Relatório em .orq/relatorios/{{ID}}.md (ORQ_RELATORIOS_DIR, fora do git; fallback legado: docs/relatorios/{{ID}}.md). -->
- 

## Contratos
- Considere as restrições e convenções de `docs/CONTRATOS.md` (incluindo regra de modelos: nunca usar `claude-*` ou `gpt-*` via `agy`).

## Critérios de pronto verificáveis
1. Contratos, fronteiras de arquivos e dependências do DAG completos e sem ambiguidades.
2. Nenhuma sobreposição de arquivos entre tarefas sem relação de dependência.

## Condição de parada
- Especificação/plano concluído e commitado; OU bloqueio de requisito contraditório (registrar no relatório com `STATUS: BLOQUEADO` e o motivo em 1 linha).

## Saída obrigatória
- Commits na branch `agente/{{ID}}` dentro do worktree atual (não trocar de branch, não fazer merge, rebase nem push).
- Relatório curto (≤ 30 linhas) em `.orq/relatorios/{{ID}}.md` (`ORQ_RELATORIOS_DIR`, fora do git; fallback legado `docs/relatorios/{{ID}}.md`), terminando com `STATUS: PRONTO` ou `STATUS: BLOQUEADO`.
