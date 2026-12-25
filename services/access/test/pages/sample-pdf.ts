// PDFs for the tests, written here line by line: invented words, and no file of anybody else. Each is as small as such a file
// can be, so what a test is about can be read off its code.

import { createDeflate, deflateSync } from "node:zlib";

/** The Turkish letters a plain font doesn't know, each on a place of its own. */
const LETTERS: Record<string, [number, string]> = {
  ...{ ş: [128, "scedilla"], Ş: [129, "Scedilla"], ğ: [130, "gbreve"], Ğ: [131, "Gbreve"] },
  ...{ ı: [132, "dotlessi"], İ: [133, "Idotaccent"] },
};
const coded = (words: string) =>
  Buffer.from(
    [...words].map((c) => LETTERS[c]?.[0] ?? c.charCodeAt(0)).map((n) => (n > 255 ? 63 : n)),
  );
const written = (words: string) => `<${coded(words).toString("hex")}>`;

/** Words that belong to the file itself are written in another way than those on its pages. */
const about = (words: string) => `<feff${Buffer.from(words, "utf16le").swap16().toString("hex")}>`;

/** A file out of its objects, the first of which is its catalog. */
export function pdfOf(objects: readonly (string | Buffer)[], info = ""): Buffer {
  const all = info ? [...objects, info] : objects;
  const parts: Buffer[] = [Buffer.from("%PDF-1.7\n")];
  const places: number[] = [];
  let size = parts[0]?.length ?? 0;
  const add = (part: Buffer) => {
    parts.push(part);
    size += part.length;
  };
  all.forEach((o, i) => {
    places.push(size);
    add(
      Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(o), Buffer.from("\nendobj\n")]),
    );
  });
  const from = size;
  const lines = places.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("");
  const end = info ? ` /Info ${all.length} 0 R` : "";
  add(
    Buffer.from(
      `xref\n0 ${all.length + 1}\n0000000000 65535 f \n${lines}trailer\n<< /Size ${all.length + 1} /Root 1 0 R${end} >>\nstartxref\n${from}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(parts);
}
export const packed = (content: string | Buffer, more = "") =>
  framed(deflateSync(content, { level: 9 }), more);
const framed = (body: Buffer, more = "") =>
  Buffer.concat([
    Buffer.from(`<< /Length ${body.length} /Filter /FlateDecode${more} >>\nstream\n`),
    ...[body, Buffer.from("\nendstream")],
  ]);

const FONT = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [128 ${Object.values(
  LETTERS,
)
  .map(([, name]) => `/${name}`)
  .join(" ")}] >> >>`;

/** What draws the lines of a page. A line that is "" leaves the space of one. */
export const drawn = (lines: readonly string[]) =>
  `BT /F1 12 Tf 50 780 Td ${lines.map((l) => `${l ? `${written(l)} Tj ` : ""}0 -14 Td`).join(" ")} ET`;

/** A file whose pages each run what is given. Links of a page: addresses it points to. */
export function fileOf(
  contents: readonly (string | Buffer)[],
  o: { info?: Record<string, string>; link?: string; script?: string } = {},
): Buffer {
  return fileWith(
    contents.map((c) => packed(c)),
    o,
  );
}
function fileWith(
  contents: readonly Buffer[],
  o: { info?: Record<string, string>; link?: string; script?: string } = {},
): Buffer {
  const kids = contents.map((_, i) => `${4 + 2 * i} 0 R`).join(" ");
  const does = o.script ? ` /OpenAction << /S /JavaScript /JS ${written(o.script)} >>` : "";
  const link = o.link
    ? ` /Annots [<< /Type /Annot /Subtype /Link /Rect [0 0 595 842] /A << /S /URI /URI ${written(o.link)} >> >>]`
    : "";
  const info = Object.entries(o.info ?? {}).map(([k, v]) => `/${k} ${about(v)}`);
  return pdfOf(
    [
      `<< /Type /Catalog /Pages 2 0 R${does} >>`,
      `<< /Type /Pages /Count ${contents.length} /Kids [${kids}] >>`,
      FONT,
      ...contents.flatMap((c, i) => [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >>${link} /Contents ${5 + 2 * i} 0 R >>`,
        c,
      ]),
    ],
    info.length > 0 ? `<< ${info.join(" ")} >>` : "",
  );
}
/** Words in lines that fit on the paper. What stands beside it nobody sees, and the reader leaves it out. */
export const wrapped = (words: string) =>
  words.match(/.{1,80}(?= |$)/g)?.map((l) => l.trim()) ?? [];
/** A file with the words of each page. */
export const wordsFile = (
  pages: readonly (readonly string[])[],
  o: Parameters<typeof fileOf>[1] = {},
) => fileOf(pages.map(drawn), o);

/** A page that is one large picture, like something out of a scanner. */
export const pictureFile = () =>
  pdfOf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /P 5 0 R >> >> /Contents 4 0 R >>",
    packed("595 0 0 842 0 0 cm /P Do"),
    packed(
      Buffer.alloc(64 * 64, 200),
      " /Type /XObject /Subtype /Image /Width 64 /Height 64 /ColorSpace /DeviceGray /BitsPerComponent 8",
    ),
  ]);

/** Spaces without end: about a thousandth of it as a file. */
export async function bomb(gigabytes: number): Promise<Buffer> {
  const spaces = Buffer.alloc(1 << 26, " ");
  const out = createDeflate({ level: 9 });
  const parts: Buffer[] = [];
  out.on("data", (part: Buffer) => parts.push(part));
  for (let i = 0; i < 16 * gigabytes; i += 1)
    await new Promise<void>((go) => out.write(spaces, () => go()));
  await new Promise<void>((go) => out.end(() => go()));
  return fileWith([framed(Buffer.concat(parts))]);
}

/** Lists of pages inside lists of pages, so many deep, and one page at the end. */
export const nested = (deep: number) =>
  pdfOf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    ...Array.from({ length: deep }, (_, i) => `<< /Type /Pages /Count 1 /Kids [${i + 3} 0 R] >>`),
    `<< /Type /Page /Parent ${deep + 1} 0 R /MediaBox [0 0 595 842] >>`,
  ]);

/** A file whose list of parts names itself as the one before. */
export const round = () => {
  const file = wordsFile([["Örnek"]]).toString("latin1");
  const from = /startxref\n(\d+)/.exec(file)?.[1];
  return Buffer.from(file.replace("/Root 1 0 R", `/Root 1 0 R /Prev ${from}`), "latin1");
};
