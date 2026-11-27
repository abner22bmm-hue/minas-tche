#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
SK_DIR="$(cd "$SCRIPT_DIR/.." && pwd -P)"
TEMPLATE_CORRECAO="$SK_DIR/templates/brief-correcao.md"
COTA_ANTES_DIR=""

cleanup_leva() {
  if [[ -n "${COTA_ANTES_DIR:-}" && -d "${COTA_ANTES_DIR:-}" ]]; then
    rm -rf "$COTA_ANTES_DIR"
  fi
}
trap cleanup_leva EXIT

uso() {
  cat <<'EOF'
Uso:
  leva.sh --plano <plano.json> [--retomar] [--ate-onda N] [--sem-cota] [--sem-push]
  leva.sh -h | --help

Orquestra as ondas de um plano DAG usando os scripts de SK/scripts/:
  --plano <arq>    Caminho para o plano JSON (obrigatorio)
  --retomar        Retoma execucao existente pulando tarefas INTEGRADO/BLOQUEADO
  --ate-onda N     Executa no maximo N ondas neste ciclo (inteiro >= 1)
  --sem-cota       Nao executa cota.sh ler / cota.sh delta
  --sem-push       Nao executa worktree.sh salvar / estado.sh salvar
  -h, --help       Mostra esta ajuda e sai com codigo 0

Codigos de saida:
  0   Plano concluido (todas as tarefas INTEGRADO)
  1   Execucao parcial ou bloqueada
  3   Cota esgotada em todas as contas elegiveis
  4   Conta sem login
  64  Erro de uso, configuracao ou plano invalido
EOF
}

erro_uso() {
  printf 'Erro: %s\n' "$1" >&2
  uso >&2
  exit 64
}

erro_fatal() {
  printf 'Erro: %s\n' "$1" >&2
  exit "${2:-1}"
}

resolver_caminho_env() {
  local raw="$1" base="$2"
  case "$raw" in
    /*) printf '%s\n' "$raw" ;;
    *) printf '%s\n' "$base/$raw" ;;
  esac
}

ler_config_str() {
  local campo="$1"
  if [[ -f "$ORQ_CONFIG_PATH" ]]; then
    jq -r --arg k "$campo" '.[$k] // "" | if type == "string" then . else "" end' "$ORQ_CONFIG_PATH"
  else
    printf ''
  fi
}

resolver_contexto() {
  local caller_pwd="$1"
  local plano_raw="$2"
  local common_dir=""
  if ! common_dir="$(git rev-parse --git-common-dir 2>/dev/null)" || [[ -z "$common_dir" ]]; then
    erro_fatal "diretorio atual nao pertence a um repositorio git" 64
  fi
  MAIN_ROOT="$(cd "$common_dir/.." && pwd -P)"

  PLANO_ABS="$(resolver_caminho_env "$plano_raw" "$caller_pwd")"

  if [[ -n "${ORQ_DIR:-}" ]]; then
    ORQ_DIR_PATH="$(resolver_caminho_env "$ORQ_DIR" "$caller_pwd")"
  else
    ORQ_DIR_PATH="$MAIN_ROOT/.orq"
  fi
  export ORQ_DIR="$ORQ_DIR_PATH"

  if [[ -n "${ORQ_CONFIG:-}" ]]; then
    ORQ_CONFIG_PATH="$(resolver_caminho_env "$ORQ_CONFIG" "$caller_pwd")"
    export ORQ_CONFIG="$ORQ_CONFIG_PATH"
  else
    ORQ_CONFIG_PATH="$ORQ_DIR_PATH/config.json"
  fi

  if [[ -e "$ORQ_CONFIG_PATH" ]]; then
    if [[ ! -f "$ORQ_CONFIG_PATH" ]] || ! jq -e 'type == "object"' "$ORQ_CONFIG_PATH" >/dev/null 2>&1; then
      erro_fatal "ORQ_CONFIG invalido: $ORQ_CONFIG_PATH" 64
    fi
  fi

  if [[ -n "${ORQ_BRIEFS_DIR:-}" ]]; then
    ORQ_BRIEFS_DIR_PATH="$(resolver_caminho_env "$ORQ_BRIEFS_DIR" "$caller_pwd")"
  else
    local cfg_briefs
    cfg_briefs="$(ler_config_str "briefs_dir")"
    if [[ -n "$cfg_briefs" ]]; then
      ORQ_BRIEFS_DIR_PATH="$(resolver_caminho_env "$cfg_briefs" "$MAIN_ROOT")"
    else
      ORQ_BRIEFS_DIR_PATH="$ORQ_DIR_PATH/briefs"
    fi
  fi
  export ORQ_BRIEFS_DIR="$ORQ_BRIEFS_DIR_PATH"

  if [[ -n "${ORQ_RELATORIOS_DIR:-}" ]]; then
    ORQ_RELATORIOS_DIR_PATH="$(resolver_caminho_env "$ORQ_RELATORIOS_DIR" "$caller_pwd")"
  else
    local cfg_rel
    cfg_rel="$(ler_config_str "relatorios_dir")"
    if [[ -n "$cfg_rel" ]]; then
      ORQ_RELATORIOS_DIR_PATH="$(resolver_caminho_env "$cfg_rel" "$MAIN_ROOT")"
    else
      ORQ_RELATORIOS_DIR_PATH="$ORQ_DIR_PATH/relatorios"
    fi
  fi
  export ORQ_RELATORIOS_DIR="$ORQ_RELATORIOS_DIR_PATH"
}

resolver_comando_testes() {
  local plano_testes=""
  plano_testes="$(jq -r 'if (.testes | type) == "string" then .testes else "" end' "$PLANO_ABS")"
  if [[ -n "${plano_testes//[[:space:]]/}" ]]; then
    printf '%s\n' "$plano_testes"
    return 0
  fi
  if [[ -n "${ORQ_TESTES:-}" && -n "${ORQ_TESTES//[[:space:]]/}" ]]; then
    printf '%s\n' "$ORQ_TESTES"
    return 0
  fi
  local cfg_testes=""
  cfg_testes="$(ler_config_str "testes")"
  if [[ -n "${cfg_testes//[[:space:]]/}" ]]; then
    printf '%s\n' "$cfg_testes"
    return 0
  fi
  erro_fatal "comando de testes nao configurado (.testes no plano, ORQ_TESTES ou .testes em ORQ_CONFIG)" 64
}

tarefa_plano_jq() {
  local tid="$1" expr="$2"
  jq -r --arg id "$tid" ".tarefas[] | select(.id == \$id) | ($expr)" "$PLANO_ABS"
}

tarefa_estado_jq() {
  local tid="$1" expr="$2"
  jq -r --arg id "$tid" ".tarefas[\$id] | ($expr)" "$ESTADO_FILE"
}

atualizar_estado() {
  local tid="$1"
  shift
  local rc=0
  "$SCRIPT_DIR/estado.sh" atualizar --id-plano "$ID_PLANO" --tarefa "$tid" "$@" >/dev/null || rc=$?
  if [[ "$rc" -ne 0 ]]; then
    exit "$rc"
  fi
}

checkpoint_worktree() {
  local tid="$1"
  if [[ "$SEM_PUSH" == true ]]; then
    return 0
  fi
  if git -C "$MAIN_ROOT" show-ref --verify --quiet "refs/heads/agente/$tid"; then
    "$SCRIPT_DIR/worktree.sh" salvar "$tid" >/dev/null 2>>"$LEVA_LOG" || true
  fi
}

checkpoint_estado() {
  if [[ "$SEM_PUSH" == true ]]; then
    return 0
  fi
  "$SCRIPT_DIR/estado.sh" salvar --id-plano "$ID_PLANO" >/dev/null 2>>"$LEVA_LOG" || true
}

validar_modelo_nao_proibido() {
  local m="$1"
  case "${m,,}" in
    claude-*|gpt-*)
      erro_fatal "modelo proibido pela regra de modelos: $m" 64
      ;;
  esac
}

tier_hydrogen() {
  case "$1" in
    gemini-4-hydrogen-low) printf '1\n' ;;
    gemini-4-hydrogen-medium) printf '2\n' ;;
    gemini-4-hydrogen-high) printf '3\n' ;;
    gemini-4-hydrogen-xhigh) printf '4\n' ;;
    *) printf '0\n' ;;
  esac
}

resolver_modelo_inicial() {
  local tid="$1"
  local corr="${2:-0}"
  local m_plano tipo comp arq_n
  m_plano="$(tarefa_plano_jq "$tid" '.modelo // ""')"
  if [[ -n "$m_plano" && "$m_plano" != "auto" ]]; then
    validar_modelo_nao_proibido "$m_plano"
    printf '%s\n' "$m_plano"
    return 0
  fi
  tipo="$(tarefa_plano_jq "$tid" '.tipo // "codigo"')"
  comp="$(tarefa_plano_jq "$tid" '.complexidade // "media"')"
  arq_n="$(tarefa_plano_jq "$tid" '(.arquivos // []) | length')"
  "$SCRIPT_DIR/fila.sh" modelo --tipo "$tipo" --complexidade "$comp" --arquivos-n "$arq_n" --correcao "$corr"
}

resolver_modelo_correcao() {
  local tid="$1" k="$2"
  local tipo comp arq_n sugerido atual t_sug t_at
  tipo="$(tarefa_plano_jq "$tid" '.tipo // "codigo"')"
  comp="$(tarefa_plano_jq "$tid" '.complexidade // "media"')"
  arq_n="$(tarefa_plano_jq "$tid" '(.arquivos // []) | length')"
  sugerido="$("$SCRIPT_DIR/fila.sh" modelo --tipo "$tipo" --complexidade "$comp" --arquivos-n "$arq_n" --correcao "$k")"
  atual="$(tarefa_estado_jq "$tid" '.modelo // ""')"
  t_sug="$(tier_hydrogen "$sugerido")"
  t_at="$(tier_hydrogen "$atual")"
  if [[ "$t_at" -gt "$t_sug" ]]; then
    printf '%s\n' "$atual"
  else
    printf '%s\n' "$sugerido"
  fi
}

localizar_brief_tarefa() {
  local tid="$1" wt_path="$2"
  local b_cfg=""
  b_cfg="$(tarefa_plano_jq "$tid" '.brief // ""')"
  if [[ -n "$b_cfg" ]]; then
    case "$b_cfg" in
      /*)
        if [[ -f "$b_cfg" ]]; then
          printf '%s\n' "$b_cfg"
          return 0
        fi
        ;;
      *)
        if [[ -f "$wt_path/$b_cfg" ]]; then
          printf '%s\n' "$wt_path/$b_cfg"
          return 0
        elif [[ -f "$MAIN_ROOT/$b_cfg" ]]; then
          printf '%s\n' "$MAIN_ROOT/$b_cfg"
          return 0
        fi
        ;;
    esac
  fi

  if [[ -f "$ORQ_BRIEFS_DIR_PATH/${tid}.md" ]]; then
    printf '%s\n' "$ORQ_BRIEFS_DIR_PATH/${tid}.md"
  elif [[ -f "$wt_path/docs/briefs/${tid}.md" ]]; then
    printf '%s\n' "$wt_path/docs/briefs/${tid}.md"
  elif [[ -f "$MAIN_ROOT/docs/briefs/${tid}.md" ]]; then
    printf '%s\n' "$MAIN_ROOT/docs/briefs/${tid}.md"
  else
    printf ''
  fi
}

localizar_relatorio_tarefa() {
  local tid="$1" wt_path="$2"
  if [[ -f "$ORQ_RELATORIOS_DIR_PATH/${tid}.md" ]]; then
    printf '%s\n' "$ORQ_RELATORIOS_DIR_PATH/${tid}.md"
  elif [[ -f "$wt_path/docs/relatorios/${tid}.md" ]]; then
    printf '%s\n' "$wt_path/docs/relatorios/${tid}.md"
  else
    printf ''
  fi
}

substituir_placeholders_correcao() {
  local rest="$1" val_id="$2" val_tent="$3" val_causa="$4"
  local out=""
  while [[ "$rest" == *"{{"* ]]; do
    out+="${rest%%"{{"*}"
    rest="${rest#*"{{"}"
    case "$rest" in
      "ID}}"*)
        out+="$val_id"
        rest="${rest#"ID}}"}"
        ;;
      "TENTATIVA}}"*)
        out+="$val_tent"
        rest="${rest#"TENTATIVA}}"}"
        ;;
      "CAUSA}}"*)
        out+="$val_causa"
        rest="${rest#"CAUSA}}"}"
        ;;
      *)
        out+="{{"
        ;;
    esac
  done
  out+="$rest"
  printf '%s' "$out"
}

resumir_causa() {
  local raw="$1"
  local cleaned=""
  cleaned="$(printf '%s\n' "$raw" | tr -d '\r' | awk 'NF' | head -n 15)"
  if [[ -z "$cleaned" ]]; then
    cleaned="(sem detalhes adicionais)"
  fi
  printf '%s\n' "$cleaned"
}

criar_brief_correcao() {
  local tid="$1" tentativa="$2" causa_raw="$3"
  local causa_resumo tpl_txt out_brief dest
  mkdir -p "$ORQ_BRIEFS_DIR_PATH"
  dest="$ORQ_BRIEFS_DIR_PATH/${tid}-corr${tentativa}.md"
  causa_resumo="$(resumir_causa "$causa_raw")"

  if [[ -f "$TEMPLATE_CORRECAO" ]]; then
    tpl_txt="$(cat "$TEMPLATE_CORRECAO")"
    out_brief="$(substituir_placeholders_correcao "$tpl_txt" "$tid" "$tentativa" "$causa_resumo")"
  else
    out_brief="# Brief ${tid} (Correcao tentativa ${tentativa})"$'\n\n'"## Causa da falha"$'\n''```'$'\n'"${causa_resumo}"$'\n''```'$'\n'
  fi

  printf '%s\n' "$out_brief" >"$dest"
  printf '%s\n' "$dest"
}

garantir_worktree() {
  local tid="$1" base_sha="$2"
  local wt_path="$ORQ_DIR_PATH/wt/$tid"
  local branch="agente/$tid"

  if [[ -d "$wt_path" ]]; then
    if git -C "$wt_path" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
      local cur_b=""
      cur_b="$(git -C "$wt_path" branch --show-current 2>/dev/null || true)"
      if [[ "$cur_b" == "$branch" ]]; then
        printf '%s\n' "$(cd "$wt_path" && pwd -P)"
        return 0
      fi
    fi
    "$SCRIPT_DIR/worktree.sh" remover "$tid" --forcar >/dev/null 2>&1 || rm -rf "$wt_path"
  fi

  if git -C "$MAIN_ROOT" show-ref --verify --quiet "refs/heads/$branch"; then
    "$SCRIPT_DIR/worktree.sh" restaurar "$tid"
  else
    "$SCRIPT_DIR/worktree.sh" criar "$tid" "$base_sha"
  fi
}

ler_conta_status() {
  local dispatch_id="$1" fallback="$2"
  local st_file="$ORQ_DIR_PATH/status/${dispatch_id}.json"
  if [[ -f "$st_file" ]]; then
    local c=""
    c="$(jq -r '.conta // empty' "$st_file" 2>/dev/null || true)"
    if [[ -n "$c" && "$c" != "auto" ]]; then
      printf '%s\n' "$c"
      return 0
    fi
  fi
  printf '%s\n' "$fallback"
}

executar_testes_worktree() {
  local tid="$1" wt_path="$2"
  local test_log="$ORQ_DIR_PATH/logs/testes-wt-${tid}.log"
  mkdir -p "$ORQ_DIR_PATH/logs"
  local rc=0
  (cd "$wt_path" && bash -c "$TEST_CMD") >"$test_log" 2>&1 || rc=$?
  return "$rc"
}

executar_gates_locais() {
  local tid="$1" wt_path="$2" base_wt="$3"
  LAST_GATE_CAUSE=""

  # Gate 1: relatorio cuja ultima linha ^STATUS: seja STATUS: PRONTO
  local rel_path="" last_status_line=""
  rel_path="$(localizar_relatorio_tarefa "$tid" "$wt_path")"
  if [[ -z "$rel_path" || ! -f "$rel_path" ]]; then
    LAST_GATE_CAUSE="Relatorio ausente: esperado em $ORQ_RELATORIOS_DIR_PATH/${tid}.md ou docs/relatorios/${tid}.md com STATUS: PRONTO"
    return 1
  fi
  last_status_line="$(tr -d '\r' <"$rel_path" | awk '/^STATUS:/ { s = $0 } END { print s }')"
  if [[ ! "$last_status_line" =~ ^STATUS:[[:space:]]*PRONTO[[:space:]]*$ ]]; then
    local rel_tail=""
    rel_tail="$(tr -d '\r' <"$rel_path" | tail -n 10)"
    LAST_GATE_CAUSE="Relatorio $rel_path nao termina com STATUS: PRONTO."$'\n'"$rel_tail"
    return 1
  fi

  # Gate 2: fronteira.sh
  local arquivos_csv="" orig_brief="" front_out="" front_rc=0
  arquivos_csv="$(tarefa_plano_jq "$tid" '(.arquivos // []) | join(",")')"
  orig_brief="$(localizar_brief_tarefa "$tid" "$wt_path")"

  local -a front_args=(--id "$tid" --dir "$wt_path" --base "$base_wt")
  if [[ -n "$arquivos_csv" ]]; then
    front_args+=(--arquivos "$arquivos_csv")
  elif [[ -n "$orig_brief" ]]; then
    front_args+=(--brief "$orig_brief")
  fi

  front_out="$("$SCRIPT_DIR/fronteira.sh" "${front_args[@]}" 2>&1)" || front_rc=$?
  if [[ "$front_rc" -eq 64 ]]; then
    erro_fatal "fronteira.sh falhou para $tid: $front_out" 64
  elif [[ "$front_rc" -ne 0 ]]; then
    local fl_log="$ORQ_DIR_PATH/logs/fronteira-${tid}.log"
    local fl_txt=""
    if [[ -f "$fl_log" ]]; then
      fl_txt="$(head -n 12 "$fl_log")"
    fi
    LAST_GATE_CAUSE="Gate fronteira falhou ($front_out)"$'\n'"$fl_txt"
    return 1
  fi

  # Gate 3: testes locais no worktree
  local test_rc=0
  executar_testes_worktree "$tid" "$wt_path" || test_rc=$?
  if [[ "$test_rc" -ne 0 ]]; then
    local test_log="$ORQ_DIR_PATH/logs/testes-wt-${tid}.log"
    local falhas_txt=""
    falhas_txt="$(tr -d '\r' <"$test_log" | grep -E 'FALHOU|FAIL|Error|erro' | head -n 10 || true)"
    if [[ -z "$falhas_txt" ]]; then
      falhas_txt="$(tr -d '\r' <"$test_log" | tail -n 12)"
    fi
    LAST_GATE_CAUSE="Gate testes locais falhou no worktree (exit=$test_rc, cmd='$TEST_CMD'):"$'\n'"$falhas_txt"
    return 1
  fi

  return 0
}

despachar_uma_tarefa() {
  local tid="$1" conta_cfg="$2" modelo="$3" wt_path="$4" brief_path="$5" dispatch_id="$6"
  local rc=0
  "$SCRIPT_DIR/despachar.sh" \
    --conta "$conta_cfg" \
    --modelo "$modelo" \
    --dir "$wt_path" \
    --brief "$brief_path" \
    --id "$dispatch_id" >/dev/null 2>>"$LEVA_LOG" || rc=$?
  return "$rc"
}

tratar_saida_fatal_despacho() {
  local rc="$1" tid="$2" restore_estado="$3" restore_corr="$4"
  atualizar_estado "$tid" --estado "$restore_estado" --correcoes "$restore_corr"
  imprimir_resumo_final
  exit "$rc"
}

corrigir_ate_gates() {
  local tid="$1" wt_path="$2" base_wt="$3" causa_inicial="$4"
  local causa="$causa_inicial"
  local corr conta_cfg modelo_corr brief_corr disp_id rc conta_usada

  while true; do
    corr="$(tarefa_estado_jq "$tid" '.correcoes // 0')"
    if [[ "$corr" -ge 2 ]]; then
      atualizar_estado "$tid" --estado BLOQUEADO --motivo "$(resumir_causa "$causa" | head -n 1)"
      return 1
    fi

    local next_k=$((corr + 1))
    conta_cfg="$(tarefa_plano_jq "$tid" '.conta // "auto"')"
    [[ -n "$conta_cfg" ]] || conta_cfg="auto"
    modelo_corr="$(resolver_modelo_correcao "$tid" "$next_k")"
    brief_corr="$(criar_brief_correcao "$tid" "$next_k" "$causa")"
    disp_id="${tid}-corr${next_k}"

    atualizar_estado "$tid" --estado EM_EXECUCAO --correcoes "$next_k" --modelo "$modelo_corr"

    rc=0
    despachar_uma_tarefa "$tid" "$conta_cfg" "$modelo_corr" "$wt_path" "$brief_corr" "$disp_id" || rc=$?
    conta_usada="$(ler_conta_status "$disp_id" "$conta_cfg")"
    if [[ "$conta_usada" != "auto" ]]; then
      atualizar_estado "$tid" --estado EM_EXECUCAO --conta "$conta_usada"
    fi

    if [[ "$rc" -eq 3 || "$rc" -eq 4 ]]; then
      tratar_saida_fatal_despacho "$rc" "$tid" "PENDENTE" "$corr"
    elif [[ "$rc" -eq 64 ]]; then
      exit 64
    fi

    checkpoint_worktree "$tid"

    if [[ "$rc" -ne 0 ]]; then
      causa="despachar.sh falhou na correcao $next_k (exit=$rc, log=$ORQ_DIR_PATH/logs/${disp_id}.log)"
      continue
    fi

    if executar_gates_locais "$tid" "$wt_path" "$base_wt"; then
      atualizar_estado "$tid" --estado PRONTO_LOCAL
      return 0
    fi
    causa="$LAST_GATE_CAUSE"
  done
}

resumir_revisao_arquivo() {
  local rev_file="$1" tid="$2"
  if [[ ! -f "$rev_file" ]]; then
    printf 'Revisao falhou para %s (arquivo %s ausente)\n' "$tid" "$rev_file"
    return 0
  fi
  local itens=""
  itens="$(tr -d '\r' <"$rev_file" | grep -F "[$tid]" | head -n 15 || true)"
  if [[ -n "$itens" ]]; then
    printf '%s\n' "$itens"
    return 0
  fi
  local filtrado=""
  filtrado="$(tr -d '\r' <"$rev_file" | grep -vE '^# |^Arquivo completo da revis|^## Apontamentos$|^$' | tail -n 15 || true)"
  if [[ -n "$filtrado" ]]; then
    printf '%s\n' "$filtrado"
  else
    printf 'Revisao retornou FAIL para %s\n' "$tid"
  fi
}

rodar_revisar_individual() {
  local tid="$1" wt_path="$2" base_wt="$3" escopo="$4"
  local orig_brief=""
  orig_brief="$(localizar_brief_tarefa "$tid" "$wt_path")"

  local -a args=(--id "$tid" --dir "$wt_path" --base "$base_wt" --escopo "$escopo")
  if [[ -n "$orig_brief" ]]; then
    args+=(--brief "$orig_brief")
  fi

  local tentativa_n=0
  while true; do
    tentativa_n=$((tentativa_n + 1))
    REVISOES=$((REVISOES + 1))
    REV_LAST_RC=0
    REV_LAST_OUT="$("$SCRIPT_DIR/revisar.sh" "${args[@]}" 2>>"$LEVA_LOG")" || REV_LAST_RC=$?
    if [[ "$REV_LAST_RC" -eq 3 ]]; then
      imprimir_resumo_final
      exit 3
    elif [[ "$REV_LAST_RC" -eq 64 ]]; then
      exit 64
    elif [[ "$REV_LAST_RC" -eq 2 && "$tentativa_n" -eq 1 ]]; then
      continue
    fi
    return "$REV_LAST_RC"
  done
}

rodar_revisar_lote() {
  local leva_id="$1" base_ref="$2" tarefas_csv="$3"
  local tentativa_n=0
  while true; do
    tentativa_n=$((tentativa_n + 1))
    REVISOES=$((REVISOES + 1))
    LOTE_LAST_RC=0
    LOTE_LAST_OUT="$("$SCRIPT_DIR/revisar.sh" --lote "$leva_id" --base "$base_ref" --tarefas "$tarefas_csv" 2>>"$LEVA_LOG")" || LOTE_LAST_RC=$?
    if [[ "$LOTE_LAST_RC" -eq 3 ]]; then
      imprimir_resumo_final
      exit 3
    elif [[ "$LOTE_LAST_RC" -eq 64 ]]; then
      exit 64
    elif [[ "$LOTE_LAST_RC" -eq 2 && "$tentativa_n" -eq 1 ]]; then
      continue
    fi
    return "$LOTE_LAST_RC"
  done
}

revisar_tarefa_doc() {
  local tid="$1"
  local wt_path="$ORQ_DIR_PATH/wt/$tid"
  local base_wt rev_rc=0 causa

  while true; do
    base_wt="$(tarefa_estado_jq "$tid" '.base_wt // "HEAD"')"
    rev_rc=0
    rodar_revisar_individual "$tid" "$wt_path" "$base_wt" "doc" || rev_rc=$?
    if [[ "$rev_rc" -eq 0 ]]; then
      atualizar_estado "$tid" --estado REVISADO
      return 0
    fi
    if [[ "$rev_rc" -eq 1 && "$REV_LAST_OUT" != *"VEREDITO="* ]]; then
      atualizar_estado "$tid" --estado BLOQUEADO --motivo "erro-revisor-doc"
      return 1
    fi
    if [[ "$rev_rc" -eq 2 ]]; then
      atualizar_estado "$tid" --estado BLOQUEADO --motivo "revisao-doc-sem-veredito"
      return 1
    fi

    causa="$(resumir_revisao_arquivo "$ORQ_DIR_PATH/revisoes/${tid}.md" "$tid")"
    if ! corrigir_ate_gates "$tid" "$wt_path" "$base_wt" "$causa"; then
      return 1
    fi
  done
}

revisar_grupo_lote() {
  local onda="$1" base_ref="$2"
  shift 2
  local -a grupo_tids=("$@")
  local -a pendentes_lote=("${grupo_tids[@]}")
  local round=0

  while [[ ${#pendentes_lote[@]} -gt 0 ]]; do
    local leva_id csv tid rev_rc=0
    if [[ "$round" -eq 0 ]]; then
      leva_id="${ID_PLANO}-onda${onda}"
    else
      leva_id="${ID_PLANO}-onda${onda}-res${round}"
    fi
    csv="$(IFS=','; printf '%s' "${pendentes_lote[*]}")"

    rodar_revisar_lote "$leva_id" "$base_ref" "$csv" || rev_rc=$?
    if [[ "$rev_rc" -eq 0 ]]; then
      for tid in "${pendentes_lote[@]}"; do
        atualizar_estado "$tid" --estado REVISADO
      done
      return 0
    fi

    if [[ "$rev_rc" -eq 1 && "$LOTE_LAST_OUT" != *"VEREDITO="* ]]; then
      for tid in "${pendentes_lote[@]}"; do
        atualizar_estado "$tid" --estado BLOQUEADO --motivo "erro-revisor-lote"
      done
      return 0
    fi

    if [[ "$rev_rc" -eq 2 ]]; then
      for tid in "${pendentes_lote[@]}"; do
        atualizar_estado "$tid" --estado BLOQUEADO --motivo "revisao-lote-sem-veredito"
      done
      return 0
    fi

    local lote_json="$ORQ_DIR_PATH/revisoes/lote-${leva_id}.json"
    local -a falharam=()
    for tid in "${pendentes_lote[@]}"; do
      local vt="FAIL"
      if [[ -f "$lote_json" ]]; then
        vt="$(jq -r --arg t "$tid" '.tarefas[$t] // "FAIL"' "$lote_json" 2>/dev/null || printf 'FAIL')"
      fi
      if [[ "$vt" == "PASS" ]]; then
        atualizar_estado "$tid" --estado REVISADO
      else
        falharam+=("$tid")
      fi
    done

    local -a prox_residual=()
    for tid in "${falharam[@]+"${falharam[@]}"}"; do
      local wt_path="$ORQ_DIR_PATH/wt/$tid"
      local base_wt corr_causa triagem_ok=0
      base_wt="$(tarefa_estado_jq "$tid" '.base_wt // "HEAD"')"
      corr_causa="$(resumir_revisao_arquivo "$ORQ_DIR_PATH/revisoes/${tid}.md" "$tid")"

      while true; do
        if ! corrigir_ate_gates "$tid" "$wt_path" "$base_wt" "$corr_causa"; then
          break
        fi

        local tri_rc=0
        rodar_revisar_individual "$tid" "$wt_path" "$base_wt" "triagem" || tri_rc=$?
        if [[ "$tri_rc" -eq 0 ]]; then
          triagem_ok=1
          break
        fi
        if [[ "$tri_rc" -eq 1 && "$REV_LAST_OUT" != *"VEREDITO="* ]]; then
          atualizar_estado "$tid" --estado BLOQUEADO --motivo "erro-revisor-triagem"
          break
        fi
        if [[ "$tri_rc" -eq 2 ]]; then
          atualizar_estado "$tid" --estado BLOQUEADO --motivo "triagem-sem-veredito"
          break
        fi

        corr_causa="$(resumir_revisao_arquivo "$ORQ_DIR_PATH/revisoes/${tid}.md" "$tid")"
      done

      if [[ "$triagem_ok" -eq 1 ]]; then
        prox_residual+=("$tid")
      fi
    done

    pendentes_lote=("${prox_residual[@]+"${prox_residual[@]}"}")
    round=$((round + 1))
  done
}

revisar_onda() {
  local onda="$1"
  shift
  local -a prontas_local=("$@")
  local -a doc_tids=()
  local -a code_tids=()
  local tid tipo

  for tid in "${prontas_local[@]}"; do
    tipo="$(tarefa_plano_jq "$tid" '.tipo // "codigo"')"
    if [[ "$tipo" == "doc" ]]; then
      doc_tids+=("$tid")
    else
      code_tids+=("$tid")
    fi
  done

  for tid in "${doc_tids[@]+"${doc_tids[@]}"}"; do
    revisar_tarefa_doc "$tid" || true
  done

  if [[ ${#code_tids[@]} -gt 0 ]]; then
    # Agrupa por base_wt (normalmente 1 grupo para toda a onda -> 1 chamada --lote)
    local -a bases_distintas=()
    local b ja b_exist
    for tid in "${code_tids[@]}"; do
      b="$(tarefa_estado_jq "$tid" '.base_wt // "HEAD"')"
      ja=0
      for b_exist in "${bases_distintas[@]+"${bases_distintas[@]}"}"; do
        if [[ "$b_exist" == "$b" ]]; then
          ja=1
          break
        fi
      done
      if [[ "$ja" -eq 0 ]]; then
        bases_distintas+=("$b")
      fi
    done

    local base_idx=0
    for b in "${bases_distintas[@]}"; do
      local -a sub_tids=()
      for tid in "${code_tids[@]}"; do
        if [[ "$(tarefa_estado_jq "$tid" '.base_wt // "HEAD"')" == "$b" ]]; then
          sub_tids+=("$tid")
        fi
      done
      local suffix=""
      if [[ "$base_idx" -gt 0 ]]; then
        suffix="-b${base_idx}"
      fi
      revisar_grupo_lote "${onda}${suffix}" "$b" "${sub_tids[@]}"
      base_idx=$((base_idx + 1))
    done
  fi
}

pos_correcao_para_integrar() {
  local tid="$1" wt_path="$2" base_wt="$3" causa="$4"
  local tipo
  tipo="$(tarefa_plano_jq "$tid" '.tipo // "codigo"')"

  while true; do
    if ! corrigir_ate_gates "$tid" "$wt_path" "$base_wt" "$causa"; then
      return 1
    fi
    if [[ "$tipo" == "doc" ]]; then
      revisar_tarefa_doc "$tid"
      return $?
    fi

    local tri_rc=0
    rodar_revisar_individual "$tid" "$wt_path" "$base_wt" "triagem" || tri_rc=$?
    if [[ "$tri_rc" -ne 0 ]]; then
      if [[ "$tri_rc" -eq 1 && "$REV_LAST_OUT" == *"VEREDITO="* ]]; then
        causa="$(resumir_revisao_arquivo "$ORQ_DIR_PATH/revisoes/${tid}.md" "$tid")"
        continue
      fi
      atualizar_estado "$tid" --estado BLOQUEADO --motivo "pos-integracao-triagem-fail"
      return 1
    fi

    local res_rc=0
    rodar_revisar_lote "${ID_PLANO}-int-${tid}" "$base_wt" "$tid" || res_rc=$?
    if [[ "$res_rc" -eq 0 ]]; then
      atualizar_estado "$tid" --estado REVISADO
      return 0
    fi
    if [[ "$res_rc" -eq 1 && "$LOTE_LAST_OUT" == *"VEREDITO="* ]]; then
      causa="$(resumir_revisao_arquivo "$ORQ_DIR_PATH/revisoes/${tid}.md" "$tid")"
      continue
    fi
    atualizar_estado "$tid" --estado BLOQUEADO --motivo "pos-integracao-lote-fail"
    return 1
  done
}

integrar_uma_tarefa() {
  local tid="$1"
  local wt_path="$ORQ_DIR_PATH/wt/$tid"

  while true; do
    local int_out="" int_rc=0
    int_out="$("$SCRIPT_DIR/integrar.sh" "$tid" --testes "$TEST_CMD" 2>>"$LEVA_LOG")" || int_rc=$?

    case "$int_rc" in
      0)
        atualizar_estado "$tid" --estado INTEGRADO
        return 0
        ;;
      64)
        exit 64
        ;;
      1)
        atualizar_estado "$tid" --estado BLOQUEADO --motivo "integrar-erro"
        return 1
        ;;
      2)
        # Conflito de merge
        local sync_target_sha sync_out="" sync_rc=0
        sync_target_sha="$(git -C "$MAIN_ROOT" rev-parse HEAD)"
        sync_out="$("$SCRIPT_DIR/worktree.sh" sincronizar "$tid" 2>>"$LEVA_LOG")" || sync_rc=$?

        if [[ "$sync_rc" -eq 0 ]]; then
          atualizar_estado "$tid" --estado REVISADO --base "$sync_target_sha"
          local wt_test_rc=0
          executar_testes_worktree "$tid" "$wt_path" || wt_test_rc=$?
          if [[ "$wt_test_rc" -eq 0 ]]; then
            continue
          fi
          local t_log="$ORQ_DIR_PATH/logs/testes-wt-${tid}.log"
          local t_causa="Testes falharam apos sincronizar (exit=$wt_test_rc):"$'\n'"$(tail -n 12 "$t_log" 2>/dev/null || true)"
          if pos_correcao_para_integrar "$tid" "$wt_path" "$sync_target_sha" "$t_causa"; then
            continue
          fi
          return 1
        elif [[ "$sync_rc" -eq 2 ]]; then
          local corr_atual
          corr_atual="$(tarefa_estado_jq "$tid" '.correcoes // 0')"
          if [[ "$corr_atual" -ge 2 ]]; then
            atualizar_estado "$tid" --estado BLOQUEADO --motivo "conflito-limite-correcoes"
            return 1
          fi

          local k=$((corr_atual + 1))
          local conflito_brief="$ORQ_BRIEFS_DIR_PATH/${tid}-conflito.md"
          local conta_cfg modelo_conf disp_id rc_conf=0 conta_usada
          conta_cfg="$(tarefa_plano_jq "$tid" '.conta // "auto"')"
          [[ -n "$conta_cfg" ]] || conta_cfg="auto"
          modelo_conf="$(resolver_modelo_correcao "$tid" "$k")"
          disp_id="${tid}-conflito-corr${k}"

          atualizar_estado "$tid" --estado EM_EXECUCAO --correcoes "$k" --modelo "$modelo_conf"
          despachar_uma_tarefa "$tid" "$conta_cfg" "$modelo_conf" "$wt_path" "$conflito_brief" "$disp_id" || rc_conf=$?
          conta_usada="$(ler_conta_status "$disp_id" "$conta_cfg")"
          if [[ "$conta_usada" != "auto" ]]; then
            atualizar_estado "$tid" --estado EM_EXECUCAO --conta "$conta_usada"
          fi

          if [[ "$rc_conf" -eq 3 || "$rc_conf" -eq 4 ]]; then
            tratar_saida_fatal_despacho "$rc_conf" "$tid" "PRONTO_LOCAL" "$corr_atual"
          elif [[ "$rc_conf" -eq 64 ]]; then
            exit 64
          fi

          checkpoint_worktree "$tid"
          atualizar_estado "$tid" --estado EM_EXECUCAO --base "$sync_target_sha"

          if [[ "$rc_conf" -ne 0 ]]; then
            local dc="despachar.sh conflito falhou (exit=$rc_conf)"
            if pos_correcao_para_integrar "$tid" "$wt_path" "$sync_target_sha" "$dc"; then
              continue
            fi
            return 1
          fi

          local arquivos_csv="" orig_brief="" front_rc=0 front_out=""
          arquivos_csv="$(tarefa_plano_jq "$tid" '(.arquivos // []) | join(",")')"
          orig_brief="$(localizar_brief_tarefa "$tid" "$wt_path")"
          local -a f_args=(--id "$tid" --dir "$wt_path" --base "$sync_target_sha")
          if [[ -n "$arquivos_csv" ]]; then
            f_args+=(--arquivos "$arquivos_csv")
          elif [[ -n "$orig_brief" ]]; then
            f_args+=(--brief "$orig_brief")
          fi
          front_out="$("$SCRIPT_DIR/fronteira.sh" "${f_args[@]}" 2>&1)" || front_rc=$?
          if [[ "$front_rc" -ne 0 ]]; then
            local fc="Fronteira apos resolucao de conflito falhou ($front_out)"
            if pos_correcao_para_integrar "$tid" "$wt_path" "$sync_target_sha" "$fc"; then
              continue
            fi
            return 1
          fi

          local wt_rc2=0
          executar_testes_worktree "$tid" "$wt_path" || wt_rc2=$?
          if [[ "$wt_rc2" -eq 0 ]]; then
            atualizar_estado "$tid" --estado REVISADO
            continue
          fi
          local t_log2="$ORQ_DIR_PATH/logs/testes-wt-${tid}.log"
          local tc2="Testes falharam apos resolucao de conflito (exit=$wt_rc2):"$'\n'"$(tail -n 12 "$t_log2" 2>/dev/null || true)"
          if pos_correcao_para_integrar "$tid" "$wt_path" "$sync_target_sha" "$tc2"; then
            continue
          fi
          return 1
        else
          atualizar_estado "$tid" --estado BLOQUEADO --motivo "erro-sincronizar"
          return 1
        fi
        ;;
      3)
        local int_log="$ORQ_DIR_PATH/logs/integrar-${tid}.log"
        local base_wt causa_int=""
        base_wt="$(tarefa_estado_jq "$tid" '.base_wt // "HEAD"')"
        causa_int="Testes falharam na integracao (integrar.sh exit=3):"$'\n'"$(tail -n 13 "$int_log" 2>/dev/null || true)"
        if pos_correcao_para_integrar "$tid" "$wt_path" "$base_wt" "$causa_int"; then
          continue
        fi
        return 1
        ;;
      *)
        atualizar_estado "$tid" --estado BLOQUEADO --motivo "integrar-falhou-rc-$int_rc"
        return 1
        ;;
    esac
  done
}

preparar_retomada() {
  if [[ ! -f "$ESTADO_FILE" ]]; then
    if [[ "$SEM_PUSH" == false ]] || git -C "$MAIN_ROOT" cat-file -e "refs/heads/orq/estado:${ID_PLANO}.json" 2>/dev/null; then
      "$SCRIPT_DIR/estado.sh" restaurar --id-plano "$ID_PLANO" >/dev/null || erro_fatal "falha ao restaurar estado do plano $ID_PLANO" 1
    else
      erro_fatal "estado do plano $ID_PLANO nao encontrado para --retomar" 1
    fi
  fi

  local tids_raw="" tid st
  tids_raw="$(jq -r '.tarefas[].id' "$PLANO_ABS")"
  while IFS= read -r tid; do
    [[ -n "$tid" ]] || continue
    st="$(tarefa_estado_jq "$tid" '.estado // ""')"
    case "$st" in
      EM_EXECUCAO)
        atualizar_estado "$tid" --estado PENDENTE
        ;;
      PRONTO_LOCAL|REVISADO)
        if [[ ! -d "$ORQ_DIR_PATH/wt/$tid" ]]; then
          if git -C "$MAIN_ROOT" show-ref --verify --quiet "refs/heads/agente/$tid"; then
            "$SCRIPT_DIR/worktree.sh" restaurar "$tid" >/dev/null 2>>"$LEVA_LOG" || atualizar_estado "$tid" --estado PENDENTE
          else
            atualizar_estado "$tid" --estado PENDENTE
          fi
        fi
        ;;
    esac
  done <<<"$tids_raw"
}

listar_retomadas_prontas() {
  local estado_alvo="$1"
  jq -r --slurpfile p "$PLANO_ABS" --arg est_alvo "$estado_alvo" '
    . as $est |
    $p[0].tarefas[] |
    . as $t |
    select(
      $est.tarefas[$t.id].estado == $est_alvo and
      (($t.depende_de // []) | all($est.tarefas[.].estado == "INTEGRADO"))
    ) |
    $t.id
  ' "$ESTADO_FILE"
}

despachar_onda_paralela() {
  local base_onda="$1"
  shift
  local -a pend_tids=("$@")
  local -a job_items=()
  local tid

  for tid in "${pend_tids[@]}"; do
    local corr conta_cfg modelo wt_path brief_path saved_base base_wt
    corr="$(tarefa_estado_jq "$tid" '.correcoes // 0')"
    conta_cfg="$(tarefa_plano_jq "$tid" '.conta // "auto"')"
    [[ -n "$conta_cfg" ]] || conta_cfg="auto"
    modelo="$(resolver_modelo_inicial "$tid" "$corr")"

    saved_base="$(tarefa_estado_jq "$tid" '.base_wt // empty')"
    if [[ -n "$saved_base" ]] && git -C "$MAIN_ROOT" rev-parse --verify --quiet "${saved_base}^{commit}" >/dev/null 2>&1; then
      base_wt="$saved_base"
    else
      base_wt="$base_onda"
    fi

    wt_path="$(garantir_worktree "$tid" "$base_wt")"
    if [[ "$corr" -gt 0 && -f "$ORQ_BRIEFS_DIR_PATH/${tid}-corr${corr}.md" ]]; then
      brief_path="$ORQ_BRIEFS_DIR_PATH/${tid}-corr${corr}.md"
    else
      brief_path="$(localizar_brief_tarefa "$tid" "$wt_path")"
    fi
    if [[ -z "$brief_path" || ! -f "$brief_path" ]]; then
      atualizar_estado "$tid" --estado BLOQUEADO --motivo "brief-nao-encontrado" --modelo "$modelo" --base "$base_wt"
      continue
    fi

    atualizar_estado "$tid" --estado EM_EXECUCAO --conta "$conta_cfg" --modelo "$modelo" --base "$base_wt"
    job_items+=("$tid")
  done

  if [[ ${#job_items[@]} -eq 0 ]]; then
    return 0
  fi

  local -a active_pids=()
  local -a active_tids=()
  local -A rc_map=()
  local -A disp_id_map=()
  local -A conta_cfg_map=()
  local -A base_wt_map=()
  local next_idx=0
  local total_jobs="${#job_items[@]}"
  local abort_rc=0

  while [[ ( "$abort_rc" -eq 0 && "$next_idx" -lt "$total_jobs" ) || ${#active_pids[@]} -gt 0 ]]; do
    while [[ "$abort_rc" -eq 0 && "$next_idx" -lt "$total_jobs" && ${#active_pids[@]} -lt "$MAX_PARALELO" ]]; do
      tid="${job_items[$next_idx]}"
      next_idx=$((next_idx + 1))

      local corr conta_cfg modelo wt_path brief_path disp_id
      corr="$(tarefa_estado_jq "$tid" '.correcoes // 0')"
      conta_cfg="$(tarefa_plano_jq "$tid" '.conta // "auto"')"
      [[ -n "$conta_cfg" ]] || conta_cfg="auto"
      modelo="$(tarefa_estado_jq "$tid" '.modelo')"
      wt_path="$ORQ_DIR_PATH/wt/$tid"
      if [[ "$corr" -gt 0 && -f "$ORQ_BRIEFS_DIR_PATH/${tid}-corr${corr}.md" ]]; then
        brief_path="$ORQ_BRIEFS_DIR_PATH/${tid}-corr${corr}.md"
      else
        brief_path="$(localizar_brief_tarefa "$tid" "$wt_path")"
      fi
      if [[ "$corr" -gt 0 ]]; then
        disp_id="${tid}-corr${corr}"
      else
        disp_id="$tid"
      fi

      disp_id_map["$tid"]="$disp_id"
      conta_cfg_map["$tid"]="$conta_cfg"
      base_wt_map["$tid"]="$(tarefa_estado_jq "$tid" '.base_wt')"

      despachar_uma_tarefa "$tid" "$conta_cfg" "$modelo" "$wt_path" "$brief_path" "$disp_id" &
      active_pids+=("$!")
      active_tids+=("$tid")
    done

    if [[ ${#active_pids[@]} -gt 0 ]]; then
      local finished_any=0
      local -a rem_pids=()
      local -a rem_tids=()
      local idx pid_i tid_i jrc
      for ((idx = 0; idx < ${#active_pids[@]}; idx++)); do
        pid_i="${active_pids[$idx]}"
        tid_i="${active_tids[$idx]}"
        if ! kill -0 "$pid_i" 2>/dev/null; then
          jrc=0
          wait "$pid_i" || jrc=$?
          rc_map["$tid_i"]="$jrc"
          finished_any=1
          if [[ "$jrc" -eq 3 || "$jrc" -eq 4 || "$jrc" -eq 64 ]]; then
            if [[ "$abort_rc" -eq 0 ]]; then
              abort_rc="$jrc"
            fi
          fi
        else
          rem_pids+=("$pid_i")
          rem_tids+=("$tid_i")
        fi
      done
      active_pids=("${rem_pids[@]+"${rem_pids[@]}"}")
      active_tids=("${rem_tids[@]+"${rem_tids[@]}"}")
      if [[ "$finished_any" -eq 0 ]]; then
        sleep 0.05
      fi
    fi
  done

  if [[ "$abort_rc" -ne 0 ]]; then
    for tid in "${job_items[@]}"; do
      local jrc_final="${rc_map[$tid]:-999}"
      if [[ "$jrc_final" -eq 0 ]]; then
        local cu
        cu="$(ler_conta_status "${disp_id_map[$tid]}" "${conta_cfg_map[$tid]}")"
        if [[ "$cu" != "auto" ]]; then
          atualizar_estado "$tid" --estado PRONTO_LOCAL --conta "$cu"
        else
          atualizar_estado "$tid" --estado PRONTO_LOCAL
        fi
        checkpoint_worktree "$tid"
      else
        if [[ "$(tarefa_estado_jq "$tid" '.estado')" == "EM_EXECUCAO" ]]; then
          atualizar_estado "$tid" --estado PENDENTE
        fi
      fi
    done
    if [[ "$abort_rc" -eq 64 ]]; then
      exit 64
    fi
    imprimir_resumo_final
    exit "$abort_rc"
  fi

  # Checkpoint apos wait
  for tid in "${job_items[@]}"; do
    local cu
    cu="$(ler_conta_status "${disp_id_map[$tid]}" "${conta_cfg_map[$tid]}")"
    if [[ "$cu" != "auto" ]]; then
      atualizar_estado "$tid" --estado EM_EXECUCAO --conta "$cu"
    fi
    checkpoint_worktree "$tid"
  done
  checkpoint_estado

  # Gates locais e correcoes para as tarefas recem-despachadas
  for tid in "${job_items[@]}"; do
    local jrc_done="${rc_map[$tid]}"
    local wt_path="$ORQ_DIR_PATH/wt/$tid"
    local base_wt="${base_wt_map[$tid]}"
    if [[ "$jrc_done" -ne 0 ]]; then
      corrigir_ate_gates "$tid" "$wt_path" "$base_wt" "despachar.sh falhou para $tid (exit=$jrc_done, log=$ORQ_DIR_PATH/logs/${disp_id_map[$tid]}.log)" || true
    elif executar_gates_locais "$tid" "$wt_path" "$base_wt"; then
      atualizar_estado "$tid" --estado PRONTO_LOCAL
    else
      corrigir_ate_gates "$tid" "$wt_path" "$base_wt" "$LAST_GATE_CAUSE" || true
    fi
  done
}

imprimir_resumo_final() {
  if [[ ! -f "$ESTADO_FILE" ]]; then
    return 0
  fi

  "$SCRIPT_DIR/fila.sh" prontas --plano "$PLANO_ABS" --estado "$ESTADO_FILE" --propagar-bloqueios >/dev/null 2>&1 || true
  checkpoint_estado

  local total integradas bloqueadas pendentes status_geral
  total="$(jq -r '.tarefas | length' "$ESTADO_FILE")"
  integradas="$(jq -r '[.tarefas[] | select(.estado == "INTEGRADO")] | length' "$ESTADO_FILE")"
  bloqueadas="$(jq -r '[.tarefas[] | select(.estado == "BLOQUEADO")] | length' "$ESTADO_FILE")"
  pendentes="$(jq -r '[.tarefas[] | select(.estado == "PENDENTE")] | length' "$ESTADO_FILE")"

  if [[ "$integradas" -eq "$total" && "$bloqueadas" -eq 0 && "$pendentes" -eq 0 ]]; then
    status_geral="CONCLUIDO"
  elif [[ "$integradas" -eq 0 && "$bloqueadas" -gt 0 ]]; then
    status_geral="BLOQUEADO"
  else
    status_geral="PARCIAL"
  fi

  printf 'PLANO %s status=%s integradas=%s/%s bloqueadas=%s revisoes=%s\n' \
    "$ID_PLANO" "$status_geral" "$integradas" "$total" "$bloqueadas" "$REVISOES"

  local -a all_tids=()
  local t
  while IFS= read -r t; do
    [[ -n "$t" ]] && all_tids+=("$t")
  done < <(jq -r '.tarefas[].id' "$PLANO_ABS")

  local max_linhas_tarefas=24
  local exibidas=0
  local n_tids="${#all_tids[@]}"
  if [[ "$n_tids" -gt 24 ]]; then
    max_linhas_tarefas=23
  fi

  for t in "${all_tids[@]+"${all_tids[@]}"}"; do
    if [[ "$exibidas" -ge "$max_linhas_tarefas" ]]; then
      local restantes=$((n_tids - exibidas))
      printf '... (+%d tarefas; ver %s)\n' "$restantes" "$ESTADO_FILE"
      break
    fi
    local est corr conta mod mot line
    est="$(tarefa_estado_jq "$t" '.estado')"
    corr="$(tarefa_estado_jq "$t" '.correcoes // 0')"
    conta="$(tarefa_estado_jq "$t" '.conta // "-"')"
    mod="$(tarefa_estado_jq "$t" '.modelo // "-"')"
    mot="$(tarefa_estado_jq "$t" '.motivo_bloqueio // ""')"
    line="$t estado=$est correcoes=$corr conta=$conta modelo=$mod"
    if [[ -n "$mot" ]]; then
      line+=" motivo=$mot"
    fi
    printf '%s\n' "$line"
    exibidas=$((exibidas + 1))
  done
}

main() {
  local caller_pwd="$PWD"
  local plano_arg=""
  local retomar=false
  local ate_onda=""
  local sem_cota=false
  SEM_PUSH=false

  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      --plano)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --plano"
        plano_arg="$2"
        shift 2
        ;;
      --plano=*)
        plano_arg="${1#*=}"
        shift
        ;;
      --retomar)
        retomar=true
        shift
        ;;
      --ate-onda)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --ate-onda"
        [[ -n "$2" ]] || erro_uso "--ate-onda nao pode ser vazio"
        ate_onda="$2"
        shift 2
        ;;
      --ate-onda=*)
        ate_onda="${1#*=}"
        [[ -n "$ate_onda" ]] || erro_uso "--ate-onda nao pode ser vazio"
        shift
        ;;
      --sem-cota)
        sem_cota=true
        shift
        ;;
      --sem-push)
        SEM_PUSH=true
        shift
        ;;
      *)
        erro_uso "opcao desconhecida: $1"
        ;;
    esac
  done

  [[ -n "$plano_arg" ]] || erro_uso "--plano e obrigatorio"
  if [[ -n "$ate_onda" ]]; then
    if [[ ! "$ate_onda" =~ ^[0-9]+$ ]] || [[ "$((10#$ate_onda))" -lt 1 ]]; then
      erro_uso "--ate-onda deve ser inteiro >= 1: '$ate_onda'"
    fi
  fi

  resolver_contexto "$caller_pwd" "$plano_arg"
  cd "$MAIN_ROOT"

  "$SCRIPT_DIR/fila.sh" validar --plano "$PLANO_ABS" >/dev/null
  "$SCRIPT_DIR/contas.sh" listar >/dev/null

  ID_PLANO="$(jq -r '.id_plano' "$PLANO_ABS")"
  MAX_PARALELO="$(jq -r '.max_paralelo // 2' "$PLANO_ABS")"
  PLANO_BASE="$(jq -r 'if (.base | type) == "string" and (.base | length) > 0 then .base else "HEAD" end' "$PLANO_ABS")"
  if [[ "$PLANO_BASE" == -* ]]; then
    erro_fatal "base invalida no plano: $PLANO_BASE" 64
  fi
  PLANO_BASE_SHA=""
  if [[ "$retomar" == false && "$PLANO_BASE" != "HEAD" ]]; then
    if ! PLANO_BASE_SHA="$(git -C "$MAIN_ROOT" rev-parse --verify "${PLANO_BASE}^{commit}" 2>/dev/null)" || [[ -z "$PLANO_BASE_SHA" ]]; then
      erro_fatal "base invalida no plano: $PLANO_BASE" 64
    fi
  fi
  TEST_CMD="$(resolver_comando_testes)"

  mkdir -p "$ORQ_DIR_PATH/logs" "$ORQ_DIR_PATH/estado" "$ORQ_DIR_PATH/cotas" "$ORQ_BRIEFS_DIR_PATH"
  LEVA_LOG="$ORQ_DIR_PATH/logs/leva-${ID_PLANO}.log"
  : >"$LEVA_LOG"
  ESTADO_FILE="$ORQ_DIR_PATH/estado/${ID_PLANO}.json"
  REVISOES=0

  if [[ "$retomar" == true ]]; then
    preparar_retomada
  else
    "$SCRIPT_DIR/estado.sh" iniciar --plano "$PLANO_ABS" >/dev/null
  fi

  local -a todas_contas=()
  if [[ "$sem_cota" == false ]]; then
    local contas_raw c
    contas_raw="$("$SCRIPT_DIR/contas.sh" listar)"
    while IFS= read -r c; do
      [[ -n "$c" ]] && todas_contas+=("$c")
    done <<<"$contas_raw"
  fi

  local onda=0
  while true; do
    if [[ -n "$ate_onda" && "$onda" -ge "$((10#$ate_onda))" ]]; then
      break
    fi

    local prontas_raw="" ret_pronto_raw="" ret_rev_raw=""
    prontas_raw="$("$SCRIPT_DIR/fila.sh" prontas --plano "$PLANO_ABS" --estado "$ESTADO_FILE" --propagar-bloqueios)"
    ret_pronto_raw="$(listar_retomadas_prontas "PRONTO_LOCAL")"
    ret_rev_raw="$(listar_retomadas_prontas "REVISADO")"

    local -a pend_tids=() ret_pronto_tids=() ret_rev_tids=()
    local tid
    while IFS= read -r tid; do
      [[ -n "$tid" ]] && pend_tids+=("$tid")
    done <<<"$prontas_raw"
    while IFS= read -r tid; do
      [[ -n "$tid" ]] && ret_pronto_tids+=("$tid")
    done <<<"$ret_pronto_raw"
    while IFS= read -r tid; do
      [[ -n "$tid" ]] && ret_rev_tids+=("$tid")
    done <<<"$ret_rev_raw"

    if [[ ${#pend_tids[@]} -eq 0 && ${#ret_pronto_tids[@]} -eq 0 && ${#ret_rev_tids[@]} -eq 0 ]]; then
      break
    fi

    onda=$((onda + 1))

    # Cota snapshot antes da onda
    COTA_ANTES_DIR=""
    if [[ "$sem_cota" == false ]]; then
      COTA_ANTES_DIR="$ORQ_DIR_PATH/cotas/.tmp-${ID_PLANO}-w${onda}-$$"
      mkdir -p "$COTA_ANTES_DIR"
      "$SCRIPT_DIR/cota.sh" ler >/dev/null 2>>"$LEVA_LOG" || true
      local c
      for c in "${todas_contas[@]+"${todas_contas[@]}"}"; do
        if [[ -f "$ORQ_DIR_PATH/cotas/${c}.json" ]]; then
          cp "$ORQ_DIR_PATH/cotas/${c}.json" "$COTA_ANTES_DIR/${c}-antes.json" 2>/dev/null || true
        fi
      done
    fi

    local base_onda="" integradas_agora=0
    integradas_agora="$(jq -r '[.tarefas[] | select(.estado == "INTEGRADO")] | length' "$ESTADO_FILE")"
    if [[ "$retomar" == false && "$onda" -eq 1 && "$PLANO_BASE" != "HEAD" && "$integradas_agora" -eq 0 ]]; then
      base_onda="$PLANO_BASE_SHA"
    else
      base_onda="$(git -C "$MAIN_ROOT" rev-parse HEAD)"
    fi

    if [[ ${#pend_tids[@]} -gt 0 ]]; then
      despachar_onda_paralela "$base_onda" "${pend_tids[@]}"
    fi

    # Garante gates locais em tarefas retomadas como PRONTO_LOCAL
    for tid in "${ret_pronto_tids[@]+"${ret_pronto_tids[@]}"}"; do
      local wt_ret="$ORQ_DIR_PATH/wt/$tid"
      local b_ret
      b_ret="$(tarefa_estado_jq "$tid" '.base_wt // empty')"
      if [[ -z "$b_ret" ]]; then
        b_ret="$(git -C "$MAIN_ROOT" merge-base HEAD "agente/$tid" 2>/dev/null || printf '%s\n' "$base_onda")"
        atualizar_estado "$tid" --estado PRONTO_LOCAL --base "$b_ret"
      fi
      if ! executar_gates_locais "$tid" "$wt_ret" "$b_ret"; then
        corrigir_ate_gates "$tid" "$wt_ret" "$b_ret" "$LAST_GATE_CAUSE" || true
      fi
    done

    # Revisao da onda para tarefas que passaram nos gates (PRONTO_LOCAL)
    local -a pronto_revisar=()
    for tid in "${pend_tids[@]+"${pend_tids[@]}"}" "${ret_pronto_tids[@]+"${ret_pronto_tids[@]}"}"; do
      if [[ "$(tarefa_estado_jq "$tid" '.estado')" == "PRONTO_LOCAL" ]]; then
        pronto_revisar+=("$tid")
      fi
    done
    if [[ ${#pronto_revisar[@]} -gt 0 ]]; then
      revisar_onda "$onda" "${pronto_revisar[@]}"
    fi

    # Integracao sequencial para todas as tarefas REVISADO da onda
    for tid in "${pend_tids[@]+"${pend_tids[@]}"}" "${ret_pronto_tids[@]+"${ret_pronto_tids[@]}"}" "${ret_rev_tids[@]+"${ret_rev_tids[@]}"}"; do
      if [[ "$(tarefa_estado_jq "$tid" '.estado')" == "REVISADO" ]]; then
        integrar_uma_tarefa "$tid" || true
      fi
    done

    # Delta de cota ao final da onda
    if [[ "$sem_cota" == false && -n "$COTA_ANTES_DIR" ]]; then
      "$SCRIPT_DIR/cota.sh" ler >/dev/null 2>>"$LEVA_LOG" || true
      local c
      for c in "${todas_contas[@]+"${todas_contas[@]}"}"; do
        local f_antes="$COTA_ANTES_DIR/${c}-antes.json"
        local f_depois="$ORQ_DIR_PATH/cotas/${c}.json"
        if [[ -f "$f_antes" && -f "$f_depois" ]]; then
          local -a tids_conta=()
          for tid in "${pend_tids[@]+"${pend_tids[@]}"}" "${ret_pronto_tids[@]+"${ret_pronto_tids[@]}"}" "${ret_rev_tids[@]+"${ret_rev_tids[@]}"}"; do
            if [[ "$(tarefa_estado_jq "$tid" '.conta // ""')" == "$c" ]]; then
              tids_conta+=("$tid")
            fi
          done
          if [[ ${#tids_conta[@]} -gt 0 ]]; then
            local csv_c
            csv_c="$(IFS=','; printf '%s' "${tids_conta[*]}")"
            "$SCRIPT_DIR/cota.sh" delta \
              --id "${ID_PLANO}-onda${onda}" \
              --conta "$c" \
              --antes "$f_antes" \
              --depois "$f_depois" \
              --tarefas "$csv_c" >/dev/null 2>>"$LEVA_LOG" || true
          fi
        fi
      done
      rm -rf "$COTA_ANTES_DIR"
      COTA_ANTES_DIR=""
    fi

    checkpoint_estado
  done

  imprimir_resumo_final

  local total integradas
  total="$(jq -r '.tarefas | length' "$ESTADO_FILE")"
  integradas="$(jq -r '[.tarefas[] | select(.estado == "INTEGRADO")] | length' "$ESTADO_FILE")"
  if [[ "$integradas" -eq "$total" ]]; then
    exit 0
  fi
  exit 1
}

if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
  main "$@"
fi
