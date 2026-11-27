#!/usr/bin/env bash
set -euo pipefail

TESTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
FRONTEIRA_SH="$TESTS_DIR/../scripts/fronteira.sh"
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

assert_match() {
  local pattern="$1" actual="$2" msg="$3"
  if [[ ! "$actual" =~ $pattern ]]; then
    fail "$msg (padrao='$pattern', obtido='$actual')"
  fi
}

novo_repo() {
  local dir
  dir="$(mktemp -d)"
  TMP_DIRS+=("$dir")
  git -C "$dir" init -q
  git -C "$dir" config user.name "Teste"
  git -C "$dir" config user.email "teste@example.com"
  mkdir -p "$dir/src" "$dir/docs/briefs"
  echo "inicial" >"$dir/README.md"
  echo "base" >"$dir/src/app.sh"
  git -C "$dir" add README.md src/app.sh
  git -C "$dir" commit -q -m "Commit inicial"
  echo "$dir"
}

echo "1. Ajuda e erros de uso (exit 64)"
"$FRONTEIRA_SH" -h >/dev/null
"$FRONTEIRA_SH" --help >/dev/null

rc=0
"$FRONTEIRA_SH" >/dev/null 2>&1 || rc=$?
assert_eq 64 "$rc" "sem argumentos deve retornar exit 64"

repo="$(novo_repo)"

for bad_id in "." ".." "a/b" "a b" "bad*id"; do
  rc=0
  "$FRONTEIRA_SH" --id "$bad_id" --dir "$repo" --base HEAD --arquivos "README.md" >/dev/null 2>&1 || rc=$?
  assert_eq 64 "$rc" "ID inválido '$bad_id' deve retornar exit 64"
done

rc=0
"$FRONTEIRA_SH" --id t1 --dir "$repo" --base HEAD >/dev/null 2>&1 || rc=$?
assert_eq 64 "$rc" "sem brief nem --arquivos deve retornar exit 64"

rc=0
"$FRONTEIRA_SH" --id t1 --dir "$repo" --base HEAD --arquivos " , " >/dev/null 2>&1 || rc=$?
assert_eq 64 "$rc" "--arquivos vazio deve retornar exit 64"

bad_cfg="$repo/.orq/bad-config.json"
mkdir -p "$repo/.orq"
echo "{invalido" >"$bad_cfg"
rc=0
ORQ_CONFIG="$bad_cfg" "$FRONTEIRA_SH" --id t1 --dir "$repo" --base HEAD --arquivos "README.md" >/dev/null 2>&1 || rc=$?
assert_eq 64 "$rc" "ORQ_CONFIG inválido deve retornar exit 64"
rm -f "$bad_cfg"

echo "2. Sem commits em BASE..HEAD -> FRONTEIRA=SEM_COMMITS (exit 3)"
wt="$(cd "$repo" && env -u ORQ_DIR "$WORKTREE_SH" criar t-sem-commit HEAD)"
base_sha="$(git -C "$repo" rev-parse HEAD)"

rc=0
out="$(env -u ORQ_DIR "$FRONTEIRA_SH" --id t-sem-commit --dir "$wt" --base "$base_sha" --arquivos "src/app.sh")" || rc=$?
assert_eq 3 "$rc" "branch sem commits deve retornar exit 3"
assert_match "^t-sem-commit FRONTEIRA=SEM_COMMITS log=.*/\.orq/logs/fronteira-t-sem-commit\.log$" "$out" "saída SEM_COMMITS"
[[ -f "$repo/.orq/logs/fronteira-t-sem-commit.log" ]] || fail "log de SEM_COMMITS não foi criado"

echo "3. Árvore suja -> FRONTEIRA=SUJA (exit 2), mas ignora .orq/ não rastreado"
mkdir -p "$wt/.orq/logs"
echo "ignorar" >"$wt/.orq/logs/temporario.log"
echo "alterado" >>"$wt/src/app.sh"
git -C "$wt" add src/app.sh
git -C "$wt" commit -q -m "Commit valido"

out="$(env -u ORQ_DIR "$FRONTEIRA_SH" --id t-sem-commit --dir "$wt" --base "$base_sha" --arquivos "src/app.sh")"
assert_eq "t-sem-commit FRONTEIRA=OK arquivos=1" "$out" ".orq/ não rastreado deve ser ignorado"

echo "sujeira" >"$wt/nao-rastreado.txt"
rc=0
out="$(env -u ORQ_DIR "$FRONTEIRA_SH" --id t-sem-commit --dir "$wt" --base "$base_sha" --arquivos "src/app.sh")" || rc=$?
assert_eq 2 "$rc" "árvore suja deve retornar exit 2"
assert_match "^t-sem-commit FRONTEIRA=SUJA log=.*/\.orq/logs/fronteira-t-sem-commit\.log$" "$out" "saída SUJA"
grep -q "nao-rastreado.txt" "$repo/.orq/logs/fronteira-t-sem-commit.log" || fail "log SUJA deve registrar arquivo pendente"
rm -f "$wt/nao-rastreado.txt"

echo "4. Brief em ORQ_BRIEFS_DIR, crases, comentários HTML e tolerância a docs/relatorios/ID.md"
wt2="$(cd "$repo" && env -u ORQ_DIR "$WORKTREE_SH" criar t-brief HEAD)"
briefs_custom="$repo/.orq/briefs"
mkdir -p "$briefs_custom"
cat >"$briefs_custom/t-brief.md" <<'EOF'
# Brief t-brief

## Objetivo
Testar extração.

## Arquivos que você pode criar/alterar (exclusivos)
<!-- comentário de uma linha -->
<!--
  comentário
  multilinha
-->
-   `src/app.sh`  
- 
- `src/novo.sh` <!-- comentário inline -->

## Contratos
- Não tocar em `README.md`
EOF

echo "novo" >"$wt2/src/novo.sh"
mkdir -p "$wt2/docs/relatorios"
echo "STATUS: PRONTO" >"$wt2/docs/relatorios/t-brief.md"
git -C "$wt2" add src/novo.sh docs/relatorios/t-brief.md
git -C "$wt2" commit -q -m "Adiciona novo.sh e relatorio legado"

out="$(env -u ORQ_DIR ORQ_BRIEFS_DIR="$briefs_custom" "$FRONTEIRA_SH" --id t-brief --dir "$wt2" --base "$base_sha")"
assert_eq "t-brief FRONTEIRA=OK arquivos=2" "$out" "deve aceitar src/novo.sh e docs/relatorios/t-brief.md"

echo "5. Fallback de brief em <dir>/docs/briefs/ID.md e --brief F"
cat >"$repo/docs/briefs/t-fallback.md" <<'EOF'
# Brief t-fallback
## Arquivos
- `src/app.sh`
EOF
git -C "$repo" add docs/briefs/t-fallback.md
git -C "$repo" commit -q -m "Adiciona brief t-fallback"
base_fallback="$(git -C "$repo" rev-parse HEAD)"
wt3="$(cd "$repo" && env -u ORQ_DIR "$WORKTREE_SH" criar t-fallback HEAD)"
echo "ok" >>"$wt3/src/app.sh"
git -C "$wt3" add src/app.sh
git -C "$wt3" commit -q -m "Edita app.sh"

out="$(env -u ORQ_DIR ORQ_BRIEFS_DIR="$repo/.orq/vazio" "$FRONTEIRA_SH" --id t-fallback --dir "$wt3" --base "$base_fallback")"
assert_eq "t-fallback FRONTEIRA=OK arquivos=1" "$out" "fallback em <dir>/docs/briefs/ deve funcionar"

brief_explicito="$repo/.orq/explicito.md"
cat >"$brief_explicito" <<'EOF'
## Arquivos
- src/app.sh
EOF
out="$(env -u ORQ_DIR "$FRONTEIRA_SH" --id t-fallback --dir "$wt3" --base "$base_fallback" --brief "$brief_explicito")"
assert_eq "t-fallback FRONTEIRA=OK arquivos=1" "$out" "--brief explícito deve funcionar"

echo "6. Violação de arquivo proibido -> FRONTEIRA=VIOLADA (exit 1)"
echo "proibido" >>"$wt3/README.md"
git -C "$wt3" add README.md
git -C "$wt3" commit -q -m "Toca arquivo fora da fronteira"

rc=0
out="$(env -u ORQ_DIR "$FRONTEIRA_SH" --id t-fallback --dir "$wt3" --base "$base_fallback" --arquivos "src/app.sh")" || rc=$?
assert_eq 1 "$rc" "violação deve retornar exit 1"
assert_match "^t-fallback FRONTEIRA=VIOLADA violacoes=1 log=.*/\.orq/logs/fronteira-t-fallback\.log$" "$out" "saída VIOLADA"
grep -q "README.md" "$repo/.orq/logs/fronteira-t-fallback.log" || fail "log VIOLADA deve listar README.md"

echo "test_fronteira.sh: todos os testes passaram"
