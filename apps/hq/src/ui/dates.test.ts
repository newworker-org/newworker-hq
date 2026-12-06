import { expect, it } from "vitest";
import { monthName, shortDay, stepTime } from "./dates.js";

const in2026 = new Date(2026, 10, 26);

it("a day is written short, with our own names for days and months", () => {
  expect(shortDay("2026-12-03", in2026)).toBe("Per 3 Ara");
  const firsts = Array.from({ length: 12 }, (_, month) =>
    shortDay(`2026-${String(month + 1).padStart(2, "0")}-01`, in2026),
  );
  expect(firsts.join(", ")).toBe(
    "Per 1 Oca, Paz 1 Şub, Paz 1 Mar, Çar 1 Nis, Cum 1 May, Pzt 1 Haz, Çar 1 Tem, Cmt 1 Ağu, Sal 1 Eyl, Per 1 Eki, Paz 1 Kas, Sal 1 Ara",
  );
  const week = Array.from({ length: 7 }, (_, day) => shortDay(`2026-11-2${day + 2}`, in2026));
  expect(week.map((day) => day.slice(0, 3)).join(" ")).toBe("Paz Pzt Sal Çar Per Cum Cmt");
});

it("a day in another year shows the year", () => {
  expect(shortDay("2027-01-08", in2026)).toBe("Cum 8 Oca 2027");
  expect(shortDay("2025-12-31", in2026)).toBe("Çar 31 Ara 2025");
  expect(shortDay("2026-12-31", new Date(2027, 0, 1))).toBe("Per 31 Ara 2026");
});

it("a step's time: the clock today, the day before that, the year in another year", () => {
  const now = new Date(2026, 10, 27, 18, 0, 0);
  expect(stepTime(new Date(2026, 10, 27, 9, 5, 7).toISOString(), now)).toBe("09:05:07");
  expect(stepTime(new Date(2026, 10, 27, 0, 0, 0).toISOString(), now)).toBe("00:00:00");
  expect(stepTime(new Date(2026, 10, 26, 23, 59, 59).toISOString(), now)).toBe("26 Kas");
  expect(stepTime(new Date(2025, 11, 31, 12, 0, 0).toISOString(), now)).toBe("31 Ara 2025");
});

it("a month as the service names it, in our own short names", () => {
  expect(monthName("2026-11")).toBe("Kas");
  expect(monthName("2027-01")).toBe("Oca");
  expect(monthName("2026-12")).toBe("Ara");
});
