import assert from "node:assert/strict";
import test from "node:test";
import { decodeCsv, parseCsv } from "../src/csv.ts";

test("parseCsv detects the semicolon separator", () => {
  assert.deepEqual(parseCsv("A;B\n1;2\n"), [
    ["A", "B"],
    ["1", "2"],
  ]);
});

test("parseCsv detects the tab separator", () => {
  assert.deepEqual(parseCsv("A\tB\n1\t2\n"), [
    ["A", "B"],
    ["1", "2"],
  ]);
});

test("parseCsv reads quoted fields and doubled quotes", () => {
  assert.deepEqual(parseCsv('A,B\n"x, y","say ""hi"""\n'), [
    ["A", "B"],
    ["x, y", 'say "hi"'],
  ]);
});

test("parseCsv handles CRLF and newlines inside fields", () => {
  assert.deepEqual(parseCsv('A,B\r\n"l1\nl2",2\r\n'), [
    ["A", "B"],
    ["l1\nl2", "2"],
  ]);
});

test("decodeCsv accepts UTF-8 without a warning", () => {
  const result = decodeCsv(Buffer.from("Alcalá", "utf8"));
  assert.equal(result.text, "Alcalá");
  assert.equal(result.warning, undefined);
});

test("decodeCsv falls back to Windows-1252 with a warning", () => {
  const result = decodeCsv(Buffer.from([0x41, 0x6c, 0x63, 0x61, 0x6c, 0xe1]));
  assert.equal(result.text, "Alcalá");
  assert.match(result.warning ?? "", /Windows-1252/);
});

// end of tests
