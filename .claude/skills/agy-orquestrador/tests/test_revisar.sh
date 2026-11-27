#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../../.." && pwd)"
REVISAR="$REPO_ROOT/.claude/skills/agy-orquestrador/scripts/revisar.sh"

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
    echo "FALHA: $msg (não encontrou '$needle')" >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
}

assert_not_contains() {
  local haystack="$1"
  local needle="$2"
  local msg="$3"
  if [[ "$haystack" != *"$needle"* ]]; then
    PASS_COUNT=$((PASS_COUNT + 1))
  else
    echo "FALHA: $msg (não deveria conter '$needle')" >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
}

# Setup de diretórios isolados (nunca toca /root/.gemini ou /root/agy-flash)
FAKE_BIN="$TMP_TEST_DIR/bin"
WORK_DIR="$TMP_TEST_DIR/repo"
ORQ_DIR="$TMP_TEST_DIR/orq"
HOME_G4="$TMP_TEST_DIR/home_g4"
HOME_FLASH="$TMP_TEST_DIR/home_flash"
CAPTURE_DIR="$TMP_TEST_DIR/capture"

mkdir -p "$FAKE_BIN" "$WORK_DIR/docs/briefs" "$WORK_DIR/docs/relatorios" "$HOME_G4" "$HOME_FLASH" "$CAPTURE_DIR"

git -C "$WORK_DIR" init -q
git -C "$WORK_DIR" config user.email "test@example.com"
git -C "$WORK_DIR" config user.name "Test"
echo "base" > "$WORK_DIR/README.md"
git -C "$WORK_DIR" add README.md
git -C "$WORK_DIR" commit -q -m "base"

TASK_ID="t99-teste"
BASE_REF="main-ref"

cat > "$WORK_DIR/docs/briefs/$TASK_ID.md" <<'EOF'
# Brief t99-teste
Objetivo com caracteres especiais: & \1 $NAO_EXPANDIR / {{BASE}}
EOF

cat > "$WORK_DIR/docs/relatorios/$TASK_ID.md" <<'EOF'
# Relatório t99-teste
Feito com & e `crases` e \n literal.
STATUS: PRONTO
EOF

cat > "$FAKE_BIN/agy" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
count_file="${FAKE_CAPTURE_DIR}/call_count.txt"
call_idx=1
if [[ -f "$count_file" ]]; then
  call_idx=$(( $(cat "$count_file") + 1 ))
fi
printf '%s' "$call_idx" > "$count_file"
printf '%s\n' "$HOME" >> "${FAKE_CAPTURE_DIR}/homes.txt"
printf '%s\n' "$HOME" > "${FAKE_CAPTURE_DIR}/home.txt"
printf '%s\n' "$PWD" > "${FAKE_CAPTURE_DIR}/pwd.txt"
: > "${FAKE_CAPTURE_DIR}/args.txt"
: > "${FAKE_CAPTURE_DIR}/prompt.txt"
for a in "$@"; do
  printf '%s\n' "$a" >> "${FAKE_CAPTURE_DIR}/args.txt"
  if [[ "$a" == -p=* ]]; then
    printf '%s' "${a#-p=}" > "${FAKE_CAPTURE_DIR}/prompt.txt"
  fi
done

if [[ -n "${FAKE_SCRIPT_DIR:-}" && -f "${FAKE_SCRIPT_DIR}/call_${call_idx}.out" ]]; then
  cat "${FAKE_SCRIPT_DIR}/call_${call_idx}.out"
  rc_file="${FAKE_SCRIPT_DIR}/call_${call_idx}.rc"
  if [[ -f "$rc_file" ]]; then
    exit "$(cat "$rc_file")"
  fi
  exit 0
fi

cat "${FAKE_SCENARIO_OUT}"
exit "${FAKE_SCENARIO_EXIT:-0}"
EOF
chmod +x "$FAKE_BIN/agy"

reset_capture() {
  rm -f "$CAPTURE_DIR"/*.txt
  unset FAKE_SCRIPT_DIR || true
}

export AGY_BIN="$FAKE_BIN/agy"
export AGY_HOME_GEMINI4="$HOME_G4"
export AGY_HOME_FLASH="$HOME_FLASH"
export ORQ_DIR
export FAKE_CAPTURE_DIR="$CAPTURE_DIR"
unset ORQ_CONFIG ORQ_BRIEFS_DIR ORQ_RELATORIOS_DIR || true

# 1. --help -> exit 0
set +e
help_out="$("$REVISAR" --help 2>&1)"
help_rc=$?
set -e
assert_eq "0" "$help_rc" "--help retorna 0"
assert_contains "$help_out" "revisar.sh" "--help menciona revisar.sh"
assert_contains "$help_out" "--conta" "--help menciona --conta"
assert_contains "$help_out" "--escopo" "--help menciona --escopo"
assert_contains "$help_out" "--brief" "--help menciona --brief"
assert_contains "$help_out" "--sem-fallback" "--help menciona --sem-fallback"
assert_contains "$help_out" "--lote" "--help menciona --lote"
assert_contains "$help_out" "--tarefas" "--help menciona --tarefas"
assert_contains "$help_out" "gemini-4-neon-high" "--help menciona modelo padrão Neon"
assert_not_contains "$help_out" "claude-" "--help não menciona modelo claude- proibido"

# 2. Erros de uso -> exit 64
set +e
"$REVISAR" --id "$TASK_ID" 2>/dev/null
uso_rc=$?
set -e
assert_eq "64" "$uso_rc" "argumentos incompletos retornam 64"

set +e
"$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" --escopo invalido 2>/dev/null
rc_esc=$?
set -e
assert_eq "64" "$rc_esc" "--escopo inválido retorna 64"

set +e
"$REVISAR" --lote leva1 --id "$TASK_ID" --base HEAD --tarefas t1 2>/dev/null
rc_mix=$?
set -e
assert_eq "64" "$rc_mix" "--lote combinado com --id retorna 64"

set +e
"$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" --tarefas t1 2>/dev/null
rc_tar=$?
set -e
assert_eq "64" "$rc_tar" "--tarefas sem --lote retorna 64"

set +e
"$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" --brief "$TMP_TEST_DIR/nao_existe.md" 2>/dev/null
rc_brief_missing=$?
set -e
assert_eq "64" "$rc_brief_missing" "--brief inexistente retorna 64"

# 3. Regra de modelos (EMENDA 2026-11-26): recusa claude-* e gpt-* com exit 64
for bad_mod in "claude-opus-5-5-high" "claude-sonnet-4" "gpt-5" "gpt-4o"; do
  set +e
  "$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" --modelo "$bad_mod" 2>/dev/null
  rc_bad_mod=$?
  set -e
  assert_eq "64" "$rc_bad_mod" "modelo proibido '$bad_mod' retorna 64"
done

CFG_BAD_MOD="$TMP_TEST_DIR/cfg_bad_mod.json"
cat >"$CFG_BAD_MOD" <<EOF
{"contas":{"gemini4":{"home":"$HOME_G4","modelos":{"revisor":"claude-opus-5-5-high"}}}}
EOF
set +e
ORQ_CONFIG="$CFG_BAD_MOD" "$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" 2>/dev/null
rc_cfg_bad=$?
set -e
assert_eq "64" "$rc_cfg_bad" "ORQ_CONFIG com modelo claude-* retorna 64"

# 4. Veredito PASS -> exit 0, verifica HOME, cwd, flags, Neon padrão e prompt literal
reset_capture
SCENARIO_OUT="$TMP_TEST_DIR/out_pass.txt"
cat > "$SCENARIO_OUT" <<'EOF'
Analisando commits...
- Tudo certo, inclusive a checagem de rate limit no código.
VEREDITO: PASS
EOF
export FAKE_SCENARIO_OUT="$SCENARIO_OUT"
export FAKE_SCENARIO_EXIT=0

set +e
out_pass="$("$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF")"
rc_pass=$?
set -e

assert_eq "0" "$rc_pass" "PASS retorna exit 0"
assert_eq "$TASK_ID VEREDITO=PASS revisao=$ORQ_DIR/revisoes/$TASK_ID.md" "$out_pass" "stdout do PASS conforme contrato"
assert_eq "$HOME_G4" "$(cat "$CAPTURE_DIR/home.txt")" "usa HOME da conta gemini4"
assert_eq "$(cd "$WORK_DIR" && pwd)" "$(cat "$CAPTURE_DIR/pwd.txt")" "roda com cwd=--dir"

args_dump="$(cat "$CAPTURE_DIR/args.txt")"
assert_contains "$args_dump" "--model" "passa --model"
assert_contains "$args_dump" "gemini-4-neon-high" "modelo padrão gemini-4-neon-high"
assert_contains "$args_dump" "--dangerously-skip-permissions" "passa --dangerously-skip-permissions"
assert_contains "$args_dump" "--output-format" "passa --output-format"
assert_contains "$args_dump" "--print-timeout" "passa --print-timeout"

prompt_arg="$(cat "$CAPTURE_DIR/prompt.txt")"
assert_contains "$args_dump" "-p=" "prompt colado em -p="
assert_contains "$prompt_arg" "$TASK_ID" "prompt contém ID substituído"
assert_contains "$prompt_arg" "$BASE_REF" "prompt contém BASE substituída"
assert_contains "$prompt_arg" '& \1 $NAO_EXPANDIR / {{BASE}}' "substituição literal preserva especiais e não reexpande {{BASE}}"
assert_contains "$prompt_arg" 'Feito com & e `crases` e \n literal.' "substituição literal do relatório"

# 5. Veredito FAIL (e garante última linha vence) -> exit 1
reset_capture
SCENARIO_FAIL="$TMP_TEST_DIR/out_fail.txt"
cat > "$SCENARIO_FAIL" <<'EOF'
VEREDITO: PASS
Após reavaliar a borda:
VEREDITO: FAIL
- Falta validar parâmetro obrigatório
EOF
export FAKE_SCENARIO_OUT="$SCENARIO_FAIL"
export FAKE_SCENARIO_EXIT=0

set +e
out_fail="$("$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF")"
rc_fail=$?
set -e
assert_eq "1" "$rc_fail" "FAIL retorna exit 1"
assert_eq "$TASK_ID VEREDITO=FAIL revisao=$ORQ_DIR/revisoes/$TASK_ID.md" "$out_fail" "stdout do FAIL conforme contrato"
assert_eq "1" "$(cat "$CAPTURE_DIR/call_count.txt")" "FAIL válido não dispara fallback"

# 6. Sem veredito -> exit 2 (com --sem-fallback roda 1x)
reset_capture
SCENARIO_NONE="$TMP_TEST_DIR/out_none.txt"
cat > "$SCENARIO_NONE" <<'EOF'
Resposta incompleta sem linha final de veredito.
EOF
export FAKE_SCENARIO_OUT="$SCENARIO_NONE"
export FAKE_SCENARIO_EXIT=0

set +e
out_none="$("$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" --sem-fallback)"
rc_none=$?
set -e
assert_eq "2" "$rc_none" "sem veredito retorna exit 2"
assert_eq "$TASK_ID VEREDITO=NENHUM revisao=$ORQ_DIR/revisoes/$TASK_ID.md" "$out_none" "stdout sem veredito conforme contrato"
assert_eq "1" "$(cat "$CAPTURE_DIR/call_count.txt")" "--sem-fallback chama agy 1 vez"

# 7. Cota esgotada com --sem-fallback -> exit 3 direto (1 chamada)
reset_capture
SCENARIO_QUOTA="$TMP_TEST_DIR/out_quota.txt"
cat > "$SCENARIO_QUOTA" <<'EOF'
Error: 429 RESOURCE_EXHAUSTED - quota exceeded
EOF
export FAKE_SCENARIO_OUT="$SCENARIO_QUOTA"
export FAKE_SCENARIO_EXIT=1

set +e
out_quota="$("$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" --sem-fallback)"
rc_quota=$?
set -e
assert_eq "3" "$rc_quota" "cota esgotada com --sem-fallback retorna exit 3"
assert_eq "$TASK_ID VEREDITO=NENHUM revisao=$ORQ_DIR/revisoes/$TASK_ID.md" "$out_quota" "stdout cota esgotada conforme contrato"
assert_eq "1" "$(cat "$CAPTURE_DIR/call_count.txt")" "--sem-fallback não tenta fallback"

# 8. Fallback automático gemini4 -> flash com AGY_ERROR JSON + bloqueada_ate
reset_capture
rm -rf "$ORQ_DIR/cotas"
FB_DIR="$TMP_TEST_DIR/fb_429_pass"
mkdir -p "$FB_DIR"
cat > "$FB_DIR/call_1.out" <<'EOF'
AGY_ERROR: {"error_code":429,"retryable":true,"message":"Resource exhausted. Resets in 1h2m3s"}
EOF
echo "1" > "$FB_DIR/call_1.rc"
cat > "$FB_DIR/call_2.out" <<'EOF'
Revisão na conta flash concluída.
VEREDITO: PASS
EOF
echo "0" > "$FB_DIR/call_2.rc"

export FAKE_SCRIPT_DIR="$FB_DIR"
set +e
out_fb="$("$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF")"
rc_fb=$?
set -e
assert_eq "0" "$rc_fb" "fallback gemini4->flash em 429 JSON retorna exit 0"
assert_eq "$TASK_ID VEREDITO=PASS revisao=$ORQ_DIR/revisoes/$TASK_ID.md" "$out_fb" "stdout após fallback PASS"
assert_eq "2" "$(cat "$CAPTURE_DIR/call_count.txt")" "fallback fez 2 chamadas"
assert_eq "$HOME_G4" "$(sed -n '1p' "$CAPTURE_DIR/homes.txt")" "1a chamada foi na gemini4"
assert_eq "$HOME_FLASH" "$(sed -n '2p' "$CAPTURE_DIR/homes.txt")" "2a chamada foi na flash"
assert_eq "1" "$([[ -f "$ORQ_DIR/cotas/gemini4.json" ]] && echo 1 || echo 0)" "registrou cotas/gemini4.json"
assert_eq "true" "$(jq -r 'has("bloqueada_ate") and (.bloqueada_ate | length > 0)' "$ORQ_DIR/cotas/gemini4.json")" "bloqueada_ate preenchido em ISO 8601"

# 9. --conta auto pula gemini4 enquanto bloqueada_ate estiver no futuro
reset_capture
export FAKE_SCENARIO_OUT="$SCENARIO_OUT"
export FAKE_SCENARIO_EXIT=0
set +e
out_auto_skip="$("$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" --conta auto)"
rc_auto_skip=$?
set -e
assert_eq "0" "$rc_auto_skip" "--conta auto com gemini4 bloqueada retorna 0 na flash"
assert_eq "1" "$(cat "$CAPTURE_DIR/call_count.txt")" "--conta auto pulou conta bloqueada (1 chamada)"
assert_eq "$HOME_FLASH" "$(cat "$CAPTURE_DIR/home.txt")" "--conta auto escolheu flash diretamente"
rm -rf "$ORQ_DIR/cotas"

# 10. AGY_ERROR JSON 500 (não-cota) dispara fallback; se ambas falharem não-cota -> exit 2 (não 3)
reset_capture
FB_500_DIR="$TMP_TEST_DIR/fb_500"
mkdir -p "$FB_500_DIR"
cat > "$FB_500_DIR/call_1.out" <<'EOF'
AGY_ERROR: {"error_code":500,"retryable":false,"message":"internal error near 429"}
EOF
echo "1" > "$FB_500_DIR/call_1.rc"
cat > "$FB_500_DIR/call_2.out" <<'EOF'
AGY_ERROR: {"error_code":502,"retryable":false,"message":"bad gateway"}
EOF
echo "1" > "$FB_500_DIR/call_2.rc"
export FAKE_SCRIPT_DIR="$FB_500_DIR"
set +e
out_500="$("$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF")"
rc_500=$?
set -e
assert_eq "2" "$rc_500" "AGY_ERROR 500/502 sem cota retorna exit 2"
assert_eq "2" "$(cat "$CAPTURE_DIR/call_count.txt")" "AGY_ERROR 500 tentou fallback"
assert_eq "0" "$([[ -e "$ORQ_DIR/cotas/gemini4.json" ]] && echo 1 || echo 0)" "500 não cria bloqueio de cota"

# 11. Cota esgotada em TODAS as contas -> exit 3
reset_capture
FB_ALL_429="$TMP_TEST_DIR/fb_all_429"
mkdir -p "$FB_ALL_429"
cat > "$FB_ALL_429/call_1.out" <<'EOF'
{"error_code":429,"retryable":true,"message":"quota exceeded"}
EOF
echo "1" > "$FB_ALL_429/call_1.rc"
cat > "$FB_ALL_429/call_2.out" <<'EOF'
{"error_code":429,"retryable":true,"message":"RESOURCE_EXHAUSTED"}
EOF
echo "1" > "$FB_ALL_429/call_2.rc"
export FAKE_SCRIPT_DIR="$FB_ALL_429"
set +e
out_all429="$("$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF")"
rc_all429=$?
set -e
assert_eq "3" "$rc_all429" "429 em todas as contas retorna exit 3"
assert_eq "2" "$(cat "$CAPTURE_DIR/call_count.txt")" "tentou gemini4 e flash antes de exit 3"

# 12. Leitura prioritária em ORQ_BRIEFS_DIR / ORQ_RELATORIOS_DIR e --brief F
reset_capture
CUSTOM_BRIEFS="$TMP_TEST_DIR/custom_briefs"
CUSTOM_RELS="$TMP_TEST_DIR/custom_rels"
mkdir -p "$CUSTOM_BRIEFS" "$CUSTOM_RELS"
echo "BRIEF DO ORQ_BRIEFS_DIR" > "$CUSTOM_BRIEFS/$TASK_ID.md"
echo "RELATORIO DO ORQ_RELATORIOS_DIR" > "$CUSTOM_RELS/$TASK_ID.md"
EXPLICIT_BRIEF="$TMP_TEST_DIR/explicit_brief.md"
echo "BRIEF EXPLICITO --brief" > "$EXPLICIT_BRIEF"

export FAKE_SCENARIO_OUT="$SCENARIO_OUT"
export FAKE_SCENARIO_EXIT=0
ORQ_BRIEFS_DIR="$CUSTOM_BRIEFS" ORQ_RELATORIOS_DIR="$CUSTOM_RELS" \
  "$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" >/dev/null
prompt_orq="$(cat "$CAPTURE_DIR/prompt.txt")"
assert_contains "$prompt_orq" "BRIEF DO ORQ_BRIEFS_DIR" "prioriza ORQ_BRIEFS_DIR sobre docs/briefs"
assert_contains "$prompt_orq" "RELATORIO DO ORQ_RELATORIOS_DIR" "prioriza ORQ_RELATORIOS_DIR sobre docs/relatorios"

ORQ_BRIEFS_DIR="$CUSTOM_BRIEFS" ORQ_RELATORIOS_DIR="$CUSTOM_RELS" \
  "$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" --brief "$EXPLICIT_BRIEF" >/dev/null
prompt_exp="$(cat "$CAPTURE_DIR/prompt.txt")"
assert_contains "$prompt_exp" "BRIEF EXPLICITO --brief" "--brief sobrescreve ORQ_BRIEFS_DIR"

# 13. Roteamento --escopo codigo|doc|triagem|auto via ORQ_CONFIG
CFG_ESCOPO="$TMP_TEST_DIR/cfg_escopo.json"
cat >"$CFG_ESCOPO" <<EOF
{
  "contas": {
    "gemini4": {
      "home": "$HOME_G4",
      "modelos": {
        "revisor": "modelo-codigo-neon",
        "revisor_doc": "modelo-doc-neon"
      }
    },
    "flash": {
      "home": "$HOME_FLASH",
      "modelos": {
        "revisor": "modelo-codigo-neon"
      }
    }
  }
}
EOF

REPO_ESC="$TMP_TEST_DIR/repo_escopo"
mkdir -p "$REPO_ESC"
git -C "$REPO_ESC" init -q
git -C "$REPO_ESC" config user.email "t@example.com"
git -C "$REPO_ESC" config user.name "T"
echo "init" > "$REPO_ESC/README.md"
git -C "$REPO_ESC" add README.md
git -C "$REPO_ESC" commit -q -m "init"
BASE_ESC="$(git -C "$REPO_ESC" rev-parse HEAD)"

# Commit só com .md e .txt
echo "doc" > "$REPO_ESC/guia.md"
echo "nota" > "$REPO_ESC/notas.txt"
git -C "$REPO_ESC" add guia.md notas.txt
git -C "$REPO_ESC" commit -q -m "so docs"

reset_capture
ORQ_CONFIG="$CFG_ESCOPO" "$REVISAR" --id esc-doc --dir "$REPO_ESC" --base "$BASE_ESC" --escopo doc >/dev/null
assert_contains "$(cat "$CAPTURE_DIR/args.txt")" "modelo-doc-neon" "--escopo doc seleciona papel revisor_doc"

reset_capture
ORQ_CONFIG="$CFG_ESCOPO" "$REVISAR" --id esc-tri --dir "$REPO_ESC" --base "$BASE_ESC" --escopo triagem >/dev/null
assert_contains "$(cat "$CAPTURE_DIR/args.txt")" "modelo-doc-neon" "--escopo triagem seleciona papel revisor_doc"

reset_capture
ORQ_CONFIG="$CFG_ESCOPO" "$REVISAR" --id esc-auto-doc --dir "$REPO_ESC" --base "$BASE_ESC" --escopo auto >/dev/null
assert_contains "$(cat "$CAPTURE_DIR/args.txt")" "modelo-doc-neon" "--escopo auto com só md/txt seleciona revisor_doc"

# Commit com código .sh
echo "#!/usr/bin/env bash" > "$REPO_ESC/app.sh"
git -C "$REPO_ESC" add app.sh
git -C "$REPO_ESC" commit -q -m "add sh"

reset_capture
ORQ_CONFIG="$CFG_ESCOPO" "$REVISAR" --id esc-auto-cod --dir "$REPO_ESC" --base "$BASE_ESC" --escopo auto >/dev/null
assert_contains "$(cat "$CAPTURE_DIR/args.txt")" "modelo-codigo-neon" "--escopo auto com .sh seleciona revisor"

# --escopo doc com --conta flash sem revisor_doc -> exit 64
set +e
ORQ_CONFIG="$CFG_ESCOPO" "$REVISAR" --id esc-flash --dir "$REPO_ESC" --base "$BASE_ESC" --escopo doc --conta flash 2>/dev/null
rc_no_role=$?
set -e
assert_eq "64" "$rc_no_role" "--conta flash sem papel revisor_doc retorna 64"

# 14. Validação de ID (exit 64)
for bad_id in "." ".." "a/b" "a b" "bad*id"; do
  set +e
  "$REVISAR" --id "$bad_id" --dir "$WORK_DIR" --base "$BASE_REF" 2>/dev/null
  rc_bad=$?
  set -e
  assert_eq "64" "$rc_bad" "ID inválido '$bad_id' retorna 64"
done

# 15. Template ausente -> exit 1
SEM_TPL_DIR="$TMP_TEST_DIR/sem_tpl"
mkdir -p "$SEM_TPL_DIR/scripts"
cp "$REVISAR" "$SEM_TPL_DIR/scripts/revisar.sh"
cp "$REPO_ROOT/.claude/skills/agy-orquestrador/scripts/contas.sh" "$SEM_TPL_DIR/scripts/contas.sh"
chmod +x "$SEM_TPL_DIR/scripts/revisar.sh" "$SEM_TPL_DIR/scripts/contas.sh"
set +e
"$SEM_TPL_DIR/scripts/revisar.sh" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" 2>/dev/null
rc_tpl=$?
set -e
assert_eq "1" "$rc_tpl" "template ausente retorna exit 1"

# 16. ORQ_DIR padrão de dentro de um worktree usa repo principal/.orq
reset_capture
WT_REV="$WORK_DIR/.orq/wt/rev_w1"
git -C "$WORK_DIR" worktree add -q -b agente/rev_w1 "$WT_REV" HEAD
export FAKE_SCENARIO_OUT="$SCENARIO_OUT"
export FAKE_SCENARIO_EXIT=0
set +e
out_wt="$(cd "$WT_REV" && env -u ORQ_DIR "$REVISAR" --id "$TASK_ID" --dir "$WT_REV" --base "$BASE_REF")"
rc_wt=$?
set -e
expected_main_orq="$(cd "$WORK_DIR" && pwd -P)/.orq"
assert_eq "0" "$rc_wt" "revisar dentro de worktree retorna 0"
assert_eq "$TASK_ID VEREDITO=PASS revisao=$expected_main_orq/revisoes/$TASK_ID.md" "$out_wt" "revisar dentro de worktree usa ORQ_DIR principal"
if [[ -f "$expected_main_orq/revisoes/$TASK_ID.md" && ! -e "$WT_REV/.orq" ]]; then
  PASS_COUNT=$((PASS_COUNT + 1))
else
  echo "FALHA: revisar dentro de worktree não deveria criar .orq no worktree" >&2
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

# 17. --conta flash usa HOME flash e modelo padrão gemini-4-neon-high
reset_capture
set +e
out_flash="$("$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" --conta flash)"
rc_flash=$?
set -e
assert_eq "0" "$rc_flash" "--conta flash retorna exit 0"
assert_eq "$TASK_ID VEREDITO=PASS revisao=$ORQ_DIR/revisoes/$TASK_ID.md" "$out_flash" "stdout com --conta flash"
assert_eq "$HOME_FLASH" "$(cat "$CAPTURE_DIR/home.txt")" "--conta flash usa HOME flash"
assert_contains "$(cat "$CAPTURE_DIR/args.txt")" "gemini-4-neon-high" "--conta flash usa modelo padrão gemini-4-neon-high"

# 18. --conta flash --modelo X usa HOME flash e modelo X (independente da ordem)
reset_capture
set +e
out_flash_mod="$("$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" --conta flash --modelo modelo-x-custom)"
rc_flash_mod=$?
set -e
assert_eq "0" "$rc_flash_mod" "--conta flash --modelo X retorna 0"
assert_eq "$HOME_FLASH" "$(cat "$CAPTURE_DIR/home.txt")" "--conta flash --modelo X usa HOME flash"
assert_contains "$(cat "$CAPTURE_DIR/args.txt")" "modelo-x-custom" "--conta flash --modelo X usa X"

reset_capture
set +e
out_mod_flash="$("$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" --modelo modelo-y-custom --conta flash)"
rc_mod_flash=$?
set -e
assert_eq "0" "$rc_mod_flash" "--modelo Y --conta flash retorna 0"
assert_eq "$HOME_FLASH" "$(cat "$CAPTURE_DIR/home.txt")" "--modelo Y --conta flash usa HOME flash"
assert_contains "$(cat "$CAPTURE_DIR/args.txt")" "modelo-y-custom" "--modelo Y --conta flash usa Y"

# 19. Conta inválida retorna exit 64
for bad_conta in "outra" "gemini3" ""; do
  set +e
  "$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" --conta "$bad_conta" 2>/dev/null
  rc_bad_conta=$?
  set -e
  assert_eq "64" "$rc_bad_conta" "conta inválida '$bad_conta' retorna 64"
done

set +e
"$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" --conta 2>/dev/null
rc_missing_conta=$?
set -e
assert_eq "64" "$rc_missing_conta" "--conta sem valor retorna 64"

# 20. Modo --lote
REPO_LOTE="$TMP_TEST_DIR/repo_lote"
ORQ_LOTE="$TMP_TEST_DIR/orq_lote"
mkdir -p "$REPO_LOTE" "$ORQ_LOTE/briefs" "$ORQ_LOTE/relatorios"
git -C "$REPO_LOTE" init -q
git -C "$REPO_LOTE" config user.email "lote@example.com"
git -C "$REPO_LOTE" config user.name "Lote"
echo "base" > "$REPO_LOTE/README.md"
git -C "$REPO_LOTE" add README.md
git -C "$REPO_LOTE" commit -q -m "base lote"
LOTE_BASE="$(git -C "$REPO_LOTE" rev-parse HEAD)"

# Branch agente/t-a (brief e relatório em .orq/)
git -C "$REPO_LOTE" checkout -q -b agente/t-a "$LOTE_BASE"
echo "func_a()" > "$REPO_LOTE/a.sh"
git -C "$REPO_LOTE" add a.sh
git -C "$REPO_LOTE" commit -q -m "implementa t-a"
echo "# Brief t-a" > "$ORQ_LOTE/briefs/t-a.md"
echo "# Relatório t-a" > "$ORQ_LOTE/relatorios/t-a.md"

# Branch agente/t-b (relatório legado commitado na própria branch)
git -C "$REPO_LOTE" checkout -q -b agente/t-b "$LOTE_BASE"
mkdir -p "$REPO_LOTE/docs/briefs" "$REPO_LOTE/docs/relatorios"
echo "# Brief legado t-b" > "$REPO_LOTE/docs/briefs/t-b.md"
echo "# Relatório legado t-b" > "$REPO_LOTE/docs/relatorios/t-b.md"
echo "func_b()" > "$REPO_LOTE/b.sh"
git -C "$REPO_LOTE" add b.sh docs/briefs/t-b.md docs/relatorios/t-b.md
git -C "$REPO_LOTE" commit -q -m "implementa t-b"

git -C "$REPO_LOTE" checkout -q master 2>/dev/null || git -C "$REPO_LOTE" checkout -q main 2>/dev/null || git -C "$REPO_LOTE" checkout -q "$LOTE_BASE"

# 20a. Lote PASS (2/2)
reset_capture
LOTE_PASS="$TMP_TEST_DIR/lote_pass.txt"
cat > "$LOTE_PASS" <<'EOF'
[t-a] ok
[t-b] ok
VEREDITO_TAREFA t-a: FAIL
VEREDITO_TAREFA t-a: PASS
VEREDITO_TAREFA t-b: PASS
VEREDITO: PASS
EOF
export FAKE_SCENARIO_OUT="$LOTE_PASS"
export FAKE_SCENARIO_EXIT=0

set +e
out_lote_pass="$(cd "$REPO_LOTE" && ORQ_DIR="$ORQ_LOTE" "$REVISAR" --lote leva-01 --base "$LOTE_BASE" --tarefas "t-a,t-b")"
rc_lote_pass=$?
set -e

assert_eq "0" "$rc_lote_pass" "--lote PASS retorna exit 0"
assert_eq "leva-01 VEREDITO=PASS aprovadas=2/2 revisao=$ORQ_LOTE/revisoes/lote-leva-01.md" "$out_lote_pass" "stdout --lote PASS"
assert_eq "1" "$(cat "$CAPTURE_DIR/call_count.txt")" "--lote chama agy 1 única vez"
assert_contains "$(cat "$CAPTURE_DIR/pwd.txt")" "/wt/_lote-leva-01" "--lote roda dentro do worktree _lote-leva-01"
assert_eq "0" "$([[ -e "$ORQ_LOTE/wt/_lote-leva-01" ]] && echo 1 || echo 0)" "worktree temporário _lote-leva-01 é removido após saída"
assert_contains "$(cat "$CAPTURE_DIR/args.txt")" "gemini-4-neon-high" "--lote usa papel revisor Neon"

lote_prompt="$(cat "$CAPTURE_DIR/prompt.txt")"
assert_contains "$lote_prompt" "# Brief t-a" "prompt lote inclui brief de .orq/briefs"
assert_contains "$lote_prompt" "# Relatório t-a" "prompt lote inclui relatório de .orq/relatorios"
assert_contains "$lote_prompt" "# Relatório legado t-b" "prompt lote inclui relatório legado da branch agente/t-b"
assert_contains "$lote_prompt" "func_a()" "prompt lote inclui diff de t-a"
assert_contains "$lote_prompt" "func_b()" "prompt lote inclui diff de t-b"

assert_eq "1" "$([[ -f "$ORQ_LOTE/revisoes/lote-leva-01.md" ]] && echo 1 || echo 0)" "grava lote-leva-01.md"
assert_eq "1" "$([[ -f "$ORQ_LOTE/revisoes/t-a.md" && -f "$ORQ_LOTE/revisoes/t-b.md" ]] && echo 1 || echo 0)" "grava revisoes/<ID>.md por tarefa"
assert_eq "leva-01" "$(jq -r '.leva_id' "$ORQ_LOTE/revisoes/lote-leva-01.json")" "JSON leva_id correto"
assert_eq "PASS" "$(jq -r '.veredito' "$ORQ_LOTE/revisoes/lote-leva-01.json")" "JSON veredito PASS"
assert_eq "PASS" "$(jq -r '.tarefas["t-a"]' "$ORQ_LOTE/revisoes/lote-leva-01.json")" "JSON última ocorrência de t-a vence (PASS)"
assert_eq "PASS" "$(jq -r '.tarefas["t-b"]' "$ORQ_LOTE/revisoes/lote-leva-01.json")" "JSON t-b PASS"

# 20b. Lote FAIL quando uma tarefa falha (mesmo se linha global dissesse PASS)
reset_capture
LOTE_FAIL="$TMP_TEST_DIR/lote_fail.txt"
cat > "$LOTE_FAIL" <<'EOF'
[t-b] falta tratamento de erro
VEREDITO_TAREFA t-a: PASS
VEREDITO_TAREFA t-b: FAIL
VEREDITO: PASS
EOF
export FAKE_SCENARIO_OUT="$LOTE_FAIL"
export FAKE_SCENARIO_EXIT=0

set +e
out_lote_fail="$(cd "$REPO_LOTE" && ORQ_DIR="$ORQ_LOTE" "$REVISAR" --lote leva-02 --base "$LOTE_BASE" --tarefas "t-a,t-b")"
rc_lote_fail=$?
set -e
assert_eq "1" "$rc_lote_fail" "--lote com tarefa FAIL retorna exit 1"
assert_eq "leva-02 VEREDITO=FAIL aprovadas=1/2 revisao=$ORQ_LOTE/revisoes/lote-leva-02.md" "$out_lote_fail" "stdout --lote FAIL"
assert_eq "FAIL" "$(jq -r '.veredito' "$ORQ_LOTE/revisoes/lote-leva-02.json")" "JSON veredito FAIL"
assert_eq "PASS" "$(jq -r '.tarefas["t-a"]' "$ORQ_LOTE/revisoes/lote-leva-02.json")" "JSON t-a PASS"
assert_eq "FAIL" "$(jq -r '.tarefas["t-b"]' "$ORQ_LOTE/revisoes/lote-leva-02.json")" "JSON t-b FAIL"
assert_eq "0" "$([[ -e "$ORQ_LOTE/wt/_lote-leva-02" ]] && echo 1 || echo 0)" "worktree _lote-leva-02 removido"

# 20c. Lote NENHUM quando falta veredito de tarefa -> exit 2 (zera aprovadas e marca todas NENHUM)
reset_capture
LOTE_MISS="$TMP_TEST_DIR/lote_miss.txt"
cat > "$LOTE_MISS" <<'EOF'
VEREDITO_TAREFA t-a: PASS
VEREDITO: PASS
EOF
export FAKE_SCENARIO_OUT="$LOTE_MISS"
export FAKE_SCENARIO_EXIT=0

set +e
out_lote_miss="$(cd "$REPO_LOTE" && ORQ_DIR="$ORQ_LOTE" "$REVISAR" --lote leva-03 --base "$LOTE_BASE" --tarefas "t-a,t-b" --sem-fallback)"
rc_lote_miss=$?
set -e
assert_eq "2" "$rc_lote_miss" "--lote com tarefa faltando retorna exit 2"
assert_eq "leva-03 VEREDITO=NENHUM aprovadas=0/2 revisao=$ORQ_LOTE/revisoes/lote-leva-03.md" "$out_lote_miss" "stdout --lote NENHUM zera aprovadas"
assert_eq "NENHUM" "$(jq -r '.veredito' "$ORQ_LOTE/revisoes/lote-leva-03.json")" "JSON veredito NENHUM"
assert_eq "NENHUM" "$(jq -r '.tarefas["t-a"]' "$ORQ_LOTE/revisoes/lote-leva-03.json")" "JSON t-a marcada como NENHUM quando lote é NENHUM"
assert_eq "NENHUM" "$(jq -r '.tarefas["t-b"]' "$ORQ_LOTE/revisoes/lote-leva-03.json")" "JSON tarefa ausente é NENHUM"

# 20d. Lote com fallback 429 -> flash PASS e --sem-fallback exit 3
reset_capture
export FAKE_SCRIPT_DIR="$FB_DIR"
# ajusta call_2 para emitir formato lote
LOTE_FB="$TMP_TEST_DIR/lote_fb"
mkdir -p "$LOTE_FB"
cp "$FB_DIR/call_1.out" "$LOTE_FB/call_1.out"
cp "$FB_DIR/call_1.rc" "$LOTE_FB/call_1.rc"
cat > "$LOTE_FB/call_2.out" <<'EOF'
VEREDITO_TAREFA t-a: PASS
VEREDITO_TAREFA t-b: PASS
VEREDITO: PASS
EOF
echo "0" > "$LOTE_FB/call_2.rc"
export FAKE_SCRIPT_DIR="$LOTE_FB"

set +e
out_lote_fb="$(cd "$REPO_LOTE" && ORQ_DIR="$ORQ_LOTE" "$REVISAR" --lote leva-04 --base "$LOTE_BASE" --tarefas "t-a,t-b")"
rc_lote_fb=$?
set -e
assert_eq "0" "$rc_lote_fb" "--lote com fallback 429->flash retorna exit 0"
assert_eq "2" "$(cat "$CAPTURE_DIR/call_count.txt")" "--lote fallback fez 2 chamadas"
assert_eq "0" "$([[ -e "$ORQ_LOTE/wt/_lote-leva-04" ]] && echo 1 || echo 0)" "worktree _lote-leva-04 removido"
rm -rf "$ORQ_LOTE/cotas"

reset_capture
export FAKE_SCENARIO_OUT="$SCENARIO_QUOTA"
export FAKE_SCENARIO_EXIT=1
set +e
out_lote_q="$(cd "$REPO_LOTE" && ORQ_DIR="$ORQ_LOTE" "$REVISAR" --lote leva-05 --base "$LOTE_BASE" --tarefas "t-a,t-b" --sem-fallback)"
rc_lote_q=$?
set -e
assert_eq "3" "$rc_lote_q" "--lote cota esgotada com --sem-fallback retorna exit 3"
assert_eq "leva-05 VEREDITO=NENHUM aprovadas=0/2 revisao=$ORQ_LOTE/revisoes/lote-leva-05.md" "$out_lote_q" "stdout --lote exit 3"
assert_eq "0" "$([[ -e "$ORQ_LOTE/wt/_lote-leva-05" ]] && echo 1 || echo 0)" "worktree _lote-leva-05 removido mesmo em exit 3"

# 20e. Lote com erro não-cota (agy_exit != 0) após emitir VEREDITO_TAREFA PASS -> zera aprovadas e marca tudo NENHUM
reset_capture
LOTE_CRASH="$TMP_TEST_DIR/lote_crash.txt"
cat > "$LOTE_CRASH" <<'EOF'
VEREDITO_TAREFA t-a: PASS
VEREDITO_TAREFA t-b: PASS
VEREDITO: PASS
Erro fatal interno apos stdout
EOF
export FAKE_SCENARIO_OUT="$LOTE_CRASH"
export FAKE_SCENARIO_EXIT=1
set +e
out_lote_crash="$(cd "$REPO_LOTE" && ORQ_DIR="$ORQ_LOTE" "$REVISAR" --lote leva-06 --base "$LOTE_BASE" --tarefas "t-a,t-b" --sem-fallback)"
rc_lote_crash=$?
set -e
assert_eq "2" "$rc_lote_crash" "--lote com agy_exit!=0 não-cota retorna exit 2"
assert_eq "leva-06 VEREDITO=NENHUM aprovadas=0/2 revisao=$ORQ_LOTE/revisoes/lote-leva-06.md" "$out_lote_crash" "--lote agy_exit!=0 zera aprovadas"
assert_eq "NENHUM" "$(jq -r '.veredito' "$ORQ_LOTE/revisoes/lote-leva-06.json")" "JSON veredito NENHUM em agy_exit!=0"
assert_eq "NENHUM" "$(jq -r '.tarefas["t-a"]' "$ORQ_LOTE/revisoes/lote-leva-06.json")" "JSON t-a NENHUM em agy_exit!=0"
assert_eq "NENHUM" "$(jq -r '.tarefas["t-b"]' "$ORQ_LOTE/revisoes/lote-leva-06.json")" "JSON t-b NENHUM em agy_exit!=0"
assert_not_contains "$(cat "$ORQ_LOTE/revisoes/t-a.md")" "VEREDITO: PASS" "revisoes/t-a.md não mantém PASS em agy_exit!=0"

# 21. --base relativa (HEAD~1 e HEAD^) em --lote não gera diff vazio no worktree destacado
REPO_REL="$TMP_TEST_DIR/repo_rel"
ORQ_REL="$TMP_TEST_DIR/orq_rel"
mkdir -p "$REPO_REL" "$ORQ_REL/briefs" "$ORQ_REL/relatorios"
git -C "$REPO_REL" init -q
git -C "$REPO_REL" config user.email "rel@example.com"
git -C "$REPO_REL" config user.name "Rel"
echo "root" > "$REPO_REL/README.md"
git -C "$REPO_REL" add README.md
git -C "$REPO_REL" commit -q -m "root"
ROOT_SHA="$(git -C "$REPO_REL" rev-parse HEAD)"

git -C "$REPO_REL" checkout -q -b agente/t-rel "$ROOT_SHA"
echo "rel_func() { echo ok; }" > "$REPO_REL/rel.sh"
git -C "$REPO_REL" add rel.sh
git -C "$REPO_REL" commit -q -m "impl t-rel"
echo "# Brief t-rel" > "$ORQ_REL/briefs/t-rel.md"
echo "# Relatório t-rel" > "$ORQ_REL/relatorios/t-rel.md"

git -C "$REPO_REL" checkout -q master 2>/dev/null || git -C "$REPO_REL" checkout -q main 2>/dev/null || git -C "$REPO_REL" checkout -q "$ROOT_SHA"
echo "extra main" > "$REPO_REL/main_extra.txt"
git -C "$REPO_REL" add main_extra.txt
git -C "$REPO_REL" commit -q -m "main avanca"

LOTE_REL_PASS="$TMP_TEST_DIR/lote_rel_pass.txt"
cat > "$LOTE_REL_PASS" <<'EOF'
VEREDITO_TAREFA t-rel: PASS
VEREDITO: PASS
EOF
export FAKE_SCENARIO_OUT="$LOTE_REL_PASS"
export FAKE_SCENARIO_EXIT=0

for rel_ref in "HEAD~1" "HEAD^"; do
  reset_capture
  set +e
  out_rel="$(cd "$REPO_REL" && ORQ_DIR="$ORQ_REL" "$REVISAR" --lote leva-rel --base "$rel_ref" --tarefas t-rel)"
  rc_rel=$?
  set -e
  assert_eq "0" "$rc_rel" "--lote com --base $rel_ref retorna exit 0"
  assert_eq "leva-rel VEREDITO=PASS aprovadas=1/1 revisao=$ORQ_REL/revisoes/lote-leva-rel.md" "$out_rel" "stdout --base $rel_ref"
  rel_prompt="$(cat "$CAPTURE_DIR/prompt.txt")"
  assert_contains "$rel_prompt" "rel_func()" "--base $rel_ref inclui diff da branch t-rel"
  assert_not_contains "$rel_prompt" "(diff vazio" "--base $rel_ref não gera diff vazio"
  assert_not_contains "$rel_prompt" "main_extra.txt" "--base $rel_ref não inclui commit posterior da main"
done

# 22. Parser AGY_ERROR JSON sem newline final
reset_capture
rm -rf "$ORQ_DIR/cotas"
SCENARIO_NO_NL="$TMP_TEST_DIR/out_no_nl.txt"
printf '%s' 'AGY_ERROR: {"error_code":429,"retryable":true,"message":"quota exceeded. Resets in 15s"}' > "$SCENARIO_NO_NL"
export FAKE_SCENARIO_OUT="$SCENARIO_NO_NL"
export FAKE_SCENARIO_EXIT=1
set +e
out_nonl="$("$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" --sem-fallback)"
rc_nonl=$?
set -e
assert_eq "3" "$rc_nonl" "AGY_ERROR JSON sem \\n final detecta 429 e retorna exit 3"
assert_eq "true" "$(jq -r 'has("bloqueada_ate") and (.bloqueada_ate | length > 0)' "$ORQ_DIR/cotas/gemini4.json")" "AGY_ERROR sem \\n final grava bloqueada_ate"
rm -rf "$ORQ_DIR/cotas"

# 23. Erro de contas.sh listar é propagado (não engolido pela process substitution)
CFG_EMPTY_CONTAS="$TMP_TEST_DIR/cfg_empty_contas.json"
printf '%s\n' '{"contas":{}}' > "$CFG_EMPTY_CONTAS"
set +e
err_empty_contas="$(ORQ_CONFIG="$CFG_EMPTY_CONTAS" "$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" 2>&1)"
rc_empty_contas=$?
set -e
assert_eq "64" "$rc_empty_contas" "ORQ_CONFIG com .contas vazio propaga exit 64 de contas.sh listar"
assert_not_contains "$err_empty_contas" "nenhuma conta configurada" "não mascara erro de contas.sh listar com mensagem genérica"

MOCK_SK="$TMP_TEST_DIR/mock_sk"
mkdir -p "$MOCK_SK/scripts" "$MOCK_SK/templates"
cp "$REVISAR" "$MOCK_SK/scripts/revisar.sh"
cp "$REPO_ROOT/.claude/skills/agy-orquestrador/templates/revisao.md" "$MOCK_SK/templates/revisao.md"
cat > "$MOCK_SK/scripts/contas.sh" <<'EOF'
#!/usr/bin/env bash
if [[ "${1:-}" == "listar" ]]; then
  echo "Erro simulado contas.sh listar" >&2
  exit 42
fi
exit 0
EOF
chmod +x "$MOCK_SK/scripts/revisar.sh" "$MOCK_SK/scripts/contas.sh"
set +e
"$MOCK_SK/scripts/revisar.sh" --id "$TASK_ID" --dir "$WORK_DIR" --base "$BASE_REF" 2>/dev/null
rc_listar_prop=$?
set -e
assert_eq "42" "$rc_listar_prop" "erro arbitrário (exit 42) de contas.sh listar é propagado"

# 24. --base começando com '-' é rejeitado com exit 64 (individual e lote)
PWN_FILE="$TMP_TEST_DIR/pwn_flag"
for bad_base in "-n" "--output=$PWN_FILE" "-"; do
  set +e
  "$REVISAR" --id "$TASK_ID" --dir "$WORK_DIR" --base "$bad_base" 2>/dev/null
  rc_bad_b_ind=$?
  set -e
  assert_eq "64" "$rc_bad_b_ind" "modo individual rejeita --base '$bad_base' com exit 64"

  set +e
  (cd "$REPO_LOTE" && ORQ_DIR="$ORQ_LOTE" "$REVISAR" --lote leva-bad --base "$bad_base" --tarefas "t-a" 2>/dev/null)
  rc_bad_b_lote=$?
  set -e
  assert_eq "64" "$rc_bad_b_lote" "modo --lote rejeita --base '$bad_base' com exit 64"
done
assert_eq "0" "$([[ -e "$PWN_FILE" ]] && echo 1 || echo 0)" "--base malicioso não cria arquivo via git"

# 25. Prioridade de leitura de relatórios em ler_doc_tarefa_lote:
#     $ORQ_RELATORIOS_DIR/<ID>.md -> agente/<ID>:docs/relatorios/<ID>.md -> $MAIN_ROOT/docs/relatorios/<ID>.md
REPO_PRIO="$TMP_TEST_DIR/repo_prio"
ORQ_PRIO="$TMP_TEST_DIR/orq_prio"
mkdir -p "$REPO_PRIO/docs/relatorios" "$REPO_PRIO/docs/briefs" "$ORQ_PRIO/briefs" "$ORQ_PRIO/relatorios"
git -C "$REPO_PRIO" init -q
git -C "$REPO_PRIO" config user.email "prio@example.com"
git -C "$REPO_PRIO" config user.name "Prio"
echo "base" > "$REPO_PRIO/README.md"
echo "# Relatório STALE NO MAIN t-orq" > "$REPO_PRIO/docs/relatorios/t-orq.md"
echo "# Relatório STALE NO MAIN t-branch" > "$REPO_PRIO/docs/relatorios/t-branch.md"
echo "# Relatório FALLBACK NO MAIN t-main" > "$REPO_PRIO/docs/relatorios/t-main.md"
git -C "$REPO_PRIO" add README.md docs/relatorios
git -C "$REPO_PRIO" commit -q -m "base prio"
PRIO_BASE="$(git -C "$REPO_PRIO" rev-parse HEAD)"

# t-orq: tem em ORQ_RELATORIOS_DIR, na branch e no MAIN_ROOT -> vence ORQ_RELATORIOS_DIR
git -C "$REPO_PRIO" checkout -q -b agente/t-orq "$PRIO_BASE"
echo "# Relatório DA BRANCH t-orq" > "$REPO_PRIO/docs/relatorios/t-orq.md"
echo "c1" > "$REPO_PRIO/f1.txt"
git -C "$REPO_PRIO" add docs/relatorios/t-orq.md f1.txt
git -C "$REPO_PRIO" commit -q -m "t-orq"
echo "# Relatório DE ORQ_RELATORIOS_DIR t-orq" > "$ORQ_PRIO/relatorios/t-orq.md"

# t-branch: tem na branch e no MAIN_ROOT (sem ORQ_RELATORIOS_DIR) -> vence agente/t-branch
git -C "$REPO_PRIO" checkout -q -b agente/t-branch "$PRIO_BASE"
echo "# Relatório DA BRANCH t-branch" > "$REPO_PRIO/docs/relatorios/t-branch.md"
echo "c2" > "$REPO_PRIO/f2.txt"
git -C "$REPO_PRIO" add docs/relatorios/t-branch.md f2.txt
git -C "$REPO_PRIO" commit -q -m "t-branch"

# t-main: tem apenas no MAIN_ROOT -> fallback para MAIN_ROOT
git -C "$REPO_PRIO" checkout -q -b agente/t-main "$PRIO_BASE"
echo "c3" > "$REPO_PRIO/f3.txt"
git -C "$REPO_PRIO" add f3.txt
git -C "$REPO_PRIO" commit -q -m "t-main"

git -C "$REPO_PRIO" checkout -q master 2>/dev/null || git -C "$REPO_PRIO" checkout -q main 2>/dev/null || git -C "$REPO_PRIO" checkout -q "$PRIO_BASE"

reset_capture
LOTE_PRIO_PASS="$TMP_TEST_DIR/lote_prio_pass.txt"
cat > "$LOTE_PRIO_PASS" <<'EOF'
VEREDITO_TAREFA t-orq: PASS
VEREDITO_TAREFA t-branch: PASS
VEREDITO_TAREFA t-main: PASS
VEREDITO: PASS
EOF
export FAKE_SCENARIO_OUT="$LOTE_PRIO_PASS"
export FAKE_SCENARIO_EXIT=0

set +e
out_prio="$(cd "$REPO_PRIO" && ORQ_DIR="$ORQ_PRIO" "$REVISAR" --lote leva-prio --base "$PRIO_BASE" --tarefas "t-orq,t-branch,t-main")"
rc_prio=$?
set -e
assert_eq "0" "$rc_prio" "--lote prioridade de relatórios retorna exit 0"
rel_sections="$(awk '/^#### Relatório$/{f=1} /^#### Commits/{f=0} f' "$CAPTURE_DIR/prompt.txt")"
assert_contains "$rel_sections" "# Relatório DE ORQ_RELATORIOS_DIR t-orq" "prioridade 1: ORQ_RELATORIOS_DIR"
assert_not_contains "$rel_sections" "# Relatório DA BRANCH t-orq" "ORQ_RELATORIOS_DIR vence branch"
assert_contains "$rel_sections" "# Relatório DA BRANCH t-branch" "prioridade 2: agente/<ID>:docs/relatorios/<ID>.md"
assert_not_contains "$rel_sections" "# Relatório STALE NO MAIN t-branch" "agente/<ID> vence MAIN_ROOT"
assert_contains "$rel_sections" "# Relatório FALLBACK NO MAIN t-main" "prioridade 3: fallback MAIN_ROOT/docs/relatorios/<ID>.md"

echo "test_revisar: $PASS_COUNT passou, $FAIL_COUNT falhou"
[[ $FAIL_COUNT -eq 0 ]]
