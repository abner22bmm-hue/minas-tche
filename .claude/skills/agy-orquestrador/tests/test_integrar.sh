#!/usr/bin/env bash
set -euo pipefail

TESTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
WORKTREE_SH="$TESTS_DIR/../scripts/worktree.sh"
INTEGRAR_SH="$TESTS_DIR/../scripts/integrar.sh"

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
  echo "base" >"$dir/app.txt"
  echo "base2" >"$dir/extra.txt"
  git -C "$dir" add app.txt extra.txt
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

echo "1. Ajuda e erros de uso"
"$INTEGRAR_SH" -h >/dev/null
"$INTEGRAR_SH" --help >/dev/null
rc=0
"$INTEGRAR_SH" >/dev/null 2>&1 || rc=$?
assert_eq 64 "$rc" "sem argumentos deve retornar exit 64"

rc=0
"$INTEGRAR_SH" id1 --opcao-invalida >/dev/null 2>&1 || rc=$?
assert_eq 64 "$rc" "opção inválida deve retornar exit 64"

for bad_id in "." ".." "a/b" "a b" "bad*id"; do
  rc=0
  "$INTEGRAR_SH" "$bad_id" >/dev/null 2>&1 || rc=$?
  assert_eq 64 "$rc" "ID inválido '$bad_id' deve retornar exit 64"
done

repo_uso="$(novo_repo)"
rc=0
(cd "$repo_uso" && env -u ORQ_DIR -u ORQ_CONFIG -u ORQ_TESTES "$INTEGRAR_SH" id1 --testes "" >/dev/null 2>&1) || rc=$?
assert_eq 64 "$rc" "--testes vazio deve retornar exit 64"

echo "2. Sem --testes, ORQ_TESTES ou ORQ_CONFIG.testes deve retornar exit 64"
rc=0
(cd "$repo_uso" && env -u ORQ_DIR -u ORQ_CONFIG -u ORQ_TESTES "$INTEGRAR_SH" id1 >/dev/null 2>&1) || rc=$?
assert_eq 64 "$rc" "sem comando de testes configurado deve retornar exit 64"

mkdir -p "$repo_uso/.orq"
echo "{json invalido" >"$repo_uso/.orq/config.json"
rc=0
(cd "$repo_uso" && env -u ORQ_DIR -u ORQ_CONFIG -u ORQ_TESTES "$INTEGRAR_SH" id1 --testes "true" >/dev/null 2>&1) || rc=$?
assert_eq 64 "$rc" "ORQ_CONFIG com JSON inválido deve retornar exit 64"
rm -f "$repo_uso/.orq/config.json"

echo "3. Resolução de comando de testes: --testes > ORQ_TESTES > ORQ_CONFIG.testes"
repo_cfg="$(novo_repo)"
mkdir -p "$repo_cfg/.orq"
cat >"$repo_cfg/.orq/config.json" <<'EOF'
{"testes": "test -f feat_cfg.txt"}
EOF
wt_cfg="$(cd "$repo_cfg" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar t_cfg)"
echo "cfg" >"$wt_cfg/feat_cfg.txt"
git -C "$wt_cfg" add feat_cfg.txt
git -C "$wt_cfg" commit -q -m "Adiciona feat_cfg"

out_cfg="$(cd "$repo_cfg" && env -u ORQ_DIR -u ORQ_CONFIG -u ORQ_TESTES "$INTEGRAR_SH" t_cfg)"
assert_eq "t_cfg integrado" "$out_cfg" "deve usar .testes de ORQ_CONFIG"

# ORQ_TESTES sobrescreve ORQ_CONFIG.testes; --testes sobrescreve ORQ_TESTES
cat >"$repo_cfg/.orq/config.json" <<'EOF'
{"testes": "false"}
EOF
wt_env="$(cd "$repo_cfg" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar t_env)"
echo "env" >"$wt_env/feat_env.txt"
git -C "$wt_env" add feat_env.txt
git -C "$wt_env" commit -q -m "Adiciona feat_env"

out_env="$(cd "$repo_cfg" && env -u ORQ_DIR -u ORQ_CONFIG ORQ_TESTES="test -f feat_env.txt" "$INTEGRAR_SH" t_env)"
assert_eq "t_env integrado" "$out_env" "ORQ_TESTES deve prevalecer sobre ORQ_CONFIG.testes"

wt_cli="$(cd "$repo_cfg" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar t_cli)"
echo "cli" >"$wt_cli/feat_cli.txt"
git -C "$wt_cli" add feat_cli.txt
git -C "$wt_cli" commit -q -m "Adiciona feat_cli"

out_cli="$(cd "$repo_cfg" && env -u ORQ_DIR -u ORQ_CONFIG ORQ_TESTES="false" "$INTEGRAR_SH" t_cli --testes "test -f feat_cli.txt")"
assert_eq "t_cli integrado" "$out_cli" "--testes deve prevalecer sobre ORQ_TESTES"

echo "4. Sucesso: merge --no-ff, worktree e branch removidos, exit 0, stdout 1 linha"
repo="$(novo_repo)"
wt_ok="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar t_ok)"
echo "feature" >"$wt_ok/feat.txt"
git -C "$wt_ok" add feat.txt
git -C "$wt_ok" commit -q -m "Adiciona feat"

out="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$INTEGRAR_SH" t_ok --testes "true")"
assert_one_line "$out" "stdout de integrar.sh sucesso deve ter 1 linha"
assert_eq "t_ok integrado" "$out" "stdout de sucesso"

[[ -f "$repo/feat.txt" ]] || fail "feat.txt deveria existir após integração"
[[ ! -e "$wt_ok" ]] || fail "worktree deveria ter sido removido após sucesso"
if git -C "$repo" show-ref --verify --quiet "refs/heads/agente/t_ok"; then
  fail "branch agente/t_ok deveria ter sido removida após sucesso"
fi
parents="$(git -C "$repo" rev-list --parents -n 1 HEAD | wc -w)"
assert_eq 3 "$parents" "merge --no-ff deve gerar commit com 2 pais"

echo "5. Conflito: exit 2, arquivos= e conflito-ID.txt gravados, árvore limpa, sem MERGE_HEAD"
repo="$(novo_repo)"
wt_conf="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar t_conf)"
echo "versao branch" >"$wt_conf/app.txt"
echo "versao branch 2" >"$wt_conf/extra.txt"
git -C "$wt_conf" add app.txt extra.txt
git -C "$wt_conf" commit -q -m "Edita app e extra na branch"

echo "versao main" >"$repo/app.txt"
echo "versao main 2" >"$repo/extra.txt"
git -C "$repo" add app.txt extra.txt
git -C "$repo" commit -q -m "Edita app e extra no main"

rc=0
out="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$INTEGRAR_SH" t_conf --testes "true")" || rc=$?
assert_eq 2 "$rc" "conflito deve retornar exit 2"
assert_one_line "$out" "stdout de conflito deve ter 1 linha"
[[ "$out" =~ ^t_conf\ FALHOU\ motivo=conflito\ arquivos=([^ ]+)\ log=(.+)$ ]] || fail "formato inesperado no conflito: $out"
arquivos_conf="${BASH_REMATCH[1]}"
log_conf="${BASH_REMATCH[2]}"
[[ "$arquivos_conf" == *"app.txt"* && "$arquivos_conf" == *"extra.txt"* ]] || fail "arquivos= deveria conter app.txt e extra.txt (obtido: $arquivos_conf)"
[[ -f "$log_conf" ]] || fail "log de conflito não existe: $log_conf"

conflito_txt="$(cd "$repo" && pwd -P)/.orq/logs/conflito-t_conf.txt"
[[ -f "$conflito_txt" ]] || fail "arquivo conflito-t_conf.txt não existe: $conflito_txt"
grep -qx "app.txt" "$conflito_txt" || fail "conflito-t_conf.txt deve listar app.txt"
grep -qx "extra.txt" "$conflito_txt" || fail "conflito-t_conf.txt deve listar extra.txt"

if git -C "$repo" rev-parse -q --verify MERGE_HEAD >/dev/null 2>&1; then
  fail "MERGE_HEAD não deveria existir após conflito"
fi
dirty="$(git -C "$repo" status --porcelain | grep -vE '^\?\? \.orq/?$' || true)"
assert_eq "" "$dirty" "árvore deve estar limpa após conflito"

echo "6. Testes falhando: exit 3, HEAD igual ao de antes, stdout 1 linha"
repo="$(novo_repo)"
wt_fail="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar t_fail)"
echo "nova feature" >"$wt_fail/nova.txt"
git -C "$wt_fail" add nova.txt
git -C "$wt_fail" commit -q -m "Adiciona nova feature"

pre_head="$(git -C "$repo" rev-parse HEAD)"
rc=0
out="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$INTEGRAR_SH" t_fail --testes "false")" || rc=$?
assert_eq 3 "$rc" "testes falhando devem retornar exit 3"
assert_one_line "$out" "stdout de falha nos testes deve ter 1 linha"
[[ "$out" =~ ^t_fail\ FALHOU\ motivo=testes\ log=(.+)$ ]] || fail "formato inesperado em falha de testes: $out"
[[ -f "${BASH_REMATCH[1]}" ]] || fail "log de falha de testes não existe: ${BASH_REMATCH[1]}"

post_head="$(git -C "$repo" rev-parse HEAD)"
assert_eq "$pre_head" "$post_head" "HEAD deve ser idêntico ao de antes quando testes falham"
dirty="$(git -C "$repo" status --porcelain | grep -vE '^\?\? \.orq/?$' || true)"
assert_eq "" "$dirty" "árvore deve estar limpa após reset"

echo "7. Árvore suja: exit 1, stdout 1 linha"
repo="$(novo_repo)"
wt_dirty="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar t_dirty)"
echo "ok" >"$wt_dirty/ok.txt"
git -C "$wt_dirty" add ok.txt
git -C "$wt_dirty" commit -q -m "Commit agente"

echo "sujo" >"$repo/app.txt"
rc=0
out="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$INTEGRAR_SH" t_dirty --testes "true")" || rc=$?
assert_eq 1 "$rc" "árvore suja deve retornar exit 1"
assert_one_line "$out" "stdout de árvore suja deve ter 1 linha"
[[ "$out" =~ ^t_dirty\ FALHOU\ motivo=arvore-suja\ log=(.+)$ ]] || fail "formato inesperado em árvore suja: $out"
[[ -f "${BASH_REMATCH[1]}" ]] || fail "log de árvore suja não existe: ${BASH_REMATCH[1]}"

echo "8. Executar a partir de subdiretório faz cd para a raiz antes do merge e testes"
repo="$(novo_repo)"
mkdir -p "$repo/sub"
echo "sub" >"$repo/sub/README.md"
git -C "$repo" add sub/README.md
git -C "$repo" commit -q -m "Adiciona subdiretório"
wt_sub="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar t_sub)"
echo "ok" >"$wt_sub/feat_sub.txt"
git -C "$wt_sub" add feat_sub.txt
git -C "$wt_sub" commit -q -m "Adiciona feat_sub na raiz"

out="$(cd "$repo/sub" && env -u ORQ_DIR -u ORQ_CONFIG "$INTEGRAR_SH" t_sub --testes "test -f feat_sub.txt")"
assert_eq "t_sub integrado" "$out" "integrar a partir de subdiretório deve rodar na raiz"

echo "9. Branch inexistente retorna motivo=sem-branch e exit 1"
repo="$(novo_repo)"
rc=0
out="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$INTEGRAR_SH" sem_tal --testes "true")" || rc=$?
assert_eq 1 "$rc" "branch inexistente deve retornar exit 1"
assert_eq "sem_tal FALHOU motivo=sem-branch" "$out" "stdout para branch inexistente"

echo "10. Falha ao remover worktree avisa em stderr, imprime integrado e sai 0"
repo="$(novo_repo)"
wt_rmfail="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar t_rmfail)"
echo "ok" >"$wt_rmfail/ok_rmfail.txt"
git -C "$wt_rmfail" add ok_rmfail.txt
git -C "$wt_rmfail" commit -q -m "Commit agente"
echo "sujeira nao rastreada" >"$wt_rmfail/nao_rastreado.txt"

stderr_file="$(mktemp)"
TMP_DIRS+=("$stderr_file")
rc=0
out="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$INTEGRAR_SH" t_rmfail --testes "true" 2>"$stderr_file")" || rc=$?
assert_eq 0 "$rc" "falha ao remover worktree ainda deve retornar exit 0"
assert_eq "t_rmfail integrado" "$out" "falha ao remover worktree ainda deve imprimir integrado"
if ! grep -qi "aviso" "$stderr_file"; then
  fail "falha ao remover worktree deveria emitir aviso em stderr (obtido: $(cat "$stderr_file"))"
fi

echo "11. --limpar-remoto remove branch remota quando existir e tolera repo sem remoto"
bare="$(novo_bare)"
repo_rem="$(novo_repo)"
git -C "$repo_rem" remote add origin "$bare"
wt_rem="$(cd "$repo_rem" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar t_rem)"
echo "remoto" >"$wt_rem/rem.txt"
git -C "$wt_rem" add rem.txt
git -C "$wt_rem" commit -q -m "Commit remoto"
(cd "$repo_rem" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" salvar t_rem >/dev/null)
git -C "$bare" show-ref --verify --quiet "refs/heads/agente/t_rem" || fail "bare deveria ter agente/t_rem antes da integração"

out_rem="$(cd "$repo_rem" && env -u ORQ_DIR -u ORQ_CONFIG "$INTEGRAR_SH" t_rem --testes "true" --limpar-remoto)"
assert_eq "t_rem integrado" "$out_rem" "integrar com --limpar-remoto"
if git -C "$bare" show-ref --verify --quiet "refs/heads/agente/t_rem"; then
  fail "bare não deveria mais ter refs/heads/agente/t_rem após --limpar-remoto"
fi

# --limpar-remoto em repo sem remoto também funciona sem erro
repo_sem_rem="$(novo_repo)"
wt_sr="$(cd "$repo_sem_rem" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar t_sr)"
echo "sr" >"$wt_sr/sr.txt"
git -C "$wt_sr" add sr.txt
git -C "$wt_sr" commit -q -m "Commit sem remoto"
out_sr="$(cd "$repo_sem_rem" && env -u ORQ_DIR -u ORQ_CONFIG "$INTEGRAR_SH" t_sr --testes "true" --limpar-remoto)"
assert_eq "t_sr integrado" "$out_sr" "--limpar-remoto sem remoto deve sair 0"

echo "test_integrar: tudo ok"
