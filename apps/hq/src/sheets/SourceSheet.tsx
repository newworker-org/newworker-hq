// The sheet of one source: what it is, the bilgi that stand on it, and its text by page.
// GET records/:id (C3). The text is whole passages up to a bound; the sheet says when it stopped.

import { useState } from "react";
import { api } from "../api/client.js";
import { recordQuery, useAsked } from "../api/queries.js";
import { KIND_WORDS } from "../ask/format.js";
import { FileActions } from "../changes/FileActions.js";
import { usePanel } from "../shell/panel.js";
import { joinPages, type SheetPage } from "./join.js";
import { Fold, label, Marked, ReadOn, type ReadState, TrustMark, Waiting } from "./parts.js";
import { dayWords, RECORD_STATE_WORD, WORDS } from "./words.js";

export function SourceSheet({ slug, id }: { slug: string; id: string }) {
  const panel = usePanel();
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
  if (record === undefined) return <Waiting asked={asked} />;

  // This sheet never says "the text was cut". The first page is at most 500 whole passages and
  // RECORD_SHEET_CHARS characters; what is left is behind `pages_next`, read a press at a time with
  // "Metnin devamını göster". Passages above the asker's level are left out and counted nowhere, so
  // the screen never claims to know how long the text is.
  const where = record.path ?? record.url;
  const more = grown !== null && grown.of === record ? grown : null;
  const pages = more === null ? record.pages : more.pages;
  const cursor = more !== null ? more.next : (record.pages_next ?? null);

  const readOn = async () => {
    if (cursor === null || reading === "reading") return;
    setReading("reading");
    try {
      const read = await api.recordPages(slug, id, cursor);
      setGrown({ of: record, pages: joinPages(pages, read.pages), next: read.next });
      setReading("idle");
    } catch {
      setReading("failed");
    }
  };

  return (
    <div className="grid gap-4">
      <header className="grid gap-1">
        <h3 className="text-head font-medium break-words">{record.title}</h3>
        <p className="text-num text-grey-5">
          {[
            KIND_WORDS[record.kind],
            record.doc_date === null ? null : dayWords(record.doc_date),
            RECORD_STATE_WORD[record.state],
          ]
            .filter((x) => x !== null)
            .join(" · ")}
        </p>
        {where !== null && <p className="num text-grey-5 break-all">{where}</p>}
        {record.kind === "file" && <FileActions slug={slug} recordId={id} title={record.title} />}
      </header>

      <section aria-label={WORDS.claimsOf} className="grid gap-1 border-t border-grey-2 pt-3">
        <h4 className={label}>
          {WORDS.claimsOf} · <span className="num">{record.claims.length}</span>
        </h4>
        {record.claims.length === 0 ? (
          <p className="text-name text-grey-6">{WORDS.noClaims}</p>
        ) : (
          <Fold
            items={record.claims}
            row={(c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => panel.open("fact", { slug, id: c.id })}
                  className="group flex w-full cursor-pointer items-start gap-2.5 py-1 text-left text-name"
                >
                  <span className="mt-1">
                    <TrustMark trust={c.trust} />
                  </span>
                  <span className="min-w-0 flex-1 break-words group-hover:underline">
                    {c.short}
                  </span>
                </button>
              </li>
            )}
          />
        )}
      </section>

      <section aria-label={WORDS.pages} className="grid gap-3 border-t border-grey-2 pt-3">
        <h4 className={label}>{WORDS.pages}</h4>
        {pages.some((p) => p.pii !== undefined && p.pii.length > 0) && (
          <p className="text-num text-grey-5">{WORDS.personal}</p>
        )}
        {pages.length === 0 && <p className="text-name text-grey-6">{WORDS.noText}</p>}
        {pages.map((p, i) => (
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
            <p className="text-[15px] leading-[1.6] whitespace-pre-wrap break-words text-grey-6">
              <Marked text={p.text} spans={p.pii} />
            </p>
          </div>
        ))}
        {cursor !== null && <ReadOn label={WORDS.moreText} state={reading} onPress={readOn} />}
      </section>
    </div>
  );
}
