// Talepler: everything the customer asked us, the one that waits for them first. A row opens the talk in its window.

import type { HubRequestShort, HubRequests } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Button } from "../ui/parts/Button.js";
import { Page } from "../work/kit/Page.js";
import { Nothing, Panel } from "../work/kit/Panel.js";
import { type Tone, Word } from "../work/kit/Say.js";
import { type Column, Table } from "../work/kit/Table.js";
import { requestsQuery } from "./api.js";
import { between, dayMonth, placeInTime } from "./dates.js";
import { usePageTitle } from "./Frame.js";
import { useHubNav } from "./nav.js";
import { nameOf } from "./People.js";
import { isOurs } from "./place.js";
import { useWinHref } from "./WinLink.js";
import { Reading, useFrame } from "./windows/bits.js";
import { W } from "./words.js";

const TONE: Partial<Record<HubRequestShort["state"], Tone>> = {
  waits_for_you: "waits",
  done: "good",
};

/** How soon we answer, as it was agreed: "Sorun 1 saat, şikâyet 4,5 saat, istek 9 saat". */
const promise = ({ answer_minutes: m, working_hours: day }: HubRequests) =>
  W.answerWithin(
    [W.kindWithin.problem(m.problem), W.kindWithin.complaint(m.complaint), W.kindWithin.ask(m.ask)],
    between(day),
  );

export function Requests() {
  usePageTitle(W.tabs.requests);
  const nav = useHubNav();
  const query = useQuery(requestsQuery);
  const all = query.data?.requests ?? [];
  const open = all.filter((one) => one.state !== "done");
  const done = all.filter((one) => one.state === "done");
  return (
    <Page
      title={W.tabs.requests}
      facts={query.data && promise(query.data)}
      acts={
        <Button
          kind="main"
          label={W.newRequest}
          closed={isOurs()}
          onPress={() => nav.open({ kind: "newRequest" })}
        />
      }
    >
      {!query.data ? (
        <Reading query={query} blocks={["", ""]} />
      ) : (
        <>
          <Panel title={W.openRequests} count={open.length || undefined}>
            {open.length === 0 ? (
              <Nothing line={all.length === 0 ? W.noRequests : W.noOpenRequests} />
            ) : (
              <List name={W.openRequests} rows={open} />
            )}
          </Panel>
          {done.length > 0 && (
            <Panel title={W.doneRequests} count={done.length}>
              <List name={W.doneRequests} rows={done} />
            </Panel>
          )}
        </>
      )}
    </Page>
  );
}

function List({ name, rows }: { name: string; rows: HubRequestShort[] }) {
  const { today } = useFrame();
  const nav = useHubNav();
  const href = useWinHref();
  const said = (at: string) => {
    const { day, time } = placeInTime(at);
    return day === today ? `${W.today} ${time}` : dayMonth(day);
  };
  const columns: Column<HubRequestShort>[] = [
    {
      key: "title",
      head: W.request,
      cell: ({ title }) => (
        <span title={title} className="block truncate font-medium text-paper">
          {title}
        </span>
      ),
    },
    { key: "kind", head: W.kindShort, cell: ({ kind }) => W.kind[kind], wide: "w-28", extra: true },
    {
      key: "state",
      head: W.column.state,
      cell: ({ state }) => <Word tone={TONE[state]}>{W.requestState[state]}</Word>,
      wide: "w-48 max-rail:w-40",
      phone: true,
    },
    {
      key: "from",
      head: W.askedBy,
      cell: ({ from }) => nameOf(from),
      wide: "w-40",
      extra: true,
    },
    {
      key: "owner",
      head: W.answeredBy,
      cell: ({ owner, first_answer_at, answer_due, state }) =>
        owner
          ? nameOf(owner)
          : first_answer_at === null && state !== "done"
            ? W.answerUntil(
                `${dayMonth(placeInTime(answer_due).day)} ${placeInTime(answer_due).time}`,
              )
            : null,
      wide: "w-52",
    },
    {
      key: "last",
      head: W.lastWord,
      cell: ({ last_at }) => said(last_at),
      wide: "w-32",
      right: true,
    },
  ];
  return (
    <Table
      label={name}
      rows={rows}
      columns={columns}
      keyOf={(one) => one.id}
      to={(one) => {
        const win = { kind: "request" as const, no: one.no };
        return { ...href(win), label: one.title, open: () => nav.open(win) };
      }}
    />
  );
}
