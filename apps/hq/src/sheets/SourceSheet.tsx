// The sheet of one source: what it is, the bilgi that stand on it, and its text by page.
// GET records/:id (C3). The text is whole passages up to a bound; the sheet says when it stopped.
// From a fact's sheet the same source opens as a window in the middle (SourceWindow): the read text
// on the left with the fact's words marked, the facts taken from it on the right.

import { useState } from "react";
import { api } from "../api/client.js";
import { recordQuery, useAsked } from "../api/queries.js";
import { KIND_WORDS } from "../ask/format.js";
import { FileActions } from "../changes/FileActions.js";
import { usePanel } from "../shell/panel.js";
import { Button } from "../ui/parts/Button.js";
import { MarkedText } from "./blocks.js";
import { joinPages, type SheetPage } from "./join.js";
import { Middle } from "./Middle.js";
import { Fold, label, Marked, ReadOn, type ReadState, TrustMark, Waiting } from "./parts.js";
import { findQuote } from "./quote.js";
import type { RecordSheetData } from "./types.js";
import { dayWords, RECORD_STATE_WORD, WORDS } from "./words.js";

/** A source's record and its text read on, a page a press. The text belongs to the record it came after. */
function useSource(slug: string, id: string) {
  const asked = useAsked(recordQuery(slug, id));
  const record = asked.data?.record;
  // The text after the sheet's first page, read one page a press. It belongs to the sheet it came after.
  const [grown, setGrown] = useState<{
    of: unknown;
    pages: SheetPage[];
    next: string | null;
  } | null>(null);
  // The read state belongs to the sheet it began on: another sheet starts idle.
  const [readState, setReadState] = useState<{ of: unknown; state: ReadState }>({
    of: null,
    state: "idle",
  });
  const reading: ReadState = readState.of === record ? readState.state : "idle";
  const setReading = (state: ReadState) => setReadState({ of: record, state });
  // This sheet never says "the text was cut". The first page is at most 500 whole passages and
  // RECORD_SHEET_CHARS characters; what is left is behind `pages_next`, read a press at a time with
  // "Metnin devamını göster". Passages above the asker's level are left out and counted nowhere, so
  // the screen never claims to know how long the text is.
  const more = record !== undefined && grown !== null && grown.of === record ? grown : null;
  const pages = record === undefined ? [] : more === null ? record.pages : more.pages;
  const cursor = more !== null ? more.next : (record?.pages_next ?? null);
  const readOn = async () => {
    if (record === undefined || cursor === null || reading === "reading") return;
    setReading("reading");
    try {
      const read = await api.recordPages(slug, id, cursor);
      setGrown({ of: record, pages: joinPages(pages, read.pages), next: read.next });
      setReading("idle");
    } catch {
      setReading("failed");
    }
  };
  return { asked, record, pages, cursor, reading, readOn };
}

/** The record in one grey line: its kind, its date, its state. */
const aboutLine = (record: RecordSheetData) =>
  [
    KIND_WORDS[record.kind],
    record.doc_date === null ? null : dayWords(record.doc_date),
    RECORD_STATE_WORD[record.state],
  ]
    .filter((x) => x !== null)
    .join(" · ");

/** The facts that rest on a record; a press opens one. */
function ClaimList({
  claims,
  onOpen,
  lit,
  all = false,
}: {
  claims: RecordSheetData["claims"];
  onOpen: (id: string) => void;
  /** The fact the window was opened from: drawn on a lighter ground. */
  lit?: string;
  /** Every row, not the first ones and "Tümü". */
  all?: boolean;
}) {
  if (claims.length === 0) return <p className="text-name text-grey-6">{WORDS.noClaims}</p>;
  return (
    <Fold
      items={claims}
      first={all ? claims.length : undefined}
      row={(c) => (
        <li key={c.id}>
          <button
            type="button"
            aria-current={c.id === lit ? "true" : undefined}
            onClick={() => onOpen(c.id)}
            className={`group flex w-full cursor-pointer items-start gap-2.5 px-1 py-1 text-left text-name ${c.id === lit ? "bg-grey-2" : ""}`}
          >
            <span className="mt-1">
              <TrustMark trust={c.trust} />
            </span>
            <span className="min-w-0 flex-1 break-words group-hover:underline">{c.short}</span>
          </button>
        </li>
      )}
    />
  );
}

/** The text by page, with personal data marked and, when asked, one fact's words marked where they stand. */
function PageList({
  pages,
  quote = "",
  cursor,
  reading,
  readOn,
}: {
  pages: SheetPage[];
  quote?: string;
  cursor: string | null;
  reading: ReadState;
  readOn: () => void;
}) {
  return (
    <>
      {pages.some((p) => p.pii !== undefined && p.pii.length > 0) && (
        <p className="text-num text-grey-5">{WORDS.personal}</p>
      )}
      {pages.length === 0 && <p className="text-name text-grey-6">{WORDS.noText}</p>}
      {pages.map((p, i) => {
        const at = quote === "" ? null : findQuote(p.text, quote);
        return (
          <div
            // Several passages may stand on one page, so the place in the list is part of the key.
            // biome-ignore lint/suspicious/noArrayIndexKey: the list is never reordered
            key={i}
            data-page={p.page ?? undefined}
            className="grid gap-1"
          >
            {p.page !== null && (
              <span className="num text-grey-5">{WORDS.page(p.page, p.page_last)}</span>
            )}
            {at === null ? (
              <p className="text-name leading-[1.6] whitespace-pre-wrap break-words text-grey-6">
                <Marked text={p.text} spans={p.pii} />
              </p>
            ) : (
              <MarkedText
                text={p.text}
                quote={at}
                pii={p.pii}
                className="text-name leading-[1.6] whitespace-pre-wrap text-grey-6"
              />
            )}
          </div>
        );
      })}
      {cursor !== null && <ReadOn label={WORDS.moreText} state={reading} onPress={readOn} />}
    </>
  );
}

export function SourceSheet({ slug, id }: { slug: string; id: string }) {
  const panel = usePanel();
  const { asked, record, pages, cursor, reading, readOn } = useSource(slug, id);
  if (record === undefined) return <Waiting asked={asked} />;
  const where = record.path ?? record.url;
  return (
    <div className="grid gap-4">
      <header className="grid gap-1">
        <h3 className="text-head font-medium break-words">{record.title}</h3>
        <p className="text-num text-grey-5">{aboutLine(record)}</p>
        {where !== null && <p className="num text-grey-5 break-all">{where}</p>}
        {record.kind === "file" && <FileActions slug={slug} recordId={id} title={record.title} />}
      </header>

      <section aria-label={WORDS.claimsOf} className="grid gap-1 border-t border-grey-2 pt-3">
        <h4 className={label}>
          {WORDS.claimsOf} · <span className="num">{record.claims.length}</span>
        </h4>
        <ClaimList claims={record.claims} onOpen={(c) => panel.open("fact", { slug, id: c })} />
      </section>

      <section aria-label={WORDS.pages} className="grid gap-3 border-t border-grey-2 pt-3">
        <h4 className={label}>{WORDS.pages}</h4>
        <PageList pages={pages} cursor={cursor} reading={reading} readOn={readOn} />
      </section>
    </div>
  );
}

/**
 * The source as a window in the middle (designs/work-area.md 11b): the read text on the left, with the
 * words of the fact it was opened from marked, and the facts taken from it on the right. A fact opens
 * in the side panel and the window closes.
 */
export function SourceWindow({
  slug,
  id,
  quote,
  factId,
  onClose,
  onFact,
}: {
  slug: string;
  id: string;
  /** The words of the fact it was opened from, marked where the text holds them. */
  quote?: string;
  /** The fact it was opened from. */
  factId?: string;
  onClose: () => void;
  onFact: (id: string) => void;
}) {
  const { asked, record, pages, cursor, reading, readOn } = useSource(slug, id);
  const checked = record?.claims.filter((c) => c.trust !== "draft").length ?? 0;
  return (
    <Middle
      title={record?.title ?? WORDS.source}
      sub={record === undefined ? undefined : aboutLine(record)}
      onClose={onClose}
      foot={
        record === undefined ? undefined : (
          <>
            <span className="text-num text-grey-6">
              <b className="num font-medium text-paper">{record.claims.length}</b> bilgi
            </span>
            <span className="text-num text-grey-6">{WORDS.checkedCount(checked)}</span>
            {record.kind === "file" && (
              <FileActions slug={slug} recordId={id} title={record.title} />
            )}
            <span className="flex-1" />
            {factId !== undefined && (
              <Button kind="main" label={WORDS.openFact} onPress={() => onFact(factId)} />
            )}
          </>
        )
      }
    >
      {record === undefined ? (
        <Waiting asked={asked} />
      ) : (
        <div className="grid gap-8 desk:grid-cols-[minmax(0,1fr)_400px]">
          <section
            aria-label={WORDS.readText}
            className="grid content-start gap-3 border border-grey-2 p-5"
          >
            <h4 className={label}>{WORDS.readText}</h4>
            <PageList
              pages={pages}
              quote={quote}
              cursor={cursor}
              reading={reading}
              readOn={readOn}
            />
          </section>
          <section aria-label={WORDS.takenFrom} className="grid content-start gap-2">
            <h4 className={label}>
              {WORDS.takenFrom} · <span className="num">{record.claims.length}</span>
            </h4>
            <ClaimList claims={record.claims} onOpen={onFact} lit={factId} all />
          </section>
        </div>
      )}
    </Middle>
  );
}
