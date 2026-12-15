// File type icons (F2). The Material Icon Theme's own SVGs (MIT licence, ./icons/LICENSE), kept in their own colours:
// esad, 15 Dec 2026 11:38 AM, "skip our rule on the file icons, use original". The one place in the app a colour that
// is not a --nw-* token is drawn, and only inside these files. No font, no CDN: each icon is a file in the build.
// One map, from the extension and then the mime to an icon. Excel and CSV share the theme's table sheet, as the
// theme itself does; text and unknown share its plain page.

export const FILE_ICONS = [
  "pdf",
  "word",
  "excel",
  "powerpoint",
  "csv",
  "image",
  "html",
  "archive",
  "text",
  "unknown",
] as const;
export type FileIconKind = (typeof FILE_ICONS)[number];

const url = (name: string) => new URL(`./icons/${name}.svg`, import.meta.url).href;

/** The SVG of each kind. */
export const ICON_URL: Record<FileIconKind, string> = {
  pdf: url("pdf"),
  word: url("word"),
  excel: url("table"),
  powerpoint: url("powerpoint"),
  csv: url("table"),
  image: url("image"),
  html: url("html"),
  archive: url("zip"),
  text: url("document"),
  unknown: url("document"),
};

const BY_EXTENSION: Record<string, FileIconKind> = {
  pdf: "pdf",
  doc: "word",
  docx: "word",
  dotx: "word",
  odt: "word",
  rtf: "word",
  xls: "excel",
  xlsx: "excel",
  xlsm: "excel",
  ods: "excel",
  ppt: "powerpoint",
  pptx: "powerpoint",
  odp: "powerpoint",
  csv: "csv",
  tsv: "csv",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  svg: "image",
  bmp: "image",
  tif: "image",
  tiff: "image",
  heic: "image",
  html: "html",
  htm: "html",
  zip: "archive",
  rar: "archive",
  "7z": "archive",
  tar: "archive",
  gz: "archive",
  txt: "text",
  md: "text",
  log: "text",
};

const BY_MIME: Record<string, FileIconKind> = {
  "application/pdf": "pdf",
  "application/msword": "word",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "word",
  "application/vnd.ms-excel": "excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "excel",
  "application/vnd.ms-powerpoint": "powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "powerpoint",
  "text/csv": "csv",
  "text/html": "html",
  "text/plain": "text",
  "application/zip": "archive",
};

/** The icon of a file: by the extension of its name first, then by its mime; else the plain page. */
export function iconKind(file: { name: string; mime?: string | null }): FileIconKind {
  const dot = file.name.lastIndexOf(".");
  const ext = dot > 0 ? file.name.slice(dot + 1).toLowerCase() : "";
  const byName = BY_EXTENSION[ext];
  if (byName) return byName;
  const mime = (file.mime ?? "").toLowerCase().split(";")[0]?.trim() ?? "";
  if (BY_MIME[mime]) return BY_MIME[mime] as FileIconKind;
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("text/")) return "text";
  return "unknown";
}
