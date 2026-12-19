import { parseCsv } from "./csv.ts";
import type { NetCodPos, NetMunicipio, NetSnapshot } from "./types.ts";

type Row = Record<string, string>;
type PadStats = { padded: number };

export interface NetResult {
  snapshot: NetSnapshot;
  warnings: string[];
}

/** Columns the audit needs from each exported table; all other columns are ignored. */
export const REQUIRED = {
  TGTPROVIN: ["PROVIN_PK", "PROVIN_CD_ID_PROVINCIA"],
  TGTMUNICI: [
    "MUNICI_PK",
    "PROVIN_PK",
    "MUNICI_CD_ID_MUNICIPIO",
    "MUNICI_NO_NOMBRE",
  ],
  TGTCODPOS: [
    "CODPOS_CD_PROVINCINE",
    "CODPOS_CD_MUNICIINE",
    "CODPOS_CD_CODPOSINE",
  ],
} as const;

const cell = (row: Row, column: string): string => (row[column] ?? "").trim();

function readTable(
  table: string,
  rows: string[][],
  required: readonly string[],
): Row[] {
  const headers = (rows[0] ?? []).map((h) => h.trim().toUpperCase());
  const missing = required.filter((column) => !headers.includes(column));
  if (missing.length > 0) {
    throw new Error(
      `${table}: missing column(s) ${missing.join(", ")}; headers found: ${headers.join(", ")}`,
    );
  }
  return rows.slice(1).map((cells) => {
    const row: Row = {};
    headers.forEach((header, i) => {
      row[header] = cells[i] ?? "";
    });
    return row;
  });
}

function padCode(value: string, width: number, stats: PadStats): string {
  if (/^\d+$/.test(value) && value.length < width) {
    stats.padded += 1;
    return value.padStart(width, "0");
  }
  return value;
}

export function buildNetSnapshot(
  provinText: string,
  municiText: string,
  codposText: string,
): NetResult {
  const stats: PadStats = { padded: 0 };
  const provByPk = new Map<string, string>();
  for (const r of readTable(
    "TGTPROVIN",
    parseCsv(provinText),
    REQUIRED.TGTPROVIN,
  )) {
    provByPk.set(
      cell(r, "PROVIN_PK"),
      padCode(cell(r, "PROVIN_CD_ID_PROVINCIA"), 2, stats),
    );
  }
  const provincias = [...provByPk.values()];
  const municipios: NetMunicipio[] = [];
  const municipiosSinProvincia: NetMunicipio[] = [];
  for (const r of readTable(
    "TGTMUNICI",
    parseCsv(municiText),
    REQUIRED.TGTMUNICI,
  )) {
    const pk = cell(r, "PROVIN_PK");
    const municipioCod = padCode(cell(r, "MUNICI_CD_ID_MUNICIPIO"), 3, stats);
    const nombre = cell(r, "MUNICI_NO_NOMBRE");
    const provinciaCod = provByPk.get(pk);
    if (provinciaCod === undefined) {
      municipiosSinProvincia.push({
        provinciaCod: pk,
        municipioCod,
        municipioId: `${pk}/${municipioCod}`,
        nombre,
      });
    } else {
      municipios.push({
        provinciaCod,
        municipioCod,
        municipioId: provinciaCod + municipioCod,
        nombre,
      });
    }
  }
  const codPos: NetCodPos[] = [];
  for (const r of readTable(
    "TGTCODPOS",
    parseCsv(codposText),
    REQUIRED.TGTCODPOS,
  )) {
    const provinciaCod = padCode(cell(r, "CODPOS_CD_PROVINCINE"), 2, stats);
    const municipioCod = padCode(cell(r, "CODPOS_CD_MUNICIINE"), 3, stats);
    const codigoPostal = padCode(
      cell(r, "CODPOS_CD_CODPOSINE").slice(0, 5),
      5,
      stats,
    );
    codPos.push({
      provinciaCod,
      municipioCod,
      municipioId: provinciaCod + municipioCod,
      codigoPostal,
    });
  }
  const warnings: string[] = [];
  if (stats.padded > 0) {
    warnings.push(
      `${stats.padded} code value(s) were zero-padded (digit-only and shorter than the expected width)`,
    );
  }
  return {
    snapshot: { provincias, municipios, codPos, municipiosSinProvincia },
    warnings,
  };
}
