#!/usr/bin/env bash
# Runs the probe on the INE zip and a folder holding the six TGT*.csv exports.
# Usage: ./run-probe.sh [--full] [--download[=MMYYYY]] [<caj_esp_YYYYMM.zip>] <csv-dir> [out-dir]
# --full      writes every example row instead of the first 200 per category.
# --download  fetches the INE zip first (edition MMYYYY, default 072026) into downloads/ with a progress bar,
#             reuses it on later runs, and starts the probe when the download has been verified. The zip
#             argument is then omitted. INE_BASE_URL overrides the INE folder URL (used to test offline).
# Stage lines and the progress bar go to stderr, so redirecting stdout keeps the report clean.
set -euo pipefail

BASE_URL="${INE_BASE_URL:-https://www.ine.es/prodyser/callejero/caj_esp}"
DEFAULT_EDITION=072026
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

usage() {
  echo "usage: $0 [--full] [--download[=MMYYYY]] [<caj_esp_YYYYMM.zip>] <csv-dir> [out-dir]" >&2
  exit 2
}

# SHA-256 of the editions whose checksum is documented in the README.
known_sha() {
  case "$1" in
    072026) echo "b2e4522a8870558f7300a44b4575ec32b45d2c19f60b8324dd5c951609a3cac6" ;;
    *) echo "" ;;
  esac
}

# Succeeds when the file is a zip and, for a known edition, its SHA-256 matches.
check_zip() {
  local edition="$1" file="$2" expected actual
  if [ "$(head -c 2 "$file")" != "PK" ]; then
    echo "error: $file is not a zip file" >&2
    return 1
  fi
  actual="$(sha256sum "$file" | cut -d' ' -f1)"
  expected="$(known_sha "$edition")"
  if [ -z "$expected" ]; then
    echo "SHA-256 $actual (edition $edition has no documented checksum: unverified)" >&2
  elif [ "$actual" != "$expected" ]; then
    echo "error: SHA-256 mismatch for $file" >&2
    echo "  expected $expected" >&2
    echo "  actual   $actual" >&2
    return 1
  else
    echo "SHA-256 verified ($actual)" >&2
  fi
}

# Downloads the edition to $2 through a .part file (resumable), checking it before it gets its final name.
download_zip() {
  local edition="$1" dest="$2" url part status
  url="$BASE_URL/caj_esp_$edition.zip"
  part="$dest.part"
  mkdir -p "$(dirname "$dest")"
  if [ -f "$dest" ]; then
    echo "[1/2] Found $dest, checking it" >&2
    if check_zip "$edition" "$dest"; then return 0; fi
    echo "      the stored file is not valid: downloading it again" >&2
    rm -f "$dest"
  fi
  echo "[1/2] Downloading $url" >&2
  status=0
  curl -fL --progress-bar -C - -o "$part" "$url" || status=$?
  if [ "$status" -eq 33 ]; then
    # The server could not resume the partial file: start over.
    rm -f "$part"
    status=0
    curl -fL --progress-bar -o "$part" "$url" || status=$?
  fi
  if [ "$status" -ne 0 ]; then
    echo "error: download failed (curl exit $status); a partial file is kept and the next run resumes it" >&2
    exit 2
  fi
  mv "$part" "$dest"
  if ! check_zip "$edition" "$dest"; then
    rm -f "$dest"
    exit 2
  fi
}

full=()
download=""
edition="$DEFAULT_EDITION"
args=()
for arg in "$@"; do
  case "$arg" in
    --full) full=(--full) ;;
    --download) download=1 ;;
    --download=*) download=1; edition="${arg#--download=}" ;;
    *) args+=("$arg") ;;
  esac
done
set -- "${args[@]+"${args[@]}"}"

if [ -n "$download" ]; then
  [[ "$edition" =~ ^(0[1-9]|1[0-2])[0-9]{4}$ ]] || { echo "error: edition must be MMYYYY, got '$edition'" >&2; exit 2; }
  if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then usage; fi
  zip="$script_dir/downloads/caj_esp_$edition.zip"
  dir_arg="$1"
  out_arg="${2:-out-probe}"
else
  if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then usage; fi
  zip="$(realpath "$1")"
  dir_arg="$2"
  out_arg="${3:-out-probe}"
  [ -f "$zip" ] || { echo "error: zip not found: $zip" >&2; exit 2; }
fi

dir="$(realpath "${dir_arg%/}")"
out="$(realpath -m "$out_arg")"

# Fail before a 50 MB download when the exports are missing.
for table in TGTPROVIN TGTMUNICI TGTCODPOS TGTENTCOL TGTENTSIN TGTNUCLEO; do
  [ -f "$dir/$table.csv" ] || { echo "error: missing $dir/$table.csv" >&2; exit 2; }
done

if [ -n "$download" ]; then
  download_zip "$edition" "$zip"
  echo "[2/2] Running the probe" >&2
fi

cd "$script_dir"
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
