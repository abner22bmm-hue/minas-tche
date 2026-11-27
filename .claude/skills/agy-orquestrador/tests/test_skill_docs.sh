#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SK_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
SKILL_MD="$SK_DIR/SKILL.md"
README_MD="$SK_DIR/README.md"

fail() { echo "FALHA: $*" >&2; exit 1; }

[[ -f "$SKILL_MD" ]] || fail "SKILL.md ausente: $SKILL_MD"
[[ -f "$README_MD" ]] || fail "README.md ausente: $README_MD"

# 1. Limite de linhas do SKILL.md (< 350)
line_count=$(wc -l < "$SKILL_MD")
if [[ "$line_count" -ge 350 ]]; then
  fail "SKILL.md excede 350 linhas (atual: $line_count)"
fi

# 2. Frontmatter YAML válido (delimitado por --- no topo, com name e description)
first_line=$(head -n 1 "$SKILL_MD")
[[ "$first_line" == "---" ]] || fail "SKILL.md deve começar com '---'"

frontmatter=$(awk 'NR==1{next} /^---$/{exit} {print}' "$SKILL_MD")
closing_line=$(awk 'NR>1 && /^---$/{print NR; exit}' "$SKILL_MD")
[[ -n "$closing_line" ]] || fail "SKILL.md sem fechamento '---' no frontmatter"

printf '%s\n' "$frontmatter" | grep -Eq '^name:[[:space:]]*[^[:space:]]+' \
  || fail "Frontmatter sem 'name:' válido"
printf '%s\n' "$frontmatter" | grep -Eq '^description:[[:space:]]*[^[:space:]]+' \
  || fail "Frontmatter sem 'description:' válido"

# 3. Invariantes preservados nas primeiras 35 linhas
head -n 35 "$SKILL_MD" | grep -Fq "## Invariantes" \
  || fail "Seção '## Invariantes' deve estar nas primeiras 35 linhas de SKILL.md"

# 4. Ausência da contradição antiga e de modelos Claude/GPT como opção do agy
if grep -Fqi "somente conta gemini4" "$SKILL_MD"; then
  fail "SKILL.md ainda contém a contradição 'somente conta gemini4'"
fi
if grep -Eq 'claude-opus-|claude-sonnet-' "$SKILL_MD"; then
  fail "SKILL.md ainda referencia modelos claude-* para o agy"
fi
if grep -Fqi "somente conta gemini4" "$README_MD"; then
  fail "README.md ainda contém 'somente conta gemini4'"
fi

# 5. Menção a cada script existente em SK/scripts/*.sh
shopt -s nullglob
scripts=("$SK_DIR/scripts/"*.sh)
shopt -u nullglob
[[ ${#scripts[@]} -gt 0 ]] || fail "Nenhum script encontrado em $SK_DIR/scripts/"

for s in "${scripts[@]}"; do
  base="$(basename "$s")"
  grep -Fq "$base" "$SKILL_MD" || fail "SKILL.md não menciona o script '$base'"
  grep -Fq "$base" "$README_MD" || fail "README.md não menciona o script '$base'"
done

# leva.sh também deve estar documentado (mesmo se construído em paralelo)
grep -Fq "leva.sh" "$SKILL_MD" || fail "SKILL.md não menciona 'leva.sh'"
grep -Fq "leva.sh" "$README_MD" || fail "README.md não menciona 'leva.sh'"

# 6. Menção a cada template existente em SK/templates/*.md
shopt -s nullglob
templates=("$SK_DIR/templates/"*.md)
shopt -u nullglob
[[ ${#templates[@]} -gt 0 ]] || fail "Nenhum template encontrado em $SK_DIR/templates/"

for t in "${templates[@]}"; do
  base="$(basename "$t")"
  grep -Fq "$base" "$SKILL_MD" || fail "SKILL.md não menciona o template '$base'"
done

# 7. Verificações de conteúdo essencial v2 em SKILL.md e README.md
grep -Fq "gemini-4-neon-high" "$SKILL_MD" || fail "SKILL.md deve documentar gemini-4-neon-high"
grep -Fq -- "--idle-timeout" "$SKILL_MD" || fail "SKILL.md deve documentar --idle-timeout"
grep -Fq "exit 64" "$SKILL_MD" || grep -Fq "| \`64\` |" "$SKILL_MD" || fail "SKILL.md deve documentar exit 64"
grep -Fq "| \`5\` |" "$SKILL_MD" || fail "SKILL.md deve documentar exit 5 (agente travado)"
grep -Fq ".orq/config.json" "$README_MD" || fail "README.md deve documentar .orq/config.json"
grep -Eq "estado\.sh\"?[[:space:]]+restaurar" "$README_MD" || fail "README.md deve documentar estado.sh restaurar"
grep -Fq -- "--retomar" "$README_MD" || fail "README.md deve documentar --retomar"
grep -Fq "run.sh" "$README_MD" || fail "README.md deve documentar run.sh"

echo "test_skill_docs.sh: SKILL.md ($line_count linhas), README.md, ${#scripts[@]} scripts e ${#templates[@]} templates validados ok"
