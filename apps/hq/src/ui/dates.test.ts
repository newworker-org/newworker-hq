import { expect, it } from "vitest";
import { shortDay } from "./dates.js";

const in2026 = new Date(2026, 10, 26);

it("a day is written short, with our own names for days and months", () => {
  expect(shortDay("2026-12-03", in2026)).toBe("Thu 3 Dec");
  const firsts = Array.from({ length: 12 }, (_, month) =>
    shortDay(`2026-${String(month + 1).padStart(2, "0")}-01`, in2026),
  );
  expect(firsts.join(", ")).toBe(
    "Thu 1 Jan, Sun 1 Feb, Sun 1 Mar, Wed 1 Apr, Fri 1 May, Mon 1 Jun, Wed 1 Jul, Sat 1 Aug, Tue 1 Sep, Thu 1 Oct, Sun 1 Nov, Tue 1 Dec",
  );
  const week = Array.from({ length: 7 }, (_, day) => shortDay(`2026-11-2${day + 2}`, in2026));
  expect(week.map((day) => day.slice(0, 3)).join(" ")).toBe("Sun Mon Tue Wed Thu Fri Sat");
});

it("a day in another year shows the year", () => {
  expect(shortDay("2027-01-08", in2026)).toBe("Fri 8 Jan 2027");
  expect(shortDay("2025-12-31", in2026)).toBe("Wed 31 Dec 2025");
  expect(shortDay("2026-12-31", new Date(2027, 0, 1))).toBe("Thu 31 Dec 2026");
});
