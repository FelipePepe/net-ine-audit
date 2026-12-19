/** Picks the separator (comma, semicolon or tab) that appears most often in the header line. */
export function detectSeparator(headerLine: string): string {
  let best = ",";
  let bestCount = 0;
  for (const candidate of [",", ";", "\t"]) {
    const found = headerLine.split(candidate).length - 1;
    if (found > bestCount) {
      best = candidate;
      bestCount = found;
    }
  }
  return best;
}

/** RFC 4180 parser: quoted fields, doubled quotes, CRLF and newlines inside fields. */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const sep = detectSeparator(src.split("\n", 1)[0] ?? "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src.charAt(i);
    if (quoted) {
      if (ch !== '"') {
        field += ch;
      } else if (src.charAt(i + 1) === '"') {
        field += '"';
        i += 1;
      } else {
        quoted = false;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === sep) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src.charAt(i + 1) === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (quoted) throw new Error("CSV ends inside a quoted field");
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

/** Decodes as UTF-8; if that is invalid, decodes as Windows-1252 and returns a warning. */
export function decodeCsv(buffer: Buffer): { text: string; warning?: string } {
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(buffer) };
  } catch {
    return {
      text: new TextDecoder("windows-1252").decode(buffer),
      warning: "Input is not valid UTF-8; decoded as Windows-1252",
    };
  }
}
