#!/usr/bin/env bash
set -euo pipefail

uso() {
  cat <<'EOF'
Uso:
  integrar.sh ID [--testes "<comando>"] [--limpar-remoto]   Integra branch agente/ID na branch atual com --no-ff
  integrar.sh -h | --help                                   Mostra esta ajuda
EOF
}

erro_uso() {
  echo "Erro de uso: $1" >&2
  uso >&2
  exit 64
}

validar_id() {
  local val="$1"
  if [[ "$val" == "." || "$val" == ".." || ! "$val" =~ ^[A-Za-z0-9._-]+$ ]]; then
    erro_uso "ID inválido: '$val' (permitido: [A-Za-z0-9._-]+, exceto '.' e '..')"
  fi
}

resolver_caminho_env() {
  local raw="$1" base="$2"
  case "$raw" in
    /*) echo "$raw" ;;
    *) echo "$base/$raw" ;;
  esac
}

ler_config_str() {
  local cfg="$1" campo="$2"
  if [[ -f "$cfg" ]]; then
    jq -r --arg k "$campo" '.[$k] // "" | if type == "string" then . else "" end' "$cfg"
  else
    echo ""
  fi
}

main() {
  local id="" test_cmd="" test_cmd_explicit=false limpar_remoto=false

  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      --testes)
        shift
        if [[ $# -eq 0 ]]; then
          erro_uso "--testes exige um comando"
        fi
        test_cmd="$1"
        test_cmd_explicit=true
        if [[ -z "${test_cmd//[[:space:]]/}" ]]; then
          erro_uso "--testes não pode ser vazio"
        fi
        ;;
      --testes=*)
        test_cmd="${1#--testes=}"
        test_cmd_explicit=true
        if [[ -z "${test_cmd//[[:space:]]/}" ]]; then
          erro_uso "--testes não pode ser vazio"
        fi
        ;;
      --limpar-remoto)
        limpar_remoto=true
        ;;
      -*)
        erro_uso "opção desconhecida: $1"
        ;;
      *)
        if [[ -z "$id" ]]; then
          id="$1"
        else
          erro_uso "argumentos em excesso: $1"
        fi
        ;;
    esac
    shift
  done

  if [[ -z "$id" ]]; then
    erro_uso "ID obrigatório"
  fi
  validar_id "$id"

  local script_dir common_dir main_root toplevel orq_dir orq_config
  script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
  common_dir="$(git rev-parse --git-common-dir 2>/dev/null)" || {
    echo "Erro: diretório atual não é um repositório git." >&2
    exit 1
  }
  main_root="$(cd "$common_dir/.." && pwd -P)"
  if git -C "$main_root" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    toplevel="$main_root"
  else
    toplevel="$(git rev-parse --show-toplevel 2>/dev/null)" || {
      echo "Erro: diretório atual não possui árvore de trabalho git." >&2
      exit 1
    }
  fi

  if [[ -n "${ORQ_DIR:-}" ]]; then
    orq_dir="$(resolver_caminho_env "$ORQ_DIR" "$PWD")"
  else
    orq_dir="$main_root/.orq"
  fi

  if [[ -n "${ORQ_CONFIG:-}" ]]; then
    orq_config="$(resolver_caminho_env "$ORQ_CONFIG" "$PWD")"
  else
    orq_config="$orq_dir/config.json"
  fi

  if [[ -e "$orq_config" ]]; then
    if [[ ! -f "$orq_config" ]] || ! jq -e 'type == "object"' "$orq_config" >/dev/null 2>&1; then
      echo "Erro: ORQ_CONFIG inválido ($orq_config)" >&2
      exit 64
    fi
  fi

  if [[ "$test_cmd_explicit" == false ]]; then
    if [[ -n "${ORQ_TESTES:-}" && -n "${ORQ_TESTES//[[:space:]]/}" ]]; then
      test_cmd="$ORQ_TESTES"
    else
      local cfg_testes
      cfg_testes="$(ler_config_str "$orq_config" "testes")"
      if [[ -n "${cfg_testes//[[:space:]]/}" ]]; then
        test_cmd="$cfg_testes"
      fi
    fi
  fi

  if [[ -z "${test_cmd//[[:space:]]/}" ]]; then
    echo "Erro: comando de testes não configurado (--testes, ORQ_TESTES ou .testes em ORQ_CONFIG)" >&2
    exit 64
  fi

  cd "$toplevel"
  mkdir -p "$orq_dir/logs"
  orq_dir="$(cd "$orq_dir" && pwd -P)"
  local log_path conflito_path branch status_sujo pre_head
  log_path="$orq_dir/logs/integrar-$id.log"
  conflito_path="$orq_dir/logs/conflito-$id.txt"
  branch="agente/$id"

  # Verifica árvore limpa (ignorando eventual .orq/ não rastreado em repos sem .gitignore)
  status_sujo="$(git status --porcelain | grep -vE '^\?\? \.orq/?$' || true)"
  if [[ -n "$status_sujo" ]]; then
    {
      echo "Árvore de trabalho suja:"
      echo "$status_sujo"
    } >"$log_path"
    echo "$id FALHOU motivo=arvore-suja log=$log_path"
    exit 1
  fi

  if ! git show-ref --verify --quiet "refs/heads/$branch"; then
    echo "Erro: branch $branch não encontrada" >"$log_path"
    echo "$id FALHOU motivo=sem-branch"
    exit 1
  fi

  pre_head="$(git rev-parse HEAD)"

  if ! git merge --no-ff --no-edit "$branch" >"$log_path" 2>&1; then
    local unmerged arquivos_csv
    unmerged="$(git diff --name-only --diff-filter=U || true)"
    if [[ -n "$unmerged" ]]; then
      printf '%s\n' "$unmerged" >"$conflito_path"
    else
      : >"$conflito_path"
    fi
    arquivos_csv="$(printf '%s\n' "$unmerged" | awk 'NF' | paste -sd, -)"

    if git rev-parse -q --verify MERGE_HEAD >/dev/null 2>&1; then
      git merge --abort >>"$log_path" 2>&1 || true
    fi
    echo "$id FALHOU motivo=conflito arquivos=$arquivos_csv log=$log_path"
    exit 2
  fi

  if ! bash -c "$test_cmd" >>"$log_path" 2>&1; then
    if [[ "$(git rev-parse HEAD)" != "$pre_head" ]]; then
      git reset --hard ORIG_HEAD >>"$log_path" 2>&1
    fi
    echo "$id FALHOU motivo=testes log=$log_path"
    exit 3
  fi

  if ! "$script_dir/worktree.sh" remover "$id" >>"$log_path" 2>&1; then
    echo "Aviso: falha ao remover worktree/branch de '$id' (ver $log_path)" >&2
  fi

  if [[ "$limpar_remoto" == true ]]; then
    local remoto ls_out=""
    remoto="$(ler_config_str "$orq_config" "remoto")"
    if [[ -z "$remoto" ]]; then
      remoto="origin"
    fi
    if git remote | grep -qxF "$remoto"; then
      if ls_out="$(git ls-remote --heads "$remoto" "refs/heads/$branch" 2>>"$log_path")"; then
        if [[ -n "$ls_out" ]]; then
          if ! git push "$remoto" --delete "$branch" >>"$log_path" 2>&1; then
            echo "Aviso: falha ao remover branch remota '$remoto/$branch' (ver $log_path)" >&2
          fi
        fi
      else
        echo "Aviso: falha ao consultar remoto '$remoto' para '$branch' (ver $log_path)" >&2
      fi
    fi
  fi

  echo "$id integrado"
}

main "$@"
