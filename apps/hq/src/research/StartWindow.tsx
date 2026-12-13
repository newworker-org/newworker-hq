// "Yeni Beyin" (the one door), "Araştır" and İş ver: one research round, started in the flow window (api.md, C5).
// A new company is two calls (the Brain, then the round); if the second is refused the window keeps
// the Brain and its next press sends only the round. Every way in goes through startRound, so a
// round started from Beyinler and one started from İş ver are the same job.

import { Dialog } from "@base-ui/react/dialog";
import { newBrain, researchBody } from "@hq/contracts";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, Search } from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { z } from "zod";
import { api, failureCode, type NewBrain } from "../api/client.js";
import {
  brainsQuery,
  brainTeamsQuery,
  cardQuery,
  jobsQuery,
  monthQuery,
  researchPlanQuery,
  roundsQuery,
} from "../api/queries.js";
import { useView } from "../frame/View.js";
import { useJobs } from "../shell/jobs.js";
import { useHandled, useKeyboard, useVerb } from "../shell/keyboard.js";
import { button, Note } from "../ui/bits.js";
import { fixed } from "../ui/money.js";
import { Button } from "../ui/parts/Button.js";
import { Flow, FlowFigures, type FlowState, type PlanNode } from "../ui/parts/Flow.js";
import { Alive } from "../upload/Alive.js";
import { STEP_GATE, STEP_LINE, STEPS as UPLOAD_STEPS } from "../upload/steps.js";
import { webAddress } from "./address.js";
import { CardRows, type Row } from "./CardRows.js";
import { type Confirmed, Identity, who } from "./Identity.js";
import { NEW_BRAIN_EVENT } from "./newBrainEvent.js";
import { notEnded, type Round, Rounds, roundStuck } from "./Rounds.js";
import {
  DEPTH_ORDER,
  DEPTHS,
  type Depth,
  NOTE_COUNT_FROM,
  NOTE_MAX,
  WEB_LABEL,
  words,
} from "./words.js";

const field = "grid gap-2 border-b border-grey-2 px-pad py-3";
const input = "w-full placeholder:text-grey-5";
const fold = (text: string) => text.trim().toLocaleLowerCase("tr-TR");
const n = (value: number) => value.toLocaleString("tr-TR");
/** Dollars as Turkish writes them: "12,00". */
const usd = (value: number) => fixed(value, 2).replace(".", ",");
/** A cap as every line says it, in the one form the footer uses: "12,00". */
const capWord = (value: number) => usd(value);
/**
 * What a Brain's own team can start from İş ver, by its starts_on (config/teams.yaml): only what a
 * screen can start today. A starter with no screen is not drawn (a control that does nothing).
 */
export const OWN_STARTS: Readonly<Record<string, { label: string; verb: string }>> = {
  upload: { label: "Dosya ekle", verb: "add" },
};

/** The road a starter's next step draws, before anything runs: for "Dosya ekle" the upload's four steps. */
export function startRoad(verb: string, brain: string): PlanNode[] {
  if (verb !== "add") return [];
  return [
    ...UPLOAD_STEPS.map((step, i) => ({
      name: step,
      line: STEP_LINE[i] as string,
      gate: i === 3 ? STEP_GATE : undefined,
    })),
    { name: `${brain} Beyni`, line: "kaynağı olmayan bilgi girmez", end: true },
  ];
}

/** The flow window's words, beside the start window's own (words.ts). */
export const say = {
  give: (name: string) => `İş ver · ${name}`,
  team: "Araştırma ekibi",
  ourTeam: "Araştırma",
  ourLine: "newworker ekibi",
  openJobs: (k: number) => `${n(k)} açık iş`,
  job: "Araştırma turu",
  jobLine: "Şirketi açık kaynaklardan araştırır.",
  which: "Hangi iş başlasın?",
  ask: "Ne araştırılsın?",
  stepJob: "İş",
  stepKind: "Tür",
  sectorKind: "Sektör Beyni",
  sectorEmpty: "boş açılır",
  kindQuestion: "Ne için bir Beyin?",
  next: "Devam",
  make: "Oluştur",
  sectorName: "Ad",
  sectorField: "Sektör",
  sectorHint: "İsteğe bağlı",
  noName: "Bir ad verin.",
  tooLong: "Adı ya da sektörü kısaltın.",
  stepAsk: "İstek",
  stepWork: "Araştırma",
  stepEnd: "Sonuç",
  back: "Geri",
  started: "Araştırma başladı",
  ended: "Araştırma bitti",
  failed: "Araştırma durdu",
  open: "Beyni aç",
  done: "Tamam",
  report: "Raporu aç",
  map: "Haritada gör",
  learned: (brain: string, claims: number, gaps: number) =>
    `${brain} Beyni ${n(claims)} yeni bilgi öğrendi. ${n(gaps)} soru açık kaldı.`,
  /** The round's road, by depth: every depth reads open questions a second time (passes 2 and up); Derin adds the team proposals and the critic. */
  road: {
    light: [
      ["Ara ve oku", "açık kaynaklar taranır, açık kalanlar ikinci kez"],
      ["Yaz", "her bilgi alıntısıyla yazılır"],
      ["Denetle", "alıntısı tutmayan silinir"],
    ],
    standard: [
      ["Ara ve oku", "açık kaynaklar taranır, açık kalanlar ikinci kez"],
      ["Yaz", "her bilgi alıntısıyla yazılır"],
      ["Denetle", "alıntısı tutmayan silinir"],
    ],
    deep: [
      ["Ara ve oku", "açık kaynaklar taranır, açık kalanlar ikinci kez"],
      ["Yaz", "her bilgi alıntısıyla yazılır"],
      ["Ekip önerileri", "işe uyan ekipler önerilir"],
      ["Eleştirmen", "zayıf yerler işaretlenir"],
      ["Denetle", "alıntısı tutmayan silinir"],
    ],
  } as const,
  gate: "siz onaylamadan dışarı çıkmaz",
  draft: "Taslak rapor",
  draftLine: "onayınızla yayına girer",
  fold: "Sola al",
  questions: (q: number) => `${n(q)} soru`,
  cap: (cap: string) => `en çok ${cap} $`,
  room: (room: string) => `HQ'da bu ay kalan ${room} $`,
  planBrain: "Beyin",
  planBrainLine: "şirketin adıyla açılır",
  planCard: "Kart",
  planCardLine: (count: number) => `${n(count)} alan Bizden olarak girer`,
  planRoundLine: (word: string, q: number, cap: string) => `${word} · ${q} soru · en çok ${cap} $`,
  planDeck: "Sunum",
  planDeckLine: "tur bitince hazırlanır",
  answered: "soru yanıtlandı",
  pages: "sayfa okundu",
  claims: "yeni bilgi",
  gaps: "açık soru",
} as const;

/** Who the window is for: a company still to be made, or a Brain that exists. */
export type Target = { slug: string; name: string } | null;
export type Started = {
  slug: string;
  isNew: boolean;
  word: string;
  questions: number;
  /** The round's first task: the job's id. */
  task: string;
};

type Wrong = { name?: string; address?: string; rows: Map<number, string> };
type Body = z.infer<typeof researchBody>;

/**
 * The one start of a research round, whoever asks. The rounds are read fresh right before the send,
 * never from the cache: another tab or person may have started one since the list was drawn (a Brain
 * made by this press has none). "open" when a round already runs: nothing was sent, or the answer
 * named a round the fresh read already listed. (A round opened between the read and the send is still
 * reported as new; only the 202 itself could tell.)
 */
export async function startRound(
  queries: QueryClient,
  slug: string,
  body: Body,
  madeNow: boolean,
): Promise<{ task: string } | "open"> {
  const before = madeNow ? [] : (await api.rounds(slug)).rounds;
  if (before.some(notEnded)) {
    // Not sent. The list shows the open round.
    queries.setQueryData(roundsQuery(slug).queryKey, { rounds: before });
    return "open";
  }
  const { task_id } = await api.startResearch(slug, body);
  void queries.invalidateQueries({ queryKey: roundsQuery(slug).queryKey });
  if (before.some((r) => r.task_id === task_id)) return "open";
  void queries.invalidateQueries({ queryKey: ["brains", slug, "card"] });
  // A round is a job: the strip asks again at once, so its tile is there to fold into.
  void queries.invalidateQueries({ queryKey: ["jobs"] });
  return { task: task_id };
}

/**
 * Where the window stands: picking the job, "Bu mu?" for a new company, asking for the round, or the round
 * started.
 */
type Phase = "job" | "kind" | "who" | "ask" | "run";

/** The one place in the HQ that makes a Brain (R3.3: one door). A test keeps it the only caller. */
const makeBrain = (body: NewBrain) => api.newBrain(body);

const KINDS = [
  { value: "company", label: "Şirket" },
  { value: "sector", label: "Sektör Beyni" },
] as const;
type Kind = (typeof KINDS)[number]["value"];

/** A round's state as the flow window draws it. */
function flowOf(round: Round | undefined): FlowState {
  if (!round || round.state === "queued" || round.state === "running") return "running";
  if (round.state === "waiting" || round.state === "person") return "waiting";
  if (round.state === "done") return "result";
  return "failed";
}

function Window({
  brain,
  pickTeam,
  onClose,
  onStarted,
  onOpen,
  startDepth,
}: {
  brain: Target;
  pickTeam: boolean;
  onClose: (made: string | null) => void;
  onStarted: (done: Started) => void;
  onOpen?: (slug: string) => void;
  startDepth?: Depth;
}) {
  const id = useId();
  const queries = useQueryClient();
  const form = useRef<HTMLFormElement>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const addressBox = useRef<HTMLInputElement>(null);
  // True from the press on Başlat until the answer. A ref, because two presses can land before the
  // page has drawn the first one. No way out meanwhile: a Brain made cannot be taken back.
  const sending = useRef(false);
  // Gone from the screen (the person walked away): an answer that comes later moves nobody.
  const onScreen = useRef(true);
  useEffect(
    () => () => {
      onScreen.current = false;
    },
    [],
  );
  const [sectorRefused, setSectorRefused] = useState<string | null>(null);
  // A Brain made here outlives the window: closing then goes to it, where Araştır starts the round.
  const made = useRef<Target>(null);
  const [madeName, setMadeName] = useState<Target>(null);
  const target = brain ?? madeName;

  // İş ver opens on the job to start: the Brain's own teams (CA1), then ours (the lead's ruling, 11 Dec).
  const pickJob = pickTeam && brain !== null;
  const [view] = useView(brain?.slug ?? null);
  const ownTeams = useQuery({ ...brainTeamsQuery(brain?.slug ?? ""), enabled: pickJob }).data
    ?.teams;
  const [kind, setKind] = useState<Kind>("company");
  const [sector, setSector] = useState("");
  const [kindLine, setKindLine] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>(pickJob ? "job" : brain ? "ask" : "kind");
  // What the person confirmed at "Bu mu?": the new Brain's name and identity (R3.1).
  const [identity, setIdentity] = useState<Confirmed | null>(null);
  // The name field again after "Bu mu?", when the name it gave is already a Brain's.
  const [rename, setRename] = useState(false);
  const [started, setStarted] = useState<Started | null>(null);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const touched = useRef(false);
  const [depth, setDepth] = useState<Depth>(startDepth ?? "standard");
  // The depth the round was started with: once it runs, the window shows that one, not the radio's.
  const [ranAt, setRanAt] = useState<Depth | null>(null);
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [deck, setDeck] = useState(false);
  const [wrong, setWrong] = useState<Wrong>({ rows: new Map() });
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const month = useQuery(monthQuery).data;
  // The Brain's rounds, asked again when the window opens, and every 10 s while the round started
  // here is open. A failed read stops it, so an error never asks every 10 s.
  const read = useQuery({
    ...roundsQuery(target?.slug ?? ""),
    enabled: target !== null,
    refetchOnMount: "always",
    refetchInterval: (q) =>
      phase === "run" &&
      q.state.status !== "error" &&
      flowOf(q.state.data?.rounds.find((r) => r.task_id === started?.task)) !== "result" &&
      flowOf(q.state.data?.rounds.find((r) => r.task_id === started?.task)) !== "failed"
        ? 10_000
        : false,
  });
  const asked = read.data?.rounds;
  const running = asked?.some(notEnded) ?? false;
  const jobsNow = useJobs();
  // An open round that stopped moving: the window says it is stuck, not that it runs.
  const stuckOpen = asked?.some((r) => roundStuck(r, jobsNow, Date.now())) ?? false;
  // A round that waits for a person: the window says so and leads to the card it waits on.
  const waitingRound = asked?.find((r) => r.state === "person");
  const waitItem = jobsNow?.find((j) => j.id === waitingRound?.task_id)?.wait?.item_id;
  const answerHref = waitItem && target ? `/brains/${target.slug}/today?is=${waitItem}` : null;
  const again = asked !== undefined && asked.length > 0 && !running;
  const newest = asked?.[0];
  const round = started ? asked?.find((r) => r.task_id === started.task) : undefined;
  // "Bir tur zaten sürüyor." belongs to the open round: once it ends, the sentence goes with it.
  useEffect(() => {
    if (!running) setRefused((was) => (was === words.alreadyRunning ? null : was));
  }, [running]);
  // "Bir tur daha" starts from the newest round's depth, once: from a list read since the window opened
  // (a cached one may be stale), and never over a depth or Sunum the person has already picked.
  const seeded = useRef(false);
  // A depth given by the way in (Bugün's Önerilen) is a pick: the newest round's depth does not replace it.
  const picked = useRef(startDepth !== undefined);
  const readNow = read.isFetchedAfterMount && !read.isError;
  useEffect(() => {
    if (seeded.current || picked.current || !readNow || !newest) return;
    seeded.current = true;
    setDepth(newest.depth);
    setDeck(newest.make_deck && newest.depth !== "light");
  }, [newest, readNow]);
  const card = useQuery({
    ...cardQuery(target?.slug ?? "", target?.name ?? ""),
    enabled: target !== null,
  }).data?.card;

  // What the card already has: confirmed labels never change, and a known address fills the field.
  const { confirmed, known } = useMemo(() => {
    const confirmed = new Set<string>();
    let known: string | null = null;
    const web = fold(WEB_LABEL);
    for (const group of card?.groups ?? []) {
      for (const f of group.fields) {
        // Folded once a field: a card may hold a thousand.
        const label = fold(f.label);
        if (f.state === "confirmed") confirmed.add(label);
        if (label === web && f.value) known = f.value;
      }
    }
    return { confirmed, known };
  }, [card]);
  useEffect(() => {
    if (known !== null && !touched.current) setAddress(known);
  }, [known]);

  // The plan line (R3.2): what each depth asks and may spend, and the questions in the round's order, all read from
  // config through the service. A Brain made by this window keeps the new company's plan.
  const planRead = useQuery(researchPlanQuery(brain?.slug ?? null));
  const plans = planRead.data;
  const capOf = (d: Depth) => plans?.depths[d].cap_usd ?? 0;
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [planOpen, setPlanOpen] = useState(false);
  const listed = plans?.questions.slice(0, plans.depths[depth].questions) ?? [];
  const ticked = listed.filter((q) => !unticked.has(q.key));
  const areas = new Set(ticked.map((q) => q.area)).size;

  const room =
    month && month.cap_usd !== null ? Math.max(0, month.cap_usd - month.spent_usd) : null;
  const noCap = month !== undefined && month.cap_usd === null;
  const fits = (d: Depth) => room === null || plans === undefined || room >= capOf(d);
  const nothingFits = month !== undefined && !DEPTH_ORDER.some(fits);
  // The depth chosen may not fit the month: the deepest shallower one that does is taken, else any.
  useEffect(() => {
    if (!fits(depth)) {
      const shallower = DEPTH_ORDER.slice(0, DEPTH_ORDER.indexOf(depth)).reverse();
      const first = shallower.find(fits) ?? DEPTH_ORDER.find(fits);
      if (first) {
        setDepth(first);
        if (first === "light") setDeck(false);
      }
    }
  });

  const deckOn = deck && depth !== "light";
  const lines = new Map(wrong.rows);
  for (const row of rows) {
    if (row.label.trim() && target && confirmed.has(fold(row.label)) && !lines.has(row.key)) {
      lines.set(row.key, words.confirmed);
    }
  }

  // The first wrong field takes the focus once its line is drawn.
  const focusWrong = useRef(false);
  useEffect(() => {
    if (!focusWrong.current) return;
    focusWrong.current = false;
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const next: Wrong = { rows: new Map() };
    const typed = name.trim();
    if (!target && !typed) next.name = words.noName;
    // The card's own address, untouched, is neither checked nor sent: it may predate the check.
    const where = !touched.current && address === known ? known : webAddress(address);
    if (where === null) next.address = words.badAddress;
    const used = new Set<string>(where ? [fold(WEB_LABEL)] : []);
    const kept: { label: string; value: string }[] = [];
    for (const row of rows) {
      const label = row.label.trim();
      const value = row.value.trim();
      if (!label || !value) continue;
      if (used.has(fold(label))) {
        next.rows.set(row.key, words.twice);
        continue;
      }
      used.add(fold(label));
      if (target && confirmed.has(fold(label))) continue;
      kept.push({ label, value });
    }
    setWrong(next);
    if (next.name || next.address || next.rows.size > 0) {
      focusWrong.current = true;
      return;
    }
    if (noCap || nothingFits) return;
    if (!plans) {
      setRefused(words.planDown);
      return;
    }
    if (ticked.length === 0) {
      setRefused(words.noneTicked);
      return;
    }

    const cardBody: Record<string, string> = {};
    if (where && where !== known) cardBody[WEB_LABEL] = where;
    for (const row of kept) cardBody[row.label] = row.value;
    const body = researchBody.safeParse({
      depth,
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(Object.keys(cardBody).length > 0 ? { card: cardBody } : {}),
      ...(deckOn ? { make_deck: true } : {}),
      // Always the list the person saw: the round asks these and no other.
      only: ticked.map((q) => q.key),
    });
    if (!body.success) {
      setRefused(words.refused.bad_request);
      return;
    }

    sending.current = true;
    setBusy(true);
    setRefused(null);
    let step: "brain" | "round" = "brain";
    try {
      let slug = (target ?? made.current)?.slug;
      const isNew = !brain;
      const madeNow = slug === undefined;
      if (slug === undefined) {
        const { brain: fresh } = await makeBrain({
          name: typed,
          kind: "company",
          ...(identity ? { identity: identity.identity } : {}),
        });
        made.current = { slug: fresh.slug, name: fresh.name };
        setMadeName(made.current);
        slug = fresh.slug;
        void queries.invalidateQueries({ queryKey: brainsQuery.queryKey });
      }
      step = "round";
      const result = await startRound(queries, slug, body.data, madeNow);
      if (result === "open") {
        // The note and rows stay as typed for later.
        setRefused(words.alreadyRunning);
        return;
      }
      const done: Started = {
        slug,
        isNew,
        word: DEPTHS[depth].word,
        questions: ticked.length,
        task: result.task,
      };
      made.current = null;
      setRanAt(depth);
      setStarted(done);
      setPhase("run");
      onStarted(done);
    } catch (error) {
      const code = failureCode(error);
      if (step === "brain" && code === "slug_taken") {
        // Two companies may share a name: the name comes back to be changed, the identity stays.
        setRename(true);
        setWrong({ rows: new Map(), name: words.taken });
        focusWrong.current = true;
      } else {
        setRefused(
          code in words.refused
            ? words.refused[code as keyof typeof words.refused]
            : words.refused.other,
        );
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  // Enter in a one-line field sends, as the form's own button did.
  function enter(event: KeyboardEvent<HTMLFormElement>) {
    const box = event.target;
    if (event.key !== "Enter" || !(box instanceof HTMLInputElement) || box.type === "checkbox")
      return;
    event.preventDefault();
    form.current?.requestSubmit();
  }

  const close = () => {
    if (sending.current) return;
    onClose(made.current?.slug ?? null);
  };

  const plain = !noCap && !nothingFits && !running;
  // Steps before the request: the job (İş ver), and "Bu mu?" for a new company.
  const off = (pickJob ? 1 : 0) + (brain ? 0 : 2);
  const flow: FlowState = phase === "run" ? flowOf(round) : "step";
  const ended = flow === "result" || flow === "failed";
  const shown: Depth = phase === "run" && ranAt ? ranAt : depth;
  const capText = usd(capOf(shown));
  // While it runs, the count is the one it was started with.
  const askedNow = phase === "run" && started ? started.questions : ticked.length;
  // The address "Bu mu?" confirmed is the Brain's identity, not a field the person added.
  const fromIdentity = identity !== null && address === `https://${identity.identity.domain}`;
  const filled =
    rows.filter((r) => r.label.trim() && r.value.trim()).length +
    (touched.current && address.trim() && address !== known && !fromIdentity ? 1 : 0);

  const plan: PlanNode[] = [
    ...(!target ? [{ name: say.planBrain, line: say.planBrainLine, past: phase === "run" }] : []),
    ...(filled > 0
      ? [{ name: say.planCard, line: say.planCardLine(filled), past: phase === "run" }]
      : []),
    {
      name: say.job,
      line: say.planRoundLine(DEPTHS[shown].word, askedNow, capWord(capOf(shown))),
      value: round ? `${n(round.questions_answered)}/${n(round.questions_asked)}` : undefined,
      on: phase === "run" && !ended,
      past: flow === "result",
      stuck: flow === "failed",
    },
    // What the money buys: the round's four steps, the gate, and the draft it ends on.
    ...say.road[shown].map(([step, line], i, road) => ({
      name: step,
      line,
      past: flow === "result",
      gate: i === road.length - 1 ? say.gate : undefined,
    })),
    ...(deckOn ? [{ name: say.planDeck, line: say.planDeckLine }] : []),
    // The road ends on the draft: the Brain it lands in is named in the window's head.
    { name: say.draft, line: say.draftLine, end: true, past: flow === "result" },
  ];

  const steps = [
    ...(pickJob
      ? [{ name: say.stepJob, chose: phase === "job" ? undefined : `${say.team} · ${say.job}` }]
      : []),
    ...(brain
      ? []
      : [
          {
            name: say.stepKind,
            chose: phase === "kind" ? undefined : KINDS.find((k) => k.value === kind)?.label,
          },
          {
            name: who.step,
            chose: identity
              ? who.chose(identity.identity.domain, identity.identity.unit)
              : undefined,
          },
        ]),
    // While the job is being chosen only step 1 shows: the rest are the chosen job's own steps.
    ...(phase === "job"
      ? []
      : [
          {
            name: say.stepAsk,
            chose: phase === "run" ? `${DEPTHS[shown].word} · ${say.cap(capText)}` : undefined,
          },
          { name: say.stepWork, chose: round ? words.state[round.state] : undefined },
          { name: say.stepEnd },
        ]),
  ];

  const title =
    phase === "job" && brain
      ? say.give(brain.name)
      : phase === "run" || !again
        ? target
          ? words.headBrain(target.name)
          : words.headNew
        : words.headAgain(target?.name ?? "");
  const openIt = () => {
    if (started && onOpen) onOpen(started.slug);
    else onClose(null);
  };
  // The job's result, once the round's close has written the Brain's report (api.md, C6).
  // The strip's list may be older than the end: it is asked again once, when the round ends.
  useEffect(() => {
    if (flow === "result") void queries.invalidateQueries({ queryKey: jobsQuery.queryKey });
  }, [flow, queries]);
  const report =
    useQuery({ ...jobsQuery, enabled: flow === "result" }).data?.jobs.find(
      (j) => j.id === started?.task,
    )?.result?.kind === "report";
  const navigate = useNavigate();
  const leave = (where: "report" | "map") => {
    if (!started) return;
    const slug = started.slug;
    // From Beyinler, onOpen already goes to the Brain, whose first page is its Map.
    if (onOpen) {
      onOpen(slug);
      if (where === "map") return;
    } else onClose(null);
    void navigate(
      where === "report"
        ? { to: "/brains/$slug/reports", params: { slug } }
        : { to: "/brains/$slug", params: { slug } },
    );
  };
  const figures = round
    ? [
        { n: `${n(round.questions_answered)}/${n(round.questions_asked)}`, label: say.answered },
        { n: n(round.pages_read), label: say.pages },
        { n: n(round.new_claims), label: say.claims },
        { n: n(round.gaps_left), label: say.gaps },
      ]
    : null;
  const label = <Dialog.Title aria-label={title} className="sr-only" />;
  // After Başlat the window folds into its job's tile once, by itself (R3.3); the tile then leads to the Brain.
  const foldNow = useRef<(() => void) | null>(null);
  const foldedOnce = useRef(false);
  useEffect(() => {
    if (phase !== "run" || foldedOnce.current || !foldNow.current) return;
    foldedOnce.current = true;
    foldNow.current();
  });

  const common = {
    open: true,
    title,
    glyph: Search,
    team: say.team,
    steps,
    plan,
    job: started?.task,
    onClose: close,
    onFold: close,
  };

  if (phase === "job" && brain)
    return (
      <JobPick
        common={common}
        brain={brain.name}
        teams={ownTeams}
        ours={view === "our"}
        research={plan}
        onResearch={() => setPhase("ask")}
        onLeave={close}
      >
        {label}
      </JobPick>
    );

  // A sector Brain: made empty, and the person lands on it. Research is for companies.
  async function makeSector() {
    if (sending.current || kind !== "sector") return;
    setSectorRefused(null);
    const typed = name.trim();
    const body = newBrain.safeParse({
      name: typed,
      kind: "sector",
      sector: sector.trim() || undefined,
    });
    if (!body.success) {
      setKindLine(typed ? say.tooLong : say.noName);
      return;
    }
    sending.current = true;
    setBusy(true);
    try {
      const { brain: fresh } = await makeBrain(body.data);
      void queries.invalidateQueries({ queryKey: brainsQuery.queryKey });
      sending.current = false;
      if (onScreen.current) onClose(fresh.slug);
    } catch (error) {
      const code = failureCode(error);
      void queries.invalidateQueries({ queryKey: brainsQuery.queryKey });
      if (code === "slug_taken") setKindLine(words.taken);
      // Made, but the answer could not be read: the Brain is there, on Beyinler. No second create.
      else if (code === "bad_reply") {
        sending.current = false;
        if (onScreen.current) onClose(null);
      }
      // The sign-in screen takes over; nothing to say here.
      else if (code !== "not_signed_in")
        setSectorRefused(
          code in words.refused
            ? words.refused[code as keyof typeof words.refused]
            : words.refused.other,
        );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  // A Brain that already has the site opens; nothing is made.
  const openBrain = (slug: string) => {
    if (onOpen) onOpen(slug);
    else {
      onClose(null);
      void navigate({ to: "/brains/$slug", params: { slug } });
    }
  };

  // A sector Brain is made empty: no research road, no team, two steps.
  const sectorWay =
    kind === "sector"
      ? {
          team: undefined,
          steps: [{ name: say.stepKind }, { name: say.stepEnd }],
          plan: [
            {
              name: say.planBrain,
              line: sector.trim() ? `${say.sectorKind} · ${sector.trim()}` : say.sectorKind,
            },
            { name: name.trim() || words.headNew, line: say.sectorEmpty, end: true },
          ],
        }
      : {};
  if (phase === "kind")
    return (
      <Flow
        {...common}
        {...sectorWay}
        at={0}
        state="step"
        question={say.kindQuestion}
        sum={[]}
        actions={
          kind === "company" ? (
            <Button kind="main" label={say.next} icon="go" onPress={() => setPhase("who")} />
          ) : (
            <Button
              kind="main"
              label={say.make}
              loading={busy}
              onPress={() => form.current?.requestSubmit()}
            />
          )
        }
      >
        {label}
        <form
          ref={form}
          noValidate
          autoComplete="off"
          className="w-full border-t border-grey-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (kind === "sector") void makeSector();
            else setPhase("who");
          }}
          // Enter in a field makes it, as the window's own button does.
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
            event.preventDefault();
            if (kind === "sector" && event.target.type !== "radio") void makeSector();
          }}
        >
          <fieldset className="grid grid-cols-2 border-b border-grey-2">
            <legend className="sr-only">{say.stepKind}</legend>
            {KINDS.map((k, i) => (
              <label
                key={k.value}
                className={`lbl-plain flex h-9 cursor-pointer items-center border-y-2 border-transparent px-pad text-grey-5 -outline-offset-2 outline-paper has-checked:border-b-paper has-checked:bg-grey-3 has-checked:text-paper has-focus-visible:outline-2 ${i > 0 ? "border-l border-l-grey-2" : ""}`}
              >
                <input
                  type="radio"
                  name="kind"
                  value={k.value}
                  checked={kind === k.value}
                  disabled={busy}
                  onChange={() => {
                    setKind(k.value);
                    setKindLine(null);
                    setSectorRefused(null);
                  }}
                  className="sr-only"
                />
                {k.label}
              </label>
            ))}
          </fieldset>
          {kind === "sector" && (
            <>
              <div className={field}>
                <label htmlFor={`${id}sname`} className="lbl text-grey-6">
                  {say.sectorName}
                </label>
                <input
                  id={`${id}sname`}
                  value={name}
                  maxLength={120}
                  spellCheck={false}
                  aria-invalid={kindLine !== null}
                  aria-describedby={kindLine === null ? undefined : `${id}sline`}
                  className={`${input} text-head leading-[1.3] font-medium`}
                  onChange={(e) => {
                    setName(e.target.value);
                    setKindLine(null);
                  }}
                />
                {kindLine !== null && (
                  <p id={`${id}sline`} role="alert">
                    {kindLine}
                  </p>
                )}
              </div>
              <div className={field}>
                <label htmlFor={`${id}sector`} className="lbl text-grey-6">
                  {say.sectorField}
                </label>
                <input
                  id={`${id}sector`}
                  value={sector}
                  maxLength={80}
                  spellCheck={false}
                  placeholder={say.sectorHint}
                  className={input}
                  onChange={(e) => setSector(e.target.value)}
                />
              </div>
              {sectorRefused !== null && (
                <div className="p-pad">
                  <p role="alert">{sectorRefused}</p>
                </div>
              )}
            </>
          )}
        </form>
      </Flow>
    );

  if (phase === "who")
    return (
      <Identity
        common={common}
        at={1}
        onConfirm={(done) => {
          setIdentity(done);
          setName(done.name);
          touched.current = true;
          setAddress(`https://${done.identity.domain}`);
          setPhase("ask");
        }}
        onOpen={openBrain}
        onBack={() => setPhase("kind")}
      >
        {label}
      </Identity>
    );

  if (phase === "run" && started)
    return (
      <Flow
        {...common}
        // Folded, the window hands the Brain over: its page opens on the Map, the job in its tile.
        onFold={() => onClose(started.slug)}
        at={off + (ended && flow === "result" ? 2 : 1)}
        state={flow}
        question={flow === "result" ? say.ended : flow === "failed" ? say.failed : say.started}
        sub={
          flow === "result" && round
            ? say.learned(target?.name ?? "", round.new_claims, round.gaps_left)
            : `${started.word}, ${say.questions(started.questions)}.`
        }
        now={
          round && !ended
            ? { tone: flow === "waiting" ? "wait" : "live", line: words.state[round.state] }
            : round && flow === "failed"
              ? { tone: "failed", line: words.state[round.state] }
              : undefined
        }
        sum={[say.questions(started.questions), say.cap(capText)]}
        actions={(foldIt) => {
          foldNow.current = foldIt ?? null;
          return !ended ? (
            // While it runs the one way out is to fold it: the job goes on in its tile.
            foldIt ? (
              <Button kind="main" label={say.fold} icon="shrink" onPress={foldIt} />
            ) : null
          ) : flow === "result" ? (
            <>
              {report && <Button kind="main" label={say.report} onPress={() => leave("report")} />}
              <Button
                kind={report ? undefined : "main"}
                label={say.map}
                onPress={() => leave("map")}
              />
            </>
          ) : (
            <Button kind="main" label={onOpen ? say.open : say.done} onPress={openIt} />
          );
        }}
      >
        {label}
        {figures && <FlowFigures items={figures} />}
      </Flow>
    );

  const noteLeft = note.length >= NOTE_COUNT_FROM;
  return (
    <Flow
      {...common}
      at={off}
      state="step"
      question={say.ask}
      // A plan that cannot run is not drawn: while a round is open there is no start, so no plan and no figures.
      plan={running ? [] : plan}
      sum={
        noCap || running
          ? []
          : [
              say.questions(askedNow),
              say.cap(capText),
              ...(room === null ? [] : [say.room(usd(room))]),
            ]
      }
      actions={
        <>
          {pickJob && <Button label={say.back} icon="back" onPress={() => setPhase("job")} />}
          {!brain && !madeName && (
            <Button label={say.back} icon="back" onPress={() => setPhase("who")} />
          )}
          {plain && (
            <Button
              kind="main"
              label={busy ? words.starting : again ? words.again : words.start}
              loading={busy}
              onPress={() => form.current?.requestSubmit()}
            />
          )}
        </>
      }
    >
      {label}
      <form
        ref={form}
        onSubmit={submit}
        onKeyDown={enter}
        autoComplete="off"
        noValidate
        className="w-full border-t border-grey-2"
      >
        {target && asked !== undefined && <Rounds rounds={asked} />}
        {again && (
          <p className="border-b border-grey-2 px-pad py-3 text-grey-6">{words.againNote}</p>
        )}
        {running ? (
          <div className="grid gap-2 px-pad py-3">
            {refused !== null && <p role="alert">{refused}</p>}
            <p>
              {waitingRound ? words.waitsForYou : stuckOpen ? words.runningStuck : words.running}
            </p>
            {waitingRound && answerHref !== null && (
              <div>
                <Button kind="main" label={words.answer} href={answerHref} />
              </div>
            )}
          </div>
        ) : (
          <>
            {!target && (!identity || rename) && (
              <div className={field}>
                <label htmlFor={`${id}name`} className="lbl text-grey-6">
                  {words.name}
                </label>
                <input
                  ref={nameBox}
                  id={`${id}name`}
                  value={name}
                  maxLength={120}
                  spellCheck={false}
                  aria-invalid={wrong.name !== undefined}
                  aria-describedby={wrong.name === undefined ? undefined : `${id}nameline`}
                  className={`${input} text-head leading-[1.3] font-medium`}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (wrong.name) setWrong({ ...wrong, name: undefined });
                  }}
                />
                {wrong.name !== undefined && (
                  <p id={`${id}nameline`} role="alert">
                    {wrong.name}
                  </p>
                )}
              </div>
            )}

            {!identity && (
              <div className={field}>
                <label htmlFor={`${id}address`} className="lbl text-grey-6">
                  {words.address}
                </label>
                <input
                  ref={addressBox}
                  id={`${id}address`}
                  value={address}
                  maxLength={300}
                  inputMode="url"
                  spellCheck={false}
                  placeholder={words.addressHint}
                  aria-invalid={wrong.address !== undefined}
                  aria-describedby={wrong.address === undefined ? undefined : `${id}addressline`}
                  className={input}
                  onChange={(e) => {
                    touched.current = true;
                    setAddress(e.target.value);
                    if (wrong.address) setWrong({ ...wrong, address: undefined });
                  }}
                />
                {wrong.address !== undefined && (
                  <p id={`${id}addressline`} role="alert">
                    {wrong.address}
                  </p>
                )}
              </div>
            )}

            <fieldset className="border-b border-grey-2">
              {/* Floated, so the legend stands as the other fields' labels do, in the field's padding. */}
              <legend className="lbl float-left w-full px-pad pt-3 text-grey-6">
                {words.depth}
              </legend>
              <div className="clear-both grid grid-cols-3">
                {DEPTH_ORDER.map((d, i) => {
                  const full = !fits(d);
                  return (
                    <label
                      key={d}
                      className={`grid cursor-pointer content-start gap-1 border-y-2 border-transparent px-pad py-3 -outline-offset-2 outline-paper has-checked:border-b-paper has-checked:bg-grey-3 has-focus-visible:outline-2 has-disabled:cursor-default has-disabled:text-grey-5 ${i > 0 ? "border-l border-l-grey-2" : ""}`}
                    >
                      <input
                        type="radio"
                        name="depth"
                        value={d}
                        checked={depth === d}
                        disabled={full}
                        className="sr-only"
                        onChange={() => {
                          picked.current = true;
                          setDepth(d);
                          // Another depth lists other questions: what was unticked on one is not carried, unseen, to the next.
                          setUnticked(new Set());
                          if (d === "light") setDeck(false);
                        }}
                      />
                      <span className="font-medium">{DEPTHS[d].word}</span>
                      <span className="text-grey-6">{DEPTHS[d].gives}</span>
                      {full && <span className="text-grey-5">{words.noRoom}</span>}
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {/* The plan line (R3.2): one line, opened to untick questions. */}
            <div className={field}>
              {plans === undefined ? (
                <p className="text-grey-6">
                  {planRead.isError ? words.refused.other : words.planLoading}
                </p>
              ) : (
                <>
                  <span className="grid justify-start">
                    <Button
                      label={words.planLine(ticked.length, areas, capWord(capOf(depth)))}
                      icon="down"
                      expanded={planOpen}
                      onPress={() => setPlanOpen(!planOpen)}
                    />
                  </span>
                  <p className="num text-grey-6">
                    {words.perPass(
                      plans.depths[depth].passes,
                      usd(capOf(depth) / plans.depths[depth].passes),
                    )}
                  </p>
                  {planOpen && (
                    <ul aria-label={words.questionsHead} className="grid gap-1 pt-1">
                      {listed.map((q) => (
                        <li key={q.key}>
                          <span className="flex items-baseline gap-2">
                            <Button
                              kind="icon"
                              size="S"
                              icon={unticked.has(q.key) ? "plus" : "check"}
                              label={q.text}
                              pressed={!unticked.has(q.key)}
                              onPress={() => {
                                const next = new Set(unticked);
                                if (next.has(q.key)) next.delete(q.key);
                                else next.add(q.key);
                                setUnticked(next);
                                setRefused(null);
                              }}
                            />
                            <span className="num w-8 flex-none text-grey-5">
                              {q.key.startsWith("gap-") ? "" : q.key}
                            </span>
                            <span
                              className={`min-w-0 flex-1 ${unticked.has(q.key) ? "text-grey-5" : ""}`}
                            >
                              {q.text}
                            </span>
                            <span className="flex-none text-grey-5">{q.area_name}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>

            <div className={field}>
              <label htmlFor={`${id}note`} className="lbl text-grey-6">
                {words.note}
              </label>
              <textarea
                id={`${id}note`}
                value={note}
                rows={4}
                maxLength={NOTE_MAX}
                placeholder={words.noteHint}
                className={`${input} resize-none`}
                onChange={(e) => setNote(e.target.value)}
              />
              {noteLeft && (
                <p className="num text-grey-6">
                  {note.length.toLocaleString("tr-TR")} / {NOTE_MAX.toLocaleString("tr-TR")}
                </p>
              )}
            </div>

            <div className={field}>
              <span id={`${id}rows`} className="lbl text-grey-6">
                {words.fields}
              </span>
              <CardRows rows={rows} lines={lines} onChange={setRows} />
            </div>

            <div className={`${field} grid-cols-[auto_1fr] items-center gap-x-3`}>
              {depth === "light" ? (
                <span className="col-span-2 text-grey-6">{words.deckNeeds}</span>
              ) : (
                <span className="flex items-center gap-2">
                  <Button
                    kind="icon"
                    size="S"
                    icon={deckOn ? "check" : "plus"}
                    label={words.deck}
                    pressed={deckOn}
                    onPress={() => {
                      picked.current = true;
                      setDeck(!deckOn);
                    }}
                  />
                  <span aria-hidden="true">{words.deck}</span>
                </span>
              )}
            </div>

            <div className="grid gap-3 p-pad">
              {noCap ? (
                <p>{words.noCap}</p>
              ) : nothingFits ? (
                <p>{words.refused.budget_reached}</p>
              ) : (
                refused !== null && <p role="alert">{refused}</p>
              )}
            </div>
          </>
        )}
      </form>
    </Flow>
  );
}

type OwnTeamLine = { key: string; name: string; starts: string[]; open_jobs: number };

/**
 * İş ver's first step: "Hangi iş başlasın?". The Brain's own teams that a screen can start something
 * for (a team with nothing to press is left out here; it still shows on the strip and in Ekipler), then,
 * for newworker's people only, our Araştırma inside the dashed edge (design page part 12). "Ne olacak"
 * draws the road of the starter under the pointer or the keyboard, else the first one's. Inside the
 * KeyboardProvider: it reads which verbs the screen behind can run.
 */
function JobPick({
  common,
  brain,
  teams,
  ours,
  research,
  onResearch,
  onLeave,
  children,
}: {
  common: Omit<Parameters<typeof Flow>[0], "at" | "state" | "question" | "sum" | "actions">;
  brain: string;
  teams: readonly OwnTeamLine[] | undefined;
  ours: boolean;
  research: PlanNode[];
  onResearch: () => void;
  onLeave: () => void;
  children: ReactNode;
}) {
  const keyboard = useKeyboard();
  const canAdd = useHandled("add");
  const can = (verb: string) => (verb === "add" ? canAdd : false);
  const own = (teams ?? [])
    .filter((t) => t.key !== "arastirma")
    .map((team) => ({
      team,
      starts: team.starts.flatMap((k) => {
        const start = OWN_STARTS[k];
        return start && can(start.verb) ? [start] : [];
      }),
    }))
    .filter((t) => t.starts.length > 0);
  const first = own[0]?.starts[0]?.verb ?? (ours ? "research" : null);
  const [pointed, setPointed] = useState<string | null>(null);
  const showing = pointed ?? first;
  const road = showing === "research" ? research : showing ? startRoad(showing, brain) : [];
  const point = (verb: string) => ({
    onPointerEnter: () => setPointed(verb),
    onFocus: () => setPointed(verb),
  });
  return (
    <Flow
      {...common}
      // No team is chosen yet: the head names none, and its sign is İş ver's own.
      glyph={ArrowRight}
      team={undefined}
      plan={road}
      at={0}
      state="step"
      question={say.which}
      sum={[]}
      actions={null}
    >
      {children}
      <ul aria-label="Ekipler" className="grid w-full gap-3">
        {own.map(({ team, starts }) => (
          <li key={team.key} className="grid gap-2 border border-grey-3 p-4">
            <p className="font-medium">{team.name}</p>
            {team.open_jobs > 0 && <p className="text-grey-6">{say.openJobs(team.open_jobs)}</p>}
            {starts.map((start) => (
              <span key={start.verb} {...point(start.verb)} className="grid">
                <Button
                  label={start.label}
                  icon="go"
                  onPress={() => {
                    onLeave();
                    keyboard.run(start.verb);
                  }}
                />
              </span>
            ))}
          </li>
        ))}
        {ours && (
          <li data-ours="" className="grid gap-2 border border-dashed border-grey-3 p-4">
            <p className="font-medium">{say.ourTeam}</p>
            <p className="text-grey-5">{say.ourLine}</p>
            <p className="text-grey-6">{say.jobLine}</p>
            <span {...point("research")} className="grid">
              <Button label={say.job} icon="go" onPress={onResearch} />
            </span>
          </li>
        )}
      </ul>
    </Flow>
  );
}

/**
 * The flow window for one research round. `brain` is null for a new company. `pickTeam` opens it on
 * the job to start (İş ver). Drawn only while it is open, so it opens empty each time.
 */
export function StartWindow({
  open,
  brain,
  pickTeam = false,
  onClose,
  onStarted,
  onOpen,
  startDepth,
}: {
  open: boolean;
  brain: Target;
  pickTeam?: boolean;
  /** `made` is the slug of a Brain this window made whose round did not start, or null. */
  onClose: (made: string | null) => void;
  onStarted: (done: Started) => void;
  /** "Beyni aç" once the round started; without it the button is "Tamam" and the window closes. */
  onOpen?: (slug: string) => void;
  /** The depth the window opens on (Bugün's Önerilen); without it Standart, or the newest round's. */
  startDepth?: Depth;
}) {
  if (!open) return null;
  return (
    <Window
      brain={brain}
      pickTeam={pickTeam}
      onClose={onClose}
      onStarted={onStarted}
      onOpen={onOpen}
      startDepth={startDepth}
    />
  );
}

/** "Yeni Beyin" on Beyinler, the one door (R3.3): kind, "Bu mu?", plan line, Başlat. `startOpen` is /brains?yeni=1 or ?arastir=1. */
export function NewResearch({ startOpen = false }: { startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [said, setSaid] = useState("");
  const navigate = useNavigate();
  useEffect(() => {
    if (startOpen) setOpen(true);
  }, [startOpen]);
  useEffect(() => {
    const again = () => setOpen(true);
    window.addEventListener(NEW_BRAIN_EVENT, again);
    return () => window.removeEventListener(NEW_BRAIN_EVENT, again);
  }, []);
  const close = (made: string | null) => {
    setOpen(false);
    // Opened by the address, the window's own address is replaced, so Back does not open it again.
    if (made !== null)
      void navigate({ to: "/brains/$slug", params: { slug: made }, replace: startOpen });
    else if (startOpen) void navigate({ to: "/brains", search: {}, replace: true });
  };
  return (
    <>
      <Button kind="main" label={words.openNew} onPress={() => setOpen(true)} />
      <span className="sr-only">
        <Note live>{said}</Note>
      </span>
      <StartWindow
        open={open}
        brain={null}
        onClose={close}
        // Said here, where it was pressed: the window stays on the started job, so the note is heard
        // before "Beyni aç". The Brain's page does not say it again.
        onStarted={(done) => setSaid(words.started(done.word, done.questions))}
        onOpen={(slug) => {
          setOpen(false);
          void navigate({ to: "/brains/$slug", params: { slug }, replace: startOpen });
        }}
      />
    </>
  );
}

/** "Araştır" on a company Brain's page, and İş ver (the key `b`), which opens on the job to start. */
export function BrainResearch({ brain }: { brain: { slug: string; name: string } }) {
  const [open, setOpen] = useState<"job" | "ask" | null>(null);
  const [said, setSaid] = useState("");
  const navigate = useNavigate();
  // While the window is open, the key does nothing: it would wipe what is typed or sent.
  useVerb("send-agent", () => setOpen((now) => now ?? "job"));
  // "Yeni araştırma turu" on the company card opens the same window as "Araştır".
  useVerb("research", () => setOpen((now) => now ?? "ask"));
  // Asked again every 10 s only while the newest round is open; this component lives on the Brain's page.
  // A failed read stops it (a reconnect asks again), so an error never asks every 10 s.
  const rounds = useQuery({
    ...roundsQuery(brain.slug),
    refetchInterval: (q) =>
      q.state.status !== "error" && q.state.data?.rounds.some(notEnded) ? 10_000 : false,
  }).data?.rounds;
  // Yellow means alive: the sign shows a round that works now. A stuck round gets the risk mark; a
  // round only waiting its turn gets no sign.
  const jobs = useJobs();
  const now = Date.now();
  const stuck = rounds?.some((r) => roundStuck(r, jobs, now)) ?? false;
  // A running round whose job waits for a person (a cap stopped a step) stands still: no live square.
  const alive =
    !stuck &&
    (rounds?.some(
      (r) => r.state === "running" && jobs?.find((j) => j.id === r.task_id)?.state !== "person",
    ) ??
      false);
  return (
    <>
      <button type="button" className={button()} onClick={() => setOpen("ask")}>
        {words.openBrain}
        {stuck && (
          <i aria-hidden="true" data-risk="" className="ml-2 block size-[9px] flex-none bg-risk" />
        )}
        {alive && <Alive className="live-blink ml-2" />}
      </button>
      <span className="sr-only">
        <Note live>{said}</Note>
      </span>
      <StartWindow
        // A new key for each way in: the window opens empty, on its own first step.
        key={open ?? "shut"}
        open={open !== null}
        brain={brain}
        pickTeam={open === "job"}
        onClose={(made) => {
          setOpen(null);
          // Folded after Başlat: the Brain's Map, the round in its job tile (R3.3).
          if (made !== null) void navigate({ to: "/brains/$slug", params: { slug: made } });
        }}
        onStarted={(done) => setSaid(words.started(done.word, done.questions))}
      />
    </>
  );
}
