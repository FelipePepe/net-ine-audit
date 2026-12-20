import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsv } from '../src/csv.ts';
import { csvEscape } from '../src/report.ts';

type Rows = string[][];

const FIXTURES = 'fixtures';

const readRows = (path: string): Rows => parseCsv(readFileSync(path, 'utf8'));
const writeRows = (path: string, rows: Rows): void => {
  writeFileSync(path, `${rows.map((row) => row.map(csvEscape).join(',')).join('\n')}\n`);
};
const pad2 = (n: number): string => String(n).padStart(2, '0');
const column = (header: string[], name: string): number => {
  const index = header.indexOf(name);
  if (index < 0) throw new Error(`missing column ${name}`);
  return index;
};

interface Municipality {
  pk: string;
  id: string;
  name: string;
}
interface Base {
  munis: Municipality[];
  cpsByMuni: Map<string, string[]>;
}

/** Reads the base TGTPROVIN/TGTMUNICI/TGTCODPOS fixtures: municipalities and the sorted postal codes of each. */
function loadBase(): Base {
  const [provinHeader = [], ...provinRows] = readRows(join(FIXTURES, 'TGTPROVIN.csv'));
  const provinceCode = new Map<string, string>();
  for (const r of provinRows) {
    provinceCode.set(r[column(provinHeader, 'PROVIN_PK')] ?? '', r[column(provinHeader, 'PROVIN_CD_ID_PROVINCIA')] ?? '');
  }
  const [municiHeader = [], ...municiRows] = readRows(join(FIXTURES, 'TGTMUNICI.csv'));
  const munis = municiRows.map((r) => ({
    pk: r[column(municiHeader, 'MUNICI_PK')] ?? '',
    id:
      (provinceCode.get(r[column(municiHeader, 'PROVIN_PK')] ?? '') ?? '') +
      (r[column(municiHeader, 'MUNICI_CD_ID_MUNICIPIO')] ?? ''),
    name: r[column(municiHeader, 'MUNICI_NO_NOMBRE')] ?? '',
  }));
  const [codposHeader = [], ...codposRows] = readRows(join(FIXTURES, 'TGTCODPOS.csv'));
  const sets = new Map<string, Set<string>>();
  for (const r of codposRows) {
    const id = (r[column(codposHeader, 'CODPOS_CD_PROVINCINE')] ?? '') + (r[column(codposHeader, 'CODPOS_CD_MUNICIINE')] ?? '');
    const set = sets.get(id) ?? new Set<string>();
    set.add(r[column(codposHeader, 'CODPOS_CD_CODPOSINE')] ?? '');
    sets.set(id, set);
  }
  const cpsByMuni = new Map<string, string[]>(
    [...sets].map(([id, set]): [string, string[]] => [id, [...set].sort()]),
  );
  return { munis, cpsByMuni };
}

interface Hierarchy {
  entcol: Rows;
  entsin: Rows;
  nucleo: Rows;
  /** `municipioId:codigoPostal` -> code of the ENTSIN that owns that postal code. */
  entsinCode: Map<string, string>;
}

const levelHeader = (prefix: string, parent: string): string[] => [
  `${prefix}_PK`,
  parent,
  `${prefix}_CD_ID_${prefix}_IN`,
  `${prefix}_NO_NOMBRE`,
  `${prefix}_NO_NOMBRE_VERNA`,
  `${prefix}_NO_UCREACION`,
  `${prefix}_FC_FCREACION`,
  `${prefix}_NO_UMODIFICACIO`,
  `${prefix}_FC_FMODIFICACIO`,
];
const levelRow = (pk: number, parentPk: string, code: string, name: string): string[] => [
  String(pk),
  parentPk,
  code,
  name,
  '',
  'CARTERA',
  '2009-01-19',
  '',
  '',
];

/** One ENTCOL (code 00) per municipality; one ENTSIN per postal code (codes 01..n) with one NUCLEO (code 01) each. */
function buildHierarchy(base: Base): Hierarchy {
  const entcol: Rows = [levelHeader('ENTCOL', 'MUNICI_PK')];
  const entsin: Rows = [levelHeader('ENTSIN', 'ENTCOL_PK')];
  const nucleo: Rows = [levelHeader('NUCLEO', 'ENTSIN_PK')];
  const entsinCode = new Map<string, string>();
  let entsinPk = 20000;
  base.munis.forEach((m, i) => {
    const entcolPk = 1001 + i;
    entcol.push(levelRow(entcolPk, m.pk, '00', m.name));
    (base.cpsByMuni.get(m.id) ?? []).forEach((cp, k) => {
      const code = pad2(k + 1);
      entsin.push(levelRow(entsinPk, String(entcolPk), code, `ZONA ${cp}`));
      nucleo.push(levelRow(entsinPk + 15000, String(entsinPk), '01', `NUCLEO ${cp}`));
      entsinCode.set(`${m.id}:${cp}`, code);
      entsinPk += 1;
    });
  });
  return { entcol, entsin, nucleo, entsinCode };
}

/** Renames ENTSINE to ENTSININE and fills the entity codes: ENTCOL 00, ENTSIN from the hierarchy (01 if unknown), NUCLEO 01. */
function transformCodpos(rows: Rows, entsinCode: Map<string, string>): Rows {
  const [header = [], ...body] = rows;
  const fixedHeader = header.map((h) => (h === 'CODPOS_CD_ENTSINE' ? 'CODPOS_CD_ENTSININE' : h));
  const prov = column(fixedHeader, 'CODPOS_CD_PROVINCINE');
  const muni = column(fixedHeader, 'CODPOS_CD_MUNICIINE');
  const cp = column(fixedHeader, 'CODPOS_CD_CODPOSINE');
  const entcol = column(fixedHeader, 'CODPOS_CD_ENTCOLINE');
  const entsin = column(fixedHeader, 'CODPOS_CD_ENTSININE');
  const nucleo = column(fixedHeader, 'CODPOS_CD_NUCLEOINE');
  const fixed = body.map((r) => {
    const out = [...r];
    out[entcol] = '00';
    out[entsin] = entsinCode.get(`${r[prov] ?? ''}${r[muni] ?? ''}:${r[cp] ?? ''}`) ?? '01';
    out[nucleo] = '01';
    return out;
  });
  return [fixedHeader, ...fixed];
}

/** Copies one Alcorcon (28007) row with a new PK and ENTSININE 99, a path the hierarchy does not have. */
function addMissingPathRow(rows: Rows): Rows {
  const [header = [], ...body] = rows;
  const prov = column(header, 'CODPOS_CD_PROVINCINE');
  const muni = column(header, 'CODPOS_CD_MUNICIINE');
  const source = body.find((r) => r[prov] === '28' && r[muni] === '007');
  if (source === undefined) throw new Error('no TGTCODPOS row for municipality 28007');
  const copy = [...source];
  copy[0] = String(Math.max(...body.map((r) => Number(r[0] ?? 0))) + 1);
  copy[column(header, 'CODPOS_CD_ENTSININE')] = '99';
  return [...rows, copy];
}

function main(): void {
  const hierarchy = buildHierarchy(loadBase());
  const codposPath = join(FIXTURES, 'TGTCODPOS.csv');
  const codpos = transformCodpos(readRows(codposPath), hierarchy.entsinCode);
  writeRows(codposPath, codpos);
  writeRows(join(FIXTURES, 'TGTENTCOL.csv'), hierarchy.entcol);
  writeRows(join(FIXTURES, 'TGTENTSIN.csv'), hierarchy.entsin);
  writeRows(join(FIXTURES, 'TGTNUCLEO.csv'), hierarchy.nucleo);

  const corrupt = join(FIXTURES, 'corrupt');
  for (const entry of readdirSync(corrupt, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const path = join(corrupt, entry.name, 'TGTCODPOS.csv');
    writeRows(path, transformCodpos(readRows(path), hierarchy.entsinCode));
  }

  // E13-E15 keep the full hierarchy plus one orphan row at their level; E16 adds a TGTCODPOS path with no hierarchy.
  const orphan = (level: 'E13' | 'E14' | 'E15'): string[] =>
    levelRow(999999, level === 'E13' ? '999999999' : '999998', '00', 'HUERFANA');
  for (const name of ['E13', 'E14', 'E15', 'E16']) {
    const dir = join(corrupt, name);
    mkdirSync(dir, { recursive: true });
    for (const table of ['TGTPROVIN', 'TGTMUNICI']) copyFileSync(join(FIXTURES, `${table}.csv`), join(dir, `${table}.csv`));
    writeRows(join(dir, 'TGTCODPOS.csv'), name === 'E16' ? addMissingPathRow(codpos) : codpos);
    writeRows(join(dir, 'TGTENTCOL.csv'), name === 'E13' ? [...hierarchy.entcol, orphan('E13')] : hierarchy.entcol);
    writeRows(join(dir, 'TGTENTSIN.csv'), name === 'E14' ? [...hierarchy.entsin, orphan('E14')] : hierarchy.entsin);
    writeRows(join(dir, 'TGTNUCLEO.csv'), name === 'E15' ? [...hierarchy.nucleo, orphan('E15')] : hierarchy.nucleo);
  }
}


main();
