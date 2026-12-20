# net-ine-audit

Compares the INE callejero zip (source of truth) with CSV exports of the `.net` Oracle reference tables TGTPROVIN, TGTMUNICI and TGTCODPOS, and audits the sub-municipal hierarchy TGTENTCOL → TGTENTSIN → TGTNUCLEO for foreign-key integrity. Read-only: no network, no Oracle connection, no runtime dependencies.

## Data

The INE callejero zip (~50 MB) is official public data and is intentionally not stored in this repository. Download the edition you want to audit (or let `./run-probe.sh --download` fetch it, see below):

- 2026-07 edition: <https://www.ine.es/prodyser/callejero/caj_esp/caj_esp_072026.zip>
  - 49,804,674 bytes · SHA-256 `b2e4522a8870558f7300a44b4575ec32b45d2c19f60b8324dd5c951609a3cac6`

Other editions use a similar `caj_esp_<MMYYYY>.zip` URL pattern, but INE does not guarantee that all of them stay available at predictable URLs; check the official callejero page for what is published.

## Export the tables

In SQL Developer run each statement and export the result as CSV with header:

```sql
select * from tgtprovin;
select * from tgtmunici;
select * from tgtcodpos;
-- optional sub-municipal hierarchy (checks E13-E15):
select * from tgtentcol;
select * from tgtentsin;
select * from tgtnucleo;
```

## Usage

```sh
pnpm start -- --zip caj_esp_072026.zip --provin provin.csv --munici munici.csv --codpos codpos.csv --out out
pnpm start -- --zip caj_esp_072026.zip --ine-only
# with the sub-municipal levels (all three flags are required together):
pnpm start -- --zip caj_esp_072026.zip --provin provin.csv --munici munici.csv --codpos codpos.csv \
  --entcol entcol.csv --entsin entsin.csv --nucleo nucleo.csv --out out
```

Exit codes: 0 no findings, 1 findings, 2 input error. The tool writes one CSV per check with findings plus `summary.json` under `--out` (default `out`).

## Checks

- E01-E12 compare the `.net` exports against the INE callejero (provinces, municipalities, postal codes and their pairs).
- E13-E15 audit the sub-municipal hierarchy inside `.net` only: TGTENTCOL.MUNICI_PK → TGTMUNICI, TGTENTSIN.ENTCOL_PK → TGTENTCOL, TGTNUCLEO.ENTSIN_PK → TGTENTSIN. They need no INE data; the three CSV flags are optional and must be passed together.
- E16 audits TGTCODPOS against that hierarchy: each distinct `PROVINCINE`+`MUNICIINE`+`ENTCOLINE`+`ENTSININE`+`NUCLEOINE` path must exist as a TGTMUNICI → TGTENTCOL → TGTENTSIN → TGTNUCLEO chain (codes only identify a row within its parent). It runs only when the three sub-municipal CSVs are supplied; those exports must then include the `*_CD_ID_*_IN` code column of each table, and TGTCODPOS its `ENTCOLINE`, `ENTSININE` and `NUCLEOINE` columns. Empty codes and `99` are reported like any other missing path.
- Matching the sub-municipal levels against the INE callejero (UP/SECC files) is deliberately **not** implemented yet: the code mapping between `.net` entity codes and INE codes is unverified and needs Oracle probes first.

## Probe the code mapping

`pnpm probe` is an exploratory comparison of the INE entity structure (UP and TRAM) with the six TGT tables. It exists to test the unverified mapping, not to audit: it never fails because of what it finds (exit 0, 2 only on an input error).

```sh
pnpm probe -- --zip caj_esp_072026.zip --provin provin.csv --munici munici.csv --codpos codpos.csv \
  --entcol entcol.csv --entsin entsin.csv --nucleo nucleo.csv --out out-probe
```

Shortcut: `./run-probe.sh [--full] [--download[=MMYYYY]] [<zip>] <csv-dir> [out-dir]` expects `TGTPROVIN.csv`, `TGTMUNICI.csv`, `TGTCODPOS.csv`, `TGTENTCOL.csv`, `TGTENTSIN.csv` and `TGTNUCLEO.csv` in `<csv-dir>` (default out-dir `out-probe`).

With `--download` the script fetches the INE zip first (edition `MMYYYY`, default `072026`) into `downloads/` (git-ignored), shows a progress bar, verifies it and starts the probe right after; the zip argument is then omitted:

```sh
./run-probe.sh --download csv-dir                # edition 072026
./run-probe.sh --download=012026 --full csv-dir out-probe
```

- The file is written as `.part` and renamed only when the download ends, so an interrupted run resumes where it stopped.
- A zip already in `downloads/` is checked and reused. The SHA-256 is verified for the edition documented above; for other editions it is printed as unverified.
- Stage lines and the progress bar go to stderr, so `./run-probe.sh --download csv-dir > report.txt` keeps the report clean.
- `INE_BASE_URL` overrides the INE folder URL (for example a local mirror). Needs `curl` and `sha256sum`; this is the only part of the project that uses the network.

### Windows

`run-probe.ps1` does the same in PowerShell (Windows PowerShell 5.1 or PowerShell 7). It needs Node 20+, pnpm and `curl.exe` (shipped with Windows 10 1803+ and Windows 11). PowerShell blocks unsigned scripts by default, so run it with a one-off execution-policy bypass:

```powershell
powershell -ExecutionPolicy Bypass -File .\run-probe.ps1 -Download -CsvDir C:\exports
powershell -ExecutionPolicy Bypass -File .\run-probe.ps1 -Zip caj_esp_072026.zip -CsvDir C:\exports -OutDir out-probe -Full
```

| Parameter | Meaning |
|---|---|
| `-Zip <file>` | Use a zip you already have (instead of `-Download`). |
| `-Download` | Fetch the zip into `downloads\` with a progress bar, verify it and start the probe. |
| `-Edition MMYYYY` | Edition to download with `-Download` (default `072026`). |
| `-CsvDir <dir>` | Folder with the six `TGT*.csv` exports (required). |
| `-OutDir <dir>` | Output folder (default `out-probe`). |
| `-Full` | Keep every example row instead of the first 200 per category. |

Download, cache, resume, checksum and `INE_BASE_URL` behave as in `run-probe.sh`; stage lines and the progress bar do not go to stdout, so `> report.txt` keeps the report clean.

All six tables are required. The hypothesis under test is that the INE 5-digit entity code `ab cd e` is `.net` ENTCOL code + ENTSIN code + a check digit. The report has four blocks:

1. Colectivas: INE `municipality/ab` against `.net` `municipality/ENTCOL`.
2. Singulares: INE `municipality/ab/cd` against `.net` `municipality/ENTCOL/ENTSIN`, plus name agreement when the exports have the `*_NO_NOMBRE` column (INE names are truncated to 25 characters, so a prefix match counts).
3. TGTCODPOS rows: empty or non-numeric codes, `99` codes, entities not in the INE, postal codes the INE does not have in that entity, matched rows.
4. A crosstab of the `.net` NUCLEO (`00`, `01`, other) against the INE núcleo classes that carry the same postal code (`00` entity row, `01-98`, `99` diseminado).

The console shows counts and at most 5 examples per category. `probe.json` and `probe-examples.csv` in `--out` hold up to 200 examples per category; pass `--full` to keep every row (the files can then reach several MB). Review them before sharing, because they contain `.net` codes.

## Input format

- Separator is detected in the header: comma, semicolon or tab.
- RFC 4180 quoting, including doubled quotes, CRLF and newlines inside fields.
- UTF-8 is expected; otherwise the file is read as Windows-1252 and a warning is reported.
- Digit-only codes shorter than their width (2 for province, 3 for municipality, 5 for postal code) are zero-padded and the count is reported as a warning.
- The postal code is the first 5 characters of `CODPOS_CD_CODPOSINE`.
- A missing required column aborts the run, listing the missing columns and the headers found.

## Security

- The CSV files and the reports are internal data: keep them outside the repository (`.gitignore` excludes `*.csv` and `out/`).
- Report cells that start with `=`, `+`, `-`, `@`, tab or CR are prefixed with a single quote so spreadsheets do not run them as formulas.
- The repository has no remote; nothing is pushed anywhere. A sanitized public copy (script + tests only) lives at <https://github.com/FelipePepe/net-ine-audit>.
