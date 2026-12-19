import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import { runChecks } from "./checks.ts";
import { decodeCsv } from "./csv.ts";
import { buildReference } from "./ine.ts";
import { buildNetSnapshot } from "./net.ts";
import { formatSummary, writeReport } from "./report.ts";
import type { Summary } from "./report.ts";

export interface Options {
  zip: string;
  provin: string;
  munici: string;
  codpos: string;
  out: string;
  ineOnly: boolean;
}

export function parseOptions(argv: string[]): Options {
  const args = argv[0] === "--" ? argv.slice(1) : argv;
  const { values } = parseArgs({
    args,
    options: {
      zip: { type: "string" },
      provin: { type: "string" },
      munici: { type: "string" },
      codpos: { type: "string" },
      out: { type: "string", default: "out" },
      "ine-only": { type: "boolean", default: false },
    },
  });
  const ineOnly = values["ine-only"] === true;
  if (values.zip === undefined) throw new Error("missing --zip <caj_esp zip>");
  if (
    !ineOnly &&
    (values.provin === undefined ||
      values.munici === undefined ||
      values.codpos === undefined)
  ) {
    throw new Error(
      "missing --provin, --munici or --codpos (or pass --ine-only)",
    );
  }
  return {
    zip: values.zip,
    provin: values.provin ?? "",
    munici: values.munici ?? "",
    codpos: values.codpos ?? "",
    out: values.out ?? "out",
    ineOnly,
  };
}

/** Exit codes: 0 no findings, 1 findings, 2 input error. */
export function run(argv: string[]): number {
  try {
    const opts = parseOptions(argv);
    const zipBuffer = readFileSync(opts.zip);
    const ref = buildReference(zipBuffer);
    const summary: Summary = {
      zipFile: basename(opts.zip),
      zipSha256: createHash("sha256").update(zipBuffer).digest("hex"),
      edition: /caj_esp_(\d{6})/.exec(basename(opts.zip))?.[1] ?? "unknown",
      ine: {
        pairs: ref.pairs.length,
        municipalities: new Set(ref.pairs.map((p) => p.municipioId)).size,
        rejected: ref.rejected,
      },
      net: null,
      warnings: [],
      findings: {},
    };
    if (opts.ineOnly) {
      console.log(formatSummary(summary));
      return 0;
    }
    const warnings: string[] = [];
    const texts = [opts.provin, opts.munici, opts.codpos].map((file) => {
      const decoded = decodeCsv(readFileSync(file));
      if (decoded.warning !== undefined)
        warnings.push(`${basename(file)}: ${decoded.warning}`);
      return decoded.text;
    });
    const [provinText = "", municiText = "", codposText = ""] = texts;
    const built = buildNetSnapshot(provinText, municiText, codposText);
    const findings = runChecks(ref, built.snapshot);
    summary.net = {
      provincias: built.snapshot.provincias.length,
      municipios: built.snapshot.municipios.length,
      codPos: built.snapshot.codPos.length,
    };
    summary.warnings = [...warnings, ...built.warnings];
    for (const f of findings)
      summary.findings[f.check] = (summary.findings[f.check] ?? 0) + 1;
    writeReport(opts.out, findings, summary);
    console.log(formatSummary(summary));
    return findings.length > 0 ? 1 : 0;
  } catch (error) {
    console.error(
      `error: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 2;
  }
}

process.exitCode = run(process.argv.slice(2));
