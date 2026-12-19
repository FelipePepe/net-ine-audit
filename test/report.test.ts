import assert from "node:assert/strict";
import test from "node:test";
import { csvEscape, formatSummary, toCsv } from "../src/report.ts";
import type { Summary } from "../src/report.ts";

test("csvEscape neutralises formula prefixes", () => {
  assert.equal(csvEscape("=1+1"), "'=1+1");
  assert.equal(csvEscape("@cmd"), "'@cmd");
  assert.equal(csvEscape("\tx"), "'\tx");
});

test("csvEscape quotes commas and doubles quotes", () => {
  assert.equal(csvEscape("a,b"), '"a,b"');
  assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
});

test("toCsv writes the header and one row per finding", () => {
  const csv = toCsv([{ check: "E03", key: "08001", detail: "missing" }]);
  assert.equal(csv, "check,key,detail\nE03,08001,missing\n");
});

test("formatSummary lists counts and findings per check", () => {
  const summary: Summary = {
    zipFile: "caj_esp_072026.zip",
    zipSha256: "abc",
    edition: "072026",
    ine: { pairs: 2, municipalities: 1, rejected: 0 },
    net: null,
    warnings: ["w"],
    findings: { E03: 2 },
  };
  const text = formatSummary(summary);
  assert.match(text, /E03: 2 finding\(s\)/);
  assert.match(text, /WARNING: w/);
});

// end of tests
