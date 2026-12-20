import { normalizeName } from './ine.ts';
import type { Finding, NetSnapshot, NetSubRow, Reference } from './types.ts';

const VALID_PROVINCE = /^(0[1-9]|[1-4]\d|5[0-2])$/;

const finding = (check: string, key: string, detail: string): Finding => ({ check, key, detail });
const sorted = (list: Finding[]): Finding[] => list.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
const ineIds = (ine: Reference): Set<string> => new Set(ine.pairs.map((r) => r.municipioId));
const ineCps = (ine: Reference): Set<string> => new Set(ine.pairs.map((r) => r.codigoPostal));
const ineProvinces = (ine: Reference): Set<string> => new Set(ine.pairs.map((r) => r.municipioId.slice(0, 2)));
const pairKey = (municipioId: string, cp: string): string => `${municipioId}:${cp}`;

// Pure checks: each takes the INE reference and the .net snapshot and returns its findings sorted by key.
export function e01(ine: Reference, net: NetSnapshot): Finding[] {
  const have = new Set(net.provincias);
  return sorted(
    [...ineProvinces(ine)].filter((p) => !have.has(p)).map((p) => finding('E01', p, 'INE province missing in TGTPROVIN')),
  );
}
export function e02(_ine: Reference, net: NetSnapshot): Finding[] {
  return sorted(
    net.provincias
      .filter((p) => !VALID_PROVINCE.test(p))
      .map((p) => finding('E02', p, 'TGTPROVIN code is not an INE province (01-52)')),
  );
}
export function e03(ine: Reference, net: NetSnapshot): Finding[] {
  const have = new Set(net.municipios.map((m) => m.municipioId));
  return sorted(
    [...ineIds(ine)]
      .filter((id) => !have.has(id))
      .map((id) => finding('E03', id, `INE municipality ${ine.names.get(id) ?? ''} missing in TGTMUNICI`)),
  );
}
export function e04(ine: Reference, net: NetSnapshot): Finding[] {
  const ids = ineIds(ine);
  return sorted(
    net.municipios
      .filter((m) => !ids.has(m.municipioId))
      .map((m) => finding('E04', m.municipioId, `TGTMUNICI row "${m.nombre}" has no INE municipality`)),
  );
}
export function e05(ine: Reference, net: NetSnapshot): Finding[] {
  const out: Finding[] = [];
  for (const m of net.municipios) {
    const ineName = ine.names.get(m.municipioId);
    if (ineName !== undefined && normalizeName(ineName) !== normalizeName(m.nombre)) {
      out.push(finding('E05', m.municipioId, `INE "${ineName}" vs .net "${m.nombre}"`));
    }
  }
  return sorted(out);
}
export function e06(ine: Reference, net: NetSnapshot): Finding[] {
  const have = new Set(net.codPos.map((c) => c.codigoPostal));
  return sorted(
    [...ineCps(ine)].filter((cp) => !have.has(cp)).map((cp) => finding('E06', cp, 'INE postal code missing in TGTCODPOS')),
  );
}
export function e07(ine: Reference, net: NetSnapshot): Finding[] {
  const ours = ineCps(ine);
  const seen = new Set(net.codPos.map((c) => c.codigoPostal));
  return sorted(
    [...seen].filter((cp) => !ours.has(cp)).map((cp) => finding('E07', cp, 'TGTCODPOS postal code is not in the INE')),
  );
}
export function e08(ine: Reference, net: NetSnapshot): Finding[] {
  const ours = new Set(ine.pairs.map((r) => pairKey(r.municipioId, r.codigoPostal)));
  const keys = new Set(net.codPos.map((c) => pairKey(c.municipioId, c.codigoPostal)));
  return sorted([...keys].filter((k) => !ours.has(k)).map((k) => finding('E08', k, 'TGTCODPOS pair is not in the INE')));
}
export function e09(ine: Reference, net: NetSnapshot): Finding[] {
  const have = new Set(net.codPos.map((c) => pairKey(c.municipioId, c.codigoPostal)));
  return sorted(
    ine.pairs
      .map((r) => pairKey(r.municipioId, r.codigoPostal))
      .filter((k) => !have.has(k))
      .map((k) => finding('E09', k, 'INE pair missing in TGTCODPOS')),
  );
}
export function e10(_ine: Reference, net: NetSnapshot): Finding[] {
  const ids = new Set(net.municipios.map((m) => m.municipioId));
  return sorted(
    net.codPos
      .filter((c) => !ids.has(c.municipioId))
      .map((c) => finding('E10', pairKey(c.municipioId, c.codigoPostal), 'TGTCODPOS municipality is not in TGTMUNICI')),
  );
}
export function e11(_ine: Reference, net: NetSnapshot): Finding[] {
  const counts = new Map<string, number>();
  for (const m of net.municipios) counts.set(m.municipioId, (counts.get(m.municipioId) ?? 0) + 1);
  return sorted(
    [...counts].filter(([, n]) => n > 1).map(([id, n]) => finding('E11', id, `${n} rows in TGTMUNICI`)),
  );
}
export function e12(_ine: Reference, net: NetSnapshot): Finding[] {
  return sorted(
    net.municipiosSinProvincia.map((m) =>
      finding('E12', m.municipioId, `PROVIN_PK ${m.provinciaCod} has no row in TGTPROVIN`),
    ),
  );
}

// Sub-municipal FK integrity (.net ↔ .net): each level must reference a parent row that exists in the export.
const orphanSubRows = (check: string, rows: NetSubRow[], parentPks: Set<string>): Finding[] =>
  sorted(
    rows
      .filter((r) => !parentPks.has(r.parentPk))
      .map((r) => finding(check, r.pk, `parent key ${r.parentPk} has no row in the parent table export`)),
  );

export function e13(_ine: Reference, net: NetSnapshot): Finding[] {
  return orphanSubRows('E13', net.entcols, new Set(net.municiPks));
}
export function e14(_ine: Reference, net: NetSnapshot): Finding[] {
  return orphanSubRows('E14', net.entsins, new Set(net.entcols.map((r) => r.pk)));
}
export function e15(_ine: Reference, net: NetSnapshot): Finding[] {
  return orphanSubRows('E15', net.nucleos, new Set(net.entsins.map((r) => r.pk)));
}

// TGTCODPOS ↔ hierarchy (.net ↔ .net): its five code columns are a composite FK into TGTMUNICI → TGTENTCOL →
// TGTENTSIN → TGTNUCLEO. Codes only identify a row within its parent, so the whole path is compared.
export function e16(_ine: Reference, net: NetSnapshot): Finding[] {
  if (net.hierarchy === null) return [];
  const known = new Set(net.hierarchy.nucleos.keys());
  const municipios = new Set(net.municipios.map((m) => m.municipioId));
  const cpsByPath = new Map<string, Set<string>>();
  for (const c of net.codPos) {
    // Rows of an unknown municipality are already reported by E10.
    if (!municipios.has(c.municipioId)) continue;
    const path = [c.municipioId, c.entcolCod, c.entsinCod, c.nucleoCod].join('/');
    if (known.has(path)) continue;
    const cps = cpsByPath.get(path) ?? new Set<string>();
    cps.add(c.codigoPostal);
    cpsByPath.set(path, cps);
  }
  return sorted(
    [...cpsByPath].map(([path, cps]) =>
      finding(
        'E16',
        path,
        `TGTCODPOS path has no TGTMUNICI/TGTENTCOL/TGTENTSIN/TGTNUCLEO chain (postal codes: ${[...cps].sort().join(' ')})`,
      ),
    ),
  );
}

export function runChecks(ine: Reference, net: NetSnapshot): Finding[] {
  const checks = [e01, e02, e03, e04, e05, e06, e07, e08, e09, e10, e11, e12, e13, e14, e15, e16];
  return checks.flatMap((check) => check(ine, net));
}
