// A copy of config/preflight.yaml: the app cannot read the file, so it carries what it needs. A test
// (preflight.test.ts) holds this copy to the file. The time and cost rates stay null here: Ekle's foot reads the
// measured ones from GET /api/upload-rates (F5.1).

export type Rate = { value: number | null; measured_on: string | null; source: string | null };

export type Rates = {
  not_read: readonly string[];
  bytes_per_page: Record<"pdf" | "docx" | "pptx" | "xlsx" | "text", number>;
  seconds_per_page: Rate;
  usd_per_page: Rate;
  readers: number;
};

export const RATES: Rates = {
  not_read: [
    "doc",
    "xls",
    "ppt",
    "rtf",
    "odt",
    "ods",
    "odp",
    "pages",
    "numbers",
    "key",
    "exe",
    "dll",
    "bin",
    "iso",
    "dmg",
    "msi",
    "7z",
    "rar",
    "tar",
    "gz",
    "tgz",
    "bz2",
    "xz",
    "mp3",
    "wav",
    "m4a",
    "mp4",
    "mov",
    "avi",
    "mkv",
    "psd",
    "ai",
    "sketch",
    "dwg",
    "db",
    "sqlite",
  ],
  bytes_per_page: { pdf: 4300, docx: 2500, pptx: 1500, xlsx: 2500, text: 3000 },
  seconds_per_page: { value: null, measured_on: null, source: null },
  usd_per_page: { value: null, measured_on: null, source: null },
  readers: 3,
};
