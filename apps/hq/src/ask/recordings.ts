// Recorded data for the Ask screen: one recording for each state of ask.md section 5, a
// conversation of 3, of 30 and of 300 turns, and a question back before and after a tap.
// Every shape is the contract's (types.ts). A test parses each one with the contract's zod shapes.
// The names are invented: they start with "Örnek".
//
// How to pick one: add `?ask=<name>` to the address (development and tests only), for example
// `/ask?ask=turns-30`. Add `&open=1` to open the panel as well. Without it the screen starts empty.

import type { Answer, AnswerSource, Conversation, Recording, Step, Turn } from "./types.js";
import { NOT_KNOWN } from "./types.js";

export const TODAY = "2026-12-03";
const ME = { id: "00000000-0000-4000-8000-000000000001", name: "Örnek Kişi" };

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = (day: string, time = "10:00:00") => `${day}T${time}+03:00`;

export const SOURCES: Record<number, AnswerSource> = {
  1: {
    n: 1,
    record_id: uuid(101),
    passage_id: uuid(201),
    title: "Örnek sözleşme.pdf",
    kind: "file",
    quote: "İşbu sözleşme imza tarihinde yürürlüğe girer ve 31 Mart 2027 tarihinde sona erer.",
  },
  2: {
    n: 2,
    record_id: uuid(102),
    passage_id: uuid(202),
    title: "Örnek ek protokol.pdf",
    kind: "file",
    quote:
      "Taraflardan biri, sürenin bitiminden en az 60 gün önce yazılı bildirimde bulunarak yenileme talep edebilir.",
  },
  3: {
    n: 3,
    record_id: uuid(101),
    passage_id: uuid(207),
    title: "Örnek sözleşme.pdf",
    kind: "file",
    quote:
      "Tüm bildirimler tarafların işbu sözleşmede yazılı adreslerine iadeli taahhütlü posta ile yapılır.",
  },
};

/** The steps of a finished answer: "Arandı", "Okundu", "Alıntılar kontrol edildi". */
export function doneSteps(task: number, sources: number): Step[] {
  const step = (n: number, verb: string, target: string, ms: number): Step => ({
    n,
    verb,
    target,
    state: "ok",
    model: n === 2 ? "ornek-model" : null,
    ms,
    cost_usd: n === 2 ? 0.009 : 0,
    error: null,
    at: at(TODAY, `10:00:0${n}`),
  });
  void task;
  return [
    step(1, "found", "40 kaynak tarandı", 400),
    step(2, "read", "6 pasaj", 4100),
    step(3, "checked", `${sources} / ${sources}`, 2300),
  ];
}

type Spec = Partial<Omit<Answer, "id" | "conversation_id" | "turn" | "question">> & {
  id: number;
  conversation: number;
  turn: number;
  question: string;
};

/** An answer in the contract's shape. Everything not named is a quiet, ordinary value. */
export function answer(spec: Spec): Answer {
  const { id, conversation, turn, question, ...rest } = spec;
  return {
    id: uuid(id),
    task_id: uuid(id + 5000),
    conversation_id: uuid(conversation),
    turn,
    question,
    asked_by: ME,
    asked_at: at(TODAY, "09:30:00"),
    state: "ready",
    known: [],
    thinking: [],
    unchecked: [],
    found: true,
    sources: [],
    ms_total: 6800,
    oldest_fact: "2026-03-12",
    level: 2,
    seen: 40,
    used: 2,
    searched: null,
    cost_usd: 0.009,
    from_kept: false,
    kept: null,
    changed_at: null,
    flags: [],
    ask_back: null,
    ...rest,
  };
}

const known = (n: number, sentence: string, source: number, fact: number) => ({
  n,
  sentence,
  facts: [uuid(300 + fact)],
  sources: [source],
});

const FIRST_KNOWN = [
  known(1, "Sözleşme 31 Mart 2027'de bitiyor.", 1, 12),
  known(2, "Yenileme için en az 60 gün önce yazılı bildirim gerekiyor.", 2, 18),
];
const FIRST_NOTE = "Buna göre bildirim için son gün 30 Ocak 2027.";

/** The ordinary answer: two things known, one Yorum, two sources. */
export function readyTurn(
  spec: Omit<Spec, "known" | "sources"> & Partial<Pick<Spec, "known" | "sources">>,
): Turn {
  return {
    answer: answer({
      known: FIRST_KNOWN,
      sources: [SOURCES[1] as AnswerSource, SOURCES[2] as AnswerSource],
      thinking: [FIRST_NOTE],
      ...spec,
    }),
    steps: doneSteps(spec.id, spec.sources?.length ?? 2),
  };
}

const mark = (id: number, kind: "keep" | "flag", answerId: number, reason: "wrong" | null) => ({
  id: uuid(id),
  kind,
  reason,
  answer_id: uuid(answerId),
  claim_id: null,
  by: ME,
  at: at(TODAY, "09:40:00"),
  undone_at: null,
});

const line = (
  n: number,
  title: string | null,
  day: string,
  turns: number,
  mine = true,
): Conversation => ({
  id: uuid(n),
  day,
  started_at: at(day, "09:00:00"),
  last_at: at(day, "09:30:00"),
  turns,
  title,
  mine,
});

const STARTERS = [
  {
    text: "Örnek Tekstil'in sözleşmesi ne zaman bitiyor?",
    from: "most_used",
    ref: { kind: "thing", id: uuid(401) },
  },
  {
    text: "Örnek ek protokol'de ne değişti?",
    from: "newest_source",
    ref: { kind: "record", id: uuid(102) },
  },
  {
    text: "Hangi bilgiler birbiriyle çelişiyor?",
    from: "clash",
    ref: { kind: "claim", id: uuid(312) },
  },
  { text: "Ödeme vadesi neden eksik?", from: "newest_gap", ref: { kind: "thing", id: uuid(402) } },
  {
    text: "Örnek Lojistik hakkında ne biliyoruz?",
    from: "most_checked",
    ref: { kind: "thing", id: uuid(403) },
  },
] as const;

const C = 1000;
const base = (name: string): Recording => ({
  name,
  today: TODAY,
  asking: "ok",
  brainEmpty: false,
  loading: false,
  markFails: false,
  conversations: [],
  currentId: null,
  turns: {},
  older: {},
  starters: STARTERS.map((s) => ({ ...s, ref: { ...s.ref } })),
});

/** One conversation holding the given turns. */
function single(
  name: string,
  turns: Turn[],
  title?: string,
  extra: Partial<Recording> = {},
): Recording {
  const first = turns[0]?.answer.question ?? "Konuşma";
  const rec = base(name);
  rec.conversations = [line(C, title ?? first, TODAY, turns.length)];
  rec.currentId = uuid(C);
  rec.turns = { [uuid(C)]: turns };
  return { ...rec, ...extra };
}

const Q1 = "Son sözleşme ne zaman bitiyor?";
const Q2 = "Bildirimler nasıl yapılıyor?";
const Q3 = "Birim fiyat neydi?";

function threeTurns(): Turn[] {
  return [
    readyTurn({ id: 11, conversation: C, turn: 1, question: Q1 }),
    readyTurn({
      id: 12,
      conversation: C,
      turn: 2,
      question: Q2,
      known: [
        known(
          1,
          "Bildirimler tarafların sözleşmede yazılı adreslerine, iadeli taahhütlü posta ile yapılır.",
          3,
          31,
        ),
      ],
      sources: [SOURCES[3] as AnswerSource],
      thinking: [],
      ms_total: 5200,
      asked_at: at(TODAY, "09:32:00"),
    }),
    readyTurn({
      id: 13,
      conversation: C,
      turn: 3,
      question: Q3,
      known: [known(1, "Teklifteki birim fiyat 1.250 TL.", 1, 40)],
      sources: [SOURCES[1] as AnswerSource],
      thinking: ["Fiyatın KDV dahil olup olmadığı yazılı değil."],
      ms_total: 4300,
      asked_at: at(TODAY, "09:35:00"),
    }),
  ];
}

/** Older conversations of the history list, with one turn each so a tap opens something. */
function history(rec: Recording): Recording {
  const others: [number, string, string, number][] = [
    [1001, "Hangi ürünlerde iade var?", "2026-12-02", 1],
    [1002, "Ödeme vadesi kaç gün?", "2026-12-02", 2],
    [1003, "Yıllık ciro hedefi", "2026-11-28", 1],
  ];
  for (const [n, title, day] of others) {
    rec.conversations.push(line(n, title, day, 1));
    rec.turns[uuid(n)] = [
      readyTurn({
        id: n + 20,
        conversation: n,
        turn: 1,
        question: title,
        asked_at: at(day, "11:00:00"),
        kept: n === 1003 ? mark(n + 50, "keep", n + 20, null) : null,
      }),
    ];
  }
  rec.conversations.push(line(1004, null, "2026-12-01", 4, false));
  // The route's order: newest first (data/ask.ts, order by created_at desc).
  rec.conversations.sort((a, b) => b.last_at.localeCompare(a.last_at));
  return rec;
}

function longConversation(count: number, loaded: number): Recording {
  const days = ["2026-11-30", "2026-12-01", "2026-12-02", TODAY];
  const all: Turn[] = Array.from({ length: count }, (_, i) =>
    readyTurn({
      id: 2000 + i,
      conversation: C,
      turn: i + 1,
      question: `Örnek soru ${i + 1}: ${["sözleşme süresi", "bildirim adresi", "ödeme vadesi", "iade koşulu"][i % 4]}?`,
      asked_at: at(days[Math.min(3, Math.floor((i * 4) / count))] ?? TODAY, `1${i % 10}:00:00`),
      known: FIRST_KNOWN.slice(0, 1 + (i % 2)),
      sources: [SOURCES[1] as AnswerSource, SOURCES[2] as AnswerSource],
      thinking: i % 3 === 0 ? [FIRST_NOTE] : [],
    }),
  );
  const rec = single(`turns-${count}`, all.slice(count - loaded));
  rec.older = { [uuid(C)]: all.slice(0, count - loaded) };
  rec.conversations = [line(C, all[0]?.answer.question ?? "Konuşma", TODAY, count)];
  return rec;
}

// ---------- the states of ask.md section 5, one by one ----------

const working = (): Recording => {
  const ready = readyTurn({ id: 11, conversation: C, turn: 1, question: Q1 });
  const now: Turn = {
    answer: answer({
      id: 12,
      conversation: C,
      turn: 2,
      question: Q2,
      state: "working",
      ms_total: null,
      sources: [],
      seen: 0,
      used: 0,
      asked_at: at(TODAY, "09:32:00"),
    }),
    steps: doneSteps(12, 0).slice(0, 1),
  };
  return single("working", [ready, now]);
};

const partly = (): Recording =>
  single("partly", [
    readyTurn({
      id: 11,
      conversation: C,
      turn: 1,
      question: Q1,
      unchecked: ["Sözleşmenin bir kez daha uzatıldığı doğrulanamadı."],
      thinking: [FIRST_NOTE, "Yenileme çoğunlukla otomatik olur."],
    }),
  ]);

/** Nothing checked: the answer has no sentence with a fact, only Yorum and an unchecked line. */
const unchecked = (): Recording =>
  single("unchecked", [
    readyTurn({
      id: 13,
      conversation: C,
      turn: 1,
      question: Q1,
      known: [],
      unchecked: ["Sözleşmenin bir kez daha uzatıldığı doğrulanamadı."],
      thinking: [FIRST_NOTE, "Yenileme çoğunlukla otomatik olur."],
    }),
  ]);

/** Two passages of one document cited in one answer: the paper shows both, the cited one ruled. */
const twoPassages = (): Recording =>
  single("two-passages", [
    readyTurn({
      id: 14,
      conversation: C,
      turn: 1,
      question: Q1,
      known: [...FIRST_KNOWN, known(3, "Bildirimler iadeli taahhütlü posta ile yapılır.", 3, 21)],
      sources: [1, 2, 3].map((n) => SOURCES[n] as AnswerSource),
    }),
  ]);

const failed = (): Recording =>
  single("failed", [
    {
      answer: answer({
        id: 11,
        conversation: C,
        turn: 1,
        question: Q1,
        state: "failed",
        ms_total: null,
        found: false,
        seen: 0,
        used: 0,
      }),
      steps: [
        { ...(doneSteps(11, 0)[0] as Step), state: "failed", error: "zaman aşımı", target: null },
      ],
    },
  ]);

const noAccess = (): Recording =>
  single("no-access", [
    {
      answer: answer({
        id: 11,
        conversation: C,
        turn: 1,
        question: "Yönetim kurulu maaşları ne kadar?",
        found: false,
        level: 4,
        seen: 0,
        used: 0,
        thinking: [],
        known: [],
      }),
      steps: doneSteps(11, 0).slice(0, 1),
      refusal: "no_access",
    },
  ]);

const unknown = (): Recording =>
  single("unknown", [
    {
      answer: answer({
        id: 11,
        conversation: C,
        turn: 1,
        question: "Örnek Enerji'nin tedarikçisi kim?",
        found: false,
        known: [{ n: 1, sentence: NOT_KNOWN, facts: [], sources: [] }],
        thinking: [],
        used: 0,
        ms_total: 2400,
      }),
      steps: doneSteps(11, 0).slice(0, 2),
    },
  ]);

const notSaved = (): Recording => {
  const rec = single("not-saved", [
    {
      ...readyTurn({ id: 11, conversation: C, turn: 1, question: Q1 }),
    },
    {
      answer: answer({
        id: 12,
        conversation: C,
        turn: 2,
        question: Q2,
        state: "working",
        ms_total: null,
        asked_at: at(TODAY, "09:32:00"),
      }),
      steps: [],
      unsaved: "question",
    },
  ]);
  rec.markFails = true;
  return rec;
};

const askBack = (picked: number | null): Recording => {
  const choices = [
    { n: 1, label: "Örnek Tekstil A.Ş.", thing_id: uuid(501) },
    { n: 2, label: "Örnek Tekstil Pazarlama", thing_id: uuid(502) },
    { n: 3, label: "Örnek Tekstil Lojistik", thing_id: uuid(503) },
    { n: 0, label: "hepsi", thing_id: null },
  ];
  const turn: Turn = {
    answer: answer({
      id: 12,
      conversation: C,
      turn: 2,
      question: "Sözleşme ne zaman bitiyor?",
      found: false,
      used: 0,
      ms_total: 1800,
      asked_at: at(TODAY, "09:32:00"),
      ask_back: {
        question: "Hangi şirketin sözleşmesi?",
        choices,
        picked,
        picked_at: picked === null ? null : at(TODAY, "09:33:00"),
        open: picked === null,
      },
    }),
    steps: doneSteps(12, 0).slice(0, 1),
  };
  return single(picked === null ? "ask-back" : "ask-back-tapped", [
    readyTurn({
      id: 11,
      conversation: C,
      turn: 1,
      question: Q3,
      known: [known(1, "Teklifteki birim fiyat 1.250 TL.", 1, 40)],
      sources: [SOURCES[1] as AnswerSource],
      thinking: [],
    }),
    turn,
  ]);
};

// ---------- the 3b smoke's answers, rebuilt from the text visible in its screenshots ----------
// shots/w2b3b-smoke/a2.png and a3.png (task C3a). The words are as the screen showed them, with the
// company names made "Örnek" (rule 6). They are what the 3b answer view sent: raw, before the clean-up.

/** The Answerer's own steps, as a production build reads them. */
function engineSteps(ms: (number | null)[]): Step[] {
  const rows: [string, string][] = [
    ["asked", "question"],
    ["ran", "meaning:question"],
    ["sent", "passages"],
    ["asked", "question"],
    ["read", "answer"],
    ["timed", "answer"],
  ];
  return rows.map(([verb, target], i) => ({
    n: i + 1,
    verb,
    target,
    state: "ok",
    model: verb === "asked" ? "ornek-model" : null,
    ms: ms[i] ?? null,
    cost_usd: verb === "asked" ? 0.02 : 0,
    error: null,
    at: at(TODAY, `11:25:0${i}`),
  }));
}

const smokeSource = (n: number, title: string, quote: string): AnswerSource => ({
  n,
  record_id: uuid(700 + n),
  passage_id: uuid(800 + n),
  title,
  kind: "file",
  quote,
});

/** The a2 answer's source quotes: each passage's text around what a sentence cites. */
export const SMOKE_A2_SOURCES: AnswerSource[] = [
  smokeSource(
    1,
    "Örnek Şirket kitabı",
    "İlk iki müşteride 0. gün iki kısa kâğıt: sipariş formu, veri belgesi. Ayrı bir kanıt adımı yok.",
  ),
  smokeSource(
    2,
    "Örnek Müze'nin Beyni",
    "Uzun sözleşme 4. haftaya kadar. 12. haftada dar Beyin canlı.",
  ),
  smokeSource(3, "Örnek Müze'nin Beyni", "El sıkıştığımız gün 0. gündür."),
  smokeSource(4, "Örnek Şirket", "2–4. hafta: hukuk adımı. Dosyalarınız bu adımdan önce taşınmaz."),
  smokeSource(
    5,
    "Örnek Şirket kitabı",
    "4–6. hafta: kendi dosyalarınız, 20 sorunuz. 6–12. hafta: kurulum ve canlıya geçiş.",
  ),
  smokeSource(
    6,
    "Örnek Şirket kitabı",
    '"El sıkışmadan 12 hafta sonra canlıya geçiş. Sonra her ay bir sürüm." Uzun sözleşme uzarsa süre de uzar.',
  ),
  smokeSource(
    7,
    "Örnek rakamlar",
    "handshake: {Örnek İdema: 1, Örnek Müze: 3} # month of the handshake, 0 = December 2026.",
  ),
  smokeSource(
    8,
    "Örnek Şirket kitabı",
    "| 20 hafta | İlk toplantıdan canlıya geçişe. Ürün kuruluma hazır olunca, 3. müşteriden itibaren geçerli. |",
  ),
];

const noFact = (n: number, sentence: string, source: number) => ({
  n,
  sentence,
  facts: [] as string[],
  sources: [source],
});

/** a2: one sentence with a fact, eight cited sentences with none, and the uncited blocks as lines. */
export function smokeA2(): Turn {
  return {
    answer: answer({
      id: 61,
      conversation: C,
      turn: 1,
      question: "Örnek Müze ile yapılan anlaşmada kurulum süresi kaç hafta?",
      known: [
        noFact(0, "İlk iki müşteride 0. gün iki kısa kâğıt: sipariş formu, veri belgesi.", 1),
        noFact(1, "Uzun sözleşme 4. haftaya kadar. 12. haftada dar Beyin canlı.", 2),
        noFact(2, "El sıkıştığımız gün 0. gündür.", 3),
        noFact(3, "2–4. hafta: hukuk adımı. Dosyalarınız bu adımdan önce taşınmaz.", 4),
        noFact(
          4,
          "4–6. hafta: kendi dosyalarınız, 20 sorunuz. 6–12. hafta: kurulum ve canlıya geçiş.",
          5,
        ),
        noFact(
          5,
          '"El sıkışmadan 12 hafta sonra canlıya geçiş. Sonra her ay bir sürüm." Uzun sözleşme uzarsa süre de uzar.',
          6,
        ),
        {
          n: 6,
          sentence: 'Müşteriye "el sıkışmadan 12 hafta sonra canlı" deriz. Gün vermeyiz.',
          facts: [uuid(360)],
          sources: [6],
        },
        noFact(
          7,
          "handshake: {Örnek İdema: 1, Örnek Müze: 3} # month of the handshake, 0 = December 2026.",
          7,
        ),
        noFact(
          8,
          "20 haftaİlk toplantıdan canlıya geçişe. Ürün kuruluma hazır olunca, 3. müşteriden itibaren geçerli.",
          8,
        ),
      ],
      thinking: [
        "Örnek Müze ile kurulum süresi **12 hafta**:",
        "Örnek Müze'ye verilen belgede de süre",
        "diye geçer.",
        "**Haftalara göre süreç**",
        "-",
        "-",
        "**Süreyi uzatabilecek durum ve tarihler**",
        "- Süre için verilen söz",
        "- Müşteriye gün değil hafta verilir:",
        "- Örnek Müze'nin el sıkışması plan varsayımında 3. aydır:",
        "**20 haftalık süre Örnek Müze için geçerli değil**",
        "Belgelerdeki 20 haftalık süre başka müşteriler içindir:",
      ],
      sources: SMOKE_A2_SOURCES,
      ms_total: 11_500,
      used: 1,
      seen: 0,
      asked_at: at(TODAY, "11:25:00"),
    }),
    steps: engineSteps([1900, 300, 600, 7600, 40, null]),
  };
}

/** a3: nothing found. The stored thinking starts with the refusal string, as the Answerer writes it. */
export function smokeA3(): Turn {
  return {
    answer: answer({
      id: 66,
      conversation: C,
      turn: 1,
      question: "Örnek Şirket'in kurucuları kimler?",
      found: false,
      known: [],
      thinking: [`${NOT_KNOWN}.`],
      sources: [],
      ms_total: 4500,
      used: 0,
      seen: 0,
      oldest_fact: null,
      asked_at: at(TODAY, "11:26:00"),
    }),
    steps: engineSteps([1700, 300, 500, 1900, 30]).slice(0, 5),
  };
}

/** The chat page's list with `count` chats, from today back through the week into older months (sheet 02). */
function chats(count: number): Recording {
  const rec = single(`chats-${count}`, threeTurns());
  const days = [
    "2026-12-03",
    "2026-12-02",
    "2026-12-01",
    "2026-11-29",
    "2026-11-20",
    "2026-11-04",
    "2026-10-15",
    "2026-09-30",
    "2026-08-12",
  ];
  const asks = [
    "Sözleşme ne zaman bitiyor?",
    "Ödeme vadesi kaç gün?",
    "Hangi ürünlerde iade var?",
    "Birim fiyat neydi?",
    "Bildirimler nasıl yapılıyor?",
    "Teslim süresi nedir?",
  ];
  rec.conversations = Array.from({ length: count }, (_, i) =>
    i === 0
      ? (rec.conversations[0] as Conversation)
      : line(
          3000 + i,
          `${asks[i % asks.length]} (${i})`,
          days[Math.floor((i * days.length) / count)] ?? "2026-08-12",
          1,
        ),
  );
  return rec;
}

const RECORDINGS: Record<string, () => Recording> = {
  "turns-1": () => single("turns-1", [threeTurns()[0] as Turn]),
  "chats-0": () => ({ ...base("chats-0") }),
  "chats-5": () => chats(5),
  "chats-60": () => chats(60),
  empty: () => ({ ...base("empty") }),
  "brain-empty": () => ({ ...base("brain-empty"), brainEmpty: true, starters: [] }),
  loading: () => history({ ...base("loading"), loading: true, conversations: [], turns: {} }),
  "turns-3": () => history(single("turns-3", threeTurns())),
  "turns-30": () => longConversation(30, 30),
  "turns-300": () => longConversation(300, 50),
  working,
  partly,
  unchecked,
  "two-passages": twoPassages,
  failed,
  "model-down": () => single("model-down", threeTurns(), undefined, { asking: "model_down" }),
  budget: () => single("budget", threeTurns(), undefined, { asking: "budget_reached" }),
  "no-access": noAccess,
  "not-saved": notSaved,
  unknown,
  "ask-back": () => askBack(null),
  "ask-back-tapped": () => askBack(2),
  "smoke-a2": () => single("smoke-a2", [smokeA2()]),
  "smoke-a3": () => single("smoke-a3", [smokeA3()]),
};

export const RECORDING_NAMES = Object.keys(RECORDINGS);

/** A fresh copy of a recording, or the empty one for a name nobody knows. */
export function recording(name: string): Recording {
  return (RECORDINGS[name] ?? RECORDINGS.empty)?.() as Recording;
}

/** What the recorded engine says to a new question: the first sample, or "not here yet". */
export function sampleAnswer(
  id: number,
  conversation: string,
  turn: number,
  question: string,
  asked_at: string,
  brainEmpty: boolean,
): Turn {
  const spec = { id, conversation: 0, turn, question, asked_at };
  const base = brainEmpty
    ? answer({
        ...spec,
        found: false,
        known: [{ n: 1, sentence: NOT_KNOWN, facts: [], sources: [] }],
        used: 0,
        ms_total: 2400,
      })
    : readyTurn({ ...spec, ms_total: 6800 }).answer;
  return {
    answer: { ...base, id: uuid(id), task_id: uuid(id + 5000), conversation_id: conversation },
    steps: doneSteps(id, brainEmpty ? 0 : 2).slice(0, brainEmpty ? 2 : 3),
  };
}
