// The preflight, pure: what a pick holds, in the screen's own count, before anything is sent. The service still
// refuses for real, and its answer wins (config/preflight.yaml).

import { MAX_FILE_BYTES } from "@hq/contracts";
import { underNeverLoadNames } from "./never.js";
import { pagesBySize } from "./pages.js";
import { RATES, type Rates } from "./rates.js";

export type Verdict = "read" | "seen" | "unsupported" | "never" | "too_large" | "not_opened";

/** One file of a plan. `pages` is the count found in the file; null when the size has to say it. */
export type PlanFile = {
  key: string;
  name: string;
  path: string;
  bytes: number;
  verdict: Verdict;
  /** Words for a ZIP member that was not opened. */
  detail?: string;
  pages: number | null;
  /** The person took it out of the drop. */
  out: boolean;
  /** A file the Brain already has: its record there, so the screen can open it (G0, 12 Dec). */
  record?: string;
};

const endingOf = (name: string): string =>
  name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";

/** What the screen thinks of a file by its name, its folder and its size. A hash may still turn "read" into "seen". */
export function verdictOf(
  file: { name: string; path: string; bytes: number },
  rates: Rates = RATES,
): Verdict {
  if (file.bytes > MAX_FILE_BYTES) return "too_large";
  const names = [...(file.path === "" ? [] : file.path.split("/")), file.name];
  if (underNeverLoadNames(names) !== null) return "never";
  if (rates.not_read.includes(endingOf(file.name))) return "unsupported";
  return "read";
}

export const pagesOfFile = (f: PlanFile, rates: Rates = RATES): number =>
  f.pages ?? pagesBySize(f.name, f.bytes, rates);

export type Tally = {
  /** Files in the drop, those taken out left out. */
  total: number;
  bytes: number;
  read: number;
  pages: number;
  seen: number;
  unsupported: number;
  never: number;
  tooLarge: number;
  notOpened: number;
  /** Taken out by the person. */
  out: number;
  /** The bytes of the files that will be sent. */
  sendBytes: number;
};

export function tally(files: readonly PlanFile[], rates: Rates = RATES): Tally {
  const t: Tally = {
    total: 0,
    bytes: 0,
    read: 0,
    pages: 0,
    seen: 0,
    unsupported: 0,
    never: 0,
    tooLarge: 0,
    notOpened: 0,
    out: 0,
    sendBytes: 0,
  };
  for (const f of files) {
    if (f.out) {
      t.out += 1;
      continue;
    }
    t.total += 1;
    t.bytes += f.bytes;
    switch (f.verdict) {
      case "read":
        t.read += 1;
        t.pages += pagesOfFile(f, rates);
        t.sendBytes += f.bytes;
        break;
      case "seen":
        t.seen += 1;
        break;
      case "unsupported":
        t.unsupported += 1;
        break;
      case "never":
        t.never += 1;
        break;
      case "too_large":
        t.tooLarge += 1;
        break;
      case "not_opened":
        t.notOpened += 1;
        break;
    }
  }
  return t;
}

export const num = (n: number): string => n.toLocaleString("tr-TR");

/** "3,8 GB", "512 MB", "40 KB". */
export function sizeWords(bytes: number): string {
  const units = [
    ["GB", 1024 ** 3],
    ["MB", 1024 ** 2],
    ["KB", 1024],
  ] as const;
  for (const [unit, size] of units) {
    if (bytes >= size) {
      const v = bytes / size;
      return `${v >= 100 ? Math.round(v).toLocaleString("tr-TR") : (Math.round(v * 10) / 10).toLocaleString("tr-TR")} ${unit}`;
    }
  }
  return `${bytes} B`;
}

/** The plan's sentence: "1.240 dosya, 3,8 GB: 1.180 okunacak (yaklaşık 46.000 sayfa), 52 zaten Beyinde, ...". A part with zero is left out. */
export function sentence(t: Tally): string {
  if (t.total === 0) return "Gönderilecek dosya kalmadı.";
  const parts: string[] = [];
  if (t.read > 0) parts.push(`${num(t.read)} okunacak (yaklaşık ${num(t.pages)} sayfa)`);
  if (t.seen > 0) parts.push(`${num(t.seen)} zaten Beyinde`);
  if (t.unsupported > 0) parts.push(`${num(t.unsupported)} desteklenmeyen olabilir`);
  if (t.never > 0) parts.push(`${num(t.never)} yasak klasörde`);
  if (t.tooLarge > 0) parts.push(`${num(t.tooLarge)} çok büyük`);
  if (t.notOpened > 0) parts.push(`${num(t.notOpened)} açılamayan`);
  return `${num(t.total)} dosya, ${sizeWords(t.bytes)}: ${parts.join(", ")}.`;
}

/**
 * The files the screen holds back by the rule of the brief (a forbidden folder, too large, not opened): they are
 * not sent, so no drop counts them and the review will not list them. Null when there are none.
 */
export function heldBack(t: Tally): string | null {
  const n = t.never + t.tooLarge + t.notOpened;
  if (n === 0) return null;
  const base = `${num(n)} dosya gönderilmeyecek ve incelemede görünmeyecek.`;
  return t.unsupported > 0
    ? `${base} Desteklenmeyen olabilir diyenler yine de gönderilir; Beyin karar verir.`
    : base;
}

/** The ending a Turkish number takes after an apostrophe, in "%18'i": by how the number is said. */
export function accusative(n: number): string {
  // By the last digit; a number that ends in 0 is said by its tens, then its hundreds.
  const byDigit = ["", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"];
  const byTens: Record<number, string> = {
    1: "u",
    2: "si",
    3: "u",
    4: "ı",
    5: "si",
    6: "ı",
    7: "i",
    8: "i",
    9: "ı",
  };
  const last = n % 10;
  if (last !== 0) return byDigit[last] as string;
  const tens = Math.floor(n / 10) % 10;
  if (tens !== 0) return byTens[tens] as string;
  if (n === 0) return "ı";
  const hundreds = Math.floor(n / 100) % 10;
  if (hundreds !== 0) return "ü";
  return "i";
}

export type Estimate = { time: string | null; share: string | null; money: string | null };

const timeWords = (seconds: number): string => {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${num(minutes)} dakika`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${num(hours)} saat`;
  return `${num(Math.round(hours / 24))} gün`;
};

/**
 * The lines that need a measured rate. A rate that is null leaves its line out: nothing is guessed. `cap` is the
 * month's cap in dollars (null: no share line). The dollar figure is for the roles that see money only.
 */
export function estimate(
  pages: number,
  rates: Rates,
  cap: number | null,
  seesMoney: boolean,
): Estimate {
  const seconds = rates.seconds_per_page.value;
  const usd = rates.usd_per_page.value;
  const time =
    seconds === null || pages === 0
      ? null
      : `Tahmini süre ${timeWords((pages * seconds) / Math.max(1, rates.readers))}.`;
  let share: string | null = null;
  let money: string | null = null;
  if (usd !== null && pages > 0) {
    const cost = pages * usd;
    if (cap !== null && cap > 0) {
      const pct = (cost / cap) * 100;
      share =
        pct < 1
          ? "Aylık sınırın %1'inden azı."
          : `Aylık sınırın %${num(Math.round(pct))}'${accusative(Math.round(pct))}.`;
    }
    if (seesMoney) money = `Tahmini maliyet $${cost.toFixed(2)}.`;
  }
  return { time, share, money };
}

/**
 * How many folder names all the files share at the start of their paths: a picked folder puts its own name in front
 * of every file, and counting by that one name would show one folder. The count starts below it.
 */
export function commonDepth(files: readonly PlanFile[]): number {
  const first = files.find((f) => f.path !== "");
  if (!first) return 0;
  const names = first.path.split("/");
  let depth = 0;
  while (
    depth < names.length - 1 &&
    files.every((f) => (f.path.split("/")[depth] ?? "") === names[depth])
  ) {
    depth += 1;
  }
  return depth;
}

/** The folder a path counts under: its name at `depth`, or "" for a file that sits higher. */
export const folderAt = (path: string, depth: number): string => path.split("/")[depth] ?? "";

export type FolderCount = { name: string; count: number; out: number };

/** The top folders with their counts, the largest first. Files in no folder are one group with the name "". */
export function folders(files: readonly PlanFile[]): FolderCount[] {
  const depth = commonDepth(files);
  const by = new Map<string, FolderCount>();
  for (const f of files) {
    const name = folderAt(f.path, depth);
    const row = by.get(name) ?? { name, count: 0, out: 0 };
    row.count += 1;
    if (f.out) row.out += 1;
    by.set(name, row);
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "tr"));
}
