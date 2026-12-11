// The quick card of a pressed dot (W4.3, part 12 point 1): a small card beside the dot, about
// 320 wide, with what the dot is and what it is tied to, and "Ayrıntı" for the full sheet on the
// right. A fact's card has one main action: Düzelt, or "Çelişkiyi çöz" while an open clash points
// at it. On a fact the reader wrote (live, not yet confirmed) Onayla stands too: it opens the sheet at
// "Bu onay ne değiştirir" and never lands from the card (his ruling of 10 Dec, 11:36 PM).

import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "../api/client.js";
import { claimQuery, queueQuery } from "../api/queries.js";
import { CompanyWindow } from "../frame/CompanyWindow.js";
import { openConfirming, openFixing } from "../sheets/intent.js";
import { usePanel } from "../shell/panel.js";
import { Button } from "../ui/parts/Button.js";
import { TRUST_WORD } from "../ui/wordlist.js";
import { NeedsMark } from "../waiting/Item.js";
import { AREA_BG, AREA_BORDER, pick } from "./colours.js";
import type { Placed } from "./place.js";
import { restWord } from "./summarise.js";
import type { MapReply, MapView } from "./types.js";

type ThingSheet = Awaited<ReturnType<typeof api.thing>>;

const fmt = (n: number) => n.toLocaleString("tr-TR");

/** One fact as the sheet's list gives it. */
export type FactRef = { id: string; kind: string; short: string; trust: keyof typeof TRUST_WORD };

/**
 * The lead as whole sentences that fit the card's two lines (about 110 letters), so a cut never
 * falls just after a full stop. A first sentence longer than that is left to the two-line clamp.
 */
export function wholeSentences(lead: string, room = 110): string {
  // A sentence ends at a stop before a space and a capital: "18.000" is one number.
  const sentences = lead.trim().split(/(?<=[.!?])\s+(?=\p{Lu})/u);
  let out = "";
  for (const s of sentences) {
    const next = out === "" ? s : `${out} ${s}`;
    if (out !== "" && next.length > room) break;
    out = next;
  }
  return out;
}

/** What a topic's card and its dots need: its facts in the sheet's order, its ties, its lead. */
export type TopicFacts = {
  claims: FactRef[];
  ties: { relation: string; other: { id: string; name: string } }[];
  lead: string | null;
  /** Its open questions: what is not known yet about it. */
  open: number;
};

/** A topic's card and dots, from its sheet's first page (`GET things/:id`, the sheet's own cache). */
export function topicFacts(sheet: ThingSheet, more: readonly FactRef[] = []): TopicFacts {
  return {
    claims: [...sheet.claims, ...more],
    ties: sheet.ties.map((t) => ({ relation: t.relation, other: t.other })),
    lead: sheet.report?.body.lead.text ?? null,
    open: sheet.open_questions.length,
  };
}

/**
 * The rest of a topic's facts after the sheet's first page (`GET things/:id/claims`), read only
 * when a pressed small dot lies past the first page: page by page until `need` more are read.
 */
export function moreFactsQuery(slug: string, id: string, after: string, need: number) {
  return {
    queryKey: ["brains", slug, "thing", id, "map-more", after, need] as const,
    queryFn: async (): Promise<FactRef[]> => {
      const out: FactRef[] = [];
      let next: string | null = after;
      while (next && out.length < need) {
        const page = await api.thingClaims(slug, id, next);
        out.push(...page.claims);
        next = page.next ?? null;
      }
      return out;
    },
    staleTime: 60_000,
  };
}

type Props = {
  map: MapReply;
  placed: Placed;
  dot: number;
  /** The fact this dot stands for, once its topic's facts are read. */
  fact: FactRef | undefined;
  /** The selected topic's facts, once read. */
  topic: TopicFacts | undefined;
  onSelect(dot: number): void;
  onClose(): void;
  onSheet(): void;
  onArea(area: number): void;
  /** Biz or Onlar: the company card opened from the middle shows what this view may show. */
  view: MapView;
  /** Every topic, listed or only counted as an area's rest: the Map head's own number. */
  topics: number;
};

export function QuickCard({
  map,
  placed,
  dot,
  fact,
  topic,
  onSelect,
  onClose,
  onSheet,
  onArea,
  view,
  topics,
}: Props) {
  const panel = usePanel();
  const [company, setCompany] = useState(false);
  const slug = map.brain.slug;
  const areaIndex = placed.dots.area[dot] ?? -1;
  const area = placed.areas[areaIndex];
  const holeIndex = placed.dots.hole[dot] ?? -1;
  const hole = holeIndex >= 0 ? placed.holes[holeIndex] : undefined;
  const ti = placed.dots.thing[dot] ?? -1;
  const thing = ti >= 0 ? placed.things[ti] : undefined;
  const rest = thing && thing.rest > 0 ? thing : undefined;

  // Up to three linked topics, from the Map's own lines (the same as Gruplar shows). The head's
  // count, the list and the lit lines are one number: each linked topic once (part 13).
  const allTied =
    thing && !rest
      ? placed.ties
          .filter((t) => t.a === ti || t.b === ti)
          .map((t) => ({ other: placed.things[t.a === ti ? t.b : t.a], n: t.n }))
          .filter((x): x is { other: Placed["things"][number]; n: number } => x.other !== undefined)
          .sort((x, y) => y.n - x.n || y.other.claims - x.other.claims)
      : [];
  const tied = allTied.slice(0, 3);
  const moreTied = allTied.length - tied.length;

  const openThing = () => {
    if (!thing) return;
    panel.open("thing", { slug, id: thing.id, name: thing.name });
    onSheet();
  };

  const ties = tied.length > 0 && (
    <ul aria-label="Bağlı olduğu" className="mt-1">
      {tied.map(({ other }) => (
        <li key={other.id} className="flex items-center gap-2">
          <i
            aria-hidden="true"
            className={`size-2 flex-none ${pick(AREA_BG, placed.areas[other.area]?.colour ?? 1)}`}
          />
          <Button
            kind="quiet"
            size="S"
            label={other.name}
            onPress={() => onSelect(other.dot)}
            className="min-w-0 flex-1 justify-start border-transparent px-1"
          />
        </li>
      ))}
      {moreTied > 0 && <li className="mt-1 text-grey-5">ve {fmt(moreTied)} konu daha</li>}
    </ul>
  );

  let kind = "";
  let title = "";
  let body: React.ReactNode = null;
  let foot: React.ReactNode = null;

  if (dot === 0) {
    kind = "Beyin";
    title = map.brain.name;
    body = (
      <p className="text-name text-grey-6">
        <b className="num font-medium text-paper">{fmt(placed.areas.length)}</b> grup,{" "}
        <b className="num font-medium text-paper">{fmt(topics)}</b> konu.
      </p>
    );
    // The mark in the middle is the company itself: its card is one press away, as in the band.
    if (map.brain.kind === "company")
      foot = <Button kind="quiet" size="S" label="Şirket kartı" onPress={() => setCompany(true)} />;
  } else if (rest) {
    kind = area?.name ?? "";
    title = rest.name;
    body = (
      <p className="text-name text-grey-6">
        Bu alanda <b className="num font-medium text-paper">{fmt(rest.rest)}</b>{" "}
        {restWord(rest.name)} daha var, toplam{" "}
        <b className="num font-medium text-paper">{fmt(rest.claims)}</b> bilgi.
      </p>
    );
    foot = <Button kind="quiet" size="S" label="Alanı göster" onPress={() => onArea(areaIndex)} />;
  } else if (hole?.answer) {
    // R4.3: a question a fact answers: its mark is solid, and a tap opens that fact with its quote and page.
    return (
      <FactCard
        slug={slug}
        fact={{
          id: hole.answer.claim_id,
          kind: hole.answer.kind,
          short: hole.label,
          trust: hole.answer.trust as FactRef["trust"],
        }}
        topicName={thing?.name ?? area?.name ?? ""}
        areaColour={area?.colour ?? 1}
        onClose={onClose}
        onSheet={onSheet}
        topicLine={thing ? <TopicLine placed={placed} thing={ti} onSelect={onSelect} /> : null}
        ties={ties}
      />
    );
  } else if (hole) {
    kind = `Bilinmiyor · ${area?.name ?? ""}`;
    title = hole.label;
    body = (
      <>
        <p className="text-name text-grey-6">Bu soru henüz cevapsız.</p>
        {thing && (
          <div className="mt-2">
            <TopicLine placed={placed} thing={ti} onSelect={onSelect} />
          </div>
        )}
      </>
    );
    // "Ben söyleyeyim" needs a write that does not exist yet, and the topic's sheet says no more
    // about one question than this card does: no footer. The topic line still leads to the topic.
  } else if (fact && thing) {
    return (
      <FactCard
        slug={slug}
        fact={fact}
        topicName={thing.name}
        areaColour={area?.colour ?? 1}
        onClose={onClose}
        onSheet={onSheet}
        topicLine={<TopicLine placed={placed} thing={ti} onSelect={onSelect} />}
        ties={ties}
      />
    );
  } else if (thing) {
    // A topic, or a small dot of a topic whose facts are still being read: the topic's card.
    kind = `${thing.listed ? "Listeden" : "Konu"} · ${area?.name ?? ""}`;
    title = thing.name;
    body = (
      <>
        <p className="flex gap-4 text-name text-grey-6">
          <span>
            {/* R4.3: a listed thing's rows are not facts. */}
            <b className="num font-medium text-paper">{fmt(thing.claims)}</b>{" "}
            {thing.listed ? "satır" : "bilgi"}
          </span>
          <span>
            <b className="num font-medium text-paper">{fmt(thing.ties)}</b> bağ
          </span>
          {/* R4.3: people are a count, never a name. */}
          {thing.people !== null && (
            <span>
              <b className="num font-medium text-paper">{fmt(thing.people)}</b> çalışan
            </span>
          )}
          {/* The holes on the drawing are dealt out, not counted (4b): the count is the sheet's open questions. */}
          {topic && (
            <span>
              <b className="num font-medium text-paper">{fmt(topic.open)}</b> açık soru
            </span>
          )}
        </p>
        {topic?.lead && (
          <p className="mt-2 line-clamp-2 text-name text-grey-6">{wholeSentences(topic.lead)}</p>
        )}
        <h3 className="lbl mt-3 text-grey-5">Bağlı olduğu</h3>
        {ties || <p className="mt-1 text-grey-5">Bağı yok</p>}
      </>
    );
    foot = <Button kind="quiet" size="S" label="Ayrıntı" onPress={openThing} />;
  }

  return (
    <>
      <Shell title={title} kind={kind} colour={area?.colour} onClose={onClose} foot={foot}>
        {body}
      </Shell>
      {company && (
        <CompanyWindow
          slug={slug}
          name={map.brain.name}
          view={view}
          open
          onOpenChange={setCompany}
        />
      )}
    </>
  );
}

/** The frame of every quick card: a square, the name, the kind under it, Kapat; the body; the foot. */
function Shell({
  title,
  kind,
  colour,
  onClose,
  foot,
  children,
}: {
  title: string;
  kind: string;
  colour: number | undefined;
  onClose(): void;
  foot?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="pointer-events-auto flex max-h-full w-[320px] flex-col border border-grey-3 bg-grey-1 opacity-[.999]"
    >
      <header className="flex items-start gap-2.5 border-b border-grey-2 py-3 pr-2 pl-3.5">
        <i
          aria-hidden="true"
          className={`mt-1.5 size-2.5 flex-none ${colour ? pick(AREA_BG, colour) : "bg-paper"}`}
        />
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-3 text-head font-medium">{title}</h2>
          {kind && <p className="text-num text-grey-5">{kind}</p>}
        </div>
        <Button kind="icon" size="S" icon="close" label="Kapat" keys="Esc" onPress={onClose} />
      </header>
      {children && <div className="min-h-0 overflow-auto px-3.5 py-3">{children}</div>}
      {foot && <footer className="flex gap-1 border-t border-grey-2 px-2 py-1.5">{foot}</footer>}
    </section>
  );
}

/** The fact's topic, one line: a press goes to the topic. */
function TopicLine({
  placed,
  thing,
  onSelect,
}: {
  placed: Placed;
  thing: number;
  onSelect(dot: number): void;
}) {
  const t = placed.things[thing];
  if (!t) return null;
  return (
    <p className="flex items-center gap-2 text-name">
      <i
        aria-hidden="true"
        className={`size-2 flex-none border ${pick(AREA_BORDER, placed.areas[t.area]?.colour ?? 1)}`}
      />
      <span className="text-grey-5">Konu</span>
      <Button
        kind="quiet"
        size="S"
        label={t.name}
        onPress={() => onSelect(t.dot)}
        className="min-w-0 flex-1 justify-start border-transparent px-1"
      />
    </p>
  );
}

/** A fact's card: its sentence, "Bilgi · topic · trust", its source, its ties, one action, Ayrıntı. */
function FactCard({
  slug,
  fact,
  topicName,
  areaColour,
  onClose,
  onSheet,
  topicLine,
  ties,
}: {
  slug: string;
  fact: FactRef;
  topicName: string;
  areaColour: number;
  onClose(): void;
  onSheet(): void;
  topicLine: React.ReactNode;
  ties: React.ReactNode;
}) {
  const panel = usePanel();
  const navigate = useNavigate();
  const sheet = useQuery(claimQuery(slug, fact.id)).data?.claim;
  // An open clash that points at this fact, from the Brain's waiting list (GET /api/queue).
  const clashes = useQuery(queueQuery({ brain: slug, kind: "clash", limit: 50 })).data;
  const clash = clashes?.items.find(
    (i) =>
      (i.points_at?.type === "claim" && i.points_at.id === fact.id) ||
      (i.other_claim_ids ?? []).includes(fact.id),
  );
  // One's own fact is confirmed only after the sheet shows what it changes.
  const ownToConfirm =
    clash === undefined &&
    sheet?.mine === true &&
    sheet.state === "live" &&
    sheet.trust !== "confirmed";
  const openSheet = () => {
    panel.open("fact", { slug, id: fact.id });
    onSheet();
  };
  return (
    <Shell
      title={sheet?.body ?? fact.short}
      kind={`Bilgi · ${topicName} · ${TRUST_WORD[fact.trust]}`}
      colour={areaColour}
      onClose={onClose}
      foot={
        <>
          {clash ? (
            <Button
              kind="main"
              size="S"
              label="Çelişkiyi çöz"
              onPress={() =>
                void navigate({
                  to: "/today",
                  search: { beyin: slug, is: clash.group_id ?? clash.id } as never,
                })
              }
            />
          ) : (
            <>
              {ownToConfirm && (
                <Button
                  kind="main"
                  size="S"
                  label="Onayla"
                  onPress={() => {
                    openConfirming(panel, slug, fact.id);
                    onSheet();
                  }}
                />
              )}
              {/* The fix itself is done in place in the sheet (Düzelt there). */}
              <Button
                kind="quiet"
                size="S"
                label="Düzelt"
                onPress={() => {
                  openFixing(panel, slug, fact.id);
                  onSheet();
                }}
              />
            </>
          )}
          <Button kind="quiet" size="S" label="Ayrıntı" onPress={openSheet} />
        </>
      }
    >
      {/* R4.3 (design step 5): a found fact shows its quote and its page. Text read from a page is shown as text. */}
      {sheet?.quote && (
        <p className="mb-2 line-clamp-3 border-l-2 border-l-grey-4 pl-2 text-name text-grey-6">
          “{sheet.quote}”
        </p>
      )}
      {sheet?.source && (
        <p className="truncate text-num text-grey-5" title={sheet.source.title}>
          Kaynak: {sheet.source.title}
          {sheet.passage?.page ? ` · ${sheet.passage.page}. sayfa` : ""}
        </p>
      )}
      <div className="mt-2">{topicLine}</div>
      {clash && (
        <p className="mt-2 flex items-center gap-2 text-name text-paper">
          {/* A clash waits for a person: Bekleyen's one yellow square says so. */}
          <NeedsMark />
          Çelişkide: başka bir bilgiyle uyuşmuyor.
        </p>
      )}
      <h3 className="lbl mt-3 text-grey-5">Konunun bağları</h3>
      {ties || <p className="mt-1 text-grey-5">Bağı yok</p>}
    </Shell>
  );
}
