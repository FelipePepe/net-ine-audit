import { extractByName, readZipEntries } from "./zip.ts";
import type { IneRow, Reference } from "./types.ts";

/*
 * INE side (source of truth). Provenance: parseTram, parseUpNames and normalizeName are
 * copied from ds-codigos-postales-ine-es/audit/export-ine-reference.ts.
 * TRAM fixed width: municipality at chars 0-5, postal code at chars 42-47.
 * UP municipality rows have '0000000' at chars 5-12 and the name from char 94 (latin1).
 */
export interface TramResult {
  pairs: Map<string, Set<string>>;
  rejected: number;
}

const ARTICLES = "El|La|Los|Las|L'|Les|Els|A|O|As|Os|Es|Sa|Ses";
const COMMA_ARTICLE = new RegExp(`^(.+), (${ARTICLES})$`, "i");
const PAREN_ARTICLE = new RegExp(`^(.+) \\((${ARTICLES})\\)$`, "i");

export function normalizeName(name: string): string {
  const trimmed = name.trim();
  const m = COMMA_ARTICLE.exec(trimmed) ?? PAREN_ARTICLE.exec(trimmed);
  const reordered = m ? `${m[2]} ${m[1]}` : trimmed;
  return reordered
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/'/g, " ")
    .replace(/\*/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

const isDigits = (buf: Buffer, from: number, to: number): boolean => {
  for (let i = from; i < to; i += 1) {
    const b = buf[i];
    if (b === undefined || b < 0x30 || b > 0x39) return false;
  }
  return true;
};

const validProvince = (code: string): boolean => code >= "01" && code <= "52";

export function parseTram(tram: Buffer): TramResult {
  const pairs = new Map<string, Set<string>>();
  let rejected = 0;
  for (let start = 0; start < tram.length;) {
    let end = tram.indexOf(0x0a, start);
    if (end === -1) end = tram.length;
    if (end > start) {
      if (
        end - start < 47 ||
        !isDigits(tram, start, start + 5) ||
        !isDigits(tram, start + 42, start + 47)
      ) {
        rejected += 1;
      } else {
        const municipio = tram.toString("latin1", start, start + 5);
        const cp = tram.toString("latin1", start + 42, start + 47);
        if (
          !validProvince(municipio.slice(0, 2)) ||
          !validProvince(cp.slice(0, 2))
        ) {
          rejected += 1;
        } else {
          let set = pairs.get(municipio);
          if (!set) {
            set = new Set<string>();
            pairs.set(municipio, set);
          }
          set.add(cp);
        }
      }
    }
    start = end + 1;
  }
  return { pairs, rejected };
}

export function parseUpNames(up: Buffer): Map<string, string> {
  const names = new Map<string, string>();
  for (const line of up.toString("latin1").split("\n")) {
    if (line.slice(5, 12) !== "0000000") continue;
    const name = line.slice(94).replace(/\r$/, "").trim();
    if (name === "")
      throw new Error(`UP municipality ${line.slice(0, 5)} has no name`);
    names.set(line.slice(0, 5), name);
  }
  return names;
}

export function buildReference(zipBuffer: Buffer): Reference {
  const entries = readZipEntries(zipBuffer);
  const { pairs, rejected } = parseTram(
    extractByName(zipBuffer, entries, /(^|\/)TRAM/),
  );
  const names = parseUpNames(extractByName(zipBuffer, entries, /(^|\/)UP/));
  const rows: IneRow[] = [];
  for (const [municipioId, cps] of pairs) {
    if (!names.has(municipioId))
      throw new Error(
        `Municipality ${municipioId} is in TRAM but has no name in UP`,
      );
    for (const codigoPostal of cps) rows.push({ municipioId, codigoPostal });
  }
  rows.sort(
    (a, b) =>
      a.municipioId.localeCompare(b.municipioId) ||
      a.codigoPostal.localeCompare(b.codigoPostal),
  );
  return { pairs: rows, names, rejected };
}
