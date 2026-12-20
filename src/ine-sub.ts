import { normalizeName, validProvince } from './ine.ts';

/*
 * INE entity and núcleo structure. The 5-digit entity code of UP and TRAM is `ab cd e`: `ab` is the colectiva,
 * `cd` the singular entity (`00` = the colectiva row itself) and `e` a check digit; the núcleo is a 2-digit suffix.
 * TRAM fixed width: entity at chars 13-18, núcleo at 18-20, postal code at 42-47, entity name at 110-135 (25 chars).
 * Offsets verified on caj_esp_072026 (154,211 UP rows, 1,533,323 TRAM rows).
 */
export interface IneSub {
  /** `municipio/ab`; every municipality has `municipio/00` (no colectiva). */
  colectivas: Set<string>;
  /** `municipio/ab/cd` with cd other than 00. */
  singulares: Set<string>;
  /** `municipio/ab/cd` -> normalized entity name from the first TRAM line of that entity (truncated to 25 chars). */
  names: Map<string, string>;
  /** `municipio/ab/cd/núcleo` -> postal codes with at least one TRAM line there. */
  cps: Map<string, Set<string>>;
}

export function parseIneSub(up: Buffer, tram: Buffer): IneSub {
  const colectivas = new Set<string>();
  const singulares = new Set<string>();
  for (const line of up.toString('latin1').split('\n')) {
    if (line.length < 12) continue;
    const municipio = line.slice(0, 5);
    const entity = line.slice(5, 10);
    colectivas.add(`${municipio}/00`);
    if (entity === '00000') continue;
    const ab = entity.slice(0, 2);
    const cd = entity.slice(2, 4);
    if (cd === '00') colectivas.add(`${municipio}/${ab}`);
    else singulares.add(`${municipio}/${ab}/${cd}`);
  }

  const names = new Map<string, string>();
  const cps = new Map<string, Set<string>>();
  for (let start = 0; start < tram.length; ) {
    let end = tram.indexOf(0x0a, start);
    if (end === -1) end = tram.length;
    if (end - start >= 160) {
      const line = tram.toString('latin1', start, end);
      const municipio = line.slice(0, 5);
      const cp = line.slice(42, 47);
      if (/^\d{5}$/.test(municipio) && /^\d{5}$/.test(cp) && validProvince(municipio.slice(0, 2)) && validProvince(cp.slice(0, 2))) {
        const entity = line.slice(13, 18);
        const key = `${municipio}/${entity.slice(0, 2)}/${entity.slice(2, 4)}`;
        const nucleoKey = `${key}/${line.slice(18, 20)}`;
        let set = cps.get(nucleoKey);
        if (set === undefined) {
          set = new Set<string>();
          cps.set(nucleoKey, set);
        }
        set.add(cp);
        if (!names.has(key)) names.set(key, normalizeName(line.slice(110, 135)));
      }
    }
    start = end + 1;
  }
  return { colectivas, singulares, names, cps };
}
