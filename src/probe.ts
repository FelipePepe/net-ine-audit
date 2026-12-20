import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeName } from './ine.ts';
import type { IneSub } from './ine-sub.ts';
import { csvEscape } from './report.ts';
import type { NetSnapshot } from './types.ts';

/*
 * Exploratory comparison of the INE entity structure with the .net hierarchy. It tests the hypothesis that the
 * INE entity `ab cd` equals .net ENTCOL_CD + ENTSIN_CD, and measures (does not assume) how .net núcleo codes
 * relate to the INE núcleos (00 = the entity itself, 01-98 = real, 99 = diseminado). It never decides pass/fail.
 */
const EXAMPLES_IN_REPORT = 5;
const EXAMPLES_IN_FILES = 200;

export interface SetCompare {
  ine: number;
  net: number;
  common: number;
  onlyIne: number;
  onlyNet: number;
}

export interface ProbeResult {
  scope: { municipalities: number; ineMunicipalitiesOutOfScope: number };
  colectivas: SetCompare;
  singulares: SetCompare;
  names: { compared: number; agree: number; missing: number };
  codpos: {
    rows: number;
    badCodes: number;
    code99: number;
    noEntity: number;
    cpNotInEntity: number;
    matched: number;
    ineAbsent: number;
  };
  /** .net NUCLEO bucket (00, 01, other) -> INE núcleo classes that have the row's postal code -> rows. */
  crosstab: Record<string, Record<string, number>>;
  /** Category -> examples, spread across provinces (at most 200 each by default). */
  examples: Record<string, string[]>;
  /** Category -> how many examples exist in total. */
  exampleTotals: Record<string, number>;
}

type Examples = Record<string, string[]>;

const addExample = (examples: Examples, category: string, text: string): void => {
  const list = examples[category] ?? (examples[category] = []);
  list.push(text);
};

/**
 * Picks at most `limit` examples spread across provinces (the first two digits of each example, which always
 * starts with a municipality code): round-robin over the provinces, or over evenly spaced ones when there are
 * more provinces than `limit`. Without this, sorted examples would all come from the first provinces.
 */
export function spreadByProvince(list: string[], limit: number): string[] {
  if (list.length <= limit) return list;
  const groups = new Map<string, string[]>();
  for (const text of list) {
    const province = text.slice(0, 2);
    const group = groups.get(province);
    if (group === undefined) groups.set(province, [text]);
    else group.push(text);
  }
  const provinces = [...groups.keys()].sort();
  const chosen =
    provinces.length > limit ? Array.from({ length: limit }, (_, i) => provinces[Math.floor((i * provinces.length) / limit)] ?? '') : provinces;
  const out: string[] = [];
  for (let round = 0; out.length < limit; round += 1) {
    let added = false;
    for (const province of chosen) {
      const text = groups.get(province)?.[round];
      if (text === undefined) continue;
      out.push(text);
      added = true;
      if (out.length >= limit) break;
    }
    if (!added) break;
  }
  return out;
}

const inScope = (keys: Iterable<string>, municipalities: Set<string>): Set<string> => {
  const out = new Set<string>();
  for (const key of keys) if (municipalities.has(key.slice(0, 5))) out.add(key);
  return out;
};

function compareSets(ine: Set<string>, net: Set<string>, category: string, examples: Examples): SetCompare {
  const onlyIne = [...ine].filter((key) => !net.has(key)).sort();
  const onlyNet = [...net].filter((key) => !ine.has(key)).sort();
  for (const key of onlyIne) addExample(examples, `${category}: only in INE`, key);
  for (const key of onlyNet) addExample(examples, `${category}: only in .net`, key);
  return { ine: ine.size, net: net.size, common: ine.size - onlyIne.length, onlyIne: onlyIne.length, onlyNet: onlyNet.length };
}

const municipalitiesOf = (net: NetSnapshot): Set<string> => new Set(net.municipios.map((m) => m.municipioId));

function requireHierarchy(net: NetSnapshot): NonNullable<NetSnapshot['hierarchy']> {
  if (net.hierarchy === null) throw new Error('the probe needs the TGTENTCOL, TGTENTSIN and TGTNUCLEO exports');
  return net.hierarchy;
}

export function compareEntities(
  ine: IneSub,
  net: NetSnapshot,
  examples: Examples,
): Pick<ProbeResult, 'scope' | 'colectivas' | 'singulares' | 'names'> {
  const hierarchy = requireHierarchy(net);
  const municipalities = municipalitiesOf(net);
  const ineMunicipalities = new Set([...ine.colectivas].map((key) => key.slice(0, 5)));
  const ineColectivas = inScope(ine.colectivas, municipalities);
  const ineSingulares = inScope(ine.singulares, municipalities);
  const colectivas = compareSets(ineColectivas, new Set(hierarchy.entcols.keys()), 'colectiva', examples);
  const singulares = compareSets(ineSingulares, new Set(hierarchy.entsins.keys()), 'singular', examples);
  const names = { compared: 0, agree: 0, missing: 0 };
  for (const [key, netName] of hierarchy.entsins) {
    if (!ineSingulares.has(key)) continue;
    const ineName = ine.names.get(key) ?? '';
    const own = normalizeName(netName);
    if (own === '' || ineName === '') {
      names.missing += 1;
    } else {
      names.compared += 1;
      // INE truncates entity names to 25 characters, so one name may be a prefix of the other.
      if (own.startsWith(ineName) || ineName.startsWith(own)) names.agree += 1;
      else addExample(examples, 'name mismatch', `${key}  INE "${ineName}" vs .net "${own}"`);
    }
  }
  return {
    scope: {
      municipalities: municipalities.size,
      ineMunicipalitiesOutOfScope: [...ineMunicipalities].filter((m) => !municipalities.has(m)).length,
    },
    colectivas,
    singulares,
    names,
  };
}

/** INE entity (`mun/ab/cd`) -> postal code -> núcleo suffixes that have TRAM lines there, limited to the scope. */
function indexByEntity(ine: IneSub, municipalities: Set<string>): Map<string, Map<string, Set<string>>> {
  const index = new Map<string, Map<string, Set<string>>>();
  for (const [key, cps] of ine.cps) {
    if (!municipalities.has(key.slice(0, 5))) continue;
    const entity = key.slice(0, 11);
    const nucleo = key.slice(12);
    let byCp = index.get(entity);
    if (byCp === undefined) {
      byCp = new Map<string, Set<string>>();
      index.set(entity, byCp);
    }
    for (const cp of cps) {
      let nucleos = byCp.get(cp);
      if (nucleos === undefined) {
        nucleos = new Set<string>();
        byCp.set(cp, nucleos);
      }
      nucleos.add(nucleo);
    }
  }
  return index;
}

const nucleoClass = (nucleos: Set<string>): string => {
  const parts: string[] = [];
  if (nucleos.has('00')) parts.push('00');
  if ([...nucleos].some((n) => n !== '00' && n !== '99')) parts.push('01-98');
  if (nucleos.has('99')) parts.push('99');
  return parts.join('+');
};

const bucketOf = (nucleo: string): string => (nucleo === '00' || nucleo === '01' ? nucleo : 'other');

export function compareCodpos(
  ine: IneSub,
  net: NetSnapshot,
  examples: Examples,
): Pick<ProbeResult, 'codpos' | 'crosstab'> {
  const municipalities = municipalitiesOf(net);
  const ineEntities = inScope(ine.singulares, municipalities);
  for (const colectiva of inScope(ine.colectivas, municipalities)) ineEntities.add(`${colectiva}/00`);
  const byEntity = indexByEntity(ine, municipalities);
  const codpos = { rows: 0, badCodes: 0, code99: 0, noEntity: 0, cpNotInEntity: 0, matched: 0, ineAbsent: 0 };
  const crosstab: Record<string, Record<string, number>> = {};
  const netEntityCps = new Set<string>();
  for (const c of net.codPos) {
    codpos.rows += 1;
    const label = `${c.municipioId}/${c.entcolCod}/${c.entsinCod}/${c.nucleoCod}  cp ${c.codigoPostal}`;
    if (![c.entcolCod, c.entsinCod, c.nucleoCod].every((code) => /^\d{2}$/.test(code))) {
      codpos.badCodes += 1;
      addExample(examples, 'TGTCODPOS: empty or non-numeric entity codes', label);
      continue;
    }
    netEntityCps.add(`${c.municipioId}/${c.entcolCod}/${c.entsinCod}/${c.codigoPostal}`);
    if (c.entcolCod === '99' || c.entsinCod === '99') {
      codpos.code99 += 1;
      addExample(examples, 'TGTCODPOS: ENTCOL or ENTSIN is 99', label);
      continue;
    }
    const entity = `${c.municipioId}/${c.entcolCod}/${c.entsinCod}`;
    if (!ineEntities.has(entity)) {
      codpos.noEntity += 1;
      addExample(examples, 'TGTCODPOS: entity not in INE', label);
      continue;
    }
    const nucleos = byEntity.get(entity)?.get(c.codigoPostal);
    if (nucleos === undefined) {
      codpos.cpNotInEntity += 1;
      addExample(examples, 'TGTCODPOS: postal code not in that INE entity', label);
      continue;
    }
    codpos.matched += 1;
    const row = crosstab[bucketOf(c.nucleoCod)] ?? (crosstab[bucketOf(c.nucleoCod)] = {});
    const cls = nucleoClass(nucleos);
    row[cls] = (row[cls] ?? 0) + 1;
  }
  for (const [entity, byCp] of byEntity) {
    for (const cp of byCp.keys()) {
      if (netEntityCps.has(`${entity}/${cp}`)) continue;
      codpos.ineAbsent += 1;
      addExample(examples, 'INE entity+postal code absent from TGTCODPOS', `${entity}  cp ${cp}`);
    }
  }
  return { codpos, crosstab };
}

/** `limit` caps the examples kept per category (200 by default; Infinity for the full listing), spread by province. */
export function buildProbe(ine: IneSub, net: NetSnapshot, limit = EXAMPLES_IN_FILES): ProbeResult {
  const all: Examples = {};
  const entities = compareEntities(ine, net, all);
  const rows = compareCodpos(ine, net, all);
  const examples: Examples = {};
  const exampleTotals: Record<string, number> = {};
  for (const [category, list] of Object.entries(all)) {
    exampleTotals[category] = list.length;
    examples[category] = spreadByProvince(list, limit);
  }
  return { ...entities, ...rows, examples, exampleTotals };
}

const pct = (part: number, whole: number): string => (whole === 0 ? 'n/a' : `${((100 * part) / whole).toFixed(1)}%`);

export function formatProbe(result: ProbeResult, edition = 'unknown'): string {
  const { scope, colectivas, singulares, names, codpos, crosstab } = result;
  const sets = (label: string, s: SetCompare): string =>
    `${label}: INE ${s.ine} · .net ${s.net} · common ${s.common} (${pct(s.common, s.ine)} of INE) · only INE ${s.onlyIne} · only .net ${s.onlyNet}`;
  const lines = [
    `PROBE  INE ${edition}  vs  .net (TGT*)`,
    `Scope: ${scope.municipalities} municipalities in TGTMUNICI; ${scope.ineMunicipalitiesOutOfScope} INE municipalities are not in the export`,
    `[1] ${sets('colectiva mun/ENTCOL', colectivas)}`,
    `[2] ${sets('singular  mun/ENTCOL/ENTSIN', singulares)}`,
    `    names on common singulares: compared ${names.compared} · agree ${names.agree} (${pct(names.agree, names.compared)}) · missing ${names.missing}`,
    `[3] TGTCODPOS rows ${codpos.rows}`,
    `    empty or non-numeric codes ${codpos.badCodes} · ENTCOL or ENTSIN = 99: ${codpos.code99}`,
    `    entity not in INE ${codpos.noEntity} · postal code not in that INE entity ${codpos.cpNotInEntity} · matched ${codpos.matched} (${pct(codpos.matched, codpos.rows)})`,
    `    INE entity+postal code pairs absent from TGTCODPOS: ${codpos.ineAbsent}`,
  ];
  const columns = [...new Set(Object.values(crosstab).flatMap((row) => Object.keys(row)))].sort();
  if (columns.length === 0) {
    lines.push('[4] no matched rows, so no núcleo crosstab');
  } else {
    lines.push('[4] matched rows: .net NUCLEO (rows) x INE núcleos with that postal code (columns)');
    lines.push(`    ${''.padEnd(6)}${columns.map((c) => c.padStart(10)).join('')}`);
    for (const bucket of ['00', '01', 'other']) {
      lines.push(`    ${bucket.padEnd(6)}${columns.map((c) => String(crosstab[bucket]?.[c] ?? 0).padStart(10)).join('')}`);
    }
  }
  for (const [category, list] of Object.entries(result.examples).sort(([a], [b]) => a.localeCompare(b))) {
    const shown = spreadByProvince(list, EXAMPLES_IN_REPORT);
    lines.push(`${category} (${shown.length} of ${result.exampleTotals[category] ?? list.length}, spread across provinces):`);
    for (const example of shown) lines.push(`    ${example}`);
  }
  return lines.join('\n');
}

/** Writes probe.json (counts, crosstab, examples) and probe-examples.csv; returns the paths written. */
export function writeProbe(outDir: string, result: ProbeResult): string[] {
  mkdirSync(outDir, { recursive: true });
  const json = join(outDir, 'probe.json');
  writeFileSync(json, `${JSON.stringify(result, null, 2)}\n`);
  const rows = ['category,example'];
  for (const [category, list] of Object.entries(result.examples).sort(([a], [b]) => a.localeCompare(b))) {
    for (const example of list) rows.push([category, example].map(csvEscape).join(','));
  }
  const csv = join(outDir, 'probe-examples.csv');
  writeFileSync(csv, `${rows.join('\n')}\n`);
  return [json, csv];
}
