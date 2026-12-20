import { parseCsv } from './csv.ts';
import type { Hierarchy, NetCodPos, NetMunicipio, NetSnapshot, NetSubRow } from './types.ts';

type Row = Record<string, string>;
type PadStats = { padded: number };

export interface NetResult {
  snapshot: NetSnapshot;
  warnings: string[];
}

/** Columns the audit needs from each exported table; all other columns are ignored. */
export const REQUIRED = {
  TGTPROVIN: ['PROVIN_PK', 'PROVIN_CD_ID_PROVINCIA'],
  TGTMUNICI: ['MUNICI_PK', 'PROVIN_PK', 'MUNICI_CD_ID_MUNICIPIO', 'MUNICI_NO_NOMBRE'],
  TGTCODPOS: ['CODPOS_CD_PROVINCINE', 'CODPOS_CD_MUNICIINE', 'CODPOS_CD_CODPOSINE'],
  /** Sub-municipal levels: own PK, FK to the parent level, own code (documented .net DDL and 2026-12-18 captures). */
  TGTENTCOL: ['ENTCOL_PK', 'MUNICI_PK', 'ENTCOL_CD_ID_ENTCOL_IN'],
  TGTENTSIN: ['ENTSIN_PK', 'ENTCOL_PK', 'ENTSIN_CD_ID_ENTSIN_IN'],
  TGTNUCLEO: ['NUCLEO_PK', 'ENTSIN_PK', 'NUCLEO_CD_ID_NUCLEO_IN'],
} as const;

/** Required in TGTCODPOS only when the sub-municipal tables are supplied. */
export const CODPOS_SUB = ['CODPOS_CD_ENTCOLINE', 'CODPOS_CD_ENTSININE', 'CODPOS_CD_NUCLEOINE'] as const;

const cell = (row: Row, column: string): string => (row[column] ?? '').trim();

function readTable(table: string, rows: string[][], required: readonly string[]): Row[] {
  const headers = (rows[0] ?? []).map((h) => h.trim().toUpperCase());
  const missing = required.filter((column) => !headers.includes(column));
  if (missing.length > 0) {
    throw new Error(`${table}: missing column(s) ${missing.join(', ')}; headers found: ${headers.join(', ')}`);
  }
  return rows.slice(1).map((cells) => {
    const row: Row = {};
    headers.forEach((header, i) => {
      row[header] = cells[i] ?? '';
    });
    return row;
  });
}

function padCode(value: string, width: number, stats: PadStats): string {
  if (/^\d+$/.test(value) && value.length < width) {
    stats.padded += 1;
    return value.padStart(width, '0');
  }
  return value;
}

/** Reads one optional sub-municipal table; returns [] when its text is empty (table not supplied). */
function readSubTable(table: 'TGTENTCOL' | 'TGTENTSIN' | 'TGTNUCLEO', text: string, stats: PadStats): NetSubRow[] {
  if (text.trim() === '') return [];
  const required = REQUIRED[table];
  return readTable(table, parseCsv(text), required).map((row) => ({
    pk: cell(row, required[0]),
    parentPk: cell(row, required[1]),
    code: padCode(cell(row, required[2]), 2, stats),
    name: cell(row, required[0].replace('_PK', '_NO_NOMBRE')),
  }));
}

/**
 * Walks every level up its PK chain to a municipality and keys it by code path (name as value).
 * Broken chains are skipped: E13-E15 already report them.
 */
function buildHierarchy(
  municipioIdByPk: Map<string, string>,
  entcols: NetSubRow[],
  entsins: NetSubRow[],
  nucleos: NetSubRow[],
): Hierarchy {
  const hierarchy: Hierarchy = { entcols: new Map(), entsins: new Map(), nucleos: new Map() };
  const entcolByPk = new Map(entcols.map((r) => [r.pk, r] as const));
  const entsinByPk = new Map(entsins.map((r) => [r.pk, r] as const));
  const entcolPath = (entcol: NetSubRow): string | undefined => {
    const municipioId = municipioIdByPk.get(entcol.parentPk);
    return municipioId === undefined ? undefined : `${municipioId}/${entcol.code}`;
  };
  for (const entcol of entcols) {
    const path = entcolPath(entcol);
    if (path !== undefined) hierarchy.entcols.set(path, entcol.name);
  }
  for (const entsin of entsins) {
    const entcol = entcolByPk.get(entsin.parentPk);
    const parent = entcol === undefined ? undefined : entcolPath(entcol);
    if (parent !== undefined) hierarchy.entsins.set(`${parent}/${entsin.code}`, entsin.name);
  }
  for (const nucleo of nucleos) {
    const entsin = entsinByPk.get(nucleo.parentPk);
    const entcol = entsin === undefined ? undefined : entcolByPk.get(entsin.parentPk);
    const parent = entcol === undefined ? undefined : entcolPath(entcol);
    if (entsin !== undefined && parent !== undefined) hierarchy.nucleos.set(`${parent}/${entsin.code}/${nucleo.code}`, nucleo.name);
  }
  return hierarchy;
}

export function buildNetSnapshot(
  provinText: string,
  municiText: string,
  codposText: string,
  entcolText = '',
  entsinText = '',
  nucleoText = '',
): NetResult {
  const stats: PadStats = { padded: 0 };
  const subSupplied = [entcolText, entsinText, nucleoText].some((text) => text.trim() !== '');
  const municipioIdByPk = new Map<string, string>();
  const provByPk = new Map<string, string>();
  for (const r of readTable('TGTPROVIN', parseCsv(provinText), REQUIRED.TGTPROVIN)) {
    provByPk.set(cell(r, 'PROVIN_PK'), padCode(cell(r, 'PROVIN_CD_ID_PROVINCIA'), 2, stats));
  }
  const provincias = [...provByPk.values()];
  const municipios: NetMunicipio[] = [];
  const municipiosSinProvincia: NetMunicipio[] = [];
  const municiPks: string[] = [];
  for (const r of readTable('TGTMUNICI', parseCsv(municiText), REQUIRED.TGTMUNICI)) {
    const pk = cell(r, 'PROVIN_PK');
    const municipioCod = padCode(cell(r, 'MUNICI_CD_ID_MUNICIPIO'), 3, stats);
    const nombre = cell(r, 'MUNICI_NO_NOMBRE');
    const provinciaCod = provByPk.get(pk);
    if (provinciaCod === undefined) {
      municipiosSinProvincia.push({ provinciaCod: pk, municipioCod, municipioId: `${pk}/${municipioCod}`, nombre });
    } else {
      municipios.push({ provinciaCod, municipioCod, municipioId: provinciaCod + municipioCod, nombre });
      municipioIdByPk.set(cell(r, 'MUNICI_PK'), provinciaCod + municipioCod);
    }
    municiPks.push(cell(r, 'MUNICI_PK'));
  }
  const codPos: NetCodPos[] = [];
  const codposRequired = subSupplied ? [...REQUIRED.TGTCODPOS, ...CODPOS_SUB] : REQUIRED.TGTCODPOS;
  for (const r of readTable('TGTCODPOS', parseCsv(codposText), codposRequired)) {
    const provinciaCod = padCode(cell(r, 'CODPOS_CD_PROVINCINE'), 2, stats);
    const municipioCod = padCode(cell(r, 'CODPOS_CD_MUNICIINE'), 3, stats);
    const codigoPostal = padCode(cell(r, 'CODPOS_CD_CODPOSINE').slice(0, 5), 5, stats);
    const subCode = (column: string): string => (subSupplied ? padCode(cell(r, column), 2, stats) : '');
    codPos.push({
      provinciaCod,
      municipioCod,
      municipioId: provinciaCod + municipioCod,
      codigoPostal,
      entcolCod: subCode('CODPOS_CD_ENTCOLINE'),
      entsinCod: subCode('CODPOS_CD_ENTSININE'),
      nucleoCod: subCode('CODPOS_CD_NUCLEOINE'),
    });
  }
  const entcols = readSubTable('TGTENTCOL', entcolText, stats);
  const entsins = readSubTable('TGTENTSIN', entsinText, stats);
  const nucleos = readSubTable('TGTNUCLEO', nucleoText, stats);
  const warnings: string[] = [];
  if (stats.padded > 0) {
    warnings.push(`${stats.padded} code value(s) were zero-padded (digit-only and shorter than the expected width)`);
  }
  const snapshot: NetSnapshot = {
    provincias,
    municipios,
    codPos,
    municipiosSinProvincia,
    municiPks,
    entcols,
    entsins,
    nucleos,
    hierarchy: subSupplied ? buildHierarchy(municipioIdByPk, entcols, entsins, nucleos) : null,
  };
  return { snapshot, warnings };
}
