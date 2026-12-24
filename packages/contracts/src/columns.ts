// How a column of each database type is read (the list at the top of tables.ts). Shared by tables.ts and customer.ts.

import { z } from "zod";

export const uuid = z.guid();
export const text = z.string();
export const int = z.number().int();
export const bool = z.boolean();
export const timestamp = z.preprocess((v) => (typeof v === "string" ? new Date(v) : v), z.date());
// The local parts of the Date are the date: the driver builds it at local midnight.
const localDay = (d: Date) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((part, i) => String(part).padStart(i === 0 ? 4 : 2, "0"))
    .join("-");
export const dateOnly = z.preprocess(
  (v) => (v instanceof Date && !Number.isNaN(v.getTime()) ? localDay(v) : v),
  z.iso.date(),
);
export const fromText = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v);
export const numeric = z.preprocess(fromText, z.number());
export const bigint = z.preprocess(fromText, z.number().int());
export const jsonObject = z.record(z.string(), z.unknown());
