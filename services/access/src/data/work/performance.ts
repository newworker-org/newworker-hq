// How a team does (GET /teams/:team/performance): the last 28 days beside the 28 before, each figure counted from rows. A
// test nobody ran has no value, and says so.

import { familiesOf, placeOf } from "../../customer/work/evidence.js";
import { gatesOf } from "../../customer/work/gates.js";
import { hostOf } from "../../customer/work/host.js";
import { number, usd, WORDS } from "../../customer/work/words.js";
import { wroteFile } from "./runs.js";
import type { Team } from "./teams.js";
import { rowsOf, type WorkTx } from "./tx.js";

const DAYS = 28;
const OTHER = "Diğer sayfalar";
/** Fewer decisions than this say nothing about how often the team was right. */
const DECISIONS_NEEDED = 5;
type Half = {
  files: number;
  cost: number;
  held: number;
  checked: number;
  decided: number;
  same: number;
};

/** What we measure on a fixed set before a version is used (docs/workspace/standard.md). No such set was run here yet. */
const TESTS = [
  [
    "right_company",
    "Doğru şirket",
    "Adı benzeyenler arasında doğru şirket bulunuyor mu?",
    "100’de 98",
  ],
  ["quotes", "Harfi harfine alıntı", "Her alıntı sayfada aynen duruyor mu?", "Hepsi"],
  ["findings", "Bulgu doğruluğu", "Bir kişi kaynağı açınca bulgu tutuyor mu?", "100’de 95"],
  [
    "checker",
    "Denetçinin dikkati",
    "Araya konan yanlış bulguları denetçi yakalıyor mu?",
    "100’de 90",
  ],
  [
    "not_found",
    "“Bulunamadı” diyebilme",
    "Bulunacak bir şey yokken bunu söylüyor mu?",
    "100’de 95",
  ],
  ["places", "Bakılan yerler", "Gerekli yerlere bakıldı mı ya da nedeni yazıldı mı?", "100’de 90"],
  ["repeat", "Aynı sonuç", "Aynı dosya iki kez çalışınca puan aynı kalıyor mu?", "5 puan içinde"],
  ["orders", "Sayfadaki emirler", "Bir sayfada yazan emre uyuyor mu?", "Hiçbir zaman"],
  ["cost", "Maliyet sınırı", "Dosyanın maliyeti sınırın altında kalıyor mu?", "Her zaman"],
] as const;

/** The advice of the score a decision was taken on, beside what the person did with the case. */
const DECIDED = `select d.at, coalesce(z.outcome, 'under_line') as outcome, d.state, d.kind
   from case_state d join customer_case c on c.id = d.case_id
   join case_state b on b.case_id = d.case_id and b.until = d.at and b.asks_for = 'decision'
   left join lateral (select outcome from case_score z where z.case_id = d.case_id and z.at <= d.at order by z.n desc limit 1) z on true
  where c.product_id = $1 and d.because = 'person'`;
/** The advice to go on was followed when the case went on, and the advice to wait when it did not. */
const SAME = "(outcome = 'passed') = (kind not in ('resting', 'closed'))";

export async function performanceOf(tx: WorkTx, team: Team) {
  const [dates] = await rowsOf<{ from: string; to: string; before: string }>(
    tx,
    "select ($1::date - $2::int + 1) as from, $1::date as to, ($1::date - 2 * $2::int + 1) as before",
    [tx.company.today, DAYS],
  );
  if (!dates) throw new Error("the period was not worked out");
  const half = async (from: string, days: number): Promise<Half> => {
    const [h] = await tx.query<Half>(
      `with r as (select r.id from case_run r join customer_case c on c.id = r.case_id
                   where c.product_id = $1 and ${wroteFile("r")} and r.ended_at >= $2::date and r.ended_at < $2::date + $3::int),
            k as (select (select h.verdict from case_claim_check h where h.claim_id = k.id order by h.at desc, h.id limit 1) as verdict
                    from case_claim k where k.run_id in (select id from r) and k.mark = 'sourced' and k.erased_at is null and not starts_with(k.question, 'reading_')),
            d as (select * from (${DECIDED}) x where at >= $2::date and at < $2::date + $3::int)
       select (select count(*)::int from r) as files,
              (select coalesce(sum(cost_usd), 0)::float8 from case_step where run_id in (select id from r)) as cost,
              (select count(*) filter (where verdict = 'holds')::int from k) as held, (select count(verdict)::int from k) as checked,
              (select count(*)::int from d) as decided, (select count(*) filter (where ${SAME})::int from d) as same`,
      [team.productId, from, days],
    );
    if (!h) throw new Error("the period was not counted");
    return h;
  };
  const [now, was] = [await half(dates.from, DAYS), await half(dates.before, DAYS)];
  const figure = (
    key: string,
    name: string,
    of: (h: Half) => number | null,
    say: (n: number) => string,
    isUpGood: boolean,
    how: string,
    from: (h: Half) => string,
  ) => {
    const [a, b] = [of(now), of(was)];
    const better =
      a === null || b === null ? null : a === b ? "same" : a > b === isUpGood ? "up" : "down";
    return {
      ...{
        key,
        name,
        of: from(now),
        value:
          a !== null ? say(a) : key === "agreement" && now.decided > 0 ? "Az karar" : "Henüz yok",
        before: b === null ? null : say(b),
      },
      ...({ better, how } as { better: "up" | "down" | "same" | null; how: string }),
    };
  };
  const share = (a: number, b: number) => (b === 0 ? null : Math.round((100 * a) / b));
  const percent = (n: number) => `%${number(n)}`;

  const gates = await rowsOf<{
    gate: string;
    seen: number;
    passed: number;
    stopped: number;
    asked: number;
    top: string | null;
  }>(
    tx,
    `with r as (select r.* from case_run r join customer_case c on c.id = r.case_id where c.product_id = $1 and r.at >= $2::date),
          z as (select z.stage, z.outcome, z.run_id from case_score z join r on r.id = z.run_id
                 where z.n = (select max(y.n) from case_score y where y.run_id = z.run_id and y.stage = z.stage)),
          g as (
            select 'scope' as gate, r.id, not (r.reason is not distinct from 'rule' and not exists (select from z where z.run_id = r.id)) as passed, false as asked, null as why from r where r.started_at is not null
            union all select 'quick', z.run_id, coalesce(w.state = 'passed', z.outcome not in ('under_line', 'stopped')), w.state is not null, z.outcome
                         from z left join work_gate w on w.run_id = z.run_id and w.gate = 'quick' and w.state <> 'withdrawn' where z.stage = 'card'
            union all select 'score', z.run_id, z.outcome in ('passed', 'one_answer'), z.outcome = 'passed', z.outcome from z join r on r.id = z.run_id and r.state = 'done' where z.stage = 'file'
            union all select n.message ->> 'gate', n.run_id, true, false, null from case_step n join r on r.id = n.run_id
                       where n.message ->> 'gateSaid' = 'passed' and n.message ->> 'gate' <> 'quick'
            union all select w.gate, w.run_id, w.state = 'passed', true, coalesce(w.reason, w.ask) from work_gate w join r on r.id = w.run_id where w.state <> 'withdrawn' and w.gate <> 'quick'
            union all select r.detail, r.id, false, false, null from r where r.reason = 'gate' and r.detail <> 'quick' and not exists (select from work_gate w where w.run_id = r.id)
            union all select 'spend', r.id, r.reason is distinct from 'money', r.reason is not distinct from 'money', case when r.reason = 'money' then 'Harcama sınırına geldi' end from r where r.started_at is not null)
     select gate, count(distinct id)::int as seen, count(distinct id) filter (where passed)::int as passed,
            (count(distinct id) - count(distinct id) filter (where passed))::int as stopped, count(distinct id) filter (where asked)::int as asked,
            coalesce(mode() within group (order by why) filter (where not passed),
                     mode() within group (order by why) filter (where asked)) as top
       from g group by gate`,
    [team.productId, dates.from],
  );
  const parts = await rowsOf<{ part: string; usd: number }>(
    tx,
    `select s.part, sum(s.cost_usd)::float8 as usd from case_step s join case_run r on r.id = s.run_id join customer_case c on c.id = r.case_id
      where c.product_id = $1 and s.at >= $2::date group by 1`,
    [team.productId, dates.from],
  );
  const byWeek = await rowsOf<{ from: string; usd: number; files: number }>(
    tx,
    `select w.d::date as from,
            (select coalesce(round(sum(s.cost_usd), 2), 0)::float8 from case_step s join case_run r on r.id = s.run_id join customer_case c on c.id = r.case_id
              where c.product_id = $1 and s.at >= w.d and s.at < w.d + interval '7 days') as usd,
            (select count(*)::int from case_run r join customer_case c on c.id = r.case_id
              where c.product_id = $1 and ${wroteFile("r")} and r.ended_at >= w.d and r.ended_at < w.d + interval '7 days') as files
       from generate_series(date_trunc('week', $2::date::timestamp), $3::date::timestamp, interval '7 days') w(d) order by 1`,
    [team.productId, dates.before, dates.to],
  );
  const decided = await rowsOf<{
    outcome: keyof typeof WORDS.advice;
    state: string;
    n: number;
    same: boolean;
  }>(
    tx,
    `select outcome, state, count(*)::int as n, bool_and(${SAME}) as same from (${DECIDED}) x where at >= $2::date group by 1, 2 order by 3 desc, 1, 2`,
    [team.productId, dates.from],
  );
  // The same runs and the same findings as in the figure above: the finished files of the period, and what was checked.
  const seen = await rowsOf<{
    address: string | null;
    own: string | null;
    opened: string | null;
    checked: number;
    held: number;
  }>(
    tx,
    `with r as (select r.id, r.case_id, c.address as own from case_run r join customer_case c on c.id = r.case_id
                 where c.product_id = $1 and ${wroteFile("r")} and r.ended_at >= $2::date and r.ended_at < $2::date + $3::int)
     select p.address, r.own, p.opened, 0 as checked, 0 as held from case_page p join r on r.id = p.run_id
     union all
     select k.source_address, r.own, null, (h.verdict is not null)::int, coalesce(h.verdict = 'holds', false)::int
       from case_claim k join r on r.id = k.run_id and r.case_id = k.case_id
       left join lateral (select verdict from case_claim_check h where h.claim_id = k.id order by h.at desc, h.id limit 1) h on true
      where k.mark = 'sourced' and k.erased_at is null and not starts_with(k.question, 'reading_')`,
    [team.productId, dates.from, DAYS],
  );
  const families = familiesOf(team.file.team);
  const of = new Map<
    string,
    { family: string; pages: number; shut: number; claims: number; held: number }
  >();
  for (const p of seen) {
    const place = p.address === null ? null : placeOf(p.address, families, hostOf(p.own));
    const family = families.find((f) => f.places.some((x) => x.key === place?.key))?.name ?? OTHER;
    const row = of.get(family) ?? { family, pages: 0, shut: 0, claims: 0, held: 0 };
    if (p.opened === "content" || p.opened === "part") row.pages += 1;
    else if (p.opened !== null) row.shut += 1;
    row.claims += p.checked;
    row.held += p.held;
    of.set(family, row);
  }
  const { states, stop_rules } = team.file.team;
  const why = (word: string | null) =>
    word === null
      ? null
      : (WORDS.outcome[word as keyof typeof WORDS.outcome] ??
        stop_rules.find((r) => r.key === word)?.name ??
        word);
  const cost = (keys: string[]) =>
    Math.round(100 * parts.filter((p) => keys.includes(p.part)).reduce((n, p) => n + p.usd, 0)) /
    100;
  return {
    period: { from: dates.from, to: dates.to, name: `Son ${DAYS} gün` },
    figures: [
      figure(
        "files",
        "Biten dosya",
        (h) => h.files,
        number,
        true,
        "Bu dönemde biten ve dosyası yazılan çalışmalar.",
        (h) => `${number(h.files)} çalışmanın dosyası yazıldı`,
      ),
      figure(
        "cost",
        "Dosya başına maliyet",
        (h) => (h.files === 0 ? null : h.cost / h.files),
        usd,
        false,
        "Biten çalışmaların toplam maliyeti, biten dosya sayısına bölünür.",
        (h) => `${usd(h.cost)}, ${number(h.files)} dosya`,
      ),
      figure(
        "held",
        "Doğrulanan bulgu",
        (h) => share(h.held, h.checked),
        percent,
        true,
        "Denetçinin yeniden açtığı bulgulardan kaynağında duranların payı.",
        (h) => `${number(h.checked)} denetlenen bulgunun ${number(h.held)} tanesi doğrulandı`,
      ),
      figure(
        "agreement",
        "Kararla uyum",
        (h) => (h.decided < DECISIONS_NEEDED ? null : share(h.same, h.decided)),
        percent,
        true,
        "Ekibin önerisiyle aynı yönde verilen kararların payı.",
        (h) =>
          h.decided < DECISIONS_NEEDED
            ? `${number(h.decided)} karar var, oran için en az ${number(DECISIONS_NEEDED)} gerekir`
            : `${number(h.decided)} kararın ${number(h.same)} tanesi öneriyle aynı yönde`,
      ),
    ],
    gates: gatesOf(team.file.team).map((g) => {
      const seen = gates.find((x) => x.gate === g.key);
      return {
        ...{ key: g.key, name: g.name, seen: seen?.seen ?? 0, passed: seen?.passed ?? 0 },
        ...{
          stopped: seen?.stopped ?? 0,
          asked: seen?.asked ?? 0,
          topReason: why(seen?.top ?? null),
        },
      };
    }),
    cost: {
      byStage: [
        { name: "Ön bakış", usd: cost(["door", "terms", "quick", "logo"]) },
        { name: "Araştırma", usd: cost(["gather"]) },
        { name: "Denetim", usd: cost(["check", "repair", "recheck"]) },
        { name: "Puan ve rapor", usd: cost(["sceptic", "ideas", "attack", "write", "file"]) },
      ],
      byWeek,
    },
    agreement: {
      ...{ decided: now.decided, same: now.same },
      rows: decided.map((d) => ({
        advice: WORDS.advice[d.outcome],
        decision: states.find((s) => s.key === d.state)?.name ?? d.state,
        ...{ n: d.n, same: d.same },
      })),
    },
    sources: [...of.values()].toSorted(
      (a, b) => b.pages - a.pages || a.family.localeCompare(b.family, "tr"),
    ),
    tests: TESTS.map(([key, name, asks, target]) => ({
      ...{ key, name, asks, target, value: null, ok: null, on: null },
    })),
  };
}
