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
