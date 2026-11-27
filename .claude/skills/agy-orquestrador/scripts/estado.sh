#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"

uso() {
  cat <<'EOF'
Uso:
  estado.sh iniciar --plano <arq> [--forcar]
  estado.sh atualizar --id-plano P --tarefa ID --estado EST [--correcoes N] [--conta C] [--modelo M] [--base SHA] [--motivo TXT]
  estado.sh resumo --id-plano P
  estado.sh salvar --id-plano P [--remoto R]
  estado.sh restaurar --id-plano P [--remoto R]
  estado.sh -h | --help

Estados válidos:
  PENDENTE | EM_EXECUCAO | PRONTO_LOCAL | REVISADO | INTEGRADO | BLOQUEADO
EOF
}

erro_uso() {
  printf 'Erro de uso: %s\n' "$1" >&2
  uso >&2
  exit 64
}

validar_id() {
  local val="$1"
  if [[ -z "$val" || "$val" == "." || "$val" == ".." || ! "$val" =~ ^[A-Za-z0-9._-]+$ ]]; then
    erro_uso "ID inválido: '$val' (permitido: [A-Za-z0-9._-]+, exceto '.' e '..')"
  fi
}

validar_remoto() {
  local r="$1"
  if [[ -z "$r" || "$r" == "." || "$r" == ".." || "$r" == -* || ! "$r" =~ ^[A-Za-z0-9._/-]+$ || "$r" == /* || "$r" == */ || "$r" == *..* || "$r" == *//* ]]; then
    erro_uso "nome de remoto inválido: '$r'"
  fi
}

validar_modelo() {
  local m="$1"
  if [[ -z "$m" ]]; then
    erro_uso "modelo não pode ser vazio"
  fi
  case "${m,,}" in
    claude-*|gpt-*)
      printf 'Erro: modelo proibido pela regra de modelos (Claude/GPT): %s\n' "$m" >&2
      exit 64
      ;;
  esac
}

validar_estado() {
  local est="$1"
  case "$est" in
    PENDENTE|EM_EXECUCAO|PRONTO_LOCAL|REVISADO|INTEGRADO|BLOQUEADO) ;;
    *)
      erro_uso "estado inválido: '$est' (válidos: PENDENTE|EM_EXECUCAO|PRONTO_LOCAL|REVISADO|INTEGRADO|BLOQUEADO)"
      ;;
  esac
}

resolver_caminho_env() {
  local raw="$1" base="$2"
  case "$raw" in
    /*) printf '%s\n' "$raw" ;;
    *) printf '%s\n' "$base/$raw" ;;
  esac
}

resolver_contexto() {
  local exigir_git="${1:-false}"
  local common_dir=""
  MAIN_ROOT=""
  if common_dir="$(git rev-parse --git-common-dir 2>/dev/null)"; then
    MAIN_ROOT="$(cd "$common_dir/.." && pwd -P)"
  elif [[ "$exigir_git" == true || -z "${ORQ_DIR:-}" ]]; then
    printf 'Erro: diretório atual não pertence a um repositório git.\n' >&2
    exit 1
  fi

  if [[ -n "${ORQ_DIR:-}" ]]; then
    ORQ_DIR_PATH="$(resolver_caminho_env "$ORQ_DIR" "$PWD")"
  else
    ORQ_DIR_PATH="$MAIN_ROOT/.orq"
  fi

  if [[ -n "${ORQ_CONFIG:-}" ]]; then
    ORQ_CONFIG_PATH="$(resolver_caminho_env "$ORQ_CONFIG" "$PWD")"
  else
    ORQ_CONFIG_PATH="$ORQ_DIR_PATH/config.json"
  fi

  if [[ -e "$ORQ_CONFIG_PATH" ]]; then
    if [[ ! -f "$ORQ_CONFIG_PATH" ]] || ! jq -e 'type == "object"' "$ORQ_CONFIG_PATH" >/dev/null 2>&1; then
      printf 'Erro: ORQ_CONFIG inválido (%s)\n' "$ORQ_CONFIG_PATH" >&2
      exit 64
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

resolver_remoto() {
  local remoto_arg="$1"
  if [[ -n "$remoto_arg" ]]; then
    printf '%s\n' "$remoto_arg"
    return
  fi
  local cfg_remoto
  cfg_remoto="$(ler_config_str "remoto")"
  if [[ -n "$cfg_remoto" ]]; then
    printf '%s\n' "$cfg_remoto"
  else
    printf 'origin\n'
  fi
}

agora_iso() {
  date -u +"%Y-%m-%dT%H:%M:%SZ"
}

gravar_json_atomico() {
  local destino="$1"
  local conteudo="$2"
  local dir tmp_file
  dir="$(dirname "$destino")"
  mkdir -p "$dir"
  tmp_file="$(mktemp "${destino}.tmp.XXXXXX")"

  if ! printf '%s\n' "$conteudo" >"$tmp_file"; then
    rm -f "$tmp_file"
    printf 'Erro: falha ao escrever arquivo temporário para %s\n' "$destino" >&2
    exit 1
  fi

  if ! jq -e 'type == "object" and (.id_plano | type == "string") and (.tarefas | type == "object")' "$tmp_file" >/dev/null 2>&1; then
    rm -f "$tmp_file"
    printf 'Erro: JSON de estado inválido ao validar %s\n' "$destino" >&2
    exit 1
  fi

  if ! mv -f "$tmp_file" "$destino"; then
    rm -f "$tmp_file"
    printf 'Erro: falha ao mover arquivo temporário para %s\n' "$destino" >&2
    exit 1
  fi
}

ler_estado_valido() {
  local estado_file="$1"
  if [[ ! -f "$estado_file" ]]; then
    printf 'Erro: arquivo de estado não encontrado: %s\n' "$estado_file" >&2
    exit 1
  fi
  if ! jq -e 'type == "object" and (.id_plano | type == "string") and (.tarefas | type == "object")' "$estado_file" >/dev/null 2>&1; then
    printf 'Erro: arquivo de estado inválido: %s\n' "$estado_file" >&2
    exit 1
  fi
}

imprimir_resumo() {
  local estado_file="$1"
  jq -r '
    .id_plano as $p |
    (.tarefas | to_entries | map(.value)) as $ts |
    ($ts | length) as $total |
    ($ts | map(select(.estado == "INTEGRADO")) | length) as $integradas |
    ($ts | map(select(.estado == "PENDENTE")) | length) as $pendentes |
    ($ts | map(select(.estado == "BLOQUEADO")) | length) as $bloqueadas |
    "\($p) total=\($total) integradas=\($integradas) pendentes=\($pendentes) bloqueadas=\($bloqueadas)"
  ' "$estado_file"
}

cmd_iniciar() {
  local plano="" forcar=false
  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      --plano)
        [[ $# -ge 2 ]] || erro_uso "--plano exige um arquivo"
        plano="$2"
        shift 2
        ;;
      --plano=*)
        plano="${1#--plano=}"
        shift
        ;;
      --forcar)
        forcar=true
        shift
        ;;
      *)
        erro_uso "opção ou argumento inválido para 'iniciar': $1"
        ;;
    esac
  done

  [[ -n "$plano" ]] || erro_uso "--plano é obrigatório para 'iniciar'"
  [[ -f "$plano" && -r "$plano" ]] || erro_uso "arquivo de plano inexistente ou ilegível: $plano"

  if ! jq -e '
    type == "object" and
    (.id_plano | type == "string" and length > 0) and
    (.tarefas | type == "array") and
    all(.tarefas[];
      type == "object" and
      (.id | type == "string" and length > 0) and
      ((.conta == null) or (.conta | type == "string")) and
      ((.modelo == null) or (.modelo | type == "string"))
    )
  ' "$plano" >/dev/null 2>&1; then
    erro_uso "plano JSON inválido (esperado objeto com id_plano, tarefas[].id e conta/modelo string|null): $plano"
  fi

  local id_plano base_raw
  id_plano="$(jq -r '.id_plano' "$plano")"
  validar_id "$id_plano"

  # Valida unicidade de IDs e regras de conta/modelo nas tarefas do plano (sem colapsar campos vazios nem engolir falha do jq)
  local tarefas_b64=""
  if ! tarefas_b64="$(jq -r '.tarefas[] | [(.id | @base64), ((.conta // "") | @base64), ((.modelo // "") | @base64)] | join("|")' "$plano")"; then
    erro_uso "falha ao processar tarefas do plano: $plano"
  fi

  local t_ids_seen=" " b64_id b64_conta b64_modelo t_id t_conta t_modelo
  if [[ -n "$tarefas_b64" ]]; then
    while IFS='|' read -r b64_id b64_conta b64_modelo; do
      t_id=""
      t_conta=""
      t_modelo=""
      if [[ -n "$b64_id" ]]; then
        t_id="$(printf '%s' "$b64_id" | base64 -d; printf x)"
        t_id="${t_id%x}"
      fi
      if [[ -n "$b64_conta" ]]; then
        t_conta="$(printf '%s' "$b64_conta" | base64 -d; printf x)"
        t_conta="${t_conta%x}"
      fi
      if [[ -n "$b64_modelo" ]]; then
        t_modelo="$(printf '%s' "$b64_modelo" | base64 -d; printf x)"
        t_modelo="${t_modelo%x}"
      fi

      validar_id "$t_id"
      if [[ "$t_ids_seen" == *" $t_id "* ]]; then
        erro_uso "ID de tarefa duplicado no plano '$id_plano': $t_id"
      fi
      t_ids_seen+="$t_id "
      if [[ -n "$t_conta" ]]; then
        validar_id "$t_conta"
      fi
      if [[ -n "$t_modelo" ]]; then
        validar_modelo "$t_modelo"
      fi
    done <<<"$tarefas_b64"
  fi

  resolver_contexto false

  base_raw="$(jq -r 'if (.base | type == "string" and length > 0) then .base else "HEAD" end' "$plano")"
  local base_inicial="$base_raw"
  if [[ -n "$MAIN_ROOT" ]]; then
    local resolved=""
    if resolved="$(git -C "$MAIN_ROOT" rev-parse --verify --quiet "${base_raw}^{commit}" 2>/dev/null)"; then
      base_inicial="$resolved"
    fi
  fi

  local estado_file="$ORQ_DIR_PATH/estado/${id_plano}.json"
  if [[ -e "$estado_file" && "$forcar" != true ]]; then
    printf 'Erro: estado do plano %s já existe em %s (use --forcar para sobrescrever)\n' "$id_plano" "$estado_file" >&2
    exit 1
  fi

  local ts json_out total
  ts="$(agora_iso)"
  json_out="$(jq -n \
    --slurpfile plano "$plano" \
    --arg id_plano "$id_plano" \
    --arg base_inicial "$base_inicial" \
    --arg ts "$ts" '
    {
      id_plano: $id_plano,
      base_inicial: $base_inicial,
      atualizado_em: $ts,
      tarefas: (
        reduce $plano[0].tarefas[] as $t ({};
          .[$t.id] = {
            estado: "PENDENTE",
            correcoes: 0,
            conta: (if ($t.conta | type == "string" and length > 0) then $t.conta else null end),
            modelo: (if ($t.modelo | type == "string" and length > 0) then $t.modelo else null end),
            base_wt: null,
            motivo_bloqueio: null
          }
        )
      )
    }
  ')"

  gravar_json_atomico "$estado_file" "$json_out"
  total="$(jq -r '.tarefas | length' "$estado_file")"
  printf '%s iniciado total=%s\n' "$id_plano" "$total"
}

cmd_atualizar() {
  local id_plano="" tarefa="" estado=""
  local tem_correcoes=false correcoes=""
  local tem_conta=false conta=""
  local tem_modelo=false modelo=""
  local tem_base=false base_wt=""
  local tem_motivo=false motivo=""

  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      --id-plano)
        [[ $# -ge 2 ]] || erro_uso "--id-plano exige um valor"
        id_plano="$2"
        shift 2
        ;;
      --id-plano=*)
        id_plano="${1#--id-plano=}"
        shift
        ;;
      --tarefa)
        [[ $# -ge 2 ]] || erro_uso "--tarefa exige um valor"
        tarefa="$2"
        shift 2
        ;;
      --tarefa=*)
        tarefa="${1#--tarefa=}"
        shift
        ;;
      --estado)
        [[ $# -ge 2 ]] || erro_uso "--estado exige um valor"
        estado="$2"
        shift 2
        ;;
      --estado=*)
        estado="${1#--estado=}"
        shift
        ;;
      --correcoes)
        [[ $# -ge 2 ]] || erro_uso "--correcoes exige um valor"
        tem_correcoes=true
        correcoes="$2"
        shift 2
        ;;
      --correcoes=*)
        tem_correcoes=true
        correcoes="${1#--correcoes=}"
        shift
        ;;
      --conta)
        [[ $# -ge 2 ]] || erro_uso "--conta exige um valor"
        tem_conta=true
        conta="$2"
        shift 2
        ;;
      --conta=*)
        tem_conta=true
        conta="${1#--conta=}"
        shift
        ;;
      --modelo)
        [[ $# -ge 2 ]] || erro_uso "--modelo exige um valor"
        tem_modelo=true
        modelo="$2"
        shift 2
        ;;
      --modelo=*)
        tem_modelo=true
        modelo="${1#--modelo=}"
        shift
        ;;
      --base)
        [[ $# -ge 2 ]] || erro_uso "--base exige um valor"
        tem_base=true
        base_wt="$2"
        shift 2
        ;;
      --base=*)
        tem_base=true
        base_wt="${1#--base=}"
        shift
        ;;
      --motivo)
        [[ $# -ge 2 ]] || erro_uso "--motivo exige um valor"
        tem_motivo=true
        motivo="$2"
        shift 2
        ;;
      --motivo=*)
        tem_motivo=true
        motivo="${1#--motivo=}"
        shift
        ;;
      *)
        erro_uso "opção ou argumento inválido para 'atualizar': $1"
        ;;
    esac
  done

  [[ -n "$id_plano" ]] || erro_uso "--id-plano é obrigatório para 'atualizar'"
  [[ -n "$tarefa" ]] || erro_uso "--tarefa é obrigatório para 'atualizar'"
  [[ -n "$estado" ]] || erro_uso "--estado é obrigatório para 'atualizar'"

  validar_id "$id_plano"
  validar_id "$tarefa"
  validar_estado "$estado"

  if [[ "$tem_correcoes" == true ]]; then
    if [[ ! "$correcoes" =~ ^[0-9]+$ ]]; then
      erro_uso "--correcoes deve ser um inteiro não negativo: '$correcoes'"
    fi
  fi
  if [[ "$tem_conta" == true ]]; then
    validar_id "$conta"
  fi
  if [[ "$tem_modelo" == true ]]; then
    validar_modelo "$modelo"
  fi
  if [[ "$tem_base" == true ]]; then
    if [[ -z "${base_wt//[[:space:]]/}" ]]; then
      erro_uso "--base não pode ser vazio"
    fi
  fi

  resolver_contexto false
  local estado_file="$ORQ_DIR_PATH/estado/${id_plano}.json"
  ler_estado_valido "$estado_file"

  if ! jq -e --arg t "$tarefa" '.tarefas | has($t)' "$estado_file" >/dev/null 2>&1; then
    printf 'Erro: tarefa %s não encontrada no plano %s\n' "$tarefa" "$id_plano" >&2
    exit 1
  fi

  local ts json_out
  ts="$(agora_iso)"
  json_out="$(jq \
    --arg t "$tarefa" \
    --arg estado "$estado" \
    --arg ts "$ts" \
    --argjson tem_correcoes "$tem_correcoes" \
    --arg correcoes "${correcoes:-0}" \
    --argjson tem_conta "$tem_conta" \
    --arg conta "$conta" \
    --argjson tem_modelo "$tem_modelo" \
    --arg modelo "$modelo" \
    --argjson tem_base "$tem_base" \
    --arg base_wt "$base_wt" \
    --argjson tem_motivo "$tem_motivo" \
    --arg motivo "$motivo" '
    .atualizado_em = $ts |
    .tarefas[$t].estado = $estado |
    (if $tem_correcoes then .tarefas[$t].correcoes = ($correcoes | tonumber) else . end) |
    (if $tem_conta then .tarefas[$t].conta = $conta else . end) |
    (if $tem_modelo then .tarefas[$t].modelo = $modelo else . end) |
    (if $tem_base then .tarefas[$t].base_wt = $base_wt else . end) |
    (if $tem_motivo then .tarefas[$t].motivo_bloqueio = (if ($motivo | length) > 0 then $motivo else null end) else . end)
  ' "$estado_file")"

  gravar_json_atomico "$estado_file" "$json_out"
  printf '%s %s estado=%s\n' "$id_plano" "$tarefa" "$estado"
}

parse_id_plano_e_remoto() {
  local subcmd="$1" permitir_remoto="$2"
  shift 2
  PARSED_ID_PLANO=""
  PARSED_REMOTO=""
  PARSED_REMOTO_EXPLICITO=false

  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      --id-plano)
        [[ $# -ge 2 ]] || erro_uso "--id-plano exige um valor"
        PARSED_ID_PLANO="$2"
        shift 2
        ;;
      --id-plano=*)
        PARSED_ID_PLANO="${1#--id-plano=}"
        shift
        ;;
      --remoto)
        [[ "$permitir_remoto" == true ]] || erro_uso "opção desconhecida para '$subcmd': $1"
        [[ $# -ge 2 ]] || erro_uso "--remoto exige um nome"
        PARSED_REMOTO="$2"
        [[ -n "$PARSED_REMOTO" ]] || erro_uso "--remoto exige um nome"
        PARSED_REMOTO_EXPLICITO=true
        shift 2
        ;;
      --remoto=*)
        [[ "$permitir_remoto" == true ]] || erro_uso "opção desconhecida para '$subcmd': $1"
        PARSED_REMOTO="${1#--remoto=}"
        [[ -n "$PARSED_REMOTO" ]] || erro_uso "--remoto exige um nome"
        PARSED_REMOTO_EXPLICITO=true
        shift
        ;;
      *)
        erro_uso "opção ou argumento inválido para '$subcmd': $1"
        ;;
    esac
  done

  [[ -n "$PARSED_ID_PLANO" ]] || erro_uso "--id-plano é obrigatório para '$subcmd'"
  validar_id "$PARSED_ID_PLANO"
  if [[ "$PARSED_REMOTO_EXPLICITO" == true ]]; then
    validar_remoto "$PARSED_REMOTO"
  fi
}

cmd_resumo() {
  parse_id_plano_e_remoto "resumo" false "$@"
  resolver_contexto false
  local estado_file="$ORQ_DIR_PATH/estado/${PARSED_ID_PLANO}.json"
  ler_estado_valido "$estado_file"
  imprimir_resumo "$estado_file"
}

cmd_salvar() {
  parse_id_plano_e_remoto "salvar" true "$@"
  local id_plano="$PARSED_ID_PLANO"
  local remoto_explicito="$PARSED_REMOTO_EXPLICITO"

  resolver_contexto true
  local estado_file="$ORQ_DIR_PATH/estado/${id_plano}.json"
  ler_estado_valido "$estado_file"

  local remoto ref="refs/heads/orq/estado"
  remoto="$(resolver_remoto "$PARSED_REMOTO")"
  validar_remoto "$remoto"

  if [[ "$remoto_explicito" == true ]] && ! git -C "$MAIN_ROOT" remote | grep -qxF -- "$remoto"; then
    printf 'Erro: remoto %s não encontrado\n' "$remoto" >&2
    exit 1
  fi

  local blob_sha parent_sha="" tree_input="" tree_sha commit_sha
  blob_sha="$(git -C "$MAIN_ROOT" hash-object -w "$estado_file")"

  if parent_sha="$(git -C "$MAIN_ROOT" rev-parse --verify --quiet "${ref}^{commit}" 2>/dev/null)"; then
    tree_input="$(git -C "$MAIN_ROOT" ls-tree "$parent_sha" | awk -F'\t' -v target="${id_plano}.json" '$2 != target')"
  fi

  if [[ -n "$tree_input" ]]; then
    tree_sha="$( { printf '%s\n' "$tree_input"; printf '100644 blob %s\t%s.json\n' "$blob_sha" "$id_plano"; } | git -C "$MAIN_ROOT" mktree )"
  else
    tree_sha="$( printf '100644 blob %s\t%s.json\n' "$blob_sha" "$id_plano" | git -C "$MAIN_ROOT" mktree )"
  fi

  local -a commit_args=(-m "estado: $id_plano")
  if [[ -n "$parent_sha" ]]; then
    commit_args=(-p "$parent_sha" "${commit_args[@]}")
  fi

  if git -C "$MAIN_ROOT" var GIT_COMMITTER_IDENT >/dev/null 2>&1; then
    commit_sha="$(git -C "$MAIN_ROOT" commit-tree "$tree_sha" "${commit_args[@]}")"
  else
    commit_sha="$(
      GIT_AUTHOR_NAME="orq" \
      GIT_AUTHOR_EMAIL="orq@local" \
      GIT_COMMITTER_NAME="orq" \
      GIT_COMMITTER_EMAIL="orq@local" \
      git -C "$MAIN_ROOT" commit-tree "$tree_sha" "${commit_args[@]}"
    )"
  fi

  if [[ -n "$parent_sha" ]]; then
    git -C "$MAIN_ROOT" update-ref "$ref" "$commit_sha" "$parent_sha"
  else
    git -C "$MAIN_ROOT" update-ref "$ref" "$commit_sha"
  fi

  if git -C "$MAIN_ROOT" remote | grep -qxF -- "$remoto"; then
    local push_out=""
    if ! push_out="$(git -C "$MAIN_ROOT" push --force "$remoto" "${ref}:${ref}" 2>&1)"; then
      printf 'Erro ao enviar %s para %s: %s\n' "$ref" "$remoto" "$push_out" >&2
      exit 1
    fi
    printf '%s salvo remoto=%s\n' "$id_plano" "$remoto"
  else
    printf '%s salvo remoto=local\n' "$id_plano"
  fi
}

cmd_restaurar() {
  parse_id_plano_e_remoto "restaurar" true "$@"
  local id_plano="$PARSED_ID_PLANO"
  local remoto_explicito="$PARSED_REMOTO_EXPLICITO"

  resolver_contexto true
  local remoto ref="refs/heads/orq/estado"
  remoto="$(resolver_remoto "$PARSED_REMOTO")"
  validar_remoto "$remoto"

  local remoto_existe=false
  if git -C "$MAIN_ROOT" remote | grep -qxF -- "$remoto"; then
    remoto_existe=true
  elif [[ "$remoto_explicito" == true ]]; then
    printf 'Erro: remoto %s não encontrado\n' "$remoto" >&2
    exit 1
  fi

  if [[ "$remoto_existe" == true ]]; then
    local ls_estado="" fetch_out=""
    if ! ls_estado="$(git -C "$MAIN_ROOT" ls-remote --heads "$remoto" "$ref" 2>&1)"; then
      printf 'Erro ao consultar remoto %s: %s\n' "$remoto" "$ls_estado" >&2
      exit 1
    fi
    if [[ -n "$ls_estado" ]]; then
      if ! fetch_out="$(git -C "$MAIN_ROOT" fetch "$remoto" "+${ref}:${ref}" 2>&1)"; then
        printf 'Erro ao buscar %s de %s: %s\n' "$ref" "$remoto" "$fetch_out" >&2
        exit 1
      fi
    fi

    local ls_agentes="" r_sha r_ref l_sha
    if ! ls_agentes="$(git -C "$MAIN_ROOT" ls-remote --heads "$remoto" "refs/heads/agente/*" 2>&1)"; then
      printf 'Erro ao listar branches agente/* em %s: %s\n' "$remoto" "$ls_agentes" >&2
      exit 1
    fi
    while read -r r_sha r_ref; do
      [[ -n "${r_sha:-}" && -n "${r_ref:-}" ]] || continue
      l_sha="$(git -C "$MAIN_ROOT" rev-parse --verify --quiet "$r_ref" 2>/dev/null || true)"
      if [[ "$l_sha" != "$r_sha" ]]; then
        if ! fetch_out="$(git -C "$MAIN_ROOT" fetch "$remoto" "+${r_ref}:${r_ref}" 2>&1)"; then
          printf 'Erro ao buscar %s de %s: %s\n' "$r_ref" "$remoto" "$fetch_out" >&2
          exit 1
        fi
      fi
    done <<<"$ls_agentes"
  fi

  if ! git -C "$MAIN_ROOT" cat-file -e "${ref}:${id_plano}.json" 2>/dev/null; then
    printf 'Erro: estado %s.json não encontrado em %s\n' "$id_plano" "$ref" >&2
    exit 1
  fi

  local json_raw estado_file
  json_raw="$(git -C "$MAIN_ROOT" show "${ref}:${id_plano}.json")"
  if ! printf '%s\n' "$json_raw" | jq -e --arg p "$id_plano" 'type == "object" and .id_plano == $p and (.tarefas | type == "object")' >/dev/null 2>&1; then
    printf 'Erro: JSON inválido em %s:%s.json\n' "$ref" "$id_plano" >&2
    exit 1
  fi

  estado_file="$ORQ_DIR_PATH/estado/${id_plano}.json"
  gravar_json_atomico "$estado_file" "$json_raw"

  local -a wt_remoto_args=()
  if [[ "$remoto_explicito" == true ]]; then
    wt_remoto_args=(--remoto "$remoto")
  fi

  local task_ids="" task_id
  if ! task_ids="$(jq -r '.tarefas | to_entries[] | select(.value.estado != "INTEGRADO") | .key' "$estado_file")"; then
    printf 'Erro ao ler tarefas de %s\n' "$estado_file" >&2
    exit 1
  fi
  if [[ -n "$task_ids" ]]; then
    while IFS= read -r task_id; do
      [[ -n "$task_id" ]] || continue
      validar_id "$task_id"
      if git -C "$MAIN_ROOT" show-ref --verify --quiet "refs/heads/agente/$task_id"; then
        if ! (cd "$MAIN_ROOT" && ORQ_DIR="$ORQ_DIR_PATH" ORQ_CONFIG="$ORQ_CONFIG_PATH" bash "$SCRIPT_DIR/worktree.sh" restaurar "$task_id" "${wt_remoto_args[@]}" >/dev/null); then
          printf 'Erro ao restaurar worktree da tarefa %s\n' "$task_id" >&2
          exit 1
        fi
      fi
    done <<<"$task_ids"
  fi

  imprimir_resumo "$estado_file"
}

main() {
  if [[ $# -eq 0 ]]; then
    erro_uso "subcomando obrigatório"
  fi

  case "$1" in
    -h|--help)
      uso
      exit 0
      ;;
    iniciar)
      shift
      cmd_iniciar "$@"
      ;;
    atualizar)
      shift
      cmd_atualizar "$@"
      ;;
    resumo)
      shift
      cmd_resumo "$@"
      ;;
    salvar)
      shift
      cmd_salvar "$@"
      ;;
    restaurar)
      shift
      cmd_restaurar "$@"
      ;;
    *)
      erro_uso "subcomando inválido: $1"
      ;;
  esac
}

main "$@"
