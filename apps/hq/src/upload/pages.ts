// How many pages a file has, roughly, for the preflight. A PDF's count is read from the bytes while the file is
// hashed (one pass, a small carry between pieces, nothing held). A PowerPoint or Word file says it in
// docProps/app.xml. Anything else, and a file with no count found, is its size over a rate (config/preflight.yaml).

import { RATES, type Rates } from "./rates.js";
import { inflate, readZip } from "./zip.js";

export type PageKind = "pdf" | "docx" | "pptx" | "xlsx" | "text";

export function kindOfName(name: string): PageKind {
  const ending = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  if (ending === "pdf" || ending === "docx" || ending === "pptx" || ending === "xlsx")
    return ending;
  return "text";
}

const CARRY = 64;
const TOKEN = /\bendobj\b|\b\d+\s+\d+\s+obj\b|\/Type\s*\/Pages(?![A-Za-z])|\/Count\s+(\d+)/g;

/**
 * Finds the largest /Count of a /Type /Pages dictionary. It keeps the state of the object it is in, so a count
 * and a type that sit far apart in one object still meet. A page tree inside a compressed object stream is not
 * seen: then there is no count, and the byte rate is used.
 */
export class PdfCounter {
  private carry = "";
  private inPages = false;
  private count = 0;
  private best = 0;

  feed(chunk: Uint8Array): void {
    let text = "";
    for (let i = 0; i < chunk.length; i += 8192) {
      text += String.fromCharCode(...chunk.subarray(i, Math.min(i + 8192, chunk.length)));
    }
    const whole = this.carry + text;
    const seen = this.carry.length;
    TOKEN.lastIndex = 0;
    for (let m = TOKEN.exec(whole); m !== null; m = TOKEN.exec(whole)) {
      if (m.index + m[0].length <= seen) continue;
      const word = m[0];
      if (word === "endobj") this.close();
      else if (word.endsWith("obj")) {
        this.inPages = false;
        this.count = 0;
      } else if (word.startsWith("/Type")) this.inPages = true;
      else this.count = Math.max(this.count, Number(m[1]));
    }
    this.carry = whole.slice(-CARRY);
  }

  private close(): void {
    if (this.inPages && this.count > this.best) this.best = this.count;
    this.inPages = false;
    this.count = 0;
  }

  /** The count, or null when no page tree was seen. */
  result(): number | null {
    this.close();
    return this.best > 0 ? this.best : null;
  }
}

/** The pages a PowerPoint or Word file says it has, from docProps/app.xml; null when it says none. */
export async function officePages(file: Blob, kind: "docx" | "pptx"): Promise<number | null> {
  try {
    const members = await readZip(file);
    const app = members.find((m) => m.name === "docProps/app.xml");
    if (!app || app.size > 1_000_000) return null;
    let bytes: Uint8Array;
    if (app.method === 0) {
      bytes = new Uint8Array(await file.slice(app.start, app.start + app.size).arrayBuffer());
    } else {
      const reader = inflate({
        zip: file,
        start: app.start,
        compressed: app.compressed,
        size: app.size,
        crc: app.crc,
      }).getReader();
      const parts: Uint8Array[] = [];
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        parts.push(next.value);
      }
      bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) {
        bytes.set(p, at);
        at += p.length;
      }
    }
    const xml = new TextDecoder().decode(bytes);
    const tag = kind === "pptx" ? "Slides" : "Pages";
    const found = new RegExp(`<${tag}>(\\d+)</${tag}>`).exec(xml);
    const n = found ? Number(found[1]) : 0;
    return n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** Pages from the size, at the rate of the file's kind. At least one page. */
export function pagesBySize(name: string, bytes: number, rates: Rates = RATES): number {
  return Math.max(1, Math.ceil(bytes / rates.bytes_per_page[kindOfName(name)]));
}
