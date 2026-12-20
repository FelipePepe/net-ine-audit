import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseOptions } from './options.ts';
import { decodeCsv } from './csv.ts';
import { parseIneSub } from './ine-sub.ts';
import { buildNetSnapshot } from './net.ts';
import { buildProbe, formatProbe, writeProbe } from './probe.ts';
import { extractByName, readZipEntries } from './zip.ts';

/** Exit codes: 0 report produced (findings never change it), 2 input error. */
export function runProbe(argv: string[]): number {
  try {
    const opts = parseOptions(argv);
    if (opts.ineOnly || opts.entcol === '' || opts.entsin === '' || opts.nucleo === '') {
      throw new Error('the probe needs all six tables: --provin --munici --codpos --entcol --entsin --nucleo');
    }
    const zipBuffer = readFileSync(opts.zip);
    const entries = readZipEntries(zipBuffer);
    const ine = parseIneSub(extractByName(zipBuffer, entries, /(^|\/)UP/), extractByName(zipBuffer, entries, /(^|\/)TRAM/));
    const [provin = '', munici = '', codpos = '', entcol = '', entsin = '', nucleo = ''] = [
      opts.provin,
      opts.munici,
      opts.codpos,
      opts.entcol,
      opts.entsin,
      opts.nucleo,
    ].map((file) => decodeCsv(readFileSync(file)).text);
    const { snapshot } = buildNetSnapshot(provin, munici, codpos, entcol, entsin, nucleo);
    const result = buildProbe(ine, snapshot, opts.full ? Number.POSITIVE_INFINITY : undefined);
    const edition = /caj_esp_(\d{6})/.exec(basename(opts.zip))?.[1] ?? 'unknown';
    console.log(formatProbe(result, edition));
    const written = writeProbe(opts.out, result);
    console.log(`\nFiles for review before sharing: ${written.join(', ')}`);
    return 0;
  } catch (error) {
    console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}

process.exitCode = runProbe(process.argv.slice(2));
