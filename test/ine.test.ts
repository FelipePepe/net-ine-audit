import assert from "node:assert/strict";
import test from "node:test";
import { normalizeName, parseTram, parseUpNames } from "../src/ine.ts";

/** TRAM line: municipality at chars 0-5, 37 filler chars, postal code at chars 42-47. */
const tramLine = (municipio: string, cp: string): string =>
  municipio + " ".repeat(37) + cp;

/** UP municipality-level line: '0000000' at chars 5-12, name from char 94. */
const upLine = (municipio: string, name: string): string =>
  municipio + "0000000" + " ".repeat(82) + name;

test("normalizeName moves the trailing article to the front", () => {
  assert.equal(normalizeName("Gineta, La"), "LA GINETA");
  assert.equal(normalizeName("GINETA (LA)"), "LA GINETA");
});

test("parseTram keeps valid pairs and counts rejected rows", () => {
  const tram = Buffer.from(
    [tramLine("28001", "28001"), tramLine("45006", "56662"), "short"].join(
      "\n",
    ),
    "latin1",
  );
  const result = parseTram(tram);
  assert.equal(result.rejected, 2);
  assert.deepEqual([...(result.pairs.get("28001") ?? [])], ["28001"]);
});

test("parseUpNames reads only municipality-level rows", () => {
  const up = Buffer.from(
    [
      upLine("28001", "Alcobendas"),
      "280010000001" + " ".repeat(82) + "Calle",
    ].join("\n"),
    "latin1",
  );
  const names = parseUpNames(up);
  assert.equal(names.size, 1);
  assert.equal(names.get("28001"), "Alcobendas");
});

// end of tests
