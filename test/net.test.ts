import assert from "node:assert/strict";
import test from "node:test";
import { buildNetSnapshot } from "../src/net.ts";

const PROVIN = "PROVIN_PK,PROVIN_CD_ID_PROVINCIA\n1,28\n";
const MUNICI =
  "MUNICI_PK,PROVIN_PK,MUNICI_CD_ID_MUNICIPIO,MUNICI_NO_NOMBRE\n10,1,7,Alcobendas\n";
const CODPOS =
  "CODPOS_CD_PROVINCINE,CODPOS_CD_MUNICIINE,CODPOS_CD_CODPOSINE\n28,007,28100   \n";

test("buildNetSnapshot joins municipality to province and pads the code", () => {
  const { snapshot, warnings } = buildNetSnapshot(PROVIN, MUNICI, CODPOS);
  assert.equal(snapshot.municipios[0]?.municipioId, "28007");
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? "", /1 code value/);
});

test("buildNetSnapshot trims the postal code to 5 characters", () => {
  const codpos =
    "CODPOS_CD_PROVINCINE,CODPOS_CD_MUNICIINE,CODPOS_CD_CODPOSINE\n28,007,28100999\n";
  const { snapshot } = buildNetSnapshot(PROVIN, MUNICI, codpos);
  assert.equal(snapshot.codPos[0]?.codigoPostal, "28100");
});

test("buildNetSnapshot reports missing columns and the headers found", () => {
  assert.throws(
    () => buildNetSnapshot("PROVIN_PK\n1\n", MUNICI, CODPOS),
    /TGTPROVIN: missing column\(s\) PROVIN_CD_ID_PROVINCIA; headers found: PROVIN_PK/,
  );
});

test("buildNetSnapshot separates municipalities without a province", () => {
  const municipi =
    "MUNICI_PK,PROVIN_PK,MUNICI_CD_ID_MUNICIPIO,MUNICI_NO_NOMBRE\n10,9,007,Nowhere\n";
  const { snapshot } = buildNetSnapshot(PROVIN, municipi, CODPOS);
  assert.equal(snapshot.municipios.length, 0);
  assert.equal(snapshot.municipiosSinProvincia.length, 1);
});

test("buildNetSnapshot accepts a semicolon-separated export", () => {
  const provin = "PROVIN_PK;PROVIN_CD_ID_PROVINCIA\n1;28\n";
  const { snapshot } = buildNetSnapshot(provin, MUNICI, CODPOS);
  assert.deepEqual(snapshot.provincias, ["28"]);
});

// end of tests
