// The windows of ours that are not about a stage's plan: a private note, a measure's value, the first day's note, and who
// opens which system. A note is there at once and never published. The others write a draft.

import type { HubOursMeasure } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { Menu } from "../../ui/parts/Menu.js";
import { homeQuery, peopleQuery } from "../api.js";
import { dayMonth } from "../dates.js";
import { Named, nameOf } from "../People.js";
import { ProductName } from "../ProductName.js";
import type { Inside } from "../Windows.js";
import { Part, Quiet, useFrame } from "../windows/bits.js";
import { Foot } from "../windows/MeetingWindow.js";
import { W } from "../words.js";
import { homeMarks, useDrafts, useOursAct } from "./api.js";
import { dayFrom, written } from "./days.js";
import { changesOf, homeOver } from "./drafts.js";
import { numberFrom } from "./Edit.js";
import { Body, FOOT, InFoot, useDone, Wrong } from "./inside.js";
import { O } from "./words.js";

/** The foot of a form: what went wrong, giving up, and saving. */
function Save({
  act,
  label = O.save,
  closed,
  onPress,
}: {
  act: { error: unknown; isPending: boolean };
  label?: string;
  closed: boolean;
  onPress: () => void;
}) {
  const done = useDone();
  return (
    <InFoot>
      <Foot sum={<Wrong error={act.error} />}>
        <Button label={W.giveUp} onPress={done} />
        <Button {...{ kind: "main", label, closed, loading: act.isPending, onPress }} />
      </Foot>
    </InFoot>
  );
}

/** A word and beside it what was chosen, in a menu. */
const Choice = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-4">
    <span className="text-grey-5">{label}</span>
    {children}
  </div>
);

// ---------- a private note ----------

/** `about`: null, a stage ("asama-8"), a person ("kisi-<id>"), or a note that is written again (its id). */
function NoteWindow({ about }: { about: string | null }) {
  const done = useDone();
  const act = useOursAct("add_note");
  const people = useQuery(peopleQuery).data;
  const marks = homeMarks(useQuery(homeQuery).data ?? {});
  const old = marks?.notes.find((one) => one.id === about);
  const stage = /^asama-(\d+)$/.exec(about ?? "")?.[1];
  const [text, setText] = useState(old?.text ?? "");
  const [person, setPerson] = useState(old?.person ?? /^kisi-(.+)$/.exec(about ?? "")?.[1] ?? null);
  const at = {
    ...(stage ? { stage: Number(stage) } : {}),
    ...(old?.stage ? { stage: old.stage } : {}),
    ...(old?.meeting ? { meeting: old.meeting } : {}),
    ...(old?.request ? { request: old.request } : {}),
  };
  const ofPerson = Object.keys(at).length === 0;
  const theirs = people?.theirs ?? [];
  const chosen = theirs.find((one) => one.id === person);
  const send = () => {
    if (!text.trim()) return;
    act.mutate(
      {
        ...at,
        ...(ofPerson && person ? { person } : {}),
        ...(old ? { corrects: old.id } : {}),
        text: text.trim(),
      },
      { taken: done },
    );
  };
  return (
    <Body>
      <Field
        {...{ kind: "many", label: O.note, value: text, max: 5000, keepOnEsc: true }}
        onChange={setText}
        onSend={send}
      />
      {ofPerson && (
        <Choice label={O.about}>
          <Menu
            label={chosen ? nameOf(chosen) : O.everyone}
            items={[
              { label: O.everyone, current: !chosen, onPick: () => setPerson(null) },
              ...theirs.map((one) => ({
                label: nameOf(one),
                current: one.id === person,
                onPick: () => setPerson(one.id),
              })),
            ]}
          />
        </Choice>
      )}
      <Save act={act} closed={!text.trim()} onPress={send} />
    </Body>
  );
}

// ---------- a measure's value ----------

function ValueWindow() {
  const measures = homeMarks(useQuery(homeQuery).data ?? {})?.measures ?? [];
  const [first] = measures;
  return first ? <Value measures={measures} first={first} /> : null;
}
function Value({ measures, first }: { measures: HubOursMeasure[]; first: HubOursMeasure }) {
  const { today } = useFrame();
  const done = useDone();
  const act = useOursAct("edit");
  const [id, setId] = useState(first.id);
  const [text, setText] = useState("");
  const [said, setSaid] = useState(written(today, today));
  const at = measures.find((one) => one.id === id) ?? first;
  const value = numberFrom(text);
  // A value is of a day that has been.
  const found = dayFrom(said, today);
  const day = found && found > today ? `${Number(found.slice(0, 4)) - 1}${found.slice(4)}` : found;
  const send = () => {
    if (value === null || day === null) return;
    act.mutate(
      { object: "measure_value", change: { measure_id: at.id, day, value } },
      { taken: done },
    );
  };
  return (
    <Body>
      <div className="grid gap-1">
        <Choice label={O.measure}>
          <Menu
            label={at.name}
            items={measures.map((one) => ({
              label: one.name,
              current: one.id === at.id,
              onPick: () => setId(one.id),
            }))}
          />
        </Choice>
        <p className="text-grey-6">
          {at.last
            ? O.lastValue(`${W.number(at.last.value)} ${at.unit}`, dayMonth(at.last.day))
            : O.noValue}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field
          label={`${O.value}, ${at.unit}`}
          value={text}
          onChange={setText}
          onSend={send}
          keepOnEsc
          check={(now) => (now.trim() && numberFrom(now) === null ? O.badNumber : null)}
        />
        <Field
          label={O.day}
          value={said}
          onChange={setSaid}
          onSend={send}
          keepOnEsc
          check={(now) => (dayFrom(now, today) ? null : O.badDay)}
        />
      </div>
      <Save act={act} closed={value === null || day === null} onPress={send} />
    </Body>
  );
}

// ---------- the first day's note ----------

function LetterWindow() {
  const done = useDone();
  const act = useOursAct("edit");
  const letter = useQuery({ ...homeQuery, select: homeOver }).data?.letter;
  const [text, setText] = useState(letter?.text ?? "");
  const send = () => {
    if (text.trim())
      act.mutate({ object: "letter", change: { text: text.trim() } }, { taken: done });
  };
  return (
    <Body>
      <Field
        {...{ kind: "many", label: O.letter, value: text, max: 1000, keepOnEsc: true }}
        onChange={setText}
        onSend={send}
      />
      <Save act={act} closed={!text.trim()} onPress={send} />
    </Body>
  );
}

// ---------- who opens which system ----------

function AccessWindow() {
  const { today } = useFrame();
  const { data: people } = useQuery(peopleQuery);
  const { data: home } = useQuery(homeQuery);
  const drafts = changesOf(useDrafts(), "system_access");
  const act = useOursAct("edit");
  const back = useOursAct("take_back");
  const [who, setWho] = useState<{ our_person: string } | { product_id: string } | null>(null);
  const [system, setSystem] = useState("");
  const [may, setMay] = useState("");
  if (!people || !home) return null;
  const products = home.products;
  const nameNow =
    who === null
      ? O.pickWho
      : "our_person" in who
        ? nameOf(
            people.ours.find((one) => one.id === who.our_person) ??
              ({ ...people.ours[0], name: null } as never),
          )
        : products.find((one) => one.id === who.product_id)?.product;
  const ready = who !== null && system.trim() !== "" && may.trim() !== "";
  const send = () => {
    if (!ready || who === null) return;
    act.mutate(
      {
        object: "system_access",
        change: { ...who, system: system.trim(), may: may.trim(), since: today },
      },
      {
        read: () => {
          setWho(null);
          setSystem("");
          setMay("");
        },
      },
    );
  };
  const made = drafts.filter((one) => one.object_id === null);
  const open = people.access.filter((one) => one.until === null);
  return (
    <Body>
      {open.length + made.length === 0 && <Quiet>{O.noAccess}</Quiet>}
      <ul className="divide-y divide-grey-2">
        {open.map((one) => {
          const ending = drafts.find((draft) => draft.object_id === one.id);
          return (
            <AccessRow
              key={one.id}
              system={one.system}
              line={`${one.right}, ${ending?.change.until ? O.ends(dayMonth(ending.change.until)) : O.since(dayMonth(one.since))}`}
              who={
                one.person ? (
                  <Named person={one.person} />
                ) : (
                  one.product && <ProductName product={one.product.product} />
                )
              }
              fresh={ending !== undefined}
              action={
                ending ? (
                  <Button label={O.undo} onPress={() => back.mutate({ drafts: [ending.id] })} />
                ) : (
                  <Button
                    label={O.endAccess}
                    onPress={() =>
                      act.mutate({ object: "system_access", id: one.id, change: { until: today } })
                    }
                  />
                )
              }
            />
          );
        })}
        {made.map((one) => {
          const product = products.find((p) => p.id === one.change.product_id);
          return (
            <AccessRow
              key={one.id}
              system={one.change.system ?? ""}
              line={`${one.change.may}, ${O.since(dayMonth(one.change.since ?? today))}`}
              who={
                one.person ? (
                  <Named person={one.person} />
                ) : (
                  product && <ProductName product={product.product} />
                )
              }
              fresh
              action={<Button label={O.remove} onPress={() => back.mutate({ drafts: [one.id] })} />}
            />
          );
        })}
      </ul>
      <Part name={O.addAccess}>
        <Choice label={O.whoOpens}>
          <Menu
            label={nameNow ?? O.pickWho}
            items={[
              ...people.ours.map((one) => ({
                label: nameOf(one),
                onPick: () => setWho({ our_person: one.id }),
              })),
              ...products.map((one, i) => ({
                label: one.product,
                divider: i === 0,
                onPick: () => setWho({ product_id: one.id }),
              })),
            ]}
          />
        </Choice>
        <div className="grid grid-cols-2 gap-4">
          <Field label={O.system} value={system} onChange={setSystem} max={120} keepOnEsc />
          <Field label={O.may} value={may} onChange={setMay} onSend={send} max={200} keepOnEsc />
        </div>
      </Part>
      <Save
        act={{ error: act.error ?? back.error, isPending: act.isPending }}
        label={O.addAccess}
        closed={!ready}
        onPress={send}
      />
    </Body>
  );
}

function AccessRow({
  system,
  line,
  who,
  fresh,
  action,
}: {
  system: string;
  line: string;
  who: ReactNode;
  /** Not published yet. */
  fresh: boolean;
  action: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <span className="grid min-w-0 flex-1">
        <span className="font-medium">{system}</span>
        <span className="text-grey-5">
          {line}
          {fresh && `, ${O.unpublished}`}
        </span>
      </span>
      <span className="min-w-0">{who}</span>
      {action}
    </li>
  );
}

const SMALL = { w: 480, h: "auto" } as const;
const MEDIUM = { w: 680, h: "auto" } as const;
export function useOtherWindow(name: string | null, about: string | null): Inside | null {
  // Each opens with what it is about in it, so it waits for the main page's answer.
  const ready = useQuery({ ...homeQuery, enabled: name !== null }).data !== undefined;
  const base = { sub: undefined, foot: FOOT, now: ready ? "form" : "reading", size: SMALL };
  const small = { ...base, focus: "field" as const };
  const body = (one: ReactNode) => (ready ? one : null);
  if (name === "not")
    return {
      ...{ ...small, title: about && /^[0-9a-f]{8}-/.test(about) ? O.editNote : O.addNote },
      body: body(<NoteWindow key={about} about={about} />),
    };
  if (name === "deger") return { ...small, title: O.writeValue, body: body(<ValueWindow />) };
  if (name === "mektup") return { ...small, title: O.letter, body: body(<LetterWindow />) };
  if (name === "erisim")
    return {
      ...{ ...base, size: MEDIUM, focus: "window", title: O.access },
      body: body(<AccessWindow />),
    };
  return null;
}
