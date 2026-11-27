#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AGY_BIN="${AGY_BIN:-agy}"
CURRENT_TMUX_SESS=""

uso() {
  cat <<'EOF'
Uso:
  cota.sh ler [conta] [--salvar <arq>] [--timeout 20s]
  cota.sh delta --id ID --conta C --antes <json1> --depois <json2> [--tarefas id1,id2]
  cota.sh -h | --help

Subcomandos:
  ler     Abre sessao tmux efemera, envia /usage e salva cota em ORQ_DIR/cotas/<conta>.json
  delta   Calcula consumo entre dois JSONs e registra em ORQ_DIR/cotas/consumo.jsonl

Opcoes:
  --salvar <arq>     Copia o JSON gerado para <arq> (apenas com conta unica)
  --timeout <dur>    Timeout de leitura no tmux (padrao: 20s; aceita s ou m)
  --id <ID>          Identificador da medicao/onda (delta)
  --conta <C>        Conta associada (delta)
  --antes <json1>    Snapshot JSON anterior (delta)
  --depois <json2>   Snapshot JSON posterior (delta)
  --tarefas <lista>  IDs separados por virgula para rateio 1/N (padrao: ID)
  -h, --help         Mostra esta ajuda e sai com codigo 0
EOF
}

erro_uso() {
  printf 'Erro: %s\n' "$1" >&2
  uso >&2
  exit 64
}

cleanup_tmux() {
  if [[ -n "${CURRENT_TMUX_SESS:-}" ]]; then
    tmux kill-session -t "=$CURRENT_TMUX_SESS" 2>/dev/null || true
    CURRENT_TMUX_SESS=""
  fi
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

validar_id() {
  local val="$1"
  local label="${2:-ID}"
  if [[ -z "$val" || "$val" == "." || "$val" == ".." || ! "$val" =~ ^[A-Za-z0-9._-]+$ ]]; then
    erro_uso "$label invalido: '$val'"
  fi
}

validar_conta_nome() {
  local conta="$1"
  validar_id "$conta" "conta"
  if [[ "$conta" == "auto" ]]; then
    erro_uso "conta invalida: 'auto'"
  fi
}

parse_timeout_segundos() {
  local raw="$1"
  if [[ "$raw" =~ ^([0-9]+)s?$ ]]; then
    local val=$((10#${BASH_REMATCH[1]}))
    if (( val > 0 )); then
      printf '%d\n' "$val"
      return 0
    fi
  elif [[ "$raw" =~ ^([0-9]+)m$ ]]; then
    local val=$((10#${BASH_REMATCH[1]}))
    if (( val > 0 )); then
      printf '%d\n' "$((val * 60))"
      return 0
    fi
  fi
  erro_uso "timeout invalido: '$raw' (use inteiro positivo com sufixo opcional s ou m)"
}

extrair_metricas_usage() {
  local tela="$1"
  awk '
    function trim(s) {
      gsub(/\r/, "", s)
      sub(/^[[:space:]]+/, "", s)
      sub(/[[:space:]│|╭╮╰╯─]+$/, "", s)
      sub(/^[[:space:]]+/, "", s)
      return s
    }
    {
      line = $0
      gsub(/\r/, "", line)

      if (line ~ /CLAUDE[[:space:]]+AND[[:space:]]+GPT/) {
        grp = "claude"
        metric = ""
      } else if (line ~ /GEMINI/ && line !~ /CLAUDE/) {
        grp = "gemini"
        metric = ""
      }

      if (grp != "") {
        if (line ~ /Weekly[[:space:]]+Limit[[:space:]]+Remaining/) {
          metric = "weekly"
        } else if (line ~ /Five[[:space:]]+Hour[[:space:]]+Limit[[:space:]]+Remaining/) {
          metric = "five_hour"
        }

        if (metric != "") {
          key = grp "_" metric
          if (!(key in pct) && match(line, /[0-9]+(\.[0-9]+)?%/)) {
            val = substr(line, RSTART, RLENGTH - 1)
            pct[key] = val
          }
          if (!(key in rst) && match(line, /Refreshes[[:space:]]+in[[:space:]]+/)) {
            val = substr(line, RSTART + RLENGTH)
            val = trim(val)
            if (val != "") {
              rst[key] = val
            }
          }
        }
      }
    }
    END {
      req[1] = "gemini_five_hour"
      req[2] = "gemini_weekly"
      req[3] = "claude_five_hour"
      req[4] = "claude_weekly"
      for (i = 1; i <= 4; i++) {
        k = req[i]
        if (!(k in pct) || !(k in rst) || pct[k] == "" || rst[k] == "") {
          exit 1
        }
      }
      printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n",
        pct["gemini_five_hour"], rst["gemini_five_hour"],
        pct["gemini_weekly"], rst["gemini_weekly"],
        pct["claude_five_hour"], rst["claude_five_hour"],
        pct["claude_weekly"], rst["claude_weekly"]
    }
  ' <<< "$tela"
}

ler_conta() {
  local conta="$1"
  local perfil_home="$2"
  local timeout_sec="$3"
  local cotas_dir="$4"
  local salvar_arq="$5"

  local sess_conta="${conta//./_}"
  local sess="agy-cota-${sess_conta}-$$"
  CURRENT_TMUX_SESS="$sess"
  tmux kill-session -t "=$sess" 2>/dev/null || true

  if ! tmux new-session -d -s "$sess" -x 200 -y 50 env "HOME=$perfil_home" "$AGY_BIN" 2>/dev/null; then
    CURRENT_TMUX_SESS=""
    printf 'Erro: falha ao iniciar sessao tmux para conta %s\n' "$conta" >&2
    return 1
  fi

  local start_ts now_ts
  start_ts="$(date +%s)"
  local sent_usage=0
  local parsed=""
  local tela=""

  while true; do
    tela="$(tmux capture-pane -p -t "=$sess:" 2>/dev/null || true)"

    if [[ -n "$tela" ]] && parsed="$(extrair_metricas_usage "$tela" 2>/dev/null)"; then
      break
    fi

    if [[ "$sent_usage" -eq 0 ]] && [[ -n "${tela//[[:space:]]/}" ]]; then
      tmux send-keys -t "=$sess:" -l -- "/usage" 2>/dev/null || true
      tmux send-keys -t "=$sess:" Enter 2>/dev/null || true
      sent_usage=1
    fi

    now_ts="$(date +%s)"
    if [[ $((now_ts - start_ts)) -ge "$timeout_sec" ]]; then
      cleanup_tmux
      printf 'Erro: timeout (%ss) ao ler /usage da conta %s\n' "$timeout_sec" "$conta" >&2
      return 1
    fi

    sleep 0.2
  done

  cleanup_tmux

  local g5_pct g5_rst gw_pct gw_rst c5_pct c5_rst cw_pct cw_rst
  IFS=$'\t' read -r g5_pct g5_rst gw_pct gw_rst c5_pct c5_rst cw_pct cw_rst <<< "$parsed"

  if ! mkdir -p "$cotas_dir"; then
    printf 'Erro: falha ao criar diretorio de cotas %s\n' "$cotas_dir" >&2
    return 1
  fi
  local dest_file="$cotas_dir/${conta}.json"
  local bloqueada_json="null"
  if [[ -f "$dest_file" ]]; then
    local existing_blk=""
    if existing_blk="$(jq -c 'if has("bloqueada_ate") then .bloqueada_ate else null end' "$dest_file" 2>/dev/null)" && [[ -n "$existing_blk" ]]; then
      bloqueada_json="$existing_blk"
    fi
  fi

  local agora
  agora="$(date -Iseconds)"
  local tmp_file=""
  if ! tmp_file="$(mktemp "${dest_file}.tmp.XXXXXX")"; then
    printf 'Erro: falha ao criar arquivo temporario para %s\n' "$conta" >&2
    return 1
  fi

  if ! jq -n \
    --arg conta "$conta" \
    --arg atualizado_em "$agora" \
    --argjson g5_pct "$g5_pct" \
    --arg g5_rst "$g5_rst" \
    --argjson gw_pct "$gw_pct" \
    --arg gw_rst "$gw_rst" \
    --argjson c5_pct "$c5_pct" \
    --arg c5_rst "$c5_rst" \
    --argjson cw_pct "$cw_pct" \
    --arg cw_rst "$cw_rst" \
    --argjson bloqueada_ate "$bloqueada_json" \
    '{
      conta: $conta,
      atualizado_em: $atualizado_em,
      gemini: {
        five_hour_pct: $g5_pct,
        five_hour_reset: $g5_rst,
        weekly_pct: $gw_pct,
        weekly_reset: $gw_rst
      },
      claude_and_gpt: {
        five_hour_pct: $c5_pct,
        five_hour_reset: $c5_rst,
        weekly_pct: $cw_pct,
        weekly_reset: $cw_rst
      },
      bloqueada_ate: $bloqueada_ate
    }' > "$tmp_file"; then
    rm -f "$tmp_file"
    printf 'Erro: falha ao gerar JSON de cota para %s\n' "$conta" >&2
    return 1
  fi

  if ! mv -f "$tmp_file" "$dest_file"; then
    rm -f "$tmp_file"
    printf 'Erro: falha ao gravar cota em %s\n' "$dest_file" >&2
    return 1
  fi

  if [[ -n "$salvar_arq" ]]; then
    if ! mkdir -p "$(dirname "$salvar_arq")" || ! cp "$dest_file" "$salvar_arq"; then
      printf 'Erro: falha ao copiar cota para %s\n' "$salvar_arq" >&2
      return 1
    fi
  fi

  printf '%s gemini_5h=%s%% gemini_sem=%s%% claude_5h=%s%% claude_sem=%s%%\n' \
    "$conta" "$g5_pct" "$gw_pct" "$c5_pct" "$cw_pct"
  return 0
}

cmd_ler() {
  local conta_arg=""
  local salvar_arq=""
  local timeout_raw="20s"

  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      --salvar=*)
        salvar_arq="${1#*=}"
        [[ -n "$salvar_arq" ]] || erro_uso "--salvar nao pode ser vazio"
        shift
        ;;
      --salvar)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --salvar"
        salvar_arq="$2"
        [[ -n "$salvar_arq" ]] || erro_uso "--salvar nao pode ser vazio"
        shift 2
        ;;
      --timeout=*)
        timeout_raw="${1#*=}"
        shift
        ;;
      --timeout)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --timeout"
        timeout_raw="$2"
        shift 2
        ;;
      -*)
        erro_uso "opcao desconhecida: $1"
        ;;
      *)
        if [[ -n "$conta_arg" ]]; then
          erro_uso "argumento inesperado: $1"
        fi
        conta_arg="$1"
        shift
        ;;
    esac
  done

  local timeout_sec
  timeout_sec="$(parse_timeout_segundos "$timeout_raw")"

  local orq_dir=""
  orq_dir="$(resolve_orq_dir)" || erro_uso "ORQ_DIR nao definido e fora de repositorio git"

  local contas=()
  if [[ -n "$conta_arg" ]]; then
    validar_conta_nome "$conta_arg"
    "$SCRIPT_DIR/contas.sh" home "$conta_arg" >/dev/null || exit $?
    contas=("$conta_arg")
  else
    local c=""
    while IFS= read -r c; do
      [[ -n "$c" ]] && contas+=("$c")
    done < <("$SCRIPT_DIR/contas.sh" listar)
    if [[ ${#contas[@]} -eq 0 ]]; then
      erro_uso "nenhuma conta configurada"
    fi
    if [[ -n "$salvar_arq" && ${#contas[@]} -gt 1 ]]; then
      erro_uso "--salvar requer uma conta especifica quando ha multiplas contas"
    fi
  fi

  local cotas_dir="$orq_dir/cotas"
  trap cleanup_tmux EXIT
  trap 'cleanup_tmux; exit 130' INT
  trap 'cleanup_tmux; exit 143' TERM
  local falhou=0
  local c=""
  for c in "${contas[@]}"; do
    local perfil_home=""
    perfil_home="$("$SCRIPT_DIR/contas.sh" home "$c")" || exit $?
    if ! ler_conta "$c" "$perfil_home" "$timeout_sec" "$cotas_dir" "$salvar_arq"; then
      falhou=1
    fi
  done

  if [[ "$falhou" -ne 0 ]]; then
    return 1
  fi
  return 0
}

cmd_delta() {
  local id=""
  local conta=""
  local antes=""
  local depois=""
  local tarefas_raw=""

  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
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
      --conta=*)
        conta="${1#*=}"
        shift
        ;;
      --conta)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --conta"
        conta="$2"
        shift 2
        ;;
      --antes=*)
        antes="${1#*=}"
        shift
        ;;
      --antes)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --antes"
        antes="$2"
        shift 2
        ;;
      --depois=*)
        depois="${1#*=}"
        shift
        ;;
      --depois)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --depois"
        depois="$2"
        shift 2
        ;;
      --tarefas=*)
        tarefas_raw="${1#*=}"
        [[ -n "$tarefas_raw" ]] || erro_uso "--tarefas nao pode ser vazio"
        shift
        ;;
      --tarefas)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --tarefas"
        tarefas_raw="$2"
        [[ -n "$tarefas_raw" ]] || erro_uso "--tarefas nao pode ser vazio"
        shift 2
        ;;
      *)
        erro_uso "opcao desconhecida ou argumento inesperado: $1"
        ;;
    esac
  done

  [[ -n "$id" ]] || erro_uso "--id e obrigatorio"
  [[ -n "$conta" ]] || erro_uso "--conta e obrigatorio"
  [[ -n "$antes" ]] || erro_uso "--antes e obrigatorio"
  [[ -n "$depois" ]] || erro_uso "--depois e obrigatorio"

  validar_id "$id" "id"
  validar_conta_nome "$conta"

  [[ -f "$antes" && -r "$antes" ]] || erro_uso "arquivo --antes nao encontrado: $antes"
  [[ -f "$depois" && -r "$depois" ]] || erro_uso "arquivo --depois nao encontrado: $depois"

  local orq_dir=""
  orq_dir="$(resolve_orq_dir)" || erro_uso "ORQ_DIR nao definido e fora de repositorio git"

  local tarefas=()
  if [[ -n "$tarefas_raw" ]]; then
    local t=""
    IFS=',' read -r -a tarefas <<< "$tarefas_raw"
    [[ ${#tarefas[@]} -gt 0 ]] || erro_uso "--tarefas nao pode ser vazio"
    for t in "${tarefas[@]}"; do
      validar_id "$t" "tarefa"
    done
  else
    tarefas=("$id")
  fi

  local n="${#tarefas[@]}"
  local tarefas_json=""
  tarefas_json="$(printf '%s\n' "${tarefas[@]}" | jq -R . | jq -s .)"

  local jq_valid='
    (.gemini | type == "object") and
    (.claude_and_gpt | type == "object") and
    (.gemini.five_hour_pct | type == "number") and
    (.gemini.weekly_pct | type == "number") and
    (.claude_and_gpt.five_hour_pct | type == "number") and
    (.claude_and_gpt.weekly_pct | type == "number")
  '
  if ! jq -e "$jq_valid" "$antes" >/dev/null 2>&1; then
    erro_uso "JSON invalido ou campos numericos ausentes em --antes: $antes"
  fi
  if ! jq -e "$jq_valid" "$depois" >/dev/null 2>&1; then
    erro_uso "JSON invalido ou campos numericos ausentes em --depois: $depois"
  fi

  local cotas_dir="$orq_dir/cotas"
  mkdir -p "$cotas_dir"
  local consumo_file="$cotas_dir/consumo.jsonl"
  local agora
  agora="$(date -Iseconds)"

  local linhas_jsonl=""
  linhas_jsonl="$(jq -c -n \
    --arg id "$id" \
    --arg conta "$conta" \
    --arg agora "$agora" \
    --argjson n "$n" \
    --argjson tarefas "$tarefas_json" \
    --slurpfile a "$antes" \
    --slurpfile d "$depois" \
    '
      def r2: ((. * 100) | round) / 100;
      def pos_delta(x; y): if (x - y) > 0 then ((x - y) | r2) else 0 end;
      ($a[0]) as $ant |
      ($d[0]) as $dep |
      pos_delta($ant.gemini.five_hour_pct; $dep.gemini.five_hour_pct) as $jg5 |
      pos_delta($ant.gemini.weekly_pct; $dep.gemini.weekly_pct) as $jgs |
      pos_delta($ant.claude_and_gpt.five_hour_pct; $dep.claude_and_gpt.five_hour_pct) as $jc5 |
      pos_delta($ant.claude_and_gpt.weekly_pct; $dep.claude_and_gpt.weekly_pct) as $jcs |
      (($jg5 / $n) | r2) as $tg5 |
      (($jgs / $n) | r2) as $tgs |
      (($jc5 / $n) | r2) as $tc5 |
      (($jcs / $n) | r2) as $tcs |
      $tarefas[] | {
        id: $id,
        tarefa: .,
        conta: $conta,
        registrado_em: $agora,
        total_tarefas: $n,
        fracao: ("1/" + ($n | tostring)),
        gemini_5h: $tg5,
        gemini_sem: $tgs,
        claude_5h: $tc5,
        claude_sem: $tcs,
        janela_gemini_5h: $jg5,
        janela_gemini_sem: $jgs,
        janela_claude_5h: $jc5,
        janela_claude_sem: $jcs
      }
    ')"

  printf '%s\n' "$linhas_jsonl" >> "$consumo_file"

  local resumo=""
  resumo="$(printf '%s\n' "$linhas_jsonl" | head -n 1 | jq -r \
    '"\(.id) conta=\(.conta) tarefas=\(.total_tarefas) gemini_5h=\(.janela_gemini_5h)% gemini_sem=\(.janela_gemini_sem)% claude_5h=\(.janela_claude_5h)% claude_sem=\(.janela_claude_sem)%"')"
  printf '%s\n' "$resumo"
  return 0
}

main() {
  if [[ $# -eq 0 ]]; then
    erro_uso "subcomando obrigatorio (ler ou delta)"
  fi

  case "$1" in
    -h|--help)
      uso
      exit 0
      ;;
    ler)
      shift
      cmd_ler "$@"
      ;;
    delta)
      shift
      cmd_delta "$@"
      ;;
    *)
      erro_uso "subcomando invalido: $1"
      ;;
  esac
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
