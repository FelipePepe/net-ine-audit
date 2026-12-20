import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNetSnapshot } from '../src/net.ts';

const PROVIN = 'PROVIN_PK,PROVIN_CD_ID_PROVINCIA\n1,28\n';
const MUNICI = 'MUNICI_PK,PROVIN_PK,MUNICI_CD_ID_MUNICIPIO,MUNICI_NO_NOMBRE\n10,1,7,Alcobendas\n';
const CODPOS = 'CODPOS_CD_PROVINCINE,CODPOS_CD_MUNICIINE,CODPOS_CD_CODPOSINE\n28,007,28100   \n';
const ENTCOL = 'ENTCOL_PK,MUNICI_PK,ENTCOL_CD_ID_ENTCOL_IN\n100,10,0\n';
const ENTSIN = 'ENTSIN_PK,ENTCOL_PK,ENTSIN_CD_ID_ENTSIN_IN\n1000,100,1\n';
const NUCLEO = 'NUCLEO_PK,ENTSIN_PK,NUCLEO_CD_ID_NUCLEO_IN\n10000,1000,1\n';
const CODPOS_FULL =
  'CODPOS_CD_PROVINCINE,CODPOS_CD_MUNICIINE,CODPOS_CD_ENTCOLINE,CODPOS_CD_ENTSININE,CODPOS_CD_NUCLEOINE,CODPOS_CD_CODPOSINE\n' +
  '28,007,00,01,01,28100\n';

test('buildNetSnapshot joins municipality to province and pads the code', () => {
  const { snapshot, warnings } = buildNetSnapshot(PROVIN, MUNICI, CODPOS);
  assert.equal(snapshot.municipios[0]?.municipioId, '28007');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? '', /1 code value/);
});

test('buildNetSnapshot trims the postal code to 5 characters', () => {
  const codpos = 'CODPOS_CD_PROVINCINE,CODPOS_CD_MUNICIINE,CODPOS_CD_CODPOSINE\n28,007,28100999\n';
  const { snapshot } = buildNetSnapshot(PROVIN, MUNICI, codpos);
  assert.equal(snapshot.codPos[0]?.codigoPostal, '28100');
});

test('buildNetSnapshot reports missing columns and the headers found', () => {
  assert.throws(
    () => buildNetSnapshot('PROVIN_PK\n1\n', MUNICI, CODPOS),
    /TGTPROVIN: missing column\(s\) PROVIN_CD_ID_PROVINCIA; headers found: PROVIN_PK/,
  );
});

test('buildNetSnapshot separates municipalities without a province', () => {
  const municipi = 'MUNICI_PK,PROVIN_PK,MUNICI_CD_ID_MUNICIPIO,MUNICI_NO_NOMBRE\n10,9,007,Nowhere\n';
  const { snapshot } = buildNetSnapshot(PROVIN, municipi, CODPOS);
  assert.equal(snapshot.municipios.length, 0);
  assert.equal(snapshot.municipiosSinProvincia.length, 1);
});

test('buildNetSnapshot accepts a semicolon-separated export', () => {
  const provin = 'PROVIN_PK;PROVIN_CD_ID_PROVINCIA\n1;28\n';
  const { snapshot } = buildNetSnapshot(provin, MUNICI, CODPOS);
  assert.deepEqual(snapshot.provincias, ['28']);
});

test('buildNetSnapshot builds the núcleo path by walking the PK chain and pads the codes', () => {
  const { snapshot } = buildNetSnapshot(PROVIN, MUNICI, CODPOS_FULL, ENTCOL, ENTSIN, NUCLEO);
  assert.deepEqual([...(snapshot.hierarchy?.nucleos.keys() ?? [])], ['28007/00/01/01']);
  assert.deepEqual([...(snapshot.hierarchy?.entsins.keys() ?? [])], ['28007/00/01']);
  assert.deepEqual([...(snapshot.hierarchy?.entcols.keys() ?? [])], ['28007/00']);
  assert.equal(snapshot.codPos[0]?.nucleoCod, '01');
});

test('buildNetSnapshot leaves the hierarchy null without the sub-municipal tables', () => {
  assert.equal(buildNetSnapshot(PROVIN, MUNICI, CODPOS).snapshot.hierarchy, null);
});

test('buildNetSnapshot reads names when the column exists and leaves them empty otherwise', () => {
  const named = 'ENTSIN_PK,ENTCOL_PK,ENTSIN_CD_ID_ENTSIN_IN,ENTSIN_NO_NOMBRE\n1000,100,1,Zona Uno\n';
  const withName = buildNetSnapshot(PROVIN, MUNICI, CODPOS_FULL, ENTCOL, named, NUCLEO).snapshot;
  assert.equal(withName.hierarchy?.entsins.get('28007/00/01'), 'Zona Uno');
  const without = buildNetSnapshot(PROVIN, MUNICI, CODPOS_FULL, ENTCOL, ENTSIN, NUCLEO).snapshot;
  assert.equal(without.hierarchy?.entsins.get('28007/00/01'), '');
});

test('buildNetSnapshot requires the TGTCODPOS entity codes when sub-municipal tables are supplied', () => {
  assert.throws(
    () => buildNetSnapshot(PROVIN, MUNICI, CODPOS, ENTCOL, ENTSIN, NUCLEO),
    /TGTCODPOS: missing column\(s\) CODPOS_CD_ENTCOLINE, CODPOS_CD_ENTSININE, CODPOS_CD_NUCLEOINE/,
  );
});

// end of tests
