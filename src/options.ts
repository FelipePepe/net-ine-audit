import { parseArgs } from 'node:util';

export interface Options {
  zip: string;
  provin: string;
  munici: string;
  codpos: string;
  entcol: string;
  entsin: string;
  nucleo: string;
  out: string;
  ineOnly: boolean;
  /** Probe only: write every example row instead of the first 200 per category. */
  full: boolean;
}

export function parseOptions(argv: string[]): Options {
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  const { values } = parseArgs({
    args,
    options: {
      zip: { type: 'string' },
      provin: { type: 'string' },
      munici: { type: 'string' },
      codpos: { type: 'string' },
      entcol: { type: 'string' },
      entsin: { type: 'string' },
      nucleo: { type: 'string' },
      out: { type: 'string', default: 'out' },
      'ine-only': { type: 'boolean', default: false },
      full: { type: 'boolean', default: false },
    },
  });
  const ineOnly = values['ine-only'] === true;
  if (values.zip === undefined) throw new Error('missing --zip <caj_esp zip>');
  if (!ineOnly && (values.provin === undefined || values.munici === undefined || values.codpos === undefined)) {
    throw new Error('missing --provin, --munici or --codpos (or pass --ine-only)');
  }
  const subTables = [
    ['entcol', values.entcol],
    ['entsin', values.entsin],
    ['nucleo', values.nucleo],
  ] as const;
  const supplied = subTables.filter(([, value]) => value !== undefined);
  if (supplied.length > 0 && supplied.length < subTables.length) {
    throw new Error(`--entcol, --entsin and --nucleo must be passed together (supplied: ${supplied.map(([name]) => name).join(', ')})`);
  }
  return {
    zip: values.zip,
    provin: values.provin ?? '',
    munici: values.munici ?? '',
    codpos: values.codpos ?? '',
    entcol: values.entcol ?? '',
    entsin: values.entsin ?? '',
    nucleo: values.nucleo ?? '',
    out: values.out ?? 'out',
    ineOnly,
    full: values.full === true,
  };
}
