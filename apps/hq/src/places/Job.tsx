// One job's page (designs/4-agent-area.md, step 4c; build plan 2, task A2.3), /jobs/<id>, from
// GET /api/jobs/:id. On top what needs the person: the waiting card, or a stuck job's Tekrar dene; a
// finished job shows its result first. Then one line per step (agent, state, time, cost for us, one
// sentence), with each note in the line where it was given; the note box and "İşi bitir" while it runs.
//
// A press on a step opens its own log (GET /api/tasks/:id): each line it wrote, with its count and, for a role that
// sees money, its cost. A drop says what it added: "12 bilgi eklendi · 3 onay bekliyor", each count a press to its list
// (contract list 7, line 6).

import type { jobView } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { type ReactNode, useId, useState } from "react";
import type { z } from "zod";
import { api } from "../api/client.js";
import { jobQuery, meQuery, taskTraceQuery, useAsked } from "../api/queries.js";
import { type JobLine, jobName, minutesStill, tileState } from "../shell/jobs.js";
import { RetryButton, stuckJobs } from "../shell/Stuck.js";
import { costWord, countedLine, hhmm, stepLine } from "../shell/stepLine.js";
import { H1, useTitle } from "../ui/bits.js";
import { fixed } from "../ui/money.js";
import { Button } from "../ui/parts/Button.js";
import { Dialog } from "../ui/parts/Dialog.js";
import { Field } from "../ui/parts/Field.js";
import { PageLoading } from "../ui/parts/PageState.js";
import { Row } from "../ui/parts/Row.js";
import { look } from "../ui/parts/state.js";
import { Unready } from "../ui/states.js";
import { workerWord } from "../ui/words.js";
import { NeedsMark } from "../waiting/Item.js";
import { LineCard } from "../waiting/LineCard.js";
import { age } from "../waiting/words.js";
import { NotFound } from "./Brain.js";

export type Job = z.infer<typeof jobView>;
type Step = Job["steps"][number];
type Note = Job["notes"][number];

const OPEN = new Set<Job["state"]>(["queued", "running", "person"]);

/** "14:32" today, else "09.12.2026 14:32" (gün.ay.yıl). */
export function when(moment: string, now: Date = new Date()): string {
  const at = new Date(moment);
  const hm = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  if (at.toDateString() === now.toDateString()) return hm;
  const day = `${String(at.getDate()).padStart(2, "0")}.${String(at.getMonth() + 1).padStart(2, "0")}.${at.getFullYear()}`;
  return `${day} ${hm}`;
}

/** Dollars in the Turkish form, as R3 writes them: "0,21 $"; under a cent its own digits, "0,0042 $". */
export function dollars(usd: number): string {
  if (!(usd > 0)) return "";
  const text = usd >= 0.01 ? fixed(usd, 2) : fixed(usd, 6).replace(/0+$/, "");
  return `${text.replace(".", ",")} $`;
}

/** Only the day, gün.ay.yıl, even today. */
export function day(moment: string): string {
  const at = new Date(moment);
  return `${String(at.getDate()).padStart(2, "0")}.${String(at.getMonth() + 1).padStart(2, "0")}.${at.getFullYear()}`;
}

/** The reason a job waits for the person, in a word. */
export const WAIT_WORD: Record<NonNullable<Job["wait"]>["reason"], string> = {
  approve: "onay",
  question: "soru",
  cap: "sınır",
};

/** Minutes since an open running job last moved, when it is stuck by the strip's rule; else null. */
export function stuckFor(job: JobLine, now: number): number | null {
  return tileState(job, now) === "stuck" ? minutesStill(job, now) : null;
}

/** Stuck by the deck's rule: an upload is stopped by its files, never by Tekrar dene (shell/Stuck.tsx). */
const retryable = (job: JobLine, now: number) =>
  job.kind !== "upload" && stuckJobs([job], now, undefined).length > 0;

/** Where the whole job stands, in a few words. `me` is the person reading. */
export function jobWord(job: JobLine, now: number, me?: string): string {
  const stuck = stuckFor(job, now);
  if (stuck !== null) return `Takıldı · ${stuck} dk`;
  switch (job.state) {
    case "queued":
      return "Sırada";
    case "running":
      return job.at && job.at.total > 0
        ? `Çalışıyor · ${job.at.done}/${job.at.total}`
        : "Çalışıyor";
    case "person":
      return job.wait ? `Sizi bekliyor · ${WAIT_WORD[job.wait.reason]}` : "Sizi bekliyor";
    case "done":
      return "Bitti";
    case "failed":
      return "Hata verdi";
    case "stopped":
      if (job.stop_reason === "ended")
        return job.ended_by && job.ended_by.id !== me
          ? `Durdu: ${job.ended_by.name} bitirdi`
          : "Durdu: siz bitirdiniz";
      if (job.stop_reason === "cap") return "Durdu: sınır yükseltilmedi";
      if (job.stop_reason === "wait_expired") return "Durdu: cevap gelmedi";
      if (job.stop_reason === "brain") return "Durdu: Beyin durduruldu";
      return "Durdu";
  }
}

/** Who started the job: "siz başlattınız" for the reader. */
export function startedBy(job: JobLine, me?: string): string {
  if (!job.started_by) return "kendiliğinden başladı";
  return job.started_by.id === me ? "siz başlattınız" : `${job.started_by.name} başlattı`;
}

/** A step's state, in a word. A step not started in an ended job never will be: "Başlamadı". */
export function stepWord(step: Step, jobOpen = true, stuck = false): string {
  if (stuck) return "Takıldı";
  switch (step.state) {
    case "queued":
    case "waiting":
      return jobOpen ? "Sırada" : "Başlamadı";
    case "running":
      return "Çalışıyor";
    case "person":
      return "Sizi bekliyor";
    case "done":
      return "Bitti";
    case "failed":
      return "Hata verdi";
    case "stopped":
      return "Durdu";
  }
}

/** One sentence on the step: what it did last; a stopped step says it was stopped, and when. */
export function stepSentence(step: Step, jobOpen = true): string {
  if (step.state === "person" && step.wait_reason)
    return `Sizi bekliyor: ${WAIT_WORD[step.wait_reason]}`;
  if (step.state === "queued" || step.state === "waiting")
    return jobOpen ? "Henüz başlamadı" : "Başlamadı";
  if (step.state === "stopped")
    return step.ended_at ? `durduruldu · ${when(step.ended_at)}` : "durduruldu";
  if (!step.last) return "";
  return countedLine(step.last);
}

/** The steps and the notes in one line, by time: a note sits after the steps that started before it. */
export function lineOf(steps: readonly Step[], notes: readonly Note[]) {
  const rows: ({ type: "step"; step: Step } | { type: "note"; note: Note })[] = steps.map(
    (step) => ({ type: "step", step }),
  );
  for (const note of [...notes].sort((a, b) => a.at.localeCompare(b.at))) {
    let at = rows.length;
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      if (row?.type === "step" && row.step.started_at > note.at) at = i;
      else break;
    }
    rows.splice(at, 0, { type: "note", note });
  }
  return rows;
}

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="grid gap-3 border border-grey-2 p-3">
      {children}
    </section>
  );
}

/** What an upload's drop came to, from its counts: "3 dosya · 3 okundu · 2 sizi bekliyor". */
export function uploadLine(upload: NonNullable<Job["upload"]>): string {
  const parts = [`${upload.files} dosya`, `${upload.at_rest} okundu`];
  if (upload.needs_you > 0) parts.push(`${upload.needs_you} sizi bekliyor`);
  if (upload.problems > 0) parts.push(`${upload.problems} sorunlu`);
  return parts.join(" · ");
}

const countLink =
  "num underline decoration-grey-4 underline-offset-4 hover:decoration-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper";

/**
 * What a drop added (contract list 7, line 6): "12 bilgi eklendi · 3 onay bekliyor". The added ones open the drop's
 * review, the waiting ones the Brain's Bekleyen at its approvals. Drawn only when the read gives the counts.
 */
export function DropFacts({ job }: { job: Job }) {
  const up = job.upload;
  const slug = job.brain?.slug;
  if (!up || !slug || (up.facts_added === undefined && up.facts_waiting === undefined)) return null;
  const batch = job.result?.kind === "batch" ? job.result.id : null;
  const parts: ReactNode[] = [];
  if (up.facts_added !== undefined) {
    const added = `${up.facts_added.toLocaleString("tr-TR")} bilgi eklendi`;
    parts.push(
      batch && up.facts_added > 0 ? (
        <Link
          key="added"
          to="/brains/$slug/uploads/$batch"
          params={{ slug, batch }}
          className={countLink}
        >
          {added}
        </Link>
      ) : (
        <span key="added" className="num">
          {added}
        </span>
      ),
    );
  }
  if (up.facts_waiting !== undefined) {
    const waiting = `${up.facts_waiting.toLocaleString("tr-TR")} onay bekliyor`;
    // The whole of the Brain's Bekleyen: a waiting fact may stand in a clash as well as in an approval.
    parts.push(
      up.facts_waiting > 0 ? (
        <Link
          key="waiting"
          to="/brains/$slug/$tab"
          params={{ slug, tab: "today" }}
          className={countLink}
        >
          {waiting}
        </Link>
      ) : (
        <span key="waiting" className="num">
          {waiting}
        </span>
      ),
    );
  }
  return (
    <p data-drop-facts="" className="text-grey-6">
      {parts.flatMap((p, i) => (i === 0 ? [p] : [" · ", p]))}
    </p>
  );
}

/** A finished job's result, first: what came out, and one button that opens it. */
function Result({ job }: { job: Job }) {
  const { result, brain } = job;
  if (!result || !brain) return null;
  const [line, open, href] =
    result.kind === "batch"
      ? [
          job.upload ? uploadLine(job.upload) : "Dosyalar okundu",
          "Dosyaları aç",
          `/brains/${brain.slug}/uploads/${result.id}`,
        ]
      : result.kind === "report"
        ? ["Rapor hazır", "Raporu aç", `/brains/${brain.slug}/reports?baski=${result.id}`]
        : ["Çıktı hazır", null, null];
  return (
    <Block label="Sonuç">
      <p className="text-head font-medium">{line}</p>
      {open && href && (
        <div>
          <Button kind="main" label={open} href={href} />
        </div>
      )}
    </Block>
  );
}

/** The kind of Bekleyen item each reason waits on, to read it among the Brain's open items. */
const ITEM_KIND = { approve: undefined, question: "question", cap: "spend" } as const;

/** The waiting card is the decision itself: the same card as on Bugün, decided here. */
export function WaitCard({ job }: { job: Pick<Job, "id" | "wait" | "brain"> }) {
  const queries = useQueryClient();
  const wait = job.wait;
  const slug = job.brain?.slug;
  const read = useQuery({
    queryKey: ["queue", "list", { job: job.id, item: wait?.item_id }],
    queryFn: () =>
      api.queue({ brain: slug as string, kind: ITEM_KIND[wait?.reason ?? "approve"], limit: 50 }),
    enabled: Boolean(wait?.item_id && slug),
  });
  if (!wait) return null;
  const line = read.data?.items.find((l) => l.id === wait.item_id);
  const until = `Cevap gelmezse iş ${day(wait.until)} günü durur.`;
  if (line)
    return (
      <Block label="Sizi bekliyor">
        <ul className="grid max-w-[640px]">
          <LineCard
            line={line}
            leaving={false}
            onGone={() => void queries.invalidateQueries({ queryKey: ["jobs"] })}
          />
        </ul>
        <p className="num text-grey-5">{until}</p>
      </Block>
    );
  return (
    <Block label="Sizi bekliyor">
      <p className="flex items-center gap-2">
        <NeedsMark />
        <span className="lbl-plain">{WAIT_WORD[wait.reason]}</span>
        <span className="num text-grey-5">· {age(wait.since)}</span>
      </p>
      <p className="num text-grey-5">{until}</p>
      {!read.isFetching && wait.item_id && slug && (
        <div>
          <Button label="Bugün'de aç" href={`/brains/${slug}/today?is=${wait.item_id}`} />
        </div>
      )}
    </Block>
  );
}

/** What the person must do now: answer a wait, or put a stuck job back in line. */
function NeedsYou({ job, now }: { job: Job; now: number }) {
  if (job.state === "person" && job.wait) return <WaitCard job={job} />;
  const stuck = stuckFor(job, now);
  if (stuck === null) return null;
  return (
    <Block label="Takıldı">
      <p className="flex items-center gap-2">
        <i aria-hidden="true" className="block size-[9px] flex-none bg-risk" />
        <span className="text-risk">{`${stuck} dakikadır ilerlemiyor.`}</span>
      </p>
      {retryable(job, now) && (
        <div>
          <RetryButton job={job} />
        </div>
      )}
    </Block>
  );
}

/** A step's own log, read when it is opened: one line each, its time, its sentence and its cost for us. */
function StepLog({ id }: { id: string }) {
  const read = useQuery(taskTraceQuery(id));
  if (read.isError) return <p className="px-3 py-2 text-grey-6">Kayıt okunamadı.</p>;
  if (!read.data) return <p className="px-3 py-2 text-grey-5">Okunuyor…</p>;
  const lines = read.data.task.steps;
  if (lines.length === 0) return <p className="px-3 py-2 text-grey-5">Bu adımın kaydı yok.</p>;
  return (
    <ol aria-label="Adımın kaydı" className="grid border-l-2 border-l-grey-3 py-1">
      {lines.map((l) => (
        <li
          key={l.n}
          data-log-line=""
          className="grid grid-cols-[136px_minmax(0,1fr)_96px] items-center gap-4 px-3 py-1"
        >
          <span className="num text-grey-5">{when(l.at)}</span>
          <span className={`truncate ${l.state === "ok" ? "text-grey-6" : "text-risk"}`}>
            {stepLine(l)}
          </span>
          <span className="num text-right text-grey-5">
            {l.cost_usd === null ? "" : costWord(l.cost_usd)}
          </span>
        </li>
      ))}
    </ol>
  );
}

function StepRow({ step, jobOpen, stuck }: { step: Step; jobOpen: boolean; stuck: boolean }) {
  const cost = step.cost_usd === null ? "" : dollars(step.cost_usd);
  const notYet = step.state === "queued" || step.state === "waiting";
  const alive = !stuck && (step.state === "running" || step.state === "person");
  const cells = [
    <span key="who" className="flex items-center gap-2 truncate text-paper">
      {alive && <i aria-hidden="true" className="block size-[7px] flex-none bg-yellow" />}
      {stuck && <i aria-hidden="true" className="block size-[7px] flex-none bg-risk" />}
      {workerWord(step.worker)}
    </span>,
    <span key="state" className={stuck ? "text-risk" : "text-grey-6"}>
      {stepWord(step, jobOpen, stuck)}
    </span>,
    <span key="when" className="num text-grey-5">
      {notYet ? "" : when(step.started_at)}
    </span>,
    <span key="what" className="truncate text-grey-6">
      {stepSentence(step, jobOpen)}
    </span>,
    <span key="cost">{notYet ? "" : cost}</span>,
  ];
  // A step that has not begun has no log: it is a plain line, in the same columns.
  return (
    <li data-step={stuck ? "stuck" : step.state}>
      {notYet ? (
        <div className={`grid ${STEP_COLUMNS} h-8 items-center gap-4 border-b border-grey-2 px-3`}>
          {cells}
        </div>
      ) : (
        <Row columns={STEP_COLUMNS} cells={cells} detail={<StepLog id={step.id} />} />
      )}
    </li>
  );
}

const STEP_COLUMNS = "grid-cols-[200px_140px_160px_minmax(0,1fr)_96px]";

function NoteRow({ note }: { note: Note }) {
  return (
    <li
      data-note=""
      className="grid gap-1 border-b border-grey-2 border-l-2 border-l-grey-4 px-3 py-2"
    >
      <span className="num text-grey-5">
        Not · {note.by.name} · {when(note.at)}
      </span>
      <span className="line-clamp-3">{note.body}</span>
    </li>
  );
}

/** The note box and "İşi bitir", while the job is open. */
function Steer({ job }: { job: Job }) {
  const queries = useQueryClient();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const [ending, setEnding] = useState(false);
  const [endError, setEndError] = useState<string | undefined>(undefined);
  const again = () => queries.invalidateQueries({ queryKey: ["jobs"] });
  const send = () => {
    const body = text.trim();
    if (body === "" || sending) return;
    setSending(true);
    setError(undefined);
    api
      .noteJob(job.id, body)
      .then(() => {
        setText("");
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
        return again();
      })
      .catch(() => setError("Not kaydedilemedi. Yeniden deneyin."))
      .finally(() => setSending(false));
  };
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-[1fr_auto] items-end gap-3">
        <Field
          kind="many"
          label="Not"
          example="Örnek: yalnızca 2025 rakamları"
          value={text}
          onChange={setText}
          onSend={send}
          loading={sending}
          saved={saved}
          error={error}
        />
        <Button label="Not ekle" loading={sending} onPress={send} />
      </div>
      <div>
        <Button kind="danger" label="İşi bitir" onPress={() => setAsking(true)} />
      </div>
      <Dialog
        open={asking}
        onOpenChange={setAsking}
        title="İşi bitir?"
        lines={["İş, çalışan adımın sonunda durur.", "Şimdiye kadar yapılan saklanır."]}
        act="İşi bitir"
        danger
        loading={ending}
        error={endError}
        onAct={() => {
          setEnding(true);
          setEndError(undefined);
          api
            .endJob(job.id)
            .then(() => {
              setAsking(false);
              return again();
            })
            .catch(() => setEndError("Bitirilemedi. Yeniden deneyin."))
            .finally(() => setEnding(false));
        }}
      />
    </div>
  );
}

/** One job: on its own page (/jobs/<id>), or in its window over any page (`inWindow`: the window names it). */
export function JobOf({ job, inWindow = false }: { job: Job; inWindow?: boolean }) {
  const me = useQuery(meQuery).data?.person.id;
  const now = Date.now();
  const name = jobName(job);
  useTitle(name, !inWindow);
  const open = OPEN.has(job.state);
  const cost = job.cost_usd === null ? "" : dollars(job.cost_usd);
  const rows = lineOf(job.steps, job.notes);
  const stuckStep = stuckFor(job, now) === null ? null : (job.at?.step_id ?? null);
  const head = [
    job.ended_at ? when(job.ended_at) : null,
    startedBy(job, me),
    `${job.ended_at ? "başladı " : ""}${when(job.started_at)}`,
    cost || null,
  ].filter(Boolean);
  return (
    <div className="grid w-full content-start gap-gutter p-gutter">
      <div className="grid gap-1">
        {inWindow ? (
          <h2 className="sr-only">{name}</h2>
        ) : (
          <H1 className="text-title leading-[1.1] font-medium">{name}</H1>
        )}
        <p className="num text-grey-5">
          <span className="text-grey-6">{jobWord(job, now, me)}</span>
          {` · ${head.join(" · ")}`}
        </p>
      </div>
      <DropFacts job={job} />
      {job.state === "done" && <Result job={job} />}
      <NeedsYou job={job} now={now} />
      <section aria-label="Adımlar" className="grid">
        <ol className="border-t border-grey-2">
          {rows.map((row) =>
            row.type === "step" ? (
              <StepRow
                key={row.step.id}
                step={row.step}
                jobOpen={open}
                stuck={row.step.id === stuckStep}
              />
            ) : (
              <NoteRow key={row.note.id} note={row.note} />
            ),
          )}
        </ol>
        {rows.length === 0 && <p className="text-grey-5">Henüz adım yok.</p>}
        {job.more && (
          <p className="num mt-2 text-grey-5">{`İlk ${job.steps.length} adım gösteriliyor.`}</p>
        )}
      </section>
      {job.state !== "done" && <Result job={job} />}
      {open && <Steer job={job} />}
    </div>
  );
}

/** /jobs/<id> */
export function JobPage() {
  const { id } = useParams({ from: "/jobs/$id" });
  const asked = useAsked(jobQuery(id));
  if (asked.data === undefined) {
    if (asked.code === "not_found") return <NotFound />;
    return (
      <div className="mx-auto w-full max-w-[960px] p-gutter">
        <H1 className="sr-only">İş</H1>
        {asked.code === null ? (
          <PageLoading blocks={["h-8 w-80", "h-8 w-full", "h-8 w-full", "h-8 w-full"]} />
        ) : (
          <Unready asked={asked} />
        )}
      </div>
    );
  }
  return <JobOf job={asked.data.job} />;
}
