// A start: what would happen, said before anything is paid, and the start itself. Both go through the same checks, so a
// plan never promises what a start refuses. Time and money come from this team's own finished runs, or they are not known.

import type { WorkPatch, WorkPlan, WorkPlanIn } from "@hq/contracts";
import { askedOf, isAsked } from "../../customer/forms.js";
import { eachOnce, findListed } from "../../customer/listed.js";
import type { RunOffer } from "../../customer/run-order.js";
import { changesOf } from "../../customer/work/changes.js";
import { familiesOf } from "../../customer/work/evidence.js";
import { gatesOf, STAGE } from "../../customer/work/gates.js";
import { hostOf } from "../../customer/work/host.js";
import { stagesOf } from "../../customer/work/line.js";
import { patched, wrongIn } from "../../customer/work/patch.js";
import { DEFAULT_RUN_USD } from "../../customer/work/settings.js";
import { number, usd } from "../../customer/work/words.js";
import { backToWork, openCase } from "../customer/case.js";
import { orderRun } from "../customer/runs.js";
import { inTheirWords } from "./answer.js";
import { FACE } from "./faces.js";
import type { Face } from "./facts.js";
import { notReady } from "./office.js";
import { monthOf, WORKED_MS, wroteFile } from "./runs.js";
import type { Team } from "./teams.js";
import { rowsOf, WorkRefused, type WorkTx } from "./tx.js";
import { makeVersion } from "./versions.js";

/** Fewer finished runs than this say nothing about the next one. */
const RUNS_NEEDED = 3;

type Known = {
  id: string;
  face: Face;
  address: string | null;
  names: string[];
  state: string;
  kind: string;
  asks: string | null;
  open: boolean;
};
type Planned = WorkPlan["cases"][number] & { id: string | null; kind: string | null };

const isEmpty = (patch: WorkPatch) => Object.keys(patch).length === 0;

/** Everything a plan and a start share. "stops": sentences that keep it from starting. */
async function look(tx: WorkTx, team: Team, asked: WorkPlanIn) {
  const wrong = wrongIn(team.file, asked.patch, {
    ...{ monthUsd: team.monthUsd, mostUsd: tx.mostUsd, forRun: true },
  });
  // What the patch may not do stops the start, and the plan says it: the rest is shown as it would be without it.
  const file = wrong.length > 0 ? team.file : patched(team.file, asked.patch);
  const mode = file.team.modes.find((m) => m.key === asked.mode);
  if (!mode) throw new WorkRefused("bad_request");
  const all = await rowsOf<Known>(
    tx,
    `select c.id, ${FACE} as face, c.address, array[c.name] || c.other_names as names, s.state, s.kind, s.asks_for as asks,
            exists (select from case_run r where r.case_id = c.id and (r.state in ('waiting', 'running')
              or (r.state = 'stopped' and exists (select from work_gate g where g.run_id = r.id and g.state = 'open')))) as open
       from customer_case c join case_state s on s.case_id = c.id and s.until is null where c.product_id = $1`,
    [team.productId],
  );
  const low = (t: string) => t.trim().toLocaleLowerCase("tr");
  const taken = new Set<string>();
  const cases = asked.about.map((a): Planned => {
    const raw = a.address?.trim() || null;
    const address = raw && !/^https?:\/\//i.test(raw) ? `https://${raw}` : raw;
    const host = hostOf(address);
    const known = all.find((k) =>
      host && hostOf(k.address)
        ? hostOf(k.address) === host
        : k.names.some((n) => low(n) === low(a.name)),
    );
    const site = address ?? known?.address ?? null;
    const base = { name: a.name, address: host ? address : site, about: known?.face ?? null };
    const say = (state: Planned["state"], line: string | null) => ({
      ...{ ...base, state, line, id: known?.id ?? null, kind: known?.kind ?? null },
    });
    const brand = { names: eachOnce([a.name, ...(known?.names ?? [])]), address: site };
    const never = findListed(file.profile.never_contact, brand);
    if (never) return say("never", `Çalışılmayacaklar listenizde: ${never.name}.`);
    const client = findListed(file.profile.clients, brand);
    if (client) return say("client", `Bugünkü müşteriler listenizde: ${client.name}.`);
    if (!hostOf(site)) return say("no_address", "Sitesini yazın. Adı tek başına yetmez.");
    const once = hostOf(site) ?? low(a.name);
    if (taken.has(once)) return say("known", "Bu listede iki kez var.");
    taken.add(once);
    if (known?.open) return say("known", "Açık bir çalışması var. Önce onun bitmesi gerekir.");
    if (known?.kind === "closed")
      return say("known", "Dosyası kapalı. Önce yeniden açılması gerekir.");
    if (known?.kind === "waiting" && known.asks !== "answer")
      return say("known", "Dosyası bir kararınızı bekliyor. Önce onu yanıtlayın.");
    return say("ready", known ? "Dosyası var, çalışma onu sürdürür." : null);
  });
  const goal = file.team.limits.depth === "quick" ? ("card" as const) : ("file" as const);
  const depth = file.team.limits.depth ?? "standard";
  const limitUsd = file.team.limits.run_usd ?? DEFAULT_RUN_USD;
  const month = (await monthOf(tx, tx.teams))(team);
  // What runs now may still spend up to its own limit, so that money is not free any more.
  const [held] = await tx.query<{ usd: number }>(
    `select coalesce(sum(greatest(r.limit_usd - (select coalesce(sum(s.cost_usd), 0) from case_step s where s.run_id = r.id), 0)), 0)::float8 as usd
       from case_run r join customer_case c on c.id = r.case_id where c.product_id = $1 and r.state in ('waiting', 'running')`,
    [team.productId],
  );
  // The month says one number everywhere: the limit less what was spent. What runs now may still take from it.
  const monthLeft = month.limitUsd === null ? null : Math.max(0, month.limitUsd - month.costUsd);
  const kept = held?.usd ?? 0;
  const free = monthLeft === null ? null : Math.max(0, monthLeft - kept);
  const ready = cases.filter((c) => c.state === "ready");
  const stops: string[] = [...wrong, ...(await notReady(tx))];
  if (tx.mostUsd === null) stops.push("Şu anda çalışma başlatılamıyor. Bize yazın, bakalım.");
  else if (limitUsd > tx.mostUsd && wrong.length === 0)
    stops.push(`Bir çalışmanın sınırı en çok ${usd(tx.mostUsd)} olabilir.`);
  const takes = mode.takes ?? "one";
  if (takes === "none")
    stops.push("Bu biçim henüz buradan başlatılamıyor. Adını bildiğiniz bir şirketle başlayın.");
  else if (asked.about.length === 0) stops.push("Bir şirket yazın.");
  else if (takes === "one" && asked.about.length > 1)
    stops.push(
      "Bu biçim tek şirketle çalışır. Birden çok şirket için “Liste” gibi bir biçim seçin.",
    );
  else if (ready.length === 0) stops.push("Bu şirketlerin hiçbiriyle şu anda başlanamıyor.");
  const isShort = free !== null && free < limitUsd * Math.max(1, ready.length);
  if (isShort)
    stops.push(
      `${kept > 0 ? `Bu ay ${usd(monthLeft ?? 0)} kaldı, süren çalışmalar bunun ${usd(kept)} kadarını harcayabilir.` : `Bu ay ${usd(monthLeft ?? 0)} kaldı.`} ${number(Math.max(1, ready.length))} çalışmanın sınırı ${usd(limitUsd * Math.max(1, ready.length))}.`,
    );
  if (
    month.filesPlanned !== null &&
    goal === "file" &&
    month.files + ready.length > month.filesPlanned
  )
    stops.push(
      `Ayda ${number(month.filesPlanned)} dosya planlandı, ${number(month.files)} tanesi bitti. Bu başlangıç planı aşar.`,
    );
  return { file, mode, cases, ready, goal, depth, limitUsd, monthLeft, isShort, stops };
}

/** From the finished runs of this team at the same depth: the middle of them, from the fifth part to the fourth. */
async function past(tx: WorkTx, team: Team, goal: string, depth: string) {
  const [p] = await tx.query<Record<"n" | "c1" | "c2" | "m1" | "m2" | "u1" | "u2", number>>(
    `with r as (
       select ${WORKED_MS} / 60000.0 as minutes,
              (select count(*) from case_step s where s.run_id = r.id and s.kind = 'model') as calls,
              (select sum(s.cost_usd) from case_step s where s.run_id = r.id) as usd
         from case_run r join customer_case c on c.id = r.case_id
        where c.product_id = $1 and r.goal = $2 and r.state = 'done' and ($2 = 'card' or ${wroteFile("r")}) and ($2 = 'card' or r.setup ->> 'depth' = $3)
        order by r.ended_at desc limit 50)
     select count(*)::int as n,
            coalesce(percentile_cont(0.2) within group (order by calls), 0)::float8 as c1, coalesce(percentile_cont(0.8) within group (order by calls), 0)::float8 as c2,
            coalesce(percentile_cont(0.2) within group (order by minutes), 0)::float8 as m1, coalesce(percentile_cont(0.8) within group (order by minutes), 0)::float8 as m2,
            coalesce(percentile_cont(0.2) within group (order by usd), 0)::float8 as u1, coalesce(percentile_cont(0.8) within group (order by usd), 0)::float8 as u2 from r`,
    [team.productId, goal, depth],
  );
  return p && p.n >= RUNS_NEEDED ? p : null;
}

const cents = (n: number) => Math.round(n * 100) / 100;

export async function planOf(tx: WorkTx, team: Team, asked: WorkPlanIn): Promise<WorkPlan> {
  const l = await look(tx, team, asked);
  const { file } = l;
  const n = l.ready.length;
  const before = await past(tx, team, l.goal, l.depth);
  const gates = gatesOf(file.team);
  // The gates of a file stop a run. A team whose file names none works as its flow says, and asks at the end.
  const asks = (key: string) => {
    const g = gates.find((x) => x.key === key);
    if (!g || g.locked || (!file.team.gates && key !== "score")) return null;
    if (g.on_pass === "ask") return "geçince size sorar";
    return g.on_fail === "ask" ? "geçemezse size sorar" : null;
  };
  const stages: WorkPlan["stages"] = [];
  for (const s of stagesOf(file.team)) {
    stages.push({ name: s.name, line: s.does, asks: false });
    for (const g of gates.filter((x) => x.after === s.key && x.key !== "spend")) {
      const ask = asks(g.key);
      const line = `${g.checks.map((c) => (c.min === undefined ? c.text : `${c.text}: en az ${number(c.min)}${c.unit ? ` ${c.unit}` : ""}`)).join(". ")}${ask ? `. ${ask}` : ""}`;
      stages.push({ name: g.name, line, asks: ask !== null });
    }
    if (l.goal === "card" && s.key === STAGE.quick) break;
  }
  const notes: WorkPlan["notes"] = l.stops.map((text) => ({ kind: "stops", text }));
  const warn = (text: string) => notes.push({ kind: "warns", text });
  const left = asked.about.length - n;
  if (left > 0 && n > 0) warn(`${number(left)} şirketle başlanmayacak. Nedeni satırında yazıyor.`);
  if (!before)
    warn(
      "Bu derinlikte yeterince bitmiş çalışma yok. Süre bilinmiyor, maliyet yalnız sınırla biliniyor.",
    );
  // The cost is what such runs cost, whatever the limit is. A limit under it is worth a word before, not after.
  else if (l.limitUsd < before.u1)
    warn(
      `Bu sınırla çoğu çalışma yarıda durur: benzerleri ${usd(cents(before.u1))} ile ${usd(cents(before.u2))} arasında tuttu.`,
    );
  else if (l.limitUsd < before.u2)
    warn(
      `Bu sınırla bazı çalışmalar yarıda durur: benzerleri ${usd(cents(before.u2))} tutarına çıktı.`,
    );
  const first = l.ready[0];
  if (first && l.stops.length === 0)
    warn(`İlk olarak ${first.name} listelerinizle karşılaştırılacak, sonra sitesi okunacak.`);
  const places = familiesOf(file.team).flatMap((f) => f.places);
  const depth = l.goal === "card" ? "quick" : l.depth;
  return {
    cases: l.cases.map(({ id: _, kind: __, ...c }) => c),
    ...{ stages, notes },
    questions: askedOf(file.team).filter((q) => isAsked(q.depth, depth)).length,
    places: places.filter((p) => p.on !== false && p.access === "open").length,
    changes: changesOf(team.file, asked.patch),
    calls: { low: Math.floor((before?.c1 ?? 0) * n), high: Math.ceil((before?.c2 ?? 0) * n) },
    // They go side by side as far as the engine lets them, so more than one take at least as long as one.
    minutes: {
      low: Math.floor(before?.m1 ?? 0),
      high: Math.ceil((before?.m2 ?? 0) * Math.max(1, n)),
    },
    costUsd: {
      low: cents((before?.u1 ?? 0) * n),
      high: cents((before?.u2 ?? l.limitUsd) * n),
    },
    ...{ limitUsd: l.limitUsd, monthLeftUsd: l.monthLeft === null ? null : cents(l.monthLeft) },
  };
}

export async function start(tx: WorkTx, team: Team, asked: WorkPlanIn, offer: RunOffer | null) {
  // Two starts at one moment look at the same month: one after the other.
  await tx.query("select 1 from customer_product where id = $1 for no key update", [
    team.productId,
  ]);
  const l = await look(tx, team, asked);
  const models = Object.values(offer?.setups ?? {})[0];
  if (l.stops.length > 0)
    throw new WorkRefused(l.isShort ? "over_limit" : "not_possible", l.stops.join(" "));
  if (!offer || !models)
    throw new WorkRefused("not_possible", "Şu anda çalışma başlatılamıyor. Bize yazın, bakalım.");
  const who = `theirs:${tx.me.person}`;
  const today = tx.company.today;
  return inTheirWords(async () => {
    const versionId = isEmpty(asked.patch)
      ? undefined
      : await makeVersion(tx, team, { patch: asked.patch, note: null, forRun: true });
    const made: string[] = [];
    for (const c of l.ready) {
      await tx.as(who);
      const caseId =
        c.id ??
        (
          await openCase(
            tx,
            {
              ...{
                productId: team.productId,
                mode: l.mode.key,
                name: c.name,
                address: c.address,
                who,
              },
            },
            today,
          )
        ).id;
      if (c.kind === "resting") await backToWork(tx, caseId, who, today);
      const order = {
        ...{ caseId, goal: l.goal, models, depth: l.depth, searchPriced: offer.searchPriced, who },
        ...{ limitUsd: l.limitUsd.toFixed(4), ...(versionId ? { versionId } : {}) },
      };
      made.push((await orderRun(tx, order, today)).id);
    }
    const runs = await rowsOf<{ id: string; no: number; about: Face }>(
      tx,
      `select r.id, r.no, ${FACE} as about from case_run r join customer_case c on c.id = r.case_id where r.id = any($1::uuid[]) order by r.no`,
      [made],
    );
    return { runs };
  });
}
