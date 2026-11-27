#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../../.." && pwd)"
LOGIN="$REPO_ROOT/.claude/skills/agy-orquestrador/scripts/login.sh"

TMP_TEST_DIR="$(mktemp -d)"
TMUX_TEST_TMPDIR="$TMP_TEST_DIR/tmux_tmp"
mkdir -p "$TMUX_TEST_TMPDIR"
chmod 700 "$TMUX_TEST_TMPDIR"
export TMPDIR="$TMP_TEST_DIR"
export TMUX_TMPDIR="$TMUX_TEST_TMPDIR"
unset TMUX || true

cleanup() {
  tmux kill-server 2>/dev/null || true
  rm -rf "$TMP_TEST_DIR"
}
trap cleanup EXIT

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
    echo "FALHA: $msg (encontrou texto proibido '$needle')" >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
}

HOME_G4="$TMP_TEST_DIR/home_g4"
HOME_FL="$TMP_TEST_DIR/home_flash"
HOME_C="$TMP_TEST_DIR/home_conta"
HOME_C3="$TMP_TEST_DIR/home_conta3"
HOME_U1="$TMP_TEST_DIR/home_user_dot_1"
HOME_U_1="$TMP_TEST_DIR/home_user_under_1"
ORQ_TEST_DIR="$TMP_TEST_DIR/orq"
mkdir -p "$HOME_G4" "$HOME_FL" "$HOME_C" "$HOME_C3" "$HOME_U1" "$HOME_U_1" "$ORQ_TEST_DIR"

export AGY_HOME_GEMINI4="$HOME_G4"
export AGY_HOME_FLASH="$HOME_FL"
export ORQ_DIR="$ORQ_TEST_DIR"
export AGY_BIN="$TMP_TEST_DIR/agy_nao_existe"
unset ORQ_CONFIG || true

# 1. --help e -h -> exit 0
set +e
help_out="$("$LOGIN" --help 2>&1)"
help_rc=$?
"$LOGIN" -h >/dev/null 2>&1
h_rc=$?
"$LOGIN" verificar --help >/dev/null 2>&1
vh_rc=$?
set -e
assert_eq "0" "$help_rc" "--help retorna 0"
assert_eq "0" "$h_rc" "-h retorna 0"
assert_eq "0" "$vh_rc" "verificar --help retorna 0"
assert_contains "$help_out" "login.sh" "--help menciona login.sh"
assert_contains "$help_out" "verificar" "--help documenta verificar"
assert_contains "$help_out" "SSH_CONNECTION" "--help documenta SSH_CONNECTION"
assert_contains "$help_out" "SSH_TTY" "--help documenta SSH_TTY"
assert_contains "$help_out" "navegador" "--help explica motivo (evitar abrir navegador)"

# 2. Conta inválida e erros de uso -> exit 64
set +e
"$LOGIN" iniciar conta_invalida 2>/dev/null
rc_inv1=$?
"$LOGIN" codigo outra_conta abc123 2>/dev/null
rc_inv2=$?
"$LOGIN" 2>/dev/null
rc_noarg=$?
"$LOGIN" subcomando_errado 2>/dev/null
rc_sub=$?
"$LOGIN" verificar gemini4 2>/dev/null
rc_ver_sem_home=$?
"$LOGIN" verificar conta_invalida --home-teste "$TMP_TEST_DIR/ht" 2>/dev/null
rc_ver_conta_inv=$?
"$LOGIN" verificar gemini4 --home-teste "$TMP_TEST_DIR/ht" --codigo "" 2>/dev/null
rc_ver_cod_vazio=$?
ORQ_LOGIN_TIMEOUT=abc "$LOGIN" iniciar gemini4 2>/dev/null
rc_bad_to=$?
set -e
assert_eq "64" "$rc_inv1" "iniciar com conta inválida retorna 64"
assert_eq "64" "$rc_inv2" "codigo com conta inválida retorna 64"
assert_eq "64" "$rc_noarg" "sem argumentos retorna 64"
assert_eq "64" "$rc_sub" "subcomando inválido retorna 64"
assert_eq "64" "$rc_ver_sem_home" "verificar sem --home-teste retorna 64"
assert_eq "64" "$rc_ver_conta_inv" "verificar com conta inválida retorna 64"
assert_eq "64" "$rc_ver_cod_vazio" "verificar com --codigo vazio retorna 64"
assert_eq "64" "$rc_bad_to" "ORQ_LOGIN_TIMEOUT inválido retorna 64"

# 3. Extração de URL (1 linha e quebrada em 4 linhas com espaços nas bordas)
# shellcheck source=../scripts/login.sh
source "$LOGIN"

TELA_1_LINHA=$'Your browser should open automatically. If not:\n   https://accounts.google.com/o/oauth2/v2/auth?client_id=123456&redirect_uri=http%3A%2F%2Flocalhost%3A9999&state=linha_unica_01   \npaste the authorization code below:'
assert_eq "https://accounts.google.com/o/oauth2/v2/auth?client_id=123456&redirect_uri=http%3A%2F%2Flocalhost%3A9999&state=linha_unica_01" "$(extrair_url "$TELA_1_LINHA")" "extrair_url extrai URL de 1 linha"

TELA_4_LINHAS=$'Select login method:\n> 1. Google OAuth\n\nYour browser should open automatically. If not:\n   https://accounts.google.com/o/oauth2/v2/auth?client_id=764086051850-6qr4   \n   p6gpi6hn506pt8ejuq83di341hur.apps.googleusercontent.com&redirect_uri=   \n   http%3A%2F%2Flocalhost%3A45123%2Foauth2callback&response_type=code&sc   \n   ope=openid%20email&access_type=offline&state=estado_ABC-123_xyz   \n\npaste the authorization code below:\n> '
URL_ESPERADA='https://accounts.google.com/o/oauth2/v2/auth?client_id=764086051850-6qr4p6gpi6hn506pt8ejuq83di341hur.apps.googleusercontent.com&redirect_uri=http%3A%2F%2Flocalhost%3A45123%2Foauth2callback&response_type=code&scope=openid%20email&access_type=offline&state=estado_ABC-123_xyz'
assert_eq "$URL_ESPERADA" "$(extrair_url "$TELA_4_LINHAS")" "extrair_url junta 4 linhas com espaços nas bordas exatamente"

TELA_SEM_LINHA_BRANCA=$'Your browser should open automatically. If not:\n  https://accounts.google.com/o/oauth2/v2/auth?a=1\n  &b=2&c=3\n  &d=4\n  &state=tok999  \npaste the authorization code below'
assert_eq "https://accounts.google.com/o/oauth2/v2/auth?a=1&b=2&c=3&d=4&state=tok999" "$(printf '%s\n' "$TELA_SEM_LINHA_BRANCA" | extrair_url)" "extrair_url via stdin para antes do texto de prompt"

set +e
extrair_url $'  https://accounts.google.com/o/oauth2/v2/auth?client_id=123  \n' >/dev/null
rc_incompleta=$?
set -e
assert_eq "1" "$rc_incompleta" "URL sem state= retorna erro"

# 4. Cria fake-agy interativo e ORQ_CONFIG com 3 contas (testando N contas configuráveis)
FAKE_AGY="$TMP_TEST_DIR/fake-agy"
FAKE_STATE_DIR="$TMP_TEST_DIR/fake_state"
mkdir -p "$FAKE_STATE_DIR"

LONG_OAUTH_URL="https://accounts.google.com/o/oauth2/v2/auth?client_id=764086051850-6qr4p6gpi6hn506pt8ejuq83di341hur.apps.googleusercontent.com&redirect_uri=http%3A%2F%2Flocalhost%3A45123%2Foauth2callback&response_type=code&scope=openid%20email%20profile%20https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fcloud-platform&access_type=offline&state=estado_e2e_longo_500cols_OK"

cat >"$FAKE_AGY" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

TOKEN_FILE="$HOME/.gemini/antigravity-cli/antigravity-oauth-token"

if [[ "${1:-}" == "models" ]]; then
  if [[ -s "$TOKEN_FILE" ]]; then
    echo "gemini-4-hydrogen-low"
    exit 0
  fi
  echo "Please sign in first" >&2
  exit 1
fi

if [[ "${FAKE_AGY_HANG:-0}" == "1" ]]; then
  echo "Starting agy..."
  sleep 20
  exit 0
fi

{
  printf 'PWD=%s\n' "$PWD"
  printf 'PWD_ENTRIES=%s\n' "$(ls -A "$PWD" | wc -l | tr -d ' ')"
  printf 'SSH_CONNECTION=%s\n' "${SSH_CONNECTION:-}"
  printf 'SSH_TTY=%s\n' "${SSH_TTY:-}"
} > "${FAKE_STATE_DIR}/env.txt"

echo "Do you trust the contents of this folder?"
echo "Press Enter to trust folder"
IFS= read -r _

echo "Select theme / Appearance:"
echo "> 1. Dark (default)"
IFS= read -r _

echo "Terms of Service:"
echo "Press Enter to accept terms"
IFS= read -r _

echo "Select login method:"
echo "> 1. Google OAuth"
echo "  2. Gemini API Key"
IFS= read -r _

if [[ "${FAKE_IGNORE_FIRST_ENTER:-0}" == "1" ]]; then
  echo "Select login method:"
  echo "> 1. Google OAuth"
  IFS= read -r _
fi

echo "Your browser should open automatically. If not:"
echo "  ${FAKE_OAUTH_URL}"
echo "paste the authorization code below:"
printf '> '
IFS= read -r got_code
printf '%s\n' "$got_code" > "${FAKE_STATE_DIR}/received_code.txt"

post_enters=0
printf '%s\n' "$post_enters" > "${FAKE_STATE_DIR}/post_enters.txt"

if [[ "${FAKE_POST_MODAL:-0}" == "1" ]]; then
  echo "Accept post-login workspace terms?"
  if IFS= read -r _; then
    post_enters=$((post_enters + 1))
    printf '%s\n' "$post_enters" > "${FAKE_STATE_DIR}/post_enters.txt"
  fi
  if [[ -n "${FAKE_POST_DELAY:-}" ]]; then
    sleep "$FAKE_POST_DELAY"
  fi
fi

mkdir -p "$(dirname "$TOKEN_FILE")"
printf 'FAKE_TOKEN_SECRET_NAO_VAZAR\n' > "$TOKEN_FILE"
echo "Authentication successful!"

if [[ "${FAKE_STAY_ALIVE:-1}" == "1" ]]; then
  : > "${FAKE_STATE_DIR}/stayed_alive"
  for _ in $(seq 1 120); do
    if IFS= read -r -t 0.5 _; then
      post_enters=$((post_enters + 1))
      printf '%s\n' "$post_enters" > "${FAKE_STATE_DIR}/post_enters.txt"
    fi
  done
  : > "${FAKE_STATE_DIR}/exited_on_own"
else
  sleep 0.2
fi
EOF
chmod +x "$FAKE_AGY"

CFG_3="$TMP_TEST_DIR/config.json"
cat >"$CFG_3" <<EOF
{
  "contas": {
    "gemini4": { "home": "$HOME_G4", "modelos": { "smoke": "gemini-4-hydrogen-low" } },
    "flash":   { "home": "$HOME_FL", "modelos": { "smoke": "gemini-4-hydrogen-low" } },
    "conta":   { "home": "$HOME_C", "modelos": { "smoke": "gemini-4-hydrogen-low" } },
    "conta3":  { "home": "$HOME_C3", "modelos": { "smoke": "gemini-4-hydrogen-low" } },
    "user.1":  { "home": "$HOME_U1", "modelos": { "smoke": "gemini-4-hydrogen-low" } },
    "user_1":  { "home": "$HOME_U_1", "modelos": { "smoke": "gemini-4-hydrogen-low" } }
  }
}
EOF

export AGY_BIN="$FAKE_AGY"
export ORQ_CONFIG="$CFG_3"
export FAKE_STATE_DIR
export FAKE_OAUTH_URL="$LONG_OAUTH_URL"
export ORQ_LOGIN_TIMEOUT=10

# 5. Fluxo completo E2E com tmux real em conta customizada (conta3) e fake-agy persistente:
#    Trust folder -> Select theme -> Terms -> Select login method -> URL -> codigo -> token
: > "$FAKE_STATE_DIR/received_code.txt"
rm -f "$FAKE_STATE_DIR/stayed_alive" "$FAKE_STATE_DIR/exited_on_own"
set +e
url_e2e="$("$LOGIN" iniciar conta3)"
rc_ini=$?
set -e
assert_eq "0" "$rc_ini" "E2E iniciar conta3 retorna 0"
assert_eq "$LONG_OAUTH_URL" "$url_e2e" "E2E iniciar extrai URL longa inteira sem quebra"

# Verifica largura 500 do tmux, diretório vazio e SSH_CONNECTION/SSH_TTY falsos
pane_w="$(tmux display-message -p -t "=agy-login-conta3:" '#{window_width}')"
assert_eq "500" "$pane_w" "sessão tmux iniciada com largura 500"
env_dump="$(cat "$FAKE_STATE_DIR/env.txt")"
assert_contains "$env_dump" "PWD_ENTRIES=0" "tmux iniciou em diretório temporário vazio"
assert_contains "$env_dump" "SSH_CONNECTION=1.2.3.4" "tmux recebeu SSH_CONNECTION falso"
assert_contains "$env_dump" "SSH_TTY=/dev/pts/0" "tmux recebeu SSH_TTY falso"

# Token ainda não existe antes de codigo
assert_eq "0" "$([[ -s "$HOME_C3/.gemini/antigravity-cli/antigravity-oauth-token" ]] && echo 1 || echo 0)" "token ainda não existe antes de codigo"

t0="$(date +%s)"
set +e
cod_out="$("$LOGIN" codigo conta3 "4/0A_e2e+code=123")"
rc_cod=$?
set -e
t1="$(date +%s)"
dur=$((t1 - t0))

assert_eq "0" "$rc_cod" "E2E codigo conta3 retorna 0"
assert_eq "conta3 OK" "$cod_out" "E2E codigo propaga stdout de contas.sh check"
assert_eq "4/0A_e2e+code=123" "$(cat "$FAKE_STATE_DIR/received_code.txt")" "fake-agy recebeu código literal exato"
assert_eq "1" "$([[ -s "$HOME_C3/.gemini/antigravity-cli/antigravity-oauth-token" ]] && echo 1 || echo 0)" "token gravado no HOME da conta3"
assert_eq "1" "$([[ -f "$FAKE_STATE_DIR/stayed_alive" && ! -f "$FAKE_STATE_DIR/exited_on_own" ]] && echo 1 || echo 0)" "fake-agy persistente foi encerrado pelo token + estado NONE"
assert_eq "1" "$([[ $dur -lt 6 ]] && echo 1 || echo 0)" "codigo encerrou rápido sem espera cega (dur=${dur}s)"

set +e
tmux has-session -t "=agy-login-conta3" 2>/dev/null
rc_sess=$?
set -e
assert_eq "1" "$rc_sess" "sessão tmux encerrada após codigo"

log_c3="$ORQ_TEST_DIR/logs/login-conta3.log"
assert_eq "1" "$([[ -f "$log_c3" ]] && echo 1 || echo 0)" "log de login gravado em ORQ_DIR/logs/login-conta3.log"
log_c3_txt="$(cat "$log_c3")"
assert_not_contains "$log_c3_txt" "FAKE_TOKEN_SECRET_NAO_VAZAR" "log nunca contém conteúdo do token OAuth"

# 6. Reenvio de Enter no 'Select login method' (quando primeira tecla é ignorada) em tmux real
tmux kill-server 2>/dev/null || true
set +e
url_retry="$(FAKE_IGNORE_FIRST_ENTER=1 "$LOGIN" iniciar flash)"
rc_retry=$?
set -e
assert_eq "0" "$rc_retry" "iniciar com reenvio de Enter retorna 0 em tmux real"
assert_eq "$LONG_OAUTH_URL" "$url_retry" "iniciar extrai URL após reenviar Enter"
tmux kill-session -t "=agy-login-flash" 2>/dev/null || true

# 7. codigo sem sessão tmux ativa retorna 1
set +e
"$LOGIN" codigo flash "cod_sem_sessao" >/dev/null 2>&1
rc_sem_sess=$?
set -e
assert_eq "1" "$rc_sem_sess" "codigo sem sessão tmux ativa retorna 1"

# 8. Proteção de --home-teste contra HOME real de qualquer conta (exit 64) + symlink via pwd -P
LINK_TO_G4="$TMP_TEST_DIR/symlink_g4"
ln -s "$HOME_G4" "$LINK_TO_G4"

set +e
"$LOGIN" verificar conta3 --home-teste "$HOME_C3" >/dev/null 2>&1
rc_prot_c3=$?
"$LOGIN" verificar conta3 --home-teste "$HOME_FL/" >/dev/null 2>&1
rc_prot_fl=$?
"$LOGIN" verificar conta3 --home-teste "$LINK_TO_G4" >/dev/null 2>&1
rc_prot_sym=$?
set -e
assert_eq "64" "$rc_prot_c3" "verificar recusa --home-teste igual ao HOME da própria conta (64)"
assert_eq "64" "$rc_prot_fl" "verificar recusa --home-teste igual ao HOME de outra conta com / (64)"
assert_eq "64" "$rc_prot_sym" "verificar recusa --home-teste symlink apontando para HOME real (64)"

# 9. verificar --home-teste --codigo com tela modal pós-OAuth e fake-agy persistente em tmux real
tmux kill-server 2>/dev/null || true
HOME_TESTE_ISO="$TMP_TEST_DIR/home_teste_isolado"
rm -rf "$HOME_G4/.gemini" "$FAKE_STATE_DIR/stayed_alive" "$FAKE_STATE_DIR/exited_on_own"
: > "$FAKE_STATE_DIR/post_enters.txt"
t0_ver="$(date +%s)"
set +e
ver_out="$(FAKE_POST_MODAL=1 FAKE_POST_DELAY=0.35 ORQ_LOGIN_TIMEOUT=6 "$LOGIN" verificar gemini4 --home-teste "$HOME_TESTE_ISO" --codigo "4/0A_verif_modal")"
rc_ver=$?
set -e
t1_ver="$(date +%s)"
dur_ver=$((t1_ver - t0_ver))
post_enters_ver="$(cat "$FAKE_STATE_DIR/post_enters.txt")"

assert_eq "0" "$rc_ver" "verificar com --home-teste e --codigo retorna 0"
assert_contains "$ver_out" "$LONG_OAUTH_URL" "verificar imprime URL OAuth"
assert_contains "$ver_out" "gemini4 OK" "verificar imprime resultado do check no home-teste"
assert_eq "1" "$([[ -s "$HOME_TESTE_ISO/.gemini/antigravity-cli/antigravity-oauth-token" ]] && echo 1 || echo 0)" "token gravado dentro de --home-teste"
assert_eq "0" "$([[ -e "$HOME_G4/.gemini" ]] && echo 1 || echo 0)" "HOME real de gemini4 não foi tocado por verificar"
assert_eq "1" "$([[ -f "$FAKE_STATE_DIR/stayed_alive" && ! -f "$FAKE_STATE_DIR/exited_on_own" ]] && echo 1 || echo 0)" "verificar encerrou fake-agy persistente ao atingir estado NONE com token"
assert_eq "1" "$([[ $dur_ver -lt 5 ]] && echo 1 || echo 0)" "verificar com modal pós-OAuth saiu rápido sem bater timeout (dur=${dur_ver}s)"
assert_eq "1" "$post_enters_ver" "modal pós-OAuth recebeu exatamente 1 Enter sem metralhar"

# 10. Regressão #1 direto em avancar_estado_tela + cmd_codigo: nameref de saída + modal pós-OAuth persistente
u_linha_corte=0
u_sent_at=0
u_linhas_base=()
u_ultimo_estado=""
u_ticks_mesmo=0
u_estado=""
avancar_estado_tela "sess_inexistente_unit" $'Accept post-login workspace terms?' \
  u_linha_corte u_sent_at u_linhas_base u_ultimo_estado u_ticks_mesmo 4 u_estado
assert_eq "TERMS" "$u_estado" "avancar_estado_tela retorna TERMS via nameref"
assert_eq "TERMS" "$u_ultimo_estado" "avancar_estado_tela preserva ultimo_estado fora de subshell"
assert_eq "1" "$u_sent_at" "avancar_estado_tela preserva sent_at fora de subshell"
avancar_estado_tela "sess_inexistente_unit" $'Accept post-login workspace terms?\nAuthentication successful!' \
  u_linha_corte u_sent_at u_linhas_base u_ultimo_estado u_ticks_mesmo 4 u_estado
assert_eq "NONE" "$u_estado" "avancar_estado_tela avança corte e retorna NONE via nameref"
assert_eq "1" "$u_linha_corte" "avancar_estado_tela atualiza linha_corte para 1"

tmux kill-server 2>/dev/null || true
rm -rf "$HOME_FL/.gemini" "$FAKE_STATE_DIR/stayed_alive" "$FAKE_STATE_DIR/exited_on_own"
: > "$FAKE_STATE_DIR/post_enters.txt"
set +e
url_pmodal="$(FAKE_POST_MODAL=1 FAKE_POST_DELAY=0.35 ORQ_LOGIN_TIMEOUT=6 "$LOGIN" iniciar flash)"
rc_pmodal_ini=$?
set -e
assert_eq "0" "$rc_pmodal_ini" "iniciar flash com modal pós-OAuth retorna 0"
t0_pm="$(date +%s)"
set +e
pm_out="$(ORQ_LOGIN_TIMEOUT=6 "$LOGIN" codigo flash "4/0A_post_modal_persistente")"
rc_pmodal_cod=$?
set -e
t1_pm="$(date +%s)"
dur_pm=$((t1_pm - t0_pm))
post_enters_pm="$(cat "$FAKE_STATE_DIR/post_enters.txt")"
assert_eq "0" "$rc_pmodal_cod" "codigo com fake-agy persistente + modal pós-OAuth retorna 0"
assert_eq "flash OK" "$pm_out" "codigo com modal pós-OAuth propaga flash OK"
assert_eq "1" "$([[ -s "$HOME_FL/.gemini/antigravity-cli/antigravity-oauth-token" ]] && echo 1 || echo 0)" "token gravado após modal pós-OAuth"
assert_eq "1" "$([[ -f "$FAKE_STATE_DIR/stayed_alive" && ! -f "$FAKE_STATE_DIR/exited_on_own" ]] && echo 1 || echo 0)" "codigo matou fake-agy persistente após estado NONE + token"
assert_eq "1" "$post_enters_pm" "cmd_codigo enviou exatamente 1 Enter para o modal pós-OAuth"
assert_eq "1" "$([[ $dur_pm -lt 5 ]] && echo 1 || echo 0)" "cmd_codigo encerrou rápido com fake-agy persistente (dur=${dur_pm}s)"

# 11. Conta com ponto (user.1) sem colisão com user_1 em iniciar e codigo
tmux kill-server 2>/dev/null || true
rm -rf "$HOME_U1/.gemini" "$HOME_U_1/.gemini"
set +e
url_u1="$("$LOGIN" iniciar user.1)"
rc_u1_ini=$?
url_u_1="$("$LOGIN" iniciar user_1)"
rc_u_1_ini=$?
set -e
assert_eq "0" "$rc_u1_ini" "iniciar conta user.1 (com ponto) retorna 0"
assert_eq "$LONG_OAUTH_URL" "$url_u1" "iniciar user.1 extrai URL completa"
assert_eq "0" "$rc_u_1_ini" "iniciar conta user_1 simultânea retorna 0 sem colidir com user.1"
sess_u1="$(sessao_tmux "user.1")"
sess_u_1="$(sessao_tmux "user_1")"
assert_eq "1" "$([[ "$sess_u1" != "$sess_u_1" ]] && echo 1 || echo 0)" "sessões tmux de user.1 e user_1 são distintas"
set +e
tmux has-session -t "=${sess_u1}" 2>/dev/null
rc_has_u1=$?
tmux has-session -t "=${sess_u_1}" 2>/dev/null
rc_has_u_1=$?
set -e
assert_eq "0" "$rc_has_u1" "sessão sanitizada de user.1 existe no tmux"
assert_eq "0" "$rc_has_u_1" "sessão de user_1 existe no tmux"

set +e
cod_u1_out="$("$LOGIN" codigo user.1 "4/0A_user_dot_1")"
rc_u1_cod=$?
cod_u_1_out="$("$LOGIN" codigo user_1 "4/0A_user_under_1")"
rc_u_1_cod=$?
set -e
assert_eq "0" "$rc_u1_cod" "codigo conta user.1 retorna 0"
assert_eq "user.1 OK" "$cod_u1_out" "codigo conta user.1 propaga user.1 OK"
assert_eq "1" "$([[ -s "$HOME_U1/.gemini/antigravity-cli/antigravity-oauth-token" ]] && echo 1 || echo 0)" "token gravado no HOME de user.1"
assert_eq "0" "$rc_u_1_cod" "codigo conta user_1 retorna 0"
assert_eq "user_1 OK" "$cod_u_1_out" "codigo conta user_1 propaga user_1 OK"
assert_eq "1" "$([[ -s "$HOME_U_1/.gemini/antigravity-cli/antigravity-oauth-token" ]] && echo 1 || echo 0)" "token gravado no HOME de user_1"

# 12. Casamento exato (=sessão): 'conta' não casa nem mata 'conta3'
tmux kill-server 2>/dev/null || true
rm -rf "$HOME_C/.gemini" "$HOME_C3/.gemini"
set +e
"$LOGIN" iniciar conta3 >/dev/null
rc_p_c3_ini=$?
"$LOGIN" codigo conta "cod_nao_deve_casar_conta3" >/dev/null 2>&1
rc_p_c_sem=$?
tmux has-session -t "=agy-login-conta3" 2>/dev/null
rc_p_c3_viva1=$?
"$LOGIN" iniciar conta >/dev/null
rc_p_c_ini=$?
tmux has-session -t "=agy-login-conta3" 2>/dev/null
rc_p_c3_viva2=$?
p_c_out="$("$LOGIN" codigo conta "cod_conta_exato")"
rc_p_c_cod=$?
tmux has-session -t "=agy-login-conta3" 2>/dev/null
rc_p_c3_viva3=$?
p_c3_out="$("$LOGIN" codigo conta3 "cod_conta3_exato")"
rc_p_c3_cod=$?
set -e
assert_eq "0" "$rc_p_c3_ini" "prefixo: iniciar conta3 retorna 0"
assert_eq "1" "$rc_p_c_sem" "prefixo: codigo conta sem sessão retorna 1 mesmo com conta3 ativa"
assert_eq "0" "$rc_p_c3_viva1" "prefixo: codigo conta não tocou em conta3"
assert_eq "0" "$rc_p_c_ini" "prefixo: iniciar conta retorna 0 com conta3 ativa"
assert_eq "0" "$rc_p_c3_viva2" "prefixo: iniciar conta não matou conta3"
assert_eq "0" "$rc_p_c_cod" "prefixo: codigo conta retorna 0"
assert_eq "conta OK" "$p_c_out" "prefixo: codigo conta propaga conta OK"
assert_eq "0" "$rc_p_c3_viva3" "prefixo: codigo conta não matou conta3"
assert_eq "0" "$rc_p_c3_cod" "prefixo: codigo conta3 retorna 0"
assert_eq "conta3 OK" "$p_c3_out" "prefixo: codigo conta3 propaga conta3 OK"

# 13. Timeout de iniciar (ORQ_LOGIN_TIMEOUT) mata sessão e retorna 1
tmux kill-server 2>/dev/null || true
set +e
ORQ_LOGIN_TIMEOUT=2 FAKE_AGY_HANG=1 "$LOGIN" iniciar flash >/dev/null 2>&1
rc_to=$?
tmux has-session -t "=agy-login-flash" 2>/dev/null
rc_to_sess=$?
set -e
assert_eq "1" "$rc_to" "iniciar retorna 1 ao atingir ORQ_LOGIN_TIMEOUT"
assert_eq "1" "$rc_to_sess" "sessão tmux é encerrada após timeout"

echo "test_login: $PASS_COUNT passou, $FAIL_COUNT falhou"
[[ $FAIL_COUNT -eq 0 ]]
