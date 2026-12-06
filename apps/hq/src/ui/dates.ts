// Days in words. The names are our own: the browser's change between versions ("Sept", "Sep").

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-03" becomes "Thu 3 Dec". In another year than this one: "Fri 8 Jan 2027". */
export function shortDay(day: string, today = new Date()): string {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  const weekday = DAYS[new Date(Date.UTC(year, month - 1, date)).getUTCDay()];
  const tail = year === today.getFullYear() ? "" : ` ${year}`;
  return `${weekday} ${date} ${MONTHS[month - 1]}${tail}`;
}

const two = (n: number) => String(n).padStart(2, "0");

/**
 * When a step happened, in the browser's own time: "14:02:07" today, "26 Nov" on another day
 * this year, "26 Nov 2025" in another year.
 */
export function stepTime(moment: string, now = new Date()): string {
  const at = new Date(moment);
  if (at.toDateString() === now.toDateString()) {
    return `${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`;
  }
  const tail = at.getFullYear() === now.getFullYear() ? "" : ` ${at.getFullYear()}`;
  return `${at.getDate()} ${MONTHS[at.getMonth()]}${tail}`;
}

const AYLAR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

/** "2026-11" becomes "Kas". The months the caps count are calendar months in UTC. */
export function monthName(month: string): string {
  return AYLAR[Number(month.slice(5, 7)) - 1] ?? month;
}

/** "3 Ara": the day of a moment in the browser's own time, with the Turkish month. */
export function trDay(moment: string): string {
  const at = new Date(moment);
  return `${at.getDate()} ${AYLAR[at.getMonth()]}`;
}
