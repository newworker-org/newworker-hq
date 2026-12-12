// Bugün's two blocks under the waiting cards (designs/work-area.md part 11; preview 3's Bugün), from contract list 7:
//   "Dünden beri" (line 1): one line per Brain with something in Geçmiş since yesterday 00:00 Istanbul: its newest
//   sentence, worded as Geçmiş words it, how many lines, and when. A press opens that Brain's Geçmiş.
//   "Önerilen" (line 2): at most a few next jobs, each with its cost and one button. A round or the card opens the
//   İş ver window on that Brain at the depth named; nothing starts until Başlat is pressed there. Founders and
//   engineers only: the read refuses anyone else, and then the block is not drawn.
// A read that fails or comes back empty draws nothing: these blocks are news, never a wall.

import type { HistoryEntry, SinceYesterdayReply, SuggestionLine } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { meQuery, sinceYesterdayQuery, suggestionsQuery } from "../api/queries.js";
import { StartWindow } from "../research/StartWindow.js";
import { hhmm } from "../shell/stepLine.js";
import { button, Note } from "../ui/bits.js";
import { dollars, MONEY_ROLES } from "../ui/money.js";
import { Button } from "../ui/parts/Button.js";
import { historySentence, subgroupSentence } from "./historyWords.js";

type News = SinceYesterdayReply["brains"][number];
type NewsLine = News["newest"][number];

const n = (v: number) => v.toLocaleString("tr-TR");

/** A line of "Dünden beri" in Geçmiş's own words: the reply carries only what the sentence needs. */
export function newsSentence(line: NewsLine): string {
  // A section's line names it by target_name (the name the Brain gives it now); its bare letter is never shown.
  if (line.kind === "setting") {
    // S6.1: a subgroup's act, or the subgroup line (a Brain's own rule set in Alanlar).
    const sub = subgroupSentence(line.act, line.target);
    if (sub) return sub;
    const named = line.target_name?.trim();
    const section = named ? `${named} alanı` : "Bir alan";
    if (line.act === "section_reset") return `${section} türün ayarına döndü`;
    if (line.act === "section_edit") return `${section} değişti`;
    // A Brain's own rule (rules.ts): set, or taken back to the house's.
    if (line.act === "rule_reset") return "Bir kural geri alındı";
    return "Bir kural değişti";
  }
  const entry: HistoryEntry = {
    id: "00000000-0000-4000-8000-000000000000",
    job: false,
    steps: 1,
    at: line.at,
    kind: line.kind,
    act: line.act,
    person: line.person,
    worker: line.worker,
    target: line.target,
    result: line.result,
    cost_usd: null,
    source: "run_step",
    source_id: null,
    detail: {},
    brain: null,
  };
  return historySentence(entry);
}

/**
 * "14:20" today, "dün 18:40" yesterday. The read starts at yesterday 00:00 Istanbul (`from`): a line in the first
 * 24 hours after it is yesterday's, whatever the browser's own clock zone.
 */
export function newsTime(moment: string, from: string): string {
  const yesterday = Date.parse(moment) - Date.parse(from) < 24 * 60 * 60_000;
  return yesterday ? `dün ${hhmm(moment)}` : hhmm(moment);
}

const lineLook =
  "flex min-h-10 w-full min-w-0 items-center gap-3 border-b border-grey-2 px-1 py-2 text-left hover:bg-grey-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper";

function NewsRow({ news, from }: { news: News; from: string }) {
  const newest = news.newest[0];
  const inner = (
    <>
      <i aria-hidden="true" className="block size-square flex-none bg-grey-5" />
      <b className="flex-none font-medium">{news.brain?.name ?? "HQ"}</b>
      <span className="min-w-0 grow truncate text-grey-6">
        {newest ? newsSentence(newest) : ""}
      </span>
      <span className="num flex-none text-grey-5">
        {n(news.lines)} satır{newest ? ` · ${newsTime(newest.at, from)}` : ""}
      </span>
    </>
  );
  return (
    <li>
      {news.brain ? (
        <Link
          to="/brains/$slug/$tab"
          params={{ slug: news.brain.slug, tab: "live" }}
          className={lineLook}
        >
          {inner}
        </Link>
      ) : (
        <Link to="/live" className={lineLook}>
          {inner}
        </Link>
      )}
    </li>
  );
}

/** "Dünden beri": what each Brain did since yesterday, newest activity first. */
export function SinceYesterday() {
  const read = useQuery(sinceYesterdayQuery).data;
  const brains = read?.brains ?? [];
  if (!read || brains.length === 0) return null;
  return (
    <section data-block="since" aria-labelledby="dunden-beri" className="grid gap-3">
      <h2 id="dunden-beri" className="lbl flex gap-2 text-grey-5">
        Dünden beri <span className="num">{n(brains.length)}</span>
      </h2>
      <ul aria-label="Dünden beri" className="grid">
        {brains.map((b) => (
          <NewsRow key={b.brain?.id ?? "hq"} news={b} from={read.from} />
        ))}
      </ul>
    </section>
  );
}

/** The cost as the read gives it: "en çok 12 $" for a cap (the start window's word), "yaklaşık 0,90 $" for a guess; nothing when unknown. */
export function costLine(line: SuggestionLine): string | null {
  if (line.cost_usd === null || line.cost_kind === null) return null;
  return `${line.cost_kind === "at_most" ? "en çok" : "yaklaşık"} ${dollars(line.cost_usd)}`;
}

/** The line under the title: what the suggestion rests on. */
function because(line: SuggestionLine): string | null {
  if (line.kind === "card" && line.fields !== null) return `${n(line.fields)} alan bilinmiyor`;
  if (line.kind === "round" && line.open_questions > 0)
    return `${n(line.open_questions)} açık soru`;
  return null;
}

const cardLook = "flex min-w-0 flex-col gap-3 border border-grey-2 bg-night p-3";

function SuggestionCard({
  line,
  onStart,
}: {
  line: SuggestionLine;
  onStart: (line: SuggestionLine) => void;
}) {
  const cost = costLine(line);
  const why = because(line);
  return (
    <li data-suggestion={line.kind} className={cardLook}>
      <p className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 grow truncate text-grey-5">{line.brain.name}</span>
        {cost && <span className="num flex-none">{cost}</span>}
      </p>
      <div className="grid gap-1">
        <p className="leading-normal">{line.title}</p>
        {why && <p className="num text-grey-5">{why}</p>}
      </div>
      <div>
        {line.kind === "reread" ? (
          // No door starts a reread yet: the button opens the Brain, where its drops and their files are.
          <Link to="/brains/$slug" params={{ slug: line.brain.slug }} className={button()}>
            Beyni aç
          </Link>
        ) : (
          <Button size="S" label="Başlat" onPress={() => onStart(line)} />
        )}
      </div>
    </li>
  );
}

/** "Önerilen": the next jobs the Brains suggest, with their cost. */
export function Suggestions() {
  const queries = useQueryClient();
  const role = useQuery(meQuery).data?.person.role;
  // Only a role the read serves is asked: anyone else would get a 403 on every visit.
  const allowed = role !== undefined && MONEY_ROLES.includes(role);
  const lines = useQuery({ ...suggestionsQuery, enabled: allowed }).data?.lines ?? [];
  const [open, setOpen] = useState<SuggestionLine | null>(null);
  const [said, setSaid] = useState("");
  if (lines.length === 0) return null;
  return (
    <section data-block="suggestions" aria-labelledby="onerilen" className="grid gap-3">
      <h2 id="onerilen" className="lbl flex gap-2 text-grey-5">
        Önerilen <span className="num">{n(lines.length)}</span>
      </h2>
      <ul aria-label="Önerilen" className="flex flex-wrap gap-gutter *:w-[320px] *:max-w-full">
        {lines.map((l) => (
          <SuggestionCard key={`${l.brain.id}:${l.kind}`} line={l} onStart={setOpen} />
        ))}
      </ul>
      <span className="sr-only">
        <Note live>{said}</Note>
      </span>
      <StartWindow
        key={open ? `${open.brain.id}:${open.kind}` : "shut"}
        open={open !== null}
        brain={open ? { slug: open.brain.slug, name: open.brain.name } : null}
        startDepth={open?.depth ?? undefined}
        onClose={() => setOpen(null)}
        onStarted={(done) => {
          setSaid(`Araştırma başladı: ${done.word}.`);
          // A started round is no longer a suggestion.
          void queries.invalidateQueries({ queryKey: suggestionsQuery.queryKey });
        }}
      />
    </section>
  );
}
