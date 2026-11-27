#!/usr/bin/env bash
set -euo pipefail

uso() {
  cat <<'EOF'
Uso:
  status.sh [ID...]       Mostra resumo das tarefas em ORQ_DIR/status/ ordenadas por inicio
  status.sh -h | --help   Mostra esta ajuda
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
    erro_uso "ID inválido: '$val' (permitido: [A-Za-z0-9._-]+, exceto '.' e '..')"
  fi
}

resolver_orq_dir() {
  if [[ -n "${ORQ_DIR:-}" ]]; then
    case "$ORQ_DIR" in
      /*) printf '%s\n' "$ORQ_DIR" ;;
      *)  printf '%s\n' "$PWD/$ORQ_DIR" ;;
    esac
    return 0
  fi

  local common_dir main_root
  if common_dir="$(git rev-parse --git-common-dir 2>/dev/null)"; then
    main_root="$(cd "$common_dir/.." && pwd -P)"
    printf '%s\n' "$main_root/.orq"
  else
    printf 'Erro: ORQ_DIR não definido e fora de repositório git\n' >&2
    exit 64
  fi
}

extrair_status_tsv() {
  local file_path="$1"
  local file_id="$2"

  jq -ers --arg file_id "$file_id" '
    def nao_vazia: (type == "string") and (test("^\\s*$") | not);
    if length != 1 then error("json invalido") else .[0] end |
    if type != "object" then error("nao e objeto") else . end |
    (if has("id") and .id != null then .id else $file_id end) as $id |
    if ($id | nao_vazia | not) then error("id invalido") else . end |
    if (.conta | nao_vazia | not) then error("conta invalida") else . end |
    if (.modelo | nao_vazia | not) then error("modelo invalido") else . end |
    if (.inicio | nao_vazia | not) then error("inicio invalido") else . end |
    if (.fim | nao_vazia | not) then error("fim invalido") else . end |
    if (.exit | type) != "number" or ((.exit | floor) != .exit) then error("exit invalido") else . end |
    if (.cota_esgotada | type) != "boolean" then error("cota_esgotada invalido") else . end |
    if (.sem_login | type) != "boolean" then error("sem_login invalido") else . end |
    (if (has("travado") | not) then false
     elif (.travado | type) == "boolean" then .travado
     else error("travado invalido") end) as $travado |
    [$id, .conta, .modelo, (.exit | tostring), (.cota_esgotada | tostring), (.sem_login | tostring), ($travado | tostring), .inicio, .fim] |
    @tsv
  ' "$file_path" 2>/dev/null
}

main() {
  local ids=()
  local fim_opcoes=false

  while [[ $# -gt 0 ]]; do
    if [[ "$fim_opcoes" == false ]]; then
      case "$1" in
        -h|--help)
          uso
          exit 0
          ;;
        --)
          fim_opcoes=true
          shift
          continue
          ;;
        -*)
          erro_uso "opção desconhecida: $1"
          ;;
      esac
    fi
    validar_id "$1"
    ids+=("$1")
    shift
  done

  local orq_dir status_dir
  orq_dir="$(resolver_orq_dir)"
  status_dir="$orq_dir/status"

  local files=()
  if [[ ${#ids[@]} -eq 0 ]]; then
    if [[ -d "$status_dir" ]]; then
      shopt -s nullglob
      files=("$status_dir"/*.json)
      shopt -u nullglob
    fi
  else
    local seen_ids=" "
    local req_id f
    for req_id in "${ids[@]}"; do
      if [[ "$seen_ids" == *" $req_id "* ]]; then
        continue
      fi
      seen_ids+="$req_id "
      f="$status_dir/${req_id}.json"
      if [[ -f "$f" ]]; then
        files+=("$f")
      fi
    done
  fi

  if [[ ${#files[@]} -eq 0 ]]; then
    printf 'nenhum status\n'
    exit 0
  fi

  local valid_rows=()
  local invalid_lines=()
  local exit_code=0
  local f file_id parsed
  local j_id j_conta j_modelo j_exit j_cota j_login j_travado j_inicio j_fim
  local inicio_sec fim_sec inicio_sort dur line

  for f in "${files[@]}"; do
    file_id="$(basename "$f" .json)"
    parsed=""
    if ! parsed="$(extrair_status_tsv "$f" "$file_id")" || [[ -z "$parsed" ]]; then
      invalid_lines+=("${file_id} INVALIDO")
      exit_code=1
      continue
    fi

    IFS=$'\t' read -r j_id j_conta j_modelo j_exit j_cota j_login j_travado j_inicio j_fim <<<"$parsed"

    if ! inicio_sec="$(date -d "$j_inicio" +%s 2>/dev/null)" || \
       ! fim_sec="$(date -d "$j_fim" +%s 2>/dev/null)" || \
       ! inicio_sort="$(date -d "$j_inicio" +%s%N 2>/dev/null)"; then
      invalid_lines+=("${file_id} INVALIDO")
      exit_code=1
      continue
    fi

    dur=$(( fim_sec - inicio_sec ))
    line="${j_id} ${j_conta} ${j_modelo} exit=${j_exit} cota_esgotada=${j_cota} sem_login=${j_login} travado=${j_travado} dur=${dur}s"
    valid_rows+=("${inicio_sort}"$'\t'"${j_id}"$'\t'"${line}")
  done

  if [[ ${#valid_rows[@]} -gt 0 ]]; then
    printf '%s\n' "${valid_rows[@]}" | LC_ALL=C sort -t$'\t' -k1,1n -k2,2 | cut -f3-
  fi
  if [[ ${#invalid_lines[@]} -gt 0 ]]; then
    printf '%s\n' "${invalid_lines[@]}"
  fi

  exit "$exit_code"
}

main "$@"
