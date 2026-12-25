// What is not published: the quiet bar at the foot of every page of the customer, the window with each change as it was and
// as it will be, and what is said once it is out.

import type { HubOursAsked, HubOursChange, HubOursChanges } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { Button } from "../../ui/parts/Button.js";
import { dayMonth } from "../dates.js";
import { useHubNav } from "../nav.js";
import { Face, nameOf } from "../People.js";
import { ProductName } from "../ProductName.js";
import type { Inside } from "../Windows.js";
import { WinLink } from "../WinLink.js";
import { Foot } from "../windows/MeetingWindow.js";
import { changesQuery, sayOurs, useOursAct } from "./api.js";
import { again, type ChangeLine, clashesIn, countOf, linesOf } from "./changes.js";
import { Body, FOOT, InFoot, useDone, Wrong } from "./inside.js";
import { O } from "./words.js";

type Out = { count: number; asked: HubOursAsked[]; questions: boolean };
/** What the last press put out, for the window that says so. It goes with the page. */
const OUT = ["published"];

const LIST = { kind: "ours", name: "degisiklikler", about: null } as const;
const DONE = { kind: "ours", name: "yayinlandi", about: null } as const;

/** Puts all of it out. Where something changed meanwhile, the list opens and says what. */
function usePublish(found: HubOursChanges | undefined) {
  const nav = useHubNav();
  const queries = useQueryClient();
  const act = useOursAct("publish");
  const publish = () => {
    if (!found) return;
    const count = countOf(found);
    const questions = found.changes.some(
      (one) => one.object_id === null && ["approval", "stage_date"].includes(one.object),
    );
    act.mutate(
      { seen: found.seen },
      {
        taken: ({ published, asked }) => {
          if (published === 0) return nav.open(LIST, { instead: true });
          queries.setQueryData<Out>(OUT, { count, asked, questions });
          nav.open(DONE, { instead: true });
        },
      },
    );
  };
  return { act, publish };
}

export function Waiting() {
  const nav = useHubNav();
  const { data: found } = useQuery(changesQuery);
  const { act, publish } = usePublish(found);
  if (!found || found.changes.length === 0) return null;
  const clashes = clashesIn(found);
  const by = [...new Set(found.changes.flatMap((one) => (one.by ? [nameOf(one.by)] : [])))];
  return (
    <section
      aria-label={O.waiting}
      className="flex min-h-14 flex-none items-center gap-x-4 gap-y-2 border-t border-dashed border-grey-3 bg-grey-1 px-4.5 py-2 max-rail:flex-wrap max-rail:px-4"
    >
      <p className="min-w-0 flex-1 max-rail:basis-full" aria-live="polite">
        <span className="font-medium">{O.notOut(countOf(found))}</span>
        <span className="ml-4 text-grey-5 max-rail:ml-2">{by.join(", ")}</span>
        {act.error !== null && (
          <span role="alert" className="block text-(--nw-late-word)">
            {sayOurs(act.error)}
          </span>
        )}
      </p>
      <Button label={O.seeChanges} onPress={() => nav.open(LIST)} className="max-rail:flex-1" />
      {clashes > 0 ? (
        <Button kind="main" label={O.choose(clashes)} onPress={() => nav.open(LIST)} />
      ) : (
        <Button
          {...{ kind: "main", label: O.publish, loading: act.isPending, onPress: publish }}
          className="max-rail:flex-1"
        />
      )}
    </section>
  );
}

// ---------- the list ----------

function List({ found }: { found: HubOursChanges }) {
  const { act, publish } = usePublish(found);
  const clashes = clashesIn(found);
  if (found.changes.length === 0) return <Body>{O.allOut}</Body>;
  // What one of us has to choose stands first.
  const lines = [...found.changes].sort(
    (a, b) => Number(b.clash !== null) - Number(a.clash !== null),
  );
  return (
    <>
      <ul className="divide-y divide-grey-2 px-6 max-rail:px-4">
        {lines.map((one) => (
          <li key={one.id} className="py-4">
            <One change={one} people={found.people} />
          </li>
        ))}
      </ul>
      <InFoot>
        <Foot
          sum={
            act.error !== null ? (
              <Wrong error={act.error} />
            ) : clashes > 0 ? (
              O.choose(clashes)
            ) : (
              O.notOut(countOf(found))
            )
          }
        >
          <Button
            {...{ kind: "main", label: O.publish, closed: clashes > 0, loading: act.isPending }}
            onPress={publish}
          />
        </Foot>
      </InFoot>
    </>
  );
}

function One({ change, people }: { change: HubOursChange; people: HubOursChanges["people"] }) {
  const { clash, stage } = change;
  const name = change.name || O.draft[change.object];
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-x-3">
        {stage === null ? (
          <span className="font-medium">{name}</span>
        ) : (
          <WinLink
            to={{ kind: "stage", no: stage, step: null }}
            className="font-medium hov:underline"
          >
            {name}
          </WinLink>
        )}
        {change.within && <span className="text-grey-5">{change.within}</span>}
        {change.product && <ProductName product={change.product.product} />}
        <span className="ml-auto text-grey-5">{change.by && nameOf(change.by)}</span>
      </div>
      {(clash?.why === "closed" || clash?.why === "gone") && (
        <p className="text-(--nw-late-word)">{O.stuck[clash.why]}</p>
      )}
      {linesOf(change, people).map((line) => (
        <Line key={line.key ?? ""} change={change} line={line} />
      ))}
    </div>
  );
}

function Line({ change, line }: { change: HubOursChange; line: ChangeLine }) {
  const back = useOursAct("take_back");
  const edit = useOursAct("edit");
  const { key, label, before, after, now } = line;
  const take = () => back.mutate({ drafts: [change.id], ...(key !== null && { only: key }) });
  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 max-rail:grid-cols-[minmax(0,1fr)_auto]">
      <span className="py-1 text-grey-5 max-rail:col-span-2 max-rail:py-0">{label}</span>
      <span className="flex min-w-0 flex-wrap items-center gap-x-3 py-1 wrap-anywhere">
        {before !== null && (
          <>
            <s className="line-clamp-3 text-grey-5">
              <span className="sr-only">{O.before} </span>
              {before}
            </s>
            <ArrowRight aria-hidden="true" size={16} className="flex-none text-grey-4" />
          </>
        )}
        <span className="line-clamp-4">{after}</span>
      </span>
      {now === null ? (
        <Button label={O.undo} loading={back.isPending} onPress={take} />
      ) : (
        <fieldset
          aria-label={O.meanwhile}
          className="col-span-full grid gap-2 bg-(--nw-wait-soft) p-3 text-(--nw-wait-word)"
        >
          <span>{O.meanwhile}</span>
          <span className="flex flex-wrap gap-2">
            <Button
              {...{ label: O.keepNow(now), closed: edit.isPending, loading: back.isPending }}
              onPress={take}
            />
            <Button
              {...{ label: O.keepOurs(after), closed: back.isPending, loading: edit.isPending }}
              onPress={() => edit.mutate(again(change, key))}
            />
          </span>
        </fieldset>
      )}
      {(back.error ?? edit.error) !== null && (
        <span className="col-span-full">
          <Wrong error={back.error ?? edit.error} />
        </span>
      )}
    </div>
  );
}

// ---------- once it is out ----------

function Published({ out }: { out: Out }) {
  const done = useDone();
  return (
    <>
      <Body>
        <p>{O.isOut(out.count)}</p>
        {out.asked.length > 0 ? (
          <section aria-label={O.whoSees} className="grid gap-3">
            <h2 className="font-medium">{O.whoSees}</h2>
            <ul className="grid gap-4">
              {out.asked.map(({ person, things }) => (
                <li key={person.id} className="flex gap-3">
                  <Face person={person} quiet />
                  <span className="grid min-w-0">
                    <span className="font-medium">{nameOf(person)}</span>
                    {things.map((one) => (
                      <span key={`${one.kind}-${one.on.no}`} className="text-grey-5">
                        {one.on.name}, {O.asks[one.kind](dayMonth(one.day))}
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <p className="text-grey-5">{out.questions ? O.nobodySees : O.nothingAsked}</p>
        )}
      </Body>
      <InFoot>
        <Foot>
          <Button kind="main" label={O.close} onPress={done} />
        </Foot>
      </InFoot>
    </>
  );
}

const SMALL = { w: 480, h: "auto" } as const;
const WIDE = { w: 800, h: "auto" } as const;
export function useWaitingWindow(name: string | null): Inside | null {
  const { data: found } = useQuery({ ...changesQuery, enabled: name !== null });
  const { data: out } = useQuery<Out | null>({
    queryKey: OUT,
    queryFn: () => null,
    enabled: false,
  });
  const base = { sub: undefined, foot: FOOT, focus: "window" as const };
  if (name === "degisiklikler")
    return {
      ...{ ...base, size: WIDE, title: O.waiting, now: found ? `${countOf(found)}` : "reading" },
      body: found && <List found={found} />,
    };
  if (name === "yayinlandi" && out)
    return { ...base, size: SMALL, title: O.published, now: "done", body: <Published out={out} /> };
  return null;
}
