// Two more invented customers, for the preview only: one with six products, where the plan is full and everything that can
// happen to a stage has happened, and one with none. They are made from the contract's sample answers, so their people and
// meetings are the same.

import type { HubPerson, HubStage, HubStageShort } from "@hq/contracts";
import type { Customer } from "./played.js";

type Line = {
  name: string;
  /** The day of the plan, and the agreed one when it moved. */
  days: [string, string?];
  state?: HubStage["state"];
  asked?: string;
  ready?: number;
};
type Spec = { product: string; line: string; start: string; stages: Line[] };

const done = (name: string, first: string, agreed?: string): Line => ({
  name,
  days: [first, agreed],
  state: "done",
});
const SIX: Spec[] = [
  {
    product: "newmill",
    line: "Teklif arşivi",
    start: "2026-06-01",
    stages: [
      done("Kapsam onayı", "2026-06-05"),
      done("Örnek klasör", "2026-06-19"),
      done("Tüm arşiv", "2026-07-17", "2026-07-24"),
      done("Kabul", "2026-07-31"),
    ],
  },
  {
    product: "newengine",
    line: "Satış ve satın alma bölümleri",
    start: "2026-07-20",
    stages: [
      done("Kapsam ve kaynaklar", "2026-07-24"),
      done("İlk bölüm", "2026-08-14"),
      done("İkinci bölüm", "2026-10-16", "2026-10-30"),
      { name: "Kabul", days: ["2026-12-30"], state: "asked", ready: 100 },
    ],
  },
  {
    product: "newshift",
    line: "Haftalık fiyat raporu",
    start: "2026-09-07",
    stages: [
      done("Hedef ve kaynaklar", "2026-09-11"),
      done("İlk rapor", "2026-09-25"),
      { name: "Bayi fiyatları", days: ["2026-12-11", "2026-12-18"], state: "working", ready: 80 },
      { name: "Kesintisiz çalışma", days: ["2027-01-22"] },
      { name: "Kabul", days: ["2027-02-19"] },
    ],
  },
  {
    product: "newshift",
    line: "Teklif hazırlama ekibi",
    start: "2026-11-02",
    stages: [
      done("Hedef ve kaynaklar", "2026-11-06"),
      {
        name: "İlk teklif taslağı",
        days: ["2027-01-06"],
        state: "working",
        ready: 40,
        asked: "2027-01-13",
      },
      { name: "Onay akışı", days: ["2027-02-12"] },
      { name: "Kabul", days: ["2027-03-19"] },
    ],
  },
  {
    product: "newfleet",
    line: "8.400 ürün sayfası",
    start: "2026-12-14",
    stages: [
      done("Örnek 50 sayfa", "2026-12-18"),
      { name: "İlk 1.000 sayfa", days: ["2026-12-31"], state: "working", ready: 70 },
      { name: "4.000 sayfa", days: ["2027-01-05"] },
      { name: "Tüm sayfalar", days: ["2027-01-08"] },
      { name: "Kabul", days: ["2027-01-15"] },
    ],
  },
  {
    product: "newkeep",
    line: "Kendi yapay zekâ merkezi",
    start: "2027-01-18",
    stages: [
      { name: "Yer ve donanım", days: ["2027-02-05"] },
      { name: "Kiralık deneme", days: ["2027-02-26"], state: "dropped" },
      { name: "Kurulum", days: ["2027-04-30"] },
      { name: "Kabul", days: ["2027-06-25"] },
    ],
  },
];

let made = 0;
const id = () => `00000000-0000-4000-8000-${String(++made).padStart(12, "0")}`;

function stageOf(line: Line, order: number, no: number, by: HubPerson, me: HubPerson, of: Spec) {
  const [first, agreed] = line.days;
  const state = line.state ?? "planned";
  const closed = state === "done" || state === "dropped";
  const at = "2026-12-22T10:00:00+03:00";
  const day = (date: string, state: "first" | "accepted" | "asked", reason: string | null) => ({
    ...{ id: id(), date, state, reason, asked_by: by, asked_at: at, note: null },
    ...{ answered_by: state === "accepted" ? me : null },
    ...{ answered_at: state === "accepted" ? at : null },
  });
  const short: HubStageShort = {
    ...{ id: id(), no, order, name: line.name, state },
    ...{ date: agreed ?? first, first_date: first, asked_date: line.asked ?? null },
    closed_on: state === "dropped" ? "2026-12-21" : closed ? (agreed ?? first) : null,
    ready: closed ? 100 : (line.ready ?? 0),
    approver: me,
  };
  const whole: HubStage = {
    ...short,
    product: { id: id(), product: of.product, line: of.line },
    dropped_reason: state === "dropped" ? "Makineler erken geldi." : null,
    dates: [
      day(first, "first", null),
      ...(agreed ? [day(agreed, "accepted", "Kaynak listesi geç tamamlandı.")] : []),
      ...(line.asked ? [day(line.asked, "asked", "Onay akışında iki kişi eksik.")] : []),
    ],
    deliveries: [
      {
        ...{
          id: id(),
          name: `${line.name} raporu`,
          line: null,
          file: null,
          link: null,
          page: null,
        },
        state: closed || state === "asked" ? "ready" : "planned",
      },
    ],
    tests: [],
    approvals:
      state === "asked"
        ? [
            {
              ...{ id: id(), asked_by: by, asked_at: at, note: null },
              ...{ answer: null, answered_by: null, answered_at: null },
            },
          ]
        : [],
    decisions: [],
    can: { answer_date: line.asked !== undefined, answer_approval: state === "asked" },
  };
  return { short, whole };
}

/** Six products, two of them the same one twice. */
export const many = {
  name: "Örnek Holding",
  from(data: Customer): Customer {
    made = 0;
    const { me } = data.frame;
    const mine: HubPerson = { id: me.id, name: me.name, title: me.title, side: me.side };
    const by = data.people.ours[0] ?? mine;
    const ours: HubPerson = { id: by.id, name: by.name, title: by.title, side: by.side };
    let no = 0;
    data.stage = {};
    data.frame.company.name = this.name;
    data.frame.company.mark = null;
    data.home.waits = [];
    data.plan.products = SIX.map((spec) => {
      const productId = id();
      const stages = spec.stages.map((line, i) => {
        const { short, whole } = stageOf(line, i + 1, ++no, ours, mine, spec);
        whole.product.id = productId;
        data.stage[no] = whole;
        const on = { kind: "stage" as const, no, name: line.name };
        const since = "2026-12-22T10:00:00+03:00";
        if (whole.can.answer_approval)
          data.home.waits.push({
            ...{ kind: "approval", on, product: whole.product, since },
            ...{ due: whole.date, date: null },
          });
        if (line.asked)
          data.home.waits.push({
            ...{ kind: "date", on, product: whole.product, since, due: null },
            date: { from: whole.date, to: line.asked, reason: whole.dates.at(-1)?.reason ?? null },
          });
        return {
          ...short,
          deliveries: whole.deliveries.map(({ name, state }) => ({ name, state })),
        };
      });
      return {
        ...{ id: productId, product: spec.product, line: spec.line, state: "active" as const },
        ...{ start: spec.start, end: stages.at(-1)?.date ?? null, stages },
      };
    });
    data.home.products = data.plan.products.map((one) => ({
      ...one,
      stages: one.stages.map(({ deliveries: _, ...short }) => short),
    }));
    if (data.frame.sides.hub) data.frame.sides.hub.waits = data.home.waits.length;
    return data;
  },
};

/** Signed, and nothing is planned yet. */
export const none = {
  name: "Örnek Danışmanlık",
  from(data: Customer): Customer {
    data.frame.company.name = this.name;
    data.frame.company.mark = null;
    data.home = {
      ...{ products: [], next_meeting: null, waits: [], hours: null, letter: null },
      news: { since: null, lines: [] },
    };
    data.plan = { products: [], tasks: [] };
    data.meetings = { meetings: [] };
    data.meeting = {};
    data.stage = {};
    data.requests.requests = [];
    data.request = {};
    return data;
  },
};

const ABOUT = [
  "Haftalık rapor gözden geçirildi.",
  "Yeni kaynakların izni konuşuldu.",
  "Teklif dosyasının sırası değişti.",
  "Ekip için erişim listesi güncellendi.",
  "Ayın sonuçları birlikte okundu.",
  "Bir sonraki aşamanın günü kararlaştırıldı.",
];

/** A customer two years in: sixty meetings, so that the list and the calendar are seen full. */
export const sixty = {
  name: "Örnek Lojistik",
  from(data: Customer): Customer {
    data.frame.company = { ...data.frame.company, name: sixty.name, mark: null };
    const held = data.meeting["7"];
    const planned = [data.meeting["9"], data.meeting["10"]];
    if (!held || !planned[0] || !planned[1]) throw new Error("the sample has changed");
    const week = 7 * 86_400_000;
    const last = Date.parse("2026-12-22T10:00:00+03:00");
    const past = Array.from({ length: 58 }, (_, i) => {
      const at = new Date(last - (57 - i) * week + 3 * 3_600_000).toISOString().slice(0, 19);
      const about = ABOUT[i % ABOUT.length] as string;
      return {
        ...structuredClone(held),
        ...{ id: id(), no: i + 1, starts_at: `${at}+03:00`, about, last_time: null },
        notes: {
          ...held.notes,
          items: [{ id: id(), topic: null, text: about, point: null }],
        },
        decisions: held.decisions.map((d) => ({ ...d, id: id(), meeting: i + 1 })),
        tasks: [],
        files: [],
        points: held.points.map((p) => ({ ...p, id: id(), file: null, moved_to: null })),
      };
    });
    const ahead = planned.map((m, i) => ({
      ...structuredClone(m as NonNullable<typeof m>),
      no: 59 + i,
      last_time: null,
      next: null,
    }));
    const all = [...past, ...ahead];
    data.meeting = Object.fromEntries(all.map((m) => [m.no, m]));
    const short = all.map((m) => ({
      ...{ id: m.id, no: m.no, title: m.title, product: m.product, starts_at: m.starts_at },
      ...{ minutes: m.minutes, place: m.place, link: m.link, state: m.state },
      ...{ moved_from: m.moved_from, notes: m.notes.state, about: m.about, people: m.people },
      ...{ points: m.points.length, decisions: m.decisions.length },
    }));
    data.meetings = { meetings: short.reverse() };
    data.home.next_meeting = short.find((m) => m.no === 59) ?? null;
    return data;
  },
};
