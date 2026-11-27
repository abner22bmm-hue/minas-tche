#!/usr/bin/env bash
set -euo pipefail

uso() {
  cat <<'EOF'
Uso:
  worktree.sh criar ID [base]            Cria branch agente/ID e worktree em ORQ_DIR/wt/ID
  worktree.sh remover ID [--forcar]      Remove worktree e branch agente/ID (sem --forcar usa git branch -d)
  worktree.sh salvar ID [--remoto R]     Envia branch agente/ID para o remoto R (ou local se sem remoto)
  worktree.sh restaurar ID [--remoto R]  Restaura branch agente/ID (fetch se preciso) e worktree
  worktree.sh sincronizar ID [alvo]      Faz rebase de ORQ_DIR/wt/ID sobre alvo (padrão: branch do repo principal)
  worktree.sh -h | --help                Mostra esta ajuda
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

resolver_contexto() {
  local common_dir
  common_dir="$(git rev-parse --git-common-dir 2>/dev/null)" || {
    echo "Erro: diretório atual não pertence a um repositório git." >&2
    exit 1
  }
  MAIN_ROOT="$(cd "$common_dir/.." && pwd -P)"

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
      echo "Erro: ORQ_CONFIG inválido ($ORQ_CONFIG_PATH)" >&2
      exit 64
    fi
  fi
}

ler_config_str() {
  local campo="$1"
  if [[ -f "$ORQ_CONFIG_PATH" ]]; then
    jq -r --arg k "$campo" '.[$k] // "" | if type == "string" then . else "" end' "$ORQ_CONFIG_PATH"
  else
    echo ""
  fi
}

resolver_remoto() {
  local remoto_arg="$1"
  if [[ -n "$remoto_arg" ]]; then
    echo "$remoto_arg"
    return
  fi
  local cfg_remoto
  cfg_remoto="$(ler_config_str "remoto")"
  if [[ -n "$cfg_remoto" ]]; then
    echo "$cfg_remoto"
  else
    echo "origin"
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
    resolver_caminho_env "$cfg_briefs" "$MAIN_ROOT"
  else
    echo "$ORQ_DIR_PATH/briefs"
  fi
}

cmd_criar() {
  local id="" base="HEAD"
  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      -*)
        erro_uso "opção desconhecida: $1"
        ;;
      *)
        if [[ -z "$id" ]]; then
          id="$1"
        elif [[ "$base" == "HEAD" ]] && [[ $# -eq 1 ]]; then
          base="$1"
        else
          erro_uso "argumentos em excesso para 'criar'"
        fi
        ;;
    esac
    shift
  done

  if [[ -z "$id" ]]; then
    erro_uso "ID obrigatório para 'criar'"
  fi
  validar_id "$id"

  resolver_contexto
  local wt_base wt_path branch
  wt_base="$ORQ_DIR_PATH/wt"
  wt_path="$wt_base/$id"
  branch="agente/$id"

  if [[ -e "$wt_path" ]]; then
    echo "Erro: worktree já existe em $wt_path" >&2
    exit 1
  fi
  if git -C "$MAIN_ROOT" show-ref --verify --quiet "refs/heads/$branch"; then
    echo "Erro: branch $branch já existe" >&2
    exit 1
  fi

  mkdir -p "$wt_base"
  wt_base="$(cd "$wt_base" && pwd -P)"
  wt_path="$wt_base/$id"

  git -C "$MAIN_ROOT" worktree add -b "$branch" "$wt_path" "$base" >/dev/null 2>&1 || {
    echo "Erro: falha ao criar worktree $wt_path a partir de $base" >&2
    exit 1
  }

  echo "$wt_path"
}

cmd_remover() {
  local id="" forcar=false
  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      --forcar)
        forcar=true
        ;;
      -*)
        erro_uso "opção desconhecida: $1"
        ;;
      *)
        if [[ -z "$id" ]]; then
          id="$1"
        else
          erro_uso "argumentos em excesso para 'remover'"
        fi
        ;;
    esac
    shift
  done

  if [[ -z "$id" ]]; then
    erro_uso "ID obrigatório para 'remover'"
  fi
  validar_id "$id"

  resolver_contexto
  local wt_path branch wt_exists=false branch_exists=false
  wt_path="$ORQ_DIR_PATH/wt/$id"
  branch="agente/$id"

  if [[ -e "$wt_path" ]]; then
    wt_exists=true
  fi
  if git -C "$MAIN_ROOT" show-ref --verify --quiet "refs/heads/$branch"; then
    branch_exists=true
  fi

  if [[ "$wt_exists" == false && "$branch_exists" == false ]]; then
    echo "Erro: worktree e branch para '$id' não existem" >&2
    exit 1
  fi

  if [[ "$wt_exists" == true ]]; then
    if [[ "$forcar" == true ]]; then
      git -C "$MAIN_ROOT" worktree remove --force "$wt_path" >/dev/null
    else
      git -C "$MAIN_ROOT" worktree remove "$wt_path" >/dev/null
    fi
  else
    git -C "$MAIN_ROOT" worktree prune >/dev/null 2>&1 || true
  fi

  if [[ "$branch_exists" == true ]]; then
    if [[ "$forcar" == true ]]; then
      git -C "$MAIN_ROOT" branch -D "$branch" >/dev/null
    else
      git -C "$MAIN_ROOT" branch -d "$branch" >/dev/null
    fi
  fi
}

parse_id_e_remoto() {
  local subcmd="$1"
  shift
  PARSED_ID=""
  PARSED_REMOTO=""
  PARSED_REMOTO_EXPLICITO=false

  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      --remoto)
        shift
        if [[ $# -eq 0 || -z "$1" ]]; then
          erro_uso "--remoto exige um nome"
        fi
        PARSED_REMOTO="$1"
        PARSED_REMOTO_EXPLICITO=true
        ;;
      --remoto=*)
        PARSED_REMOTO="${1#--remoto=}"
        if [[ -z "$PARSED_REMOTO" ]]; then
          erro_uso "--remoto exige um nome"
        fi
        PARSED_REMOTO_EXPLICITO=true
        ;;
      -*)
        erro_uso "opção desconhecida: $1"
        ;;
      *)
        if [[ -z "$PARSED_ID" ]]; then
          PARSED_ID="$1"
        else
          erro_uso "argumentos em excesso para '$subcmd'"
        fi
        ;;
    esac
    shift
  done

  if [[ -z "$PARSED_ID" ]]; then
    erro_uso "ID obrigatório para '$subcmd'"
  fi
  validar_id "$PARSED_ID"
}

cmd_salvar() {
  parse_id_e_remoto "salvar" "$@"
  local id="$PARSED_ID"
  local remoto_explicito="$PARSED_REMOTO_EXPLICITO"

  resolver_contexto
  local remoto branch
  remoto="$(resolver_remoto "$PARSED_REMOTO")"
  branch="agente/$id"

  if ! git -C "$MAIN_ROOT" show-ref --verify --quiet "refs/heads/$branch"; then
    echo "Erro: branch $branch não existe" >&2
    exit 1
  fi

  if git -C "$MAIN_ROOT" remote | grep -qxF "$remoto"; then
    local push_out=""
    if ! push_out="$(git -C "$MAIN_ROOT" push --force-with-lease "$remoto" "refs/heads/$branch:refs/heads/$branch" 2>&1)"; then
      echo "Erro ao enviar $branch para '$remoto': $push_out" >&2
      exit 1
    fi
    echo "$id salvo remoto=$remoto"
    return 0
  fi

  if [[ "$remoto_explicito" == false && -z "$(git -C "$MAIN_ROOT" remote)" ]]; then
    echo "$id salvo remoto=local"
    return 0
  fi

  echo "Erro: remoto '$remoto' não encontrado" >&2
  exit 1
}

cmd_restaurar() {
  parse_id_e_remoto "restaurar" "$@"
  local id="$PARSED_ID"

  resolver_contexto
  local remoto branch wt_base wt_path
  remoto="$(resolver_remoto "$PARSED_REMOTO")"
  branch="agente/$id"

  if ! git -C "$MAIN_ROOT" show-ref --verify --quiet "refs/heads/$branch"; then
    if ! git -C "$MAIN_ROOT" remote | grep -qxF "$remoto"; then
      echo "Erro: branch $branch ausente localmente e remoto '$remoto' não encontrado" >&2
      exit 1
    fi
    local fetch_out=""
    if ! fetch_out="$(git -C "$MAIN_ROOT" fetch "$remoto" "refs/heads/$branch:refs/heads/$branch" 2>&1)"; then
      echo "Erro ao buscar $branch de '$remoto': $fetch_out" >&2
      exit 1
    fi
  fi

  wt_base="$ORQ_DIR_PATH/wt"
  wt_path="$wt_base/$id"

  if [[ ! -e "$wt_path" ]]; then
    git -C "$MAIN_ROOT" worktree prune >/dev/null 2>&1 || true
    mkdir -p "$wt_base"
    wt_base="$(cd "$wt_base" && pwd -P)"
    wt_path="$wt_base/$id"

    local add_out=""
    if ! add_out="$(git -C "$MAIN_ROOT" worktree add "$wt_path" "$branch" 2>&1)"; then
      echo "Erro ao restaurar worktree $wt_path: $add_out" >&2
      exit 1
    fi
  else
    if ! git -C "$wt_path" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
      echo "Erro: $wt_path existe mas não é um worktree git válido" >&2
      exit 1
    fi
    local cur_branch
    cur_branch="$(git -C "$wt_path" branch --show-current 2>/dev/null || true)"
    if [[ "$cur_branch" != "$branch" ]]; then
      echo "Erro: worktree $wt_path está na branch '$cur_branch' (esperado: $branch)" >&2
      exit 1
    fi
    wt_path="$(cd "$wt_path" && pwd -P)"
  fi

  echo "$wt_path"
}

cmd_sincronizar() {
  local id="" alvo=""
  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      -*)
        erro_uso "opção desconhecida: $1"
        ;;
      *)
        if [[ -z "$id" ]]; then
          id="$1"
        elif [[ -z "$alvo" ]]; then
          alvo="$1"
        else
          erro_uso "argumentos em excesso para 'sincronizar'"
        fi
        ;;
    esac
    shift
  done

  if [[ -z "$id" ]]; then
    erro_uso "ID obrigatório para 'sincronizar'"
  fi
  validar_id "$id"

  resolver_contexto
  local briefs_dir wt_path
  briefs_dir="$(resolver_briefs_dir)"
  wt_path="$ORQ_DIR_PATH/wt/$id"

  if [[ ! -d "$wt_path" ]] || ! git -C "$wt_path" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    echo "Erro: worktree $wt_path não encontrado" >&2
    exit 1
  fi
  wt_path="$(cd "$wt_path" && pwd -P)"

  if [[ -z "$alvo" ]]; then
    alvo="$(git -C "$MAIN_ROOT" branch --show-current 2>/dev/null || true)"
    if [[ -z "$alvo" ]]; then
      alvo="$(git -C "$MAIN_ROOT" rev-parse HEAD 2>/dev/null)" || {
        echo "Erro: não foi possível determinar alvo no repositório principal" >&2
        exit 1
      }
    fi
  fi

  local target_sha
  target_sha="$(git -C "$wt_path" rev-parse --verify --quiet "$alvo^{commit}")" || {
    echo "Erro: referência alvo '$alvo' inválida" >&2
    exit 1
  }

  local rebase_out="" rebase_rc=0
  rebase_out="$(git -C "$wt_path" rebase "$alvo" 2>&1)" || rebase_rc=$?
  if [[ "$rebase_rc" -eq 0 ]]; then
    echo "$id sincronizado base=$target_sha"
    return 0
  fi

  local rm_dir ra_dir
  rm_dir="$(git -C "$wt_path" rev-parse --git-path rebase-merge)"
  ra_dir="$(git -C "$wt_path" rev-parse --git-path rebase-apply)"
  case "$rm_dir" in /*) ;; *) rm_dir="$wt_path/$rm_dir" ;; esac
  case "$ra_dir" in /*) ;; *) ra_dir="$wt_path/$ra_dir" ;; esac

  if [[ -d "$rm_dir" || -d "$ra_dir" ]]; then
    mkdir -p "$ORQ_DIR_PATH/logs" "$briefs_dir"
    local orq_abs briefs_abs conflito_log brief_path unmerged arquivos_csv
    orq_abs="$(cd "$ORQ_DIR_PATH" && pwd -P)"
    briefs_abs="$(cd "$briefs_dir" && pwd -P)"
    conflito_log="$orq_abs/logs/conflito-$id.txt"
    brief_path="$briefs_abs/$id-conflito.md"

    unmerged="$(git -C "$wt_path" diff --name-only --diff-filter=U || true)"
    if [[ -n "$unmerged" ]]; then
      printf '%s\n' "$unmerged" >"$conflito_log"
    else
      : >"$conflito_log"
    fi
    arquivos_csv="$(printf '%s\n' "$unmerged" | awk 'NF' | paste -sd, -)"

    git -C "$wt_path" rebase --abort >/dev/null 2>&1 || true

    {
      echo "# Resolução de conflito: $id"
      echo ""
      echo "O \`git rebase $alvo\` em \`$wt_path\` encontrou conflito e foi abortado (\`git rebase --abort\`)."
      echo "O worktree permanece limpo na branch \`agente/$id\`."
      echo ""
      echo "## Instruções"
      echo "1. Acesse o worktree: \`cd $wt_path\`"
      echo "2. Execute \`git merge $alvo\` para trazer as alterações mais recentes."
      echo "3. Resolva os conflitos nos arquivos abaixo, execute \`git add\` e finalize com \`git commit --no-edit\`."
      echo "4. Rode os testes locais para confirmar."
      echo ""
      echo "## Arquivos"
      if [[ -n "$unmerged" ]]; then
        printf '%s\n' "$unmerged" | awk 'NF { print "- " $0 }'
      else
        echo "- (ver $conflito_log)"
      fi
      echo ""
      echo "Log de conflito: \`$conflito_log\`"
    } >"$brief_path"

    echo "$id CONFLITO_REBASE arquivos=$arquivos_csv brief=$brief_path"
    exit 2
  fi

  echo "Erro ao sincronizar $id com '$alvo': $rebase_out" >&2
  exit 1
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
    criar)
      shift
      cmd_criar "$@"
      ;;
    remover)
      shift
      cmd_remover "$@"
      ;;
    salvar)
      shift
      cmd_salvar "$@"
      ;;
    restaurar)
      shift
      cmd_restaurar "$@"
      ;;
    sincronizar)
      shift
      cmd_sincronizar "$@"
      ;;
    *)
      erro_uso "subcomando inválido: $1"
      ;;
  esac
}

main "$@"
