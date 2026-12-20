#!/usr/bin/env bash
# net-ine-audit — test runner.
#
# Usage:
#   ./run-tests.sh          # unit tests + corruption matrix
#   ./run-tests.sh unit     # only the node:test unit suite
#   ./run-tests.sh matrix   # only the fixtures/corrupt verification matrix
#
# Exit codes: 0 everything passed, 1 any failure, 2 usage error.
set -uo pipefail

cd "$(dirname "$0")" || exit 2

MODE="${1:-all}"
case "$MODE" in
  all | unit | matrix) ;;
  *)
    echo "usage: $0 [all|unit|matrix]" >&2
    exit 2
    ;;
esac

RC=0

if [ "$MODE" = "all" ] || [ "$MODE" = "unit" ]; then
  echo "── unit tests (tsx --test test/*.test.ts) ──"
  if pnpm test; then
    echo "PASS: unit"
  else
    echo "FAIL: unit"
    RC=1
  fi
fi

if [ "$MODE" = "all" ] || [ "$MODE" = "matrix" ]; then
  echo "── corruption matrix (fixtures/corrupt/manifest.json) ──"
  if python3 - <<'PY'
import json, os, shutil, subprocess, sys, tempfile

with open('fixtures/corrupt/manifest.json') as fh:
    manifest = json.load(fh)

failures = []
for name, entry in manifest.items():
    d = os.path.join('fixtures', 'corrupt', name)
    cmd = [
        'pnpm', '--silent', 'start', '--',
        '--zip', 'fixtures/caj_esp_SINTETICO.zip',
        '--provin', f'{d}/TGTPROVIN.csv',
        '--munici', f'{d}/TGTMUNICI.csv',
        '--codpos', f'{d}/TGTCODPOS.csv',
    ]
    # Sub-municipal tables exist only in the E13-E15 variants; the CLI requires
    # the three flags together, so they are passed as a unit.
    if os.path.exists(f'{d}/TGTENTCOL.csv'):
        cmd += [
            '--entcol', f'{d}/TGTENTCOL.csv',
            '--entsin', f'{d}/TGTENTSIN.csv',
            '--nucleo', f'{d}/TGTNUCLEO.csv',
        ]
    out = tempfile.mkdtemp(prefix='net-ine-audit-')
    cmd += ['--out', out]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    findings = {}
    summary = os.path.join(out, 'summary.json')
    if os.path.exists(summary):
        with open(summary) as fh:
            findings = json.load(fh).get('findings', {})
    shutil.rmtree(out, ignore_errors=True)

    expected, expected_exit = entry['expected'], entry['exit']
    ok = findings == expected and proc.returncode == expected_exit
    print(f"{name}: exit={proc.returncode} (expected {expected_exit}) findings={findings or '{}'} -> {'OK' if ok else 'MISMATCH'}")
    if not ok:
        failures.append(name)
        tail = proc.stderr.strip().splitlines()
        if tail:
            print(f"  stderr: {tail[-1]}", file=sys.stderr)

if failures:
    print(f"MISMATCH in: {', '.join(failures)}", file=sys.stderr)
    sys.exit(1)
print('matrix: all entries OK')
PY
  then
    echo "PASS: matrix"
  else
    echo "FAIL: matrix"
    RC=1
  fi
fi

if [ "$RC" -eq 0 ]; then
  echo "ALL TESTS PASSED"
else
  echo "TESTS FAILED" >&2
fi
exit "$RC"
