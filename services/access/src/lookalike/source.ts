// A source file as text (task B1b). Markdown, YAML and plain text are taken as they are; HTML
// becomes Markdown that keeps its shape (headings, lists, tables, the order of sections); a PDF goes
// through `pdftotext -layout` (the program, no shell). The text is data, never instructions.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
};
const unentity = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(Number.parseInt(n, 16)))
    .replace(/&[a-z]+;|&#39;/gi, (m) => ENTITIES[m.toLowerCase()] ?? m);

/** HTML to Markdown, by plain rules: enough to keep the shape, not a full parser. */
export function htmlToMarkdown(html: string): string {
  let s = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1>/gi, "");
  s = s.replace(
    /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi,
    (_, n: string, t: string) => `\n\n${"#".repeat(Number(n))} ${t}\n\n`,
  );
  s = s.replace(/<li\b[^>]*>/gi, "\n- ").replace(/<\/(ul|ol)>/gi, "\n");
  s = s
    .replace(/<\/t[dh]>\s*/gi, " | ")
    .replace(/<tr\b[^>]*>/gi, "\n| ")
    .replace(/<\/tr>/gi, "\n");
  s = s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|header|footer|table|blockquote)>/gi, "\n\n");
  s = s.replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, h: string, t: string) =>
    /^https?:/.test(h) ? `[${t}](${h})` : t,
  );
  s = s.replace(/<[^>]+>/g, "");
  s = unentity(s)
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return `${s}\n`;
}

export type Source = { path: string; ext: string; text: string; sha256: string; bytes: number };

export async function readSource(path: string): Promise<Source> {
  const buf = await readFile(path);
  const ext = extname(path).toLowerCase();
  const sha256 = createHash("sha256").update(buf).digest("hex");
  let text: string;
  if (ext === ".pdf") {
    const out = await run("pdftotext", ["-layout", "-enc", "UTF-8", path, "-"], {
      maxBuffer: 256 * 1024 * 1024,
    });
    text = out.stdout.replace(/\f/g, "\n\n");
  } else if (ext === ".html" || ext === ".htm") {
    text = htmlToMarkdown(buf.toString("utf8"));
  } else {
    text = buf.toString("utf8");
  }
  return { path, ext, text: text.normalize("NFC"), sha256, bytes: buf.length };
}
