#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DESPACHAR_SH="$(cd "$SCRIPT_DIR/../scripts" && pwd)/despachar.sh"

TMP_ROOT="$(mktemp -d)"
trap 'rm -rf "$TMP_ROOT"' EXIT

FAKE_AGY="$TMP_ROOT/fake-agy"
HOME_G4="$TMP_ROOT/home-gemini4"
HOME_FL="$TMP_ROOT/home-flash"
WORK_DIR="$TMP_ROOT/work"
ORQ_TEST="$TMP_ROOT/orq"
BRIEF_FILE="$TMP_ROOT/brief.md"

mkdir -p "$HOME_G4" "$HOME_FL" "$WORK_DIR"

cat >"$BRIEF_FILE" <<'EOF'
Implemente a tarefa X.
Preserve "aspas" e $VAR literalmente.
EOF

cat >"$FAKE_AGY" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

if [[ -n "${FAKE_CAPTURE:-}" ]]; then
  {
    printf 'PWD=%s\n' "$PWD"
    printf 'HOME=%s\n' "$HOME"
    printf 'ARGC=%d\n' "$#"
    i=0
    for a in "$@"; do
      printf 'ARG[%d]=%s\n' "$i" "$a"
      i=$((i + 1))
    done
  } > "${FAKE_CAPTURE}"
fi

if [[ -n "${FAKE_CAPTURE_LIST:-}" ]]; then
  printf '%s\n' "$HOME" >> "${FAKE_CAPTURE_LIST}"
fi

case "${FAKE_CASE:-ok}" in
  ok)
    echo "Resposta normal do agy"
    echo "aviso em stderr" >&2
    exit 0
    ;;
  cota)
    echo "Error 429: RESOURCE_EXHAUSTED for quota" >&2
    exit 1
    ;;
  cota_agy_json)
    echo 'AGY_ERROR: {"error_code": 429, "retryable": true, "message": "Third-party quota reached. Resets in 4h49m"}' >&2
    exit 1
    ;;
  cota_agy_json_meta_antes)
    echo '[2026-11-26T12:00:00Z] {meta} AGY_ERROR: {"error_code": 429, "retryable": true, "message": "Third-party quota reached. Resets in 10m"}' >&2
    exit 1
    ;;
  cota_json_30m_sem_prefix)
    echo '{"error_code": 429, "retryable": false, "message": "Quota exceeded. Resets in 30m"}' >&2
    exit 1
    ;;
  cota_msg_sem_429)
    echo 'AGY_ERROR: {"error_code": 503, "retryable": true, "message": "RESOURCE_EXHAUSTED temporarily. Resets in 45s"}' >&2
    exit 1
    ;;
  erro_linha_429)
    echo "Erro no teste: linha 429 falhou ao validar entrada" >&2
    exit 1
    ;;
  erro_agy_json_500)
    echo 'AGY_ERROR: {"error_code": 500, "retryable": false, "message": "Internal failure at line 429"}' >&2
    exit 1
    ;;
  g4_cota_flash_ok)
    if [[ "$HOME" == "${HOME_G4_EXPECTED:-}" ]]; then
      echo 'AGY_ERROR: {"error_code": 429, "retryable": true, "message": "Third-party quota reached. Resets in 4h49m"}' >&2
      exit 1
    fi
    echo "Sucesso na conta fallback"
    exit 0
    ;;
  sem_login)
    echo "Please sign in with Google OAuth" >&2
    exit 1
    ;;
  erro)
    echo "Segmentation or unknown failure" >&2
    exit 2
    ;;
  ok_com_palavras)
    echo "Error 429 quota RESOURCE_EXHAUSTED Please sign in"
    exit 0
    ;;
  cota_e_login)
    echo "Error 429: quota exceeded" >&2
    echo "Please sign in to continue" >&2
    exit 1
    ;;
  travado)
    # Processo silencioso que simula agente travado (com filho para testar SIGTERM em grupo)
    sleep 30
    exit 0
    ;;
  ativo_por_log)
    # Escreve no log periodicamente dentro do idle-timeout=2, mantendo-se vivo por ~2.2s
    sleep 1
    echo "progresso 1"
    sleep 1
    echo "progresso 2"
    exit 0
    ;;
  ativo_por_arquivo)
    # Nao escreve no log, mas altera arquivo no worktree antes de estourar idle-timeout=2
    sleep 1
    touch "$PWD/atividade.txt"
    sleep 1
    echo "concluido apos tocar arquivo"
    exit 0
    ;;
esac
EOF
chmod +x "$FAKE_AGY"

export AGY_BIN="$FAKE_AGY"
export AGY_HOME_GEMINI4="$HOME_G4"
export AGY_HOME_FLASH="$HOME_FL"
export ORQ_DIR="$ORQ_TEST"
export HOME_G4_EXPECTED="$HOME_G4"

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

# 1. -h / --help -> exit 0
rc=0
out="$("$DESPACHAR_SH" --help)" || rc=$?
assert_eq "help exit" "0" "$rc"
if grep -q "Uso:" <<<"$out"; then
  pass=$((pass + 1))
else
  printf 'FALHOU [help texto]: %s\n' "$out" >&2
  fail=$((fail + 1))
fi

# 2. Erro de uso -> exit 64 (inclui modelos claude-*/gpt-* e --idle-timeout invalido)
rc=0
"$DESPACHAR_SH" --conta invalida --modelo gemini-4-hydrogen-low --dir "$WORK_DIR" --brief "$BRIEF_FILE" --id x >/dev/null 2>&1 || rc=$?
assert_eq "conta invalida exit 64" "64" "$rc"

rc=0
"$DESPACHAR_SH" --conta flash >/dev/null 2>&1 || rc=$?
assert_eq "args faltando exit 64" "64" "$rc"

for bad_model in "claude-sonnet-4" "claude-opus-5-5-high" "gpt-5" "gpt-4o"; do
  rc=0
  "$DESPACHAR_SH" --conta flash --modelo "$bad_model" --dir "$WORK_DIR" --brief "$BRIEF_FILE" --id x-mod >/dev/null 2>&1 || rc=$?
  assert_eq "modelo proibido '$bad_model' exit 64" "64" "$rc"
done

rc=0
"$DESPACHAR_SH" --conta flash --modelo gemini-4-hydrogen-low --dir "$WORK_DIR" --brief "$BRIEF_FILE" --id x-idle --idle-timeout abc >/dev/null 2>&1 || rc=$?
assert_eq "idle-timeout invalido exit 64" "64" "$rc"

# 3. Sucesso (conta flash) + validacao de args, HOME, cwd, JSON, log e stdout de 1 linha
export FAKE_CAPTURE="$TMP_ROOT/capture-ok.txt"
rc=0
out="$(FAKE_CASE=ok "$DESPACHAR_SH" \
  --conta flash \
  --modelo gemini-4-hydrogen-low \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-ok \
  --timeout 15m)" || rc=$?

assert_eq "ok exit" "0" "$rc"
assert_eq "ok stdout linhas" "1" "$(printf '%s\n' "$out" | wc -l | tr -d ' ')"
assert_eq "ok stdout formato" \
  "t-ok exit=0 cota_esgotada=false sem_login=false travado=false conta=flash log=${ORQ_TEST}/logs/t-ok.log" \
  "$out"

if grep -q "Resposta normal do agy" "${ORQ_TEST}/logs/t-ok.log" && \
   grep -q "aviso em stderr" "${ORQ_TEST}/logs/t-ok.log"; then
  pass=$((pass + 1))
else
  printf 'FALHOU [log conteudo]\n' >&2
  fail=$((fail + 1))
fi

status_ok="${ORQ_TEST}/status/t-ok.json"
if jq . "$status_ok" >/dev/null 2>&1; then
  pass=$((pass + 1))
else
  printf 'FALHOU [jq invalido]: %s\n' "$status_ok" >&2
  fail=$((fail + 1))
fi
assert_eq "json id" "t-ok" "$(jq -r '.id' "$status_ok")"
assert_eq "json conta" "flash" "$(jq -r '.conta' "$status_ok")"
assert_eq "json contas_tentadas" '["flash"]' "$(jq -c '.contas_tentadas' "$status_ok")"
assert_eq "json modelo" "gemini-4-hydrogen-low" "$(jq -r '.modelo' "$status_ok")"
assert_eq "json dir" "$WORK_DIR" "$(jq -r '.dir' "$status_ok")"
assert_eq "json exit" "0" "$(jq -r '.exit' "$status_ok")"
assert_eq "json cota" "false" "$(jq -r '.cota_esgotada' "$status_ok")"
assert_eq "json sem_login" "false" "$(jq -r '.sem_login' "$status_ok")"
assert_eq "json travado" "false" "$(jq -r '.travado' "$status_ok")"
assert_eq "json error_code" "null" "$(jq -r '.error_code' "$status_ok")"
assert_eq "json retryable" "null" "$(jq -r '.retryable' "$status_ok")"
assert_eq "json reset_segundos" "null" "$(jq -r '.reset_segundos' "$status_ok")"
assert_eq "json log" "${ORQ_TEST}/logs/t-ok.log" "$(jq -r '.log' "$status_ok")"
if jq -e '(.inicio | length > 0) and (.fim | length > 0)' "$status_ok" >/dev/null; then
  pass=$((pass + 1))
else
  printf 'FALHOU [inicio/fim vazios]\n' >&2
  fail=$((fail + 1))
fi

expected_capture=$(cat <<EOF
PWD=${WORK_DIR}
HOME=${HOME_FL}
ARGC=8
ARG[0]=--model
ARG[1]=gemini-4-hydrogen-low
ARG[2]=--dangerously-skip-permissions
ARG[3]=--output-format
ARG[4]=text
ARG[5]=--print-timeout
ARG[6]=15m
EOF
)
actual_header="$(head -n 10 "$FAKE_CAPTURE")"
assert_eq "fake agy env e flags" "$expected_capture" "$actual_header"

expected_p="ARG[7]=-p=$(< "$BRIEF_FILE")"
actual_p="$(tail -n +11 "$FAKE_CAPTURE")"
assert_eq "fake agy -p=brief" "$expected_p" "$actual_p"

# 4. Cota esgotada com --sem-fallback (conta gemini4) -> exit 3
export FAKE_CAPTURE="$TMP_ROOT/capture-cota.txt"
rc=0
out="$(FAKE_CASE=cota "$DESPACHAR_SH" \
  --conta gemini4 \
  --modelo gemini-4-neon-high \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-cota \
  --sem-fallback)" || rc=$?
assert_eq "cota exit 3" "3" "$rc"
assert_eq "cota stdout" \
  "t-cota exit=1 cota_esgotada=true sem_login=false travado=false conta=gemini4 log=${ORQ_TEST}/logs/t-cota.log" \
  "$out"
assert_eq "cota HOME gemini4" "HOME=${HOME_G4}" "$(sed -n '2p' "$FAKE_CAPTURE")"
assert_eq "cota timeout padrao" "ARG[6]=45m" "$(sed -n '10p' "$FAKE_CAPTURE")"
assert_eq "cota json bool" "true" "$(jq -r '.cota_esgotada' "${ORQ_TEST}/status/t-cota.json")"

# 5. Sem login ("Please sign in") -> exit 4
export FAKE_CAPTURE="$TMP_ROOT/capture-login.txt"
rc=0
out="$(FAKE_CASE=sem_login "$DESPACHAR_SH" \
  --conta flash \
  --modelo gemini-4-hydrogen-low \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-login)" || rc=$?
assert_eq "sem_login exit 4" "4" "$rc"
assert_eq "sem_login stdout" \
  "t-login exit=1 cota_esgotada=false sem_login=true travado=false conta=flash log=${ORQ_TEST}/logs/t-login.log" \
  "$out"
assert_eq "sem_login json bool" "true" "$(jq -r '.sem_login' "${ORQ_TEST}/status/t-login.json")"

# 6. Erro generico -> exit 1
export FAKE_CAPTURE="$TMP_ROOT/capture-erro.txt"
rc=0
out="$(FAKE_CASE=erro "$DESPACHAR_SH" \
  --conta gemini4 \
  --modelo gemini-4-hydrogen-low \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-erro)" || rc=$?
assert_eq "erro exit 1" "1" "$rc"
assert_eq "erro stdout" \
  "t-erro exit=2 cota_esgotada=false sem_login=false travado=false conta=gemini4 log=${ORQ_TEST}/logs/t-erro.log" \
  "$out"
assert_eq "erro json exit" "2" "$(jq -r '.exit' "${ORQ_TEST}/status/t-erro.json")"

# 7. agy exit 0 com texto de cota/login -> cota_esgotada=false sem_login=false, exit 0
export FAKE_CAPTURE="$TMP_ROOT/capture-ok-words.txt"
rc=0
out="$(FAKE_CASE=ok_com_palavras "$DESPACHAR_SH" \
  --conta flash \
  --modelo gemini-4-hydrogen-low \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-ok-palavras)" || rc=$?
assert_eq "ok_com_palavras exit 0" "0" "$rc"
assert_eq "ok_com_palavras stdout" \
  "t-ok-palavras exit=0 cota_esgotada=false sem_login=false travado=false conta=flash log=${ORQ_TEST}/logs/t-ok-palavras.log" \
  "$out"
assert_eq "ok_com_palavras json cota" "false" "$(jq -r '.cota_esgotada' "${ORQ_TEST}/status/t-ok-palavras.json")"
assert_eq "ok_com_palavras json login" "false" "$(jq -r '.sem_login' "${ORQ_TEST}/status/t-ok-palavras.json")"

# 8. agy != 0 com cota e sem_login -> vence cota (exit 3)
export FAKE_CAPTURE="$TMP_ROOT/capture-both.txt"
rc=0
out="$(FAKE_CASE=cota_e_login "$DESPACHAR_SH" \
  --conta gemini4 \
  --modelo gemini-4-hydrogen-low \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-both \
  --sem-fallback)" || rc=$?
assert_eq "cota_e_login exit 3" "3" "$rc"
assert_eq "cota_e_login json cota=true" "true" "$(jq -r '.cota_esgotada' "${ORQ_TEST}/status/t-both.json")"
assert_eq "cota_e_login json login=true" "true" "$(jq -r '.sem_login' "${ORQ_TEST}/status/t-both.json")"
if [[ "$out" == "t-both exit=1 cota_esgotada=true sem_login=true travado=false conta=gemini4 "* ]]; then
  pass=$((pass + 1))
else
  printf 'FALHOU [cota_e_login stdout]: obtido=%q\n' "$out" >&2
  fail=$((fail + 1))
fi

# 9. Falha do jq ainda imprime linha de resumo
BAD_JQ_DIR="$TMP_ROOT/bad_jq"
mkdir -p "$BAD_JQ_DIR"
cat >"$BAD_JQ_DIR/jq" <<'EOF'
#!/usr/bin/env bash
echo "jq falhou simulado" >&2
exit 1
EOF
chmod +x "$BAD_JQ_DIR/jq"

export FAKE_CAPTURE="$TMP_ROOT/capture-jqfail.txt"
rc=0
out="$(PATH="$BAD_JQ_DIR:$PATH" FAKE_CASE=ok "$DESPACHAR_SH" \
  --conta flash \
  --modelo gemini-4-hydrogen-low \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-jqfail 2>/dev/null)" || rc=$?
assert_eq "jqfail exit 0" "0" "$rc"
assert_eq "jqfail stdout resumo" \
  "t-jqfail exit=0 cota_esgotada=false sem_login=false travado=false conta=flash log=${ORQ_TEST}/logs/t-jqfail.log" \
  "$out"

# 10. Validacao de ID (exit 64)
for bad_id in "." ".." "a/b" "a b" "bad*id"; do
  rc=0
  "$DESPACHAR_SH" --conta flash --modelo gemini-4-hydrogen-low --dir "$WORK_DIR" --brief "$BRIEF_FILE" --id "$bad_id" >/dev/null 2>&1 || rc=$?
  assert_eq "id invalido '$bad_id' exit 64" "64" "$rc"
done

export FAKE_CAPTURE="$TMP_ROOT/capture-valid-id.txt"
rc=0
out="$(FAKE_CASE=ok "$DESPACHAR_SH" \
  --conta flash \
  --modelo gemini-4-hydrogen-low \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id "t1.v2_beta-3")" || rc=$?
assert_eq "id valido com ponto/traco/sublinhado exit 0" "0" "$rc"

# 11. ORQ_DIR padrao de dentro de um worktree usa repo principal/.orq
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

export FAKE_CAPTURE="$TMP_ROOT/capture-wt.txt"
rc=0
out="$(cd "$WT_SUB" && env -u ORQ_DIR FAKE_CASE=ok "$DESPACHAR_SH" \
  --conta flash \
  --modelo gemini-4-hydrogen-low \
  --dir "$WT_SUB" \
  --brief "$BRIEF_FILE" \
  --id t-wt)" || rc=$?
assert_eq "despachar em worktree exit 0" "0" "$rc"
expected_main_orq="$(cd "$REPO_WT" && pwd -P)/.orq"
assert_eq "despachar em worktree usa ORQ_DIR principal" \
  "t-wt exit=0 cota_esgotada=false sem_login=false travado=false conta=flash log=${expected_main_orq}/logs/t-wt.log" \
  "$out"
if [[ -f "${expected_main_orq}/status/t-wt.json" && ! -e "${WT_SUB}/.orq" ]]; then
  pass=$((pass + 1))
else
  printf 'FALHOU [ORQ_DIR dentro de worktree]\n' >&2
  fail=$((fail + 1))
fi

# 12. AGY_ERROR JSON com error_code: 429 e "Resets in 4h49m" -> reset_segundos=17340 e bloqueada_ate
rm -rf "${ORQ_TEST}/cotas"
rc=0
out="$(FAKE_CASE=cota_agy_json "$DESPACHAR_SH" \
  --conta gemini4 \
  --modelo gemini-4-hydrogen-medium \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-agy-json \
  --sem-fallback)" || rc=$?
assert_eq "agy_json exit 3" "3" "$rc"
assert_eq "agy_json error_code" "429" "$(jq -r '.error_code' "${ORQ_TEST}/status/t-agy-json.json")"
assert_eq "agy_json retryable" "true" "$(jq -r '.retryable' "${ORQ_TEST}/status/t-agy-json.json")"
assert_eq "agy_json reset_segundos" "17340" "$(jq -r '.reset_segundos' "${ORQ_TEST}/status/t-agy-json.json")"
assert_eq "agy_json cota_esgotada" "true" "$(jq -r '.cota_esgotada' "${ORQ_TEST}/status/t-agy-json.json")"
if [[ -f "${ORQ_TEST}/cotas/gemini4.json" ]] && jq -e '.bloqueada_ate | length > 0' "${ORQ_TEST}/cotas/gemini4.json" >/dev/null; then
  pass=$((pass + 1))
else
  printf 'FALHOU [bloqueada_ate nao gravado em cotas/gemini4.json]\n' >&2
  fail=$((fail + 1))
fi

# 13. JSON com error_code sem prefixo AGY_ERROR + "Resets in 30m" -> reset_segundos=1800
rm -rf "${ORQ_TEST}/cotas"
rc=0
out="$(FAKE_CASE=cota_json_30m_sem_prefix "$DESPACHAR_SH" \
  --conta flash \
  --modelo gemini-4-hydrogen-medium \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-json-30m \
  --sem-fallback)" || rc=$?
assert_eq "json_30m exit 3" "3" "$rc"
assert_eq "json_30m retryable false" "false" "$(jq -r '.retryable' "${ORQ_TEST}/status/t-json-30m.json")"
assert_eq "json_30m reset_segundos 1800" "1800" "$(jq -r '.reset_segundos' "${ORQ_TEST}/status/t-json-30m.json")"

# 14. Nao-falso-positivo para "linha 429 falhou" sem AGY_ERROR e para AGY_ERROR 500 mencionando 429
rm -rf "${ORQ_TEST}/cotas"
rc=0
out="$(FAKE_CASE=erro_linha_429 "$DESPACHAR_SH" \
  --conta gemini4 \
  --modelo gemini-4-hydrogen-medium \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-nao-fp)" || rc=$?
assert_eq "linha 429 falhou exit 1" "1" "$rc"
assert_eq "linha 429 falhou cota=false" "false" "$(jq -r '.cota_esgotada' "${ORQ_TEST}/status/t-nao-fp.json")"

rc=0
out="$(FAKE_CASE=erro_agy_json_500 "$DESPACHAR_SH" \
  --conta gemini4 \
  --modelo gemini-4-hydrogen-medium \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-json-500)" || rc=$?
assert_eq "json 500 exit 1" "1" "$rc"
assert_eq "json 500 cota=false" "false" "$(jq -r '.cota_esgotada' "${ORQ_TEST}/status/t-json-500.json")"
assert_eq "json 500 error_code=500" "500" "$(jq -r '.error_code' "${ORQ_TEST}/status/t-json-500.json")"

# 15. Fallback automatico gemini4 -> flash em cota esgotada
rm -rf "${ORQ_TEST}/cotas"
CAPTURE_FB="$TMP_ROOT/capture-fb-list.txt"
: >"$CAPTURE_FB"
rc=0
out="$(FAKE_CAPTURE_LIST="$CAPTURE_FB" FAKE_CASE=g4_cota_flash_ok "$DESPACHAR_SH" \
  --conta gemini4 \
  --modelo gemini-4-hydrogen-medium \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-fallback)" || rc=$?
assert_eq "fallback exit 0" "0" "$rc"
assert_eq "fallback stdout" \
  "t-fallback exit=0 cota_esgotada=false sem_login=false travado=false conta=flash log=${ORQ_TEST}/logs/t-fallback.log" \
  "$out"
assert_eq "fallback contas_tentadas" '["gemini4","flash"]' "$(jq -c '.contas_tentadas' "${ORQ_TEST}/status/t-fallback.json")"
assert_eq "fallback conta final" "flash" "$(jq -r '.conta' "${ORQ_TEST}/status/t-fallback.json")"
assert_eq "fallback ordem HOMES" $'HOME_1='"${HOME_G4}"$'\nHOME_2='"${HOME_FL}" "$(awk '{printf "HOME_%d=%s\n", NR, $0}' "$CAPTURE_FB")"
if [[ -f "${ORQ_TEST}/cotas/gemini4.json" ]] && jq -e '.bloqueada_ate | length > 0' "${ORQ_TEST}/cotas/gemini4.json" >/dev/null; then
  pass=$((pass + 1))
else
  printf 'FALHOU [fallback gravou bloqueada_ate para gemini4]\n' >&2
  fail=$((fail + 1))
fi

# 16. --sem-fallback impede redespacho para flash mesmo com cota esgotada em gemini4
rm -rf "${ORQ_TEST}/cotas"
CAPTURE_SF="$TMP_ROOT/capture-sem-fb-list.txt"
: >"$CAPTURE_SF"
rc=0
out="$(FAKE_CAPTURE_LIST="$CAPTURE_SF" FAKE_CASE=g4_cota_flash_ok "$DESPACHAR_SH" \
  --conta gemini4 \
  --modelo gemini-4-hydrogen-medium \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-sem-fb \
  --sem-fallback)" || rc=$?
assert_eq "sem-fallback exit 3" "3" "$rc"
assert_eq "sem-fallback contas_tentadas" '["gemini4"]' "$(jq -c '.contas_tentadas' "${ORQ_TEST}/status/t-sem-fb.json")"
assert_eq "sem-fallback 1 tentativa" "1" "$(wc -l < "$CAPTURE_SF" | tr -d ' ')"

# 17. --conta auto escolhe primeira conta sem bloqueada_ate futuro (pula gemini4 bloqueada, vai direto para flash)
mkdir -p "${ORQ_TEST}/cotas"
futuro="$(date -d '+1 hour' -Iseconds)"
jq -n --arg b "$futuro" '{bloqueada_ate: $b}' > "${ORQ_TEST}/cotas/gemini4.json"
rm -f "${ORQ_TEST}/cotas/flash.json"

CAPTURE_AUTO="$TMP_ROOT/capture-auto-list.txt"
: >"$CAPTURE_AUTO"
rc=0
out="$(FAKE_CAPTURE_LIST="$CAPTURE_AUTO" FAKE_CASE=g4_cota_flash_ok "$DESPACHAR_SH" \
  --conta auto \
  --modelo gemini-4-hydrogen-medium \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-auto)" || rc=$?
assert_eq "auto exit 0" "0" "$rc"
assert_eq "auto escolheu flash direto" '["flash"]' "$(jq -c '.contas_tentadas' "${ORQ_TEST}/status/t-auto.json")"
assert_eq "auto conta final" "flash" "$(jq -r '.conta' "${ORQ_TEST}/status/t-auto.json")"
assert_eq "auto 1 tentativa" "1" "$(wc -l < "$CAPTURE_AUTO" | tr -d ' ')"

# 18. --conta auto quando todas estao bloqueadas -> exit 3 sem chamar agy
jq -n --arg b "$futuro" '{bloqueada_ate: $b}' > "${ORQ_TEST}/cotas/flash.json"
CAPTURE_ALL_BLQ="$TMP_ROOT/capture-all-blq.txt"
: >"$CAPTURE_ALL_BLQ"
rc=0
out="$(FAKE_CAPTURE_LIST="$CAPTURE_ALL_BLQ" FAKE_CASE=ok "$DESPACHAR_SH" \
  --conta auto \
  --modelo gemini-4-hydrogen-medium \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-auto-blq)" || rc=$?
assert_eq "auto todas bloqueadas exit 3" "3" "$rc"
assert_eq "auto todas bloqueadas cota=true" "true" "$(jq -r '.cota_esgotada' "${ORQ_TEST}/status/t-auto-blq.json")"
assert_eq "auto todas bloqueadas contas_tentadas=[]" "[]" "$(jq -c '.contas_tentadas' "${ORQ_TEST}/status/t-auto-blq.json")"
assert_eq "auto todas bloqueadas nao chamou agy" "0" "$(wc -l < "$CAPTURE_ALL_BLQ" | tr -d ' ')"
rm -rf "${ORQ_TEST}/cotas"

# 19. Watchdog: agente travado encerrado em ~2s com ORQ_WATCHDOG_INTERVAL=1 e --idle-timeout 2
t0="$(date +%s)"
rc=0
out="$(ORQ_WATCHDOG_INTERVAL=1 FAKE_CASE=travado "$DESPACHAR_SH" \
  --conta flash \
  --modelo gemini-4-hydrogen-low \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-travado \
  --idle-timeout 2)" || rc=$?
t1="$(date +%s)"
dur_travado=$(( t1 - t0 ))
assert_eq "travado exit 5" "5" "$rc"
assert_eq "travado json bool" "true" "$(jq -r '.travado' "${ORQ_TEST}/status/t-travado.json")"
if [[ "$out" == "t-travado exit="*" cota_esgotada=false sem_login=false travado=true conta=flash log=${ORQ_TEST}/logs/t-travado.log" ]]; then
  pass=$((pass + 1))
else
  printf 'FALHOU [travado stdout]: obtido=%q\n' "$out" >&2
  fail=$((fail + 1))
fi
if (( dur_travado >= 2 && dur_travado <= 6 )); then
  pass=$((pass + 1))
else
  printf 'FALHOU [travado duracao]: esperado 2..6s, obtido=%ss\n' "$dur_travado" >&2
  fail=$((fail + 1))
fi

# 20. Watchdog: agente ativo via crescimento de log e alteracao de arquivo em D nao e morto
rc=0
out="$(ORQ_WATCHDOG_INTERVAL=1 FAKE_CASE=ativo_por_log "$DESPACHAR_SH" \
  --conta flash \
  --modelo gemini-4-hydrogen-low \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-ativo-log \
  --idle-timeout 2)" || rc=$?
assert_eq "ativo_por_log exit 0" "0" "$rc"
assert_eq "ativo_por_log travado=false" "false" "$(jq -r '.travado' "${ORQ_TEST}/status/t-ativo-log.json")"

rc=0
out="$(ORQ_WATCHDOG_INTERVAL=1 FAKE_CASE=ativo_por_arquivo "$DESPACHAR_SH" \
  --conta flash \
  --modelo gemini-4-hydrogen-low \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-ativo-arq \
  --idle-timeout 2)" || rc=$?
assert_eq "ativo_por_arquivo exit 0" "0" "$rc"
assert_eq "ativo_por_arquivo travado=false" "false" "$(jq -r '.travado' "${ORQ_TEST}/status/t-ativo-arq.json")"

# 21. Encerramento rapido do processo com watchdog ativo (corrida TOCTOU em proc_vivo)
rapido_ok=true
for i in $(seq 1 15); do
  rm -rf "${ORQ_TEST}/cotas"
  rc=0
  out="$(ORQ_WATCHDOG_INTERVAL=1 FAKE_CASE=g4_cota_flash_ok "$DESPACHAR_SH" \
    --conta gemini4 \
    --modelo gemini-4-hydrogen-low \
    --dir "$WORK_DIR" \
    --brief "$BRIEF_FILE" \
    --id "t-rapido-${i}" \
    --idle-timeout 2)" || rc=$?
  if [[ "$rc" -ne 0 ]] || \
     [[ ! -f "${ORQ_TEST}/status/t-rapido-${i}.json" ]] || \
     [[ "$out" != "t-rapido-${i} exit=0 cota_esgotada=false sem_login=false travado=false conta=flash log=${ORQ_TEST}/logs/t-rapido-${i}.log" ]]; then
    rapido_ok=false
    printf 'FALHOU [encerramento rapido iter %d]: rc=%s out=%q\n' "$i" "$rc" "$out" >&2
    break
  fi
done
if [[ "$rapido_ok" == true ]]; then
  pass=$((pass + 1))
else
  fail=$((fail + 1))
fi

# 22. Propagacao de exit 64 de contas.sh listar com --conta auto (ORQ_CONFIG invalido)
CFG_CLAUDE="$TMP_ROOT/cfg-claude.json"
cat >"$CFG_CLAUDE" <<EOF
{
  "contas": {
    "gemini4": {
      "home": "${HOME_G4}",
      "modelos": {
        "construtor": "claude-sonnet-4"
      }
    }
  }
}
EOF
rc=0
ORQ_CONFIG="$CFG_CLAUDE" FAKE_CASE=ok "$DESPACHAR_SH" \
  --conta auto \
  --modelo gemini-4-hydrogen-low \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-cfg-claude >/dev/null 2>&1 || rc=$?
assert_eq "ORQ_CONFIG modelo claude com --conta auto exit 64" "64" "$rc"

CFG_CONTAS_VAZIO="$TMP_ROOT/cfg-contas-vazio.json"
printf '{"contas": {}}\n' >"$CFG_CONTAS_VAZIO"
rc=0
ORQ_CONFIG="$CFG_CONTAS_VAZIO" FAKE_CASE=ok "$DESPACHAR_SH" \
  --conta auto \
  --modelo gemini-4-hydrogen-low \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-cfg-vazio >/dev/null 2>&1 || rc=$?
assert_eq "ORQ_CONFIG .contas vazio com --conta auto exit 64" "64" "$rc"

# 23. --idle-timeout e ORQ_IDLE_TIMEOUT com zero a esquerda (sem crash octal)
for idle_arg in "08" "09s" "08m" "010"; do
  rc=0
  out="$(FAKE_CASE=ok "$DESPACHAR_SH" \
    --conta flash \
    --modelo gemini-4-hydrogen-low \
    --dir "$WORK_DIR" \
    --brief "$BRIEF_FILE" \
    --id "t-idle-${idle_arg}" \
    --idle-timeout "$idle_arg")" || rc=$?
  assert_eq "idle-timeout '$idle_arg' exit 0" "0" "$rc"
  assert_eq "idle-timeout '$idle_arg' travado=false" "false" "$(jq -r '.travado' "${ORQ_TEST}/status/t-idle-${idle_arg}.json")"
done

rc=0
out="$(ORQ_IDLE_TIMEOUT=09 FAKE_CASE=ok "$DESPACHAR_SH" \
  --conta flash \
  --modelo gemini-4-hydrogen-low \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-idle-env-09)" || rc=$?
assert_eq "ORQ_IDLE_TIMEOUT=09 exit 0" "0" "$rc"

# 24. AGY_ERROR com '{' antes do marcador AGY_ERROR
rm -rf "${ORQ_TEST}/cotas"
rc=0
out="$(FAKE_CASE=cota_agy_json_meta_antes "$DESPACHAR_SH" \
  --conta gemini4 \
  --modelo gemini-4-hydrogen-medium \
  --dir "$WORK_DIR" \
  --brief "$BRIEF_FILE" \
  --id t-agy-meta-antes \
  --sem-fallback)" || rc=$?
assert_eq "agy_json_meta_antes exit 3" "3" "$rc"
assert_eq "agy_json_meta_antes cota=true" "true" "$(jq -r '.cota_esgotada' "${ORQ_TEST}/status/t-agy-meta-antes.json")"
assert_eq "agy_json_meta_antes error_code=429" "429" "$(jq -r '.error_code' "${ORQ_TEST}/status/t-agy-meta-antes.json")"
assert_eq "agy_json_meta_antes retryable=true" "true" "$(jq -r '.retryable' "${ORQ_TEST}/status/t-agy-meta-antes.json")"
assert_eq "agy_json_meta_antes reset_segundos=600" "600" "$(jq -r '.reset_segundos' "${ORQ_TEST}/status/t-agy-meta-antes.json")"

printf 'test_despachar: %d passou, %d falhou\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
