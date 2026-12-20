import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Finding } from './types.ts';

export interface Summary {
  zipFile: string;
  zipSha256: string;
  edition: string;
  ine: { pairs: number; municipalities: number; rejected: number };
  net: {
    provincias: number;
    municipios: number;
    codPos: number;
    entcols?: number;
    entsins?: number;
    nucleos?: number;
  } | null;
  warnings: string[];
  findings: Record<string, number>;
}

export function csvEscape(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(findings: Finding[]): string {
  const lines = ['check,key,detail', ...findings.map((f) => [f.check, f.key, f.detail].map(csvEscape).join(','))];
  return `${lines.join('\n')}\n`;
}

/** Writes one CSV per check with findings plus summary.json; returns the paths written. */
export function writeReport(outDir: string, findings: Finding[], summary: Summary): string[] {
  mkdirSync(outDir, { recursive: true });
  const written: string[] = [];
  const checks = [...new Set(findings.map((f) => f.check))].sort();
  for (const check of checks) {
    const file = join(outDir, `${check}.csv`);
    writeFileSync(file, toCsv(findings.filter((f) => f.check === check)));
    written.push(file);
  }
  const summaryFile = join(outDir, 'summary.json');
  writeFileSync(summaryFile, `${JSON.stringify(summary, null, 2)}\n`);
  written.push(summaryFile);
  return written;
}

export function formatSummary(summary: Summary): string {
  const lines = [
    `INE edition ${summary.edition} (sha256 ${summary.zipSha256})`,
    `INE: ${summary.ine.pairs} pairs, ${summary.ine.municipalities} municipalities, ${summary.ine.rejected} TRAM row(s) excluded`,
  ];
  if (summary.net !== null) {
    const sub =
      summary.net.entcols !== undefined
        ? `, ${summary.net.entcols} entidades colectivas, ${summary.net.entsins} entidades singulares, ${summary.net.nucleos} núcleos`
        : '';
    lines.push(
      `.net: ${summary.net.provincias} provinces, ${summary.net.municipios} municipalities, ${summary.net.codPos} postal-code rows${sub}`,
    );
  }
  for (const warning of summary.warnings) lines.push(`WARNING: ${warning}`);
  for (const [check, n] of Object.entries(summary.findings)) lines.push(`${check}: ${n} finding(s)`);
  return lines.join('\n');
}
