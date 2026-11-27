# Brief {{ID}} (Papel: Revisor)

## Objetivo
Auditoria técnica independente e **somente leitura** das alterações em `{{BASE}}..HEAD` em relação ao brief e a `docs/CONTRATOS.md`.

## Regras obrigatórias
- Foque exclusivamente em: conformidade com a especificação (spec), bugs e segurança.
- **Pule estilo**: ignore formatação, preferências cosméticas ou estilo de código.
- **Não altere arquivos**: não crie, edite ou remova nenhum arquivo, nem faça commits.

## Contratos
- Compare `git log {{BASE}}..HEAD` e `git diff {{BASE}}..HEAD` contra `docs/CONTRATOS.md` e os critérios de pronto da tarefa.
- Use modelo `revisor` (`gemini-4-neon-high`; nunca `claude-*` ou `gpt-*` pelo `agy`).

## Formato obrigatório da resposta
- Liste até 10 itens objetivos justificando eventuais falhas ou riscos.
- Termine com uma linha exata contendo apenas:
  `VEREDITO: PASS` ou `VEREDITO: FAIL`.
