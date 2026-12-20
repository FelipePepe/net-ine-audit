/** One postal code of one municipality, as published by the INE callejero. */
export interface IneRow {
  /** 5-digit INE municipality key: province (2) + municipality (3). */
  municipioId: string;
  /** 5-digit postal code. */
  codigoPostal: string;
}

/** The INE side of the comparison (source of truth). */
export interface Reference {
  pairs: IneRow[];
  /** municipioId -> display name as published by the INE. */
  names: Map<string, string>;
  /** TRAM rows dropped because of a malformed code or a province outside 01-52. */
  rejected: number;
}

/** One row of TGTMUNICI joined to its province. */
export interface NetMunicipio {
  provinciaCod: string;
  municipioCod: string;
  /** INE key built from provinciaCod + municipioCod. */
  municipioId: string;
  nombre: string;
}

/** One row of TGTCODPOS. */
export interface NetCodPos {
  provinciaCod: string;
  municipioCod: string;
  municipioId: string;
  codigoPostal: string;
  /** ENTCOLINE / ENTSININE / NUCLEOINE; '' when the sub-municipal tables were not supplied. */
  entcolCod: string;
  entsinCod: string;
  nucleoCod: string;
}

/** One row of TGTENTCOL / TGTENTSIN / TGTNUCLEO: its own PK plus the FK to its parent level. */
export interface NetSubRow {
  pk: string;
  parentPk: string;
  /** Code of the row within its parent (the *_CD_ID_*_IN column). */
  code: string;
  /** Display name (the *_NO_NOMBRE column); empty when the export has no such column. */
  name: string;
}

/** The TGTMUNICI → TGTENTCOL → TGTENTSIN → TGTNUCLEO chains that resolve by PK; each Map is path → name. */
export interface Hierarchy {
  /** `municipioId/entcol` */
  entcols: Map<string, string>;
  /** `municipioId/entcol/entsin` */
  entsins: Map<string, string>;
  /** `municipioId/entcol/entsin/nucleo` */
  nucleos: Map<string, string>;
}

/** The .net side of the comparison, built from the exported CSV files. */
export interface NetSnapshot {
  provincias: string[];
  municipios: NetMunicipio[];
  codPos: NetCodPos[];
  /** Municipality rows whose PROVIN_PK has no row in TGTPROVIN. */
  municipiosSinProvincia: NetMunicipio[];
  /** Raw MUNICI_PK values of the TGTMUNICI export, for the E13 orphan check. */
  municiPks: string[];
  /** Sub-municipal rows; empty when their CSV was not supplied. */
  entcols: NetSubRow[];
  entsins: NetSubRow[];
  nucleos: NetSubRow[];
  /** Levels whose PK chain resolves up to a municipality; null when the sub-municipal tables were not supplied. */
  hierarchy: Hierarchy | null;
}

/** One discrepancy found by a check. */
export interface Finding {
  check: string;
  /** Key the finding is about, for example a municipality or a municipality:postal-code pair. */
  key: string;
  detail: string;
}
