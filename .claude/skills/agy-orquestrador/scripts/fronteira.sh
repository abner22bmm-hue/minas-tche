#!/usr/bin/env bash
set -euo pipefail

uso() {
  cat <<'EOF'
Uso:
  fronteira.sh --id ID --dir D --base REF [--arquivos "a,b,c"] [--brief F]
  fronteira.sh -h | --help

Valida árvore limpa, presença de commits em BASE..HEAD e fronteira exclusiva
de arquivos modificados no worktree D.

Opções obrigatórias:
  --id ID            Identificador da tarefa
  --dir D            Diretório (worktree) a validar
  --base REF         Referência git base para comparar BASE..HEAD

Opções opcionais:
  --arquivos LISTA   Lista de caminhos permitidos separados por vírgula
  --brief F          Caminho explícito do arquivo de brief
  -h, --help         Mostra esta ajuda e sai com código 0

Códigos de saída:
  0   FRONTEIRA=OK
  1   FRONTEIRA=VIOLADA
  2   FRONTEIRA=SUJA
  3   FRONTEIRA=SEM_COMMITS
  64  Erro de uso, argumentos inválidos ou sem lista de arquivos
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

trim() {
  local s="$1"
  s="${s#"${s%%[![:space:]]*}"}"
  s="${s%"${s##*[![:space:]]}"}"
  printf '%s' "$s"
}

limpar_caminho() {
  local s="$1"
  s="${s//\`/}"
  s="$(trim "$s")"
  s="${s#./}"
  printf '%s' "$s"
}

resolver_orq_dir() {
  local dir="$1"
  local common_dir main_root
  common_dir="$(git -C "$dir" rev-parse --git-common-dir 2>/dev/null)" || {
    erro_uso "diretório '$dir' não pertence a um repositório git"
  }
  main_root="$(cd "$dir" && cd "$common_dir/.." && pwd -P)"
  if [[ -n "${ORQ_DIR:-}" ]]; then
    case "$ORQ_DIR" in
      /*) printf '%s\n' "$ORQ_DIR" ;;
      *) printf '%s\n' "$PWD/$ORQ_DIR" ;;
    esac
  else
    printf '%s\n' "$main_root/.orq"
  fi
}

resolver_briefs_dir() {
  local dir="$1"
  local orq_dir="$2"
  local common_dir main_root orq_config cfg_briefs
  common_dir="$(git -C "$dir" rev-parse --git-common-dir 2>/dev/null)"
  main_root="$(cd "$dir" && cd "$common_dir/.." && pwd -P)"
  orq_config="${ORQ_CONFIG:-$orq_dir/config.json}"

  if [[ -f "$orq_config" ]]; then
    if ! jq empty "$orq_config" >/dev/null 2>&1; then
      erro_uso "JSON inválido em ORQ_CONFIG: $orq_config"
    fi
  fi

  if [[ -n "${ORQ_BRIEFS_DIR:-}" ]]; then
    printf '%s\n' "$ORQ_BRIEFS_DIR"
    return
  fi

  if [[ -f "$orq_config" ]]; then
    cfg_briefs="$(jq -r '.briefs_dir // empty' "$orq_config")"
    if [[ -n "$cfg_briefs" ]]; then
      case "$cfg_briefs" in
        /*) printf '%s\n' "$cfg_briefs" ;;
        *) printf '%s\n' "$main_root/$cfg_briefs" ;;
      esac
      return
    fi
  fi

  printf '%s\n' "$orq_dir/briefs"
}

extrair_arquivos_brief() {
  local brief_path="$1"
  awk '
    BEGIN { in_sec = 0; in_comment = 0 }
    {
      line = $0
      if (in_comment) {
        if (index(line, "-->") > 0) {
          sub(/^.*-->/, "", line)
          in_comment = 0
        } else {
          next
        }
      }
      while (match(line, /<!--/)) {
        before = substr(line, 1, RSTART - 1)
        rest = substr(line, RSTART + 4)
        if (index(rest, "-->") > 0) {
          sub(/^.*-->/, "", rest)
          line = before rest
        } else {
          line = before
          in_comment = 1
          break
        }
      }
      if (line ~ /^##[[:space:]]+Arquivos([[:space:]]|$)/) {
        in_sec = 1
        next
      }
      if (in_sec && line ~ /^##[[:space:]]+/) {
        in_sec = 0
        next
      }
      if (in_sec && line ~ /^[[:space:]]*-[[:space:]]+/) {
        sub(/^[[:space:]]*-[[:space:]]+/, "", line)
        print line
      }
    }
  ' "$brief_path"
}

arquivo_permitido() {
  local alvo="$1"
  shift
  local item
  for item in "$@"; do
    if [[ "$alvo" == "$item" ]]; then
      return 0
    fi
  done
  return 1
}

main() {
  local id=""
  local dir=""
  local base=""
  local arquivos_arg=""
  local tem_arquivos_arg=0
  local brief_arg=""

  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      --id)
        [[ $# -ge 2 ]] || erro_uso "--id requer um valor"
        id="$2"
        shift 2
        ;;
      --dir)
        [[ $# -ge 2 ]] || erro_uso "--dir requer um valor"
        dir="$2"
        shift 2
        ;;
      --base)
        [[ $# -ge 2 ]] || erro_uso "--base requer um valor"
        base="$2"
        shift 2
        ;;
      --arquivos)
        [[ $# -ge 2 ]] || erro_uso "--arquivos requer um valor"
        arquivos_arg="$2"
        tem_arquivos_arg=1
        shift 2
        ;;
      --brief)
        [[ $# -ge 2 ]] || erro_uso "--brief requer um valor"
        brief_arg="$2"
        shift 2
        ;;
      *)
        erro_uso "opção desconhecida: $1"
        ;;
    esac
  done

  [[ -n "$id" ]] || erro_uso "--id é obrigatório"
  validar_id "$id"
  [[ -n "$dir" ]] || erro_uso "--dir é obrigatório"
  [[ -d "$dir" ]] || erro_uso "diretório não encontrado: $dir"
  [[ -n "$base" ]] || erro_uso "--base é obrigatório"

  local orq_dir briefs_dir
  orq_dir="$(resolver_orq_dir "$dir")"
  briefs_dir="$(resolver_briefs_dir "$dir" "$orq_dir")"

  if ! git -C "$dir" rev-parse --verify "${base}^{commit}" >/dev/null 2>&1; then
    erro_uso "referência base inválida em '$dir': $base"
  fi

  local -a permitidos=()
  local item limpo

  if [[ "$tem_arquivos_arg" -eq 1 ]]; then
    local -a bruto=()
    IFS=',' read -r -a bruto <<<"$arquivos_arg"
    for item in "${bruto[@]}"; do
      limpo="$(limpar_caminho "$item")"
      if [[ -n "$limpo" ]]; then
        permitidos+=("$limpo")
      fi
    done
    if [[ ${#permitidos[@]} -eq 0 ]]; then
      erro_uso "--arquivos não contém nenhum caminho válido"
    fi
  else
    local brief_path=""
    if [[ -n "$brief_arg" ]]; then
      [[ -f "$brief_arg" ]] || erro_uso "brief não encontrado: $brief_arg"
      brief_path="$brief_arg"
    elif [[ -f "$briefs_dir/$id.md" ]]; then
      brief_path="$briefs_dir/$id.md"
    elif [[ -f "$dir/docs/briefs/$id.md" ]]; then
      brief_path="$dir/docs/briefs/$id.md"
    else
      erro_uso "nenhum brief encontrado e --arquivos não informado"
    fi

    while IFS= read -r item; do
      limpo="$(limpar_caminho "$item")"
      if [[ -n "$limpo" ]]; then
        permitidos+=("$limpo")
      fi
    done < <(extrair_arquivos_brief "$brief_path")

    if [[ ${#permitidos[@]} -eq 0 ]]; then
      erro_uso "seção '## Arquivos' ausente ou vazia em $brief_path"
    fi
  fi

  # Compatibilidade legada: sempre tolerar docs/relatorios/<ID>.md
  local relatorio_legado="docs/relatorios/$id.md"
  if ! arquivo_permitido "$relatorio_legado" "${permitidos[@]}"; then
    permitidos+=("$relatorio_legado")
  fi

  local log_dir="$orq_dir/logs"
  local log_file="$log_dir/fronteira-$id.log"
  mkdir -p "$log_dir"

  # 1. Verificar árvore limpa (ignorando .orq/ não rastreado)
  local status_sujo=""
  status_sujo="$(git -C "$dir" -c core.quotepath=false status --porcelain | grep -vE '^\?\? \.orq(/|$)' || true)"
  if [[ -n "$status_sujo" ]]; then
    printf '%s\n' "$status_sujo" >"$log_file"
    printf '%s FRONTEIRA=SUJA log=%s\n' "$id" "$log_file"
    exit 2
  fi

  # 2. Verificar presença de commits em BASE..HEAD
  local -a alterados=()
  local linha
  while IFS= read -r linha; do
    if [[ -n "$linha" ]]; then
      alterados+=("$linha")
    fi
  done < <(git -C "$dir" -c core.quotepath=false diff --name-only "$base..HEAD")

  if [[ ${#alterados[@]} -eq 0 ]]; then
    printf 'Sem commits em %s..HEAD\n' "$base" >"$log_file"
    printf '%s FRONTEIRA=SEM_COMMITS log=%s\n' "$id" "$log_file"
    exit 3
  fi

  # 3. Verificar fronteira exclusiva de arquivos
  local -a violacoes=()
  for linha in "${alterados[@]}"; do
    if ! arquivo_permitido "$linha" "${permitidos[@]}"; then
      violacoes+=("$linha")
    fi
  done

  if [[ ${#violacoes[@]} -gt 0 ]]; then
    {
      printf 'Violacoes (%d):\n' "${#violacoes[@]}"
      printf '%s\n' "${violacoes[@]}"
    } >"$log_file"
    printf '%s FRONTEIRA=VIOLADA violacoes=%d log=%s\n' "$id" "${#violacoes[@]}" "$log_file"
    exit 1
  fi

  # 4. Tudo dentro da fronteira
  {
    printf 'Arquivos validados (%d):\n' "${#alterados[@]}"
    printf '%s\n' "${alterados[@]}"
  } >"$log_file"
  printf '%s FRONTEIRA=OK arquivos=%d\n' "$id" "${#alterados[@]}"
  exit 0
}

main "$@"
