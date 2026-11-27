#!/usr/bin/env bash
set -euo pipefail

TESTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
SK_DIR="$(cd "$TESTS_DIR/.." && pwd -P)"
LEVA_SH="$SK_DIR/scripts/leva.sh"
ESTADO_SH="$SK_DIR/scripts/estado.sh"
WORKTREE_SH="$SK_DIR/scripts/worktree.sh"

TMP_ROOT="$(mktemp -d)"
trap 'rm -rf "$TMP_ROOT"' EXIT

PASS_COUNT=0
FAIL_COUNT=0

assert_eq() {
  local expected="$1" actual="$2" msg="$3"
  if [[ "$expected" == "$actual" ]]; then
    PASS_COUNT=$((PASS_COUNT + 1))
  else
    printf 'FALHA: %s (esperado=%q, obtido=%q)\n' "$msg" "$expected" "$actual" >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
}

assert_contains() {
  local haystack="$1" needle="$2" msg="$3"
  if grep -qF -- "$needle" <<<"$haystack"; then
    PASS_COUNT=$((PASS_COUNT + 1))
  else
    printf 'FALHA: %s (nao encontrou %q em %q)\n' "$msg" "$needle" "$haystack" >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
}

assert_not_contains() {
  local haystack="$1" needle="$2" msg="$3"
  if ! grep -qF -- "$needle" <<<"$haystack"; then
    PASS_COUNT=$((PASS_COUNT + 1))
  else
    printf 'FALHA: %s (nao deveria conter %q)\n' "$msg" "$needle" >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
}

assert_le() {
  local max="$1" actual="$2" msg="$3"
  if [[ "$actual" -le "$max" ]]; then
    PASS_COUNT=$((PASS_COUNT + 1))
  else
    printf 'FALHA: %s (esperado <= %s, obtido=%s)\n' "$msg" "$max" "$actual" >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
}

assert_file_exists() {
  local path="$1" msg="$2"
  if [[ -f "$path" ]]; then
    PASS_COUNT=$((PASS_COUNT + 1))
  else
    printf 'FALHA: %s (arquivo ausente: %s)\n' "$msg" "$path" >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
}

# Nunca tocar em /root/.gemini ou /root/agy-flash
HOME_G4="$TMP_ROOT/home_g4"
HOME_FLASH="$TMP_ROOT/home_flash"
mkdir -p "$HOME_G4" "$HOME_FLASH"
export AGY_HOME_GEMINI4="$HOME_G4"
export AGY_HOME_FLASH="$HOME_FLASH"
unset ORQ_CONFIG ORQ_TESTES ORQ_BRIEFS_DIR ORQ_RELATORIOS_DIR ORQ_IDLE_TIMEOUT || true

# AGY_BIN falso unico para despacho, revisao (individual e lote) e /usage no tmux
FAKE_AGY="$TMP_ROOT/fake-agy"
cat >"$FAKE_AGY" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

# Modo interativo (cota.sh ler via tmux, sem argumentos)
if [[ $# -eq 0 ]]; then
  echo "Antigravity CLI v2"
  printf "> "
  while IFS= read -r line; do
    if [[ "$line" == "/usage"* ]]; then
      pct="80.00"
      if [[ -f "$HOME/cota_pct.txt" ]]; then
        pct="$(cat "$HOME/cota_pct.txt")"
      fi
      # Reduz ligeiramente para o proximo snapshot ter delta > 0
      if [[ "$pct" == "80.00" ]]; then
        printf '76.50\n' >"$HOME/cota_pct.txt"
      fi
      cat <<USAGE
GEMINI
  Five Hour Limit Remaining    ${pct}%  Refreshes in 4h 30m
  Weekly Limit Remaining       90.00%  Refreshes in 6d 12h

CLAUDE AND GPT
  Five Hour Limit Remaining    100%    Refreshes in 5h 0m
  Weekly Limit Remaining       100%    Refreshes in 7d 0h
USAGE
    fi
  done
  exit 0
fi

modelo=""
prompt=""
for a in "$@"; do
  case "$a" in
    --model) ;;
    -p=*) prompt="${a#-p=}" ;;
  esac
done
prev=""
for a in "$@"; do
  if [[ "$prev" == "--model" ]]; then
    modelo="$a"
    break
  fi
  prev="$a"
done

if [[ "$modelo" == claude-* || "$modelo" == gpt-* ]]; then
  echo "ERRO TESTE: modelo proibido recebido pelo fake-agy: $modelo" >&2
  exit 99
fi

calls_log="${FAKE_CALLS_LOG:-}"

# Detecta se e revisao em lote, revisao individual ou despacho
if [[ "$prompt" == *"revisor técnico independente da leva"* ]]; then
  leva_id="$(printf '%s\n' "$prompt" | sed -n 's/.*da leva `\([^`]*\)`.*/\1/p' | head -n 1)"
  tids="$(printf '%s\n' "$prompt" | sed -n 's/^### Tarefa `\([^`]*\)`$/\1/p')"
  if [[ -n "$calls_log" ]]; then
    tids_csv="$(printf '%s\n' "$tids" | paste -sd, -)"
    printf 'kind=rev_lote leva=%s tarefas=%s model=%s home=%s\n' "$leva_id" "$tids_csv" "$modelo" "$HOME" >>"$calls_log"
  fi
  any_fail=0
  while IFS= read -r tid; do
    [[ -n "$tid" ]] || continue
    flag_dir="${FAKE_STATE_DIR:-}"
    if [[ "${FAKE_SCENARIO:-}" == "b" && "$tid" == "tb-rev" && -n "$flag_dir" && ! -f "$flag_dir/tb-rev.triagem_ok" ]]; then
      echo "[$tid] falta validacao de entrada"
      echo "VEREDITO_TAREFA $tid: FAIL"
      any_fail=1
    else
      echo "[$tid] conforme contrato"
      echo "VEREDITO_TAREFA $tid: PASS"
    fi
  done <<<"$tids"
  if [[ "$any_fail" -eq 1 ]]; then
    echo "VEREDITO: FAIL"
  else
    echo "VEREDITO: PASS"
  fi
  exit 0
fi

if [[ "$prompt" == *"revisor técnico independente da tarefa"* ]]; then
  tid="$(printf '%s\n' "$prompt" | sed -n 's/.*da tarefa `\([^`]*\)`.*/\1/p' | head -n 1)"
  kind="rev_ind"
  if [[ -n "${FAKE_REV_KIND_HINT:-}" ]]; then
    kind="$FAKE_REV_KIND_HINT"
  fi
  if [[ -n "$calls_log" ]]; then
    printf 'kind=%s id=%s model=%s home=%s\n' "$kind" "$tid" "$modelo" "$HOME" >>"$calls_log"
  fi
  if [[ "${FAKE_SCENARIO:-}" == "b" && "$tid" == "tb-rev" && -n "${FAKE_STATE_DIR:-}" ]]; then
    touch "$FAKE_STATE_DIR/tb-rev.triagem_ok"
  fi
  echo "[$tid] revisao ok"
  echo "VEREDITO: PASS"
  exit 0
fi

# Despacho de agente construtor / correcao / conflito
tid="$(basename "$PWD")"
tentativa=0
if [[ "$prompt" =~ tentativa[[:space:]]+([0-9]+) ]]; then
  tentativa="${BASH_REMATCH[1]}"
fi
is_conflito=0
if [[ "$prompt" == *"Resolução de conflito:"* ]]; then
  is_conflito=1
fi

if [[ -n "$calls_log" ]]; then
  printf 'kind=dispatch id=%s tentativa=%s conflito=%s model=%s home=%s\n' "$tid" "$tentativa" "$is_conflito" "$modelo" "$HOME" >>"$calls_log"
fi

case "${FAKE_SCENARIO:-normal}" in
  quota_all)
    echo 'AGY_ERROR: {"error_code": 429, "retryable": true, "message": "Third-party quota reached. Resets in 10m"}' >&2
    exit 1
    ;;
  sem_login)
    echo "Please sign in with Google OAuth" >&2
    exit 1
    ;;
  par_quota)
    if [[ "$tid" == "tp1" ]]; then
      echo 'AGY_ERROR: {"error_code": 429, "retryable": true, "message": "Third-party quota reached. Resets in 10m"}' >&2
      exit 1
    elif [[ "$tid" == "tp2" ]]; then
      sleep 0.25
    fi
    ;;
  par_login)
    if [[ "$tid" == "tp1" ]]; then
      echo "Please sign in with Google OAuth" >&2
      exit 1
    elif [[ "$tid" == "tp2" ]]; then
      sleep 0.25
    fi
    ;;
esac

git config user.email "agente@example.com"
git config user.name "Agente"

rel_dir="${ORQ_RELATORIOS_DIR:-$PWD/docs/relatorios}"
mkdir -p "$rel_dir"

if [[ "$is_conflito" -eq 1 ]]; then
  # Resolve conflito via git merge <alvo> conforme instruido no brief de conflito
  alvo_branch="$(printf '%s\n' "$prompt" | sed -n 's/.*`git merge \([^`]*\)`.*/\1/p' | head -n 1)"
  alvo_branch="${alvo_branch:-main}"
  git merge --no-edit "$alvo_branch" >/dev/null 2>&1 || true
  printf 'linha 1 resolvida\n' >shared.txt
  git add shared.txt
  git commit --no-edit >/dev/null 2>&1 || git commit -q -m "resolve conflito $tid"
  exit 0
fi

case "$tid" in
  t1-cod)
    mkdir -p src
    cat >src/mod_a.sh <<'SH'
#!/usr/bin/env bash
echo "mod_a ok"
SH
    chmod +x src/mod_a.sh
    git add src/mod_a.sh
    git commit -q -m "feat: mod_a"
    printf '# Relatorio %s\nSTATUS: PRONTO\n' "$tid" >"$rel_dir/${tid}.md"
    ;;
  t2-doc)
    mkdir -p docs
    echo "# Guia A" >docs/guia_a.md
    git add docs/guia_a.md
    git commit -q -m "doc: guia_a"
    printf '# Relatorio %s\nSTATUS: PRONTO\n' "$tid" >"$rel_dir/${tid}.md"
    ;;
  t3-dep)
    # Verifica que t1-cod e t2-doc ja estao integrados no worktree da onda 2
    if [[ ! -f src/mod_a.sh || ! -f docs/guia_a.md ]]; then
      echo "ERRO: dependencias da onda 1 ausentes no worktree de t3-dep" >&2
      exit 1
    fi
    mkdir -p docs
    echo "# Resumo A (com mod_a e guia_a)" >docs/resumo_a.md
    git add docs/resumo_a.md
    git commit -q -m "doc: resumo_a"
    printf '# Relatorio %s\nSTATUS: PRONTO\n' "$tid" >"$rel_dir/${tid}.md"
    ;;
  tb-gate)
    mkdir -p src
    if [[ "$tentativa" -eq 0 ]]; then
      echo "echo gate_ok" >src/gate.sh
      git add src/gate.sh
      git commit -q -m "wip gate sem status"
      # Falha intencional no gate 1 (relatorio sem STATUS: PRONTO)
      printf '# Relatorio %s\nSTATUS: PENDENTE\n' "$tid" >"$rel_dir/${tid}.md"
    else
      echo "echo gate_ok_corrigido" >src/gate.sh
      git add src/gate.sh
      git commit -q -m "fix gate"
      printf '# Relatorio %s\nSTATUS: PRONTO\n' "$tid" >"$rel_dir/${tid}.md"
    fi
    ;;
  tb-rev)
    mkdir -p src
    if [[ "$tentativa" -eq 0 ]]; then
      echo "echo rev_v1" >src/rev.sh
      git add src/rev.sh
      git commit -q -m "feat rev v1"
    else
      echo "echo rev_v2_validado" >src/rev.sh
      git add src/rev.sh
      git commit -q -m "fix rev v2"
    fi
    printf '# Relatorio %s\nSTATUS: PRONTO\n' "$tid" >"$rel_dir/${tid}.md"
    ;;
  tc-fail|tf-fail)
    mkdir -p src
    # Sempre escreve arquivo que falha no teste do repo
    echo "FAIL_HERE" >src/bad.sh
    git add src/bad.sh
    git commit -q -m "bad tentativa $tentativa"
    printf '# Relatorio %s\nSTATUS: PRONTO\n' "$tid" >"$rel_dir/${tid}.md"
    ;;
  tc-ok|tf-ok)
    mkdir -p src
    echo "echo good" >src/good.sh
    git add src/good.sh
    git commit -q -m "good"
    printf '# Relatorio %s\nSTATUS: PRONTO\n' "$tid" >"$rel_dir/${tid}.md"
    ;;
  tb1)
    if [[ -f extra.txt ]]; then
      echo "ERRO: extra.txt nao deveria existir na base inicial de tb1" >&2
      exit 1
    fi
    mkdir -p src
    echo "echo tb1" >src/tb1.sh
    git add src/tb1.sh
    git commit -q -m "impl tb1"
    printf '# Relatorio %s\nSTATUS: PRONTO\n' "$tid" >"$rel_dir/${tid}.md"
    ;;
  tb2)
    if [[ ! -f src/tb1.sh || ! -f extra.txt ]]; then
      echo "ERRO: tb2 nao recebeu HEAD atual com tb1 e extra.txt" >&2
      exit 1
    fi
    mkdir -p src
    echo "echo tb2" >src/tb2.sh
    git add src/tb2.sh
    git commit -q -m "impl tb2"
    printf '# Relatorio %s\nSTATUS: PRONTO\n' "$tid" >"$rel_dir/${tid}.md"
    ;;
  tg-last)
    mkdir -p src
    if [[ "$tentativa" -eq 0 ]]; then
      echo "echo tg_v1" >src/tg_last.sh
      git add src/tg_last.sh
      git commit -q -m "tg-last v1"
      printf '# Relatorio %s\nSTATUS: PRONTO\nNota posterior\nSTATUS: BLOQUEADO\n' "$tid" >"$rel_dir/${tid}.md"
    else
      echo "echo tg_v2" >src/tg_last.sh
      git add src/tg_last.sh
      git commit -q -m "tg-last v2"
      printf '# Relatorio %s\nSTATUS: BLOQUEADO\nCorrigido:\nSTATUS: PRONTO\n' "$tid" >"$rel_dir/${tid}.md"
    fi
    ;;
  tg-always-bloq)
    mkdir -p src
    echo "echo tg_bad_$tentativa" >src/tg_bloq.sh
    git add src/tg_bloq.sh
    git commit -q -m "tg-always-bloq $tentativa"
    printf '# Relatorio %s\nSTATUS: PRONTO\nErro final\nSTATUS: BLOQUEADO\n' "$tid" >"$rel_dir/${tid}.md"
    ;;
  td1|td2|t1|t2|t01|tp1|tp2|tp3)
    mkdir -p src
    echo "echo $tid" >"src/${tid}.sh"
    git add "src/${tid}.sh"
    git commit -q -m "impl $tid"
    printf '# Relatorio %s\nSTATUS: PRONTO\n' "$tid" >"$rel_dir/${tid}.md"
    ;;
  *)
    echo "echo generic" >"${tid}.txt"
    git add "${tid}.txt"
    git commit -q -m "impl $tid"
    printf '# Relatorio %s\nSTATUS: PRONTO\n' "$tid" >"$rel_dir/${tid}.md"
    ;;
esac
exit 0
EOF
chmod +x "$FAKE_AGY"
export AGY_BIN="$FAKE_AGY"

novo_repo_com_bare() {
  local name="$1"
  local repo="$TMP_ROOT/repo_${name}"
  local bare="$TMP_ROOT/bare_${name}.git"
  local orq="$TMP_ROOT/orq_${name}"
  mkdir -p "$repo" "$orq/briefs" "$orq/relatorios"
  git init -q --bare "$bare"
  git -C "$repo" init -q -b main
  git -C "$repo" config user.email "teste@example.com"
  git -C "$repo" config user.name "Teste"
  echo "base" >"$repo/README.md"
  cat >"$repo/tests_repo.sh" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
if [[ -f src/bad.sh ]] && grep -q "FAIL_HERE" src/bad.sh; then
  echo "FALHOU: src/bad.sh contem FAIL_HERE"
  exit 1
fi
echo "repo tests ok"
EOF
  chmod +x "$repo/tests_repo.sh"
  git -C "$repo" add README.md tests_repo.sh
  git -C "$repo" commit -q -m "commit inicial"
  git -C "$repo" remote add origin "$bare"
  git -C "$repo" push -q -u origin main
  printf '%s|%s|%s\n' "$repo" "$bare" "$orq"
}

echo "=== 1. Ajuda, uso invalido (exit 64) e regra de modelos ==="
set +e
help_out="$("$LEVA_SH" --help 2>&1)"; rc_help=$?
"$LEVA_SH" -h >/dev/null 2>&1; rc_h=$?
"$LEVA_SH" >/dev/null 2>&1; rc_noarg=$?
"$LEVA_SH" --opcao-invalida >/dev/null 2>&1; rc_unk=$?
"$LEVA_SH" --plano "$TMP_ROOT/nao-existe.json" >/dev/null 2>&1; rc_miss=$?
set -e
assert_eq "0" "$rc_help" "--help sai 0"
assert_eq "0" "$rc_h" "-h sai 0"
assert_contains "$help_out" "leva.sh" "--help menciona leva.sh"
assert_contains "$help_out" "--plano" "--help menciona --plano"
assert_contains "$help_out" "--retomar" "--help menciona --retomar"
assert_contains "$help_out" "--ate-onda" "--help menciona --ate-onda"
assert_contains "$help_out" "--sem-cota" "--help menciona --sem-cota"
assert_contains "$help_out" "--sem-push" "--help menciona --sem-push"
assert_eq "64" "$rc_noarg" "sem argumentos sai 64"
assert_eq "64" "$rc_unk" "opcao desconhecida sai 64"
assert_eq "64" "$rc_miss" "--plano inexistente sai 64"

IFS='|' read -r REPO_U BARE_U ORQ_U <<<"$(novo_repo_com_bare "uso")"
PLANO_U="$TMP_ROOT/plano_uso.json"
cat >"$PLANO_U" <<'EOF'
{
  "id_plano": "p-uso",
  "testes": "true",
  "tarefas": [{"id": "t1", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["t1.txt"], "depende_de": []}]
}
EOF
for bad_ate in "0" "-1" "abc" ""; do
  set +e
  (cd "$REPO_U" && ORQ_DIR="$ORQ_U" "$LEVA_SH" --plano "$PLANO_U" --ate-onda "$bad_ate" 2>/dev/null)
  rc_ate=$?
  set -e
  assert_eq "64" "$rc_ate" "--ate-onda '$bad_ate' sai 64"
done

# Plano sem comando de testes (e sem ORQ_TESTES / ORQ_CONFIG.testes) -> exit 64
PLANO_NOTEST="$TMP_ROOT/plano_notest.json"
cat >"$PLANO_NOTEST" <<'EOF'
{
  "id_plano": "p-notest",
  "tarefas": [{"id": "t1", "arquivos": ["a.txt"], "depende_de": []}]
}
EOF
set +e
(cd "$REPO_U" && ORQ_DIR="$ORQ_U" "$LEVA_SH" --plano "$PLANO_NOTEST" 2>/dev/null)
rc_notest=$?
set -e
assert_eq "64" "$rc_notest" "plano sem comando de testes sai 64"

# Regra de modelos: claude-* e gpt-* no plano ou em ORQ_CONFIG -> exit 64
for bad_mod in "claude-opus-5-5-high" "gpt-5-codex"; do
  PLANO_BADM="$TMP_ROOT/plano_badm_${bad_mod}.json"
  cat >"$PLANO_BADM" <<EOF
{
  "id_plano": "p-badm",
  "testes": "true",
  "tarefas": [{"id": "t1", "modelo": "$bad_mod", "arquivos": ["a.txt"], "depende_de": []}]
}
EOF
  set +e
  (cd "$REPO_U" && ORQ_DIR="$ORQ_U" "$LEVA_SH" --plano "$PLANO_BADM" 2>/dev/null)
  rc_bm=$?
  set -e
  assert_eq "64" "$rc_bm" "plano com modelo proibido '$bad_mod' sai 64"
done

CFG_BADM="$TMP_ROOT/cfg_badm.json"
cat >"$CFG_BADM" <<'EOF'
{"contas": {"gemini4": {"home": "/tmp/h", "modelos": {"revisor": "claude-opus-5-5-high"}}}}
EOF
set +e
(cd "$REPO_U" && ORQ_DIR="$ORQ_U" ORQ_CONFIG="$CFG_BADM" "$LEVA_SH" --plano "$PLANO_U" 2>/dev/null)
rc_cfgm=$?
set -e
assert_eq "64" "$rc_cfgm" "ORQ_CONFIG com modelo claude-* sai 64"

CFG_BADJ="$TMP_ROOT/cfg_bad.json"
echo "{quebrado" >"$CFG_BADJ"
set +e
(cd "$REPO_U" && ORQ_DIR="$ORQ_U" ORQ_CONFIG="$CFG_BADJ" "$LEVA_SH" --plano "$PLANO_U" 2>/dev/null)
rc_cfgj=$?
set -e
assert_eq "64" "$rc_cfgj" "ORQ_CONFIG JSON invalido sai 64"

PLANO_BADB="$TMP_ROOT/plano_badbase.json"
cat >"$PLANO_BADB" <<'EOF'
{"id_plano": "p-badb", "base": "-v", "testes": "true", "tarefas": [{"id": "t1", "arquivos": ["a.txt"], "depende_de": []}]}
EOF
set +e
(cd "$REPO_U" && ORQ_DIR="$ORQ_U" "$LEVA_SH" --plano "$PLANO_BADB" 2>/dev/null)
rc_badb=$?
set -e
assert_eq "64" "$rc_badb" "plano com base iniciada por '-' sai 64"

echo "=== 2. Cenario (a): DAG 2 ondas (1 codigo + 1 doc -> 1 doc), cota e push reais ==="
IFS='|' read -r REPO_A BARE_A ORQ_A <<<"$(novo_repo_com_bare "a")"
printf '# Brief t1-cod\n## Arquivos\n- src/mod_a.sh\n' >"$ORQ_A/briefs/t1-cod.md"
printf '# Brief t2-doc\n## Arquivos\n- docs/guia_a.md\n' >"$ORQ_A/briefs/t2-doc.md"
printf '# Brief t3-dep\n## Arquivos\n- docs/resumo_a.md\n' >"$ORQ_A/briefs/t3-dep.md"

PLANO_A="$TMP_ROOT/plano_a.json"
cat >"$PLANO_A" <<'EOF'
{
  "id_plano": "plano-a",
  "base": "HEAD",
  "testes": "bash tests_repo.sh",
  "max_paralelo": 2,
  "tarefas": [
    {"id": "t1-cod", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "modelo": null, "arquivos": ["src/mod_a.sh"], "depende_de": []},
    {"id": "t2-doc", "conta": "auto", "tipo": "doc", "complexidade": "baixa", "modelo": null, "arquivos": ["docs/guia_a.md"], "depende_de": []},
    {"id": "t3-dep", "conta": "auto", "tipo": "doc", "complexidade": "media", "modelo": null, "arquivos": ["docs/resumo_a.md"], "depende_de": ["t1-cod", "t2-doc"]}
  ]
}
EOF

CALLS_A="$TMP_ROOT/calls_a.log"
: >"$CALLS_A"
printf '80.00\n' >"$HOME_G4/cota_pct.txt"
printf '80.00\n' >"$HOME_FLASH/cota_pct.txt"

set +e
out_a="$(cd "$REPO_A" && FAKE_SCENARIO="a" FAKE_CALLS_LOG="$CALLS_A" ORQ_DIR="$ORQ_A" "$LEVA_SH" --plano "$PLANO_A")"
rc_a=$?
set -e
assert_eq "0" "$rc_a" "cenario (a) sai 0"
lines_a="$(printf '%s\n' "$out_a" | wc -l | tr -d ' ')"
assert_le "25" "$lines_a" "cenario (a) stdout <= 25 linhas"
assert_eq "4" "$lines_a" "cenario (a) stdout tem 1 cabecalho + 3 tarefas"
assert_contains "$(printf '%s\n' "$out_a" | head -n 1)" "PLANO plano-a status=CONCLUIDO integradas=3/3 bloqueadas=0 revisoes=3" "cabecalho cenario (a)"

assert_file_exists "$REPO_A/src/mod_a.sh" "t1-cod integrado em main"
assert_file_exists "$REPO_A/docs/guia_a.md" "t2-doc integrado em main"
assert_file_exists "$REPO_A/docs/resumo_a.md" "t3-dep integrado em main"
assert_file_exists "$ORQ_A/logs/testes-wt-t1-cod.log" "log testes-wt criado"
assert_file_exists "$ORQ_A/revisoes/lote-plano-a-onda1.json" "revisao em lote da onda 1 gravada"
assert_file_exists "$ORQ_A/cotas/consumo.jsonl" "cota.sh delta registrou consumo.jsonl"

lote_calls_a="$(grep -c '^kind=rev_lote ' "$CALLS_A" || true)"
doc_calls_a="$(grep -c '^kind=rev_ind ' "$CALLS_A" || true)"
assert_eq "1" "$lote_calls_a" "cenario (a) teve exatamente 1 revisao em lote"
assert_eq "2" "$doc_calls_a" "cenario (a) teve 2 revisoes individuais de doc"
assert_contains "$(grep 'kind=rev_lote' "$CALLS_A")" "model=gemini-4-neon-high" "revisao lote usa gemini-4-neon-high"
assert_contains "$(grep 'kind=dispatch id=t1-cod' "$CALLS_A")" "model=gemini-4-hydrogen-medium" "t1-cod usa hydrogen-medium"
assert_contains "$(grep 'kind=dispatch id=t2-doc' "$CALLS_A")" "model=gemini-4-hydrogen-low" "t2-doc usa hydrogen-low"
assert_contains "$(grep 'kind=dispatch id=t3-dep' "$CALLS_A")" "model=gemini-4-hydrogen-medium" "t3-dep usa hydrogen-medium"
assert_not_contains "$(cat "$CALLS_A")" "claude-" "nenhum modelo claude- chamado"
assert_not_contains "$(cat "$CALLS_A")" "gpt-" "nenhum modelo gpt- chamado"
assert_eq "1" "$(git -C "$BARE_A" show-ref --verify --quiet refs/heads/orq/estado && echo 1 || echo 0)" "estado salvo no remoto bare"

echo "=== 3. Cenario (b): falha em gate e em lote recuperadas na 1a tentativa (triagem Neon + lote residual) ==="
IFS='|' read -r REPO_B BARE_B ORQ_B <<<"$(novo_repo_com_bare "b")"
printf '# Brief tb-gate\n## Arquivos\n- src/gate.sh\n' >"$ORQ_B/briefs/tb-gate.md"
printf '# Brief tb-rev\n## Arquivos\n- src/rev.sh\n' >"$ORQ_B/briefs/tb-rev.md"

PLANO_B="$TMP_ROOT/plano_b.json"
cat >"$PLANO_B" <<'EOF'
{
  "id_plano": "plano-b",
  "testes": "bash tests_repo.sh",
  "max_paralelo": 2,
  "tarefas": [
    {"id": "tb-gate", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "modelo": null, "arquivos": ["src/gate.sh"], "depende_de": []},
    {"id": "tb-rev", "conta": "auto", "tipo": "codigo", "complexidade": "alta", "modelo": null, "arquivos": ["src/rev.sh"], "depende_de": []}
  ]
}
EOF

CALLS_B="$TMP_ROOT/calls_b.log"
STATE_B="$TMP_ROOT/state_b"
mkdir -p "$STATE_B"
: >"$CALLS_B"

set +e
out_b="$(cd "$REPO_B" && FAKE_SCENARIO="b" FAKE_STATE_DIR="$STATE_B" FAKE_CALLS_LOG="$CALLS_B" ORQ_DIR="$ORQ_B" "$LEVA_SH" --plano "$PLANO_B" --sem-cota --sem-push)"
rc_b=$?
set -e
assert_eq "0" "$rc_b" "cenario (b) sai 0 apos correcoes"
assert_contains "$(printf '%s\n' "$out_b" | head -n 1)" "PLANO plano-b status=CONCLUIDO integradas=2/2 bloqueadas=0" "cabecalho cenario (b)"
assert_eq "1" "$(jq -r '.tarefas["tb-gate"].correcoes' "$ORQ_B/estado/plano-b.json")" "tb-gate teve 1 correcao"
assert_eq "1" "$(jq -r '.tarefas["tb-rev"].correcoes' "$ORQ_B/estado/plano-b.json")" "tb-rev teve 1 correcao"
assert_file_exists "$ORQ_B/briefs/tb-gate-corr1.md" "brief de correcao tb-gate-corr1 gerado"
assert_file_exists "$ORQ_B/briefs/tb-rev-corr1.md" "brief de correcao tb-rev-corr1 gerado"
assert_contains "$(cat "$ORQ_B/briefs/tb-gate-corr1.md")" "STATUS: PRONTO" "tb-gate-corr1 explica causa do gate"
assert_contains "$(cat "$ORQ_B/briefs/tb-rev-corr1.md")" "falta validacao de entrada" "tb-rev-corr1 traz apontamento da revisao"
assert_contains "$(grep 'kind=dispatch id=tb-gate tentativa=1' "$CALLS_B")" "model=gemini-4-hydrogen-high" "tb-gate escalou para hydrogen-high na correcao 1"
assert_contains "$(grep 'kind=dispatch id=tb-rev tentativa=1' "$CALLS_B")" "model=gemini-4-hydrogen-xhigh" "tb-rev escalou para hydrogen-xhigh na correcao 1"
assert_eq "1" "$(grep -c '^kind=rev_ind id=tb-rev ' "$CALLS_B" || true)" "tb-rev passou por triagem Neon"
assert_eq "2" "$(grep -c '^kind=rev_lote ' "$CALLS_B" || true)" "cenario (b) fez lote inicial + 1 lote residual"
assert_contains "$(grep '^kind=rev_lote ' "$CALLS_B" | tail -n 1)" "tarefas=tb-rev " "lote residual revisou apenas tb-rev"
assert_eq "0" "$(git -C "$BARE_B" show-ref --verify --quiet refs/heads/orq/estado && echo 1 || echo 0)" "--sem-push nao enviou refs ao bare"

echo "=== 4. Cenario (c): 2 correcoes estouradas -> BLOQUEADO + propagacao para dependente + ramo paralelo integra ==="
IFS='|' read -r REPO_C BARE_C ORQ_C <<<"$(novo_repo_com_bare "c")"
printf '# Brief tc-fail\n## Arquivos\n- src/bad.sh\n' >"$ORQ_C/briefs/tc-fail.md"
printf '# Brief tc-dep\n## Arquivos\n- src/dep.sh\n' >"$ORQ_C/briefs/tc-dep.md"
printf '# Brief tc-ok\n## Arquivos\n- src/good.sh\n' >"$ORQ_C/briefs/tc-ok.md"

PLANO_C="$TMP_ROOT/plano_c.json"
cat >"$PLANO_C" <<'EOF'
{
  "id_plano": "plano-c",
  "testes": "bash tests_repo.sh",
  "max_paralelo": 2,
  "tarefas": [
    {"id": "tc-fail", "conta": "auto", "tipo": "codigo", "complexidade": "media", "modelo": null, "arquivos": ["src/bad.sh"], "depende_de": []},
    {"id": "tc-dep", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "modelo": null, "arquivos": ["src/dep.sh"], "depende_de": ["tc-fail"]},
    {"id": "tc-ok", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "modelo": null, "arquivos": ["src/good.sh"], "depende_de": []}
  ]
}
EOF

CALLS_C="$TMP_ROOT/calls_c.log"
: >"$CALLS_C"
set +e
out_c="$(cd "$REPO_C" && FAKE_SCENARIO="c" FAKE_CALLS_LOG="$CALLS_C" ORQ_DIR="$ORQ_C" "$LEVA_SH" --plano "$PLANO_C" --sem-cota --sem-push)"
rc_c=$?
set -e
assert_eq "1" "$rc_c" "cenario (c) com bloqueio sai 1"
assert_contains "$(printf '%s\n' "$out_c" | head -n 1)" "PLANO plano-c status=PARCIAL integradas=1/3 bloqueadas=2" "cabecalho cenario (c)"
assert_eq "INTEGRADO" "$(jq -r '.tarefas["tc-ok"].estado' "$ORQ_C/estado/plano-c.json")" "tc-ok integrado"
assert_eq "BLOQUEADO" "$(jq -r '.tarefas["tc-fail"].estado' "$ORQ_C/estado/plano-c.json")" "tc-fail bloqueado"
assert_eq "2" "$(jq -r '.tarefas["tc-fail"].correcoes' "$ORQ_C/estado/plano-c.json")" "tc-fail tentou exatamente 2 correcoes"
assert_eq "BLOQUEADO" "$(jq -r '.tarefas["tc-dep"].estado' "$ORQ_C/estado/plano-c.json")" "tc-dep bloqueado por dependencia"
assert_eq "dependencia-bloqueada" "$(jq -r '.tarefas["tc-dep"].motivo_bloqueio' "$ORQ_C/estado/plano-c.json")" "motivo dependencia-bloqueada"
assert_file_exists "$REPO_C/src/good.sh" "ramo paralelo tc-ok entrou em main"
assert_eq "0" "$(grep -c 'id=tc-dep' "$CALLS_C" || true)" "tc-dep nunca foi despachada"
assert_eq "3" "$(grep -c '^kind=dispatch id=tc-fail ' "$CALLS_C" || true)" "tc-fail teve 1 tentativa inicial + 2 correcoes"

echo "=== 5. Cenario (d): --ate-onda 1 e retomada --retomar pulando INTEGRADO ==="
IFS='|' read -r REPO_D BARE_D ORQ_D <<<"$(novo_repo_com_bare "d")"
printf '# Brief td1\n## Arquivos\n- src/td1.sh\n' >"$ORQ_D/briefs/td1.md"
printf '# Brief td2\n## Arquivos\n- src/td2.sh\n' >"$ORQ_D/briefs/td2.md"

PLANO_D="$TMP_ROOT/plano_d.json"
cat >"$PLANO_D" <<'EOF'
{
  "id_plano": "plano-d",
  "testes": "bash tests_repo.sh",
  "max_paralelo": 2,
  "tarefas": [
    {"id": "td1", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "modelo": null, "arquivos": ["src/td1.sh"], "depende_de": []},
    {"id": "td2", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "modelo": null, "arquivos": ["src/td2.sh"], "depende_de": ["td1"]}
  ]
}
EOF

CALLS_D1="$TMP_ROOT/calls_d1.log"
: >"$CALLS_D1"
set +e
out_d1="$(cd "$REPO_D" && FAKE_CALLS_LOG="$CALLS_D1" ORQ_DIR="$ORQ_D" "$LEVA_SH" --plano "$PLANO_D" --ate-onda 1 --sem-cota --sem-push)"
rc_d1=$?
set -e
assert_eq "1" "$rc_d1" "--ate-onda 1 sai 1 (PARCIAL)"
assert_contains "$(printf '%s\n' "$out_d1" | head -n 1)" "PLANO plano-d status=PARCIAL integradas=1/2" "cabecalho parcial apos onda 1"
assert_eq "INTEGRADO" "$(jq -r '.tarefas.td1.estado' "$ORQ_D/estado/plano-d.json")" "td1 INTEGRADO"
assert_eq "PENDENTE" "$(jq -r '.tarefas.td2.estado' "$ORQ_D/estado/plano-d.json")" "td2 ainda PENDENTE"
assert_eq "0" "$(grep -c 'td2' "$CALLS_D1" || true)" "td2 nao rodou em --ate-onda 1"

CALLS_D2="$TMP_ROOT/calls_d2.log"
: >"$CALLS_D2"
set +e
out_d2="$(cd "$REPO_D" && FAKE_CALLS_LOG="$CALLS_D2" ORQ_DIR="$ORQ_D" "$LEVA_SH" --plano "$PLANO_D" --retomar --sem-cota --sem-push)"
rc_d2=$?
set -e
assert_eq "0" "$rc_d2" "--retomar conclui com exit 0"
assert_contains "$(printf '%s\n' "$out_d2" | head -n 1)" "PLANO plano-d status=CONCLUIDO integradas=2/2 bloqueadas=0" "cabecalho concluido apos --retomar"
assert_eq "0" "$(grep -c 'td1' "$CALLS_D2" || true)" "--retomar pulou td1 ja INTEGRADO"
assert_eq "1" "$(grep -c '^kind=dispatch id=td2 ' "$CALLS_D2" || true)" "--retomar despachou td2"
assert_file_exists "$REPO_D/src/td1.sh" "td1.sh em main"
assert_file_exists "$REPO_D/src/td2.sh" "td2.sh em main"

echo "=== 6. Saida 3 (cota esgotada) + --retomar e saida 4 (sem login) ==="
IFS='|' read -r REPO_Q BARE_Q ORQ_Q <<<"$(novo_repo_com_bare "q")"
printf '# Brief t1\n## Arquivos\n- src/t1.sh\n' >"$ORQ_Q/briefs/t1.md"
printf '# Brief t2\n## Arquivos\n- src/t2.sh\n' >"$ORQ_Q/briefs/t2.md"
PLANO_Q="$TMP_ROOT/plano_q.json"
cat >"$PLANO_Q" <<'EOF'
{
  "id_plano": "plano-q",
  "testes": "bash tests_repo.sh",
  "max_paralelo": 2,
  "tarefas": [
    {"id": "t1", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["src/t1.sh"], "depende_de": []},
    {"id": "t2", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["src/t2.sh"], "depende_de": ["t1"]}
  ]
}
EOF

set +e
out_q="$(cd "$REPO_Q" && FAKE_SCENARIO="quota_all" ORQ_DIR="$ORQ_Q" "$LEVA_SH" --plano "$PLANO_Q" --sem-cota)"
rc_q=$?
set -e
assert_eq "3" "$rc_q" "cota esgotada em todas contas sai 3"
assert_eq "PENDENTE" "$(jq -r '.tarefas.t1.estado' "$ORQ_Q/estado/plano-q.json")" "t1 volta para PENDENTE ao sair com 3"

rm -f "$ORQ_Q/cotas/"*.json
set +e
out_q2="$(cd "$REPO_Q" && FAKE_SCENARIO="normal" ORQ_DIR="$ORQ_Q" "$LEVA_SH" --plano "$PLANO_Q" --retomar --sem-cota)"
rc_q2=$?
set -e
assert_eq "0" "$rc_q2" "retomada apos exit 3 conclui com 0"

IFS='|' read -r REPO_L BARE_L ORQ_L <<<"$(novo_repo_com_bare "l")"
printf '# Brief t1\n## Arquivos\n- src/t1.sh\n' >"$ORQ_L/briefs/t1.md"
PLANO_L="$TMP_ROOT/plano_l.json"
cat >"$PLANO_L" <<'EOF'
{
  "id_plano": "plano-l",
  "testes": "bash tests_repo.sh",
  "tarefas": [{"id": "t1", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["src/t1.sh"], "depende_de": []}]
}
EOF
set +e
(cd "$REPO_L" && FAKE_SCENARIO="sem_login" ORQ_DIR="$ORQ_L" "$LEVA_SH" --plano "$PLANO_L" --sem-cota --sem-push >/dev/null)
rc_l=$?
set -e
assert_eq "4" "$rc_l" "sem login sai 4"

echo "=== 7. Conflito na integracao: sincronizar limpo (exit 0) e conflito (exit 2 + brief conflito) ==="
# 7a: Conflito no merge (integrar exit 2) resolvido por rebase limpo (sincronizar exit 0)
IFS='|' read -r REPO_S1 BARE_S1 ORQ_S1 <<<"$(novo_repo_com_bare "s1")"
seq 1 25 >"$REPO_S1/shared.txt"
git -C "$REPO_S1" add shared.txt
git -C "$REPO_S1" commit -q -m "adiciona shared.txt"
BASE_S1="$(git -C "$REPO_S1" rev-parse HEAD)"

wt_s1="$(cd "$REPO_S1" && ORQ_DIR="$ORQ_S1" "$WORKTREE_SH" criar t_sync "$BASE_S1")"
# Branch faz commit 1 (linha 1 -> v1) e commit 2 (linha 25 -> 25_branch)
sed -i 's/^1$/1_v1/' "$wt_s1/shared.txt"
git -C "$wt_s1" add shared.txt
git -C "$wt_s1" commit -q -m "commit 1 branch (v1)"
sed -i 's/^25$/25_branch/' "$wt_s1/shared.txt"
git -C "$wt_s1" add shared.txt
git -C "$wt_s1" commit -q -m "commit 2 branch (25_branch)"

# Main aplica o mesmo patch (1 -> 1_v1) e depois evolui para 1_v2 (merge conflita, rebase pula commit 1 e aplica commit 2 limpo!)
sed -i 's/^1$/1_v1/' "$REPO_S1/shared.txt"
git -C "$REPO_S1" add shared.txt
git -C "$REPO_S1" commit -q -m "main aplica v1"
sed -i 's/^1_v1$/1_v2/' "$REPO_S1/shared.txt"
git -C "$REPO_S1" add shared.txt
git -C "$REPO_S1" commit -q -m "main evolui para v2"

PLANO_S1="$TMP_ROOT/plano_s1.json"
cat >"$PLANO_S1" <<'EOF'
{
  "id_plano": "plano-s1",
  "testes": "grep -q '25_branch' shared.txt && grep -q '1_v2' shared.txt",
  "tarefas": [{"id": "t_sync", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["shared.txt"], "depende_de": []}]
}
EOF
(cd "$REPO_S1" && ORQ_DIR="$ORQ_S1" "$ESTADO_SH" iniciar --plano "$PLANO_S1" >/dev/null)
(cd "$REPO_S1" && ORQ_DIR="$ORQ_S1" "$ESTADO_SH" atualizar --id-plano plano-s1 --tarefa t_sync --estado REVISADO --base "$BASE_S1" >/dev/null)

set +e
out_s1="$(cd "$REPO_S1" && ORQ_DIR="$ORQ_S1" "$LEVA_SH" --plano "$PLANO_S1" --retomar --sem-cota --sem-push)"
rc_s1=$?
set -e
assert_eq "0" "$rc_s1" "conflito de merge resolvido via sincronizar limpo sai 0"
assert_eq "INTEGRADO" "$(jq -r '.tarefas.t_sync.estado' "$ORQ_S1/estado/plano-s1.json")" "t_sync integrado apos rebase limpo"
assert_file_exists "$ORQ_S1/logs/conflito-t_sync.txt" "integrar.sh registrou conflito antes de sincronizar"
assert_file_exists "$ORQ_S1/logs/testes-wt-t_sync.log" "testes re-rodados no worktree apos sincronizar"

# 7b: Conflito real -> sincronizar sai 2 -> despacha t_conf-conflito.md -> integra
IFS='|' read -r REPO_S2 BARE_S2 ORQ_S2 <<<"$(novo_repo_com_bare "s2")"
printf 'linha 1 base\n' >"$REPO_S2/shared.txt"
git -C "$REPO_S2" add shared.txt
git -C "$REPO_S2" commit -q -m "adiciona shared.txt"
BASE_S2="$(git -C "$REPO_S2" rev-parse HEAD)"

wt_s2="$(cd "$REPO_S2" && ORQ_DIR="$ORQ_S2" "$WORKTREE_SH" criar t_conf "$BASE_S2")"
printf 'linha 1 branch\n' >"$wt_s2/shared.txt"
git -C "$wt_s2" add shared.txt
git -C "$wt_s2" commit -q -m "branch altera linha 1"

printf 'linha 1 main\n' >"$REPO_S2/shared.txt"
git -C "$REPO_S2" add shared.txt
git -C "$REPO_S2" commit -q -m "main altera linha 1"

PLANO_S2="$TMP_ROOT/plano_s2.json"
cat >"$PLANO_S2" <<'EOF'
{
  "id_plano": "plano-s2",
  "testes": "grep -q 'linha 1 resolvida' shared.txt",
  "tarefas": [{"id": "t_conf", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["shared.txt"], "depende_de": []}]
}
EOF
(cd "$REPO_S2" && ORQ_DIR="$ORQ_S2" "$ESTADO_SH" iniciar --plano "$PLANO_S2" >/dev/null)
(cd "$REPO_S2" && ORQ_DIR="$ORQ_S2" "$ESTADO_SH" atualizar --id-plano plano-s2 --tarefa t_conf --estado REVISADO --base "$BASE_S2" >/dev/null)

set +e
out_s2="$(cd "$REPO_S2" && ORQ_DIR="$ORQ_S2" "$LEVA_SH" --plano "$PLANO_S2" --retomar --sem-cota --sem-push)"
rc_s2=$?
set -e
assert_eq "0" "$rc_s2" "conflito real resolvido pelo brief de conflito sai 0"
assert_file_exists "$ORQ_S2/briefs/t_conf-conflito.md" "brief de conflito gerado"
assert_eq "INTEGRADO" "$(jq -r '.tarefas.t_conf.estado' "$ORQ_S2/estado/plano-s2.json")" "t_conf integrado"
assert_eq "1" "$(jq -r '.tarefas.t_conf.correcoes' "$ORQ_S2/estado/plano-s2.json")" "resolucao de conflito contou 1 correcao"

echo "=== 8. Teto de 25 linhas em stdout para plano grande (> 24 tarefas) ==="
IFS='|' read -r REPO_BIG BARE_BIG ORQ_BIG <<<"$(novo_repo_com_bare "big")"
printf '# Brief t01\n## Arquivos\n- src/t01.sh\n' >"$ORQ_BIG/briefs/t01.md"
PLANO_BIG="$TMP_ROOT/plano_big.json"
jq -n '
  {
    id_plano: "plano-big",
    testes: "bash tests_repo.sh",
    tarefas: (
      [{id: "t01", tipo: "codigo", complexidade: "baixa", arquivos: ["src/t01.sh"], depende_de: []}] +
      [range(2; 27) | . as $n | {
        id: ("t" + (if $n < 10 then "0" + ($n|tostring) else ($n|tostring) end)),
        tipo: "codigo",
        complexidade: "baixa",
        arquivos: [("src/t" + ($n|tostring) + ".sh")],
        depende_de: ["t01"]
      }]
    )
  }
' >"$PLANO_BIG"

set +e
out_big="$(cd "$REPO_BIG" && ORQ_DIR="$ORQ_BIG" "$LEVA_SH" --plano "$PLANO_BIG" --ate-onda 1 --sem-cota --sem-push)"
rc_big=$?
set -e
assert_eq "1" "$rc_big" "plano-big --ate-onda 1 sai 1"
lines_big="$(printf '%s\n' "$out_big" | wc -l | tr -d ' ')"
assert_le "25" "$lines_big" "stdout com 26 tarefas respeita teto <= 25 linhas"

echo "=== 9. Despacho paralelo total_jobs > max_paralelo com exit 3 e exit 4 (sem loop infinito) ==="
IFS='|' read -r REPO_P1 BARE_P1 ORQ_P1 <<<"$(novo_repo_com_bare "p1")"
for tid in tp1 tp2 tp3; do
  printf '# Brief %s\n## Arquivos\n- src/%s.sh\n' "$tid" "$tid" >"$ORQ_P1/briefs/${tid}.md"
done
PLANO_PAR1="$TMP_ROOT/plano_par1.json"
cat >"$PLANO_PAR1" <<'EOF'
{
  "id_plano": "plano-par1",
  "testes": "bash tests_repo.sh",
  "max_paralelo": 2,
  "tarefas": [
    {"id": "tp1", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["src/tp1.sh"], "depende_de": []},
    {"id": "tp2", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["src/tp2.sh"], "depende_de": []},
    {"id": "tp3", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["src/tp3.sh"], "depende_de": []}
  ]
}
EOF
CALLS_P1="$TMP_ROOT/calls_p1.log"
: >"$CALLS_P1"
set +e
out_p1="$(cd "$REPO_P1" && FAKE_SCENARIO="par_quota" FAKE_CALLS_LOG="$CALLS_P1" ORQ_DIR="$ORQ_P1" timeout 20 "$LEVA_SH" --plano "$PLANO_PAR1" --sem-cota)"
rc_p1=$?
set -e
assert_eq "3" "$rc_p1" "total_jobs > max_paralelo com exit 3 encerra sem loop infinito"
assert_eq "0" "$(grep -c 'id=tp3 ' "$CALLS_P1" || true)" "tp3 nao foi despachada apos abort_rc=3"
assert_eq "PENDENTE" "$(jq -r '.tarefas.tp1.estado' "$ORQ_P1/estado/plano-par1.json")" "tp1 volta a PENDENTE apos exit 3"
assert_eq "PRONTO_LOCAL" "$(jq -r '.tarefas.tp2.estado' "$ORQ_P1/estado/plano-par1.json")" "tp2 concluida preservada como PRONTO_LOCAL"
assert_eq "PENDENTE" "$(jq -r '.tarefas.tp3.estado' "$ORQ_P1/estado/plano-par1.json")" "tp3 permanece PENDENTE"
assert_eq "PRONTO_LOCAL" "$(git -C "$REPO_P1" show "refs/heads/orq/estado:plano-par1.json" | jq -r '.tarefas.tp2.estado')" "tp2 PRONTO_LOCAL salva em refs/heads/orq/estado"

IFS='|' read -r REPO_P2 BARE_P2 ORQ_P2 <<<"$(novo_repo_com_bare "p2")"
for tid in tp1 tp2 tp3; do
  printf '# Brief %s\n## Arquivos\n- src/%s.sh\n' "$tid" "$tid" >"$ORQ_P2/briefs/${tid}.md"
done
PLANO_PAR2="$TMP_ROOT/plano_par2.json"
sed 's/"plano-par1"/"plano-par2"/' "$PLANO_PAR1" >"$PLANO_PAR2"
CALLS_P2="$TMP_ROOT/calls_p2.log"
: >"$CALLS_P2"
set +e
out_p2="$(cd "$REPO_P2" && FAKE_SCENARIO="par_login" FAKE_CALLS_LOG="$CALLS_P2" ORQ_DIR="$ORQ_P2" timeout 20 "$LEVA_SH" --plano "$PLANO_PAR2" --sem-cota --sem-push)"
rc_p2=$?
set -e
assert_eq "4" "$rc_p2" "total_jobs > max_paralelo com exit 4 encerra sem loop infinito"
assert_eq "0" "$(grep -c 'id=tp3 ' "$CALLS_P2" || true)" "tp3 nao foi despachada apos abort_rc=4"
assert_eq "PENDENTE" "$(jq -r '.tarefas.tp1.estado' "$ORQ_P2/estado/plano-par2.json")" "tp1 volta a PENDENTE apos exit 4"
assert_eq "PRONTO_LOCAL" "$(jq -r '.tarefas.tp2.estado' "$ORQ_P2/estado/plano-par2.json")" "tp2 concluida preservada como PRONTO_LOCAL (exit 4)"
assert_eq "PENDENTE" "$(jq -r '.tarefas.tp3.estado' "$ORQ_P2/estado/plano-par2.json")" "tp3 permanece PENDENTE (exit 4)"

echo "=== 10. Base explicita invalida (exit 64) e --retomar / INTEGRADO usando HEAD ==="
IFS='|' read -r REPO_B1 BARE_B1 ORQ_B1 <<<"$(novo_repo_com_bare "b1")"
printf '# Brief t1\n## Arquivos\n- src/t1.sh\n' >"$ORQ_B1/briefs/t1.md"
PLANO_INVB="$TMP_ROOT/plano_inv_base.json"
cat >"$PLANO_INVB" <<'EOF'
{
  "id_plano": "plano-inv-base",
  "base": "ref-que-nao-existe",
  "testes": "true",
  "tarefas": [{"id": "t1", "arquivos": ["src/t1.sh"], "depende_de": []}]
}
EOF
set +e
(cd "$REPO_B1" && ORQ_DIR="$ORQ_B1" "$LEVA_SH" --plano "$PLANO_INVB" --sem-cota --sem-push >/dev/null 2>&1)
rc_invb=$?
set -e
assert_eq "64" "$rc_invb" "inicio novo com .base explicito invalido sai 64"
assert_eq "0" "$( [[ -f "$ORQ_B1/estado/plano-inv-base.json" ]] && echo 1 || echo 0 )" "estado nao e criado quando .base e invalido"

IFS='|' read -r REPO_B2 BARE_B2 ORQ_B2 <<<"$(novo_repo_com_bare "b2")"
BASE_B2_0="$(git -C "$REPO_B2" rev-parse HEAD)"
echo "extra" >"$REPO_B2/extra.txt"
git -C "$REPO_B2" add extra.txt
git -C "$REPO_B2" commit -q -m "commit extra em main"
printf '# Brief tb1\n## Arquivos\n- src/tb1.sh\n' >"$ORQ_B2/briefs/tb1.md"
printf '# Brief tb2\n## Arquivos\n- src/tb2.sh\n' >"$ORQ_B2/briefs/tb2.md"
PLANO_B2="$TMP_ROOT/plano_b2.json"
cat >"$PLANO_B2" <<EOF
{
  "id_plano": "plano-b2",
  "base": "$BASE_B2_0",
  "testes": "bash tests_repo.sh",
  "max_paralelo": 2,
  "tarefas": [
    {"id": "tb1", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["src/tb1.sh"], "depende_de": []},
    {"id": "tb2", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["src/tb2.sh"], "depende_de": ["tb1"]}
  ]
}
EOF
set +e
out_b2_1="$(cd "$REPO_B2" && ORQ_DIR="$ORQ_B2" "$LEVA_SH" --plano "$PLANO_B2" --ate-onda 1 --sem-cota --sem-push)"
rc_b2_1=$?
set -e
assert_eq "1" "$rc_b2_1" "onda 1 com .base explicita valida sai 1 (--ate-onda 1)"
assert_eq "$BASE_B2_0" "$(jq -r '.tarefas.tb1.base_wt' "$ORQ_B2/estado/plano-b2.json")" "tb1 na onda 1 usou PLANO_BASE"
HEAD_POS_W1="$(git -C "$REPO_B2" rev-parse HEAD)"

set +e
out_b2_2="$(cd "$REPO_B2" && ORQ_DIR="$ORQ_B2" "$LEVA_SH" --plano "$PLANO_B2" --retomar --sem-cota --sem-push)"
rc_b2_2=$?
set -e
assert_eq "0" "$rc_b2_2" "--retomar com tarefa INTEGRADO conclui usando HEAD atual"
assert_eq "$HEAD_POS_W1" "$(jq -r '.tarefas.tb2.base_wt' "$ORQ_B2/estado/plano-b2.json")" "tb2 em --retomar usou HEAD atual em vez de PLANO_BASE"
assert_file_exists "$REPO_B2/src/tb1.sh" "tb1.sh integrado em main"
assert_file_exists "$REPO_B2/src/tb2.sh" "tb2.sh integrado em main"

# Tambem verifica --retomar mesmo sem tarefas INTEGRADO quando HEAD avancou alem de PLANO_BASE
IFS='|' read -r REPO_B3 BARE_B3 ORQ_B3 <<<"$(novo_repo_com_bare "b3")"
BASE_B3_0="$(git -C "$REPO_B3" rev-parse HEAD)"
echo "avancado" >"$REPO_B3/avancado.txt"
git -C "$REPO_B3" add avancado.txt
git -C "$REPO_B3" commit -q -m "main avancou"
HEAD_B3_1="$(git -C "$REPO_B3" rev-parse HEAD)"
printf '# Brief t1\n## Arquivos\n- src/t1.sh\n' >"$ORQ_B3/briefs/t1.md"
PLANO_B3="$TMP_ROOT/plano_b3.json"
cat >"$PLANO_B3" <<EOF
{
  "id_plano": "plano-b3",
  "base": "$BASE_B3_0",
  "testes": "bash tests_repo.sh",
  "tarefas": [{"id": "t1", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["src/t1.sh"], "depende_de": []}]
}
EOF
(cd "$REPO_B3" && ORQ_DIR="$ORQ_B3" "$ESTADO_SH" iniciar --plano "$PLANO_B3" >/dev/null)
set +e
(cd "$REPO_B3" && ORQ_DIR="$ORQ_B3" "$LEVA_SH" --plano "$PLANO_B3" --retomar --sem-cota --sem-push >/dev/null)
rc_b3=$?
set -e
assert_eq "0" "$rc_b3" "--retomar sem tarefas INTEGRADO sai 0"
assert_eq "$HEAD_B3_1" "$(jq -r '.tarefas.t1.base_wt' "$ORQ_B3/estado/plano-b3.json")" "--retomar usa HEAD atual mesmo com 0 INTEGRADO"

echo "=== 11. Persistencia de bloqueios propagados em refs/heads/orq/estado ==="
IFS='|' read -r REPO_F1 BARE_F1 ORQ_F1 <<<"$(novo_repo_com_bare "f1")"
printf '# Brief tf-fail\n## Arquivos\n- src/bad.sh\n' >"$ORQ_F1/briefs/tf-fail.md"
printf '# Brief tf-dep\n## Arquivos\n- src/dep.sh\n' >"$ORQ_F1/briefs/tf-dep.md"
printf '# Brief tf-ok\n## Arquivos\n- src/good.sh\n' >"$ORQ_F1/briefs/tf-ok.md"
PLANO_F1="$TMP_ROOT/plano_f1.json"
cat >"$PLANO_F1" <<'EOF'
{
  "id_plano": "plano-f1",
  "testes": "bash tests_repo.sh",
  "max_paralelo": 2,
  "tarefas": [
    {"id": "tf-fail", "conta": "auto", "tipo": "codigo", "complexidade": "media", "arquivos": ["src/bad.sh"], "depende_de": []},
    {"id": "tf-dep", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["src/dep.sh"], "depende_de": ["tf-fail"]},
    {"id": "tf-ok", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["src/good.sh"], "depende_de": []}
  ]
}
EOF
set +e
(cd "$REPO_F1" && ORQ_DIR="$ORQ_F1" "$LEVA_SH" --plano "$PLANO_F1" --sem-cota >/dev/null)
rc_f1=$?
set -e
assert_eq "1" "$rc_f1" "plano-f1 com bloqueio e push sai 1"
assert_eq "BLOQUEADO" "$(git -C "$REPO_F1" show "refs/heads/orq/estado:plano-f1.json" | jq -r '.tarefas["tf-dep"].estado')" "tf-dep BLOQUEADO persistido em refs/heads/orq/estado local (encerramento normal)"
assert_eq "dependencia-bloqueada" "$(git -C "$REPO_F1" show "refs/heads/orq/estado:plano-f1.json" | jq -r '.tarefas["tf-dep"].motivo_bloqueio')" "motivo dependencia-bloqueada persistido em refs/heads/orq/estado"
assert_eq "BLOQUEADO" "$(git -C "$BARE_F1" show "refs/heads/orq/estado:plano-f1.json" | jq -r '.tarefas["tf-dep"].estado')" "tf-dep BLOQUEADO enviado ao bare remoto"

IFS='|' read -r REPO_F2 BARE_F2 ORQ_F2 <<<"$(novo_repo_com_bare "f2")"
printf '# Brief tf-fail\n## Arquivos\n- src/bad.sh\n' >"$ORQ_F2/briefs/tf-fail.md"
printf '# Brief tf-dep\n## Arquivos\n- src/dep.sh\n' >"$ORQ_F2/briefs/tf-dep.md"
PLANO_F2="$TMP_ROOT/plano_f2.json"
cat >"$PLANO_F2" <<'EOF'
{
  "id_plano": "plano-f2",
  "testes": "bash tests_repo.sh",
  "max_paralelo": 2,
  "tarefas": [
    {"id": "tf-fail", "conta": "auto", "tipo": "codigo", "complexidade": "media", "arquivos": ["src/bad.sh"], "depende_de": []},
    {"id": "tf-dep", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["src/dep.sh"], "depende_de": ["tf-fail"]}
  ]
}
EOF
set +e
(cd "$REPO_F2" && ORQ_DIR="$ORQ_F2" "$LEVA_SH" --plano "$PLANO_F2" --ate-onda 1 --sem-cota >/dev/null)
rc_f2=$?
set -e
assert_eq "1" "$rc_f2" "plano-f2 --ate-onda 1 com bloqueio sai 1"
assert_eq "BLOQUEADO" "$(git -C "$REPO_F2" show "refs/heads/orq/estado:plano-f2.json" | jq -r '.tarefas["tf-dep"].estado')" "tf-dep BLOQUEADO persistido em refs/heads/orq/estado apos --ate-onda 1"
assert_eq "BLOQUEADO" "$(git -C "$BARE_F2" show "refs/heads/orq/estado:plano-f2.json" | jq -r '.tarefas["tf-dep"].estado')" "tf-dep BLOQUEADO enviado ao bare remoto apos --ate-onda 1"

echo "=== 12. Gate 1 valida apenas a ultima linha ^STATUS: do relatorio ==="
IFS='|' read -r REPO_G1 BARE_G1 ORQ_G1 <<<"$(novo_repo_com_bare "g1")"
printf '# Brief tg-last\n## Arquivos\n- src/tg_last.sh\n' >"$ORQ_G1/briefs/tg-last.md"
PLANO_G1="$TMP_ROOT/plano_g1.json"
cat >"$PLANO_G1" <<'EOF'
{
  "id_plano": "plano-g1",
  "testes": "bash tests_repo.sh",
  "tarefas": [{"id": "tg-last", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["src/tg_last.sh"], "depende_de": []}]
}
EOF
set +e
(cd "$REPO_G1" && ORQ_DIR="$ORQ_G1" "$LEVA_SH" --plano "$PLANO_G1" --sem-cota --sem-push >/dev/null)
rc_g1=$?
set -e
assert_eq "0" "$rc_g1" "tg-last conclui apos correcao quando ultima linha vira STATUS: PRONTO"
assert_eq "1" "$(jq -r '.tarefas["tg-last"].correcoes' "$ORQ_G1/estado/plano-g1.json")" "tentativa 0 com STATUS: PRONTO seguido de STATUS: BLOQUEADO foi recusada no Gate 1"

IFS='|' read -r REPO_G2 BARE_G2 ORQ_G2 <<<"$(novo_repo_com_bare "g2")"
printf '# Brief tg-always-bloq\n## Arquivos\n- src/tg_bloq.sh\n' >"$ORQ_G2/briefs/tg-always-bloq.md"
PLANO_G2="$TMP_ROOT/plano_g2.json"
cat >"$PLANO_G2" <<'EOF'
{
  "id_plano": "plano-g2",
  "testes": "bash tests_repo.sh",
  "tarefas": [{"id": "tg-always-bloq", "conta": "auto", "tipo": "codigo", "complexidade": "baixa", "arquivos": ["src/tg_bloq.sh"], "depende_de": []}]
}
EOF
set +e
(cd "$REPO_G2" && ORQ_DIR="$ORQ_G2" "$LEVA_SH" --plano "$PLANO_G2" --sem-cota --sem-push >/dev/null)
rc_g2=$?
set -e
assert_eq "1" "$rc_g2" "tg-always-bloq falha com exit 1 quando ultima linha permanece STATUS: BLOQUEADO"
assert_eq "BLOQUEADO" "$(jq -r '.tarefas["tg-always-bloq"].estado' "$ORQ_G2/estado/plano-g2.json")" "tg-always-bloq fica BLOQUEADO mesmo contendo STATUS: PRONTO antes"
assert_eq "2" "$(jq -r '.tarefas["tg-always-bloq"].correcoes' "$ORQ_G2/estado/plano-g2.json")" "tg-always-bloq esgotou 2 correcoes"

echo "test_leva: $PASS_COUNT passou, $FAIL_COUNT falhou"
[[ "$FAIL_COUNT" -eq 0 ]]
