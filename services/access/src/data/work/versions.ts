// The settings of a team as a person changes them: the open draft, the same draft tried on what is finished, a new version,
// and the way back. A version is never changed. A run keeps the one it began with, because the run names it.

import type { WorkConfig, WorkPatch } from "@hq/contracts";
import type { VersionFile } from "../../customer/forms.js";
import { score } from "../../customer/score.js";
import { changesOf } from "../../customer/work/changes.js";
import { patched, wrongIn } from "../../customer/work/patch.js";
import { settingsOf } from "../../customer/work/settings.js";
import { sha256 } from "../../sha256.js";
import { toScore } from "../customer/case.js";
import { FACE } from "./faces.js";
import type { Face } from "./facts.js";
import { namesOf } from "./names.js";
import { wroteFile } from "./runs.js";
import type { Team } from "./teams.js";
import { rowsOf, WorkRefused, type WorkTx } from "./tx.js";

type Draft = { patch: WorkPatch | null; rev: number; who: string; at: string };
const draftOf = async (tx: WorkTx, team: Team, lock = false): Promise<Draft | null> => {
  if (lock)
    await tx.query("select 1 from customer_product where id = $1 for no key update", [
      team.productId,
    ]);
  const [found] = await rowsOf<Draft>(
    tx,
    "select patch, rev, who, at from team_draft where product_id = $1",
    [team.productId],
  );
  return found ?? null;
};
const CHANGED = "Siz çalışırken başka biri taslağı değiştirdi. Sayfayı yenileyip yeniden deneyin.";

function fits({ mostUsd }: WorkTx, team: Team, patch: WorkPatch): void {
  const wrong = wrongIn(team.file, patch, { monthUsd: team.monthUsd, mostUsd, forRun: false });
  if (wrong.length > 0) throw new WorkRefused("not_possible", wrong.join(" "));
}

export async function configOf(tx: WorkTx, team: Team): Promise<WorkConfig> {
  const names = await namesOf(tx);
  const draft = await draftOf(tx, team);
  const rows = await rowsOf<{
    id: string;
    n: number;
    at: string;
    who: string;
    note: string | null;
    patch: WorkPatch | null;
    before: VersionFile | null;
    files: number;
  }>(
    tx,
    `select v.id, v.n, v.at, v.who, v.note, v.patch, b.file as before,
            (select count(*)::int from case_run r join team_version x on x.id = r.version_id
              where ${wroteFile("r")} and (x.id = v.id or (x.for_run and x.made_from = v.id))) as files
       from team_version v left join team_version b on b.id = v.made_from
      where v.product_id = $1 and not v.for_run order by v.at desc, v.n desc limit 200`,
    [team.productId],
  );
  return {
    live: settingsOf(team.file, {
      ...{ version: team.version.n, monthUsd: team.monthUsd, mostUsd: tx.mostUsd },
    }),
    draft: draft?.patch
      ? {
          ...{ patch: draft.patch, changes: changesOf(team.file, draft.patch), rev: draft.rev },
          ...{ by: names(draft.who).name, at: draft.at },
        }
      : null,
    versions: rows.map((v) => ({
      ...{ n: v.n, at: v.at, by: names(v.who).name, note: v.note, files: v.files },
      changes: v.patch && v.before ? changesOf(v.before, v.patch) : [],
      live: v.id === team.version.id,
    })),
  };
}

/** Saves the draft whole. "rev" is the one the person began from: null when none was open. */
export async function saveDraft(
  tx: WorkTx,
  team: Team,
  { patch, rev }: { patch: WorkPatch | null; rev?: number | null },
): Promise<void> {
  const now = await draftOf(tx, team, true);
  if (rev !== undefined && rev !== (now?.patch ? now.rev : null))
    throw new WorkRefused("changed_since", CHANGED);
  if (patch) fits(tx, team, patch);
  if (!patch && !now?.patch) return;
  await tx.query(
    `insert into team_draft (product_id, customer_id, patch) values ($1, $2, $3::jsonb)
     on conflict (product_id) do update set patch = excluded.patch`,
    [team.productId, tx.customerId, patch && JSON.stringify(patch)],
  );
}

/** A new version made from the one in use. "forRun": one start's own, and never the one in use. */
export async function makeVersion(
  tx: WorkTx,
  team: Team,
  v: { patch: WorkPatch; note: string | null; forRun: boolean; file?: VersionFile },
): Promise<string> {
  const file =
    v.file ??
    patched(team.file, v.patch, {
      by: (await namesOf(tx))(`theirs:${tx.me.person}`).name,
      on: tx.company.today,
    });
  const [made] = await tx.query<{ id: string }>(
    `insert into team_version (customer_id, product_id, team, n, folder, sha256, file, made_from, patch, note, for_run)
     select $1, $2, $3, case when $9 then $4::int else m.n + 1 end, $5 || '-' || least(case when $9 then $4::int else m.n + 1 end, 999), $6, $7::jsonb, $8, $10::jsonb, $11, $9
       from (select max(n) as n from team_version where product_id = $2 and not for_run) m returning id::text`,
    [
      ...[tx.customerId, team.productId, file.team.team, team.version.n, tx.company.today],
      ...[await sha256(JSON.stringify(file)), JSON.stringify(file), team.version.id, v.forRun],
      ...[JSON.stringify(v.patch), v.note],
    ],
  );
  if (!made) throw new Error("the version was not written");
  return made.id;
}

export async function publish(tx: WorkTx, team: Team, given: { note: string; rev: number }) {
  const now = await draftOf(tx, team, true);
  if (!now?.patch || now.rev !== given.rev) throw new WorkRefused("changed_since", CHANGED);
  if (changesOf(team.file, now.patch).length === 0)
    throw new WorkRefused("not_possible", "Taslakta bir değişiklik yok.");
  fits(tx, team, now.patch);
  await makeVersion(tx, team, { patch: now.patch, note: given.note, forRun: false });
  await saveDraft(tx, team, { patch: null });
}

/** What leads from the settings in use back to an older version's: the draft a person looks at before they publish it. */
export async function restore(
  tx: WorkTx,
  team: Team,
  n: number,
  rev: number | null,
): Promise<void> {
  const [old] = await rowsOf<{ file: VersionFile }>(
    tx,
    "select file from team_version where product_id = $1 and n = $2 and not for_run",
    [team.productId, n],
  );
  if (!old) throw new WorkRefused("not_found");
  if (n === team.version.n) throw new WorkRefused("not_possible", "Bu sürüm zaten kullanımda.");
  await saveDraft(tx, team, { patch: backTo(team.file, old.file), rev });
}

/** Only what a patch can say. What else an older file had different is ours, and stays as it is now. */
export function backTo(now: VersionFile, old: VersionFile): WorkPatch {
  const at = { version: 0, monthUsd: null };
  const [a, b] = [settingsOf(now, at), settingsOf(old, at)];
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
  const moved = <T extends { key: string }, V>(
    x: readonly T[],
    y: readonly T[],
    of: (t: T) => V,
  ) => {
    const found = x.flatMap((one) => {
      const before = y.find((o) => o.key === one.key);
      return before && !same(of(one), of(before)) ? [[one.key, of(before)] as const] : [];
    });
    return found.length > 0 ? Object.fromEntries(found) : undefined;
  };
  const on = (t: { on: boolean }) => t.on;
  const signals = (s: typeof a) => s.score.parts.flatMap((p) => p.signals);
  const team = (s: typeof a) => s.questions.filter((q) => !q.own);
  const own = (s: typeof a) =>
    s.questions.filter((q) => q.own).map(({ key, ask }) => ({ key, ask }));
  const gates = a.gates.flatMap((g) => {
    const o = b.gates.find((x) => x.key === g.key);
    if (!o || g.locked) return [];
    const checks = g.checks.flatMap((c) => {
      const min = o.checks.find((x) => x.key === c.key)?.min;
      const isLine = c.min === a.score.line && min === b.score.line;
      return min != null && min !== c.min && !isLine ? [[c.key, min] as const] : [];
    });
    const to = {
      ...(o.onPass === g.onPass ? {} : { onPass: o.onPass }),
      ...(o.onFail === g.onFail ? {} : { onFail: o.onFail }),
      ...(o.approver && o.approver !== g.approver ? { approver: o.approver } : {}),
      ...(checks.length > 0 ? { checks: Object.fromEntries(checks) } : {}),
    };
    return Object.keys(to).length > 0 ? [[g.key, to] as const] : [];
  });
  const limits = {
    ...(a.limits.runUsd === b.limits.runUsd ? {} : { runUsd: b.limits.runUsd }),
    ...(a.limits.monthUsd === b.limits.monthUsd ? {} : { monthUsd: b.limits.monthUsd }),
    ...(a.limits.onLimit === b.limits.onLimit ? {} : { onLimit: b.limits.onLimit }),
  };
  const patch = {
    depth: a.depth.now === b.depth.now ? undefined : b.depth.now,
    services: moved(a.services, b.services, on),
    questions: moved(team(a), team(b), on),
    ownQuestions: same(own(a), own(b)) ? undefined : own(b),
    places: moved(a.places, b.places, on),
    gates: gates.length > 0 ? Object.fromEntries(gates) : undefined,
    line: a.score.line === b.score.line ? undefined : b.score.line,
    points: moved(signals(a), signals(b), (s) => s.points),
    rules: moved(a.rules, b.rules, on),
    assumptions: moved(a.assumptions, b.assumptions, (l) => ({ state: l.state, says: l.says })),
    never: same(a.never, b.never) ? undefined : b.never,
    clients: same(a.clients, b.clients) ? undefined : b.clients,
    limits: Object.keys(limits).length > 0 ? limits : undefined,
    outputs: moved(a.outputs, b.outputs, on),
  };
  return Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as WorkPatch;
}

const MEANS = [
  [
    "one_answer",
    "“Bir yanıt eksik”: puan sınırın altında, ama yalnız sizin bilebileceğiniz tek bir yanıt onu sınırın üstüne çıkarabilir.",
  ],
  ["stopped", "“Durduruldu”: puana bakılmadan, durduran bir kural dosyayı durdurdu."],
] as const;

/** The draft over every finished case: the same answers and checks, counted again. Nothing is read, paid or written. */
export async function tryDraft(tx: WorkTx, team: Team) {
  const draft = await draftOf(tx, team);
  if (!draft?.patch) throw new WorkRefused("not_possible", "Denenecek bir taslak yok.");
  const { patch } = draft;
  fits(tx, team, patch);
  const cases = await rowsOf<{ id: string; mode: string; about: Face }>(
    tx,
    `select c.id, c.mode, ${FACE} as about from customer_case c
      where c.product_id = $1 and exists (select from case_run r where r.case_id = c.id and ${wroteFile("r")}) order by c.no limit 500`,
    [team.productId],
  );
  // Both sides are counted now, by the same day, so only the draft makes a difference.
  const folder = `${team.version.at.slice(0, 10)}-1`;
  const at = (file: VersionFile) => ({ id: team.version.id, n: team.version.n, folder, file });
  const next = patched(team.file, patch);
  type Side = { value: number; outcome: ReturnType<typeof score>["outcome"] };
  const moved: { about: Face; before: Side; after: Side }[] = [];
  for (const c of cases) {
    const count = async (file: VersionFile) => {
      const scored = score(
        await toScore(tx, { caseId: c.id, version: at(file), today: tx.company.today }, c.mode),
      );
      return { value: scored.proven, outcome: scored.outcome };
    };
    const [before, after] = [await count(team.file), await count(next)];
    // A number that moves and leads to the same place changes nothing a person would do.
    if (before.outcome !== after.outcome) moved.push({ about: c.about, before, after });
  }
  return {
    cases: cases.length,
    moved: moved.toSorted((x, y) => x.about.no - y.about.no),
    notCounted: notCounted(patch),
    means: MEANS.filter(([o]) =>
      moved.some((m) => m.before.outcome === o || m.after.outcome === o),
    ).map(([, says]) => says),
  };
}

export function notCounted(patch: WorkPatch): string[] {
  const opened = (r: Record<string, boolean> | undefined) => Object.values(r ?? {}).includes(true);
  return [
    ...(opened(patch.questions) || patch.ownQuestions?.length
      ? ["Yeni açılan soruların yanıtı eski dosyalarda yok. Yeni çalışma gerekir."]
      : []),
    ...(patch.places ? ["Yer değişikliklerinin ne bulacağı ancak yeni çalışmada görülür."] : []),
    ...(patch.depth ? ["Derinliğin sonucu ancak yeni çalışmada görülür."] : []),
    ...(patch.services ? ["Hizmet değişikliği eski önerileri yeniden yazmaz."] : []),
    ...(patch.gates ? ["Biten dosyalar kapılardan yeniden geçirilmez."] : []),
    ...(patch.assumptions ? ["Varsayımlara dayanan yorumlar yeni çalışmada yeniden yazılır."] : []),
  ];
}
