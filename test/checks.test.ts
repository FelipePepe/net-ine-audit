import assert from "node:assert/strict";
import test from "node:test";
import {
  e01,
  e02,
  e03,
  e04,
  e05,
  e06,
  e07,
  e08,
  e09,
  e10,
  e11,
  e12,
  runChecks,
} from "../src/checks.ts";
import type {
  NetCodPos,
  NetMunicipio,
  NetSnapshot,
  Reference,
} from "../src/types.ts";

const ine: Reference = {
  pairs: [
    { municipioId: "08001", codigoPostal: "08001" },
    { municipioId: "28001", codigoPostal: "28001" },
    { municipioId: "28001", codigoPostal: "28002" },
  ],
  names: new Map([
    ["08001", "Abrera"],
    ["28001", "Alcobendas"],
  ]),
  rejected: 0,
};

const m = (
  provinciaCod: string,
  municipioCod: string,
  nombre: string,
): NetMunicipio => ({
  provinciaCod,
  municipioCod,
  municipioId: provinciaCod + municipioCod,
  nombre,
});

const cp = (
  provinciaCod: string,
  municipioCod: string,
  codigoPostal: string,
): NetCodPos => ({
  provinciaCod,
  municipioCod,
  municipioId: provinciaCod + municipioCod,
  codigoPostal,
});

/** A snapshot that matches the INE fixture exactly; tests override one part. */
const makeNet = (over: Partial<NetSnapshot> = {}): NetSnapshot => ({
  provincias: ["08", "28"],
  municipios: [m("08", "001", "Abrera"), m("28", "001", "Alcobendas")],
  codPos: [
    cp("08", "001", "08001"),
    cp("28", "001", "28001"),
    cp("28", "001", "28002"),
  ],
  municipiosSinProvincia: [],
  ...over,
});

const keys = (findings: { key: string }[]): string[] =>
  findings.map((f) => f.key);

test("province checks E01 and E02", () => {
  const net = makeNet({ provincias: ["28", "99"] });
  assert.deepEqual(keys(e01(ine, net)), ["08"]);
  assert.deepEqual(keys(e02(ine, net)), ["99"]);
});

test("municipality checks E03 and E04", () => {
  const net = makeNet({
    municipios: [m("28", "001", "Alcobendas"), m("99", "001", "Ghost")],
  });
  assert.deepEqual(keys(e03(ine, net)), ["08001"]);
  assert.deepEqual(keys(e04(ine, net)), ["99001"]);
});

test("name check E05 compares normalized names", () => {
  const net = makeNet({
    municipios: [m("08", "001", "ABRERA"), m("28", "001", "Alcorcon")],
  });
  assert.deepEqual(keys(e05(ine, net)), ["28001"]);
});

test("postal code checks E06 and E07", () => {
  const net = makeNet({
    codPos: [
      cp("08", "001", "08001"),
      cp("28", "001", "28001"),
      cp("28", "001", "99999"),
    ],
  });
  assert.deepEqual(keys(e06(ine, net)), ["28002"]);
  assert.deepEqual(keys(e07(ine, net)), ["99999"]);
});

test("pair checks E08 and E09", () => {
  const net = makeNet({
    codPos: [
      cp("08", "001", "08001"),
      cp("28", "001", "28001"),
      cp("28", "001", "08001"),
    ],
  });
  assert.deepEqual(keys(e08(ine, net)), ["28001:08001"]);
  assert.deepEqual(keys(e09(ine, net)), ["28001:28002"]);
});

test("integrity checks E10 E11 and E12", () => {
  const net = makeNet({
    municipios: [
      m("08", "001", "Abrera"),
      m("28", "001", "Alcobendas"),
      m("28", "001", "Alcobendas"),
    ],
    codPos: [cp("77", "001", "77001")],
    municipiosSinProvincia: [m("09", "001", "Orphan")],
  });
  assert.deepEqual(keys(e10(ine, net)), ["77001:77001"]);
  assert.deepEqual(keys(e11(ine, net)), ["28001"]);
  assert.deepEqual(keys(e12(ine, net)), ["09001"]);
});

test("runChecks returns nothing for a matching snapshot", () => {
  assert.deepEqual(runChecks(ine, makeNet()), []);
});

// end of tests
