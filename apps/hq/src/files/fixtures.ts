// The tree read of Dosyalar, invented ("Örnek"), until the server's `GET files/tree` is merged (S1). Every reply
// follows `filesTreeReply` of packages/contracts. Swapping this for the server is the one line in source.ts.

import { type FilesTreeReply, type FolderLine, filesTreeReply } from "@hq/contracts";

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const who = { id: id(900), name: "Örnek Kurucu" };
const at = (days: number) =>
  new Date(Date.UTC(2026, 11, 14, 9, 0) - days * 86_400_000).toISOString();

type Level = "listed" | "searchable" | "reading" | "read";
const file = (
  n: number,
  path: string,
  name: string,
  mime: string,
  bytes: number,
  read_level: Level,
  days: number,
  more: Partial<{ pages: number; claims: number; health: { code: string; pages?: number }[] }> = {},
) => ({
  id: id(n),
  name,
  state: read_level === "read" ? "read" : "received",
  doc_kind: null,
  claims: more.claims ?? 0,
  needs_you: false,
  path,
  mime,
  bytes,
  pages: more.pages ?? 1,
  created_at: at(days),
  created_by: who,
  links: 0,
  health: more.health ?? [],
  read_level,
});

const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** The files standing at the top of the Brain. */
const TOP = [
  file(1, "", "Örnek sözleşme.pdf", PDF, 1_840_000, "read", 1, { pages: 12, claims: 21 }),
  file(2, "", "Örnek teklif.docx", DOCX, 96_000, "read", 2, { pages: 4, claims: 9 }),
  file(3, "", "Örnek fiyat listesi.xlsx", XLSX, 412_000, "searchable", 3, { claims: 0 }),
  file(4, "", "Örnek tarama.pdf", PDF, 5_200_000, "listed", 4, {
    pages: 7,
    health: [{ code: "needs_ocr" }],
  }),
  file(
    5,
    "",
    "Örnek sunum.pptx",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    3_100_000,
    "reading",
    5,
    { pages: 18 },
  ),
  file(6, "", "Örnek müşteri listesi.csv", "text/csv", 38_000, "read", 6, { claims: 4 }),
];

const folder = (path: string, files: number, bytes: number, faults: number): FolderLine => ({
  path,
  name: path.split("/").at(-1) ?? "",
  files,
  bytes,
  levels: { listed: faults, searchable: Math.max(0, files - faults - 2), reading: 1, read: 1 },
  faults,
});

const REPLY: FilesTreeReply = {
  folder: {
    path: "",
    name: "",
    files: 43,
    bytes: 96_400_000,
    levels: { listed: 6, searchable: 14, reading: 3, read: 20 },
    faults: 3,
  },
  folders: [
    folder("Finans", 12, 24_000_000, 1),
    folder("Hukuk", 9, 31_000_000, 2),
    folder("Satış", 16, 41_400_000, 0),
  ],
  folders_more: false,
  files: TOP.map((f) => ({ ...f })) as FilesTreeReply["files"],
  next: null,
};

/** A Brain with nothing in it yet. */
export const EMPTY_TREE: FilesTreeReply = {
  folder: null,
  folders: [],
  folders_more: false,
  files: [],
  next: null,
};

export const SAMPLE_TREE: FilesTreeReply = filesTreeReply.parse(REPLY);
