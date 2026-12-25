// The program that opens a stranger's PDF, and nothing else (pdf.ts starts it, one for each file). The file comes in on its
// input. What it says goes out line by line, so what was read counts also when it is stopped. It is plain JavaScript,
// because node runs it as it stands, and the image has it as one file of its own (infra/test/Dockerfile).
//
// It draws nothing, runs nothing out of the file and follows none of its links: it doesn't even tell them.

import * as worker from "pdfjs-dist/legacy/build/pdf.worker.mjs";

// Only drawing needs these, and it asks for them when it starts.
for (const name of ["DOMMatrix", "ImageData", "Path2D"]) globalThis[name] ??= class {};
// Its own second program would be read from a file. This one has no other file.
globalThis.pdfjsWorker = worker;
const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");

const say = (what) => new Promise((go) => process.stdout.write(`${JSON.stringify(what)}\n`, go));
/** No sign that isn't one of a text. What divides the pages of a file is ours to write. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: these are the ones to take out
const clean = (words) => words.replace(/[\u0000-\u001f\u007f]+/g, " ");

/** The lines of a page as sentences and paragraphs: a line ends where the paper ends, and not where a sentence does. */
function textOf(items) {
  const lines = [];
  let line = { text: "", y: null, size: 0 };
  for (const item of items) {
    if (typeof item.str !== "string") continue;
    line.text += item.str;
    if (item.str.trim() !== "") {
      line.y ??= item.transform[5];
      line.size = Math.max(line.size, item.height);
    }
    if (!item.hasEOL) continue;
    lines.push(line);
    line = { text: "", y: null, size: 0 };
  }
  lines.push(line);
  // Pieces, put together at the end: to look at the end of one long text at every line takes longer with every line.
  const out = [];
  let last = null;
  for (const l of lines) {
    const text = clean(l.text).replace(/ +/g, " ").trim();
    if (text === "") continue;
    if (last !== null) {
      const before = last.text;
      const down = last.y - l.y;
      const isNew =
        /[.:;!?…]["”’)]?$/.test(before) ||
        /^([•·▪◦–—*-]|\d+[.)]) /.test(text) ||
        // The next column, a wider gap, or letters of another size.
        down <= 0 ||
        down > 1.7 * last.size ||
        Math.abs(l.size - last.size) > 0.15 * last.size;
      // A word that is cut at the end of its line goes on without a space.
      out.push(isNew ? "\n" : /\p{L}-$/u.test(before) ? "" : " ");
    }
    out.push(text);
    last = { ...l, text };
  }
  return out.join("");
}

/** "D:20260703…" as a day. Null: there is no such day. */
function dayOf(date) {
  const [, y, m, d] = /^D:(\d{4})(\d\d)(\d\d)/.exec(String(date ?? "")) ?? [];
  if (y === undefined) return null;
  const at = new Date(`${y}-${m}-${d}T00:00:00Z`);
  const day = Number.isNaN(at.getTime()) ? "" : at.toISOString().slice(0, 10);
  return day === `${y}-${m}-${d}` ? day : null;
}
/** Its own title. What the program that made it wrote there is none. */
function titleOf(title) {
  const words = clean(String(title ?? ""))
    .trim()
    .slice(0, 300);
  const isMade = /^(microsoft|untitled|ads[ıi]z)|\.(docx?|pptx?|xlsx?|indd|pdf|ai)$/i.test(words);
  return isMade || !/\p{L}{2}/u.test(words) ? null : words;
}

const [pagesMost, charsMost] = process.argv.slice(2).map(Number);
const parts = [];
for await (const part of process.stdin) parts.push(part);
try {
  const doc = await getDocument({
    data: new Uint8Array(Buffer.concat(parts)),
    // Nothing is drawn, so no font, no picture and no file beside it is needed.
    ...{ disableFontFace: true, useSystemFonts: false, useWorkerFetch: false, enableXfa: false },
    ...{ isOffscreenCanvasSupported: false, isImageDecoderSupported: false, verbosity: 0 },
  }).promise;
  const { info } = await doc.getMetadata().catch(() => ({ info: {} }));
  const changed = dayOf(info?.ModDate) ?? dayOf(info?.CreationDate);
  await say({ of: doc.numPages, title: titleOf(info?.Title), changed });
  let left = charsMost;
  for (let n = 1; n <= Math.min(doc.numPages, pagesMost) && left > 0; n += 1) {
    const page = await doc.getPage(n);
    const text = textOf((await page.getTextContent()).items).slice(0, left);
    left -= text.length + 1;
    await say({ text });
    page.cleanup();
  }
  await say({ end: true });
} catch {
  // Broken, or locked with a word nobody told us. What was said before counts.
}
process.exit(0);
