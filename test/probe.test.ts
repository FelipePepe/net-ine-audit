import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { IneSub } from '../src/ine-sub.ts';
import { buildProbe, formatProbe, spreadByProvince, writeProbe } from '../src/probe.ts';
import type { NetCodPos, NetSnapshot } from '../src/types.ts';

const cp = (codigoPostal: string, entcolCod: string, entsinCod: string, nucleoCod: string, municipioId = '28007'): NetCodPos => ({
  provinciaCod: municipioId.slice(0, 2),
  municipioCod: municipioId.slice(2),
  municipioId,
  codigoPostal,
  entcolCod,
  entsinCod,
  nucleoCod,
});

const ine: IneSub = {
  colectivas: new Set(['28007/00', '28007/08', '08001/00']),
  singulares: new Set(['28007/00/01', '28007/00/02', '28007/08/01', '08001/00/01']),
  names: new Map([
    ['28007/00/01', 'ALCORCON'],
    ['28007/00/02', 'ZONA DOS'],
  ]),
  cps: new Map([
    ['28007/00/01/00', new Set(['28922'])],
    ['28007/00/01/01', new Set(['28922'])],
    ['28007/00/02/99', new Set(['28923'])],
    ['28007/08/01/01', new Set(['28924'])],
    ['28007/08/01/99', new Set(['28924'])],
    ['08001/00/01/01', new Set(['08001'])],
  ]),
};

const net: NetSnapshot = {
  provincias: ['28'],
  municipios: [{ provinciaCod: '28', municipioCod: '007', municipioId: '28007', nombre: 'Alcorcón' }],
  codPos: [
    cp('28922', '00', '01', '01'), // INE has 00 and 01 there
    cp('28923', '00', '02', '00'), // INE only has 99 there
    cp('28924', '08', '01', '01'), // INE has 01 and 99
    cp('28925', '00', '01', '01'), // postal code not in the INE entity
    cp('28922', '00', '09', '01'), // entity not in the INE
    cp('28922', '99', '99', '01'), // 99/99 row
    cp('28922', '', '', ''), // empty codes
  ],
  municipiosSinProvincia: [],
  municiPks: [],
  entcols: [],
  entsins: [],
  nucleos: [],
  hierarchy: {
    entcols: new Map([
      ['28007/00', ''],
      ['28007/07', ''],
    ]),
    entsins: new Map([
      ['28007/00/01', 'Alcorcón'],
      ['28007/00/02', 'Otra cosa'],
      ['28007/08/01', ''],
      ['28007/00/05', ''],
    ]),
    nucleos: new Map(),
  },
};

test('buildProbe compares colectivas and singulares within the exported municipalities', () => {
  const r = buildProbe(ine, net);
  assert.deepEqual(r.scope, { municipalities: 1, ineMunicipalitiesOutOfScope: 1 });
  assert.deepEqual(r.colectivas, { ine: 2, net: 2, common: 1, onlyIne: 1, onlyNet: 1 });
  assert.deepEqual(r.singulares, { ine: 3, net: 4, common: 3, onlyIne: 0, onlyNet: 1 });
  assert.deepEqual(r.examples['colectiva: only in INE'], ['28007/08']);
  assert.deepEqual(r.examples['singular: only in .net'], ['28007/00/05']);
});

test('buildProbe compares names on common singulares with a prefix match', () => {
  const r = buildProbe(ine, net);
  // 00/01 agrees, 00/02 differs, 08/01 has no names on either side.
  assert.deepEqual(r.names, { compared: 2, agree: 1, missing: 1 });
  assert.equal(r.examples['name mismatch']?.length, 1);
});

test('buildProbe classifies every TGTCODPOS row', () => {
  const { codpos } = buildProbe(ine, net);
  assert.equal(codpos.rows, 7);
  assert.equal(codpos.badCodes, 1);
  assert.equal(codpos.code99, 1);
  assert.equal(codpos.noEntity, 1);
  assert.equal(codpos.cpNotInEntity, 1);
  assert.equal(codpos.matched, 3);
  // INE pairs with no TGTCODPOS row: 28007/00/02 cp 28923 is covered, so none are absent.
  assert.equal(codpos.ineAbsent, 0);
});

test('buildProbe crosses the .net núcleo with the INE núcleo classes', () => {
  const { crosstab } = buildProbe(ine, net);
  assert.deepEqual(crosstab, { '00': { '99': 1 }, '01': { '00+01-98': 1, '01-98+99': 1 } });
});

test('formatProbe prints each block and writeProbe stores the files', () => {
  const r = buildProbe(ine, net);
  const text = formatProbe(r, '072026');
  for (const part of ['INE 072026', '[1]', '[2]', '[3]', '[4]', 'ENTCOL or ENTSIN = 99: 1']) assert.ok(text.includes(part), part);
  const dir = mkdtempSync(join(tmpdir(), 'probe-test-'));
  try {
    const [json, csv] = writeProbe(dir, r);
    assert.equal((JSON.parse(readFileSync(json ?? '', 'utf8')) as { codpos: { rows: number } }).codpos.rows, 7);
    assert.ok(readFileSync(csv ?? '', 'utf8').startsWith('category,example\n'));
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('buildProbe keeps every example when the limit is lifted and caps them otherwise', () => {
  assert.equal(buildProbe(ine, net, 1).examples['TGTCODPOS: ENTCOL or ENTSIN is 99']?.length, 1);
  const wide: NetSnapshot = { ...net, codPos: Array.from({ length: 3 }, (_, i) => cp(`2892${i}`, '99', '99', '01')) };
  assert.equal(buildProbe(ine, wide, 2).examples['TGTCODPOS: ENTCOL or ENTSIN is 99']?.length, 2);
  assert.equal(buildProbe(ine, wide, Number.POSITIVE_INFINITY).examples['TGTCODPOS: ENTCOL or ENTSIN is 99']?.length, 3);
});

test('spreadByProvince takes examples from different provinces instead of the first ones', () => {
  const list = ['01001/a', '01001/b', '01002/c', '02001/d', '03001/e', '04001/f', '04001/g'];
  assert.deepEqual(spreadByProvince(list, 4), ['01001/a', '02001/d', '03001/e', '04001/f']);
  assert.deepEqual(spreadByProvince(list, 6), ['01001/a', '02001/d', '03001/e', '04001/f', '01001/b', '04001/g']);
  assert.deepEqual(spreadByProvince(list, 2), ['01001/a', '03001/e']);
  assert.deepEqual(spreadByProvince(list, Number.POSITIVE_INFINITY), list);
  assert.deepEqual(spreadByProvince(list.slice(0, 2), 5), ['01001/a', '01001/b']);
});

test('buildProbe reports the total number of examples per category', () => {
  const r = buildProbe(ine, net, 1);
  assert.equal(r.exampleTotals['TGTCODPOS: ENTCOL or ENTSIN is 99'], 1);
  assert.match(formatProbe(r), /\(1 of 1, spread across provinces\)/);
});

test('buildProbe refuses a snapshot without the sub-municipal tables', () => {
  assert.throws(() => buildProbe(ine, { ...net, hierarchy: null }), /TGTENTCOL/);
});

// end of tests
