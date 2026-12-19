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
}

/** The .net side of the comparison, built from the exported CSV files. */
export interface NetSnapshot {
  provincias: string[];
  municipios: NetMunicipio[];
  codPos: NetCodPos[];
  /** Municipality rows whose PROVIN_PK has no row in TGTPROVIN. */
  municipiosSinProvincia: NetMunicipio[];
}

/** One discrepancy found by a check. */
export interface Finding {
  check: string;
  /** Key the finding is about, for example a municipality or a municipality:postal-code pair. */
  key: string;
  detail: string;
}
