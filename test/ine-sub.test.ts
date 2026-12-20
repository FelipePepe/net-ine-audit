import assert from 'node:assert/strict';
import test from 'node:test';
import { parseIneSub } from '../src/ine-sub.ts';

/** UP line: municipality [0:5], entity [5:10], núcleo [10:12]. */
const upLine = (municipio: string, entity: string, nucleo: string): string => `${municipio}${entity}${nucleo}`.padEnd(120, ' ');

/** TRAM line (273 chars): municipality [0:5], entity [13:18], núcleo [18:20], postal code [42:47], entity name [110:135]. */
const tramLine = (municipio: string, entity: string, nucleo: string, cp: string, name: string): string => {
  const chars = ' '.repeat(273).split('');
  const put = (at: number, text: string): void => {
    for (let i = 0; i < text.length; i += 1) chars[at + i] = text.charAt(i);
  };
  put(0, municipio);
  put(13, entity);
  put(18, nucleo);
  put(42, cp);
  put(110, name);
  return chars.join('');
};

const UP = Buffer.from(
  [
    upLine('28007', '00000', '00'),
    upLine('28007', '00017', '00'),
    upLine('28007', '00017', '99'),
    upLine('28007', '08000', '00'),
    upLine('28007', '08019', '00'),
    upLine('28007', '08019', '01'),
  ].join('\r\n'),
  'latin1',
);

const TRAM = Buffer.from(
  [
    tramLine('28007', '00017', '99', '28922', 'Alcorcón'),
    tramLine('28007', '00017', '99', '28923', 'otro nombre'),
    tramLine('28007', '08019', '01', '28922', 'ZONA OCHO'),
    tramLine('28007', '08019', '01', '99999', 'provincia inválida'),
  ].join('\r\n'),
  'latin1',
);

test('parseIneSub reads colectivas and singulares from UP and ignores the municipality row', () => {
  const sub = parseIneSub(UP, TRAM);
  assert.deepEqual([...sub.colectivas].sort(), ['28007/00', '28007/08']);
  assert.deepEqual([...sub.singulares].sort(), ['28007/00/01', '28007/08/01']);
});

test('parseIneSub groups postal codes by entity and núcleo and drops invalid provinces', () => {
  const sub = parseIneSub(UP, TRAM);
  assert.deepEqual([...(sub.cps.get('28007/00/01/99') ?? [])].sort(), ['28922', '28923']);
  assert.deepEqual([...(sub.cps.get('28007/08/01/01') ?? [])], ['28922']);
  assert.equal(sub.cps.size, 2);
});

test('parseIneSub keeps the first normalized entity name', () => {
  const sub = parseIneSub(UP, TRAM);
  assert.equal(sub.names.get('28007/00/01'), 'ALCORCON');
  assert.equal(sub.names.get('28007/08/01'), 'ZONA OCHO');
});

// end of tests
