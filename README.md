# net-ine-audit

Compares the INE callejero zip (source of truth) with CSV exports of Oracle reference tables at province, municipality and postal-code level. Read-only: no network at runtime, no database connection, no runtime dependencies.

## Data

The INE callejero zip (~50 MB) is official public data and is intentionally not stored in this repository. Download the edition you want to audit:

- 2026-07 edition: <https://www.ine.es/prodyser/callejero/caj_esp/caj_esp_072026.zip>
  - 49,804,674 bytes · SHA-256 `b2e4522a8870558f7300a44b4575ec32b45d2c19f60b8324dd5c951609a3cac6`

Other editions use a similar `caj_esp_<MMYYYY>.zip` URL pattern, but INE does not guarantee that all of them stay available at predictable URLs; check the official callejero page for what is published.

## Input format

- Separator is detected in the header: comma, semicolon or tab.
- RFC 4180 quoting, including doubled quotes and newlines inside fields.
- UTF-8 is expected; otherwise the file is read as Windows-1252 and a warning is reported.
- Digit-only codes shorter than their width (2 for province, 3 for municipality, 5 for postal code) are zero-padded and the count is reported as a warning.
- A missing required column aborts the run, listing the missing columns and the headers found.

## Usage

```sh
pnpm install
pnpm start -- --zip caj_esp_072026.zip --provin provin.csv --munici munici.csv --codpos codpos.csv --out out
pnpm start -- --zip caj_esp_072026.zip --ine-only
```

Exit codes: 0 no findings, 1 findings, 2 input error. The tool writes one CSV per check with findings plus `summary.json` under `--out` (default `out`).

## Security

- Keep your CSV exports outside version control.
- Report cells that start with `=`, `+`, `-`, `@`, tab or CR are prefixed with a single quote so spreadsheets do not run them as formulas.
