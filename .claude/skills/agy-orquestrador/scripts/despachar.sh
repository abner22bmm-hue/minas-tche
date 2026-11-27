#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AGY_BIN="${AGY_BIN:-agy}"

uso() {
  cat <<'EOF'
Uso:
  despachar.sh --conta C|auto --modelo M --dir D --brief F --id ID [--timeout 45m] [--idle-timeout SEG] [--sem-fallback]
  despachar.sh -h | --help

Opcoes:
  --conta C|auto       Conta configurada ou 'auto' (obrigatorio)
  --modelo M           Modelo do agy (obrigatorio; proibido claude-* e gpt-*)
  --dir D              Diretorio de trabalho do agente (obrigatorio)
  --brief F            Arquivo com o prompt/brief (obrigatorio)
  --id ID              Identificador da tarefa (obrigatorio)
  --timeout T          Timeout do agy (padrao: 45m)
  --idle-timeout SEG   Segundos sem atividade antes de encerrar (0 desativa; padrao: ORQ_IDLE_TIMEOUT ou 300)
  --sem-fallback       Nao redespacha em outra conta quando a cota esgotar
EOF
}

erro_uso() {
  printf 'Erro: %s\n' "$1" >&2
  uso >&2
  exit 64
}

validar_id() {
  local val="$1"
  if [[ "$val" == "." || "$val" == ".." || ! "$val" =~ ^[A-Za-z0-9._-]+$ ]]; then
    erro_uso "ID invalido: '$val' (permitido: [A-Za-z0-9._-]+, exceto '.' e '..')"
  fi
}

validar_modelo_permitido() {
  local m="$1"
  if [[ "$m" == claude-* || "$m" == gpt-* ]]; then
    erro_uso "modelo proibido: '$m' (modelos claude- e gpt- nao sao permitidos)"
  fi
}

parse_segundos() {
  local raw="$1"
  local label="$2"
  if [[ "$raw" =~ ^([0-9]+)$ ]]; then
    printf '%s\n' "$(( 10#${BASH_REMATCH[1]} ))"
  elif [[ "$raw" =~ ^([0-9]+)s$ ]]; then
    printf '%s\n' "$(( 10#${BASH_REMATCH[1]} ))"
  elif [[ "$raw" =~ ^([0-9]+)m$ ]]; then
    printf '%s\n' "$(( 10#${BASH_REMATCH[1]} * 60 ))"
  else
    erro_uso "${label} invalido: '$raw' (use inteiro em segundos ou sufixo s/m)"
  fi
}

resolver_orq_dir() {
  local work_dir="$1"
  if [[ -n "${ORQ_DIR:-}" ]]; then
    case "$ORQ_DIR" in
      /*) ;;
      *)  ORQ_DIR="$PWD/$ORQ_DIR" ;;
    esac
    export ORQ_DIR
    return 0
  fi

  local common_dir=""
  if common_dir="$(git rev-parse --git-common-dir 2>/dev/null)"; then
    ORQ_DIR="$(cd "$common_dir/.." && pwd -P)/.orq"
  elif common_dir="$(git -C "$work_dir" rev-parse --git-common-dir 2>/dev/null)"; then
    ORQ_DIR="$(cd "$work_dir" && cd "$common_dir/.." && pwd -P)/.orq"
  else
    printf 'Erro: ORQ_DIR nao definido e fora de repositorio git\n' >&2
    exit 64
  fi
  export ORQ_DIR
}

resolver_idle_timeout() {
  local cli_val="$1"
  local config_file=""

  if [[ -n "${ORQ_CONFIG:-}" ]]; then
    config_file="$ORQ_CONFIG"
  else
    config_file="$ORQ_DIR/config.json"
  fi

  if [[ -n "$config_file" && -f "$config_file" ]]; then
    if ! jq -e 'type == "object"' "$config_file" >/dev/null 2>&1; then
      erro_uso "ORQ_CONFIG contem JSON invalido ou raiz nao-objeto: $config_file"
    fi
  fi

  if [[ -n "$cli_val" ]]; then
    parse_segundos "$cli_val" "--idle-timeout"
    return 0
  fi

  if [[ -n "${ORQ_IDLE_TIMEOUT:-}" ]]; then
    parse_segundos "$ORQ_IDLE_TIMEOUT" "ORQ_IDLE_TIMEOUT"
    return 0
  fi

  if [[ -n "$config_file" && -f "$config_file" ]]; then
    local cfg_val=""
    cfg_val="$(jq -r 'if has("idle_timeout") and .idle_timeout != null then (.idle_timeout | tostring) else empty end' "$config_file" 2>/dev/null || true)"
    if [[ -n "$cfg_val" ]]; then
      parse_segundos "$cfg_val" "idle_timeout em ORQ_CONFIG"
      return 0
    fi
  fi

  printf '300\n'
}

conta_ja_tentada() {
  local alvo="$1"
  shift
  local c
  for c in "$@"; do
    [[ "$c" == "$alvo" ]] && return 0
  done
  return 1
}

conta_bloqueada() {
  local c="$1"
  local cota_file="$ORQ_DIR/cotas/${c}.json"
  [[ -f "$cota_file" ]] || return 1

  local bloqueada_ate=""
  bloqueada_ate="$(jq -r 'if type == "object" and (.bloqueada_ate | type) == "string" then .bloqueada_ate else empty end' "$cota_file" 2>/dev/null || true)"
  [[ -n "$bloqueada_ate" ]] || return 1

  local blq_epoch="" now_epoch=""
  blq_epoch="$(date -d "$bloqueada_ate" +%s 2>/dev/null || true)"
  [[ -n "$blq_epoch" ]] || return 1
  now_epoch="$(date +%s)"
  [[ "$blq_epoch" -gt "$now_epoch" ]]
}

registrar_bloqueio_conta() {
  local c="$1"
  local reset_seg="$2"
  [[ "$reset_seg" =~ ^[0-9]+$ ]] || return 0

  mkdir -p "$ORQ_DIR/cotas"
  local cota_file="$ORQ_DIR/cotas/${c}.json"
  local now_epoch blq_epoch bloqueada_ate tmp_file
  now_epoch="$(date +%s)"
  blq_epoch=$(( now_epoch + reset_seg ))
  bloqueada_ate="$(date -d "@$blq_epoch" -Iseconds)"
  tmp_file="${cota_file}.tmp.$$"

  if [[ -f "$cota_file" ]] && jq -e 'type == "object"' "$cota_file" >/dev/null 2>&1; then
    if jq --arg b "$bloqueada_ate" '. + {bloqueada_ate: $b}' "$cota_file" >"$tmp_file" 2>/dev/null; then
      mv -f "$tmp_file" "$cota_file"
      return 0
    fi
  elif jq -n --arg b "$bloqueada_ate" '{bloqueada_ate: $b}' >"$tmp_file" 2>/dev/null; then
    mv -f "$tmp_file" "$cota_file"
    return 0
  fi
  rm -f "$tmp_file" 2>/dev/null || true
}

# Extrai o ultimo objeto JSON de AGY_ERROR (ou linha JSON com "error_code") do log.
# Imprime TSV: has_json \t error_code \t retryable \t reset_segundos \t has_quota_msg
parse_agy_error() {
  local log_path="$1"
  local has_json=false
  local out_err="null"
  local out_ret="null"
  local out_rst="null"
  local out_qmsg="false"

  local line is_agy source_part after_agy candidate parsed_tsv=""
  while IFS= read -r line; do
    is_agy=false
    source_part="$line"
    if [[ "$line" == *AGY_ERROR* ]]; then
      after_agy="${line#*AGY_ERROR}"
      if [[ "$after_agy" == *"{"* ]]; then
        is_agy=true
        source_part="$after_agy"
      elif [[ "$line" == *"{"* && "$line" == *'"error_code"'* ]]; then
        is_agy=false
      else
        continue
      fi
    elif [[ "$line" == *"{"* && "$line" == *'"error_code"'* ]]; then
      is_agy=false
    else
      continue
    fi

    candidate="{${source_part#*\{}"
    if ! jq -e 'type == "object"' <<<"$candidate" >/dev/null 2>&1; then
      candidate="${candidate%\}*}}"
    fi

    local jq_program
    if [[ "$is_agy" == true ]]; then
      jq_program='select(type == "object")'
    else
      jq_program='select(type == "object" and has("error_code"))'
    fi
    jq_program+=' |
      {
        error_code: (
          if (.error_code | type) == "number" then .error_code
          elif (.error_code | type) == "string" and (.error_code | test("^[0-9]+$")) then (.error_code | tonumber)
          else null end
        ),
        retryable: (if (.retryable | type) == "boolean" then .retryable else null end),
        msg: ([.. | strings] | join(" "))
      } |
      . + {
        has_quota_msg: (.msg | test("quota|RESOURCE_EXHAUSTED"; "i")),
        reset_segundos: (
          ([.msg | capture("Resets in\\s+(?:(?<h>[0-9]+)h)?\\s*(?:(?<m>[0-9]+)m)?\\s*(?:(?<s>[0-9]+)s)?"; "i")] | .[0] // null) as $c |
          if $c == null or ($c.h == null and $c.m == null and $c.s == null) then null
          else (($c.h // "0" | tonumber) * 3600 + ($c.m // "0" | tonumber) * 60 + ($c.s // "0" | tonumber))
          end
        )
      } |
      [(.error_code | tostring), (.retryable | tostring), (.reset_segundos | tostring), (.has_quota_msg | tostring)] | @tsv'

    if parsed_tsv="$(jq -r "$jq_program" <<<"$candidate" 2>/dev/null)" && [[ -n "$parsed_tsv" ]]; then
      has_json=true
      IFS=$'\t' read -r out_err out_ret out_rst out_qmsg <<<"$parsed_tsv"
    fi
  done < <(tr -d '\r' < "$log_path" | grep -E 'AGY_ERROR.*\{|"error_code"' || true)

  printf '%s\t%s\t%s\t%s\t%s\n' "$has_json" "$out_err" "$out_ret" "$out_rst" "$out_qmsg"
}

get_log_size() {
  local f="$1"
  stat -c %s "$f" 2>/dev/null || printf '0\n'
}

get_tree_mtime() {
  local d="$1"
  find "$d" -path "$d/.git/logs" -prune -o -printf '%T@\n' 2>/dev/null | LC_ALL=C sort -rn | head -n 1 || true
}

proc_vivo() {
  local pid="$1"
  kill -0 "$pid" 2>/dev/null || return 1
  if [[ -r "/proc/$pid/stat" ]]; then
    local stat_line="" after proc_state
    stat_line="$(cat "/proc/$pid/stat" 2>/dev/null || true)"
    if [[ -z "$stat_line" ]]; then
      kill -0 "$pid" 2>/dev/null || return 1
    else
      after="${stat_line##*) }"
      proc_state="${after%% *}"
      [[ "$proc_state" == "Z" ]] && return 1
    fi
  fi
  return 0
}

encerrar_processo() {
  local pid="$1"
  local use_pgid="$2"

  if [[ "$use_pgid" == true ]]; then
    kill -TERM -- -"$pid" 2>/dev/null || true
  fi
  kill -TERM "$pid" 2>/dev/null || true

  local ticks=20
  while (( ticks > 0 )); do
    if ! proc_vivo "$pid"; then
      return 0
    fi
    sleep 0.1
    ticks=$(( ticks - 1 ))
  done

  if proc_vivo "$pid"; then
    if [[ "$use_pgid" == true ]]; then
      kill -KILL -- -"$pid" 2>/dev/null || true
    fi
    kill -KILL "$pid" 2>/dev/null || true
  fi
}

main() {
  local conta=""
  local modelo=""
  local dir=""
  local brief=""
  local id=""
  local timeout_val="45m"
  local idle_timeout_cli=""
  local sem_fallback=false

  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      --conta=*)
        conta="${1#*=}"
        shift
        ;;
      --conta)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --conta"
        conta="$2"
        shift 2
        ;;
      --modelo=*)
        modelo="${1#*=}"
        shift
        ;;
      --modelo)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --modelo"
        modelo="$2"
        shift 2
        ;;
      --dir=*)
        dir="${1#*=}"
        shift
        ;;
      --dir)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --dir"
        dir="$2"
        shift 2
        ;;
      --brief=*)
        brief="${1#*=}"
        shift
        ;;
      --brief)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --brief"
        brief="$2"
        shift 2
        ;;
      --id=*)
        id="${1#*=}"
        shift
        ;;
      --id)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --id"
        id="$2"
        shift 2
        ;;
      --timeout=*)
        timeout_val="${1#*=}"
        shift
        ;;
      --timeout)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --timeout"
        timeout_val="$2"
        shift 2
        ;;
      --idle-timeout=*)
        idle_timeout_cli="${1#*=}"
        [[ -n "$idle_timeout_cli" ]] || erro_uso "--idle-timeout nao pode ser vazio"
        shift
        ;;
      --idle-timeout)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --idle-timeout"
        idle_timeout_cli="$2"
        [[ -n "$idle_timeout_cli" ]] || erro_uso "--idle-timeout nao pode ser vazio"
        shift 2
        ;;
      --sem-fallback)
        sem_fallback=true
        shift
        ;;
      *)
        erro_uso "opcao desconhecida ou argumento inesperado: $1"
        ;;
    esac
  done

  [[ -n "$conta" ]] || erro_uso "--conta e obrigatorio"
  [[ -n "$modelo" ]] || erro_uso "--modelo e obrigatorio"
  [[ -n "$dir" ]] || erro_uso "--dir e obrigatorio"
  [[ -n "$brief" ]] || erro_uso "--brief e obrigatorio"
  [[ -n "$id" ]] || erro_uso "--id e obrigatorio"
  [[ -n "$timeout_val" ]] || erro_uso "--timeout nao pode ser vazio"
  validar_id "$id"
  validar_modelo_permitido "$modelo"

  [[ -d "$dir" ]] || erro_uso "diretorio nao encontrado: $dir"
  [[ -f "$brief" && -r "$brief" ]] || erro_uso "arquivo de brief inexistente ou ilegivel: $brief"

  local dir_abs
  dir_abs="$(cd "$dir" && pwd -P)"

  resolver_orq_dir "$dir"

  local idle_timeout
  idle_timeout="$(resolver_idle_timeout "$idle_timeout_cli")"

  local watchdog_interval="${ORQ_WATCHDOG_INTERVAL:-5}"
  if [[ ! "$watchdog_interval" =~ ^[1-9][0-9]*$ ]]; then
    erro_uso "ORQ_WATCHDOG_INTERVAL invalido: '$watchdog_interval' (use inteiro >= 1)"
  fi

  local contas_output=""
  contas_output="$("$SCRIPT_DIR/contas.sh" listar)" || exit $?

  local all_accounts=()
  local c
  while IFS= read -r c; do
    [[ -n "$c" ]] && all_accounts+=("$c")
  done <<<"$contas_output"

  local first_account=""
  if [[ "$conta" == "auto" ]]; then
    for c in "${all_accounts[@]}"; do
      if ! conta_bloqueada "$c"; then
        first_account="$c"
        break
      fi
    done
  else
    "$SCRIPT_DIR/contas.sh" home "$conta" >/dev/null
    first_account="$conta"
  fi

  mkdir -p "$ORQ_DIR/logs" "$ORQ_DIR/status"

  local log_file="${ORQ_DIR}/logs/${id}.log"
  local status_file="${ORQ_DIR}/status/${id}.json"
  local prompt
  prompt="$(< "$brief")"

  local inicio fim
  inicio="$(date -Iseconds)"

  local agy_exit=0
  local cota_esgotada=false
  local sem_login=false
  local travado=false
  local error_code="null"
  local retryable="null"
  local reset_segundos="null"
  local conta_final="$conta"
  local contas_tentadas=()

  local use_setsid=false
  if command -v setsid >/dev/null 2>&1; then
    use_setsid=true
  fi

  if [[ -z "$first_account" ]]; then
    printf 'Erro: todas as contas configuradas estao bloqueadas por cota\n' >"$log_file"
    agy_exit=3
    cota_esgotada=true
  else
    local current_account="$first_account"
    local perfil_home agy_pid
    while [[ -n "$current_account" ]]; do
      perfil_home="$("$SCRIPT_DIR/contas.sh" home "$current_account")" || exit $?
      contas_tentadas+=("$current_account")
      conta_final="$current_account"

      agy_exit=0
      cota_esgotada=false
      sem_login=false
      travado=false
      error_code="null"
      retryable="null"
      reset_segundos="null"

      : >"$log_file"
      local prev_log_size=0
      local prev_tree_mtime=""
      if (( idle_timeout > 0 )); then
        prev_tree_mtime="$(get_tree_mtime "$dir_abs")"
      fi

      (
        cd "$dir"
        export HOME="$perfil_home"
        if [[ "$use_setsid" == true ]]; then
          exec setsid "$AGY_BIN" \
            --model "$modelo" \
            --dangerously-skip-permissions \
            --output-format text \
            --print-timeout "$timeout_val" \
            "-p=$prompt"
        else
          exec "$AGY_BIN" \
            --model "$modelo" \
            --dangerously-skip-permissions \
            --output-format text \
            --print-timeout "$timeout_val" \
            "-p=$prompt"
        fi
      ) >"$log_file" 2>&1 &
      agy_pid=$!

      trap 'encerrar_processo "$agy_pid" "$use_setsid" 2>/dev/null || true' INT TERM

      if (( idle_timeout == 0 )); then
        wait "$agy_pid" || agy_exit=$?
      else
        local idle_timeout_ms interval_ms last_activity_ms now_ms elapsed_ms remaining_ms step_ms ticks
        local cur_log_size cur_tree_mtime
        idle_timeout_ms=$(( 10#$idle_timeout * 1000 ))
        interval_ms=$(( watchdog_interval * 1000 ))
        last_activity_ms="$(date +%s%3N)"

        while proc_vivo "$agy_pid"; do
          now_ms="$(date +%s%3N)"
          elapsed_ms=$(( now_ms - last_activity_ms ))
          if (( elapsed_ms >= idle_timeout_ms )); then
            travado=true
            encerrar_processo "$agy_pid" "$use_setsid"
            break
          fi

          remaining_ms=$(( idle_timeout_ms - elapsed_ms ))
          step_ms=$(( interval_ms < remaining_ms ? interval_ms : remaining_ms ))
          ticks=$(( (step_ms + 99) / 100 ))
          (( ticks < 1 )) && ticks=1

          while (( ticks > 0 )); do
            if ! proc_vivo "$agy_pid"; then
              break
            fi
            sleep 0.1
            ticks=$(( ticks - 1 ))
          done

          if ! proc_vivo "$agy_pid"; then
            break
          fi

          cur_log_size="$(get_log_size "$log_file")"
          cur_tree_mtime="$(get_tree_mtime "$dir_abs")"
          if [[ "$cur_log_size" -gt "$prev_log_size" || "$cur_tree_mtime" != "$prev_tree_mtime" ]]; then
            prev_log_size="$cur_log_size"
            prev_tree_mtime="$cur_tree_mtime"
            last_activity_ms="$(date +%s%3N)"
          fi
        done

        wait "$agy_pid" 2>/dev/null || agy_exit=$?
      fi

      trap - INT TERM

      if [[ "$travado" == false && "$agy_exit" -ne 0 ]]; then
        local parsed_err has_agy_json has_quota_msg
        parsed_err="$(parse_agy_error "$log_file")"
        IFS=$'\t' read -r has_agy_json error_code retryable reset_segundos has_quota_msg <<<"$parsed_err"

        if [[ "$has_agy_json" == true ]]; then
          if [[ "$error_code" == "429" || "$has_quota_msg" == true ]]; then
            cota_esgotada=true
          fi
        else
          if grep -qiE 'RESOURCE_EXHAUSTED|Third-party quota reached|quota exceeded|Error:? 429([^0-9]|$)' "$log_file"; then
            cota_esgotada=true
          fi
        fi

        if [[ "$cota_esgotada" == true && "$reset_segundos" != "null" ]]; then
          registrar_bloqueio_conta "$current_account" "$reset_segundos"
        fi

        if grep -qiE 'sign in' "$log_file"; then
          sem_login=true
        fi
      fi

      current_account=""
      if [[ "$travado" == false && "$cota_esgotada" == true && "$sem_fallback" == false ]]; then
        for c in "${all_accounts[@]}"; do
          if ! conta_ja_tentada "$c" "${contas_tentadas[@]}" && ! conta_bloqueada "$c"; then
            current_account="$c"
            break
          fi
        done
      fi
    done
  fi

  fim="$(date -Iseconds)"

  local contas_json="[]"
  if [[ ${#contas_tentadas[@]} -gt 0 ]]; then
    contas_json="$(printf '%s\n' "${contas_tentadas[@]}" | jq -R . 2>/dev/null | jq -s . 2>/dev/null || printf '[]')"
  fi

  if ! jq -n \
    --arg id "$id" \
    --arg conta "$conta_final" \
    --argjson contas_tentadas "$contas_json" \
    --arg modelo "$modelo" \
    --arg dir "$dir" \
    --arg inicio "$inicio" \
    --arg fim "$fim" \
    --argjson exit "$agy_exit" \
    --argjson cota_esgotada "$cota_esgotada" \
    --argjson sem_login "$sem_login" \
    --argjson travado "$travado" \
    --argjson error_code "$error_code" \
    --argjson retryable "$retryable" \
    --argjson reset_segundos "$reset_segundos" \
    --arg log "$log_file" \
    '{
      id: $id,
      conta: $conta,
      contas_tentadas: $contas_tentadas,
      modelo: $modelo,
      dir: $dir,
      inicio: $inicio,
      fim: $fim,
      exit: $exit,
      cota_esgotada: $cota_esgotada,
      sem_login: $sem_login,
      travado: $travado,
      error_code: $error_code,
      retryable: $retryable,
      reset_segundos: $reset_segundos,
      log: $log
    }' > "$status_file"; then
    printf 'Aviso: falha ao gravar status JSON em %s\n' "$status_file" >&2
    rm -f "$status_file" 2>/dev/null || true
  fi

  local final_exit
  if [[ "$travado" == true ]]; then
    final_exit=5
  elif [[ "$cota_esgotada" == true ]]; then
    final_exit=3
  elif [[ "$sem_login" == true ]]; then
    final_exit=4
  elif [[ "$agy_exit" -eq 0 ]]; then
    final_exit=0
  else
    final_exit=1
  fi

  printf '%s exit=%d cota_esgotada=%s sem_login=%s travado=%s conta=%s log=%s\n' \
    "$id" "$agy_exit" "$cota_esgotada" "$sem_login" "$travado" "$conta_final" "$log_file"
  exit "$final_exit"
}

main "$@"
