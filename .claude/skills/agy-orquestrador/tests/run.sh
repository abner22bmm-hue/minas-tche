#!/usr/bin/env bash
set -euo pipefail

uso() {
  cat <<'EOF'
Uso:
  run.sh             Executa todos os test_*.sh no diretório de testes
  run.sh -h | --help Mostra esta ajuda
EOF
}

if [[ $# -gt 0 ]]; then
  case "$1" in
    -h|--help)
      uso
      exit 0
      ;;
    *)
      echo "Erro de uso: argumento desconhecido: $1" >&2
      uso >&2
      exit 64
      ;;
  esac
fi

tests_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
log_dir="${TMPDIR:-/tmp}/orq-tests"
mkdir -p "$log_dir"

shopt -s nullglob
test_files=("$tests_dir"/test_*.sh)
shopt -u nullglob

if [[ ${#test_files[@]} -eq 0 ]]; then
  echo "Nenhum arquivo test_*.sh encontrado em $tests_dir" >&2
  exit 1
fi

total=0
passed=0
failed=0

for test_file in "${test_files[@]}"; do
  total=$((total + 1))
  file_name="$(basename "$test_file")"
  base_name="${file_name%.sh}"
  log_file="$log_dir/$base_name.log"

  if bash "$test_file" >"$log_file" 2>&1; then
    passed=$((passed + 1))
    echo "$file_name ok"
  else
    failed=$((failed + 1))
    echo "$file_name FALHOU log=$log_file"
  fi
done

echo "Total: $passed/$total ok ($failed falharam)"

if [[ $failed -ne 0 ]]; then
  exit 1
fi
