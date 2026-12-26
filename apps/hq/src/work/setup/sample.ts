// A small team's settings for the tests of this folder. Everything in it is invented.

import type { WorkConfig, WorkFrame, WorkPlan, WorkSettings, WorkTeam } from "@hq/contracts";

const signal = (key: string, ask: string, points: number, half: number | null) => ({
  ...{ key, ask, points, half },
  levels: [
    { key: "full" as const, points, when: "Tarihli bir kaynak var" },
    ...(half === null ? [] : [{ key: "half" as const, points: half, when: "Dolaylı bir iz var" }]),
    { key: "none" as const, points: 0, when: "İz yok" },
  ],
});
const question = (key: string, ask: string, over: Partial<WorkSettings["questions"][number]>) => ({
  ...{ key, ask, part: { key: "genel", name: "Genel" }, depth: "quick" as const, must: false },
  ...{ on: true, own: false, freshDays: 90, sources: ["Basın"], feeds: [], needs: null },
  ...over,
});
const place = (key: string, name: string, over: Partial<WorkSettings["places"][number]> = {}) => ({
  ...{ key, family: "Basın", name, on: true, state: "reads" as const, reason: null },
  ...{ required: false },
  ...over,
});

export const settings: WorkSettings = {
  version: 4,
  modes: [
    { key: "tek", name: "Tek kayıt", does: "Adını verdiğiniz kaydı araştırır.", takes: "one" },
    { key: "liste", name: "Liste", does: "Listeyi sırayla eler.", takes: "many" },
  ],
  depth: {
    now: "standard",
    choices: [
      { key: "quick", name: "Ön bakış", does: "Birkaç soru.", questions: 1, lookups: 5 },
      { key: "standard", name: "Standart", does: "Bütün sorular.", questions: 2, lookups: 20 },
      { key: "deep", name: "Derin", does: "Daha çok kaynak.", questions: 3, lookups: 40 },
    ],
  },
  services: [
    { key: "film", name: "Film", says: "Film çekmek.", on: true },
    { key: "yazi", name: "Yazı", says: "Yazı yazmak.", on: true },
  ],
  questions: [
    question("sahip", "Şirket kime ait?", { must: true }),
    question("buyume", "Büyüyor mu?", { depth: "standard" }),
    question("gecmis", "On yıl önce ne yapıyordu?", { depth: "deep" }),
  ],
  places: [
    place("gazete", "Gazete", { required: true }),
    place("dergi", "Dergi"),
    place("olcum", "Ölçüm sitesi", { state: "door", reason: "Üyelik gerekiyor." }),
    place("eski", "Eski arşiv", { on: false, state: "off" }),
    place("kapali", "Kapalı site", { on: false, state: "off", reason: "Koşulları izin vermiyor." }),
  ],
  gates: [
    {
      ...{ key: "kimlik", name: "Kimlik", after: "Aday", why: "Yanlış şirketi önler." },
      checks: [
        { key: "ayni", text: "Ad ve site aynı", min: null, low: null, high: null, unit: null },
      ],
      ...{ onPass: "continue", onFail: "stop", approver: null, locked: true },
      ...{ says: "Ad ve site aynı şirketi göstermeli.", mayPass: ["continue"], mayFail: ["stop"] },
    },
    {
      ...{ key: "yeterlik", name: "Yeterlik", after: "Okuma", why: "Eksik bakmayı önler." },
      checks: [
        { key: "oran", text: "Soruların yanıtı var", min: 80, low: 50, high: 100, unit: "%" },
      ],
      ...{ onPass: "continue", onFail: "repair", approver: null, locked: false },
      ...{ says: "Soruların en az %80’i yanıtlanmış olmalı.", mayPass: ["continue", "ask"] },
      mayFail: ["repair", "ask"],
    },
    {
      ...{ key: "not", name: "Not", after: "Puan", why: "Zaman kaybını önler." },
      checks: [
        { key: "sinir", text: "Puan sınıra ulaştı", min: 60, low: 1, high: 100, unit: "puan" },
      ],
      ...{ onPass: "ask", onFail: "rest", approver: "decider", locked: false },
      ...{ says: "Puan en az 60 olmalı.", mayPass: ["ask", "continue"], mayFail: ["rest", "stop"] },
    },
  ],
  score: {
    line: 60,
    parts: [
      {
        ...{ key: "neden", name: "Neden", points: 60, why: "Bir neden olmalı." },
        signals: [
          signal("olay", "Taze bir olay var mı?", 40, 20),
          signal("fark", "Bir fark var mı?", 20, null),
        ],
      },
      {
        ...{ key: "yol", name: "Yol", points: 40, why: "Bir yol olmalı." },
        signals: [signal("kisi", "Kişi belli mi?", 40, 10)],
      },
    ],
  },
  rules: [{ key: "yasak", name: "Yasak alan", when: "Yasak alandaysa", on: true, effect: "stop" }],
  assumptions: [
    {
      ...{ key: "ekip", about: "Şirketiniz", says: "On kişisiniz.", from: null, on: "2026-11-10" },
      ...{ state: "confirmed", by: "Örnek Derya", carries: null },
    },
    {
      ...{ key: "taban", about: "Fiyat", says: "Küçük işlere girmiyorsunuz.", from: null },
      ...{ on: null, state: "guess", by: null, carries: "Puan · Yol" },
    },
  ],
  never: [{ name: "Örnek Bahis", address: null, why: "Bahis" }],
  clients: [{ name: "Örnek Çay", address: "https://ornek-cay.example" }],
  limits: { runUsd: 6, monthUsd: 120, files: 20, onLimit: "ask", mostUsd: 25 },
  outputs: [{ key: "dosya", name: "Dosya", does: "Karar ve nedenleri.", on: true }],
  agents: [
    {
      ...{ key: "okur", name: "Okur", does: "Kaynakları okur.", stage: "Okuma" },
      ...{ model: "Hızlı model", tools: ["Arama"] },
    },
  ],
};

export const config: WorkConfig = {
  live: settings,
  draft: null,
  versions: [
    {
      ...{ n: 4, at: "2026-12-01T09:00:00Z", by: "Örnek Derya", note: "Sınır düşüktü" },
      ...{ changes: ["Puan sınırı: 55 yerine 60"], files: 5, live: true },
    },
    {
      ...{ n: 3, at: "2026-11-01T09:00:00Z", by: "Örnek Kerem", note: "İlk kurulum" },
      ...{ changes: [], files: 2, live: false },
    },
  ],
};

export const plan: WorkPlan = {
  cases: [],
  stages: [
    { name: "Aday", line: "Kimlik: 1 koşul", asks: false },
    { name: "Puan", line: "Not: 60 puan", asks: true },
  ],
  ...{ questions: 2, places: 2, changes: [], limitUsd: 6, monthLeftUsd: 80, notes: [] },
  calls: { low: 10, high: 20 },
  minutes: { low: 20, high: 45 },
  costUsd: { low: 1.5, high: 3 },
};

export const team: WorkTeam = {
  team: {
    ...{ key: "ornek-ekip", name: "Örnek ekip", product: "newfleet", about: "Araştırır." },
    words: { case: "Kayıt", cases: "Kayıtlar" },
    version: { n: 4, publishedAt: "2026-12-01T09:00:00Z", by: "Örnek Derya" },
  },
  ...{ stages: [], waits: [], runs: [] },
  month: { files: 0, filesPlanned: null, costUsd: 0, limitUsd: null },
};

/** Who looks: a manager may do everything, a viewer reads. */
export const frame = (role: "manager" | "viewer"): WorkFrame => {
  const may = role === "manager";
  return {
    workspace: { name: "Örnek Ajans", logo: null, timeZone: "Europe/Istanbul" },
    person: { id: "p1", name: "Örnek Derya", email: "derya@ornek.example", role, title: null },
    can: { start: may, decide: may, configure: may, manage: may },
    sides: { hub: false, panel: false },
    teams: [{ key: "ornek-ekip", name: "Örnek ekip", product: "newfleet", running: 0, waits: 0 }],
    ...{ products: [], waits: 0, setup: { done: true, step: 6, of: 6 } },
  };
};
