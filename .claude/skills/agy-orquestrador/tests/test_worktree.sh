#!/usr/bin/env bash
set -euo pipefail

TESTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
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
  echo "linha1" >"$dir/app.txt"
  echo "outro1" >"$dir/outro.txt"
  git -C "$dir" add README.md app.txt outro.txt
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
"$WORKTREE_SH" -h >/dev/null
"$WORKTREE_SH" --help >/dev/null
for sub in criar remover salvar restaurar sincronizar; do
  "$WORKTREE_SH" "$sub" -h >/dev/null
done

rc=0
"$WORKTREE_SH" >/dev/null 2>&1 || rc=$?
assert_eq 64 "$rc" "sem argumentos deve retornar exit 64"

rc=0
"$WORKTREE_SH" invalido >/dev/null 2>&1 || rc=$?
assert_eq 64 "$rc" "subcomando inválido deve retornar exit 64"

for bad_id in "." ".." "a/b" "a b" "bad*id"; do
  for sub in criar remover salvar restaurar sincronizar; do
    rc=0
    "$WORKTREE_SH" "$sub" "$bad_id" >/dev/null 2>&1 || rc=$?
    assert_eq 64 "$rc" "$sub com ID inválido '$bad_id' deve retornar exit 64"
  done
done

rc=0
"$WORKTREE_SH" salvar a1 --remoto >/dev/null 2>&1 || rc=$?
assert_eq 64 "$rc" "salvar --remoto sem valor deve retornar exit 64"

rc=0
"$WORKTREE_SH" restaurar a1 --remoto= >/dev/null 2>&1 || rc=$?
assert_eq 64 "$rc" "restaurar --remoto= vazio deve retornar exit 64"

echo "2. Criar worktree e verificar caminho e branch"
repo="$(novo_repo)"
out="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar a1)"
expected_wt="$(cd "$repo" && pwd -P)/.orq/wt/a1"
assert_eq "$expected_wt" "$out" "worktree.sh criar deve imprimir caminho do worktree"
[[ -d "$expected_wt" ]] || fail "diretório do worktree não foi criado"
git -C "$repo" show-ref --verify --quiet "refs/heads/agente/a1" || fail "branch agente/a1 não foi criada"

echo "3. Criar a partir de dentro de outro worktree usa raiz principal"
out2="$(cd "$expected_wt" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar a2 HEAD)"
expected_wt2="$(cd "$repo" && pwd -P)/.orq/wt/a2"
assert_eq "$expected_wt2" "$out2" "worktree criado a partir de outro worktree deve ficar no .orq do repo principal"
[[ -d "$expected_wt2" ]] || fail "diretório $expected_wt2 não foi criado"

echo "4. Criar duplicado deve falhar com exit 1"
rc=0
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar a1 >/dev/null 2>&1) || rc=$?
assert_eq 1 "$rc" "criar worktree duplicado deve retornar exit 1"

echo "5. Remover não mesclada sem --forcar mantém a branch"
echo "trabalho" >"$expected_wt/arquivo.txt"
git -C "$expected_wt" add arquivo.txt
git -C "$expected_wt" commit -q -m "Trabalho em a1"

rc=0
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" remover a1 >/dev/null 2>&1) || rc=$?
if [[ "$rc" -eq 0 ]]; then
  fail "remover branch não mesclada sem --forcar deveria falhar ao apagar branch"
fi
[[ ! -e "$expected_wt" ]] || fail "worktree limpo deveria ter sido removido"
git -C "$repo" show-ref --verify --quiet "refs/heads/agente/a1" || fail "branch não mesclada deveria permanecer sem --forcar"

echo "6. Remover com --forcar apaga branch não mesclada e worktree sujo"
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" remover a1 --forcar)
if git -C "$repo" show-ref --verify --quiet "refs/heads/agente/a1"; then
  fail "branch agente/a1 deveria ter sido apagada com --forcar"
fi

echo "sujo" >"$expected_wt2/sujo.txt"
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" remover a2 --forcar)
[[ ! -e "$expected_wt2" ]] || fail "worktree sujo deveria ter sido removido com --forcar"
if git -C "$repo" show-ref --verify --quiet "refs/heads/agente/a2"; then
  fail "branch agente/a2 deveria ter sido apagada com --forcar"
fi

echo "7. Remover branch já mesclada sem --forcar apaga worktree e branch"
wt3="$(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar a3)"
echo "ok" >"$wt3/ok.txt"
git -C "$wt3" add ok.txt
git -C "$wt3" commit -q -m "Trabalho em a3"
git -C "$repo" merge --no-ff --no-edit agente/a3 >/dev/null
(cd "$repo" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" remover a3)
[[ ! -e "$wt3" ]] || fail "worktree a3 deveria ter sido removido"
if git -C "$repo" show-ref --verify --quiet "refs/heads/agente/a3"; then
  fail "branch mesclada agente/a3 deveria ter sido apagada sem --forcar"
fi

echo "8. Salvar sem remoto configurado retorna remoto=local (exit 0) e com --remoto explícito inexistente retorna exit 1"
repo_local="$(novo_repo)"
wt_loc="$(cd "$repo_local" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar s_loc)"
echo "local1" >"$wt_loc/loc.txt"
git -C "$wt_loc" add loc.txt
git -C "$wt_loc" commit -q -m "Commit local"

out="$(cd "$repo_local" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" salvar s_loc)"
assert_one_line "$out" "stdout de salvar local"
assert_eq "s_loc salvo remoto=local" "$out" "salvar sem remoto deve imprimir remoto=local"

rc=0
(cd "$repo_local" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" salvar s_loc --remoto nao_existe >/dev/null 2>&1) || rc=$?
assert_eq 1 "$rc" "salvar com --remoto explícito inexistente deve retornar exit 1"

rc=0
(cd "$repo_local" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" salvar branch_inexistente >/dev/null 2>&1) || rc=$?
assert_eq 1 "$rc" "salvar branch inexistente deve retornar exit 1"

echo "9. Salvar e restaurar contra repositório bare local e ORQ_CONFIG"
bare="$(novo_bare)"
repo_rem="$(novo_repo)"
git -C "$repo_rem" remote add origin "$bare"

wt_rem="$(cd "$repo_rem" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar s_rem)"
echo "v1" >"$wt_rem/rem.txt"
git -C "$wt_rem" add rem.txt
git -C "$wt_rem" commit -q -m "Commit remoto v1"

out="$(cd "$repo_rem" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" salvar s_rem)"
assert_eq "s_rem salvo remoto=origin" "$out" "salvar contra origin"
sha_local="$(git -C "$repo_rem" rev-parse refs/heads/agente/s_rem)"
sha_bare="$(git -C "$bare" rev-parse refs/heads/agente/s_rem)"
assert_eq "$sha_local" "$sha_bare" "bare deve conter SHA exato após salvar"

echo "v2" >"$wt_rem/rem.txt"
git -C "$wt_rem" add rem.txt
git -C "$wt_rem" commit -q -m "Commit remoto v2"
out="$(cd "$repo_rem" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" salvar s_rem)"
assert_eq "s_rem salvo remoto=origin" "$out" "segundo salvar com --force-with-lease"
sha_local2="$(git -C "$repo_rem" rev-parse refs/heads/agente/s_rem)"
sha_bare2="$(git -C "$bare" rev-parse refs/heads/agente/s_rem)"
assert_eq "$sha_local2" "$sha_bare2" "bare deve atualizar SHA no segundo salvar"

# Simula perda local de worktree e branch e restaura do bare
(cd "$repo_rem" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" remover s_rem --forcar)
[[ ! -e "$wt_rem" ]] || fail "worktree s_rem deveria ter sido removido antes de restaurar"
if git -C "$repo_rem" show-ref --verify --quiet "refs/heads/agente/s_rem"; then
  fail "branch agente/s_rem deveria ter sido removida antes de restaurar"
fi

out_rest="$(cd "$repo_rem" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" restaurar s_rem)"
assert_eq "$wt_rem" "$out_rest" "restaurar deve imprimir caminho do worktree"
[[ -d "$wt_rem" ]] || fail "worktree restaurado deve existir"
assert_eq "v2" "$(cat "$wt_rem/rem.txt")" "arquivo restaurado deve ter conteúdo v2"

# Idempotência de restaurar quando worktree foi apagado manualmente mas branch local existe
rm -rf "$wt_rem"
out_rest2="$(cd "$repo_rem" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" restaurar s_rem)"
assert_eq "$wt_rem" "$out_rest2" "restaurar após rm -rf do worktree"
[[ -d "$wt_rem" ]] || fail "worktree deveria ser re-anexado após rm -rf"

# Idempotência quando tudo já existe
out_rest3="$(cd "$repo_rem" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" restaurar s_rem)"
assert_eq "$wt_rem" "$out_rest3" "restaurar idempotente"

# Remoto customizado via ORQ_CONFIG e validação de JSON inválido
bare2="$(novo_bare)"
git -C "$repo_rem" remote add espelho "$bare2"
mkdir -p "$repo_rem/.orq"
cat >"$repo_rem/.orq/config.json" <<'EOF'
{"remoto": "espelho"}
EOF
out_cfg="$(cd "$repo_rem" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" salvar s_rem)"
assert_eq "s_rem salvo remoto=espelho" "$out_cfg" "salvar deve ler .remoto de ORQ_CONFIG"
git -C "$bare2" show-ref --verify --quiet "refs/heads/agente/s_rem" || fail "bare2 deve ter agente/s_rem"

echo "{json quebrado" >"$repo_rem/.orq/config.json"
rc=0
(cd "$repo_rem" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" salvar s_rem >/dev/null 2>&1) || rc=$?
assert_eq 64 "$rc" "ORQ_CONFIG JSON inválido deve retornar exit 64"
rm -f "$repo_rem/.orq/config.json"

rc=0
(cd "$repo_rem" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" restaurar nunca_existiu >/dev/null 2>&1) || rc=$?
assert_eq 1 "$rc" "restaurar branch inexistente no local e remoto deve retornar exit 1"

echo "10. Sincronizar limpo (exit 0)"
repo_sync="$(novo_repo)"
wt_sync="$(cd "$repo_sync" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar sync_ok)"
echo "feature" >"$wt_sync/feat.txt"
git -C "$wt_sync" add feat.txt
git -C "$wt_sync" commit -q -m "Commit no worktree"

echo "atualizacao main" >"$repo_sync/README.md"
git -C "$repo_sync" add README.md
git -C "$repo_sync" commit -q -m "Avança main"
main_sha="$(git -C "$repo_sync" rev-parse HEAD)"

out_sync="$(cd "$repo_sync" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" sincronizar sync_ok)"
assert_one_line "$out_sync" "stdout de sincronizar limpo"
assert_eq "sync_ok sincronizado base=$main_sha" "$out_sync" "stdout de sincronizar limpo"
git -C "$wt_sync" merge-base --is-ancestor "$main_sha" HEAD || fail "branch do worktree deve ter main_sha como ancestral após rebase"
[[ -f "$wt_sync/feat.txt" ]] || fail "feat.txt deve permanecer após rebase"

echo "11. Sincronizar com conflito (abortado, log e brief gerados, exit 2)"
repo_conf="$(novo_repo)"
wt_conf="$(cd "$repo_conf" && env -u ORQ_DIR -u ORQ_CONFIG "$WORKTREE_SH" criar sync_conf)"
echo "versao branch app" >"$wt_conf/app.txt"
echo "versao branch outro" >"$wt_conf/outro.txt"
git -C "$wt_conf" add app.txt outro.txt
git -C "$wt_conf" commit -q -m "Altera app e outro na branch"

echo "versao main app" >"$repo_conf/app.txt"
echo "versao main outro" >"$repo_conf/outro.txt"
git -C "$repo_conf" add app.txt outro.txt
git -C "$repo_conf" commit -q -m "Altera app e outro na main"

rc=0
out_conf="$(cd "$repo_conf" && env -u ORQ_DIR -u ORQ_CONFIG -u ORQ_BRIEFS_DIR "$WORKTREE_SH" sincronizar sync_conf)" || rc=$?
assert_eq 2 "$rc" "sincronizar com conflito deve retornar exit 2"
assert_one_line "$out_conf" "stdout de sincronizar com conflito"
[[ "$out_conf" =~ ^sync_conf\ CONFLITO_REBASE\ arquivos=([^ ]+)\ brief=(.+)$ ]] || fail "formato inesperado em CONFLITO_REBASE: $out_conf"
arquivos_out="${BASH_REMATCH[1]}"
brief_out="${BASH_REMATCH[2]}"
[[ "$arquivos_out" == *"app.txt"* && "$arquivos_out" == *"outro.txt"* ]] || fail "arquivos= deveria listar app.txt e outro.txt (obtido: $arquivos_out)"
[[ -f "$brief_out" ]] || fail "brief de conflito não foi criado: $brief_out"
grep -q "git merge" "$brief_out" || fail "brief deve instruir resolução via git merge"

conflito_log="$(cd "$repo_conf" && pwd -P)/.orq/logs/conflito-sync_conf.txt"
[[ -f "$conflito_log" ]] || fail "log de conflito não criado: $conflito_log"
grep -qx "app.txt" "$conflito_log" || fail "conflito_log deve conter app.txt"
grep -qx "outro.txt" "$conflito_log" || fail "conflito_log deve conter outro.txt"

rm_dir="$(git -C "$wt_conf" rev-parse --git-path rebase-merge)"
ra_dir="$(git -C "$wt_conf" rev-parse --git-path rebase-apply)"
[[ ! -d "$rm_dir" && ! -d "$ra_dir" ]] || fail "rebase deveria ter sido abortado após conflito"
dirty_wt="$(git -C "$wt_conf" status --porcelain)"
assert_eq "" "$dirty_wt" "worktree deve estar limpo após rebase --abort"

# Verifica respeito a ORQ_BRIEFS_DIR
custom_briefs="$(mktemp -d)"
TMP_DIRS+=("$custom_briefs")
rc=0
out_conf2="$(cd "$repo_conf" && env -u ORQ_DIR -u ORQ_CONFIG ORQ_BRIEFS_DIR="$custom_briefs" "$WORKTREE_SH" sincronizar sync_conf)" || rc=$?
assert_eq 2 "$rc" "conflito com ORQ_BRIEFS_DIR deve retornar exit 2"
[[ -f "$custom_briefs/sync_conf-conflito.md" ]] || fail "brief deveria usar ORQ_BRIEFS_DIR customizado"
[[ "$out_conf2" == *"brief=$custom_briefs/sync_conf-conflito.md"* ]] || fail "stdout deve refletir ORQ_BRIEFS_DIR ($out_conf2)"

echo "test_worktree: tudo ok"
