#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TPL_DIR="$(cd "$SCRIPT_DIR/../templates" && pwd)"

fail() { echo "FALHA: $*" >&2; exit 1; }

assert_contains() {
  local file="$1"
  local pattern="$2"
  grep -Fq -- "$pattern" "$file" || fail "$file não contém '$pattern'"
}

assert_once() {
  local file="$1"
  local pattern="$2"
  local count
  count=$(grep -Fo -- "$pattern" "$file" | wc -l)
  [[ "$count" -eq 1 ]] || fail "$file deve conter '$pattern' exatamente 1 vez (encontrado: $count)"
}

TEMPLATES=(
  brief.md
  relatorio.md
  revisao.md
  revisao-lote.md
  brief-construtor.md
  brief-testador.md
  brief-arquiteto.md
  brief-revisor.md
  brief-correcao.md
)

# 1. Existência, não-vazio e nível raso (sem subpastas)
for f in "${TEMPLATES[@]}"; do
  [[ -f "$TPL_DIR/$f" ]] || fail "Template ausente: $TPL_DIR/$f"
  [[ -s "$TPL_DIR/$f" ]] || fail "Template vazio: $TPL_DIR/$f"
done

if find "$TPL_DIR" -mindepth 1 -type d | grep -q .; then
  fail "templates/ não deve conter subpastas"
fi

# 2. Templates base atualizados para .orq/ com fallback legado
assert_contains "$TPL_DIR/brief.md" "{{ID}}"
assert_contains "$TPL_DIR/brief.md" ".orq/relatorios/{{ID}}.md"
assert_contains "$TPL_DIR/brief.md" "ORQ_RELATORIOS_DIR"
assert_contains "$TPL_DIR/brief.md" "docs/relatorios/{{ID}}.md"
assert_contains "$TPL_DIR/brief.md" "STATUS: BLOQUEADO"

assert_contains "$TPL_DIR/relatorio.md" "{{ID}}"
assert_contains "$TPL_DIR/relatorio.md" ".orq/relatorios/{{ID}}.md"
assert_contains "$TPL_DIR/relatorio.md" "docs/relatorios/{{ID}}.md"
assert_contains "$TPL_DIR/relatorio.md" "STATUS: PRONTO|BLOQUEADO"

assert_contains "$TPL_DIR/revisao.md" "{{ID}}"
assert_contains "$TPL_DIR/revisao.md" "{{BASE}}"
assert_contains "$TPL_DIR/revisao.md" "{{BRIEF}}"
assert_contains "$TPL_DIR/revisao.md" "{{RELATORIO}}"
assert_contains "$TPL_DIR/revisao.md" ".orq/relatorios/{{ID}}.md"
assert_contains "$TPL_DIR/revisao.md" "docs/relatorios/{{ID}}.md"
assert_contains "$TPL_DIR/revisao.md" "VEREDITO: PASS"
assert_contains "$TPL_DIR/revisao.md" "VEREDITO: FAIL"

# 3. revisao-lote.md
assert_contains "$TPL_DIR/revisao-lote.md" "{{LEVA_ID}}"
assert_contains "$TPL_DIR/revisao-lote.md" "{{BASE}}"
assert_contains "$TPL_DIR/revisao-lote.md" "{{BLOCO_TAREFAS}}"
assert_contains "$TPL_DIR/revisao-lote.md" "VEREDITO_TAREFA"
assert_contains "$TPL_DIR/revisao-lote.md" "VEREDITO: PASS"
assert_contains "$TPL_DIR/revisao-lote.md" "VEREDITO: FAIL"
assert_contains "$TPL_DIR/revisao-lote.md" "somente leitura"

# 4. Papéis
assert_contains "$TPL_DIR/brief-construtor.md" "{{ID}}"
assert_contains "$TPL_DIR/brief-construtor.md" "STATUS: PRONTO"
assert_contains "$TPL_DIR/brief-construtor.md" "STATUS: BLOQUEADO"
assert_contains "$TPL_DIR/brief-construtor.md" "docs/CONTRATOS.md"

assert_contains "$TPL_DIR/brief-testador.md" "{{ID}}"
assert_contains "$TPL_DIR/brief-testador.md" "AGY_BIN"
assert_contains "$TPL_DIR/brief-testador.md" "STATUS: PRONTO"
assert_contains "$TPL_DIR/brief-testador.md" "STATUS: BLOQUEADO"

assert_contains "$TPL_DIR/brief-arquiteto.md" "{{ID}}"
assert_contains "$TPL_DIR/brief-arquiteto.md" "DAG"
assert_contains "$TPL_DIR/brief-arquiteto.md" "STATUS: PRONTO"
assert_contains "$TPL_DIR/brief-arquiteto.md" "STATUS: BLOQUEADO"

assert_contains "$TPL_DIR/brief-revisor.md" "{{ID}}"
assert_contains "$TPL_DIR/brief-revisor.md" "{{BASE}}"
assert_contains "$TPL_DIR/brief-revisor.md" "somente leitura"
assert_contains "$TPL_DIR/brief-revisor.md" "VEREDITO: PASS"
assert_contains "$TPL_DIR/brief-revisor.md" "VEREDITO: FAIL"
assert_contains "$TPL_DIR/brief-revisor.md" "gemini-4-neon-high"

assert_contains "$TPL_DIR/brief-correcao.md" "{{ID}}"
assert_contains "$TPL_DIR/brief-correcao.md" "{{TENTATIVA}}"
assert_contains "$TPL_DIR/brief-correcao.md" "{{CAUSA}}"
assert_contains "$TPL_DIR/brief-correcao.md" "STATUS: PRONTO"
assert_contains "$TPL_DIR/brief-correcao.md" "STATUS: BLOQUEADO"

# 5. Placeholders multilinha ocorrem exatamente uma vez
assert_once "$TPL_DIR/brief-correcao.md" "{{CAUSA}}"
assert_once "$TPL_DIR/revisao-lote.md" "{{BLOCO_TAREFAS}}"

echo "test_templates.sh: 9/9 templates validados ok"
