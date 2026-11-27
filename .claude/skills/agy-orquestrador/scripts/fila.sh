#!/usr/bin/env bash
set -euo pipefail

uso() {
  cat <<'EOF'
Uso:
  fila.sh validar --plano <arq>
  fila.sh prontas --plano <arq> --estado <estado.json> [--propagar-bloqueios]
  fila.sh modelo --tipo T --complexidade K [--arquivos-n N] [--correcao C]
  fila.sh -h | --help

Subcomandos:
  validar   Valida schema, DAG (sem ciclos), dependencias e exclusividade de arquivos
  prontas   Lista IDs PENDENTE com todas as dependencias INTEGRADO
  modelo    Sugere o modelo Hydrogen deterministico para a tarefa

Opcoes de modelo:
  --tipo T           codigo | doc | teste | arquitetura (obrigatorio)
  --complexidade K   baixa | media | alta | critica (obrigatorio)
  --arquivos-n N     Quantidade de arquivos da tarefa (padrao: 0)
  --correcao C       Numero da rodada de correcao (padrao: 0)
EOF
}

_FILA_TMP_ESTADO=""

limpar_tmp_estado() {
  if [[ -n "${_FILA_TMP_ESTADO:-}" ]]; then
    rm -f "$_FILA_TMP_ESTADO"
    _FILA_TMP_ESTADO=""
  fi
}

erro_uso() {
  printf 'Erro: %s\n' "$1" >&2
  uso >&2
  exit 64
}

erro_plano() {
  printf 'Erro: %s\n' "$1" >&2
  exit 64
}

validar_json_arquivo() {
  local arq="$1"
  local rotulo="$2"
  [[ -f "$arq" && -r "$arq" ]] || erro_plano "$rotulo nao encontrado ou ilegivel: $arq"
  if ! jq -es 'length == 1 and (.[0] | type == "object")' "$arq" >/dev/null 2>&1; then
    erro_plano "JSON invalido ou nao e objeto em $rotulo: $arq"
  fi
}

executar_validar_jq() {
  local plano="$1"
  jq -r '
    def valid_id:
      (type == "string") and (. != ".") and (. != "..") and test("\\A[A-Za-z0-9._-]+\\z");

    def non_empty_str:
      (type == "string") and (test("^\\s*$") | not);

    def norm_path:
      sub("^\\s+"; "") | sub("\\s+$"; "") as $s |
      if ($s | length) == 0 then "" else
        ($s | startswith("/")) as $abs |
        (reduce ($s | split("/")[]) as $seg (
          [];
          if $seg == "" or $seg == "." then .
          elif $seg == ".." then
            if (length > 0) and (.[-1] != "..") then .[:-1]
            elif $abs then .
            else . + [".."]
            end
          else . + [$seg]
          end
        )) as $parts |
        if ($parts | length) == 0 then
          (if $abs then "/" else "." end)
        else
          (if $abs then "/" else "" end) + ($parts | join("/"))
        end
      end;

    def check_schema:
      if (has("id_plano") | not) or (.id_plano | valid_id | not) then
        "id_plano invalido ou ausente"
      elif has("base") and (.base | non_empty_str | not) then
        "campo base invalido"
      elif has("testes") and (.testes != null) and ((.testes | type) != "string") then
        "campo testes deve ser string ou null"
      elif has("max_paralelo") and (((.max_paralelo | type) != "number") or ((.max_paralelo | floor) != .max_paralelo) or (.max_paralelo < 1)) then
        "campo max_paralelo deve ser inteiro >= 1"
      elif (has("tarefas") | not) or ((.tarefas | type) != "array") then
        "campo tarefas ausente ou nao e array"
      else
        null
      end;

    def check_tarefas:
      [range(0; (.tarefas | length)) as $i |
        .tarefas[$i] as $t |
        if ($t | type) != "object" then
          "tarefa no indice \($i) nao e objeto"
        elif ($t | has("id") | not) or ($t.id | valid_id | not) then
          "tarefa no indice \($i) com id invalido ou ausente"
        elif ($t | has("conta")) and ($t.conta != null) and ($t.conta | valid_id | not) then
          "conta invalida na tarefa \($t.id)"
        elif ($t | has("tipo")) and (($t.tipo | IN("codigo", "doc", "teste", "arquitetura")) | not) then
          "tipo invalido na tarefa \($t.id)"
        elif ($t | has("complexidade")) and (($t.complexidade | IN("baixa", "media", "alta", "critica")) | not) then
          "complexidade invalida na tarefa \($t.id)"
        elif ($t | has("modelo")) and ($t.modelo != null) and (
          (($t.modelo | type) != "string") or
          (($t.modelo | length) == 0) or
          ($t.modelo | test("\\s")) or
          ($t.modelo | test("\\A\\s*(claude-|gpt-)"; "i"))
        ) then
          if (($t.modelo | type) == "string") and ($t.modelo | test("\\A\\s*(claude-|gpt-)"; "i")) then
            "modelo proibido pela politica (claude-*/gpt-*) na tarefa \($t.id): \($t.modelo)"
          else
            "modelo invalido na tarefa \($t.id)"
          end
        elif ($t | has("brief")) and ($t.brief != null) and ($t.brief | non_empty_str | not) then
          "brief invalido na tarefa \($t.id)"
        elif ($t | has("arquivos")) and (((($t.arquivos | type) != "array")) or ([($t.arquivos[]) | (non_empty_str | not) or ((norm_path | length) == 0)] | any)) then
          "arquivos invalido na tarefa \($t.id)"
        elif ($t | has("depende_de")) and (((($t.depende_de | type) != "array")) or ([($t.depende_de[]) | (type != "string")] | any)) then
          "depende_de invalido na tarefa \($t.id)"
        else
          empty
        end
      ][0] // null;

    def check_dups:
      (reduce .tarefas[] as $t ({seen: {}, dup: null};
        if .dup != null then .
        elif .seen[$t.id] then .dup = "id de tarefa duplicado: \($t.id)"
        else .seen[$t.id] = true
        end
      )).dup;

    def check_deps:
      (reduce .tarefas[] as $t ({}; .[$t.id] = true)) as $ids |
      [ .tarefas[] as $t |
        ($t.depende_de // [])[] as $d |
        if ($ids[$d] | not) then
          "dependencia inexistente na tarefa \($t.id): \($d)"
        elif $d == $t.id then
          "ciclo detectado (auto-dependencia) na tarefa \($t.id)"
        else
          empty
        end
      ][0] // null;

    def topo_sort:
      (reduce .tarefas[] as $t ({}; .[$t.id] = (($t.depende_de // []) | unique))) as $deps |
      {
        remaining: [.tarefas[].id],
        placed: {},
        order: [],
        waves: 0,
        err: null
      } |
      until((.remaining | length) == 0 or .err != null;
        . as $st |
        ([ .remaining[] as $id | select(($deps[$id] | all($st.placed[.] != null))) | $id ]) as $ready |
        if ($ready | length) == 0 then
          .err = "ciclo detectado no DAG envolvendo: \(.remaining | join(", "))"
        else
          (reduce $ready[] as $x ({}; .[$x] = true)) as $rmap |
          .waves += 1 |
          .order += $ready |
          .placed = (reduce $ready[] as $x (.placed; .[$x] = ($st.waves + 1))) |
          .remaining = [ .remaining[] | select($rmap[.] | not) ]
        end
      );

    def check_file_collisions($order):
      (reduce .tarefas[] as $t ({}; .[$t.id] = (($t.depende_de // []) | unique))) as $deps |
      (reduce $order[] as $id ({};
        . as $anc |
        .[$id] = (reduce ($deps[$id][]) as $d ({}; . + {($d): true} + ($anc[$d] // {})))
      )) as $ancestors |
      (reduce .tarefas[] as $t ({};
        . as $acc |
        reduce ((($t.arquivos // []) | map(norm_path) | unique)[]) as $f ($acc;
          .[$f] = ((.[$f] // []) + [$t.id])
        )
      )) as $owners_by_file |
      [ ($owners_by_file | keys_unsorted[]) as $f |
        $owners_by_file[$f] as $owners |
        if ($owners | length) > 1 then
          range(0; ($owners | length)) as $i |
          range($i + 1; ($owners | length)) as $j |
          $owners[$i] as $a |
          $owners[$j] as $b |
          if (($ancestors[$a][$b] // false) | not) and (($ancestors[$b][$a] // false) | not) then
            "colisao de arquivo concorrente \($f) entre tarefas paralelas \($a) e \($b)"
          else
            empty
          end
        else
          empty
        end
      ][0] // null;

    (check_schema // check_tarefas // check_dups // check_deps) as $early_err |
    if $early_err != null then
      "ERR\t\($early_err)"
    else
      topo_sort as $topo |
      if $topo.err != null then
        "ERR\t\($topo.err)"
      else
        check_file_collisions($topo.order) as $col_err |
        if $col_err != null then
          "ERR\t\($col_err)"
        else
          "OK\t\(.tarefas | length)\t\($topo.waves)"
        end
      end
    end
  ' "$plano"
}

validar_plano_e_obter_contagem() {
  local plano="$1"
  validar_json_arquivo "$plano" "plano"

  local res kind rest
  res="$(executar_validar_jq "$plano")"
  kind="${res%%$'\t'*}"
  rest="${res#*$'\t'}"

  if [[ "$kind" != "OK" ]]; then
    erro_plano "$rest"
  fi
  printf '%s\n' "$rest"
}

cmd_validar() {
  local plano=""

  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      --plano=*)
        plano="${1#*=}"
        shift
        ;;
      --plano)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --plano"
        plano="$2"
        shift 2
        ;;
      *)
        erro_uso "opcao desconhecida em validar: $1"
        ;;
    esac
  done

  [[ -n "$plano" ]] || erro_uso "--plano e obrigatorio"

  local counts tarefas waves
  counts="$(validar_plano_e_obter_contagem "$plano")"
  tarefas="${counts%%$'\t'*}"
  waves="${counts#*$'\t'}"
  printf 'PLANO_OK tarefas=%s ondas=%s\n' "$tarefas" "$waves"
}

cmd_prontas() {
  local plano=""
  local estado=""
  local propagar_bloqueios=false

  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      --plano=*)
        plano="${1#*=}"
        shift
        ;;
      --plano)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --plano"
        plano="$2"
        shift 2
        ;;
      --estado=*)
        estado="${1#*=}"
        shift
        ;;
      --estado)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --estado"
        estado="$2"
        shift 2
        ;;
      --propagar-bloqueios)
        propagar_bloqueios=true
        shift
        ;;
      *)
        erro_uso "opcao desconhecida em prontas: $1"
        ;;
    esac
  done

  [[ -n "$plano" ]] || erro_uso "--plano e obrigatorio"
  [[ -n "$estado" ]] || erro_uso "--estado e obrigatorio"

  validar_plano_e_obter_contagem "$plano" >/dev/null
  validar_json_arquivo "$estado" "estado"

  local now estado_check
  now="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"

  estado_check="$(jq -r --slurpfile p "$plano" '
    ($p[0]) as $plano |
    if (has("tarefas") | not) or ((.tarefas | type) != "object") then
      "ERR\tcampo tarefas ausente ou invalido no estado"
    elif has("id_plano") and (.id_plano != null) and (.id_plano != $plano.id_plano) then
      "ERR\tid_plano do estado (\(.id_plano)) difere do plano (\($plano.id_plano))"
    else
      . as $est |
      [ $plano.tarefas[].id as $id |
        if ($est.tarefas | has($id) | not) or (($est.tarefas[$id] | type) != "object") then
          "tarefa \($id) ausente no arquivo de estado"
        elif ($est.tarefas[$id].estado | IN("PENDENTE", "EM_EXECUCAO", "PRONTO_LOCAL", "REVISADO", "INTEGRADO", "BLOQUEADO") | not) then
          "estado invalido na tarefa \($id): \($est.tarefas[$id].estado)"
        else
          empty
        end
      ][0] as $err |
      if $err != null then "ERR\t\($err)" else "OK" end
    end
  ' "$estado")"

  if [[ "$estado_check" != "OK" ]]; then
    erro_plano "${estado_check#*$'\t'}"
  fi

  if [[ "$propagar_bloqueios" == true ]]; then
    local estado_dir estado_base tmp_estado changed
    estado_dir="$(dirname "$estado")"
    estado_base="$(basename "$estado")"
    tmp_estado="$(mktemp "$estado_dir/.${estado_base}.XXXXXX")"
    _FILA_TMP_ESTADO="$tmp_estado"
    trap 'limpar_tmp_estado' EXIT

    # Calcula novos bloqueios e grava JSON atualizado em tmp_estado via jq
    local prop_res
    prop_res="$(jq -r --slurpfile p "$plano" --arg now "$now" '
      ($p[0]) as $plano |
      (reduce $plano.tarefas[] as $t ({}; .[$t.id] = (($t.depende_de // []) | unique))) as $deps |
      (
        {
          remaining: [$plano.tarefas[].id],
          placed: {},
          order: []
        } |
        until((.remaining | length) == 0;
          . as $st |
          ([ .remaining[] as $id | select(($deps[$id] | all($st.placed[.] != null))) | $id ]) as $ready |
          (reduce $ready[] as $x ({}; .[$x] = true)) as $rmap |
          .order += $ready |
          .placed = (reduce $ready[] as $x (.placed; .[$x] = true)) |
          .remaining = [ .remaining[] | select($rmap[.] | not) ]
        ) | .order
      ) as $order |
      (reduce $order[] as $id ({};
        . as $anc |
        .[$id] = (reduce ($deps[$id][]) as $d ({}; . + {($d): true} + ($anc[$d] // {})))
      )) as $ancestors |
      . as $est |
      ([ $plano.tarefas[].id as $id |
        select(
          $est.tarefas[$id].estado == "PENDENTE" and
          ([$ancestors[$id] | keys_unsorted[]] | any($est.tarefas[.].estado == "BLOQUEADO"))
        ) | $id
      ]) as $novos_bloqueados |
      if ($novos_bloqueados | length) == 0 then
        "0\t"
      else
        (
          (reduce $novos_bloqueados[] as $id (.;
            .tarefas[$id].estado = "BLOQUEADO" |
            .tarefas[$id].motivo_bloqueio = "dependencia-bloqueada"
          )) |
          .atualizado_em = $now |
          tojson
        ) as $json |
        "1\t\($json)"
      end
    ' "$estado")"

    changed="${prop_res%%$'\t'*}"
    if [[ "$changed" == "1" ]]; then
      printf '%s\n' "${prop_res#*$'\t'}" | jq '.' >"$tmp_estado"
      jq empty "$tmp_estado" >/dev/null 2>&1 || erro_plano "falha ao serializar estado atualizado"
      mv -f "$tmp_estado" "$estado"
    else
      rm -f "$tmp_estado"
    fi
    _FILA_TMP_ESTADO=""
    trap - EXIT
  fi

  jq -r --slurpfile p "$plano" '
    . as $est |
    $p[0].tarefas[] |
    . as $t |
    select(
      $est.tarefas[$t.id].estado == "PENDENTE" and
      (($t.depende_de // []) | all($est.tarefas[.].estado == "INTEGRADO"))
    ) |
    $t.id
  ' "$estado"
}

cmd_modelo() {
  local tipo=""
  local complexidade=""
  local arquivos_n="0"
  local correcao="0"

  while [[ $# -gt 0 ]]; do
    case "$1" in
      -h|--help)
        uso
        exit 0
        ;;
      --tipo=*)
        tipo="${1#*=}"
        shift
        ;;
      --tipo)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --tipo"
        tipo="$2"
        shift 2
        ;;
      --complexidade=*)
        complexidade="${1#*=}"
        shift
        ;;
      --complexidade)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --complexidade"
        complexidade="$2"
        shift 2
        ;;
      --arquivos-n=*)
        arquivos_n="${1#*=}"
        shift
        ;;
      --arquivos-n)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --arquivos-n"
        arquivos_n="$2"
        shift 2
        ;;
      --correcao=*)
        correcao="${1#*=}"
        shift
        ;;
      --correcao)
        [[ $# -ge 2 ]] || erro_uso "falta valor para --correcao"
        correcao="$2"
        shift 2
        ;;
      *)
        erro_uso "opcao desconhecida em modelo: $1"
        ;;
    esac
  done

  [[ -n "$tipo" ]] || erro_uso "--tipo e obrigatorio"
  [[ -n "$complexidade" ]] || erro_uso "--complexidade e obrigatorio"

  case "$tipo" in
    codigo|doc|teste|arquitetura) ;;
    *) erro_uso "--tipo invalido: '$tipo' (validos: codigo, doc, teste, arquitetura)" ;;
  esac

  case "$complexidade" in
    baixa|media|alta|critica) ;;
    *) erro_uso "--complexidade invalida: '$complexidade' (validas: baixa, media, alta, critica)" ;;
  esac

  [[ "$arquivos_n" =~ ^[0-9]+$ ]] || erro_uso "--arquivos-n deve ser inteiro >= 0: '$arquivos_n'"
  [[ "$correcao" =~ ^[0-9]+$ ]] || erro_uso "--correcao deve ser inteiro >= 0: '$correcao'"

  local n_val c_val
  n_val=$((10#$arquivos_n))
  c_val=$((10#$correcao))

  if [[ "$tipo" == "doc" && "$complexidade" == "baixa" && "$c_val" -eq 0 ]]; then
    printf 'gemini-4-hydrogen-low\n'
  elif [[ ( "$complexidade" == "baixa" && "$n_val" -le 2 && "$c_val" -eq 0 ) || ( "$tipo" == "doc" && "$complexidade" == "media" && "$c_val" -eq 0 ) ]]; then
    printf 'gemini-4-hydrogen-medium\n'
  elif [[ "$complexidade" == "critica" || ( "$complexidade" == "alta" && "$c_val" -ge 1 ) ]]; then
    printf 'gemini-4-hydrogen-xhigh\n'
  else
    printf 'gemini-4-hydrogen-high\n'
  fi
}

main() {
  if [[ $# -eq 0 ]]; then
    erro_uso "subcomando obrigatorio"
  fi

  local subcmd="$1"
  shift

  case "$subcmd" in
    -h|--help)
      uso
      exit 0
      ;;
    validar)
      cmd_validar "$@"
      ;;
    prontas)
      cmd_prontas "$@"
      ;;
    modelo)
      cmd_modelo "$@"
      ;;
    *)
      erro_uso "subcomando desconhecido: '$subcmd'"
      ;;
  esac
}

main "$@"
