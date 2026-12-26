// A day as one types it: "14 Ocak", "14 oca 2027", "14.1", "14.01.2027". Without a year it is the next one to come.

import { dayMonth, monthOf } from "../dates.js";

const low = (text: string) => text.toLocaleLowerCase("tr");
const MONTHS = Array.from({ length: 12 }, (_, i) =>
  low(monthOf(`2027-${String(i + 1).padStart(2, "0")}-01`)),
);
const two = (n: number) => String(n).padStart(2, "0");

export function dayFrom(text: string, today: string): string | null {
  const said = low(text.trim());
  if (/^\d{4}-\d{2}-\d{2}$/.test(said)) return real(said);
  const found = /^(\d{1,2})[.\s/]+(\d{1,2}|\p{L}{3,})\.?(?:[.\s/]+(\d{4}))?$/u.exec(said);
  if (!found) return null;
  const [, d = "", m = "", y] = found;
  const month = /^\d/.test(m) ? Number(m) : MONTHS.findIndex((one) => one.startsWith(m)) + 1;
  if (month < 1 || month > 12) return null;
  const on = (year: string | number) => real(`${year}-${two(month)}-${two(Number(d))}`);
  if (y) return on(y);
  const year = Number(today.slice(0, 4));
  // 29 February may not come before the leap year.
  for (let i = 0; i < 9; i++) {
    const day = on(year + i);
    if (day && day >= today) return day;
  }
  return null;
}

/** A day the calendar has. */
const real = (day: string) => {
  const at = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(day) ? day : null;
};

/** As it is written into the field. */
export const written = (day: string, today: string) =>
  day.slice(0, 4) === today.slice(0, 4) ? dayMonth(day) : `${dayMonth(day)} ${day.slice(0, 4)}`;
