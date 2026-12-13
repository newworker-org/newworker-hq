// Contract list 7, line 2: Önerilen (GET /api/suggestions). What the HQ suggests next, from what the database holds.
// Read only: no model call, nothing written. Every number comes from config/research.yaml ("suggestions") and the
// budget rows run:<depth> (runCaps, data/plan.ts): none is copied here.
//
// The rule (brief contract-list-7, line 2, as Muhammed was shown it):
//   - a company Brain with open questions and no round started in quiet_days: a round, deep from deep_from questions;
//   - a company Brain whose card has fields still unknown (value null, "Bilinmiyor" on screen): a card_depth round;
//   - a Brain with files given to it (upload, share link, import) that could not be read: reread them, at files x the
//     Brain's mean cost of reading one file (a read task's model steps) over
//     read_days (model steps of read_workers), or no cost when it has none;
//   - Brains that wait on nobody first (no open gate step, whoever would owe it: Beyinler's "Sıradaki adım" empty),
//     then by open questions, then by name;
//   - a paused, archived or to-be-deleted Brain, or one at its month cap as the money wrapper keeps it (package plus
//     lifts, less Ask's reserve), gets none.
// `brain`, `task` and `run_step` are not sealed; `claim`, `record` and `package` are, so each Brain is named in turn.

import { companyCard, type RESEARCH_DEPTHS, type SuggestionLine } from "@hq/contracts";
import type { SuggestionSettings } from "../work/research-config-text.js";
import { BRAIN_COLUMNS, type BrainRow, claimCounts, listExtras } from "./brains.js";
import { type BrainMonth, brainMonthSpend } from "./money.js";
import { runCaps } from "./plan.js";
import { ROUND_KIND, ROUND_WORKER } from "./rounds.js";
import { inBrain, type Tx } from "./tx.js";

type Depth = (typeof RESEARCH_DEPTHS)[number];

const DEPTH_WORD: Record<Depth, string> = { light: "hafif", standard: "standart", deep: "derin" };

type Facts = {
  row: BrainRow & { card: unknown };
  holes: number;
  waitsOnNobody: boolean;
  atAllowance: boolean;
  roundLately: boolean;
  failedFiles: number;
  meanRead: string | null;
};

/** The numbers the rule reads for one Brain. The caller has named it (inBrain). */
async function factsOf(
  tx: Tx,
  row: BrainRow & { card: unknown },
  input: { now: Date; month: BrainMonth; settings: SuggestionSettings },
): Promise<Facts> {
  const counts = await claimCounts(tx, row.id, row.kind);
  const extras = await listExtras(tx, row, input.now);
  const spend = await brainMonthSpend(tx, row.id, input.month);
  // The cap the money wrapper holds the Brain's work to: its allowance less Ask's reserve (model/index.ts).
  const allowance =
    spend === null
      ? null
      : Math.max(Number(spend.monthUsd) + Number(spend.liftUsd) - Number(spend.askReserveUsd), 0);
  const day = 24 * 60 * 60 * 1000;
  const rows = await tx.query<{ lately: boolean; failed: number; mean: string | null }>(
    `select exists (select 1 from task t
                     where t.brain_id = $1 and t.parent_id is null and t.worker = $2 and t.kind = $3
                       and t.created_at >= $4) as lately,
            (select count(*)::int from record r
              where r.brain_id = $1 and r.origin in ('upload', 'share_link', 'import')
                and r.state = 'failed') as failed,
            -- One file's read: the sum of a read task's model steps, averaged over its tasks.
            (select avg(f.usd)::text from (
               select sum(s.cost_usd) as usd from run_step s
                where s.brain_id = $1 and s.worker = any($5::text[]) and s.kind = 'model'
                  and s.at >= $6 and s.at <= $7
                group by s.task_id) f) as mean`,
    [
      row.id,
      ROUND_WORKER,
      ROUND_KIND,
      new Date(input.now.getTime() - input.settings.quietDays * day),
      input.settings.readWorkers,
      new Date(input.now.getTime() - input.settings.readDays * day),
      input.now,
    ],
  );
  const r = rows[0];
  return {
    row,
    holes: counts.holes ?? 0,
    waitsOnNobody: extras.next_step === null,
    atAllowance: spend !== null && allowance !== null && Number(spend.spentUsd) >= allowance,
    roundLately: r?.lately ?? false,
    failedFiles: r?.failed ?? 0,
    meanRead: r?.mean ?? null,
  };
}

/** The card's fields still unknown (no value), over its groups. A card that does not read gives 0. */
function unknownFields(card: unknown): number {
  const read = companyCard.safeParse(card);
  if (!read.success) return 0;
  return read.data.groups.reduce((n, g) => n + g.fields.filter((f) => f.value === null).length, 0);
}

const money = (text: string) => Math.round(Number(text) * 1e6) / 1e6;

/** Önerilen: at most `settings.lines` lines, in the rule's order. */
export async function suggestions(
  tx: Tx,
  input: { now: Date; month: BrainMonth; settings: SuggestionSettings },
): Promise<SuggestionLine[]> {
  const { settings } = input;
  const caps = await runCaps(tx);
  const brains = await tx.query<BrainRow & { card: unknown }>(
    `select ${BRAIN_COLUMNS}, card from brain where life = 'active' order by id`,
  );
  const all: Facts[] = [];
  for (const row of brains) {
    all.push(await inBrain(tx, row.id, () => factsOf(tx, row, input)));
  }
  const ranked = all
    .filter((f) => !f.atAllowance)
    .sort(
      (a, b) =>
        Number(b.waitsOnNobody) - Number(a.waitsOnNobody) ||
        b.holes - a.holes ||
        (a.row.name < b.row.name ? -1 : a.row.name > b.row.name ? 1 : 0),
    );
  const lines: SuggestionLine[] = [];
  for (const f of ranked) {
    const brain = { id: f.row.id, slug: f.row.slug, name: f.row.name };
    const base = { brain, open_questions: f.holes, fields: null, files: null };
    if (f.row.kind === "company" && f.holes > 0 && !f.roundLately) {
      const depth = f.holes >= settings.deepFrom ? settings.deepDepth : settings.roundDepth;
      lines.push({
        ...base,
        kind: "round",
        title: `Araştırma turu (${DEPTH_WORD[depth]})`,
        depth,
        cost_usd: money(caps[depth]),
        cost_kind: "at_most",
      });
    }
    const unknown = f.row.kind === "company" ? unknownFields(f.row.card) : 0;
    if (unknown > 0) {
      lines.push({
        ...base,
        kind: "card",
        title: "Şirket kartını tamamla",
        depth: settings.cardDepth,
        fields: unknown,
        cost_usd: money(caps[settings.cardDepth]),
        cost_kind: "at_most",
      });
    }
    if (f.failedFiles > 0) {
      lines.push({
        ...base,
        kind: "reread",
        title: `${f.failedFiles} dosyayı yeniden oku`,
        depth: null,
        files: f.failedFiles,
        cost_usd: f.meanRead === null ? null : money(String(Number(f.meanRead) * f.failedFiles)),
        cost_kind: f.meanRead === null ? null : "about",
      });
    }
    if (lines.length >= settings.lines) break;
  }
  return lines.slice(0, settings.lines);
}
