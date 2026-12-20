#!/usr/bin/env bash
# Runs the probe on the INE zip and a folder holding the six TGT*.csv exports.
# Usage: ./run-probe.sh [--full] <caj_esp_YYYYMM.zip> <csv-dir> [out-dir]
# --full writes every example row instead of the first 200 per category.
set -euo pipefail

full=()
args=()
for arg in "$@"; do
  if [ "$arg" = "--full" ]; then full=(--full); else args+=("$arg"); fi
done
set -- "${args[@]+"${args[@]}"}"

if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
  echo "usage: $0 [--full] <caj_esp_YYYYMM.zip> <csv-dir> [out-dir]" >&2
  exit 2
fi

zip="$(realpath "$1")"
dir="$(realpath "${2%/}")"
out="$(realpath -m "${3:-out-probe}")"

[ -f "$zip" ] || { echo "error: zip not found: $zip" >&2; exit 2; }
for table in TGTPROVIN TGTMUNICI TGTCODPOS TGTENTCOL TGTENTSIN TGTNUCLEO; do
  [ -f "$dir/$table.csv" ] || { echo "error: missing $dir/$table.csv" >&2; exit 2; }
done

cd "$(dirname "$0")"
exec pnpm --silent probe -- \
  --zip "$zip" \
  --provin "$dir/TGTPROVIN.csv" \
  --munici "$dir/TGTMUNICI.csv" \
  --codpos "$dir/TGTCODPOS.csv" \
  --entcol "$dir/TGTENTCOL.csv" \
  --entsin "$dir/TGTENTSIN.csv" \
  --nucleo "$dir/TGTNUCLEO.csv" \
  --out "$out" \
  "${full[@]+"${full[@]}"}"
