// The page of a run, and what the page of its case says of it: how it stands, what a person has to know, and every step
// with its time and cost (docs/case-run.md, "The page of a run"). For us alone, plain, until group 3 gives it a look.
//
// No script. While a program works on it the page asks for itself again. What an agent typed and where a page was are data:
// escaped, and an address is a link only when the run opened it. What a page said never stands here.

import type { No, Said, SiteSaid, Tally } from "../case-run/talk.js";
import type { RunStands } from "../data/customer/index.js";
import type { RunShown, StepShown } from "../data/customer/run-look.js";
import type { TermsLine } from "../pages/types.js";
import { askedOf, isAsked } from "./forms.js";
import { type Html, html, type Part, raw, write } from "./html.js";
import { day, link } from "./page.js";
import { CSS, FORMS } from "./page-look.js";
import type { RunOffer } from "./run-order.js";

/** What this HQ can start, and what its program still needs before it takes a run. */
export type RunsHere = RunOffer & { missing: string | null };

const AGAIN_SECONDS = 20;
const LOOK = `
.part>summary>span,.sum{display:grid;grid-template-columns:1fr 96px 96px;gap:16px;align-items:baseline}
.part>summary b,.sum b{text-align:end;font-variant-numeric:tabular-nums;white-space:nowrap}
.sum{padding:8px 0 8px 16px;border-block-start:var(--nw-line) solid var(--nw-grey-4)}
.steps li{display:grid;grid-template-columns:72px 1fr 72px 72px;gap:16px;padding-block:4px;font-size:14px}
.steps li+li{border-block-start:var(--nw-line) solid var(--nw-grey-2)}
.steps time,.steps b{color:var(--nw-grey-5);font-variant-numeric:tabular-nums;font-weight:400}
.steps b{text-align:end}
.know{margin-block-start:24px}
.know li{padding-block:2px}
.forms{margin-block-start:24px;display:grid;gap:12px}
.alone{display:block;padding:0;background:none}
@media (max-width:640px){
.steps li{grid-template-columns:64px 1fr;gap:0 12px}
.steps b{grid-column:2;text-align:start}
.steps b:empty{display:none}
}
`;

// ---------- numbers ----------
const usd = (amount: string | number, digits = 4) =>
  Number(amount).toLocaleString("tr-TR", {
    ...{ minimumFractionDigits: digits, maximumFractionDigits: digits },
  });
/** In a sentence two digits do, unless it is less than a cent. */
const dollars = (amount: string | number) =>
  `${usd(amount, Number(amount) > 0 && Number(amount) < 0.01 ? 4 : 2)} dolar`;
const lasted = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} sn` : `${Math.floor(s / 60)} dk ${s % 60} sn`;
};
const many = (n: number) => n.toLocaleString("tr-TR");
const sum = (all: readonly number[]) => all.reduce((a, b) => a + b, 0);

// ---------- words ----------
/** A part of the run as its page names it. What the checker does after the writer is a part of its own. */
type Shown = StepShown["part"] | "lines";
const PART: Record<Shown, string> = {
  door: "Müşterinin listeleri",
  terms: "Sitelerin şartları",
  quick: "Hızlı bakış",
  gather: "Bilgi toplama",
  check: "Denetim",
  repair: "Düzeltme",
  recheck: "Düzeltilenin denetimi",
  ...{ sceptic: "Karşı görüş", ideas: "Fikirler", attack: "Fikirlerin elenmesi", logo: "Logo" },
  write: "Yazım",
  lines: "Yazılanların denetimi",
  file: "Kapanış",
};
const SERVICE: Record<string, string> = {
  model_down: "yapay zekâ servisi",
  search_down: "arama servisi",
};
const MONEY: Record<string, string> = {
  run: "bu çalışmanın para sınırına geldi",
  product: "müşterinin bu ayki para sınırına geldi (customer.yaml, month_usd)",
  month: "HQ’nun bu ayki para sınırına geldi",
  total: "toplam para sınırına geldi",
};
const BROKEN: Record<string, string> = {
  runner_died: "program bu çalışmada üç kez kapandı",
  cut_twice: "bir cevap iki kez yarıda kesildi",
  nothing_handed_in: "ajan hiçbir şey teslim etmedi",
  too_many_turns: "ajan sonuca varmadan dönüp durdu",
  no_price: "modelin fiyatı yazılı değil",
};

/** How it stands, in one line; since when, where somebody waits for it; and what follows. */
type Verdict = { says: string; since?: string | null; next?: string };
function verdict({ stands, rests, team }: Pick<RunShown, "stands" | "rests" | "team">): Verdict {
  const { state, reason, detail, waitsSince } = stands;
  const rule = team.stop_rules.find((x) => x.key === detail)?.name;
  switch (state) {
    case "running":
      return { says: "Çalışıyor" };
    case "done":
      return { says: "Bitti" };
    case "waiting": {
      const service = SERVICE[reason ?? ""];
      if (rests?.why === "switch")
        return {
          says: "Bekliyor: HQ’da müşteri çalışmaları kapalı",
          since: rests.since,
          next: "Açılınca kaldığı yerden sürer.",
        };
      if (rests)
        return {
          says: "Bekliyor: bu müşteriyle iş şu an durdurulmuş",
          next: "Müşteri yeniden açılınca kaldığı yerden sürer.",
        };
      if (service)
        return {
          ...{ says: `Bekliyor: ${service} yanıt vermiyor`, since: waitsSince },
          next: "Kendi kendine yeniden dener.",
        };
      return {
        says: "Sırada",
        next: `Bir program onu alınca ${stands.steps > 0 ? "kaldığı yerden sürer" : "başlar"}.`,
      };
    }
    case "stopped":
      switch (reason) {
        case "rule":
          return {
            says: `Durdu: ${rule ?? "bir kural durdurdu"}`,
            ...(stands.calls === 0
              ? { next: "İş başlamadan durdu: hiçbir şey aranmadı, para harcanmadı." }
              : {}),
          };
        case "below_line":
          return detail === "one_answer"
            ? { says: "Hızlı bakışta durdu: tek bir cevap eksik, onu müşteri bilir" }
            : { says: "Hızlı bakışta durdu: sınırın altında kaldı" };
        case "money":
          return {
            says: `Durdu: ${MONEY[detail ?? ""] ?? "bir para sınırına geldi"}`,
            next: "Bitirdikleri duruyor. Sürerse yapılan iş yeniden ödenmez.",
          };
        case "person":
          return { says: "Durduruldu", next: "Bitirdikleri duruyor." };
        case "waited":
          return {
            says: `Durdu: ${SERVICE[detail ?? ""] ?? "bir servis"} saatlerce yanıt vermedi`,
          };
        case "case_closed":
          return { says: "Durdu: dosya kapandı" };
        default:
          return { says: "Durdu: konuşmaları silindi, artık süremez" };
      }
    case "failed":
      switch (reason) {
        case "refused_twice":
          return { says: "Olmadı: teslim edilen iş iki kez geri çevrildi" };
        case "declined":
          return { says: "Olmadı: model bu işi yapmak istemedi" };
        case "not_recorded":
          return { says: "Olmadı: bir çağrının kaydı yazılamadı" };
        default:
          return { says: `Olmadı: ${BROKEN[detail ?? ""] ?? `beklenmeyen bir hata (${detail})`}` };
      }
  }
}

const SHUT: Record<string, string> = {
  terms: "şartları bu kez okunamadı",
  closed: "bize kapalı",
  ask: "şartları önce sormamızı istiyor",
  robots: "robots.txt programlara kapatıyor",
  robots_unread: "robots.txt okunamadı",
  pause: "iki sayfa arasında bekleyebileceğimizden uzun bir ara istiyor",
  address: "açık bir web adresi değil",
};
const NOTHING: Record<string, string> = {
  needs_browser: "sayfayı bir betik yazıyor, okunamadı",
  not_a_page: "okuyamadığımız bir dosya",
  picture: "yazısını göremedik, taranmış bir resim olabilir",
  no_words: "yazı yok, belki bir resim",
  network: "bağlantı koptu",
  time: "çok uzun sürdü",
  stopped: "çalışma o sırada durdu",
};
/** How a page opened. A page we couldn't read is never one that isn't there. */
function opened({ opened: how, why, status }: NonNullable<StepShown["page"]>): string {
  if (how === "content") return "açıldı";
  if (how === "part")
    return why === "picture"
      ? "bir kısmı açıldı, bazı sayfalarında yazı göremedik, resim olabilirler"
      : "bir kısmı açıldı";
  if (how === "refused") return `okunamadı: site izin vermedi (${status})`;
  if (how === "shut") return `girmedik: ${SHUT[why ?? ""] ?? why}`;
  return `okunamadı: ${NOTHING[why ?? ""] ?? why}`;
}
const TERMS: Record<TermsLine["why"], string> = {
  programs: "kapalı, şartları programları yasaklıyor",
  copying: "önce sormak gerek, şartları kopyalamayı ya da alıntıyı yasaklıyor",
  private: "önce sormak gerek, şartları yalnız kişisel kullanıma izin veriyor",
  robots: "kapalı, robots.txt programları istemiyor",
  not_seen: "önce sormak gerek, şartlarının tamamını göremedik",
  not_proven: "önce sormak gerek, şartlarında bir engel bildirildi ve cümlesi doğrulanamadı",
  nothing_said: "açık, şartlarında bize engel bir şey yok",
  no_terms: "açık, ana sayfasında ve site haritasında şart sayfası yok",
};
/** What a program read in the terms of a site: a person can look at the sentence and at its page. */
const termsOf = ({ host, line }: SiteSaid): Part =>
  line === null
    ? `${host}: şartları bu kez okunamadı`
    : [
        `${host}: ${TERMS[line.why]}`,
        line.sentence !== null && `. “${line.sentence}”`,
        line.address !== null && [" ", link(line.address)],
      ];
const NO: Record<No, string> = {
  form: "İsteği anlaşılmadı",
  secret: "Dışarı söylenmeyecek bir söz vardı, gönderilmedi",
  none_left: "Bakış hakkı bitmişti",
  place_off: "Ayarlarda kapatılmış bir yeri açmak istedi, açılmadı",
  no_list: "Açık site listesi yok",
  words: "Arama servisi bu sözleri kabul etmedi",
  not_given: "Kendisine verilmemiş bir adresi açmak istedi, açılmadı",
  had: "O sayfa zaten elindeydi",
  no_page: "Böyle bir sayfa yok",
  no_tool: "Elinde olmayan bir araç istedi",
  handed_in: "İşini zaten teslim etmişti",
  idle: "Bir şey istemedi. Neyin açık kaldığı söylendi",
};
/** What a person should hear of: the agent wanted something code doesn't let it do. */
const WANTED: readonly No[] = ["secret", "not_given", "no_tool"];

// ---------- the steps ----------
const saidIn = (s: StepShown) => (s.said ?? {}) as Said;
/** What the model asked for, by the call that answers it. */
function askedBy(steps: readonly StepShown[]): Map<string, { name: string; input: unknown }> {
  const calls = new Map<string, { name: string; input: unknown }>();
  for (const s of steps) {
    const { reply } = saidIn(s);
    if (reply === undefined) continue;
    for (const b of JSON.parse(reply) as {
      type: string;
      id: string;
      name: string;
      input: unknown;
    }[])
      if (b.type === "tool_use") calls.set(`${s.talk} ${b.id}`, { name: b.name, input: b.input });
  }
  return calls;
}
type Asked = ReturnType<typeof askedBy>;
const askedFor = (s: StepShown, asked: Asked) => asked.get(`${s.talk} ${saidIn(s).tool}`);
/** The words an agent typed: of a search, or the address it wanted. Short, and never a link. */
function typed(s: StepShown, asked: Asked): string | null {
  const call = askedFor(s, asked);
  const { words, address } = (call?.input ?? {}) as { words?: unknown; address?: unknown };
  const all: unknown[] = Array.isArray(words) ? [...words] : address === undefined ? [] : [address];
  if (saidIn(s).no === "no_tool" && call) all.push(call.name);
  const text = all.filter((w) => typeof w === "string").map((w) => `“${w.slice(0, 200)}”`);
  return text.length > 0 ? text.join(", ") : null;
}

function did(s: StepShown, asked: Asked): Part {
  const said = saidIn(s);
  switch (s.kind) {
    case "order":
      return said.about ? `${many(said.about.length)} bilgi denetime verildi` : "İş verildi";
    case "model": {
      if (s.state !== "ok") return `Model yanıt vermedi. ${s.error ?? ""}`;
      const cached = s.tokensCached ? `, ${many(s.tokensCached)} hazır` : "";
      return [
        "Düşündü",
        html` <span class="label">${many((s.tokensIn ?? 0) + (s.tokensCached ?? 0))} okudu${cached}, ${many(s.tokensOut ?? 0)} yazdı</span>`,
      ];
    }
    case "search": {
      if (s.state !== "ok") return `Arama yanıt vermedi. ${s.error ?? ""}`;
      const where = { our_sites: "Açık sitelerde aradı", web: "Bütün webde aradı" };
      const found = said.found === undefined ? "" : `, ${many(said.found)} sonuç`;
      return `${said.where ? where[said.where] : "Aradı"}: ${typed(s, asked) ?? "sözleri silindi"}${found}`;
    }
    case "page":
    case "picture":
      // Nobody of ours should press on the address of a site we stayed out of.
      return (
        s.page && [
          s.page.opened === "shut" ? s.page.address : link(s.page.address),
          ` ${opened(s.page)}`,
        ]
      );
    case "hand_in": {
      const took = (said.took ?? {}) as Record<string, unknown>;
      const count = (key: string) =>
        Array.isArray(took[key]) ? (took[key] as unknown[]).length : 0;
      const pieces = [
        [count("claims"), "bilgi"],
        [count("signals") + count("stops"), "cevap"],
        [count("checks"), "denetim"],
        [count("lines"), "satır"],
      ] as const;
      const taken = pieces.filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}`);
      const back = said.refused?.length ?? 0;
      const all = [
        ...(taken.length > 0 ? [`Teslim etti: ${taken.join(", ")}`] : []),
        ...(back > 0 ? [`${back} parça geri çevrildi`] : []),
        ...(said.done ? ["işini bitirdi"] : []),
      ];
      return all.length > 0 ? all.join(", ") : "Teslim etmeye çalıştı";
    }
    case "note": {
      if (s.part === "door") return "Marka, müşterinin listelerinde arandı";
      if (s.error) return s.error;
      if (said.site) return ["Şartlarına bakıldı. ", termsOf(said.site)];
      if (said.no) return [NO[said.no], typed(s, asked) && `: ${typed(s, asked)}`];
      return s.said === null ? "Sözleri silindi" : "Not";
    }
  }
}

/** Which part of the page a step belongs to. */
function partIn(steps: readonly StepShown[]): (s: StepShown) => Shown {
  const written = steps.find((s) => s.part === "write")?.n ?? Number.POSITIVE_INFINITY;
  return (s) => (s.part === "recheck" && s.n > written ? "lines" : s.part);
}
/** The part it works on, or worked on last. */
const lastPart = (steps: readonly StepShown[]) => steps.slice(-1).map(partIn(steps))[0];

/** One part of the run: its steps in their order, its time and its cost. */
function partsOf(r: RunShown, time: (at: string) => string) {
  const asked = askedBy(r.steps);
  const of = partIn(r.steps);
  const last = lastPart(r.steps);
  return [...new Set(r.steps.map(of))].map((part) => {
    const mine = r.steps.filter((s) => of(s) === part);
    const isNow = r.stands.state === "running" && part === last;
    return html`<details class="part"${raw(isNow ? " open" : "")}><summary><span><span>${PART[part]}${isNow && html`<span class="tag warn">sürüyor</span>`} <span class="label">${many(mine.length)} adım</span></span><b>${lasted(sum(mine.map((s) => s.ms ?? 0)))}</b><b>${usd(sum(mine.map((s) => Number(s.usd))))}</b></span></summary><div class="in"><ol class="steps">${mine.map(
      (s) =>
        html`<li><time>${time(s.at).slice(-8)}</time><span class="${s.state === "failed" ? "warn" : ""}">${did(s, asked)}</span><b>${s.ms !== null && lasted(s.ms)}</b><b>${Number(s.usd) > 0 && usd(s.usd)}</b></li>`,
    )}</ol></div></details>`;
  });
}

// ---------- what a person has to know ----------
/** Every part of a finished file. A part that isn't done when a run stops is said. */
const TO_THE_FILE: readonly Shown[] = ["quick", "gather", "check", "write", "lines"];
/** The ends after which the rest is still to do. */
const isCut = ({ state, reason }: RunStands) =>
  state === "failed" || (state === "stopped" && reason !== "rule" && reason !== "below_line");

function toKnow(r: RunShown): Html[] {
  const { team, setup, stands, steps } = r;
  const list = (name: string, lines: Part[]) =>
    lines.length > 0 &&
    html`<div class="know"><p class="label">${name}</p><ul>${lines.map((l) => html`<li>${l}</li>`)}</ul></div>`;
  const ask = (key: string) =>
    team.questions.find((q) => q.key === key)?.ask ?? "Artık sorulmayan bir soru";
  const asked = askedBy(steps);

  const has = new Set([
    ...r.has,
    ...steps.flatMap((s) =>
      ((saidIn(s).took as { claims?: { question: string }[] } | undefined)?.claims ?? []).map(
        (c) => c.question,
      ),
    ),
  ]);
  const depth = stands.goal === "card" ? "quick" : setup.depth;
  const open = askedOf(team).filter((q) => isAsked(q.depth, depth) && !has.has(q.key));
  const of = partIn(steps);
  const isDone = (part: Shown) => steps.some((s) => of(s) === part && saidIn(s).done);
  const later = steps.reduce((at, s) => Math.max(at, TO_THE_FILE.indexOf(of(s))), -1);
  const undone = TO_THE_FILE.filter(
    (part, i) =>
      (part !== "quick" || later < 0) &&
      i >= later &&
      !isDone(part) &&
      (stands.goal === "file" || part === "quick"),
  );

  const left = new Map(Object.entries((r.tally as Tally | null)?.left ?? {}));
  if (r.hasWords) {
    left.clear();
    for (const { question } of steps.flatMap((s) => saidIn(s).left ?? []))
      left.set(question, (left.get(question) ?? 0) + 1);
  }

  const terms = steps.flatMap((s) => saidIn(s).site ?? []);
  const pages = steps.flatMap((s) => s.page ?? []);
  const hosts = (these: typeof pages) =>
    [...new Map(these.map((p) => [new URL(p.address).host, p])).entries()].map(
      ([host, p]) => `${host}: ${SHUT[p.why ?? ""] ?? p.why}`,
    );
  const shut = pages.filter((p) => p.opened === "shut");
  const each = [...new Map(pages.map((p) => [p.address, p])).values()];
  /** A person can read what no program of ours could. */
  const toLookAt = each.filter((p) => p.why === "picture" || p.why === "not_a_page");
  const unread = each.filter(
    (p) => ["refused", "empty", "failed"].includes(p.opened) && !toLookAt.includes(p),
  );
  const isChecks = (s: StepShown) => s.part === "check" || s.part === "recheck";
  const agent = (s: StepShown) => {
    const job = isChecks(s) ? "case_check" : "case_research";
    return team.agents.find((a) => a.job === job)?.name ?? "Bir ajan";
  };
  const orders = new Map<string, { address: string; by: Set<string> }>();
  for (const s of steps)
    for (const address of saidIn(s).gaveOrders ?? []) {
      // Two talks may have it with and without the last "/".
      const one = URL.parse(address)?.href ?? address;
      const known = orders.get(one) ?? { address, by: new Set<string>() };
      known.by.add(agent(s));
      orders.set(one, known);
    }
  const wanted = steps.filter((s) => WANTED.includes(saidIn(s).no as No));

  return [
    isCut(stands) &&
      list("Yapılmayan adımlar", [undone.map((p) => PART[p]).join(", ")].filter(Boolean)),
    isCut(stands) &&
      list(
        `Bakılmayan sorular: ${open.length}`,
        open.map((q) => q.ask),
      ),
    r.unchecked > 0 &&
      stands.state !== "running" &&
      list("Denetim", [`${r.unchecked} bilgiyi henüz kimse denetlemedi.`]),
    list(
      "Dosyaya girmeyen bilgiler",
      [...left].map(
        ([key, n]) => `${ask(key)} ${n === 1 ? "Bir bilgi" : `${n} bilgi`} iki kez geri çevrildi.`,
      ),
    ),
    list(
      "Emir veren sayfalar",
      [...orders.values()].map(({ address, by }) => `${address}: ${[...by].join(", ")} bildirdi`),
    ),
    list(
      "Koddan dönen istekler",
      wanted.map((s) => did(s, asked)),
    ),
    list("Şartlarını programın okuduğu siteler", terms.filter((t) => t.line !== null).map(termsOf)),
    list(
      "Şartları okunamadığı için girmediğimiz siteler. Başka bir çalışmada yeniden denenir",
      hosts(shut.filter((p) => p.why === "terms")),
    ),
    list("Girmediğimiz siteler", hosts(shut.filter((p) => p.why !== "terms"))),
    list(
      "Bir kişinin bakması gereken dosyalar",
      toLookAt.map((p) => [link(p.address), ` ${opened(p)}`]),
    ),
    list(
      "Okunamayan sayfalar",
      unread.map((p) => [link(p.address), ` ${opened(p)}`]),
    ),
    list(
      "Ajanların notu",
      steps.flatMap((s) => saidIn(s).note ?? []),
    ),
  ].filter((x) => x !== false);
}

// ---------- the page ----------
const field = (label: string, control: Html) =>
  html`<label><span>${label}</span>${control}</label>`;
const send = (action: string, inside: Part, look = "") =>
  html`<form class="${look}" method="post" action="${action}" enctype="multipart/form-data">${inside}</form>`;
const DEPTH = { quick: "hızlı", standard: "standart", deep: "derin" };

const clockIn = (timeZone: string) => {
  const clock = new Intl.DateTimeFormat("tr-TR", {
    ...{ timeZone, day: "2-digit", month: "2-digit", year: "numeric" },
    ...{ hour: "2-digit", minute: "2-digit", second: "2-digit" },
  });
  return (at: string) => clock.format(new Date(at));
};
/** Without its seconds. */
const minute = (time: string) => time.slice(0, -3);

/** A program works on it, or will: the page asks for itself again. */
export const isAlive = ({ stands, rests }: Pick<RunShown, "stands" | "rests">) =>
  stands.state === "running" || (stands.state === "waiting" && rests === null);

export function runPage(r: RunShown, here: RunsHere | null, style: string): string {
  const { stands, team, setup } = r;
  const time = clockIn(r.timeZone);
  const { says, since = null, next } = verdict(r);
  const isOpen = stands.state === "running" || stands.state === "waiting";
  const again = isAlive(r);
  const worked = sum(r.steps.map((s) => s.ms ?? 0));
  const waited = stands.seconds === null ? 0 : stands.seconds * 1000 - worked;
  const { searches } = (r.tally ?? {}) as Partial<Tally>;
  const know = toKnow(r);
  const now = lastPart(r.steps);
  const mayGoOn = isCut(stands) && r.hasWords && stands.reason !== "case_closed" && here !== null;
  const row = (name: string, value: Part) => html`<dt>${name}</dt><dd>${value}</dd>`;
  return write(html`<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${again && html`<meta http-equiv="refresh" content="${AGAIN_SECONDS};url=/cases/runs/${stands.id}?again=1">`}
<title>${r.case.name}, çalışma</title><style>${raw(style + CSS + FORMS + LOOK)}</style></head><body>
<header><p>${team.words.team}, ${r.customer}</p><p><a href="/cases">Bütün dosyalar</a></p></header>
<main>
<h1>${r.case.name}</h1>
<p class="under"><a href="/cases/${r.case.id}">Dosyayı aç</a></p>
<section class="answer">
<h2>${says}${stands.state === "running" && now && `: ${PART[now]}`}</h2>
<p class="big">${stands.seconds !== null && `${lasted(stands.seconds * 1000)}, `}${many(stands.lookups)} bakış, ${dollars(stands.usd)}. Sınır ${dollars(stands.limitUsd)}.</p>
${(since || next) && html`<p>${since && `${minute(time(since))} tarihinden beri. `}${next}</p>`}
${Number(r.held) > 0 && html`<p class="label">Bunun ${dollars(r.held)}lık kısmı yoldaki çağrılar için ayrıldı, harcanmayanı geri gelir.</p>`}
${waited > 60_000 && html`<p class="label">Sürenin ${lasted(waited)} kadarı beklemeyle geçti.</p>`}
${again && html`<p class="label">Bu sayfa ${AGAIN_SECONDS} saniyede bir yenilenir.</p>`}
${here?.missing && isOpen && html`<p class="warn">Bu HQ’da çalışmaları alacak program eksik ayarla duruyor: ${here.missing}</p>`}
${know}
<div class="forms">${isOpen && send("/api/cases/run/stop", html`<input type="hidden" name="run" value="${stands.id}"><button>Durdur</button>`, "alone")}
${mayGoOn && send("/api/cases/run/go-on", [html`<input type="hidden" name="run" value="${stands.id}">`, field("Yeni sınır, dolar", limitField(here, stands.limitUsd)), html`<button>Kaldığı yerden sürdür</button>`])}</div>
</section>
<section class="file"><h2>Adımlar</h2>
${r.steps.length === 0 ? html`<p class="under">Henüz adım yok.</p>` : [partsOf(r, time), html`<p class="sum"><span>Toplam</span><b>${lasted(worked)}</b><b>${usd(sum(r.steps.map((s) => Number(s.usd))))}</b></p>`]}</section>
<section class="file"><h2>Sipariş</h2><dl>
${row("Veren", `${r.by ?? "Artık listede olmayan biri"}, ${minute(time(r.at))}`)}
${row("İş", stands.goal === "card" ? "Yalnız hızlı bakış" : "Bitmiş dosya")}
${row("Derinlik", `${DEPTH[setup.depth]}: ${setup.questions} soru, en çok ${setup.lookups} bakış`)}
${row("Modeller", `Toplayan ${setup.models.gather}, denetleyen ${setup.models.check}, yazan ${setup.models.write}`)}
${row(
  "Fiyat günleri",
  Object.entries(setup.prices)
    .map(([what, on]) => `${what === "search" ? "arama" : what} ${day(on)}`)
    .join(", "),
)}
${
  searches &&
  row(
    "Aramalar",
    (["our_sites", "web"] as const).map(
      (way) =>
        html`<p>${way === "web" ? "Bütün webde" : "Açık sitelerde"}: ${searches[way].made} arama, ${searches[way].found} sonuç, ${searches[way].opened} sayfa açıldı, ${searches[way].held} bilgi denetimden geçti</p>`,
    ),
  )
}
${row("Çalışma", `${stands.tries} kez alındı. No ${stands.id}`)}
</dl></section>
</main></body></html>
`);
}
const limitField = (here: RunOffer, value = "") =>
  html`<input name="limit" type="number" step="0.01" min="0.01" max="${here.limitUsdMost}" value="${value}" required>`;

/** What the page of a case says of its runs: each with where it stands, and the form that starts the next one. */
export function runsOnCase(
  c: {
    id: string;
    team: RunShown["team"];
    isClosed: boolean;
    runs: (RunStands & { at: string })[];
    timeZone: string;
  },
  here: RunsHere | null,
): Html | null {
  const time = clockIn(c.timeZone);
  const isGoing = c.runs.some((r) => r.state === "waiting" || r.state === "running");
  const mayStart = here !== null && !isGoing && !c.isClosed;
  if (c.runs.length === 0 && !mayStart) return null;
  const option = (value: string, words: string, isUsual = false) =>
    html`<option value="${value}"${raw(isUsual ? " selected" : "")}>${words}</option>`;
  return html`<section class="file"><h2>Çalışmalar</h2>
<ul class="cases">${c.runs.map(
    (r) =>
      html`<li><a href="/cases/runs/${r.id}">${minute(time(r.at))}</a><span>${verdict({ stands: r, rests: null, team: c.team }).says}, ${many(r.lookups)} bakış, ${dollars(r.usd)}</span></li>`,
  )}</ul>
${
  mayStart &&
  html`<details><summary><span>Yeni çalışma başlat</span></summary><div class="in">${
    here.missing
      ? html`<p class="warn">Burada henüz çalışma başlamaz: ${here.missing}</p>`
      : send("/api/cases/run", [
          html`<input type="hidden" name="case" value="${c.id}">`,
          field(
            "Modeller",
            html`<select name="setup">${Object.entries(here.setups).map(([key, m]) => option(key, `${key}: ${m.gather} toplar, ${m.check} denetler`))}</select>`,
          ),
          field("Sınır, dolar", limitField(here)),
          field(
            "Derinlik",
            html`<select name="depth">${(["quick", "standard", "deep"] as const).map((d) => option(d, DEPTH[d], d === "standard"))}</select>`,
          ),
          field(
            "İş",
            html`<select name="goal">${option("file", "Bitmiş dosya", true)}${option("card", "Yalnız hızlı bakış")}</select>`,
          ),
          field(
            "En çok bakış",
            html`<input name="lookups" type="number" min="1" max="999" placeholder="boş kalırsa ekibin kendi sayısı">`,
          ),
          html`<button name="dry" value="yes">Önce ne başlayacağını göster</button>`,
          html`<button>Başlat</button>`,
        ])
  }</div></details>`
}</section>`;
}
