// Raporlar (plan 4, task P.2): every report of a Brain as a card, newest first. 320 × 160 cards; a wider screen
// gets more columns, never wider cards. A card opens the report window (OneReport) over the page, which stays as it
// was: Esc closes the window and the focus goes back to the card. Onlar shows only what the service gives a
// customer (the guest edition and the first report).

import type { BrainCard, ReportListLine } from "@hq/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "../api/client.js";
import { brainQuery, reportListQuery, useAsked } from "../api/queries.js";
import { squareFill } from "../frame/Picker.js";
import { useView } from "../frame/View.js";
import { NotFound } from "../places/Brain.js";
import { useVerb } from "../shell/keyboard.js";
import { H1, useTitle } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { cardGrid, ReportCard } from "../ui/parts/Card.js";
import { PageEmpty, PageLoading } from "../ui/parts/PageState.js";
import { colourOf } from "../ui/parts/Swatch.js";
import { windows } from "../ui/parts/Window.js";
import { Unready } from "../ui/states.js";
import { Alive } from "../upload/Alive.js";
import { dotDay, kindName, type Made } from "./kinds.js";
import { OneReport } from "./OneReport.js";
import { savePdf } from "./pdf.js";
import { refusalWord } from "./ReportPage.js";
import { GIVE_UP_MS, POLL_MS, WORDS } from "./words.js";

/** The loop prints once a minute: asking every half minute shows the file soon after. */
const PRINT_POLL_MS = 30_000;

/** The window of one report: its number and kind in the head, Tam sayfa to its own page. */
export function openReport(input: {
  slug: string;
  brain: BrainCard;
  line: Pick<ReportListLine, "id" | "number" | "kind">;
  made: Made;
}) {
  const { slug, brain, line, made } = input;
  const id = `report:${line.id}`;
  windows.open({
    id,
    mode: "serbest",
    icon: FileText,
    // As tall as the page box allows (less 24 a side), 720 wide as before.
    size: { w: 720, h: 2000 },
    title: WORDS.head(WORDS.number(line.number), kindName(line.kind, made)),
    brain: { name: brain.name, colour: colourOf(brain.id), fill: squareFill(brain) },
    href: `/brains/${slug}/reports/${line.id}`,
    body: <OneReport slug={slug} id={line.id} made={made} />,
  });
  // The window takes the focus, so Esc reaches it at once.
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(`[data-window][data-win-id="${id}"]`)?.focus(),
  );
}

export function Raporlar({ slug }: { slug: string }) {
  const brain = useAsked(brainQuery(slug));
  const [view] = useView(slug);
  const theirs = view === "their";
  const [writing, setWriting] = useState<{ after: number } | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const sending = useRef(false);
  const queries = useQueryClient();
  const list = useAsked({
    ...reportListQuery(slug, view),
    // Asked again while a report is being written, and while a finished one waits for its PDF.
    refetchInterval: (query) =>
      writing !== null
        ? POLL_MS
        : query.state.data?.reports.some((r) => r.printing)
          ? PRINT_POLL_MS
          : false,
  });
  useTitle(brain.data ? `${WORDS.list} · ${brain.data.brain.name}` : WORDS.list);

  // The card that opened a window gets the focus back when that window goes: the page is as it was.
  const open = useSyncExternalStore(windows.subscribe, windows.get);
  const openers = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    for (const [id, el] of openers.current) {
      if (!open.some((w) => w.id === id)) {
        openers.current.delete(id);
        if (el.isConnected) el.focus();
      }
    }
  }, [open]);

  const newest = list.data?.reports[0]?.number ?? 0;
  useEffect(() => {
    if (writing !== null && newest > writing.after) {
      setWriting(null);
      sending.current = false;
    }
  }, [writing, newest]);
  useEffect(() => {
    if (writing === null) return;
    const t = setTimeout(() => {
      setWriting(null);
      sending.current = false;
    }, GIVE_UP_MS);
    return () => clearTimeout(t);
  }, [writing]);

  const request = async () => {
    if (sending.current || writing !== null) return;
    sending.current = true;
    setRefused(null);
    try {
      await api.askReport(slug, { scope: "brain" });
      setWriting({ after: newest });
      void queries.invalidateQueries({ queryKey: reportListQuery(slug, view).queryKey });
    } catch (error) {
      setRefused(refusalWord(error));
      sending.current = false;
    }
  };
  // Shift+R, as on every report page; only we ask.
  useVerb("report", () => void request(), list.data !== undefined && !theirs);

  if (brain.data === undefined) {
    if (brain.code === "not_found") return <NotFound />;
    return (
      <div className="p-gutter">
        <Unready asked={brain} />
      </div>
    );
  }
  const card = brain.data.brain;

  // Only we ask for a report; a customer's view has no button.
  const action = theirs ? null : writing !== null ? (
    <p role="status" className="inline-flex h-7 items-center gap-2 text-name">
      <Alive className="live-blink" />
      {WORDS.writing}
    </p>
  ) : (
    <Button kind="main" label={WORDS.prepare} onPress={() => void request()} />
  );

  let body: React.ReactNode;
  if (list.data === undefined) {
    body =
      list.code === null ? (
        <PageLoading blocks={Array.from({ length: 6 }, () => "h-[160px] w-[320px]")} />
      ) : (
        <Unready asked={list} />
      );
  } else if (list.data.reports.length === 0) {
    body = <PageEmpty line={WORDS.none} action={action} />;
  } else {
    const made = list.data.made;
    body = (
      <ul aria-label={WORDS.list} className={cardGrid}>
        {list.data.reports.map((line) => (
          <li key={line.id} className="contents">
            <ReportCard
              id={WORDS.number(line.number)}
              date={dotDay(line.written_at)}
              title={line.title === "" ? kindName(line.kind, made) : line.title}
              kind={line.kind}
              pdf={line.pdf}
              printing={line.printing}
              onPdf={
                line.pdf === null
                  ? undefined
                  : () => void savePdf(line.pdf as string, WORDS.number(line.number))
              }
              href={`/brains/${slug}/reports/${line.id}`}
              selected={open.some((w) => w.id === `report:${line.id}`)}
              onOpen={(at) => {
                openers.current.set(`report:${line.id}`, at);
                openReport({ slug, brain: card, line, made });
              }}
            />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="grid content-start gap-6 p-gutter">
      <H1 className="sr-only">{WORDS.list}</H1>
      {/* The one main action stands over the cards; with none, the empty page holds it. */}
      {action !== null && list.data !== undefined && list.data.reports.length > 0 && (
        <div className="flex min-h-7 items-center">{action}</div>
      )}
      {refused !== null && (
        <p role="alert" className="text-name text-grey-6">
          {refused}
        </p>
      )}
      {body}
    </div>
  );
}
