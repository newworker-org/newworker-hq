// The command bar (/ or Ctrl+K), design/README.md 11.4: 640 wide at 20% from the top. Brains,
// things, pages and verbs, grouped, the top 5 of each, keys shown, recent first. Copies Raycast and
// Linear: filters as you type with no Enter. No scrim: the dialog is the only part that dims.

import { Dialog } from "@base-ui/react/dialog";
import { useMemo, useState } from "react";
import { Icon } from "../../shell/icons.js";
import { Kbd } from "../bits.js";
import { LAYER } from "../layers.js";
import { MenuRow } from "./Menu.js";
import { look } from "./state.js";

export type Command = { group: string; label: string; keys?: string; run?: () => void };

/** Lower case the Turkish way and without marks, so "dis" finds "Diş" as the service does. */
const plain = (words: string) =>
  words.toLocaleLowerCase("tr").replaceAll("ı", "i").normalize("NFD").replace(/\p{M}/gu, "");

function groups(commands: Command[], recent: string[], query: string) {
  const q = plain(query.trim());
  const hits = commands.filter((c) => q === "" || plain(c.label).includes(q));
  const out: { name: string; total: number; items: Command[] }[] = [];
  if (q === "") {
    const items = recent.flatMap((label) => hits.filter((c) => c.label === label)).slice(0, 5);
    if (items.length > 0) out.push({ name: "Son seçilenler", total: items.length, items });
  }
  for (const name of [...new Set(hits.map((c) => c.group))]) {
    const all = hits.filter((c) => c.group === name);
    out.push({ name, total: all.length, items: all.slice(0, 5) });
  }
  return out;
}

/** The box itself: a search line and the groups. Drawn in place on the bench. */
export function CommandPanel({
  commands,
  recent = [],
  query: startQuery = "",
  focus = false,
  onRun,
  example = "Beyin, sayfa ya da iş arayın",
  onQuery,
}: {
  commands: Command[];
  recent?: string[];
  query?: string;
  focus?: boolean;
  onRun?: (command: Command) => void;
  /** What stands in the empty line. */
  example?: string;
  /** Told of every change of the words, for commands that are asked of the service. */
  onQuery?: (query: string) => void;
}) {
  const [query, setQuery] = useState(startQuery);
  const found = useMemo(() => groups(commands, recent, query), [commands, recent, query]);
  const flat = found.flatMap((g) => g.items);
  const [lit, setLit] = useState(0);
  return (
    <div data-part="command" className="w-[640px] max-w-full border border-grey-2 bg-night">
      <div className="flex h-12 items-center gap-3 border-b border-grey-2 px-4 text-grey-5">
        <Icon name="search" />
        <input
          // biome-ignore lint/a11y/noAutofocus: the command bar opens to type.
          autoFocus={focus}
          value={query}
          aria-label="Komut ara"
          placeholder={example}
          onChange={(event) => {
            setQuery(event.target.value);
            onQuery?.(event.target.value);
            setLit(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") setLit((n) => Math.min(n + 1, flat.length - 1));
            else if (event.key === "ArrowUp") setLit((n) => Math.max(n - 1, 0));
            else if (event.key === "Enter" && flat[lit]) onRun?.(flat[lit] as Command);
            else return;
            event.preventDefault();
          }}
          className="h-full min-w-0 flex-1 bg-transparent text-head text-paper outline-none"
        />
      </div>
      <div className="max-h-[400px] overflow-y-auto py-1">
        {flat.length === 0 ? (
          <p className="px-4 py-3 text-grey-5">"{query}" için bir şey bulunamadı.</p>
        ) : (
          found.map((group) => (
            <div key={group.name}>
              <p className="lbl flex h-6 items-end px-4 pb-1 text-grey-5">
                {group.name} · {group.total.toLocaleString("tr")}
              </p>
              {group.items.map((item) => (
                <MenuRow
                  key={`${group.name}-${item.label}`}
                  lit={flat[lit] === item}
                  onClick={() => onRun?.(item)}
                  className="px-4"
                >
                  <span className="flex-1">{item.label}</span>
                  {item.keys && <Kbd>{item.keys}</Kbd>}
                </MenuRow>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/** The command bar over the page. Opened by its button, / or Ctrl+K (the frame's keys, task 4.3). */
export function CommandBar({
  open,
  onOpenChange,
  commands,
  recent,
  example,
  onQuery,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: Command[];
  recent?: string[];
  example?: string;
  onQuery?: (query: string) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <Dialog.Portal>
        <Dialog.Popup
          aria-label="Komut çubuğu"
          className={`fixed top-[20%] left-1/2 -translate-x-1/2 outline-none ${LAYER.menu} ${look.closing}`}
        >
          <div className="rise-in">
            <CommandPanel
              focus
              commands={commands}
              recent={recent}
              example={example}
              onQuery={onQuery}
              onRun={(command) => {
                onOpenChange(false);
                command.run?.();
              }}
            />
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
