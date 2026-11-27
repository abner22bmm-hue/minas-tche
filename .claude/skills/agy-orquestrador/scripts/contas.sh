#!/usr/bin/env bash
set -euo pipefail

AGY_BIN="${AGY_BIN:-agy}"
AGY_HOME_GEMINI4="${AGY_HOME_GEMINI4:-/root}"
AGY_HOME_FLASH="${AGY_HOME_FLASH:-/root/agy-flash}"

uso() {
  cat <<'EOF'
Uso:
  contas.sh listar                         Lista as contas configuradas
  contas.sh home <conta>                   Imprime o diretorio HOME do perfil da conta
  contas.sh modelo <conta> <papel>         Imprime o modelo configurado para o papel
  contas.sh check [conta]                  Verifica login via agy models
  contas.sh smoke [conta] [--timeout 60s]  Executa smoke test real via agy
  contas.sh -h | --help                    Mostra esta ajuda

Papeis validos: construtor, revisor, revisor_doc, smoke
EOF
}

erro_uso() {
  printf 'Erro: %s\n' "$1" >&2
  uso >&2
  exit 64
}

resolve_orq_dir() {
  if [[ -n "${ORQ_DIR:-}" ]]; then
    printf '%s\n' "$ORQ_DIR"
    return 0
  fi
  local common_dir=""
  if common_dir="$(git rev-parse --git-common-dir 2>/dev/null)" && [[ -n "$common_dir" ]]; then
    local abs_common=""
    abs_common="$(cd "$common_dir" 2>/dev/null && pwd -P)" || return 1
    printf '%s/.orq\n' "$(dirname "$abs_common")"
    return 0
  fi
  return 1
}

ORQ_DIR_RESOLVED="$(resolve_orq_dir || true)"
if [[ -n "${ORQ_CONFIG:-}" ]]; then
  CONFIG_FILE="$ORQ_CONFIG"
elif [[ -n "$ORQ_DIR_RESOLVED" ]]; then
  CONFIG_FILE="$ORQ_DIR_RESOLVED/config.json"
else
  CONFIG_FILE=""
fi

validar_nome_conta() {
  local nome="$1"
  if [[ ! "$nome" =~ ^[A-Za-z0-9._-]+$ ]] || [[ "$nome" == "." ]] || [[ "$nome" == ".." ]] || [[ "$nome" == "auto" ]]; then
    erro_uso "nome de conta invalido: '$nome'"
  fi
}

validar_modelo_permitido() {
  local modelo="$1"
  if [[ "$modelo" == claude-* || "$modelo" == gpt-* ]]; then
    erro_uso "modelo proibido: '$modelo' (modelos claude- e gpt- nao sao permitidos)"
  fi
}

USE_CONFIG=0
carregar_config() {
  [[ -n "$CONFIG_FILE" && -f "$CONFIG_FILE" ]] || return 0

  if ! jq -e 'type == "object"' "$CONFIG_FILE" >/dev/null 2>&1; then
    erro_uso "ORQ_CONFIG contem JSON invalido ou raiz nao-objeto: $CONFIG_FILE"
  fi

  local has_contas
  has_contas="$(jq -r 'if has("contas") and .contas != null then "1" else "0" end' "$CONFIG_FILE")"
  [[ "$has_contas" == "1" ]] || return 0

  local is_obj
  is_obj="$(jq -r '.contas | type == "object"' "$CONFIG_FILE")"
  if [[ "$is_obj" != "true" ]]; then
    erro_uso "ORQ_CONFIG .contas deve ser um objeto"
  fi

  local count
  count="$(jq -r '.contas | length' "$CONFIG_FILE")"
  if [[ "$count" -eq 0 ]]; then
    erro_uso "ORQ_CONFIG .contas nao pode ser vazio"
  fi

  local c m
  while IFS= read -r c; do
    validar_nome_conta "$c"
    if ! jq -e --arg c "$c" '.contas[$c] | type == "object"' "$CONFIG_FILE" >/dev/null 2>&1; then
      erro_uso "definicao da conta '$c' em ORQ_CONFIG deve ser um objeto"
    fi
    if ! jq -e --arg c "$c" '.contas[$c].home | type == "string" and length > 0' "$CONFIG_FILE" >/dev/null 2>&1; then
      erro_uso "home invalido ou ausente para conta '$c' em ORQ_CONFIG"
    fi
    if ! jq -e --arg c "$c" '.contas[$c] | (has("modelos") | not) or .modelos == null or (.modelos | type == "object")' "$CONFIG_FILE" >/dev/null 2>&1; then
      erro_uso "modelos invalido para conta '$c' em ORQ_CONFIG"
    fi
    if ! jq -e --arg c "$c" '(.contas[$c].modelos // {}) | [.[] | select(. != null and type != "string")] | length == 0' "$CONFIG_FILE" >/dev/null 2>&1; then
      erro_uso "valor de modelo nao-string para conta '$c' em ORQ_CONFIG"
    fi
    while IFS= read -r m; do
      [[ -n "$m" ]] && validar_modelo_permitido "$m"
    done < <(jq -r --arg c "$c" '(.contas[$c].modelos // {}) | to_entries[] | select(.value != null) | .value' "$CONFIG_FILE")
  done < <(jq -r '.contas | keys_unsorted[]' "$CONFIG_FILE")

  USE_CONFIG=1
}

listar_contas() {
  if [[ "$USE_CONFIG" -eq 1 ]]; then
    jq -r '.contas | keys_unsorted[]' "$CONFIG_FILE"
  else
    printf '%s\n' "gemini4" "flash"
  fi
}

conta_existe() {
  local alvo="$1"
  local c
  while IFS= read -r c; do
    if [[ "$c" == "$alvo" ]]; then
      return 0
    fi
  done < <(listar_contas)
  return 1
}

conta_home() {
  local conta="$1"
  validar_nome_conta "$conta"
  if ! conta_existe "$conta"; then
    erro_uso "conta invalida: '$conta'"
  fi
  if [[ "$USE_CONFIG" -eq 1 ]]; then
    jq -r --arg c "$conta" '.contas[$c].home' "$CONFIG_FILE"
  else
    case "$conta" in
      gemini4) printf '%s\n' "$AGY_HOME_GEMINI4" ;;
      flash)   printf '%s\n' "$AGY_HOME_FLASH" ;;
    esac
  fi
}

conta_modelo() {
  local conta="$1"
  local papel="$2"
  validar_nome_conta "$conta"
  if ! conta_existe "$conta"; then
    erro_uso "conta invalida: '$conta'"
  fi
  case "$papel" in
    construtor|revisor|revisor_doc|smoke) ;;
    *) erro_uso "papel invalido: '$papel' (validos: construtor, revisor, revisor_doc, smoke)" ;;
  esac

  local modelo=""
  if [[ "$USE_CONFIG" -eq 1 ]]; then
    modelo="$(jq -r --arg c "$conta" --arg p "$papel" '.contas[$c].modelos[$p] // empty' "$CONFIG_FILE")"
  else
    case "${conta}:${papel}" in
      gemini4:construtor)  modelo="gemini-4-hydrogen-medium" ;;
      gemini4:revisor)     modelo="gemini-4-neon-high" ;;
      gemini4:revisor_doc) modelo="gemini-4-neon-high" ;;
      gemini4:smoke)       modelo="gemini-4-hydrogen-low" ;;
      flash:construtor)    modelo="gemini-4-hydrogen-medium" ;;
      flash:revisor)       modelo="gemini-4-neon-high" ;;
      flash:smoke)         modelo="gemini-4-hydrogen-low" ;;
      *)                   modelo="" ;;
    esac
  fi

  if [[ -z "$modelo" ]]; then
    printf 'Erro: papel %s nao configurado para conta %s\n' "$papel" "$conta" >&2
    return 1
  fi
  validar_modelo_permitido "$modelo"
  printf '%s\n' "$modelo"
}

checar_conta() {
  local conta="$1"
  local perfil
  perfil="$(conta_home "$conta")"

  local rc=0
  local saida=""
  saida="$(HOME="$perfil" timeout 60 "$AGY_BIN" models 2>&1)" || rc=$?

  local status
  if printf '%s\n' "$saida" | grep -qiE 'sign in'; then
    status="SEM_LOGIN"
  elif [[ "$rc" -eq 0 ]]; then
    status="OK"
  else
    status="ERRO"
  fi

  printf '%s %s\n' "$conta" "$status"
  [[ "$status" == "OK" ]]
}

SMOKE_TMP_ROOT=""
cleanup_smoke() {
  if [[ -n "${SMOKE_TMP_ROOT:-}" && -d "${SMOKE_TMP_ROOT:-}" ]]; then
    rm -rf "$SMOKE_TMP_ROOT"
  fi
}

smoke_conta() {
  local conta="$1"
  local timeout_val="$2"
  local perfil modelo_smoke=""
  perfil="$(conta_home "$conta")"

  local m_rc=0
  modelo_smoke="$(conta_modelo "$conta" smoke 2>/dev/null)" || m_rc=$?
  if [[ "$m_rc" -ne 0 || -z "$modelo_smoke" ]]; then
    printf '%s ERRO\n' "$conta"
    return 1
  fi

  local work_dir log_file
  work_dir="$(mktemp -d "$SMOKE_TMP_ROOT/work-XXXXXX")"
  if [[ -n "$ORQ_DIR_RESOLVED" ]]; then
    mkdir -p "$ORQ_DIR_RESOLVED/logs"
    log_file="$ORQ_DIR_RESOLVED/logs/smoke-${conta}.log"
  else
    log_file="$SMOKE_TMP_ROOT/smoke-${conta}.log"
  fi

  local t0 t1 dur rc=0
  t0="$(date +%s)"
  (
    cd "$work_dir"
    HOME="$perfil" "$AGY_BIN" --model "$modelo_smoke" --dangerously-skip-permissions --output-format text --print-timeout "$timeout_val" -p="responda apenas OK"
  ) >"$log_file" 2>&1 || rc=$?
  t1="$(date +%s)"
  dur=$((t1 - t0))

  if grep -qiE '(^|[^0-9])429([^0-9]|$)|RESOURCE_EXHAUSTED|quota' "$log_file"; then
    printf '%s COTA_ESGOTADA\n' "$conta"
    return 1
  elif grep -qiE 'sign in' "$log_file"; then
    printf '%s SEM_LOGIN\n' "$conta"
    return 1
  elif [[ "$rc" -eq 0 ]] && grep -qw 'OK' "$log_file"; then
    printf '%s SMOKE_OK dur=%ss\n' "$conta" "$dur"
    return 0
  else
    printf '%s ERRO\n' "$conta"
    return 1
  fi
}

if [[ $# -eq 0 ]]; then
  erro_uso "subcomando obrigatorio"
fi

case "$1" in
  -h|--help)
    uso
    exit 0
    ;;
esac

carregar_config

case "$1" in
  listar)
    if [[ $# -eq 2 && ( "$2" == "-h" || "$2" == "--help" ) ]]; then
      uso
      exit 0
    fi
    [[ $# -eq 1 ]] || erro_uso "uso: contas.sh listar"
    listar_contas
    ;;
  home)
    if [[ $# -eq 2 && ( "$2" == "-h" || "$2" == "--help" ) ]]; then
      uso
      exit 0
    fi
    [[ $# -eq 2 ]] || erro_uso "uso: contas.sh home <conta>"
    conta_home "$2"
    ;;
  modelo)
    if [[ $# -eq 2 && ( "$2" == "-h" || "$2" == "--help" ) ]]; then
      uso
      exit 0
    fi
    [[ $# -eq 3 ]] || erro_uso "uso: contas.sh modelo <conta> <papel>"
    conta_modelo "$2" "$3"
    ;;
  check)
    if [[ $# -eq 2 && ( "$2" == "-h" || "$2" == "--help" ) ]]; then
      uso
      exit 0
    fi
    [[ $# -le 2 ]] || erro_uso "uso: contas.sh check [conta]"

    contas=()
    if [[ $# -eq 2 ]]; then
      conta_home "$2" >/dev/null
      contas=("$2")
    else
      while IFS= read -r c; do
        contas+=("$c")
      done < <(listar_contas)
    fi

    all_ok=0
    for c in "${contas[@]}"; do
      if ! checar_conta "$c"; then
        all_ok=1
      fi
    done
    exit "$all_ok"
    ;;
  smoke)
    shift
    smoke_timeout="60s"
    smoke_conta_arg=""
    while [[ $# -gt 0 ]]; do
      case "$1" in
        -h|--help)
          uso
          exit 0
          ;;
        --timeout)
          [[ $# -ge 2 ]] || erro_uso "--timeout exige valor"
          smoke_timeout="$2"
          shift 2
          ;;
        --timeout=*)
          smoke_timeout="${1#--timeout=}"
          [[ -n "$smoke_timeout" ]] || erro_uso "--timeout exige valor"
          shift
          ;;
        -*)
          erro_uso "opcao desconhecida em smoke: '$1'"
          ;;
        *)
          [[ -z "$smoke_conta_arg" ]] || erro_uso "uso: contas.sh smoke [conta] [--timeout 60s]"
          smoke_conta_arg="$1"
          shift
          ;;
      esac
    done

    if [[ ! "$smoke_timeout" =~ ^[0-9]+(s|m|h)?$ ]]; then
      erro_uso "timeout invalido: '$smoke_timeout'"
    fi

    contas=()
    if [[ -n "$smoke_conta_arg" ]]; then
      conta_home "$smoke_conta_arg" >/dev/null
      contas=("$smoke_conta_arg")
    else
      while IFS= read -r c; do
        contas+=("$c")
      done < <(listar_contas)
    fi

    SMOKE_TMP_ROOT="$(mktemp -d)"
    trap cleanup_smoke EXIT

    all_ok=0
    for c in "${contas[@]}"; do
      if ! smoke_conta "$c" "$smoke_timeout"; then
        all_ok=1
      fi
    done
    exit "$all_ok"
    ;;
  *)
    erro_uso "subcomando desconhecido: '$1'"
    ;;
esac
