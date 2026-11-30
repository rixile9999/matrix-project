#!/usr/bin/env bash
set -euo pipefail
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if [[ $# -eq 0 ]]; then
  set -- "$here/p001.example.scala"
fi
sources=()
for source in "$@"; do
  if [[ "$source" != *.scala || ! -f "$source" ]]; then
    echo "Expected an existing .scala file / .scala 파일을 지정하세요: $source" >&2
    exit 2
  fi
  sources+=("$(cd -- "$(dirname -- "$source")" && pwd)/$(basename -- "$source")")
done
exec scala --power compile "$here/project.scala" "${sources[@]}" --server=false
