#!/usr/bin/env bash
set -euo pipefail

TESTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
FILA_SH="$TESTS_DIR/../scripts/fila.sh"

TMP_ROOT="$(mktemp -d)"
trap 'rm -rf "$TMP_ROOT"' EXIT

pass=0
fail=0

assert_eq() {
  local desc="$1" expected="$2" actual="$3"
  if [[ "$expected" == "$actual" ]]; then
    pass=$((pass + 1))
  else
    printf 'FALHOU [%s]: esperado=%q obtido=%q\n' "$desc" "$expected" "$actual" >&2
    fail=$((fail + 1))
  fi
}

assert_contains() {
  local desc="$1" needle="$2" haystack="$3"
  if grep -qF -- "$needle" <<<"$haystack"; then
    pass=$((pass + 1))
  else
    printf 'FALHOU [%s]: esperado conter %q em %q\n' "$desc" "$needle" "$haystack" >&2
    fail=$((fail + 1))
  fi
}

echo "1. Ajuda e erros de uso (exit 64)"
for args in "-h" "--help" "validar --help" "prontas --help" "modelo --help"; do
  rc=0
  # shellcheck disable=SC2086
  out="$("$FILA_SH" $args)" || rc=$?
  assert_eq "help ($args) exit 0" "0" "$rc"
  assert_contains "help ($args) texto" "Uso:" "$out"
done

for bad_call in \
  "" \
  "desconhecido" \
  "validar" \
  "validar --plano $TMP_ROOT/nao-existe.json" \
  "validar --foo bar" \
  "prontas --plano $TMP_ROOT/nao-existe.json" \
  "modelo --tipo codigo" \
  "modelo --complexidade baixa" \
  "modelo --tipo invalido --complexidade baixa" \
  "modelo --tipo codigo --complexidade extrema" \
  "modelo --tipo codigo --complexidade baixa --arquivos-n -1" \
  "modelo --tipo codigo --complexidade baixa --correcao abc"; do
  rc=0
  if [[ -z "$bad_call" ]]; then
    "$FILA_SH" >/dev/null 2>&1 || rc=$?
  else
    # shellcheck disable=SC2086
    "$FILA_SH" $bad_call >/dev/null 2>&1 || rc=$?
  fi
  assert_eq "uso invalido ($bad_call) exit 64" "64" "$rc"
done

echo "2. fila.sh validar: DAG valido e ondas (maior caminho em vertices)"
PLANO_OK="$TMP_ROOT/plano-ok.json"
cat >"$PLANO_OK" <<'EOF'
{
  "id_plano": "plano-v2",
  "base": "HEAD",
  "testes": "bash tests/run.sh",
  "max_paralelo": 2,
  "tarefas": [
    {
      "id": "t1",
      "conta": "auto",
      "tipo": "codigo",
      "complexidade": "baixa",
      "modelo": "gemini-4-hydrogen-medium",
      "brief": "docs/briefs/t1.md",
      "arquivos": ["src/base.sh"],
      "depende_de": []
    },
    {
      "id": "t2",
      "conta": "gemini4",
      "tipo": "codigo",
      "complexidade": "media",
      "modelo": null,
      "brief": "docs/briefs/t2.md",
      "arquivos": ["./src/base.sh", "src/mod_a.sh"],
      "depende_de": ["t1"]
    },
    {
      "id": "t3",
      "conta": "flash",
      "tipo": "doc",
      "complexidade": "baixa",
      "modelo": null,
      "brief": "docs/briefs/t3.md",
      "arquivos": ["docs/guia.md"],
      "depende_de": ["t1"]
    },
    {
      "id": "t4",
      "conta": "auto",
      "tipo": "teste",
      "complexidade": "media",
      "modelo": null,
      "brief": "docs/briefs/t4.md",
      "arquivos": ["src//sub/../base.sh", "tests/test_all.sh"],
      "depende_de": ["t2", "t3"]
    },
    {
      "id": "t5",
      "conta": "auto",
      "tipo": "doc",
      "complexidade": "baixa",
      "modelo": null,
      "brief": "docs/briefs/t5.md",
      "arquivos": ["README.md"],
      "depende_de": []
    }
  ]
}
EOF

rc=0
out="$("$FILA_SH" validar --plano "$PLANO_OK")" || rc=$?
assert_eq "plano valido exit 0" "0" "$rc"
assert_eq "plano valido stdout (diamante + ramo indep, ondas=3)" "PLANO_OK tarefas=5 ondas=3" "$out"

echo "3. fila.sh validar: rejeita JSON invalido, schema invalido, IDs duplicados/invalidos e modelos Claude/GPT"
echo "{quebrado" >"$TMP_ROOT/json-quebrado.json"
rc=0
"$FILA_SH" validar --plano "$TMP_ROOT/json-quebrado.json" >/dev/null 2>&1 || rc=$?
assert_eq "json quebrado exit 64" "64" "$rc"

cat >"$TMP_ROOT/dup-id.json" <<'EOF'
{
  "id_plano": "p-dup",
  "tarefas": [
    {"id": "t1", "arquivos": ["a.sh"], "depende_de": []},
    {"id": "t1", "arquivos": ["b.sh"], "depende_de": []}
  ]
}
EOF
rc=0
"$FILA_SH" validar --plano "$TMP_ROOT/dup-id.json" >/dev/null 2>&1 || rc=$?
assert_eq "id duplicado exit 64" "64" "$rc"

cat >"$TMP_ROOT/bad-id.json" <<'EOF'
{
  "id_plano": "p-bad",
  "tarefas": [
    {"id": "t/1", "arquivos": ["a.sh"], "depende_de": []}
  ]
}
EOF
rc=0
"$FILA_SH" validar --plano "$TMP_ROOT/bad-id.json" >/dev/null 2>&1 || rc=$?
assert_eq "id invalido exit 64" "64" "$rc"

for bad_id_json in \
  '{"id_plano":"p-bad","tarefas":[{"id":"..\n","arquivos":["a.sh"],"depende_de":[]}]}' \
  '{"id_plano":"p-bad","tarefas":[{"id":".\n","arquivos":["a.sh"],"depende_de":[]}]}' \
  '{"id_plano":"p-bad","tarefas":[{"id":"t1\n","arquivos":["a.sh"],"depende_de":[]}]}' \
  '{"id_plano":"..\n","tarefas":[{"id":"t1","arquivos":["a.sh"],"depende_de":[]}]}' \
  '{"id_plano":"p-bad","tarefas":[{"id":"t1","conta":".\n","arquivos":["a.sh"],"depende_de":[]}]}'; do
  printf '%s\n' "$bad_id_json" >"$TMP_ROOT/bad-id-nl.json"
  rc=0
  "$FILA_SH" validar --plano "$TMP_ROOT/bad-id-nl.json" >/dev/null 2>&1 || rc=$?
  assert_eq "id com newline/ponto rejeitado ($bad_id_json) exit 64" "64" "$rc"
done

for bad_model in "claude-sonnet-4-5" "gpt-5.1" " claude-3-opus" "Claude-3-opus" "  GPT-4o" "GPT-5"; do
  cat >"$TMP_ROOT/bad-model.json" <<EOF
{
  "id_plano": "p-mod",
  "tarefas": [
    {"id": "t1", "modelo": "$bad_model", "arquivos": ["a.sh"], "depende_de": []}
  ]
}
EOF
  rc=0
  err="$("$FILA_SH" validar --plano "$TMP_ROOT/bad-model.json" 2>&1 >/dev/null)" || rc=$?
  assert_eq "modelo proibido $bad_model exit 64" "64" "$rc"
  assert_contains "modelo proibido $bad_model msg" "$bad_model" "$err"
done

for space_model in " gemini-4-hydrogen-medium" "gemini-4-hydrogen-medium " "gemini 4"; do
  cat >"$TMP_ROOT/space-model.json" <<EOF
{
  "id_plano": "p-mod-sp",
  "tarefas": [
    {"id": "t1", "modelo": "$space_model", "arquivos": ["a.sh"], "depende_de": []}
  ]
}
EOF
  rc=0
  "$FILA_SH" validar --plano "$TMP_ROOT/space-model.json" >/dev/null 2>&1 || rc=$?
  assert_eq "modelo com espaco ($space_model) exit 64" "64" "$rc"
done

echo "4. fila.sh validar: rejeita dependencia inexistente, ciclo direto e ciclo indireto"
cat >"$TMP_ROOT/dep-missing.json" <<'EOF'
{
  "id_plano": "p-dep",
  "tarefas": [
    {"id": "t1", "arquivos": ["a.sh"], "depende_de": ["t99"]}
  ]
}
EOF
rc=0
err="$("$FILA_SH" validar --plano "$TMP_ROOT/dep-missing.json" 2>&1 >/dev/null)" || rc=$?
assert_eq "dep inexistente exit 64" "64" "$rc"
assert_contains "dep inexistente menciona t99" "t99" "$err"

cat >"$TMP_ROOT/ciclo-direto.json" <<'EOF'
{
  "id_plano": "p-c1",
  "tarefas": [
    {"id": "t1", "arquivos": ["a.sh"], "depende_de": ["t2"]},
    {"id": "t2", "arquivos": ["b.sh"], "depende_de": ["t1"]}
  ]
}
EOF
rc=0
"$FILA_SH" validar --plano "$TMP_ROOT/ciclo-direto.json" >/dev/null 2>&1 || rc=$?
assert_eq "ciclo direto exit 64" "64" "$rc"

cat >"$TMP_ROOT/ciclo-indireto.json" <<'EOF'
{
  "id_plano": "p-c2",
  "tarefas": [
    {"id": "t0", "arquivos": ["z.sh"], "depende_de": []},
    {"id": "t1", "arquivos": ["a.sh"], "depende_de": ["t3"]},
    {"id": "t2", "arquivos": ["b.sh"], "depende_de": ["t1"]},
    {"id": "t3", "arquivos": ["c.sh"], "depende_de": ["t2"]}
  ]
}
EOF
rc=0
"$FILA_SH" validar --plano "$TMP_ROOT/ciclo-indireto.json" >/dev/null 2>&1 || rc=$?
assert_eq "ciclo indireto exit 64" "64" "$rc"

echo "5. fila.sh validar: rejeita colisao de arquivos em ramos paralelos (com normalizacao)"
cat >"$TMP_ROOT/colisao.json" <<'EOF'
{
  "id_plano": "p-col",
  "tarefas": [
    {"id": "raiz", "arquivos": ["src/init.sh"], "depende_de": []},
    {"id": "ramoA", "arquivos": ["./src/shared.sh"], "depende_de": ["raiz"]},
    {"id": "ramoB", "arquivos": ["src/foo/../shared.sh"], "depende_de": ["raiz"]}
  ]
}
EOF
rc=0
err="$("$FILA_SH" validar --plano "$TMP_ROOT/colisao.json" 2>&1 >/dev/null)" || rc=$?
assert_eq "colisao paralela exit 64" "64" "$rc"
assert_contains "colisao menciona ramoA" "ramoA" "$err"
assert_contains "colisao menciona ramoB" "ramoB" "$err"
assert_contains "colisao menciona arquivo" "src/shared.sh" "$err"

echo "6. fila.sh prontas: ordem do DAG e propagacao de bloqueios sem afetar ramo independente"
PLANO_PRONTAS="$TMP_ROOT/plano-prontas.json"
cat >"$PLANO_PRONTAS" <<'EOF'
{
  "id_plano": "p-prontas",
  "tarefas": [
    {"id": "t1", "arquivos": ["a.sh"], "depende_de": []},
    {"id": "t2", "arquivos": ["b.sh"], "depende_de": ["t1"]},
    {"id": "t3", "arquivos": ["c.sh"], "depende_de": ["t2"]},
    {"id": "t4", "arquivos": ["d.sh"], "depende_de": ["t1", "t3"]},
    {"id": "indep1", "arquivos": ["e.sh"], "depende_de": []},
    {"id": "indep2", "arquivos": ["f.sh"], "depende_de": ["indep1"]}
  ]
}
EOF

ESTADO="$TMP_ROOT/estado.json"
cat >"$ESTADO" <<'EOF'
{
  "id_plano": "p-prontas",
  "base_inicial": "abc1234",
  "atualizado_em": "2026-11-26T00:00:00Z",
  "tarefas": {
    "t1": {"estado": "INTEGRADO", "correcoes": 0, "conta": "gemini4", "modelo": "gemini-4-hydrogen-medium", "base_wt": "abc1234", "motivo_bloqueio": null},
    "t2": {"estado": "PRONTO_LOCAL", "correcoes": 0, "conta": "flash", "modelo": "gemini-4-hydrogen-medium", "base_wt": "abc1234", "motivo_bloqueio": null},
    "t3": {"estado": "PENDENTE", "correcoes": 0, "conta": "auto", "modelo": null, "base_wt": null, "motivo_bloqueio": null},
    "t4": {"estado": "PENDENTE", "correcoes": 0, "conta": "auto", "modelo": null, "base_wt": null, "motivo_bloqueio": null},
    "indep1": {"estado": "INTEGRADO", "correcoes": 0, "conta": "gemini4", "modelo": "gemini-4-hydrogen-low", "base_wt": "abc1234", "motivo_bloqueio": null},
    "indep2": {"estado": "PENDENTE", "correcoes": 0, "conta": "auto", "modelo": null, "base_wt": null, "motivo_bloqueio": null}
  }
}
EOF

# t2 esta PRONTO_LOCAL (nao INTEGRADO), logo t3 nao esta pronta; apenas indep2 esta pronta
rc=0
out="$("$FILA_SH" prontas --plano "$PLANO_PRONTAS" --estado "$ESTADO")" || rc=$?
assert_eq "prontas inicial exit 0" "0" "$rc"
assert_eq "prontas inicial apenas indep2" "indep2" "$out"

# Agora t1=BLOQUEADO, t2=PENDENTE, t3=PENDENTE, t4=PENDENTE, indep1=INTEGRADO, indep2=PENDENTE
cat >"$ESTADO" <<'EOF'
{
  "id_plano": "p-prontas",
  "base_inicial": "abc1234",
  "atualizado_em": "2026-11-26T00:00:00Z",
  "tarefas": {
    "t1": {"estado": "BLOQUEADO", "correcoes": 2, "conta": "gemini4", "modelo": "gemini-4-hydrogen-high", "base_wt": "abc1234", "motivo_bloqueio": "falha-testes"},
    "t2": {"estado": "PENDENTE", "correcoes": 0, "conta": "auto", "modelo": null, "base_wt": null, "motivo_bloqueio": null},
    "t3": {"estado": "PENDENTE", "correcoes": 0, "conta": "auto", "modelo": null, "base_wt": null, "motivo_bloqueio": null},
    "t4": {"estado": "PENDENTE", "correcoes": 0, "conta": "auto", "modelo": null, "base_wt": null, "motivo_bloqueio": null},
    "indep1": {"estado": "INTEGRADO", "correcoes": 0, "conta": "gemini4", "modelo": "gemini-4-hydrogen-low", "base_wt": "abc1234", "motivo_bloqueio": null},
    "indep2": {"estado": "PENDENTE", "correcoes": 0, "conta": "auto", "modelo": null, "base_wt": null, "motivo_bloqueio": null}
  }
}
EOF

# Sem --propagar-bloqueios nao altera o estado
out="$("$FILA_SH" prontas --plano "$PLANO_PRONTAS" --estado "$ESTADO")"
assert_eq "prontas sem propagar" "indep2" "$out"
assert_eq "t2 continua PENDENTE sem flag" "PENDENTE" "$(jq -r '.tarefas.t2.estado' "$ESTADO")"

# Com --propagar-bloqueios marca t2, t3, t4 em cascata e preserva t1 e indep2
out="$("$FILA_SH" prontas --plano "$PLANO_PRONTAS" --estado "$ESTADO" --propagar-bloqueios)"
assert_eq "prontas com propagar retorna indep2" "indep2" "$out"
assert_eq "t1 mantem motivo original" "falha-testes" "$(jq -r '.tarefas.t1.motivo_bloqueio' "$ESTADO")"
for tid in t2 t3 t4; do
  assert_eq "$tid marcada BLOQUEADO" "BLOQUEADO" "$(jq -r ".tarefas[\"$tid\"].estado" "$ESTADO")"
  assert_eq "$tid motivo dependencia-bloqueada" "dependencia-bloqueada" "$(jq -r ".tarefas[\"$tid\"].motivo_bloqueio" "$ESTADO")"
done
assert_eq "indep2 continua PENDENTE" "PENDENTE" "$(jq -r '.tarefas.indep2.estado' "$ESTADO")"
assert_eq "base_inicial preservada" "abc1234" "$(jq -r '.base_inicial' "$ESTADO")"

# Quando nada esta pronto, retorna vazio e exit 0
jq '.tarefas.indep2.estado = "INTEGRADO"' "$ESTADO" >"$TMP_ROOT/estado2.json"
mv "$TMP_ROOT/estado2.json" "$ESTADO"
rc=0
out="$("$FILA_SH" prontas --plano "$PLANO_PRONTAS" --estado "$ESTADO" --propagar-bloqueios)" || rc=$?
assert_eq "nada pronto exit 0" "0" "$rc"
assert_eq "nada pronto stdout vazio" "" "$out"

# Estado com id_plano divergente -> exit 64
jq '.id_plano = "outro-plano"' "$ESTADO" >"$TMP_ROOT/estado-div.json"
rc=0
"$FILA_SH" prontas --plano "$PLANO_PRONTAS" --estado "$TMP_ROOT/estado-div.json" >/dev/null 2>&1 || rc=$?
assert_eq "estado id_plano divergente exit 64" "64" "$rc"

# Erro em prontas --propagar-bloqueios nao deixa arquivo temporario (nem sob set -e nem em exit 64)
ERR_PRONTAS_DIR="$TMP_ROOT/err-prontas"
REAL_JQ="$(command -v jq)"
mkdir -p "$ERR_PRONTAS_DIR" "$TMP_ROOT/fake-jq-sete" "$TMP_ROOT/fake-jq-e64"
cp "$PLANO_PRONTAS" "$ERR_PRONTAS_DIR/plano.json"
cat >"$ERR_PRONTAS_DIR/estado.json" <<'EOF'
{
  "id_plano": "p-prontas",
  "base_inicial": "abc1234",
  "atualizado_em": "2026-11-26T00:00:00Z",
  "tarefas": {
    "t1": {"estado": "BLOQUEADO", "correcoes": 1, "conta": "gemini4", "modelo": "gemini-4-hydrogen-high", "base_wt": "abc1234", "motivo_bloqueio": "falha"},
    "t2": {"estado": "PENDENTE", "correcoes": 0, "conta": "auto", "modelo": null, "base_wt": null, "motivo_bloqueio": null},
    "t3": {"estado": "PENDENTE", "correcoes": 0, "conta": "auto", "modelo": null, "base_wt": null, "motivo_bloqueio": null},
    "t4": {"estado": "PENDENTE", "correcoes": 0, "conta": "auto", "modelo": null, "base_wt": null, "motivo_bloqueio": null},
    "indep1": {"estado": "INTEGRADO", "correcoes": 0, "conta": "gemini4", "modelo": "gemini-4-hydrogen-low", "base_wt": "abc1234", "motivo_bloqueio": null},
    "indep2": {"estado": "PENDENTE", "correcoes": 0, "conta": "auto", "modelo": null, "base_wt": null, "motivo_bloqueio": null}
  }
}
EOF

cat >"$TMP_ROOT/fake-jq-sete/jq" <<EOF
#!/usr/bin/env bash
for arg in "\$@"; do
  if [[ "\$arg" == "--arg" ]]; then
    exit 2
  fi
done
exec "$REAL_JQ" "\$@"
EOF
chmod +x "$TMP_ROOT/fake-jq-sete/jq"

rc=0
PATH="$TMP_ROOT/fake-jq-sete:$PATH" "$FILA_SH" prontas --plano "$ERR_PRONTAS_DIR/plano.json" --estado "$ERR_PRONTAS_DIR/estado.json" --propagar-bloqueios >/dev/null 2>&1 || rc=$?
assert_eq "prontas falha set -e retorna erro" "2" "$rc"
leaked_sete="$(find "$ERR_PRONTAS_DIR" -maxdepth 1 -name '.*' | wc -l | tr -d ' ')"
assert_eq "prontas falha set -e sem arquivo temporario" "0" "$leaked_sete"

cat >"$TMP_ROOT/fake-jq-e64/jq" <<EOF
#!/usr/bin/env bash
if [[ "\${1:-}" == "empty" ]]; then
  exit 1
fi
exec "$REAL_JQ" "\$@"
EOF
chmod +x "$TMP_ROOT/fake-jq-e64/jq"

rc=0
PATH="$TMP_ROOT/fake-jq-e64:$PATH" "$FILA_SH" prontas --plano "$ERR_PRONTAS_DIR/plano.json" --estado "$ERR_PRONTAS_DIR/estado.json" --propagar-bloqueios >/dev/null 2>&1 || rc=$?
assert_eq "prontas falha exit 64" "64" "$rc"
leaked_e64="$(find "$ERR_PRONTAS_DIR" -maxdepth 1 -name '.*' | wc -l | tr -d ' ')"
assert_eq "prontas falha exit 64 sem arquivo temporario" "0" "$leaked_e64"

echo "7. fila.sh modelo: tabela deterministica (low, medium, high, xhigh)"
check_modelo() {
  local expected="$1"
  shift
  local actual
  actual="$("$FILA_SH" modelo "$@")"
  assert_eq "modelo ($*)" "$expected" "$actual"
}

# low
check_modelo "gemini-4-hydrogen-low" --tipo doc --complexidade baixa --arquivos-n 1 --correcao 0
check_modelo "gemini-4-hydrogen-low" --tipo doc --complexidade baixa

# medium
check_modelo "gemini-4-hydrogen-medium" --tipo codigo --complexidade baixa --arquivos-n 2 --correcao 0
check_modelo "gemini-4-hydrogen-medium" --tipo teste --complexidade baixa --arquivos-n 1 --correcao 0
check_modelo "gemini-4-hydrogen-medium" --tipo doc --complexidade media --arquivos-n 4 --correcao 0
check_modelo "gemini-4-hydrogen-medium" --tipo doc --complexidade media

# high
check_modelo "gemini-4-hydrogen-high" --tipo codigo --complexidade baixa --arquivos-n 3 --correcao 0
check_modelo "gemini-4-hydrogen-high" --tipo codigo --complexidade baixa --arquivos-n 1 --correcao 1
check_modelo "gemini-4-hydrogen-high" --tipo doc --complexidade baixa --arquivos-n 1 --correcao 1
check_modelo "gemini-4-hydrogen-high" --tipo codigo --complexidade media --arquivos-n 1 --correcao 0
check_modelo "gemini-4-hydrogen-high" --tipo codigo --complexidade media --arquivos-n 3 --correcao 0
check_modelo "gemini-4-hydrogen-high" --tipo codigo --complexidade media --arquivos-n 2 --correcao 1
check_modelo "gemini-4-hydrogen-high" --tipo arquitetura --complexidade alta --arquivos-n 5 --correcao 0

# xhigh
check_modelo "gemini-4-hydrogen-xhigh" --tipo codigo --complexidade alta --arquivos-n 1 --correcao 1
check_modelo "gemini-4-hydrogen-xhigh" --tipo teste --complexidade critica --arquivos-n 1 --correcao 0
check_modelo "gemini-4-hydrogen-xhigh" --tipo doc --complexidade critica --arquivos-n 0 --correcao 0

printf 'test_fila: %d passou, %d falhou\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
