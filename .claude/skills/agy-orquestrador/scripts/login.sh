#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

AGY_BIN="${AGY_BIN:-agy}"
ORQ_LOGIN_TIMEOUT="${ORQ_LOGIN_TIMEOUT:-30}"

uso() {
  cat <<'EOF'
Uso:
  login.sh iniciar <conta>
  login.sh codigo <conta> <CODIGO>
  login.sh verificar <conta> --home-teste <dir> [--codigo <CODIGO>]
  login.sh -h | --help

Gerencia o login OAuth interativo do agy em sessão tmux isolada.

Contas:
  Resolvidas via contas.sh (ORQ_CONFIG ou padrão: gemini4, flash).

Opções:
  --home-teste <dir>  HOME temporário isolado para verificar fluxo sem tocar no HOME real
  --codigo <CODIGO>   Código OAuth para concluir o fluxo em 'verificar'
  -h, --help          Mostra esta ajuda e sai com código 0

Ambiente tmux:
  Define SSH_CONNECTION e SSH_TTY falsos na sessão tmux para o agy imprimir
  a URL OAuth no terminal em vez de tentar abrir um navegador gráfico.

Códigos de saída:
  0   Sucesso (ou conta OK após enviar código)
  1   Falha ao obter URL no timeout, sessão ausente ou conta não autenticada
  64  Erro de uso / conta ou configuração inválida / --home-teste coincide com HOME real
EOF
}

erro_uso() {
  echo "Erro: $*" >&2
  uso >&2
  exit 64
}

contas_script() {
  local contas_bin="$SCRIPT_DIR/contas.sh"
  if [[ ! -f "$contas_bin" ]]; then
    echo "Erro: script contas.sh não encontrado: $contas_bin" >&2
    return 1
  fi
  printf '%s\n' "$contas_bin"
}

resolver_home() {
  local conta="$1"
  local contas_bin
  contas_bin="$(contas_script)" || return $?
  bash "$contas_bin" home "$conta"
}

obter_login_timeout() {
  local val="${ORQ_LOGIN_TIMEOUT:-30}"
  if [[ ! "$val" =~ ^[0-9]+$ ]] || [[ "$val" -le 0 ]]; then
    erro_uso "ORQ_LOGIN_TIMEOUT inválido: '$val' (esperado inteiro > 0)"
  fi
  printf '%s\n' "$val"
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

salvar_log() {
  local conta="$1"
  local fase="$2"
  local conteudo="$3"
  local orq_dir=""
  orq_dir="$(resolve_orq_dir || true)"
  [[ -n "$orq_dir" ]] || return 0
  mkdir -p "$orq_dir/logs"
  local log_file="$orq_dir/logs/login-${conta}.log"
  if [[ "$fase" == "iniciar" ]]; then
    printf '=== %s %s ===\n%s\n' "$fase" "$(date -Iseconds)" "$conteudo" > "$log_file"
  else
    printf '=== %s %s ===\n%s\n' "$fase" "$(date -Iseconds)" "$conteudo" >> "$log_file"
  fi
}

resolver_caminho_abs() {
  local p="$1"
  if [[ -d "$p" ]]; then
    (cd "$p" && pwd -P)
    return 0
  fi
  realpath -m "$p"
}

trim_espacos() {
  local s="$1"
  s="${s//$'\r'/}"
  s="${s#"${s%%[![:space:]]*}"}"
  s="${s%"${s##*[![:space:]]}"}"
  printf '%s' "$s"
}

# Extrai a URL OAuth do Google (https://accounts.google.com/... até state=...)
# quebrada em uma ou múltiplas linhas sem juntar espaços de borda.
extrair_url() {
  local texto
  if [[ $# -gt 0 ]]; then
    texto="$1"
  else
    texto="$(cat)"
  fi

  local coletando=0
  local url=""
  local linha=""
  local url_re='^[A-Za-z0-9._~:/?#@!$&'\''()*+,;=%-]+$'

  while IFS= read -r linha || [[ -n "$linha" ]]; do
    linha="$(trim_espacos "$linha")"

    if [[ $coletando -eq 0 ]]; then
      if [[ "$linha" == *"https://accounts.google.com/"* ]]; then
        linha="https://accounts.google.com/${linha#*https://accounts.google.com/}"
        linha="$(trim_espacos "$linha")"
        coletando=1
        if [[ "$linha" == *[[:space:]]* ]]; then
          url="${linha%%[[:space:]]*}"
          break
        fi
        url="$linha"
      fi
      continue
    fi

    [[ -n "$linha" ]] || break
    [[ "$linha" != *[[:space:]]* ]] || break
    [[ "$linha" =~ $url_re ]] || break
    if [[ "$url" =~ state=[^\&]+ && "$linha" == *: ]]; then
      break
    fi

    url+="$linha"
  done <<< "$texto"

  if [[ "$url" == https://accounts.google.com/* && "$url" =~ state=[^[:space:]\&]+ ]]; then
    printf '%s\n' "$url"
    return 0
  fi
  return 1
}

tela_para_linhas() {
  local texto="$1"
  local -n _dest_linhas="$2"
  _dest_linhas=()
  local linha=""
  while IFS= read -r linha || [[ -n "$linha" ]]; do
    linha="${linha//$'\r'/}"
    _dest_linhas+=("$linha")
  done <<< "$texto"
  while [[ ${#_dest_linhas[@]} -gt 0 ]]; do
    local idx=$(( ${#_dest_linhas[@]} - 1 ))
    local trimmed
    trimmed="$(trim_espacos "${_dest_linhas[$idx]}")"
    if [[ -z "$trimmed" ]]; then
      unset "_dest_linhas[$idx]"
    else
      break
    fi
  done
}

detectar_estado_modal() {
  local estado="NONE"
  local linha=""
  local lower=""
  for linha in "$@"; do
    linha="$(trim_espacos "$linha")"
    [[ -n "$linha" ]] || continue
    lower="${linha,,}"
    if [[ "$lower" == *"your browser should open"* ]] || \
       [[ "$lower" == *"accounts.google.com/"* ]] || \
       [[ "$lower" == *"authorization code"* ]] || \
       [[ "$lower" =~ paste.*code ]]; then
      estado="NONE"
    elif [[ "$lower" == *"select login method"* ]] || \
         [[ "$lower" == *"google oauth"* ]]; then
      estado="LOGIN_METHOD"
    elif [[ "$lower" =~ (^|[^a-z])(terms|accept)([^a-z]|$) ]]; then
      estado="TERMS"
    elif [[ "$lower" =~ (^|[^a-z])(theme|appearance)([^a-z]|$) ]]; then
      estado="THEME"
    elif [[ "$lower" =~ (^|[^a-z])trust([^a-z]|$) ]] || \
         [[ "$lower" =~ folder.*trust|trust.*folder ]]; then
      estado="TRUST"
    fi
  done
  printf '%s\n' "$estado"
}

prefixo_igual() {
  local count="$1"
  local -n _a="$2"
  local -n _b="$3"
  [[ ${#_a[@]} -ge $count && ${#_b[@]} -ge $count ]] || return 1
  local i=0
  while [[ $i -lt $count ]]; do
    [[ "${_a[$i]}" == "${_b[$i]}" ]] || return 1
    i=$((i + 1))
  done
  return 0
}

sessao_tmux() {
  local conta="$1"
  printf 'agy-login-%s\n' "${conta//./+}"
}

# Atualiza corte de scrollback e envia Enter deterministicamente apenas na mudança
# de estado modal ou após intervalo de reenvio, evitando metralhar o prompt OAuth.
avancar_estado_tela() {
  local sess="$1"
  local tela="$2"
  local -n _linha_corte="$3"
  local -n _sent_at="$4"
  local -n _linhas_base="$5"
  local -n _ultimo_estado="$6"
  local -n _ticks_mesmo="$7"
  local reenvio_ticks="$8"
  local -n _estado_out="$9"

  local linhas_atuais=()
  tela_para_linhas "$tela" linhas_atuais
  local n_atual=${#linhas_atuais[@]}

  if [[ $_linha_corte -gt 0 ]]; then
    if ! prefixo_igual "$_linha_corte" linhas_atuais _linhas_base; then
      _linha_corte=0
    fi
  fi

  if [[ $_sent_at -gt 0 ]]; then
    if ! prefixo_igual "$_sent_at" linhas_atuais _linhas_base; then
      _linha_corte=0
      _sent_at=0
    elif [[ $n_atual -gt $_sent_at ]]; then
      _linha_corte=$_sent_at
      _sent_at=0
    fi
  fi

  local fatia=()
  local i=$_linha_corte
  while [[ $i -lt $n_atual ]]; do
    fatia+=("${linhas_atuais[$i]}")
    i=$((i + 1))
  done

  local modal_estado="NONE"
  if [[ ${#fatia[@]} -gt 0 ]]; then
    modal_estado="$(detectar_estado_modal "${fatia[@]}")"
  fi

  if [[ "$modal_estado" != "NONE" ]]; then
    if [[ "$modal_estado" != "$_ultimo_estado" ]]; then
      tmux send-keys -t "=${sess}:" Enter 2>/dev/null || true
      _ultimo_estado="$modal_estado"
      _ticks_mesmo=0
      _sent_at=$n_atual
      _linhas_base=("${linhas_atuais[@]}")
    else
      _ticks_mesmo=$((_ticks_mesmo + 1))
      if [[ $_ticks_mesmo -ge $reenvio_ticks ]]; then
        tmux send-keys -t "=${sess}:" Enter 2>/dev/null || true
        _ticks_mesmo=0
        _sent_at=$n_atual
        _linhas_base=("${linhas_atuais[@]}")
      fi
    fi
  else
    _ultimo_estado=""
    _ticks_mesmo=0
  fi

  _estado_out="$modal_estado"
}

cmd_iniciar() {
  if [[ $# -eq 1 && ( "$1" == "-h" || "$1" == "--help" ) ]]; then
    uso
    exit 0
  fi
  [[ $# -eq 1 ]] || erro_uso "'iniciar' requer exatamente 1 argumento: <conta>"
  local conta="$1"
  local perfil_home
  perfil_home="$(resolver_home "$conta")" || exit $?
  local timeout_sec
  timeout_sec="$(obter_login_timeout)"

  mkdir -p "$perfil_home"
  chmod 700 "$perfil_home"

  local work_dir
  work_dir="$(mktemp -d)"

  local sess
  sess="$(sessao_tmux "$conta")"
  tmux kill-session -t "=${sess}" 2>/dev/null || true

  if ! tmux new-session -d -s "$sess" -x 500 -y 50 -c "$work_dir" \
    -e "HOME=$perfil_home" \
    -e "SSH_CONNECTION=${SSH_CONNECTION:-1.2.3.4 50000 1.2.3.5 22}" \
    -e "SSH_TTY=${SSH_TTY:-/dev/pts/0}" \
    "$AGY_BIN"; then
    rm -rf "$work_dir"
    echo "Erro: falha ao iniciar sessão tmux '$sess'" >&2
    return 1
  fi

  local interval="0.25"
  local max_ticks=$((timeout_sec * 4))
  local deadline=$(( $(date +%s) + timeout_sec ))
  local tick=0
  local tela=""
  local url=""
  local linha_corte=0
  local sent_at=0
  local linhas_base=()
  local ultimo_estado=""
  local ticks_mesmo=0
  local reenvio_ticks=4
  local estado_iniciar=""

  while [[ $tick -lt $max_ticks ]]; do
    if [[ $(date +%s) -ge $deadline ]]; then
      break
    fi

    tela="$(tmux capture-pane -p -S - -t "=${sess}:" 2>/dev/null || true)"

    if url="$(extrair_url "$tela")"; then
      salvar_log "$conta" "iniciar" "$tela"
      printf '%s\n' "$url"
      return 0
    fi

    avancar_estado_tela "$sess" "$tela" \
      linha_corte sent_at linhas_base ultimo_estado ticks_mesmo "$reenvio_ticks" estado_iniciar

    if ! tmux has-session -t "=${sess}" 2>/dev/null; then
      tela="$(tmux capture-pane -p -S - -t "=${sess}:" 2>/dev/null || true)"
      if url="$(extrair_url "$tela")"; then
        salvar_log "$conta" "iniciar" "$tela"
        printf '%s\n' "$url"
        return 0
      fi
      break
    fi

    sleep "$interval"
    tick=$((tick + 1))
  done

  salvar_log "$conta" "iniciar" "$tela"
  tmux kill-session -t "=${sess}" 2>/dev/null || true
  rm -rf "$work_dir"
  echo "Erro: URL de login não apareceu em ${timeout_sec}s na sessão '$sess'" >&2
  return 1
}

cmd_codigo() {
  if [[ $# -eq 1 && ( "$1" == "-h" || "$1" == "--help" ) ]]; then
    uso
    exit 0
  fi
  [[ $# -eq 2 ]] || erro_uso "'codigo' requer exatamente 2 argumentos: <conta> <CODIGO>"
  local conta="$1"
  local codigo="$2"
  local perfil_home
  perfil_home="$(resolver_home "$conta")" || exit $?
  [[ -n "$codigo" ]] || erro_uso "<CODIGO> não pode ser vazio"
  local timeout_sec
  timeout_sec="$(obter_login_timeout)"

  local sess
  sess="$(sessao_tmux "$conta")"
  if ! tmux has-session -t "=${sess}" 2>/dev/null; then
    echo "Erro: sessão tmux '$sess' não encontrada; execute 'login.sh iniciar $conta' antes" >&2
    return 1
  fi

  local tela_inicial=""
  tela_inicial="$(tmux capture-pane -p -S - -t "=${sess}:" 2>/dev/null || true)"
  local linhas_base=()
  tela_para_linhas "$tela_inicial" linhas_base
  local linha_corte=${#linhas_base[@]}
  local sent_at=0
  local ultimo_estado=""
  local ticks_mesmo=0
  local reenvio_ticks=4

  tmux send-keys -t "=${sess}:" -l -- "$codigo"
  tmux send-keys -t "=${sess}:" Enter

  local token_file="$perfil_home/.gemini/antigravity-cli/antigravity-oauth-token"
  local interval="0.25"
  local max_ticks=$((timeout_sec * 4))
  local deadline=$(( $(date +%s) + timeout_sec ))
  local tick=0
  local tela=""
  local estado=""

  while [[ $tick -lt $max_ticks ]]; do
    if [[ $(date +%s) -ge $deadline ]]; then
      break
    fi

    tela="$(tmux capture-pane -p -S - -t "=${sess}:" 2>/dev/null || true)"
    avancar_estado_tela "$sess" "$tela" \
      linha_corte sent_at linhas_base ultimo_estado ticks_mesmo "$reenvio_ticks" estado

    if [[ "$estado" == "NONE" && -s "$token_file" ]]; then
      break
    fi

    if ! tmux has-session -t "=${sess}" 2>/dev/null; then
      break
    fi

    sleep "$interval"
    tick=$((tick + 1))
  done

  if [[ -n "$tela" ]]; then
    salvar_log "$conta" "codigo" "$tela"
  fi
  tmux kill-session -t "=${sess}" 2>/dev/null || true

  local contas_bin
  contas_bin="$(contas_script)" || return $?
  bash "$contas_bin" check "$conta"
}

cmd_verificar() {
  local conta=""
  local home_teste=""
  local codigo=""
  local tem_codigo=0

  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      --home-teste)
        [[ $# -ge 2 ]] || erro_uso "--home-teste requer um diretório"
        home_teste="$2"
        shift 2
        ;;
      --home-teste=*)
        home_teste="${1#--home-teste=}"
        shift
        ;;
      --codigo)
        [[ $# -ge 2 ]] || erro_uso "--codigo requer um valor"
        codigo="$2"
        tem_codigo=1
        shift 2
        ;;
      --codigo=*)
        codigo="${1#--codigo=}"
        tem_codigo=1
        shift
        ;;
      -*)
        erro_uso "opção desconhecida em verificar: '$1'"
        ;;
      *)
        [[ -z "$conta" ]] || erro_uso "argumento inesperado em verificar: '$1'"
        conta="$1"
        shift
        ;;
    esac
  done

  [[ -n "$conta" ]] || erro_uso "'verificar' requer <conta>"
  [[ -n "$home_teste" ]] || erro_uso "'verificar' requer --home-teste <dir>"
  if [[ $tem_codigo -eq 1 && -z "$codigo" ]]; then
    erro_uso "--codigo não pode ser vazio"
  fi
  if [[ -e "$home_teste" && ! -d "$home_teste" ]]; then
    erro_uso "--home-teste existe e não é um diretório: '$home_teste'"
  fi

  local contas_bin
  contas_bin="$(contas_script)" || return $?

  # Valida que <conta> existe na configuração real antes de sobrescrever HOME.
  bash "$contas_bin" home "$conta" >/dev/null || exit $?

  local home_teste_abs
  home_teste_abs="$(resolver_caminho_abs "$home_teste")"

  local c="" real_home="" real_home_abs=""
  while IFS= read -r c; do
    [[ -n "$c" ]] || continue
    real_home="$(bash "$contas_bin" home "$c")" || exit $?
    real_home_abs="$(resolver_caminho_abs "$real_home")"
    if [[ "$home_teste_abs" == "$real_home_abs" ]]; then
      erro_uso "--home-teste ('$home_teste_abs') coincide com o HOME real da conta '$c'"
    fi
  done < <(bash "$contas_bin" listar)

  local orq_dir_resolved="" orig_config=""
  orq_dir_resolved="$(resolve_orq_dir || true)"
  if [[ -n "${ORQ_CONFIG:-}" ]]; then
    orig_config="$ORQ_CONFIG"
  elif [[ -n "$orq_dir_resolved" ]]; then
    orig_config="$orq_dir_resolved/config.json"
  fi

  local tmp_cfg=""
  tmp_cfg="$(mktemp)"
  if [[ -n "$orig_config" && -f "$orig_config" ]] && \
     jq -e '.contas | type == "object"' "$orig_config" >/dev/null 2>&1; then
    jq --arg c "$conta" --arg h "$home_teste_abs" '.contas[$c].home = $h' "$orig_config" > "$tmp_cfg"
  else
    jq -n --arg c "$conta" --arg h "$home_teste_abs" '{contas: {($c): {home: $h}}}' > "$tmp_cfg"
  fi

  (
    trap 'rm -f "$tmp_cfg"' EXIT
    export ORQ_CONFIG="$tmp_cfg"
    cmd_iniciar "$conta"
    if [[ $tem_codigo -eq 1 ]]; then
      cmd_codigo "$conta" "$codigo"
    fi
  )
}

main() {
  [[ $# -gt 0 ]] || erro_uso "subcomando obrigatório"

  case "$1" in
    -h|--help)
      uso
      exit 0
      ;;
    iniciar)
      shift
      cmd_iniciar "$@"
      ;;
    codigo)
      shift
      cmd_codigo "$@"
      ;;
    verificar)
      shift
      cmd_verificar "$@"
      ;;
    *)
      erro_uso "subcomando inválido: $1"
      ;;
  esac
}

if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
  main "$@"
fi
