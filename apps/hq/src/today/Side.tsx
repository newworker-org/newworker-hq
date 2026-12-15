// Bugün's side column (sitting 2, C1 and C3): Dünden beri as one row per Brain whose card grows beside it, and
// Önerilen under it, at most three. On a Brain's own Bugün: first Paylaşım (a public Brain), then that Brain's lines
// by time, then its suggestions. Every read is one the HQ already makes (since-yesterday, suggestions, the Brain card).

import type { BrainCard, SuggestionLine } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { meQuery, sinceYesterdayQuery, suggestionsQuery } from "../api/queries.js";
import { askBrainWindow } from "../frame/BrainWindow.js";
import { disOf } from "../frame/payWords.js";
import { costLine, newsSentence, newsTime } from "../places/TodayNews.js";
import { StartWindow } from "../research/StartWindow.js";
import { MONEY_ROLES } from "../ui/money.js";
import { BareButton } from "../ui/parts/Bare.js";
import { Button } from "../ui/parts/Button.js";
import { type Colour, LINE_BG } from "../ui/parts/Swatch.js";
import { T } from "./words.js";

const n = (v: number) => v.toLocaleString("tr-TR");
/** Rows of Dünden beri before "N Beyinden daha haber var". */
export const NEWS_ROWS = 7;
/** A pointer rests this long on a row before its card grows. */
const REST_MS = 300;

function Square({ colour }: { colour: Colour | "own" }) {
  return (
    <i
      aria-hidden="true"
      className={`block size-2.5 flex-none ${colour === "own" ? "bg-paper" : LINE_BG[colour]}`}
    />
  );
}

function Label({ id, name, count }: { id: string; name: string; count?: number }) {
  return (
    <h2 id={id} className="lbl flex h-8 items-center gap-2 text-grey-5">
      {name}
      {count !== undefined && <span className="num text-paper">{n(count)}</span>}
    </h2>
  );
}

type News = NonNullable<ReturnType<typeof useNews>>["brains"][number];
type Share = NonNullable<News["share"]>;
/** One line of a Brain's news: a Geçmiş line, or what prospects did through its links (F11.3). */
type NewsLine = { at: string; sentence: string; share: boolean };

/** What prospects did through the Brain's links since yesterday, in one sentence. No question's words. */
export function shareSentence(share: Share): string {
  const said: string[] = [];
  if (share.opens > 0) said.push(`${n(share.opens)} kez açıldı`);
  if (share.questions > 0) said.push(`${n(share.questions)} soru soruldu`);
  return `Paylaşım ${said.join(", ")}.`;
}

/** E4 (sheet 09): a file read with no open question, in one line. The name is plain text: no Dosyalar route yet. */
export function fileSentence(f: { title: string; live: number }): string {
  return `${f.title} okundu · ${n(f.live)} bilgi canlı`;
}

/** How many lines a Brain's news stands for: its Geçmiş lines, its links' one line and its read files. */
const weigh = (b: News) => b.lines + (b.share ? 1 : 0) + (b.files?.length ?? 0);

/** A Brain's news lines newest first: its Geçmiş lines, its links' line at the time of their newest act, its read files. */
export function newsLines(news: News): NewsLine[] {
  const lines: NewsLine[] = news.newest.map((l) => ({
    at: l.at,
    sentence: newsSentence(l),
    share: false,
  }));
  if (news.share)
    lines.push({ at: news.share.last_at, sentence: shareSentence(news.share), share: true });
  for (const f of news.files ?? [])
    lines.push({ at: f.at, sentence: fileSentence(f), share: false });
  return lines.sort((a, b) => b.at.localeCompare(a.at));
}

function useNews() {
  return useQuery(sinceYesterdayQuery).data;
}

/** DÜNDEN BERİ at the HQ: one row per Brain; pointing (300 ms) or a press grows its card to the left. */
function SinceYesterday({ colourOf }: { colourOf: (slug: string | undefined) => Colour | "own" }) {
  const read = useNews();
  const [open, setOpen] = useState<{ key: string; pinned: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open?.pinned) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  const brains = read?.brains ?? [];
  if (!read || brains.length === 0) return null;
  const shown = brains.slice(0, NEWS_ROWS);
  const rest = brains.length - shown.length;
  return (
    <section data-block="since" aria-labelledby="dunden-beri" className="grid content-start gap-2">
      <Label id="dunden-beri" name={T.since} count={brains.length} />
      <ul aria-label={T.since} className="grid">
        {shown.map((b) => {
          const key = b.brain?.id ?? "hq";
          const lines = newsLines(b);
          const newest = lines[0];
          const more = weigh(b) - 1;
          const isOpen = open?.key === key;
          return (
            <li
              key={key}
              className="relative"
              onPointerEnter={() => {
                clearTimeout(timer.current);
                if (open?.pinned) return;
                timer.current = setTimeout(() => setOpen({ key, pinned: false }), REST_MS);
              }}
              onPointerLeave={() => {
                clearTimeout(timer.current);
                if (!open?.pinned) setOpen(null);
              }}
            >
              <BareButton
                onPress={() => setOpen(isOpen && open?.pinned ? null : { key, pinned: true })}
                pressed={isOpen}
                className={`grid h-14 w-full cursor-pointer content-center gap-1 border-b border-grey-2 px-1 text-left hover:bg-grey-1 ${isOpen ? "bg-grey-1" : ""}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Square colour={colourOf(b.brain?.slug)} />
                  <b className="min-w-0 truncate text-name font-medium">{b.brain?.name ?? "HQ"}</b>
                  {newest && (
                    <span className="num ml-auto flex-none text-grey-5">
                      {newsTime(newest.at, read.from)}
                    </span>
                  )}
                </span>
                <span className="flex min-w-0 gap-2 text-name text-grey-6">
                  <span className="min-w-0 truncate">{newest?.sentence ?? ""}</span>
                  {more > 0 && <span className="num flex-none text-grey-5">+{n(more)}</span>}
                </span>
              </BareButton>
              {isOpen && <NewsCard news={b} from={read.from} colour={colourOf(b.brain?.slug)} />}
            </li>
          );
        })}
      </ul>
      {rest > 0 && <p className="text-name text-grey-5">{T.moreNews(rest)}</p>}
    </section>
  );
}

/** The card that grows to the left of a news row, over the queue (360 wide). */
function NewsCard({ news, from, colour }: { news: News; from: string; colour: Colour | "own" }) {
  const navigate = useNavigate();
  const slug = news.brain?.slug;
  return (
    <div
      data-news-card=""
      className="drop-in absolute top-0 right-full z-20 mr-2 grid w-[360px] gap-3 border border-grey-3 bg-grey-1 p-4"
    >
      <p className="flex items-center gap-2">
        <Square colour={colour} />
        <b className="text-name font-medium">{news.brain?.name ?? "HQ"}</b>
      </p>
      <ul className="grid gap-2">
        {newsLines(news)
          .slice(0, 5)
          .map((l) => (
            <li key={`${l.at}:${l.sentence}`} className="flex gap-3 text-name">
              <span className="num w-16 flex-none text-grey-5">{newsTime(l.at, from)}</span>
              <span className="min-w-0 text-grey-6">{l.sentence}</span>
            </li>
          ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {/* What the news is about: a Brain's links when prospects came through them, else its Geçmiş. */}
        {slug && news.share ? (
          <Button size="S" label={T.openSharing} onPress={() => askBrainWindow(slug, "pay")} />
        ) : (
          <Button
            size="S"
            label={T.openHistory}
            onPress={() =>
              slug
                ? void navigate({ to: "/brains/$slug/$tab", params: { slug, tab: "live" } })
                : void navigate({ to: "/live" })
            }
          />
        )}
        {slug && (
          <Button
            size="S"
            kind="quiet"
            label={T.toBrain}
            onPress={() => void navigate({ to: "/brains/$slug", params: { slug } })}
          />
        )}
      </div>
    </div>
  );
}

/** DÜNDEN BERİ on a Brain's own Bugün: that Brain's lines by time, seven at most, then Geçmişi aç. */
function BrainSince({ slug }: { slug: string }) {
  const read = useNews();
  const navigate = useNavigate();
  const news = read?.brains.find((b) => b.brain?.slug === slug);
  if (!read || !news) return null;
  const lines = newsLines(news);
  if (lines.length === 0) return null;
  return (
    <section data-block="since" aria-labelledby="dunden-beri" className="grid content-start gap-2">
      <Label id="dunden-beri" name={T.since} count={weigh(news)} />
      <ul aria-label={T.since} className="grid">
        {lines.slice(0, NEWS_ROWS).map((l) => (
          <li
            key={`${l.at}:${l.sentence}`}
            className="flex min-h-10 items-center gap-3 border-b border-grey-2 px-1 text-name"
          >
            <span className="num w-16 flex-none text-grey-5">{newsTime(l.at, read.from)}</span>
            <span className="min-w-0 truncate text-grey-6">{l.sentence}</span>
          </li>
        ))}
      </ul>
      <div>
        <Button
          size="S"
          kind="quiet"
          label={T.openHistory}
          onPress={() => void navigate({ to: "/brains/$slug/$tab", params: { slug, tab: "live" } })}
        />
      </div>
    </section>
  );
}

/** ÖNERİLEN: at most three small cards. Başlat opens the start window; Şimdi değil puts it away for this visit. */
function Suggested({
  slug,
  colourOf,
}: {
  slug?: string;
  colourOf: (slug: string | undefined) => Colour | "own";
}) {
  const queries = useQueryClient();
  const navigate = useNavigate();
  const role = useQuery(meQuery).data?.person.role;
  const allowed = role !== undefined && MONEY_ROLES.includes(role);
  const all = useQuery({ ...suggestionsQuery, enabled: allowed }).data?.lines ?? [];
  const [away, setAway] = useState<ReadonlySet<string>>(new Set());
  const [started, setStarted] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<SuggestionLine | null>(null);
  const keyOf = (l: SuggestionLine) => `${l.brain.id}:${l.kind}`;
  const lines = all
    .filter((l) => (slug ? l.brain.slug === slug : true))
    .filter((l) => !away.has(keyOf(l)))
    .slice(0, 3);
  if (lines.length === 0) return null;
  return (
    <section
      data-block="suggestions"
      aria-labelledby="onerilen"
      className="grid content-start gap-2"
    >
      <Label id="onerilen" name={T.suggested} count={lines.length} />
      <ul aria-label={T.suggested} className="grid gap-3">
        {lines.map((l) =>
          started.has(keyOf(l)) ? (
            <li
              key={keyOf(l)}
              className="flex h-10 items-center border border-grey-2 px-3 text-name text-grey-6"
            >
              {T.started(l.brain.name)}
            </li>
          ) : (
            <li
              key={keyOf(l)}
              data-suggestion={l.kind}
              className="grid gap-3 border border-grey-2 bg-grey-1 p-4"
            >
              <p className="flex min-w-0 items-center gap-2 text-name">
                <Square colour={colourOf(l.brain.slug)} />
                <span className="min-w-0 grow truncate text-grey-6">{l.brain.name}</span>
                {costLine(l) && <span className="num flex-none text-grey-6">{costLine(l)}</span>}
              </p>
              <p className="line-clamp-2 text-name leading-5">{l.title}</p>
              <div className="flex items-center gap-4">
                <Button
                  size="S"
                  kind="quiet"
                  label={l.kind === "reread" ? "Beyni aç" : "Başlat"}
                  onPress={() =>
                    l.kind === "reread"
                      ? void navigate({ to: "/brains/$slug", params: { slug: l.brain.slug } })
                      : setOpen(l)
                  }
                />
                <BareButton
                  onPress={() => setAway((s) => new Set([...s, keyOf(l)]))}
                  className="cursor-pointer text-name text-grey-6 hover:text-paper"
                >
                  {T.notNow}
                </BareButton>
              </div>
            </li>
          ),
        )}
      </ul>
      <StartWindow
        key={open ? keyOf(open) : "shut"}
        open={open !== null}
        brain={open ? { slug: open.brain.slug, name: open.brain.name } : null}
        startDepth={open?.depth ?? undefined}
        onClose={() => setOpen(null)}
        onStarted={() => {
          if (open) setStarted((s) => new Set([...s, keyOf(open)]));
          void queries.invalidateQueries({ queryKey: suggestionsQuery.queryKey });
        }}
      />
    </section>
  );
}

/** PAYLAŞIM on a public Brain's Bugün: the draft waits, or the open link with its openings, and Paylaşımı aç. */
function Sharing({ brain }: { brain: BrainCard }) {
  const share = brain.share;
  if (!share) return null;
  const dis = disOf(share, Date.now());
  return (
    <section data-block="sharing" aria-labelledby="paylasim" className="grid content-start gap-2">
      <Label id="paylasim" name={T.sharing} />
      {share.state === "draft" ? (
        <p className="text-name leading-5 text-grey-6">{T.draftWaits}</p>
      ) : (
        <p className="flex min-h-10 flex-wrap items-center gap-x-3 border-b border-grey-2 text-name">
          {dis?.state === "open" && dis.left && <span>{dis.left}</span>}
          {dis?.state === "over" && <span className="text-grey-5">süresi doldu</span>}
          <span className="text-grey-6">
            {share.opens > 0 ? `${n(share.opens)} kez açıldı` : "Henüz açılmadı"}
          </span>
        </p>
      )}
      <div>
        <Button
          size="S"
          kind="quiet"
          label={T.openSharing}
          onPress={() => askBrainWindow(brain.slug, "pay")}
        />
      </div>
    </section>
  );
}

/** The whole column: the HQ's, or one Brain's. */
export function Side({
  brain,
  colourOf,
}: {
  brain?: { slug: string; card?: BrainCard };
  colourOf: (slug: string | undefined) => Colour | "own";
}) {
  return (
    <aside aria-label="Haberler" className="grid content-start gap-10">
      {brain ? (
        <>
          {brain.card && <Sharing brain={brain.card} />}
          <BrainSince slug={brain.slug} />
          <Suggested slug={brain.slug} colourOf={colourOf} />
        </>
      ) : (
        <>
          <SinceYesterday colourOf={colourOf} />
          <Suggested colourOf={colourOf} />
        </>
      )}
    </aside>
  );
}
