// How the workspace writes a time, a sum and a count. One place, so the same thing is never written in two ways.
// Times are the company's (Istanbul), whatever the machine says.

import { addDays, daysBetween, placeInTime } from "../hub/dates.js";

const two = (n: number) => String(n).padStart(2, "0");

/** "23.12.2026" */
export function date(moment: string): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(moment) ? moment : placeInTime(moment).day;
  const [y, m, d] = day.split("-");
  return `${d}.${m}.${y}`;
}
/** "14.05" */
export const clock = (moment: string) => placeInTime(moment).time;
/** "bugün 14.05", "dün 09.12", "23.12.2026" */
export function when(moment: string, now = new Date()): string {
  const { day, time } = placeInTime(moment);
  const today = placeInTime(now.toISOString()).day;
  if (day === today) return `bugün ${time}`;
  if (day === addDays(today, -1)) return `dün ${time}`;
  return date(day);
}
/** How long something has stood: "12 dk", "3 saat", "6 gün". */
export function since(moment: string, now = new Date()): string {
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(moment)) / 60_000));
  if (minutes < 60) return `${Math.max(1, minutes)} dk`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} saat`;
  return `${Math.round(minutes / (24 * 60))} gün`;
}
/** How long a piece of work took: "40 sn", "17 dk", "1 sa 05 dk". */
export function lasted(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} sn`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} dk`;
  return `${Math.floor(minutes / 60)} sa ${two(minutes % 60)} dk`;
}
/** Is a day behind today? */
export const past = (day: string, now = new Date()) =>
  daysBetween(day, placeInTime(now.toISOString()).day) > 0;

const amount = (n: number, places: number) =>
  n.toLocaleString("tr-TR", { minimumFractionDigits: places, maximumFractionDigits: places });
/** "2,82 $", "120 $" */
export const usd = (n: number) => `${amount(n, Number.isInteger(n) ? 0 : 2)} $`;
/** "15,01 / 120 $": spent of a limit. */
export const usdOf = (n: number, of: number) =>
  `${amount(n, Number.isInteger(n) ? 0 : 2)} / ${usd(of)}`;
/** "1.284" */
export const count = (n: number) => n.toLocaleString("tr-TR");
/** "%62", or a dash when there is nothing to divide by. */
export const share = (part: number, of: number) =>
  of > 0 ? `%${Math.round((part / of) * 100)}` : "–";
