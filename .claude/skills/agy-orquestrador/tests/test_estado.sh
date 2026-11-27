#!/usr/bin/env bash
set -euo pipefail

TESTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
ESTADO_SH="$TESTS_DIR/../scripts/estado.sh"
WORKTREE_SH="$TESTS_DIR/../scripts/worktree.sh"

TMP_DIRS=()
cleanup() {
  local d
  for d in "${TMP_DIRS[@]}"; do
    rm -rf "$d"
  done
}
trap cleanup EXIT

fail() {
  echo "FALHA: $1" >&2
  exit 1
}

assert_eq() {
  local expected="$1" actual="$2" msg="$3"
  if [[ "$expected" != "$actual" ]]; then
    fail "$msg (esperado='$expected', obtido='$actual')"
  fi
}

assert_one_line() {
  local text="$1" msg="$2"
  local lines
  lines="$(printf '%s\n' "$text" | wc -l)"
  assert_eq 1 "$lines" "$msg (linhas=$lines, texto='$text')"
}

novo_repo() {
  local dir
  dir="$(mktemp -d)"
  TMP_DIRS+=("$dir")
  git -C "$dir" init -q
  git -C "$dir" config user.name "Teste"
  git -C "$dir" config user.email "teste@example.com"
  echo "inicial" >"$dir/README.md"
  git -C "$dir" add README.md
  git -C "$dir" commit -q -m "Commit inicial"
  echo "$dir"
}

novo_bare() {
  local dir
  dir="$(mktemp -d)"
  TMP_DIRS+=("$dir")
  git init --bare -q "$dir"
  echo "$dir"
}

escrever_plano() {
  local path="$1" id_plano="$2"
  cat >"$path" <<EOF
{
  "id_plano": "$id_plano",
  "base": "HEAD",
  "max_paralelo": 2,
  "tarefas": [
    {
      "id": "t1",
      "conta": "auto",
      "tipo": "codigo",
      "complexidade": "media",
      "modelo": "gemini-4-hydrogen-medium",
      "brief": "docs/briefs/t1.md",
      "arquivos": ["a.txt"],
      "depende_de": []
    },
    {
      "id": "t2",
      "conta": "gemini4",
      "tipo": "doc",
      "complexidade": "baixa",
      "modelo": null,
      "brief": "docs/briefs/t2.md",
      "arquivos": ["b.txt"],
      "depende_de": ["t1"]
    }
  ]
}
EOF
}

echo "1. Ajuda, uso inválido e regra de modelos"
"$ESTADO_SH" -h >/dev/null
"$ESTADO_SH" --help >/dev/null
for sub in iniciar atualizar resumo salvar restaurar; do
  "$ESTADO_SH" "$sub" -h >/dev/null
done

for args_case in \
  "" \
  "invalido" \
  "iniciar" \
  "atualizar --id-plano p1 --tarefa t1" \
  "resumo" \
  "salvar" \
  "restaurar"; do
  rc=0
  # shellcheck disable=SC2086
  "$ESTADO_SH" $args_case >/dev/null 2>&1 || rc=$?
  assert_eq 64 "$rc" "uso inválido ('$args_case') deve retornar 64"
done

repo="$(novo_repo)"
plano1="$(mktemp)"
TMP_DIRS+=("$plano1")
escrever_plano "$plano1" "p1"

for bad_id in "." ".." "a/b" "a b" "bad*id"; do
  rc=0
  (cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" resumo --id-plano "$bad_id" >/dev/null 2>&1) || rc=$?
  assert_eq 64 "$rc" "ID inválido '$bad_id' deve retornar 64"
done

# Plano com modelo Claude proibido -> exit 64
plano_claude="$(mktemp)"
TMP_DIRS+=("$plano_claude")
cat >"$plano_claude" <<'EOF'
{
  "id_plano": "p_bad_model",
  "base": "HEAD",
  "tarefas": [
    {"id": "t1", "conta": "gemini4", "modelo": "claude-opus-5-5-high"}
  ]
}
EOF
rc=0
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" iniciar --plano "$plano_claude" >/dev/null 2>&1) || rc=$?
assert_eq 64 "$rc" "iniciar com modelo claude-* deve retornar 64"

# Planos com conta omitida ou null e modelo claude-*/gpt-* -> exit 64 (não deve colapsar campos)
plano_invalido="$(mktemp)"
TMP_DIRS+=("$plano_invalido")

for caso_json in \
  '{"id_plano":"p_om_cl","base":"HEAD","tarefas":[{"id":"t1","modelo":"claude-opus-5-5-high"}]}' \
  '{"id_plano":"p_om_gp","base":"HEAD","tarefas":[{"id":"t1","modelo":"gpt-5-codex"}]}' \
  '{"id_plano":"p_nu_cl","base":"HEAD","tarefas":[{"id":"t1","conta":null,"modelo":"claude-sonnet-5-5-high"}]}' \
  '{"id_plano":"p_nu_gp","base":"HEAD","tarefas":[{"id":"t1","conta":null,"modelo":"gpt-5-codex"}]}' \
  '{"id_plano":"p_c_arr","base":"HEAD","tarefas":[{"id":"t1","conta":["gemini4"],"modelo":"gemini-4-hydrogen-medium"}]}' \
  '{"id_plano":"p_c_obj","base":"HEAD","tarefas":[{"id":"t1","conta":{"nome":"gemini4"}}]}' \
  '{"id_plano":"p_c_num","base":"HEAD","tarefas":[{"id":"t1","conta":123}]}' \
  '{"id_plano":"p_c_bool","base":"HEAD","tarefas":[{"id":"t1","conta":false,"modelo":"gemini-4-hydrogen-medium"}]}' \
  '{"id_plano":"p_m_arr","base":"HEAD","tarefas":[{"id":"t1","conta":"gemini4","modelo":["gemini-4-hydrogen-medium"]}]}' \
  '{"id_plano":"p_m_obj","base":"HEAD","tarefas":[{"id":"t1","conta":"gemini4","modelo":{"id":"gemini-4-hydrogen-medium"}}]}' \
  '{"id_plano":"p_m_num","base":"HEAD","tarefas":[{"id":"t1","conta":"gemini4","modelo":42}]}' \
  '{"id_plano":"p_m_bool","base":"HEAD","tarefas":[{"id":"t1","conta":"gemini4","modelo":true}]}'; do
  printf '%s\n' "$caso_json" >"$plano_invalido"
  rc=0
  (cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" iniciar --plano "$plano_invalido" >/dev/null 2>&1) || rc=$?
  assert_eq 64 "$rc" "iniciar com plano inválido '$caso_json' deve retornar 64"
done

# Plano válido com conta omitida e conta null (e modelos válidos/omitidos) -> exit 0
plano_omisso="$(mktemp)"
TMP_DIRS+=("$plano_omisso")
cat >"$plano_omisso" <<'EOF'
{
  "id_plano": "p_omisso_ok",
  "base": "HEAD",
  "tarefas": [
    {"id": "t1", "modelo": "gemini-4-hydrogen-medium"},
    {"id": "t2", "conta": null}
  ]
}
EOF
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" iniciar --plano "$plano_omisso" >/dev/null)
assert_eq "null" "$(jq -r '.tarefas.t1.conta' "$repo/.orq/estado/p_omisso_ok.json")" "conta omitida deve virar null"
assert_eq "gemini-4-hydrogen-medium" "$(jq -r '.tarefas.t1.modelo' "$repo/.orq/estado/p_omisso_ok.json")" "modelo com conta omitida preservado"
assert_eq "null" "$(jq -r '.tarefas.t2.conta' "$repo/.orq/estado/p_omisso_ok.json")" "conta null preservada"
assert_eq "null" "$(jq -r '.tarefas.t2.modelo' "$repo/.orq/estado/p_omisso_ok.json")" "modelo omitido deve virar null"

echo "2. Iniciar, --forcar, atualizar, resumo e validação de modelos em atualizar"
out_ini="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" iniciar --plano "$plano1")"
assert_one_line "$out_ini" "iniciar deve imprimir 1 linha"
estado_p1="$repo/.orq/estado/p1.json"
[[ -f "$estado_p1" ]] || fail "estado p1.json não foi criado"

base_head="$(git -C "$repo" rev-parse HEAD)"
assert_eq "p1" "$(jq -r '.id_plano' "$estado_p1")" "id_plano no JSON"
assert_eq "$base_head" "$(jq -r '.base_inicial' "$estado_p1")" "base_inicial resolvido para SHA"
assert_eq "PENDENTE" "$(jq -r '.tarefas.t1.estado' "$estado_p1")" "estado inicial t1"
assert_eq "0" "$(jq -r '.tarefas.t1.correcoes' "$estado_p1")" "correcoes inicial t1"
assert_eq "auto" "$(jq -r '.tarefas.t1.conta' "$estado_p1")" "conta inicial t1"
assert_eq "gemini-4-hydrogen-medium" "$(jq -r '.tarefas.t1.modelo' "$estado_p1")" "modelo inicial t1"

# Sem --forcar deve falhar com exit 1
rc=0
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" iniciar --plano "$plano1" >/dev/null 2>&1) || rc=$?
assert_eq 1 "$rc" "iniciar duplicado sem --forcar deve retornar 1"

# Atualizar valores e checar validação
rc=0
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" atualizar --id-plano p1 --tarefa t1 --estado INVALIDO >/dev/null 2>&1) || rc=$?
assert_eq 64 "$rc" "estado inválido deve retornar 64"

rc=0
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" atualizar --id-plano p1 --tarefa t1 --estado EM_EXECUCAO --correcoes abc >/dev/null 2>&1) || rc=$?
assert_eq 64 "$rc" "correcoes não inteiro deve retornar 64"

rc=0
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" atualizar --id-plano p1 --tarefa t1 --estado EM_EXECUCAO --modelo claude-sonnet-5-5-high >/dev/null 2>&1) || rc=$?
assert_eq 64 "$rc" "atualizar com modelo claude-* deve retornar 64"

rc=0
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" atualizar --id-plano p1 --tarefa t1 --estado EM_EXECUCAO --modelo gpt-5-codex >/dev/null 2>&1) || rc=$?
assert_eq 64 "$rc" "atualizar com modelo gpt-* deve retornar 64"

rc=0
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" atualizar --id-plano p1 --tarefa inexistente --estado EM_EXECUCAO >/dev/null 2>&1) || rc=$?
assert_eq 1 "$rc" "atualizar tarefa inexistente deve retornar 1"

(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" atualizar --id-plano p1 --tarefa t1 --estado PRONTO_LOCAL --correcoes 1 --conta flash --modelo gemini-4-hydrogen-high --base "$base_head" >/dev/null)
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" atualizar --id-plano p1 --tarefa t2 --estado BLOQUEADO --motivo "falha-teste" >/dev/null)

assert_eq "PRONTO_LOCAL" "$(jq -r '.tarefas.t1.estado' "$estado_p1")" "t1 estado atualizado"
assert_eq "1" "$(jq -r '.tarefas.t1.correcoes' "$estado_p1")" "t1 correcoes atualizado"
assert_eq "flash" "$(jq -r '.tarefas.t1.conta' "$estado_p1")" "t1 conta atualizado"
assert_eq "gemini-4-hydrogen-high" "$(jq -r '.tarefas.t1.modelo' "$estado_p1")" "t1 modelo atualizado"
assert_eq "$base_head" "$(jq -r '.tarefas.t1.base_wt' "$estado_p1")" "t1 base_wt atualizado"
assert_eq "BLOQUEADO" "$(jq -r '.tarefas.t2.estado' "$estado_p1")" "t2 estado atualizado"
assert_eq "falha-teste" "$(jq -r '.tarefas.t2.motivo_bloqueio' "$estado_p1")" "t2 motivo_bloqueio atualizado"

# Sem arquivos temporários residuais
shopt -s nullglob
tmp_leftovers=("$repo/.orq/estado"/*.tmp.*)
shopt -u nullglob
assert_eq 0 "${#tmp_leftovers[@]}" "escrita atômica não deve deixar arquivos temporários"

out_resumo="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" resumo --id-plano p1)"
assert_eq "p1 total=2 integradas=0 pendentes=0 bloqueadas=1" "$out_resumo" "resumo de p1"

# --forcar sobrescreve estado
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" iniciar --plano "$plano1" --forcar >/dev/null)
out_resumo_reset="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" resumo --id-plano p1)"
assert_eq "p1 total=2 integradas=0 pendentes=2 bloqueadas=0" "$out_resumo_reset" "resumo após --forcar"

echo "3. Salvar plumbing não suja repo principal e preserva múltiplos planos"
plano2="$(mktemp)"
TMP_DIRS+=("$plano2")
escrever_plano "$plano2" "p2"
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" iniciar --plano "$plano2" >/dev/null)

# Cria arquivo untracked fora de .orq e arquivo tracked alterado não deve acontecer, mas vamos checar que repo limpo continua limpo e HEAD não muda
head_antes="$(git -C "$repo" rev-parse HEAD)"
branch_antes="$(git -C "$repo" branch --show-current)"
status_antes="$(git -C "$repo" status --porcelain)"

out_s1="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" salvar --id-plano p1)"
assert_eq "p1 salvo remoto=local" "$out_s1" "salvar p1 sem remoto"
out_s2="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" salvar --id-plano p2)"
assert_eq "p2 salvo remoto=local" "$out_s2" "salvar p2 sem remoto"

# Atualiza p1 e salva de novo para garantir preservação de p2.json
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" atualizar --id-plano p1 --tarefa t1 --estado INTEGRADO >/dev/null)
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" salvar --id-plano p1 >/dev/null)

assert_eq "$head_antes" "$(git -C "$repo" rev-parse HEAD)" "HEAD principal não deve mudar após salvar"
assert_eq "$branch_antes" "$(git -C "$repo" branch --show-current)" "branch principal não deve mudar após salvar"
assert_eq "$status_antes" "$(git -C "$repo" status --porcelain)" "git status --porcelain não deve mudar após salvar"

tree_files="$(git -C "$repo" ls-tree --name-only refs/heads/orq/estado | sort | tr '\n' ',')"
assert_eq "p1.json,p2.json," "$tree_files" "refs/heads/orq/estado deve preservar p1.json e p2.json"
assert_eq "INTEGRADO" "$(git -C "$repo" show refs/heads/orq/estado:p1.json | jq -r '.tarefas.t1.estado')" "p1.json atualizado na ref"
assert_eq "PENDENTE" "$(git -C "$repo" show refs/heads/orq/estado:p2.json | jq -r '.tarefas.t1.estado')" "p2.json preservado na ref"

# --remoto explícito inexistente -> exit 1
rc=0
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" salvar --id-plano p1 --remoto nao_existe >/dev/null 2>&1) || rc=$?
assert_eq 1 "$rc" "salvar com --remoto inexistente deve retornar 1"

# --remoto iniciando com '-' (ex: -v) não pode ser interpretado como flag do grep -> exit 64
for bad_remoto in "-v" "-q" "remoto invalido"; do
  rc=0
  (cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" salvar --id-plano p1 --remoto "$bad_remoto" >/dev/null 2>&1) || rc=$?
  assert_eq 64 "$rc" "salvar com --remoto '$bad_remoto' deve retornar 64"
  rc=0
  (cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" restaurar --id-plano p1 --remoto "$bad_remoto" >/dev/null 2>&1) || rc=$?
  assert_eq 64 "$rc" "restaurar com --remoto '$bad_remoto' deve retornar 64"
done

echo "4. Simulação de queda total de container (bare + clone do zero + restaurar)"
bare="$(novo_bare)"
repo_prod="$(novo_repo)"
git -C "$repo_prod" remote add origin "$bare"
main_branch="$(git -C "$repo_prod" branch --show-current)"
git -C "$repo_prod" push -q -u origin "$main_branch"

plano_q="$(mktemp)"
TMP_DIRS+=("$plano_q")
escrever_plano "$plano_q" "p-queda"
(cd "$repo_prod" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" iniciar --plano "$plano_q" >/dev/null)

wt_t1="$(cd "$repo_prod" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar t1)"
echo "implementacao t1" >"$wt_t1/feat.txt"
git -C "$wt_t1" add feat.txt
git -C "$wt_t1" commit -q -m "Implementa t1"
sha_t1="$(git -C "$wt_t1" rev-parse HEAD)"

(cd "$repo_prod" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" atualizar --id-plano p-queda --tarefa t1 --estado PRONTO_LOCAL --conta flash --modelo gemini-4-hydrogen-medium --base "$sha_t1" >/dev/null)
(cd "$repo_prod" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" atualizar --id-plano p-queda --tarefa t2 --estado INTEGRADO >/dev/null)

out_wt_save="$(cd "$repo_prod" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" salvar t1)"
assert_eq "t1 salvo remoto=origin" "$out_wt_save" "worktree.sh salvar t1"
out_est_save="$(cd "$repo_prod" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" salvar --id-plano p-queda)"
assert_eq "p-queda salvo remoto=origin" "$out_est_save" "estado.sh salvar p-queda"

# Verifica que bare recebeu ambos
git -C "$bare" show-ref --verify --quiet "refs/heads/orq/estado" || fail "bare não recebeu refs/heads/orq/estado"
git -C "$bare" show-ref --verify --quiet "refs/heads/agente/t1" || fail "bare não recebeu refs/heads/agente/t1"

# Simula container novo: git clone em diretório limpo
clone_dir="$(mktemp -d)"
TMP_DIRS+=("$clone_dir")
rm -rf "$clone_dir"
git clone -q "$bare" "$clone_dir"
git -C "$clone_dir" config user.name "Novo Container"
git -C "$clone_dir" config user.email "novo@example.com"

out_rest="$(cd "$clone_dir" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" restaurar --id-plano p-queda)"
assert_one_line "$out_rest" "restaurar deve imprimir 1 linha de resumo"
assert_eq "p-queda total=2 integradas=1 pendentes=0 bloqueadas=0" "$out_rest" "resumo impresso por restaurar"

estado_rest="$clone_dir/.orq/estado/p-queda.json"
[[ -f "$estado_rest" ]] || fail "estado restaurado não existe em $estado_rest"
assert_eq "PRONTO_LOCAL" "$(jq -r '.tarefas.t1.estado' "$estado_rest")" "estado t1 restaurado"
assert_eq "flash" "$(jq -r '.tarefas.t1.conta' "$estado_rest")" "conta t1 restaurada"
assert_eq "INTEGRADO" "$(jq -r '.tarefas.t2.estado' "$estado_rest")" "estado t2 restaurado"

wt_rest="$clone_dir/.orq/wt/t1"
[[ -d "$wt_rest" ]] || fail "worktree restaurado $wt_rest não foi criado"
assert_eq "agente/t1" "$(git -C "$wt_rest" branch --show-current)" "worktree t1 na branch agente/t1"
assert_eq "$sha_t1" "$(git -C "$wt_rest" rev-parse HEAD)" "SHA de agente/t1 restaurado"
assert_eq "implementacao t1" "$(cat "$wt_rest/feat.txt")" "conteúdo do commit de t1 restaurado"
[[ ! -e "$clone_dir/.orq/wt/t2" ]] || fail "tarefa INTEGRADO (t2) não deve criar worktree"

# Idempotência de restaurar com worktree já anexado
out_rest2="$(cd "$clone_dir" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" restaurar --id-plano p-queda)"
assert_eq "$out_rest" "$out_rest2" "restaurar idempotente deve repetir resumo"

echo "5. ORQ_CONFIG remoto customizado e JSON inválido"
bare_esp="$(novo_bare)"
git -C "$clone_dir" remote add espelho "$bare_esp"
mkdir -p "$clone_dir/.orq"
cat >"$clone_dir/.orq/config.json" <<'EOF'
{"remoto": "espelho"}
EOF
out_esp="$(cd "$clone_dir" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" salvar --id-plano p-queda)"
assert_eq "p-queda salvo remoto=espelho" "$out_esp" "salvar deve respeitar .remoto de ORQ_CONFIG"
git -C "$bare_esp" show-ref --verify --quiet "refs/heads/orq/estado" || fail "espelho não recebeu refs/heads/orq/estado"

# Mesmo com remoto existente, --remoto -v deve retornar 64 (não deve passar em grep -v)
rc=0
(cd "$clone_dir" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" salvar --id-plano p-queda --remoto -v >/dev/null 2>&1) || rc=$?
assert_eq 64 "$rc" "salvar com --remoto -v (com remoto configurado) deve retornar 64"
rc=0
(cd "$clone_dir" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" restaurar --id-plano p-queda --remoto=-v >/dev/null 2>&1) || rc=$?
assert_eq 64 "$rc" "restaurar com --remoto=-v (com remoto configurado) deve retornar 64"

echo "{quebrado" >"$clone_dir/.orq/config.json"
rc=0
(cd "$clone_dir" && env -u ORQ_DIR -u ORQ_CONFIG "$ESTADO_SH" resumo --id-plano p-queda >/dev/null 2>&1) || rc=$?
assert_eq 64 "$rc" "ORQ_CONFIG JSON inválido deve retornar 64"

echo "test_estado: tudo ok"
