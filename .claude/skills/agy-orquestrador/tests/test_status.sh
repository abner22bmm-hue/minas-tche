#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATUS_SH="$(cd "$SCRIPT_DIR/../scripts" && pwd)/status.sh"

TMP_ROOT="$(mktemp -d)"
trap 'rm -rf "$TMP_ROOT"' EXIT

ORQ_TEST="$TMP_ROOT/orq"
export ORQ_DIR="$ORQ_TEST"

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

# 1. -h / --help -> exit 0 e texto de uso em portugues
rc=0
out="$("$STATUS_SH" --help)" || rc=$?
assert_eq "help exit 0" "0" "$rc"
if grep -q "Uso:" <<<"$out"; then
  pass=$((pass + 1))
else
  printf 'FALHOU [help texto]: %s\n' "$out" >&2
  fail=$((fail + 1))
fi

# 2. Erro de uso -> exit 64
rc=0
"$STATUS_SH" --opcao-invalida >/dev/null 2>&1 || rc=$?
assert_eq "opcao invalida exit 64" "64" "$rc"

for bad_id in "." ".." "a/b" "a b" "bad*id"; do
  rc=0
  "$STATUS_SH" "$bad_id" >/dev/null 2>&1 || rc=$?
  assert_eq "id invalido '$bad_id' exit 64" "64" "$rc"
done

# 3. Nenhum status (sem diretorio status/ e com status/ vazio) -> "nenhum status", exit 0
rc=0
out="$("$STATUS_SH")" || rc=$?
assert_eq "sem dir status exit 0" "0" "$rc"
assert_eq "sem dir status texto" "nenhum status" "$out"

mkdir -p "$ORQ_TEST/status" "$ORQ_TEST/logs"
rc=0
out="$("$STATUS_SH")" || rc=$?
assert_eq "dir status vazio exit 0" "0" "$rc"
assert_eq "dir status vazio texto" "nenhum status" "$out"

# 4. Dois status validos: JSON legado (sem travado -> false) e JSON novo (com travado=true/false)
cat >"$ORQ_TEST/logs/a-segundo.log" <<'EOF'
CONTEUDO_SECRETO_DO_LOG_A
EOF
cat >"$ORQ_TEST/logs/b-primeiro.log" <<'EOF'
CONTEUDO_SECRETO_DO_LOG_B
EOF

# a-segundo: JSON legado sem campo "travado" -> deve assumir travado=false
cat >"$ORQ_TEST/status/a-segundo.json" <<EOF
{
  "id": "a-segundo",
  "conta": "flash",
  "modelo": "gemini-4-hydrogen-medium",
  "dir": "$TMP_ROOT/wt1",
  "inicio": "2026-11-25T10:05:00+00:00",
  "fim": "2026-11-25T10:06:15+00:00",
  "exit": 3,
  "cota_esgotada": true,
  "sem_login": false,
  "log": "$ORQ_TEST/logs/a-segundo.log"
}
EOF

# b-primeiro: JSON novo com travado=false e fuso -03:00
cat >"$ORQ_TEST/status/b-primeiro.json" <<EOF
{
  "id": "b-primeiro",
  "conta": "gemini4",
  "modelo": "gemini-4-hydrogen-high",
  "dir": "$TMP_ROOT/wt2",
  "inicio": "2026-11-25T07:00:00-03:00",
  "fim": "2026-11-25T07:01:30-03:00",
  "exit": 0,
  "cota_esgotada": false,
  "sem_login": false,
  "travado": false,
  "log": "$ORQ_TEST/logs/b-primeiro.log"
}
EOF

# c-travado: JSON novo com travado=true
cat >"$ORQ_TEST/status/c-travado.json" <<EOF
{
  "id": "c-travado",
  "conta": "gemini4",
  "modelo": "gemini-4-hydrogen-medium",
  "dir": "$TMP_ROOT/wt3",
  "inicio": "2026-11-25T10:10:00+00:00",
  "fim": "2026-11-25T10:12:00+00:00",
  "exit": 143,
  "cota_esgotada": false,
  "sem_login": false,
  "travado": true,
  "log": "$ORQ_TEST/logs/c-travado.log"
}
EOF

expected_three=$(cat <<'EOF'
b-primeiro gemini4 gemini-4-hydrogen-high exit=0 cota_esgotada=false sem_login=false travado=false dur=90s
a-segundo flash gemini-4-hydrogen-medium exit=3 cota_esgotada=true sem_login=false travado=false dur=75s
c-travado gemini4 gemini-4-hydrogen-medium exit=143 cota_esgotada=false sem_login=false travado=true dur=120s
EOF
)

rc=0
out="$("$STATUS_SH")" || rc=$?
assert_eq "tres status validos exit 0" "0" "$rc"
assert_eq "tres status ordenados e formatados" "$expected_three" "$out"
if ! grep -q "CONTEUDO_SECRETO_DO_LOG" <<<"$out"; then
  pass=$((pass + 1))
else
  printf 'FALHOU [nao imprimir logs]: log vazou em stdout\n' >&2
  fail=$((fail + 1))
fi

# 5. Filtro por ID (novo com travado=true e legado sem travado)
rc=0
out="$("$STATUS_SH" a-segundo)" || rc=$?
assert_eq "filtro 1 id legado exit 0" "0" "$rc"
assert_eq "filtro 1 id legado linha" \
  "a-segundo flash gemini-4-hydrogen-medium exit=3 cota_esgotada=true sem_login=false travado=false dur=75s" \
  "$out"

rc=0
out="$("$STATUS_SH" c-travado)" || rc=$?
assert_eq "filtro 1 id travado exit 0" "0" "$rc"
assert_eq "filtro 1 id travado linha" \
  "c-travado gemini4 gemini-4-hydrogen-medium exit=143 cota_esgotada=false sem_login=false travado=true dur=120s" \
  "$out"

rc=0
out="$("$STATUS_SH" a-segundo b-primeiro)" || rc=$?
assert_eq "filtro 2 ids exit 0" "0" "$rc"
assert_eq "filtro 2 ids ordem por inicio" \
  $'b-primeiro gemini4 gemini-4-hydrogen-high exit=0 cota_esgotada=false sem_login=false travado=false dur=90s\na-segundo flash gemini-4-hydrogen-medium exit=3 cota_esgotada=true sem_login=false travado=false dur=75s' \
  "$out"

rc=0
out="$("$STATUS_SH" id-inexistente)" || rc=$?
assert_eq "filtro id inexistente exit 0" "0" "$rc"
assert_eq "filtro id inexistente texto" "nenhum status" "$out"

# 6. JSON invalido -> linha "ID INVALIDO", exit 1 no final
cat >"$ORQ_TEST/status/c-quebrado.json" <<'EOF'
{ isso nao eh json
EOF

rc=0
out="$("$STATUS_SH" c-quebrado)" || rc=$?
assert_eq "json invalido isolado exit 1" "1" "$rc"
assert_eq "json invalido isolado linha" "c-quebrado INVALIDO" "$out"

# Mistura de valido + invalido: imprime ambos e sai 1 no final
expected_mixed=$(cat <<'EOF'
b-primeiro gemini4 gemini-4-hydrogen-high exit=0 cota_esgotada=false sem_login=false travado=false dur=90s
a-segundo flash gemini-4-hydrogen-medium exit=3 cota_esgotada=true sem_login=false travado=false dur=75s
c-travado gemini4 gemini-4-hydrogen-medium exit=143 cota_esgotada=false sem_login=false travado=true dur=120s
c-quebrado INVALIDO
EOF
)
rc=0
out="$("$STATUS_SH")" || rc=$?
assert_eq "misto valido e invalido exit 1" "1" "$rc"
assert_eq "misto valido e invalido stdout" "$expected_mixed" "$out"

# JSON vazio, incompleto e com travado nao-booleano contam como INVALIDO
: >"$ORQ_TEST/status/d-vazio.json"
printf '{}' >"$ORQ_TEST/status/e-incompleto.json"
cat >"$ORQ_TEST/status/f-travado-ruim.json" <<'EOF'
{
  "id": "f-travado-ruim",
  "conta": "flash",
  "modelo": "gemini-4-hydrogen-low",
  "inicio": "2026-11-25T12:00:00+00:00",
  "fim": "2026-11-25T12:00:05+00:00",
  "exit": 0,
  "cota_esgotada": false,
  "sem_login": false,
  "travado": "sim"
}
EOF
rc=0
out="$("$STATUS_SH" d-vazio e-incompleto f-travado-ruim)" || rc=$?
assert_eq "vazio, incompleto e travado invalido exit 1" "1" "$rc"
assert_eq "vazio, incompleto e travado invalido linhas" \
  $'d-vazio INVALIDO\ne-incompleto INVALIDO\nf-travado-ruim INVALIDO' "$out"

# 7. ORQ_DIR padrao dentro de um worktree usa <repo_principal>/.orq
REPO_WT="$TMP_ROOT/repo_wt"
mkdir -p "$REPO_WT"
git -C "$REPO_WT" init -q
git -C "$REPO_WT" config user.name "Teste"
git -C "$REPO_WT" config user.email "teste@example.com"
echo "base" >"$REPO_WT/README.md"
git -C "$REPO_WT" add README.md
git -C "$REPO_WT" commit -q -m "inicial"
WT_SUB="$REPO_WT/.orq/wt/w1"
git -C "$REPO_WT" worktree add -q -b agente/w1 "$WT_SUB" HEAD
mkdir -p "$REPO_WT/.orq/status"
cat >"$REPO_WT/.orq/status/t-wt.json" <<'EOF'
{
  "id": "t-wt",
  "conta": "flash",
  "modelo": "gemini-4-hydrogen-low",
  "inicio": "2026-11-25T12:00:00+00:00",
  "fim": "2026-11-25T12:00:05+00:00",
  "exit": 0,
  "cota_esgotada": false,
  "sem_login": false
}
EOF

rc=0
out="$(cd "$WT_SUB" && env -u ORQ_DIR "$STATUS_SH")" || rc=$?
assert_eq "status em worktree exit 0" "0" "$rc"
assert_eq "status em worktree usa ORQ_DIR principal" \
  "t-wt flash gemini-4-hydrogen-low exit=0 cota_esgotada=false sem_login=false travado=false dur=5s" \
  "$out"

printf 'test_status: %d passou, %d falhou\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
