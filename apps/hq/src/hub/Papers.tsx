// Belgeler: the papers by their kind, the files that were sent and belong to nothing else, and the guides everybody gets.
// Every file is a download; no paper opens in a window of its own.

import type { HubDocument, HubFile, HubGuide } from "@hq/contracts";
import { HUB_SHELVES } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Button } from "../ui/parts/Button.js";
import { Fold } from "../work/kit/Fold.js";
import { Page } from "../work/kit/Page.js";
import { Nothing, Panel } from "../work/kit/Panel.js";
import { type Tone, Word } from "../work/kit/Say.js";
import { type Column, Table } from "../work/kit/Table.js";
import { documentsQuery, fileHref } from "./api.js";
import { fullDate, placeInTime } from "./dates.js";
import { usePageTitle } from "./Frame.js";
import { useHubNav } from "./nav.js";
import { nameOf } from "./People.js";
import { ProductMark } from "./ProductName.js";
import { isOurs } from "./place.js";
import { sizeOf } from "./size.js";
import { inText } from "./WinLink.js";
import { Reading } from "./windows/bits.js";
import { W } from "./words.js";

const TONE: Partial<Record<HubDocument["state"], Tone>> = { to_sign: "waits", signed: "good" };

export function Papers() {
  usePageTitle(W.tabs.documents);
  const nav = useHubNav();
  const query = useQuery(documentsQuery);
  const { documents = [], files = [], guides = [] } = query.data ?? {};
  const none = documents.length + files.length + guides.length === 0;
  return (
    <Page
      title={W.tabs.documents}
      acts={
        <Button
          kind="main"
          label={W.sendFile}
          closed={isOurs()}
          onPress={() => nav.open({ kind: "file" })}
        />
      }
    >
      {!query.data ? (
        <Reading query={query} blocks={["", ""]} />
      ) : none ? (
        <Panel title={W.papers}>
          <Nothing line={W.noPapers} />
        </Panel>
      ) : (
        <>
          {HUB_SHELVES.map((shelf) => {
            const rows = documents.filter((one) => one.shelf === shelf);
            return (
              rows.length > 0 && (
                <Panel key={shelf} title={W.shelf[shelf]} count={rows.length}>
                  <Shelf name={W.shelf[shelf]} rows={rows} />
                </Panel>
              )
            );
          })}
          {files.length > 0 && (
            <Panel title={W.sentFiles} count={files.length}>
              <Files rows={files} />
            </Panel>
          )}
          {guides.length > 0 && (
            <Panel title={W.guides} count={guides.length}>
              {guides.map((one) => (
                <Guide key={one.id} guide={one} />
              ))}
            </Panel>
          )}
        </>
      )}
    </Page>
  );
}

function Get({ file }: { file: HubFile }) {
  return (
    <a href={fileHref(file.no)} download={file.name} title={file.name} className={inText}>
      {W.download}
      <span className="sr-only">: {file.name}</span>
    </a>
  );
}

function Shelf({ name, rows }: { name: string; rows: HubDocument[] }) {
  const columns: Column<HubDocument>[] = [
    {
      key: "title",
      head: W.paper,
      cell: ({ title, lines, product }) => (
        <span className="flex min-w-0 items-center gap-3" title={[title, ...lines].join("\n")}>
          {product && <ProductMark product={product.product} className="size-4 flex-none" />}
          <span className="grid min-w-0">
            <span className="truncate font-medium text-paper">{title}</span>
            {lines.length > 0 && (
              <span className="lbl-plain truncate font-normal text-grey-5">{lines.join(" ")}</span>
            )}
          </span>
        </span>
      ),
    },
    {
      key: "state",
      head: W.column.state,
      cell: ({ state }) => <Word tone={TONE[state]}>{W.paperState[state]}</Word>,
      wide: "w-44 max-rail:w-26",
      phone: true,
    },
    {
      key: "date",
      head: W.column.day,
      cell: ({ date }) => fullDate(date),
      wide: "w-32",
      extra: true,
    },
    {
      key: "ends",
      head: W.validUntil,
      cell: ({ ends_on }) => ends_on && fullDate(ends_on),
      wide: "w-32",
      extra: true,
    },
    {
      key: "by",
      head: W.addedBy,
      cell: ({ file }) => file?.by && nameOf(file.by),
      wide: "w-40",
      extra: true,
    },
    {
      key: "file",
      head: W.file,
      cell: ({ file }) => file && <Get file={file} />,
      wide: "w-24 max-rail:w-18",
      right: true,
      acts: true,
      phone: true,
    },
  ];
  return <Table label={name} rows={rows} columns={columns} keyOf={(one) => one.id} tall />;
}

function Files({ rows }: { rows: HubFile[] }) {
  const columns: Column<HubFile>[] = [
    {
      key: "name",
      head: W.file,
      cell: ({ name }) => (
        <span title={name} className="block truncate font-medium text-paper">
          {name}
        </span>
      ),
    },
    { key: "by", head: W.sentBy, cell: ({ by }) => by && nameOf(by), wide: "w-44" },
    {
      key: "at",
      head: W.column.day,
      cell: ({ at }) => fullDate(placeInTime(at).day),
      wide: "w-32",
      extra: true,
    },
    { key: "size", head: W.size, cell: ({ bytes }) => sizeOf(bytes), wide: "w-24", right: true },
    {
      key: "get",
      head: W.download,
      cell: (file) => <Get file={file} />,
      wide: "w-24 max-rail:w-18",
      right: true,
      acts: true,
      phone: true,
    },
  ];
  return <Table label={W.sentFiles} rows={rows} columns={columns} keyOf={(one) => one.id} />;
}

/** A guide opens where it stands: its short lines, then its text. */
function Guide({ guide: g }: { guide: HubGuide }) {
  return (
    <Fold
      head={
        <span className="flex min-w-0 items-center gap-3">
          {g.product && <ProductMark product={g.product} className="size-4 flex-none" />}
          <span className="truncate font-medium text-paper">{g.title}</span>
        </span>
      }
    >
      {() => (
        <div className="grid max-w-[76ch] gap-3 text-grey-6">
          {g.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
          {g.text && <p className="whitespace-pre-line">{g.text}</p>}
        </div>
      )}
    </Fold>
  );
}
