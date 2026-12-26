// Days and hours in words. A day comes as "2027-01-14", a moment as an ISO text with its zone. Everything is said in
// Istanbul's time, wherever the reader is: that is the time both sides agreed on.

const MONTHS = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];
const DAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
const SHORT = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];
const DAY_MS = 86_400_000;
export const ZONE = "Europe/Istanbul";

const parts = (day: string) => {
  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
  return { y, m, d };
};
const at = (day: string) => {
  const { y, m, d } = parts(day);
  return Date.UTC(y, m - 1, d);
};
export const weekday = (day: string) => new Date(at(day)).getUTCDay();
export const addDays = (day: string, n: number) =>
  new Date(at(day) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY_MS);

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
/** A moment as its day and hour in Istanbul: { day: "2027-01-05", time: "10.00" }. */
export function placeInTime(moment: string): { day: string; time: string } {
  const found = Object.fromEntries(
    clock.formatToParts(new Date(moment)).map((p) => [p.type, p.value]),
  );
  return {
    day: `${found.year}-${found.month}-${found.day}`,
    time: `${found.hour}.${found.minute}`,
  };
}

/** "14 Ocak" */
export const dayMonth = (day: string) => `${parts(day).d} ${MONTHS[parts(day).m - 1]}`;
/** "14 Ocak 2027, Perşembe" */
export const fullDay = (day: string) => `${dayMonth(day)} ${parts(day).y}, ${DAYS[weekday(day)]}`;
/** "Per 14" */
export const shortDay = (day: string) => `${SHORT[weekday(day)]} ${parts(day).d}`;
/** "21.12.2026", for a row of a table. */
export const fullDate = (day: string) => day.split("-").reverse().join(".");
/** "09:00" and "18:00": "09.00 ile 18.00 arası". */
export const between = ({ from, until }: { from: string; until: string }) =>
  `${from} ile ${until} arası`.replaceAll(":", ".");
export const dayName = (day: string) => DAYS[weekday(day)] ?? "";
export const dayNumber = (day: string) => parts(day).d;
export const monthOf = (day: string) => MONTHS[parts(day).m - 1] ?? "";
export const yearOf = (day: string) => parts(day).y;

/** How far a day is: "Bugün", "Yarın", "12 gün kaldı", "3 gün geçti". */
export function howFar(day: string, today: string): string {
  const n = daysBetween(today, day);
  if (n === 0) return "Bugün";
  if (n === 1) return "Yarın";
  return n > 0 ? `${n} gün kaldı` : `${-n} gün geçti`;
}

/** Public holidays that keep their day every year. The moving ones come with the calendar (round 4). */
const CLOSED = ["01-01", "04-23", "05-01", "05-19", "07-15", "08-30", "10-29"];
export const isWorkday = (day: string) =>
  ![0, 6].includes(weekday(day)) && !CLOSED.includes(day.slice(5));

const inMinutes = (time: string) => {
  const [h = 0, m = 0] = time.split(/[.:]/).map(Number);
  return h * 60 + m;
};
/**
 * The day and the hour that lie so many working minutes on, as the service counts them (answer_due): the clock stands
 * still outside the working hours and on a weekend. Holidays are not known there either (hub_answer_due in the database),
 * so a file and a request sent together say the same hour. `time`: "14.40".
 */
export function addWorking(
  day: string,
  time: string,
  minutes: number,
  hours: { from: string; until: string },
): { day: string; time: string } {
  const from = inMinutes(hours.from);
  const until = inMinutes(hours.until);
  let at = Math.max(inMinutes(time), from);
  let left = until > from ? minutes : 0;
  const works = (one: string) => ![0, 6].includes(weekday(one));
  while (!works(day) || at + left > until) {
    if (works(day)) left -= Math.max(0, until - at);
    day = addDays(day, 1);
    at = from;
  }
  const two = (n: number) => String(n).padStart(2, "0");
  return { day, time: `${two(Math.floor((at + left) / 60))}.${two((at + left) % 60)}` };
}

/** The Monday of a day's week. */
export const mondayOf = (day: string) => addDays(day, -((weekday(day) + 6) % 7));
