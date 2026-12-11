// One job's page (designs/4-agent-area.md, step 4c; build plan 2, task A2.3), /jobs/<id>, from
// GET /api/jobs/:id. On top what needs the person: the waiting card, or a stuck job's Tekrar dene; a
// finished job shows its result first. Then one line per step (agent, state, time, cost for us, one
// sentence), with each note in the line where it was given; the note box and "İşi bitir" while it runs.
//
// Not drawn yet: a step's own log (each call, tool and source). GET /api/tasks/:id comes with A2.2.

import type { jobView } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import type { z } from "zod";
import { api } from "../api/client.js";
import { jobQuery, meQuery, useAsked } from "../api/queries.js";
import { jobName, minutesStill, tileState } from "../shell/jobs.js";
import { STEP_VERB_WORDS } from "../shell/stepLine.js";
import { H1, useTitle } from "../ui/bits.js";
import { stepCost } from "../ui/money.js";
import { Button } from "../ui/parts/Button.js";
import { Dialog } from "../ui/parts/Dialog.js";
import { Field } from "../ui/parts/Field.js";
import { PageLoading } from "../ui/parts/PageState.js";
import { Unready } from "../ui/states.js";
import { workerWord } from "../ui/words.js";
import { NeedsMark } from "../waiting/Item.js";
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

/** The reason a job waits for the person, in a word. */
export const WAIT_WORD: Record<NonNullable<Job["wait"]>["reason"], string> = {
  approve: "onay",
  question: "soru",
  cap: "sınır",
};

/** Minutes since an open running job last moved, when it is stuck by the strip's rule; else null. */
export function stuckFor(job: Job, now: number): number | null {
  return tileState(job, now) === "stuck" ? minutesStill(job, now) : null;
}

/** Where the whole job stands, in a few words. `me` is the person reading. */
export function jobWord(job: Job, now: number, me?: string): string {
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
export function startedBy(job: Job, me?: string): string {
  if (!job.started_by) return "kendiliğinden başladı";
  return job.started_by.id === me ? "siz başlattınız" : `${job.started_by.name} başlattı`;
}

/** A step's state, in a word. */
export const STEP_WORD: Record<Step["state"], string> = {
  queued: "Sırada",
  running: "Çalışıyor",
  done: "Bitti",
  failed: "Hata verdi",
  stopped: "Durdu",
  waiting: "Sırada",
  person: "Sizi bekliyor",
};

/** One sentence on what the step did last: "okundu · 14:32". */
export function stepSentence(step: Step): string {
  if (step.state === "person" && step.wait_reason)
    return `Sizi bekliyor: ${WAIT_WORD[step.wait_reason]}`;
  if (!step.last)
    return step.state === "queued" || step.state === "waiting" ? "Henüz başlamadı" : "";
  return `${STEP_VERB_WORDS[step.last.verb] ?? "işlem yapıldı"} · ${when(step.last.at)}`;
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

/** A finished job's result, first. */
function Result({ job }: { job: Job }) {
  const { result, brain } = job;
  if (!result || !brain) return null;
  return (
    <Block label="Sonuç">
      <p className="lbl text-grey-5">Sonuç</p>
      {result.kind === "batch" ? (
        <Link
          to="/brains/$slug/uploads/$batch"
          params={{ slug: brain.slug, batch: result.id }}
          className="underline"
        >
          Yüklenen dosyalar
        </Link>
      ) : result.kind === "report" ? (
        <Link
          to="/brains/$slug/reports"
          params={{ slug: brain.slug }}
          search={{ baski: result.id }}
          className="underline"
        >
          Rapor
        </Link>
      ) : (
        <p>Çıktı hazır.</p>
      )}
    </Block>
  );
}

/** What the person must do now: answer a wait, or put a stuck job back in line. */
function NeedsYou({ job, now }: { job: Job; now: number }) {
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | undefined>(undefined);
  if (job.state === "person" && job.wait) {
    const { wait, brain } = job;
    return (
      <Block label="Sizi bekliyor">
        <p className="flex items-center gap-2">
          <NeedsMark />
          <span className="lbl">{WAIT_WORD[wait.reason]}</span>
          <span className="num text-grey-5">
            · {age(wait.since)} · son gün {when(wait.until).split(" ")[0]}
          </span>
        </p>
        {wait.item_id && brain && (
          <div>
            <Link
              to="/brains/$slug/$tab"
              params={{ slug: brain.slug, tab: "today" }}
              search={{ is: wait.item_id }}
              className="inline-flex h-8 items-center bg-paper px-3 text-night"
            >
              Karar ver
            </Link>
          </div>
        )}
      </Block>
    );
  }
  const stuck = stuckFor(job, now);
  if (stuck === null) return null;
  return (
    <Block label="Takıldı">
      <p className="flex items-center gap-2">
        <i aria-hidden="true" className="block size-[9px] flex-none bg-risk" />
        {`${stuck} dakikadır ilerlemiyor.`}
      </p>
      <div>
        <Button
          kind="main"
          label="Tekrar dene"
          loading={busy}
          error={failed}
          onPress={() => {
            setBusy(true);
            setFailed(undefined);
            api
              .retryJob(job.id)
              .then(() => queries.invalidateQueries({ queryKey: ["jobs"] }))
              .catch(() => setFailed("Olmadı. Yeniden deneyin."))
              .finally(() => setBusy(false));
          }}
        />
      </div>
    </Block>
  );
}

function StepRow({ step }: { step: Step }) {
  const cost = step.cost_usd === null ? "" : stepCost(step.cost_usd);
  return (
    <li
      data-step={step.state}
      className="grid h-8 grid-cols-[180px_120px_140px_1fr_80px] items-center gap-4 border-b border-grey-2 px-3"
    >
      <span className="flex items-center gap-2 truncate">
        {(step.state === "running" || step.state === "person") && (
          <i aria-hidden="true" className="block size-[7px] flex-none bg-yellow" />
        )}
        {workerWord(step.worker)}
      </span>
      <span className="text-grey-6">{STEP_WORD[step.state]}</span>
      <span className="num text-grey-5">{when(step.started_at)}</span>
      <span className="truncate text-grey-6">{stepSentence(step)}</span>
      <span className="num text-right text-grey-5">{cost}</span>
    </li>
  );
}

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

function JobOf({ job }: { job: Job }) {
  const me = useQuery(meQuery).data?.person.id;
  const now = Date.now();
  const name = jobName(job);
  useTitle(name);
  const open = OPEN.has(job.state);
  const cost = job.cost_usd === null ? "" : stepCost(job.cost_usd);
  const rows = lineOf(job.steps, job.notes);
  return (
    <div className="mx-auto grid w-full max-w-[960px] content-start gap-gutter p-gutter">
      <div className="grid gap-1">
        <H1 className="text-title leading-[1.1] font-medium">{name}</H1>
        <p className="num text-grey-5">
          <span className="text-grey-6">{jobWord(job, now, me)}</span>
          {` · ${startedBy(job, me)} · ${when(job.started_at)}`}
          {cost && ` · ${cost}`}
        </p>
      </div>
      {job.state === "done" && <Result job={job} />}
      <NeedsYou job={job} now={now} />
      <section aria-label="Adımlar" className="grid">
        <ol className="border-t border-grey-2">
          {rows.map((row) =>
            row.type === "step" ? (
              <StepRow key={row.step.id} step={row.step} />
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
