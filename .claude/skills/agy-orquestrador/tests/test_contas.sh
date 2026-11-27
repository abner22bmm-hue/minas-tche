#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONTAS_SH="$(cd "$SCRIPT_DIR/../scripts" && pwd)/contas.sh"

TMP_ROOT="$(mktemp -d)"
trap 'rm -rf "$TMP_ROOT"' EXIT

FAKE_AGY="$TMP_ROOT/fake-agy"
CALL_LOG="$TMP_ROOT/calls.log"
HOME_G4="$TMP_ROOT/home-gemini4"
HOME_FL="$TMP_ROOT/home-flash"
ORQ_TEST_DIR="$TMP_ROOT/orq"
mkdir -p "$HOME_G4" "$HOME_FL" "$ORQ_TEST_DIR"

cat >"$FAKE_AGY" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
printf 'HOME=%s PWD=%s ARGS=%s\n' "$HOME" "$PWD" "$*" >> "${FAKE_CALL_LOG}"
case "${FAKE_MODE:-all_ok}" in
  all_ok)
    echo "gemini-4-hydrogen-low"
    exit 0
    ;;
  g4_sem_login_fl_ok)
    if [[ "$HOME" == "${AGY_HOME_GEMINI4}" ]]; then
      echo "Please sign in first" >&2
      exit 1
    fi
    echo "gemini-4-hydrogen-low"
    exit 0
    ;;
  g4_ok_fl_erro)
    if [[ "$HOME" == "${AGY_HOME_FLASH}" ]]; then
      echo "network connection failed" >&2
      exit 2
    fi
    echo "gemini-4-hydrogen-low"
    exit 0
    ;;
  both_sem_login_exit0)
    echo "Please sign in to continue"
    exit 0
    ;;
  both_erro)
    echo "unexpected internal error" >&2
    exit 1
    ;;
  smoke_ok)
    echo "OK"
    exit 0
    ;;
  smoke_sem_login)
    echo "Please sign in to your account" >&2
    exit 1
    ;;
  smoke_cota_429)
    echo "Error 429: RESOURCE_EXHAUSTED quota exceeded" >&2
    exit 1
    ;;
  smoke_cota_quota)
    echo "Third-party quota reached" >&2
    exit 1
    ;;
  smoke_erro_sem_ok)
    echo "algo inesperado"
    exit 0
    ;;
  smoke_erro_rc)
    echo "fatal failure" >&2
    exit 2
    ;;
esac
EOF
chmod +x "$FAKE_AGY"

export AGY_BIN="$FAKE_AGY"
export AGY_HOME_GEMINI4="$HOME_G4"
export AGY_HOME_FLASH="$HOME_FL"
export FAKE_CALL_LOG="$CALL_LOG"
export ORQ_DIR="$ORQ_TEST_DIR"
unset ORQ_CONFIG || true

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

assert_match() {
  local desc="$1" regex="$2" actual="$3"
  if printf '%s\n' "$actual" | grep -qE "$regex"; then
    pass=$((pass + 1))
  else
    printf 'FALHOU [%s]: regex=%q obtido=%q\n' "$desc" "$regex" "$actual" >&2
    fail=$((fail + 1))
  fi
}

# 1. -h / --help -> exit 0
rc=0
out="$("$CONTAS_SH" --help)" || rc=$?
assert_eq "help exit" "0" "$rc"
assert_match "help texto" "Uso:" "$out"

# 2. Fallback padrao 2 contas: listar, home, modelo
assert_eq "listar fallback" $'gemini4\nflash' "$("$CONTAS_SH" listar)"
assert_eq "home gemini4" "$HOME_G4" "$("$CONTAS_SH" home gemini4)"
assert_eq "home flash" "$HOME_FL" "$("$CONTAS_SH" home flash)"

assert_eq "modelo gemini4 construtor" "gemini-4-hydrogen-medium" "$("$CONTAS_SH" modelo gemini4 construtor)"
assert_eq "modelo gemini4 revisor" "gemini-4-neon-high" "$("$CONTAS_SH" modelo gemini4 revisor)"
assert_eq "modelo gemini4 revisor_doc" "gemini-4-neon-high" "$("$CONTAS_SH" modelo gemini4 revisor_doc)"
assert_eq "modelo gemini4 smoke" "gemini-4-hydrogen-low" "$("$CONTAS_SH" modelo gemini4 smoke)"
assert_eq "modelo flash construtor" "gemini-4-hydrogen-medium" "$("$CONTAS_SH" modelo flash construtor)"

rc=0
"$CONTAS_SH" modelo flash revisor_doc >/dev/null 2>&1 || rc=$?
assert_eq "modelo ausente exit 1" "1" "$rc"

rc=0
"$CONTAS_SH" modelo flash papel_invalido >/dev/null 2>&1 || rc=$?
assert_eq "papel invalido exit 64" "64" "$rc"

rc=0
"$CONTAS_SH" home invalida >/dev/null 2>&1 || rc=$?
assert_eq "conta invalida exit 64" "64" "$rc"

rc=0
"$CONTAS_SH" home auto >/dev/null 2>&1 || rc=$?
assert_eq "conta auto exit 64" "64" "$rc"

rc=0
"$CONTAS_SH" unknown >/dev/null 2>&1 || rc=$?
assert_eq "subcomando desconhecido exit 64" "64" "$rc"

# 3. ORQ_CONFIG sem .contas -> fallback padrao
CFG_NO_CONTAS="$TMP_ROOT/no-contas.json"
printf '{"testes": "pytest -q"}\n' >"$CFG_NO_CONTAS"
assert_eq "listar sem .contas" $'gemini4\nflash' "$(ORQ_CONFIG="$CFG_NO_CONTAS" "$CONTAS_SH" listar)"

# 4. ORQ_CONFIG com 3 contas customizadas
HOME_A="$TMP_ROOT/home-alfa"
HOME_B="$TMP_ROOT/home-beta"
HOME_G="$TMP_ROOT/home-gama"
mkdir -p "$HOME_A" "$HOME_B" "$HOME_G"

CFG_3="$TMP_ROOT/config-3.json"
cat >"$CFG_3" <<EOF
{
  "contas": {
    "zeta": {
      "home": "$HOME_A",
      "modelos": {
        "construtor": "gemini-4-hydrogen-medium",
        "revisor": "gemini-4-neon-high",
        "smoke": "gemini-4-hydrogen-low"
      }
    },
    "alfa": {
      "home": "$HOME_B",
      "modelos": {
        "construtor": "gemini-4-hydrogen-high",
        "smoke": "gemini-4-hydrogen-low"
      }
    },
    "beta": {
      "home": "$HOME_G",
      "modelos": {
        "revisor_doc": "gemini-4-neon-high",
        "smoke": "gemini-4-hydrogen-low"
      }
    }
  }
}
EOF

assert_eq "listar 3 contas ordem" $'zeta\nalfa\nbeta' "$(ORQ_CONFIG="$CFG_3" "$CONTAS_SH" listar)"
assert_eq "home zeta" "$HOME_A" "$(ORQ_CONFIG="$CFG_3" "$CONTAS_SH" home zeta)"
assert_eq "home alfa" "$HOME_B" "$(ORQ_CONFIG="$CFG_3" "$CONTAS_SH" home alfa)"
assert_eq "home beta" "$HOME_G" "$(ORQ_CONFIG="$CFG_3" "$CONTAS_SH" home beta)"
assert_eq "modelo alfa construtor" "gemini-4-hydrogen-high" "$(ORQ_CONFIG="$CFG_3" "$CONTAS_SH" modelo alfa construtor)"
assert_eq "modelo beta revisor_doc" "gemini-4-neon-high" "$(ORQ_CONFIG="$CFG_3" "$CONTAS_SH" modelo beta revisor_doc)"

rc=0
ORQ_CONFIG="$CFG_3" "$CONTAS_SH" modelo alfa revisor >/dev/null 2>&1 || rc=$?
assert_eq "modelo ausente custom exit 1" "1" "$rc"

: >"$CALL_LOG"
rc=0
out="$(ORQ_CONFIG="$CFG_3" FAKE_MODE=all_ok "$CONTAS_SH" check)" || rc=$?
assert_eq "check 3 contas exit" "0" "$rc"
assert_eq "check 3 contas stdout" $'zeta OK\nalfa OK\nbeta OK' "$out"
assert_eq "check 3 contas calls" "3" "$(wc -l <"$CALL_LOG" | tr -d ' ')"

# 5. ORQ_CONFIG invalido / proibido -> exit 64
CFG_BAD_JSON="$TMP_ROOT/bad.json"
printf '{invalid json\n' >"$CFG_BAD_JSON"
rc=0
ORQ_CONFIG="$CFG_BAD_JSON" "$CONTAS_SH" listar >/dev/null 2>&1 || rc=$?
assert_eq "json invalido exit 64" "64" "$rc"

CFG_CLAUDE="$TMP_ROOT/bad-claude.json"
cat >"$CFG_CLAUDE" <<EOF
{
  "contas": {
    "gemini4": {
      "home": "$HOME_G4",
      "modelos": { "revisor": "claude-sonnet-4" }
    }
  }
}
EOF
rc=0
ORQ_CONFIG="$CFG_CLAUDE" "$CONTAS_SH" modelo gemini4 revisor >/dev/null 2>&1 || rc=$?
assert_eq "modelo claude- exit 64" "64" "$rc"

CFG_GPT="$TMP_ROOT/bad-gpt.json"
cat >"$CFG_GPT" <<EOF
{
  "contas": {
    "gemini4": {
      "home": "$HOME_G4",
      "modelos": { "construtor": "gpt-5" }
    }
  }
}
EOF
rc=0
ORQ_CONFIG="$CFG_GPT" "$CONTAS_SH" listar >/dev/null 2>&1 || rc=$?
assert_eq "modelo gpt- exit 64" "64" "$rc"

# 5b. ORQ_CONFIG com raiz nao-objeto, vazio, conta nao-objeto e modelo nao-string -> exit 64
CFG_ARR="$TMP_ROOT/root-array.json"
printf '[]\n' >"$CFG_ARR"
rc=0
ORQ_CONFIG="$CFG_ARR" "$CONTAS_SH" listar >/dev/null 2>&1 || rc=$?
assert_eq "raiz array exit 64" "64" "$rc"

CFG_STR="$TMP_ROOT/root-str.json"
printf '"x"\n' >"$CFG_STR"
rc=0
ORQ_CONFIG="$CFG_STR" "$CONTAS_SH" listar >/dev/null 2>&1 || rc=$?
assert_eq "raiz string exit 64" "64" "$rc"

CFG_NUM="$TMP_ROOT/root-num.json"
printf '42\n' >"$CFG_NUM"
rc=0
ORQ_CONFIG="$CFG_NUM" "$CONTAS_SH" listar >/dev/null 2>&1 || rc=$?
assert_eq "raiz numero exit 64" "64" "$rc"

CFG_EMPTY="$TMP_ROOT/empty.json"
: >"$CFG_EMPTY"
rc=0
ORQ_CONFIG="$CFG_EMPTY" "$CONTAS_SH" listar >/dev/null 2>&1 || rc=$?
assert_eq "config vazio exit 64" "64" "$rc"

CFG_CONTA_STR="$TMP_ROOT/conta-str.json"
printf '{"contas":{"gemini4":"nao-objeto"}}\n' >"$CFG_CONTA_STR"
rc=0
ORQ_CONFIG="$CFG_CONTA_STR" "$CONTAS_SH" listar >/dev/null 2>&1 || rc=$?
assert_eq "conta nao-objeto exit 64" "64" "$rc"

CFG_MOD_NUM="$TMP_ROOT/modelo-num.json"
cat >"$CFG_MOD_NUM" <<EOF
{
  "contas": {
    "gemini4": {
      "home": "$HOME_G4",
      "modelos": { "construtor": 123 }
    }
  }
}
EOF
rc=0
ORQ_CONFIG="$CFG_MOD_NUM" "$CONTAS_SH" listar >/dev/null 2>&1 || rc=$?
assert_eq "modelo numero exit 64" "64" "$rc"

CFG_MOD_ARR="$TMP_ROOT/modelo-arr.json"
cat >"$CFG_MOD_ARR" <<EOF
{
  "contas": {
    "gemini4": {
      "home": "$HOME_G4",
      "modelos": { "revisor": ["claude-x"] }
    }
  }
}
EOF
rc=0
ORQ_CONFIG="$CFG_MOD_ARR" "$CONTAS_SH" listar >/dev/null 2>&1 || rc=$?
assert_eq "modelo array exit 64" "64" "$rc"

# 6. check padrao (casos originais)
: >"$CALL_LOG"
rc=0
out="$(FAKE_MODE=all_ok "$CONTAS_SH" check)" || rc=$?
assert_eq "check all_ok exit" "0" "$rc"
assert_eq "check all_ok stdout" $'gemini4 OK\nflash OK' "$out"
assert_eq "check calls count" "2" "$(wc -l <"$CALL_LOG" | tr -d ' ')"
assert_match "check call 1" "^HOME=${HOME_G4} .* ARGS=models$" "$(sed -n '1p' "$CALL_LOG")"
assert_match "check call 2" "^HOME=${HOME_FL} .* ARGS=models$" "$(sed -n '2p' "$CALL_LOG")"

rc=0
out="$(FAKE_MODE=g4_sem_login_fl_ok "$CONTAS_SH" check)" || rc=$?
assert_eq "check g4_sem_login_fl_ok exit" "1" "$rc"
assert_eq "check g4_sem_login_fl_ok stdout" $'gemini4 SEM_LOGIN\nflash OK' "$out"

rc=0
out="$(FAKE_MODE=g4_ok_fl_erro "$CONTAS_SH" check)" || rc=$?
assert_eq "check g4_ok_fl_erro exit" "1" "$rc"
assert_eq "check g4_ok_fl_erro stdout" $'gemini4 OK\nflash ERRO' "$out"

rc=0
out="$(FAKE_MODE=all_ok "$CONTAS_SH" check flash)" || rc=$?
assert_eq "check flash OK exit" "0" "$rc"
assert_eq "check flash OK stdout" "flash OK" "$out"

rc=0
out="$(FAKE_MODE=both_sem_login_exit0 "$CONTAS_SH" check gemini4)" || rc=$?
assert_eq "check gemini4 SEM_LOGIN exit" "1" "$rc"
assert_eq "check gemini4 SEM_LOGIN stdout" "gemini4 SEM_LOGIN" "$out"

rc=0
out="$(FAKE_MODE=both_erro "$CONTAS_SH" check flash)" || rc=$?
assert_eq "check flash ERRO exit" "1" "$rc"
assert_eq "check flash ERRO stdout" "flash ERRO" "$out"

# 7. smoke: 4 estados + args + logs + fora de git
: >"$CALL_LOG"
rc=0
out="$(FAKE_MODE=smoke_ok "$CONTAS_SH" smoke flash --timeout 15s)" || rc=$?
assert_eq "smoke_ok exit" "0" "$rc"
assert_match "smoke_ok stdout" "^flash SMOKE_OK dur=[0-9]+s$" "$out"
assert_eq "smoke log existe" "1" "$([[ -f "$ORQ_TEST_DIR/logs/smoke-flash.log" ]] && echo 1 || echo 0)"
smoke_call="$(sed -n '1p' "$CALL_LOG")"
TMP_BASE="${TMPDIR:-/tmp}"
TMP_BASE="${TMP_BASE%/}"
assert_match "smoke args" "^HOME=${HOME_FL} PWD=${TMP_BASE}/.* ARGS=--model gemini-4-hydrogen-low --dangerously-skip-permissions --output-format text --print-timeout 15s -p=responda apenas OK$" "$smoke_call"

rc=0
out="$(FAKE_MODE=smoke_sem_login "$CONTAS_SH" smoke gemini4)" || rc=$?
assert_eq "smoke sem_login exit" "1" "$rc"
assert_eq "smoke sem_login stdout" "gemini4 SEM_LOGIN" "$out"

rc=0
out="$(FAKE_MODE=smoke_cota_429 "$CONTAS_SH" smoke gemini4)" || rc=$?
assert_eq "smoke cota 429 exit" "1" "$rc"
assert_eq "smoke cota 429 stdout" "gemini4 COTA_ESGOTADA" "$out"

rc=0
out="$(FAKE_MODE=smoke_cota_quota "$CONTAS_SH" smoke flash)" || rc=$?
assert_eq "smoke cota quota exit" "1" "$rc"
assert_eq "smoke cota quota stdout" "flash COTA_ESGOTADA" "$out"

rc=0
out="$(FAKE_MODE=smoke_erro_sem_ok "$CONTAS_SH" smoke gemini4)" || rc=$?
assert_eq "smoke erro sem OK exit" "1" "$rc"
assert_eq "smoke erro sem OK stdout" "gemini4 ERRO" "$out"

rc=0
out="$(FAKE_MODE=smoke_erro_rc "$CONTAS_SH" smoke)" || rc=$?
assert_eq "smoke erro rc todas exit" "1" "$rc"
assert_eq "smoke erro rc todas stdout" $'gemini4 ERRO\nflash ERRO' "$out"

# 8. smoke fora de repo git e sem ORQ_DIR
NO_GIT_DIR="$TMP_ROOT/no-git"
mkdir -p "$NO_GIT_DIR"
rc=0
out="$(cd "$NO_GIT_DIR" && env -u ORQ_DIR -u ORQ_CONFIG FAKE_MODE=smoke_ok "$CONTAS_SH" smoke gemini4)" || rc=$?
assert_eq "smoke fora de git exit" "0" "$rc"
assert_match "smoke fora de git stdout" "^gemini4 SMOKE_OK dur=[0-9]+s$" "$out"

printf 'test_contas: %d passou, %d falhou\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
