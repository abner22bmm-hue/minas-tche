#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../../.." && pwd)"
COTA="$REPO_ROOT/.claude/skills/agy-orquestrador/scripts/cota.sh"

TMP_TEST_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_TEST_DIR"' EXIT

PASS_COUNT=0
FAIL_COUNT=0

assert_eq() {
  local expected="$1"
  local actual="$2"
  local msg="$3"
  if [[ "$expected" == "$actual" ]]; then
    PASS_COUNT=$((PASS_COUNT + 1))
  else
    echo "FALHA: $msg (esperado='$expected', obtido='$actual')" >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
}

assert_contains() {
  local haystack="$1"
  local needle="$2"
  local msg="$3"
  if [[ "$haystack" == *"$needle"* ]]; then
    PASS_COUNT=$((PASS_COUNT + 1))
  else
    echo "FALHA: $msg (nao encontrou '$needle')" >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
}

export ORQ_DIR="$TMP_TEST_DIR/orq"
export AGY_HOME_GEMINI4="$TMP_TEST_DIR/home_g4"
export AGY_HOME_FLASH="$TMP_TEST_DIR/home_flash"
mkdir -p "$ORQ_DIR" "$AGY_HOME_GEMINI4" "$AGY_HOME_FLASH"

# 1. --help e -h -> exit 0
set +e
help_out="$("$COTA" --help 2>&1)"
help_rc=$?
"$COTA" -h >/dev/null 2>&1
h_rc=$?
"$COTA" ler --help >/dev/null 2>&1
lh_rc=$?
"$COTA" delta --help >/dev/null 2>&1
dh_rc=$?
set -e
assert_eq "0" "$help_rc" "--help retorna 0"
assert_eq "0" "$h_rc" "-h retorna 0"
assert_eq "0" "$lh_rc" "ler --help retorna 0"
assert_eq "0" "$dh_rc" "delta --help retorna 0"
assert_contains "$help_out" "cota.sh" "--help menciona cota.sh"

# 2. Erros de uso -> exit 64
set +e
"$COTA" 2>/dev/null; rc_noarg=$?
"$COTA" invalido 2>/dev/null; rc_sub=$?
"$COTA" ler auto 2>/dev/null; rc_auto=$?
"$COTA" ler conta_inexistente 2>/dev/null; rc_inex=$?
"$COTA" ler gemini4 --timeout 0s 2>/dev/null; rc_to0=$?
"$COTA" ler gemini4 --timeout abc 2>/dev/null; rc_tobad=$?
"$COTA" delta --id t1 2>/dev/null; rc_dmiss=$?
"$COTA" delta --id ../bad --conta gemini4 --antes /nope --depois /nope 2>/dev/null; rc_dbadid=$?
set -e
assert_eq "64" "$rc_noarg" "sem argumentos retorna 64"
assert_eq "64" "$rc_sub" "subcomando invalido retorna 64"
assert_eq "64" "$rc_auto" "ler auto retorna 64"
assert_eq "64" "$rc_inex" "ler conta inexistente retorna 64"
assert_eq "64" "$rc_to0" "timeout 0s retorna 64"
assert_eq "64" "$rc_tobad" "timeout invalido retorna 64"
assert_eq "64" "$rc_dmiss" "delta sem obrigatorios retorna 64"
assert_eq "64" "$rc_dbadid" "delta com id invalido retorna 64"

# 3. Parser com layout multi-linha (Five Hour antes de Weekly e Refreshes in na linha seguinte)
# shellcheck source=../scripts/cota.sh
source "$COTA"
trap_exit_after_source="$(trap -p EXIT)"
assert_contains "$trap_exit_after_source" "TMP_TEST_DIR" "source cota.sh preserva trap EXIT do chamador"

TELA_MULTILINHA=$'╭────────────────────────────────────────────────────────╮\n│ GEMINI                                                 │\n│   Five Hour Limit Remaining                    19.86%  │\n│   █████░░░░░░░░░░░░░░░░░░░  Refreshes in 4h 49m        │\n│   Weekly Limit Remaining                       50.63%  │\n│   ████████████░░░░░░░░░░░░  Refreshes in 6d 12h        │\n│                                                        │\n│ CLAUDE AND GPT                                         │\n│   Weekly Limit Remaining                         100%  │\n│   ████████████████████████  Refreshes in 7d 0h         │\n│   Five Hour Limit Remaining                      100%  │\n│   ████████████████████████  Refreshes in 5h 0m         │\n╰────────────────────────────────────────────────────────╯'
parsed_ml="$(extrair_metricas_usage "$TELA_MULTILINHA")"
assert_eq $'19.86\t4h 49m\t50.63\t6d 12h\t100\t5h 0m\t100\t7d 0h' "$parsed_ml" "extrair_metricas_usage suporta layout multi-linha e ordem invertida"

# 4. agy falso via AGY_BIN com tmux real: leitura realista + --salvar + verificacao de HOME
TEST_HOME_LOG="$TMP_TEST_DIR/fake_agy_homes.log"
export TEST_HOME_LOG
FAKE_AGY="$TMP_TEST_DIR/fake-agy"
cat > "$FAKE_AGY" <<'EOF'
#!/usr/bin/env bash
if [[ -n "${TEST_HOME_LOG:-}" ]]; then
  printf '%s\n' "$HOME" >> "$TEST_HOME_LOG"
fi
echo "Antigravity CLI v2"
printf "> "
while IFS= read -r line; do
  if [[ "$line" == "/usage"* ]]; then
    cat <<'USAGE'
GEMINI
  Weekly Limit Remaining    ████████░░░░░░░░  50.63%  Refreshes in 6d 12h
  Five Hour Limit Remaining ███░░░░░░░░░░░░░  19.86%  Refreshes in 4h 49m

CLAUDE AND GPT
  Weekly Limit Remaining    ████████████████  100%    Refreshes in 7d 0h
  Five Hour Limit Remaining ████████████████  100%    Refreshes in 5h 0m
USAGE
  fi
done
EOF
chmod +x "$FAKE_AGY"
export AGY_BIN="$FAKE_AGY"

SNAP_SALVAR="$TMP_TEST_DIR/exports/snap1.json"
set +e
ler_out="$("$COTA" ler gemini4 --salvar "$SNAP_SALVAR" --timeout 10s)"
ler_rc=$?
set -e
assert_eq "0" "$ler_rc" "cota.sh ler gemini4 retorna 0"
assert_eq "$AGY_HOME_GEMINI4" "$(head -n 1 "$TEST_HOME_LOG")" "HOME=<perfil> propagado para sessao tmux"
assert_eq "gemini4 gemini_5h=19.86% gemini_sem=50.63% claude_5h=100% claude_sem=100%" "$ler_out" "stdout de cota.sh ler confere"
assert_eq "1" "$([[ -f "$ORQ_DIR/cotas/gemini4.json" ]] && echo 1 || echo 0)" "salva ORQ_DIR/cotas/gemini4.json"
assert_eq "1" "$([[ -f "$SNAP_SALVAR" ]] && echo 1 || echo 0)" "salva arquivo --salvar"
assert_eq "19.86" "$(jq -r '.gemini.five_hour_pct' "$ORQ_DIR/cotas/gemini4.json")" "JSON gemini.five_hour_pct"
assert_eq "4h 49m" "$(jq -r '.gemini.five_hour_reset' "$ORQ_DIR/cotas/gemini4.json")" "JSON gemini.five_hour_reset"
assert_eq "50.63" "$(jq -r '.gemini.weekly_pct' "$ORQ_DIR/cotas/gemini4.json")" "JSON gemini.weekly_pct"
assert_eq "100" "$(jq -r '.claude_and_gpt.five_hour_pct' "$SNAP_SALVAR")" "JSON --salvar claude_and_gpt.five_hour_pct"
assert_eq "null" "$(jq -r '.bloqueada_ate' "$ORQ_DIR/cotas/gemini4.json")" "bloqueada_ate inicial e null"

# Garante que nenhuma sessao tmux agy-cota-gemini4-* sobrou
sess_restantes="$(tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -c '^agy-cota-gemini4-' || true)"
assert_eq "0" "$sess_restantes" "sessao tmux efemera foi encerrada apos ler"

# 5. Preservacao de bloqueada_ate ao atualizar ORQ_DIR/cotas/<conta>.json
jq '.bloqueada_ate = "2026-11-27T01:30:00+00:00"' "$ORQ_DIR/cotas/gemini4.json" > "$TMP_TEST_DIR/g4_blk.json"
mv "$TMP_TEST_DIR/g4_blk.json" "$ORQ_DIR/cotas/gemini4.json"

"$COTA" ler gemini4 --timeout 10s >/dev/null
assert_eq "2026-11-27T01:30:00+00:00" "$(jq -r '.bloqueada_ate' "$ORQ_DIR/cotas/gemini4.json")" "bloqueada_ate preservado apos nova leitura"

# 6. Leitura de todas as contas configuradas (sem argumento <conta>)
set +e
todas_out="$("$COTA" ler --timeout 10s)"
todas_rc=$?
set -e
assert_eq "0" "$todas_rc" "cota.sh ler sem conta retorna 0"
assert_contains "$todas_out" "gemini4 gemini_5h=19.86%" "ler todas inclui gemini4"
assert_contains "$todas_out" "flash gemini_5h=19.86%" "ler todas inclui flash"

# 7. Timeout quando agy nao responde /usage -> exit 1 e limpa sessao tmux
FAKE_AGY_HANG="$TMP_TEST_DIR/fake-agy-hang"
cat > "$FAKE_AGY_HANG" <<'EOF'
#!/usr/bin/env bash
echo "Antigravity CLI v2"
printf "> "
sleep 30
EOF
chmod +x "$FAKE_AGY_HANG"

set +e
AGY_BIN="$FAKE_AGY_HANG" "$COTA" ler flash --timeout 2s >/dev/null 2>"$TMP_TEST_DIR/timeout.err"
to_rc=$?
set -e
assert_eq "1" "$to_rc" "timeout retorna exit 1"
assert_contains "$(cat "$TMP_TEST_DIR/timeout.err")" "timeout" "mensagem de timeout em stderr"
sess_hang="$(tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -c '^agy-cota-flash-' || true)"
assert_eq "0" "$sess_hang" "sessao tmux encerrada mesmo em timeout"

# 8. cota.sh delta: consumo unico e rateado (--tarefas) sem delta negativo
ANTES_JSON="$TMP_TEST_DIR/antes.json"
DEPOIS_JSON="$TMP_TEST_DIR/depois.json"

cat > "$ANTES_JSON" <<'EOF'
{
  "conta": "gemini4",
  "gemini": {"five_hour_pct": 50.00, "five_hour_reset": "4h 0m", "weekly_pct": 80.00, "weekly_reset": "6d 0h"},
  "claude_and_gpt": {"five_hour_pct": 100, "five_hour_reset": "5h 0m", "weekly_pct": 100, "weekly_reset": "7d 0h"}
}
EOF
cat > "$DEPOIS_JSON" <<'EOF'
{
  "conta": "gemini4",
  "gemini": {"five_hour_pct": 46.50, "five_hour_reset": "3h 30m", "weekly_pct": 79.25, "weekly_reset": "5d 23h"},
  "claude_and_gpt": {"five_hour_pct": 100, "five_hour_reset": "5h 0m", "weekly_pct": 100, "weekly_reset": "7d 0h"}
}
EOF

delta1_out="$("$COTA" delta --id t-unico --conta gemini4 --antes "$ANTES_JSON" --depois "$DEPOIS_JSON")"
assert_contains "$delta1_out" "t-unico conta=gemini4 tarefas=1 gemini_5h=3.5% gemini_sem=0.75%" "resumo delta unico"

# Consumo rateado com recarga de janela (depois > antes -> 0)
ANTES_R="$TMP_TEST_DIR/antes_r.json"
DEPOIS_R="$TMP_TEST_DIR/depois_r.json"
cat > "$ANTES_R" <<'EOF'
{
  "conta": "flash",
  "gemini": {"five_hour_pct": 10.00, "five_hour_reset": "0h 5m", "weekly_pct": 50.00, "weekly_reset": "6d 0h"},
  "claude_and_gpt": {"five_hour_pct": 80.00, "five_hour_reset": "3h 0m", "weekly_pct": 90.00, "weekly_reset": "6d 0h"}
}
EOF
cat > "$DEPOIS_R" <<'EOF'
{
  "conta": "flash",
  "gemini": {"five_hour_pct": 100.00, "five_hour_reset": "5h 0m", "weekly_pct": 40.00, "weekly_reset": "5d 23h"},
  "claude_and_gpt": {"five_hour_pct": 77.00, "five_hour_reset": "2h 30m", "weekly_pct": 95.00, "weekly_reset": "7d 0h"}
}
EOF

delta2_out="$("$COTA" delta --id onda-1 --conta flash --antes "$ANTES_R" --depois "$DEPOIS_R" --tarefas t1,t2,t3)"
assert_contains "$delta2_out" "onda-1 conta=flash tarefas=3 gemini_5h=0% gemini_sem=10% claude_5h=3% claude_sem=0%" "resumo delta rateado sem negativo"

CONSUMO="$ORQ_DIR/cotas/consumo.jsonl"
assert_eq "4" "$(wc -l < "$CONSUMO" | tr -d ' ')" "consumo.jsonl tem 4 linhas (1 + 3)"

linha_t2="$(sed -n '3p' "$CONSUMO")"
assert_eq "t2" "$(printf '%s' "$linha_t2" | jq -r '.tarefa')" "linha 3 e tarefa t2"
assert_eq "1/3" "$(printf '%s' "$linha_t2" | jq -r '.fracao')" "fracao 1/3"
assert_eq "0" "$(printf '%s' "$linha_t2" | jq -r '.gemini_5h')" "gemini_5h recarregado vira 0"
assert_eq "3.33" "$(printf '%s' "$linha_t2" | jq -r '.gemini_sem')" "gemini_sem rateado (10/3=3.33)"
assert_eq "10" "$(printf '%s' "$linha_t2" | jq -r '.janela_gemini_sem')" "janela_gemini_sem = 10"
assert_eq "1" "$(printf '%s' "$linha_t2" | jq -r '.claude_5h')" "claude_5h rateado (3/3=1)"
assert_eq "0" "$(printf '%s' "$linha_t2" | jq -r '.claude_sem')" "claude_sem recarregado vira 0"

# 9. Conta com ponto (conta.1) e HOME com espacos
HOME_DOT="$TMP_TEST_DIR/home com espacos"
mkdir -p "$HOME_DOT"
CFG_DOT="$TMP_TEST_DIR/config_dot.json"
jq -n --arg h "$HOME_DOT" '{contas: {"conta.1": {home: $h, modelos: {construtor: "gemini-4-hydrogen-medium"}}}}' > "$CFG_DOT"
: > "$TEST_HOME_LOG"
set +e
dot_out="$(ORQ_CONFIG="$CFG_DOT" "$COTA" ler conta.1 --timeout 10s)"
dot_rc=$?
set -e
assert_eq "0" "$dot_rc" "conta.1 com ponto retorna 0"
assert_contains "$dot_out" "conta.1 gemini_5h=19.86%" "stdout conta.1 confere"
assert_eq "1" "$([[ -f "$ORQ_DIR/cotas/conta.1.json" ]] && echo 1 || echo 0)" "salva conta.1.json"
assert_eq "$HOME_DOT" "$(head -n 1 "$TEST_HOME_LOG")" "HOME com espacos propagado para conta.1"
sess_dot="$(tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -c '^agy-cota-conta_1-' || true)"
assert_eq "0" "$sess_dot" "sessao tmux conta.1 encerrada"

# 10. Arquivo ORQ_DIR/cotas/<conta>.json vazio (0 bytes) pre-existente
: > "$ORQ_DIR/cotas/gemini4.json"
set +e
empty_out="$("$COTA" ler gemini4 --timeout 10s)"
empty_rc=$?
set -e
assert_eq "0" "$empty_rc" "ler com json 0 bytes pre-existente retorna 0"
assert_eq "null" "$(jq -r '.bloqueada_ate' "$ORQ_DIR/cotas/gemini4.json")" "bloqueada_ate vira null quando json estava vazio"

# 11. Falha em --salvar retorna exit 1 sem imprimir sucesso
: > "$TMP_TEST_DIR/arquivo_bloqueante"
set +e
salvar_fail_out="$("$COTA" ler gemini4 --salvar "$TMP_TEST_DIR/arquivo_bloqueante/snap.json" --timeout 10s 2>"$TMP_TEST_DIR/salvar_fail.err")"
salvar_fail_rc=$?
set -e
assert_eq "1" "$salvar_fail_rc" "--salvar em caminho invalido retorna exit 1"
assert_eq "" "$salvar_fail_out" "falha em --salvar nao imprime linha de sucesso"

# 12. Validacao de --salvar "", --tarefas "" e campos numericos em delta -> exit 64
BAD_JSON_STR="$TMP_TEST_DIR/bad_str.json"
BAD_JSON_MISS="$TMP_TEST_DIR/bad_miss.json"
cat > "$BAD_JSON_STR" <<'EOF'
{
  "gemini": {"five_hour_pct": "50%", "weekly_pct": 80},
  "claude_and_gpt": {"five_hour_pct": 100, "weekly_pct": 100}
}
EOF
cat > "$BAD_JSON_MISS" <<'EOF'
{
  "gemini": {"five_hour_pct": 50},
  "claude_and_gpt": {"five_hour_pct": 100, "weekly_pct": 100}
}
EOF

set +e
"$COTA" ler gemini4 --salvar "" 2>/dev/null; rc_salv_empty1=$?
"$COTA" ler gemini4 --salvar="" 2>/dev/null; rc_salv_empty2=$?
"$COTA" delta --id t1 --conta gemini4 --antes "$ANTES_JSON" --depois "$DEPOIS_JSON" --tarefas "" 2>/dev/null; rc_tar_empty1=$?
"$COTA" delta --id t1 --conta gemini4 --antes "$ANTES_JSON" --depois "$DEPOIS_JSON" --tarefas="" 2>/dev/null; rc_tar_empty2=$?
"$COTA" delta --id t1 --conta gemini4 --antes "$BAD_JSON_STR" --depois "$DEPOIS_JSON" 2>/dev/null; rc_bad_str=$?
"$COTA" delta --id t1 --conta gemini4 --antes "$ANTES_JSON" --depois "$BAD_JSON_MISS" 2>/dev/null; rc_bad_miss=$?
set -e
assert_eq "64" "$rc_salv_empty1" "--salvar \"\" retorna 64"
assert_eq "64" "$rc_salv_empty2" "--salvar= retorna 64"
assert_eq "64" "$rc_tar_empty1" "--tarefas \"\" retorna 64"
assert_eq "64" "$rc_tar_empty2" "--tarefas= retorna 64"
assert_eq "64" "$rc_bad_str" "delta com pct string retorna 64"
assert_eq "64" "$rc_bad_miss" "delta com pct ausente retorna 64"

# 13. parse_timeout_segundos com zeros a esquerda (base decimal forcada)
assert_eq "8" "$(parse_timeout_segundos "08s")" "parse_timeout_segundos 08s retorna 8"
assert_eq "540" "$(parse_timeout_segundos "09m")" "parse_timeout_segundos 09m retorna 540"
assert_eq "10" "$(parse_timeout_segundos "010s")" "parse_timeout_segundos 010s retorna 10 (decimal)"
assert_eq "10" "$(parse_timeout_segundos "010")" "parse_timeout_segundos 010 retorna 10"
assert_eq "600" "$(parse_timeout_segundos "010m")" "parse_timeout_segundos 010m retorna 600"
set +e
"$COTA" ler gemini4 --timeout 08s >/dev/null 2>&1; rc_to08=$?
"$COTA" ler gemini4 --timeout 09m >/dev/null 2>&1; rc_to09m=$?
"$COTA" ler gemini4 --timeout 00s 2>/dev/null; rc_to00=$?
set -e
assert_eq "0" "$rc_to08" "ler com --timeout 08s retorna 0"
assert_eq "0" "$rc_to09m" "ler com --timeout 09m retorna 0"
assert_eq "64" "$rc_to00" "ler com --timeout 00s retorna 64"

# 14. SIGTERM e SIGINT encerram cota.sh ler apos limpar tmux sem avancar para proxima conta
SIG_LOG="$TMP_TEST_DIR/fake_agy_sig.log"
FAKE_AGY_SIG="$TMP_TEST_DIR/fake-agy-sig"
cat > "$FAKE_AGY_SIG" <<'EOF'
#!/usr/bin/env bash
if [[ -n "${SIG_LOG:-}" ]]; then
  printf '%s\n' "$HOME" >> "$SIG_LOG"
fi
echo "Antigravity CLI v2"
printf "> "
sleep 30
EOF
chmod +x "$FAKE_AGY_SIG"

: > "$SIG_LOG"
SIG_LOG="$SIG_LOG" AGY_BIN="$FAKE_AGY_SIG" "$COTA" ler --timeout 30s >/dev/null 2>&1 &
term_pid=$!
for _ in $(seq 1 100); do
  if [[ -s "$SIG_LOG" ]] && tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -qx "agy-cota-gemini4-${term_pid}"; then
    break
  fi
  sleep 0.05
done
kill -TERM "$term_pid" 2>/dev/null || true
set +e
wait "$term_pid"
term_rc=$?
set -e
assert_eq "143" "$term_rc" "SIGTERM em cota.sh ler retorna 143"
assert_eq "1" "$(wc -l < "$SIG_LOG" | tr -d ' ')" "SIGTERM nao avanca para a segunda conta"
sess_term="$(tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -c "^agy-cota-.*-${term_pid}\$" || true)"
assert_eq "0" "$sess_term" "sessao tmux limpa apos SIGTERM"

sigint_res="$(
  bash -c '
    set -euo pipefail
    set -m
    : > "$1"
    SIG_LOG="$1" AGY_BIN="$2" "$3" ler --timeout 30s >/dev/null 2>&1 &
    p=$!
    for _ in $(seq 1 100); do
      if [[ -s "$1" ]] && tmux list-sessions -F "#{session_name}" 2>/dev/null | grep -qx "agy-cota-gemini4-$p"; then
        break
      fi
      sleep 0.05
    done
    kill -INT "$p" 2>/dev/null || true
    set +e
    wait "$p"
    rc=$?
    set -e
    printf "%s:%s\n" "$rc" "$p"
  ' _ "$SIG_LOG" "$FAKE_AGY_SIG" "$COTA" 2>/dev/null
)"
int_rc="${sigint_res%%:*}"
int_pid="${sigint_res#*:}"
assert_eq "130" "$int_rc" "SIGINT em cota.sh ler retorna 130"
assert_eq "1" "$(wc -l < "$SIG_LOG" | tr -d ' ')" "SIGINT nao avanca para a segunda conta"
sess_int="$(tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -c "^agy-cota-.*-${int_pid}\$" || true)"
assert_eq "0" "$sess_int" "sessao tmux limpa apos SIGINT"

echo "test_cota: $PASS_COUNT passou, $FAIL_COUNT falhou"
[[ $FAIL_COUNT -eq 0 ]]
