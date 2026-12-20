import assert from 'node:assert/strict';
import test from 'node:test';
import { e01, e02, e03, e04, e05, e06, e07, e08, e09, e10, e11, e12, e13, e14, e15, e16, runChecks } from '../src/checks.ts';
import type { NetCodPos, NetMunicipio, NetSnapshot, NetSubRow, Reference } from '../src/types.ts';

const ine: Reference = {
  pairs: [
    { municipioId: '08001', codigoPostal: '08001' },
    { municipioId: '28001', codigoPostal: '28001' },
    { municipioId: '28001', codigoPostal: '28002' },
  ],
  names: new Map([
    ['08001', 'Abrera'],
    ['28001', 'Alcobendas'],
  ]),
  rejected: 0,
};

const m = (provinciaCod: string, municipioCod: string, nombre: string): NetMunicipio => ({
  provinciaCod,
  municipioCod,
  municipioId: provinciaCod + municipioCod,
  nombre,
});

const cp = (
  provinciaCod: string,
  municipioCod: string,
  codigoPostal: string,
  entcolCod = '',
  entsinCod = '',
  nucleoCod = '',
): NetCodPos => ({
  provinciaCod,
  municipioCod,
  municipioId: provinciaCod + municipioCod,
  codigoPostal,
  entcolCod,
  entsinCod,
  nucleoCod,
});

/** A snapshot that matches the INE fixture exactly; tests override one part. */
const makeNet = (over: Partial<NetSnapshot> = {}): NetSnapshot => ({
  provincias: ['08', '28'],
  municipios: [m('08', '001', 'Abrera'), m('28', '001', 'Alcobendas')],
  codPos: [cp('08', '001', '08001'), cp('28', '001', '28001'), cp('28', '001', '28002')],
  municipiosSinProvincia: [],
  municiPks: ['10', '20'],
  entcols: [],
  entsins: [],
  nucleos: [],
  hierarchy: null,
  ...over,
});

const keys = (findings: { key: string }[]): string[] => findings.map((f) => f.key);

test('province checks E01 and E02', () => {
  const net = makeNet({ provincias: ['28', '99'] });
  assert.deepEqual(keys(e01(ine, net)), ['08']);
  assert.deepEqual(keys(e02(ine, net)), ['99']);
});

test('municipality checks E03 and E04', () => {
  const net = makeNet({ municipios: [m('28', '001', 'Alcobendas'), m('99', '001', 'Ghost')] });
  assert.deepEqual(keys(e03(ine, net)), ['08001']);
  assert.deepEqual(keys(e04(ine, net)), ['99001']);
});

test('name check E05 compares normalized names', () => {
  const net = makeNet({ municipios: [m('08', '001', 'ABRERA'), m('28', '001', 'Alcorcon')] });
  assert.deepEqual(keys(e05(ine, net)), ['28001']);
});

test('postal code checks E06 and E07', () => {
  const net = makeNet({ codPos: [cp('08', '001', '08001'), cp('28', '001', '28001'), cp('28', '001', '99999')] });
  assert.deepEqual(keys(e06(ine, net)), ['28002']);
  assert.deepEqual(keys(e07(ine, net)), ['99999']);
});

test('pair checks E08 and E09', () => {
  const net = makeNet({ codPos: [cp('08', '001', '08001'), cp('28', '001', '28001'), cp('28', '001', '08001')] });
  assert.deepEqual(keys(e08(ine, net)), ['28001:08001']);
  assert.deepEqual(keys(e09(ine, net)), ['28001:28002']);
});

test('integrity checks E10 E11 and E12', () => {
  const net = makeNet({
    municipios: [m('08', '001', 'Abrera'), m('28', '001', 'Alcobendas'), m('28', '001', 'Alcobendas')],
    codPos: [cp('77', '001', '77001')],
    municipiosSinProvincia: [m('09', '001', 'Orphan')],
  });
  assert.deepEqual(keys(e10(ine, net)), ['77001:77001']);
  assert.deepEqual(keys(e11(ine, net)), ['28001']);
  assert.deepEqual(keys(e12(ine, net)), ['09001']);
});

const sub = (pk: string, parentPk: string, code = '00', name = ''): NetSubRow => ({ pk, parentPk, code, name });

test('sub-municipal FK checks E13 E14 and E15', () => {
  const net = makeNet({
    municiPks: ['10', '20'],
    entcols: [sub('100', '10'), sub('200', '99')],
    entsins: [sub('1000', '100'), sub('9999', '888')],
    nucleos: [sub('10000', '1000'), sub('7777', '666')],
  });
  assert.deepEqual(keys(e13(ine, net)), ['200']);
  assert.deepEqual(keys(e14(ine, net)), ['9999']);
  assert.deepEqual(keys(e15(ine, net)), ['7777']);
});

test('E16 reports TGTCODPOS paths missing from the hierarchy', () => {
  const net = makeNet({
    codPos: [
      cp('28', '001', '28001', '00', '01', '01'),
      cp('28', '001', '28002', '00', '99', '01'),
      cp('28', '001', '28003', '00', '99', '01'),
      cp('77', '001', '77001', '00', '01', '01'),
    ],
    hierarchy: { entcols: new Map(), entsins: new Map(), nucleos: new Map([['28001/00/01/01', '']]) },
  });
  const found = e16(ine, net);
  assert.deepEqual(keys(found), ['28001/00/99/01']);
  assert.match(found[0]?.detail ?? '', /28002 28003/);
});

test('E16 is skipped without sub-municipal tables', () => {
  assert.deepEqual(e16(ine, makeNet({ codPos: [cp('28', '001', '28001', '00', '01', '01')] })), []);
});

test('runChecks returns nothing for a matching snapshot', () => {
  assert.deepEqual(runChecks(ine, makeNet()), []);
});

// end of tests
