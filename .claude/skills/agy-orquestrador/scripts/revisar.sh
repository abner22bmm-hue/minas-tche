#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SK_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
CONTAS_SH="$SCRIPT_DIR/contas.sh"

AGY_BIN="${AGY_BIN:-agy}"

uso() {
  cat <<'EOF'
Uso:
  revisar.sh --id ID --dir D --base REF [--conta C|auto] [--modelo M] [--escopo codigo|doc|triagem|auto] [--brief F] [--timeout 30m] [--sem-fallback]
  revisar.sh --lote LEVA_ID --base REF --tarefas ID1,ID2,... [--conta C|auto] [--modelo M] [--timeout 30m] [--sem-fallback]
  revisar.sh -h | --help

Executa revisão independente via agy (modo individual ou revisão única em lote).

Opções (modo individual):
  --id ID              Identificador da tarefa
  --dir D              Diretório (worktree) onde rodar a revisão
  --base REF           Referência git base para comparar BASE..HEAD
  --escopo ESCOPO      codigo (padrão), doc, triagem ou auto
  --brief F            Caminho explícito do brief da tarefa

Opções (modo lote):
  --lote LEVA_ID       Identificador da leva para revisão em lote
  --base REF           Referência git base comum das tarefas
  --tarefas LISTA      IDs separados por vírgula (branches agente/<ID>)

Opções comuns:
  --conta CONTA        Conta configurada ou auto (padrão: auto, inicia na primeira elegível)
  --modelo MODELO      Modelo do agy (padrão: papel revisor/revisor_doc da conta, ex.: gemini-4-neon-high)
  --timeout DUR        Timeout passado ao agy (padrão: 30m)
  --sem-fallback       Desativa fallback automático para outras contas em falha/cota
  -h, --help           Mostra esta ajuda e sai com código 0

Códigos de saída:
  0   VEREDITO: PASS
  1   VEREDITO: FAIL (ou template ausente)
  2   Sem veredito válido (NENHUM)
  3   Cota esgotada
  64  Erro de uso / argumentos inválidos
EOF
}

erro_uso() {
  printf 'Erro: %s\n' "$*" >&2
  uso >&2
  exit 64
}

validar_id() {
  local val="$1"
  if [[ -z "$val" || "$val" == "." || "$val" == ".." || ! "$val" =~ ^[A-Za-z0-9._-]+$ ]]; then
    erro_uso "ID inválido: '$val' (permitido: [A-Za-z0-9._-]+, exceto '.' e '..')"
  fi
}

validar_modelo_permitido() {
  local modelo="$1"
  if [[ "$modelo" == claude-* || "$modelo" == gpt-* ]]; then
    erro_uso "modelo proibido: '$modelo' (modelos claude- e gpt- não são permitidos)"
  fi
}

validar_base() {
  local base="$1"
  [[ -n "$base" ]] || erro_uso "--base é obrigatório"
  if [[ "$base" == -* ]]; then
    erro_uso "referência base inválida: '$base' (não pode começar com '-')"
  fi
}

resolver_caminho_env() {
  local raw="$1" base="$2"
  case "$raw" in
    /*) printf '%s\n' "$raw" ;;
    *) printf '%s\n' "$base/$raw" ;;
  esac
}

resolver_contexto() {
  local ref_dir="${1:-$PWD}"
  local common_dir=""
  if common_dir="$(git -C "$ref_dir" rev-parse --git-common-dir 2>/dev/null)" && [[ -n "$common_dir" ]]; then
    MAIN_ROOT="$(cd "$ref_dir" && cd "$common_dir/.." && pwd -P)"
  elif common_dir="$(git rev-parse --git-common-dir 2>/dev/null)" && [[ -n "$common_dir" ]]; then
    MAIN_ROOT="$(cd "$common_dir/.." && pwd -P)"
  else
    MAIN_ROOT=""
  fi

  if [[ -n "${ORQ_DIR:-}" ]]; then
    ORQ_DIR_PATH="$(resolver_caminho_env "$ORQ_DIR" "$PWD")"
  elif [[ -n "$MAIN_ROOT" ]]; then
    ORQ_DIR_PATH="$MAIN_ROOT/.orq"
  else
    erro_uso "ORQ_DIR não definido e não foi possível detectar a raiz do repositório git"
  fi

  if [[ -n "${ORQ_CONFIG:-}" ]]; then
    ORQ_CONFIG_PATH="$(resolver_caminho_env "$ORQ_CONFIG" "$PWD")"
  else
    ORQ_CONFIG_PATH="$ORQ_DIR_PATH/config.json"
  fi

  if [[ -e "$ORQ_CONFIG_PATH" ]]; then
    if [[ ! -f "$ORQ_CONFIG_PATH" ]] || ! jq -e 'type == "object"' "$ORQ_CONFIG_PATH" >/dev/null 2>&1; then
      erro_uso "ORQ_CONFIG inválido: $ORQ_CONFIG_PATH"
    fi
  fi
}

ler_config_str() {
  local campo="$1"
  if [[ -f "$ORQ_CONFIG_PATH" ]]; then
    jq -r --arg k "$campo" '.[$k] // "" | if type == "string" then . else "" end' "$ORQ_CONFIG_PATH"
  else
    printf ''
  fi
}

resolver_briefs_dir() {
  if [[ -n "${ORQ_BRIEFS_DIR:-}" ]]; then
    resolver_caminho_env "$ORQ_BRIEFS_DIR" "$PWD"
    return
  fi
  local cfg_briefs
  cfg_briefs="$(ler_config_str "briefs_dir")"
  if [[ -n "$cfg_briefs" ]]; then
    local base_cfg="${MAIN_ROOT:-$PWD}"
    resolver_caminho_env "$cfg_briefs" "$base_cfg"
  else
    printf '%s\n' "$ORQ_DIR_PATH/briefs"
  fi
}

resolver_relatorios_dir() {
  if [[ -n "${ORQ_RELATORIOS_DIR:-}" ]]; then
    resolver_caminho_env "$ORQ_RELATORIOS_DIR" "$PWD"
    return
  fi
  local cfg_rel
  cfg_rel="$(ler_config_str "relatorios_dir")"
  if [[ -n "$cfg_rel" ]]; then
    local base_cfg="${MAIN_ROOT:-$PWD}"
    resolver_caminho_env "$cfg_rel" "$base_cfg"
  else
    printf '%s\n' "$ORQ_DIR_PATH/relatorios"
  fi
}

# Substituição literal em passagem única para evitar reexpansão e metacaracteres de sed.
substituir_placeholders() {
  local rest="$1"
  local val_id="$2"
  local val_base="$3"
  local val_brief="$4"
  local val_relatorio="$5"
  local out=""

  while [[ "$rest" == *"{{"* ]]; do
    out+="${rest%%"{{"*}"
    rest="${rest#*"{{"}"
    case "$rest" in
      "ID}}"*)
        out+="$val_id"
        rest="${rest#"ID}}"}"
        ;;
      "BASE}}"*)
        out+="$val_base"
        rest="${rest#"BASE}}"}"
        ;;
      "BRIEF}}"*)
        out+="$val_brief"
        rest="${rest#"BRIEF}}"}"
        ;;
      "RELATORIO}}"*)
        out+="$val_relatorio"
        rest="${rest#"RELATORIO}}"}"
        ;;
      *)
        out+="{{"
        ;;
    esac
  done
  out+="$rest"
  printf '%s' "$out"
}

substituir_placeholders_lote() {
  local rest="$1"
  local val_leva="$2"
  local val_base="$3"
  local val_bloco="$4"
  local out=""

  while [[ "$rest" == *"{{"* ]]; do
    out+="${rest%%"{{"*}"
    rest="${rest#*"{{"}"
    case "$rest" in
      "LEVA_ID}}"*)
        out+="$val_leva"
        rest="${rest#"LEVA_ID}}"}"
        ;;
      "BASE}}"*)
        out+="$val_base"
        rest="${rest#"BASE}}"}"
        ;;
      "BLOCO_TAREFAS}}"*)
        out+="$val_bloco"
        rest="${rest#"BLOCO_TAREFAS}}"}"
        ;;
      *)
        out+="{{"
        ;;
    esac
  done
  out+="$rest"
  printf '%s' "$out"
}

ler_arquivo_ou_nota() {
  local caminho="$1"
  local padrao="$2"
  if [[ -f "$caminho" ]]; then
    cat "$caminho"
  else
    printf '%s' "$padrao"
  fi
}

chamar_contas() {
  ORQ_DIR="$ORQ_DIR_PATH" ORQ_CONFIG="$ORQ_CONFIG_PATH" "$CONTAS_SH" "$@"
}

conta_bloqueada_cota() {
  local conta="$1"
  local cota_file="$ORQ_DIR_PATH/cotas/${conta}.json"
  [[ -f "$cota_file" ]] || return 1

  local bloqueada_ate=""
  bloqueada_ate="$(jq -r '.bloqueada_ate // empty' "$cota_file" 2>/dev/null || true)"
  [[ -n "$bloqueada_ate" ]] || return 1

  local bloq_epoch now_epoch
  bloq_epoch="$(date -d "$bloqueada_ate" +%s 2>/dev/null || echo "")"
  [[ -n "$bloq_epoch" ]] || return 1
  now_epoch="$(date +%s)"
  [[ "$bloq_epoch" -gt "$now_epoch" ]]
}

registrar_bloqueio_cota() {
  local conta="$1"
  local reset_seg="$2"
  [[ -n "$reset_seg" ]] || return 0
  [[ "$reset_seg" =~ ^[0-9]+$ ]] || return 0

  local cota_dir="$ORQ_DIR_PATH/cotas"
  local cota_file="$cota_dir/${conta}.json"
  mkdir -p "$cota_dir"

  local now_epoch bloq_epoch bloq_iso tmp_file
  now_epoch="$(date +%s)"
  bloq_epoch=$((now_epoch + reset_seg))
  bloq_iso="$(date -d "@$bloq_epoch" -Iseconds)"
  tmp_file="$(mktemp "$cota_dir/.tmp-${conta}.XXXXXX")"

  if [[ -f "$cota_file" ]] && jq -e 'type == "object"' "$cota_file" >/dev/null 2>&1; then
    jq --arg b "$bloq_iso" '.bloqueada_ate = $b' "$cota_file" >"$tmp_file"
  else
    jq -n --arg b "$bloq_iso" '{bloqueada_ate: $b}' >"$tmp_file"
  fi
  mv -f "$tmp_file" "$cota_file"
}

extrair_reset_segundos() {
  local texto="$1"
  if [[ "$texto" =~ Resets[[:space:]]+in[[:space:]]+(([0-9]+)h)?[[:space:]]*(([0-9]+)m)?[[:space:]]*(([0-9]+)s)? ]]; then
    local h="${BASH_REMATCH[2]:-0}"
    local m="${BASH_REMATCH[4]:-0}"
    local s="${BASH_REMATCH[6]:-0}"
    if [[ -n "${BASH_REMATCH[2]:-}" || -n "${BASH_REMATCH[4]:-}" || -n "${BASH_REMATCH[6]:-}" ]]; then
      printf '%d\n' $(( 10#$h * 3600 + 10#$m * 60 + 10#$s ))
      return 0
    fi
  fi
  return 1
}

analisar_erro_agy() {
  local log_file="$1"
  PARSED_COTA_ESGOTADA=false
  PARSED_SEM_LOGIN=false
  PARSED_ERROR_CODE=""
  PARSED_RETRYABLE=""
  PARSED_RESET_SEGUNDOS=""

  local encontrou_json=0
  local line json_cand=""
  while IFS= read -r line || [[ -n "$line" ]]; do
    json_cand=""
    if [[ "$line" =~ ^[[:space:]]*AGY_ERROR[[:space:]]*:?[[:space:]]*(\{.*\})[[:space:]]*$ ]]; then
      json_cand="${BASH_REMATCH[1]}"
    elif [[ "$line" =~ ^[[:space:]]*(\{.*\})[[:space:]]*$ ]]; then
      if printf '%s\n' "${BASH_REMATCH[1]}" | jq -e 'type == "object" and has("error_code")' >/dev/null 2>&1; then
        json_cand="${BASH_REMATCH[1]}"
      fi
    fi

    if [[ -n "$json_cand" ]] && printf '%s\n' "$json_cand" | jq -e 'type == "object"' >/dev/null 2>&1; then
      encontrou_json=1
      local ec ret reset_num msg
      ec="$(printf '%s\n' "$json_cand" | jq -r 'if (.error_code | type) == "number" then .error_code else empty end')"
      ret="$(printf '%s\n' "$json_cand" | jq -r 'if (.retryable | type) == "boolean" then .retryable else empty end')"
      reset_num="$(printf '%s\n' "$json_cand" | jq -r 'if (.reset_segundos | type) == "number" then (.reset_segundos | floor) else empty end')"
      msg="$(printf '%s\n' "$json_cand" | jq -r '[.. | strings] | join(" ")')"

      [[ -n "$ec" ]] && PARSED_ERROR_CODE="$ec"
      [[ -n "$ret" ]] && PARSED_RETRYABLE="$ret"

      if [[ -z "$reset_num" ]]; then
        reset_num="$(extrair_reset_segundos "$msg" || true)"
      fi
      if [[ -n "$reset_num" ]]; then
        PARSED_RESET_SEGUNDOS="$reset_num"
      fi

      if [[ "$ec" == "429" ]] || printf '%s\n' "$msg" | grep -qiE 'quota|RESOURCE_EXHAUSTED'; then
        PARSED_COTA_ESGOTADA=true
      fi
    fi
  done < <(tr -d '\r' <"$log_file")

  if [[ "$encontrou_json" -eq 0 ]]; then
    if grep -qiE 'RESOURCE_EXHAUSTED|Third-party quota reached|quota exceeded|Error:? 429' "$log_file"; then
      PARSED_COTA_ESGOTADA=true
    fi
    if [[ "$PARSED_COTA_ESGOTADA" == true && -z "$PARSED_RESET_SEGUNDOS" ]]; then
      local full_txt
      full_txt="$(tr -d '\r' <"$log_file")"
      PARSED_RESET_SEGUNDOS="$(extrair_reset_segundos "$full_txt" || true)"
    fi
  fi

  if grep -qiE 'sign in' "$log_file"; then
    PARSED_SEM_LOGIN=true
  fi
}

determinar_papel() {
  local escopo="$1"
  local dir="$2"
  local base="$3"

  case "$escopo" in
    codigo)
      printf 'revisor\n'
      ;;
    doc|triagem)
      printf 'revisor_doc\n'
      ;;
    auto)
      local diff_out=""
      if diff_out="$(git -C "$dir" diff --name-only "${base}..HEAD" -- 2>/dev/null)" && [[ -n "$diff_out" ]]; then
        local somente_doc=1 arq
        while IFS= read -r arq || [[ -n "$arq" ]]; do
          [[ -n "$arq" ]] || continue
          case "$arq" in
            *.md|*.txt) ;;
            *)
              somente_doc=0
              break
              ;;
          esac
        done <<<"$diff_out"
        if [[ "$somente_doc" -eq 1 ]]; then
          printf 'revisor_doc\n'
          return 0
        fi
      fi
      printf 'revisor\n'
      ;;
    *)
      erro_uso "escopo inválido: '$escopo' (válidos: codigo, doc, triagem, auto)"
      ;;
  esac
}

montar_candidatos() {
  local conta_arg="$1"
  local papel="$2"
  local modelo_arg="$3"
  local sem_fallback="$4"

  CAND_CONTAS=()
  CAND_MODELOS=()

  local -a todas_contas=()
  local contas_out="" c
  contas_out="$(chamar_contas listar)" || exit $?
  while IFS= read -r c || [[ -n "$c" ]]; do
    [[ -n "$c" ]] && todas_contas+=("$c")
  done <<<"$contas_out"

  if [[ ${#todas_contas[@]} -eq 0 ]]; then
    erro_uso "nenhuma conta configurada"
  fi

  if [[ -n "$modelo_arg" ]]; then
    validar_modelo_permitido "$modelo_arg"
  fi

  if [[ "$conta_arg" != "auto" ]]; then
    # Valida conta explícita (exit 64 se inválida)
    chamar_contas home "$conta_arg" >/dev/null || exit $?
    local m_explicit=""
    if [[ -n "$modelo_arg" ]]; then
      m_explicit="$modelo_arg"
    else
      local rc_m=0
      m_explicit="$(chamar_contas modelo "$conta_arg" "$papel")" || rc_m=$?
      if [[ "$rc_m" -eq 64 ]]; then
        exit 64
      elif [[ "$rc_m" -ne 0 || -z "$m_explicit" ]]; then
        erro_uso "conta '$conta_arg' não possui modelo configurado para o papel '$papel'"
      fi
      validar_modelo_permitido "$m_explicit"
    fi
    CAND_CONTAS+=("$conta_arg")
    CAND_MODELOS+=("$m_explicit")

    if [[ "$sem_fallback" -eq 1 ]]; then
      return 0
    fi

    for c in "${todas_contas[@]}"; do
      [[ "$c" == "$conta_arg" ]] && continue
      if conta_bloqueada_cota "$c"; then
        continue
      fi
      local m_fb=""
      if [[ -n "$modelo_arg" ]]; then
        m_fb="$modelo_arg"
      else
        local rc_fb=0
        m_fb="$(chamar_contas modelo "$c" "$papel" 2>/dev/null)" || rc_fb=$?
        if [[ "$rc_fb" -eq 64 ]]; then
          exit 64
        elif [[ "$rc_fb" -ne 0 || -z "$m_fb" ]]; then
          continue
        fi
        validar_modelo_permitido "$m_fb"
      fi
      CAND_CONTAS+=("$c")
      CAND_MODELOS+=("$m_fb")
    done
    return 0
  fi

  # --conta auto: filtra por papel e bloqueada_ate futuro
  local -a elegiveis_papel_c=()
  local -a elegiveis_papel_m=()
  for c in "${todas_contas[@]}"; do
    local m_c=""
    if [[ -n "$modelo_arg" ]]; then
      m_c="$modelo_arg"
    else
      local rc_c=0
      m_c="$(chamar_contas modelo "$c" "$papel" 2>/dev/null)" || rc_c=$?
      if [[ "$rc_c" -eq 64 ]]; then
        exit 64
      elif [[ "$rc_c" -ne 0 || -z "$m_c" ]]; then
        continue
      fi
      validar_modelo_permitido "$m_c"
    fi
    elegiveis_papel_c+=("$c")
    elegiveis_papel_m+=("$m_c")
  done

  if [[ ${#elegiveis_papel_c[@]} -eq 0 ]]; then
    erro_uso "nenhuma conta possui modelo configurado para o papel '$papel'"
  fi

  local i
  for ((i = 0; i < ${#elegiveis_papel_c[@]}; i++)); do
    c="${elegiveis_papel_c[$i]}"
    if ! conta_bloqueada_cota "$c"; then
      CAND_CONTAS+=("$c")
      CAND_MODELOS+=("${elegiveis_papel_m[$i]}")
      if [[ "$sem_fallback" -eq 1 ]]; then
        break
      fi
    fi
  done
}

executar_agy() {
  local conta="$1"
  local modelo="$2"
  local cwd_dir="$3"
  local timeout_val="$4"
  local prompt="$5"
  local out_file="$6"

  local perfil_home=""
  perfil_home="$(chamar_contas home "$conta")" || return 64

  local rc=0
  set +e
  (
    cd "$cwd_dir"
    HOME="$perfil_home" "$AGY_BIN" \
      --model "$modelo" \
      --dangerously-skip-permissions \
      --output-format text \
      --print-timeout "$timeout_val" \
      -p="$prompt"
  ) >"$out_file" 2>&1
  rc=$?
  set -e
  return "$rc"
}

extrair_veredito_global() {
  local arquivo="$1"
  local ultima=""
  ultima="$(tr -d '\r' <"$arquivo" | grep -E '^VEREDITO: (PASS|FAIL)[[:space:]]*$' | tail -n 1 || true)"
  if [[ "$ultima" == "VEREDITO: PASS"* ]]; then
    printf 'PASS\n'
  elif [[ "$ultima" == "VEREDITO: FAIL"* ]]; then
    printf 'FAIL\n'
  else
    printf 'NENHUM\n'
  fi
}

extrair_veredito_tarefa() {
  local arquivo="$1"
  local tid="$2"
  local prefixo="VEREDITO_TAREFA ${tid}:"
  local res=""
  res="$(tr -d '\r' <"$arquivo" | awk -v p="$prefixo" '
    index($0, p " ") == 1 {
      rest = substr($0, length(p) + 2)
      sub(/[[:space:]]+$/, "", rest)
      if (rest == "PASS" || rest == "FAIL") {
        last = rest
      }
    }
    END { if (last != "") print last; else print "NENHUM" }
  ')"
  printf '%s\n' "$res"
}

WT_LOTE_PATH=""
MAIN_ROOT_LOTE=""
cleanup_lote() {
  if [[ -n "${WT_LOTE_PATH:-}" && -n "${MAIN_ROOT_LOTE:-}" ]]; then
    git -C "$MAIN_ROOT_LOTE" worktree remove --force "$WT_LOTE_PATH" >/dev/null 2>&1 || true
    rm -rf "$WT_LOTE_PATH" 2>/dev/null || true
    git -C "$MAIN_ROOT_LOTE" worktree prune >/dev/null 2>&1 || true
  fi
}

executar_individual() {
  local id="$1" dir="$2" base="$3" conta_arg="$4" modelo_arg="$5"
  local escopo="$6" brief_arg="$7" timeout_val="$8" sem_fallback="$9"

  validar_id "$id"
  [[ -n "$dir" ]] || erro_uso "--dir é obrigatório no modo individual"
  validar_base "$base"
  [[ -d "$dir" ]] || erro_uso "--dir não existe ou não é diretório: $dir"
  dir="$(cd "$dir" && pwd)"

  if [[ -n "$brief_arg" ]]; then
    [[ -f "$brief_arg" ]] || erro_uso "brief não encontrado: $brief_arg"
  fi

  local template_file="$SK_DIR/templates/revisao.md"
  [[ -f "$template_file" ]] || {
    printf 'Erro: template não encontrado: %s\n' "$template_file" >&2
    exit 1
  }

  resolver_contexto "$dir"
  local briefs_dir relatorios_dir
  briefs_dir="$(resolver_briefs_dir)"
  relatorios_dir="$(resolver_relatorios_dir)"

  local papel
  papel="$(determinar_papel "$escopo" "$dir" "$base")"

  montar_candidatos "$conta_arg" "$papel" "$modelo_arg" "$sem_fallback"

  mkdir -p "$ORQ_DIR_PATH/revisoes"
  ORQ_DIR_PATH="$(cd "$ORQ_DIR_PATH" && pwd)"
  local revisao_file="$ORQ_DIR_PATH/revisoes/${id}.md"

  local brief_path=""
  if [[ -n "$brief_arg" ]]; then
    brief_path="$brief_arg"
  elif [[ -f "$briefs_dir/${id}.md" ]]; then
    brief_path="$briefs_dir/${id}.md"
  else
    brief_path="$dir/docs/briefs/${id}.md"
  fi

  local relatorio_path=""
  if [[ -f "$relatorios_dir/${id}.md" ]]; then
    relatorio_path="$relatorios_dir/${id}.md"
  else
    relatorio_path="$dir/docs/relatorios/${id}.md"
  fi

  local brief_txt relatorio_txt template_txt prompt
  brief_txt="$(ler_arquivo_ou_nota "$brief_path" "(arquivo não encontrado: docs/briefs/${id}.md)")"
  relatorio_txt="$(ler_arquivo_ou_nota "$relatorio_path" "(arquivo não encontrado: docs/relatorios/${id}.md)")"
  template_txt="$(cat "$template_file")"
  prompt="$(substituir_placeholders "$template_txt" "$id" "$base" "$brief_txt" "$relatorio_txt")"

  if [[ ${#CAND_CONTAS[@]} -eq 0 ]]; then
    printf 'Todas as contas elegíveis estão bloqueadas por cota.\n' >"$revisao_file"
    printf '%s VEREDITO=NENHUM revisao=%s\n' "$id" "$revisao_file"
    exit 3
  fi

  local veredito="NENHUM"
  local cota_final=false
  local i agy_exit=0
  for ((i = 0; i < ${#CAND_CONTAS[@]}; i++)); do
    local c_atual="${CAND_CONTAS[$i]}"
    local m_atual="${CAND_MODELOS[$i]}"
    agy_exit=0
    executar_agy "$c_atual" "$m_atual" "$dir" "$timeout_val" "$prompt" "$revisao_file" || agy_exit=$?

    veredito="$(extrair_veredito_global "$revisao_file")"
    cota_final=false

    if [[ "$agy_exit" -ne 0 || "$veredito" == "NENHUM" ]]; then
      if [[ "$agy_exit" -ne 0 ]]; then
        veredito="NENHUM"
      fi
      analisar_erro_agy "$revisao_file"
      if [[ "$PARSED_COTA_ESGOTADA" == true ]]; then
        cota_final=true
        veredito="NENHUM"
        if [[ -n "$PARSED_RESET_SEGUNDOS" ]]; then
          registrar_bloqueio_cota "$c_atual" "$PARSED_RESET_SEGUNDOS"
        fi
      fi
    fi

    if [[ "$agy_exit" -eq 0 && ( "$veredito" == "PASS" || "$veredito" == "FAIL" ) ]]; then
      break
    fi
  done

  if [[ "$cota_final" == true ]]; then
    printf '%s VEREDITO=NENHUM revisao=%s\n' "$id" "$revisao_file"
    exit 3
  fi

  printf '%s VEREDITO=%s revisao=%s\n' "$id" "$veredito" "$revisao_file"
  case "$veredito" in
    PASS) exit 0 ;;
    FAIL) exit 1 ;;
    *)    exit 2 ;;
  esac
}

ler_doc_tarefa_lote() {
  local subpasta="$1"
  local dir_prioritario="$2"
  local tid="$3"
  local wt_lote="$4"

  if [[ -f "$dir_prioritario/${tid}.md" ]]; then
    cat "$dir_prioritario/${tid}.md"
    return 0
  fi

  if [[ "$subpasta" == "relatorios" ]]; then
    if git -C "$wt_lote" cat-file -e "agente/${tid}:docs/${subpasta}/${tid}.md" 2>/dev/null; then
      git -C "$wt_lote" show "agente/${tid}:docs/${subpasta}/${tid}.md"
      return 0
    fi
    if [[ -n "$MAIN_ROOT" && -f "$MAIN_ROOT/docs/${subpasta}/${tid}.md" ]]; then
      cat "$MAIN_ROOT/docs/${subpasta}/${tid}.md"
      return 0
    fi
  else
    if [[ -n "$MAIN_ROOT" && -f "$MAIN_ROOT/docs/${subpasta}/${tid}.md" ]]; then
      cat "$MAIN_ROOT/docs/${subpasta}/${tid}.md"
      return 0
    fi
    if git -C "$wt_lote" cat-file -e "agente/${tid}:docs/${subpasta}/${tid}.md" 2>/dev/null; then
      git -C "$wt_lote" show "agente/${tid}:docs/${subpasta}/${tid}.md"
      return 0
    fi
  fi

  printf '(arquivo não encontrado: docs/%s/%s.md)' "$subpasta" "$tid"
}

gerar_revisao_tarefa_lote() {
  local tid="$1"
  local leva_id="$2"
  local veredito_t="$3"
  local lote_file="$4"
  local dest_file="$5"

  local itens=""
  itens="$(tr -d '\r' <"$lote_file" | awk -v tag="[$tid]" 'index($0, tag) > 0 { print }')"

  {
    printf '# Revisão em lote `%s` — tarefa `%s`\n\n' "$leva_id" "$tid"
    printf 'Arquivo completo da revisão: `%s`\n\n' "$lote_file"
    if [[ -n "$itens" ]]; then
      printf '## Apontamentos\n%s\n\n' "$itens"
    fi
    if [[ "$veredito_t" == "PASS" || "$veredito_t" == "FAIL" ]]; then
      printf 'VEREDITO: %s\n' "$veredito_t"
    else
      printf 'Sem veredito explícito para %s na revisão em lote.\n' "$tid"
    fi
  } >"$dest_file"
}

executar_lote() {
  local leva_id="$1" base="$2" tarefas_csv="$3" conta_arg="$4"
  local modelo_arg="$5" timeout_val="$6" sem_fallback="$7"

  validar_id "$leva_id"
  validar_base "$base"
  [[ -n "$tarefas_csv" ]] || erro_uso "--tarefas é obrigatório no modo --lote"

  local template_file="$SK_DIR/templates/revisao-lote.md"
  [[ -f "$template_file" ]] || {
    printf 'Erro: template não encontrado: %s\n' "$template_file" >&2
    exit 1
  }

  resolver_contexto "$PWD"
  if [[ -z "$MAIN_ROOT" ]]; then
    erro_uso "modo --lote deve ser executado dentro de um repositório git"
  fi

  local base_sha=""
  if ! base_sha="$(git -C "$MAIN_ROOT" rev-parse --verify "${base}^{commit}" 2>/dev/null)" || [[ -z "$base_sha" ]]; then
    erro_uso "referência base inválida: '$base'"
  fi

  local -a raw_tarefas=()
  local -a tarefas=()
  local tid
  IFS=',' read -r -a raw_tarefas <<<"$tarefas_csv"
  for tid in "${raw_tarefas[@]}"; do
    tid="${tid#"${tid%%[![:space:]]*}"}"
    tid="${tid%"${tid##*[![:space:]]}"}"
    [[ -n "$tid" ]] || continue
    validar_id "$tid"
    local ja_existe=0 ex
    for ex in "${tarefas[@]+"${tarefas[@]}"}"; do
      if [[ "$ex" == "$tid" ]]; then
        ja_existe=1
        break
      fi
    done
    if [[ "$ja_existe" -eq 1 ]]; then
      erro_uso "tarefa duplicada em --tarefas: '$tid'"
    fi
    if ! git -C "$MAIN_ROOT" rev-parse --verify "refs/heads/agente/${tid}^{commit}" >/dev/null 2>&1; then
      erro_uso "branch da tarefa não encontrada: agente/${tid}"
    fi
    tarefas+=("$tid")
  done

  if [[ ${#tarefas[@]} -eq 0 ]]; then
    erro_uso "--tarefas não contém nenhum ID válido"
  fi

  montar_candidatos "$conta_arg" "revisor" "$modelo_arg" "$sem_fallback"

  mkdir -p "$ORQ_DIR_PATH/revisoes" "$ORQ_DIR_PATH/wt"
  ORQ_DIR_PATH="$(cd "$ORQ_DIR_PATH" && pwd)"

  local revisao_lote_md="$ORQ_DIR_PATH/revisoes/lote-${leva_id}.md"
  local revisao_lote_json="$ORQ_DIR_PATH/revisoes/lote-${leva_id}.json"

  MAIN_ROOT_LOTE="$MAIN_ROOT"
  WT_LOTE_PATH="$ORQ_DIR_PATH/wt/_lote-${leva_id}"
  trap cleanup_lote EXIT

  if [[ -e "$WT_LOTE_PATH" ]]; then
    git -C "$MAIN_ROOT_LOTE" worktree remove --force "$WT_LOTE_PATH" >/dev/null 2>&1 || rm -rf "$WT_LOTE_PATH"
  fi
  git -C "$MAIN_ROOT_LOTE" worktree add -q --detach -- "$WT_LOTE_PATH" "$base_sha" >/dev/null

  local briefs_dir relatorios_dir
  briefs_dir="$(resolver_briefs_dir)"
  relatorios_dir="$(resolver_relatorios_dir)"

  local bloco_tarefas=""
  for tid in "${tarefas[@]}"; do
    local brief_txt relatorio_txt log_txt diff_txt
    brief_txt="$(ler_doc_tarefa_lote "briefs" "$briefs_dir" "$tid" "$WT_LOTE_PATH")"
    relatorio_txt="$(ler_doc_tarefa_lote "relatorios" "$relatorios_dir" "$tid" "$WT_LOTE_PATH")"
    log_txt="$(git -C "$WT_LOTE_PATH" log --oneline "${base_sha}..agente/${tid}" -- 2>/dev/null || true)"
    diff_txt="$(git -C "$WT_LOTE_PATH" diff "${base_sha}..agente/${tid}" -- 2>/dev/null || true)"
    [[ -n "$log_txt" ]] || log_txt="(sem commits em ${base}..agente/${tid})"
    [[ -n "$diff_txt" ]] || diff_txt="(diff vazio em ${base}..agente/${tid})"

    bloco_tarefas+="### Tarefa \`${tid}\`"$'\n\n'
    bloco_tarefas+="#### Brief"$'\n'
    bloco_tarefas+='```markdown'$'\n'"${brief_txt}"$'\n''```'$'\n\n'
    bloco_tarefas+="#### Relatório"$'\n'
    bloco_tarefas+='```markdown'$'\n'"${relatorio_txt}"$'\n''```'$'\n\n'
    bloco_tarefas+="#### Commits (\`${base}..agente/${tid}\`)"$'\n'
    bloco_tarefas+='```text'$'\n'"${log_txt}"$'\n''```'$'\n\n'
    bloco_tarefas+="#### Diff (\`${base}..agente/${tid}\`)"$'\n'
    bloco_tarefas+='```diff'$'\n'"${diff_txt}"$'\n''```'$'\n\n'
  done

  local template_txt prompt
  template_txt="$(cat "$template_file")"
  prompt="$(substituir_placeholders_lote "$template_txt" "$leva_id" "$base" "$bloco_tarefas")"

  local total_n="${#tarefas[@]}"
  local -a vereditos_t=()

  if [[ ${#CAND_CONTAS[@]} -eq 0 ]]; then
    printf 'Todas as contas elegíveis estão bloqueadas por cota.\n' >"$revisao_lote_md"
    for tid in "${tarefas[@]}"; do
      vereditos_t+=("NENHUM")
      gerar_revisao_tarefa_lote "$tid" "$leva_id" "NENHUM" "$revisao_lote_md" "$ORQ_DIR_PATH/revisoes/${tid}.md"
    done
    local tarefas_json_obj="{}" idx
    for ((idx = 0; idx < total_n; idx++)); do
      tarefas_json_obj="$(printf '%s\n' "$tarefas_json_obj" | jq --arg k "${tarefas[$idx]}" --arg v "${vereditos_t[$idx]}" '. + {($k): $v}')"
    done
    jq -n --arg l "$leva_id" --arg v "NENHUM" --argjson t "$tarefas_json_obj" \
      '{leva_id: $l, veredito: $v, tarefas: $t}' >"$revisao_lote_json"
    printf '%s VEREDITO=NENHUM aprovadas=0/%d revisao=%s\n' "$leva_id" "$total_n" "$revisao_lote_md"
    exit 3
  fi

  local veredito_final="NENHUM"
  local aprovadas=0
  local cota_final=false
  local i agy_exit=0

  for ((i = 0; i < ${#CAND_CONTAS[@]}; i++)); do
    local c_atual="${CAND_CONTAS[$i]}"
    local m_atual="${CAND_MODELOS[$i]}"
    agy_exit=0
    executar_agy "$c_atual" "$m_atual" "$WT_LOTE_PATH" "$timeout_val" "$prompt" "$revisao_lote_md" || agy_exit=$?

    cota_final=false
    vereditos_t=()
    aprovadas=0
    local faltou=0 tem_fail=0 vt
    for tid in "${tarefas[@]}"; do
      vt="$(extrair_veredito_tarefa "$revisao_lote_md" "$tid")"
      vereditos_t+=("$vt")
      if [[ "$vt" == "PASS" ]]; then
        aprovadas=$((aprovadas + 1))
      elif [[ "$vt" == "FAIL" ]]; then
        tem_fail=1
      else
        faltou=1
      fi
    done

    local veredito_global
    veredito_global="$(extrair_veredito_global "$revisao_lote_md")"

    if [[ "$agy_exit" -ne 0 || "$faltou" -eq 1 || "$veredito_global" == "NENHUM" ]]; then
      analisar_erro_agy "$revisao_lote_md"
      if [[ "$PARSED_COTA_ESGOTADA" == true ]]; then
        cota_final=true
        veredito_final="NENHUM"
        if [[ -n "$PARSED_RESET_SEGUNDOS" ]]; then
          registrar_bloqueio_cota "$c_atual" "$PARSED_RESET_SEGUNDOS"
        fi
        continue
      fi
    fi

    if [[ "$agy_exit" -ne 0 ]]; then
      veredito_final="NENHUM"
      continue
    fi

    if [[ "$faltou" -eq 1 || "$veredito_global" == "NENHUM" ]]; then
      veredito_final="NENHUM"
      continue
    fi

    if [[ "$tem_fail" -eq 1 || "$veredito_global" == "FAIL" ]]; then
      veredito_final="FAIL"
    else
      veredito_final="PASS"
    fi
    break
  done

  if [[ "$cota_final" == true || "$agy_exit" -ne 0 || "$veredito_final" == "NENHUM" ]]; then
    veredito_final="NENHUM"
    vereditos_t=()
    aprovadas=0
    for tid in "${tarefas[@]}"; do
      vereditos_t+=("NENHUM")
    done
  fi

  local idx tarefas_json_obj="{}"
  for ((idx = 0; idx < total_n; idx++)); do
    local tid_i="${tarefas[$idx]}"
    local vt_i="${vereditos_t[$idx]}"
    gerar_revisao_tarefa_lote "$tid_i" "$leva_id" "$vt_i" "$revisao_lote_md" "$ORQ_DIR_PATH/revisoes/${tid_i}.md"
    tarefas_json_obj="$(printf '%s\n' "$tarefas_json_obj" | jq --arg k "$tid_i" --arg v "$vt_i" '. + {($k): $v}')"
  done

  jq -n --arg l "$leva_id" --arg v "$veredito_final" --argjson t "$tarefas_json_obj" \
    '{leva_id: $l, veredito: $v, tarefas: $t}' >"$revisao_lote_json"

  printf '%s VEREDITO=%s aprovadas=%d/%d revisao=%s\n' \
    "$leva_id" "$veredito_final" "$aprovadas" "$total_n" "$revisao_lote_md"

  if [[ "$cota_final" == true ]]; then
    exit 3
  fi
  case "$veredito_final" in
    PASS) exit 0 ;;
    FAIL) exit 1 ;;
    *)    exit 2 ;;
  esac
}

main() {
  local id=""
  local dir=""
  local base=""
  local conta="auto"
  local modelo=""
  local escopo="codigo"
  local escopo_definido=0
  local brief_arg=""
  local timeout="30m"
  local sem_fallback=0
  local lote=""
  local tarefas=""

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
        [[ $# -ge 2 ]] || erro_uso "--id requer um valor"
        id="$2"
        shift 2
        ;;
      --dir=*)
        dir="${1#*=}"
        shift
        ;;
      --dir)
        [[ $# -ge 2 ]] || erro_uso "--dir requer um valor"
        dir="$2"
        shift 2
        ;;
      --base=*)
        base="${1#*=}"
        shift
        ;;
      --base)
        [[ $# -ge 2 ]] || erro_uso "--base requer um valor"
        base="$2"
        shift 2
        ;;
      --conta=*)
        conta="${1#*=}"
        shift
        ;;
      --conta)
        [[ $# -ge 2 ]] || erro_uso "--conta requer um valor"
        conta="$2"
        shift 2
        ;;
      --modelo=*)
        modelo="${1#*=}"
        shift
        ;;
      --modelo)
        [[ $# -ge 2 ]] || erro_uso "--modelo requer um valor"
        modelo="$2"
        shift 2
        ;;
      --escopo=*)
        escopo="${1#*=}"
        escopo_definido=1
        shift
        ;;
      --escopo)
        [[ $# -ge 2 ]] || erro_uso "--escopo requer um valor"
        escopo="$2"
        escopo_definido=1
        shift 2
        ;;
      --brief=*)
        brief_arg="${1#*=}"
        shift
        ;;
      --brief)
        [[ $# -ge 2 ]] || erro_uso "--brief requer um valor"
        brief_arg="$2"
        shift 2
        ;;
      --timeout=*)
        timeout="${1#*=}"
        shift
        ;;
      --timeout)
        [[ $# -ge 2 ]] || erro_uso "--timeout requer um valor"
        timeout="$2"
        shift 2
        ;;
      --sem-fallback)
        sem_fallback=1
        shift
        ;;
      --lote=*)
        lote="${1#*=}"
        shift
        ;;
      --lote)
        [[ $# -ge 2 ]] || erro_uso "--lote requer um valor"
        lote="$2"
        shift 2
        ;;
      --tarefas=*)
        tarefas="${1#*=}"
        shift
        ;;
      --tarefas)
        [[ $# -ge 2 ]] || erro_uso "--tarefas requer um valor"
        tarefas="$2"
        shift 2
        ;;
      *)
        erro_uso "opção desconhecida: $1"
        ;;
    esac
  done

  [[ -n "$conta" ]] || erro_uso "--conta não pode ser vazio"
  [[ -n "$timeout" ]] || erro_uso "--timeout não pode ser vazio"
  if [[ -n "$modelo" ]]; then
    validar_modelo_permitido "$modelo"
  fi

  if [[ -n "$lote" ]]; then
    if [[ -n "$id" || -n "$dir" || "$escopo_definido" -eq 1 || -n "$brief_arg" ]]; then
      erro_uso "--lote não pode ser combinado com --id, --dir, --escopo ou --brief"
    fi
    executar_lote "$lote" "$base" "$tarefas" "$conta" "$modelo" "$timeout" "$sem_fallback"
  else
    if [[ -n "$tarefas" ]]; then
      erro_uso "--tarefas exige --lote"
    fi
    [[ -n "$id" ]] || erro_uso "--id (ou --lote) é obrigatório"
    executar_individual "$id" "$dir" "$base" "$conta" "$modelo" "$escopo" "$brief_arg" "$timeout" "$sem_fallback"
  fi
}

if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
  main "$@"
fi
