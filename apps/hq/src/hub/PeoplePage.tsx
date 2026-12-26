// Kişiler: the people of both sides, who answers for what and how one reaches them. Under them who of us, or which
// product, opens which system of the customer.

import type { HubPeople, HubPersonCard } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Page } from "../work/kit/Page.js";
import { Nothing, Panel } from "../work/kit/Panel.js";
import { type Column, Table } from "../work/kit/Table.js";
import { peopleQuery } from "./api.js";
import { between, fullDate } from "./dates.js";
import { usePageTitle } from "./Frame.js";
import { Face, nameOf } from "./People.js";
import { ProductName } from "./ProductName.js";
import { inText } from "./WinLink.js";
import { Reading, useFrame } from "./windows/bits.js";
import { W } from "./words.js";

export function PeoplePage() {
  usePageTitle(W.tabs.people);
  const { company } = useFrame();
  const query = useQuery(peopleQuery);
  const { data } = query;
  return (
    <Page title={W.tabs.people}>
      {!data ? (
        <Reading query={query} blocks={["", ""]} />
      ) : (
        <>
          <Side name={W.us} people={data.ours} none={W.noOurPeople} />
          <Side name={company.name} people={data.theirs} none={W.noTheirPeople} />
          <Panel title={W.access} count={data.access.length || undefined}>
            {data.access.length === 0 ? (
              <Nothing line={W.noAccess} />
            ) : (
              <Access rows={data.access} />
            )}
          </Panel>
        </>
      )}
    </Page>
  );
}

/** "Günlük iletişim, sözleşme (yedek)". */
const dutiesOf = ({ duties }: HubPersonCard) =>
  duties.map((one) => (one.deputy ? W.deputy(W.duty[one.topic]) : W.duty[one.topic])).join(", ");

function Side({ name, people, none }: { name: string; people: HubPersonCard[]; none: string }) {
  const columns: Column<HubPersonCard>[] = [
    {
      key: "name",
      head: W.person,
      cell: (one) => (
        <span className="flex min-w-0 items-center gap-3">
          <Face person={one} small quiet />
          <span className="grid min-w-0">
            <span className="truncate font-medium text-paper">{nameOf(one)}</span>
            {one.title && (
              <span className="lbl-plain truncate font-normal text-grey-5">{one.title}</span>
            )}
          </span>
        </span>
      ),
      wide: "w-1/4 max-rail:w-1/2",
    },
    {
      key: "duties",
      head: W.answersFor,
      cell: (one) => {
        const words = [dutiesOf(one), one.about].filter(Boolean);
        return (
          <span className="grid min-w-0" title={words.join("\n")}>
            {words.map((line, i) => (
              <span key={line} className={`truncate ${i > 0 ? "text-grey-5" : ""}`}>
                {line}
              </span>
            ))}
          </span>
        );
      },
      phone: true,
    },
    {
      key: "email",
      head: W.email,
      cell: ({ email }) =>
        email && (
          <a href={`mailto:${email}`} title={email} className={inText}>
            {email}
          </a>
        ),
      wide: "w-64",
      acts: true,
    },
    {
      key: "phone",
      head: W.phone,
      cell: ({ phone }) =>
        phone && (
          <a href={`tel:${phone.replace(/\s/g, "")}`} className={inText}>
            {phone}
          </a>
        ),
      wide: "w-40",
      acts: true,
      extra: true,
    },
    {
      key: "hours",
      head: W.reachable,
      cell: ({ hours }) => hours && between(hours),
      wide: "w-40",
      extra: true,
    },
  ];
  return (
    <Panel title={name} count={people.length || undefined}>
      {people.length === 0 ? (
        <Nothing line={none} />
      ) : (
        <Table label={name} rows={people} columns={columns} keyOf={(one) => one.id} tall />
      )}
    </Panel>
  );
}

type Opened = HubPeople["access"][number];

function Access({ rows }: { rows: Opened[] }) {
  const columns: Column<Opened>[] = [
    {
      key: "system",
      head: W.systemName,
      cell: ({ system, stops }) => (
        <span title={stops ?? undefined} className="block truncate font-medium text-paper">
          {system}
        </span>
      ),
    },
    {
      key: "who",
      head: W.whoOpens,
      cell: ({ person, product }) =>
        product ? <ProductName product={product.product} /> : person && nameOf(person),
      wide: "w-44",
      phone: true,
    },
    { key: "right", head: W.right, cell: (one) => one.right, wide: "w-56" },
    { key: "since", head: W.since, cell: (one) => fullDate(one.since), wide: "w-32", extra: true },
    {
      key: "until",
      head: W.until,
      cell: ({ until }) => (until ? fullDate(until) : W.openEnd),
      wide: "w-32",
      extra: true,
    },
    {
      key: "used",
      head: W.lastUsed,
      cell: ({ last_used }) => (last_used ? fullDate(last_used) : W.neverUsed),
      wide: "w-36",
      right: true,
    },
  ];
  return <Table label={W.access} rows={rows} columns={columns} keyOf={(one) => one.id} />;
}
