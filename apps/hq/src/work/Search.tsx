// "Ara", Ctrl+K: the pages, the teams, and the cases of every team by their name. What a team calls its cases is the
// name of their group.

import type { WorkFrame } from "@hq/contracts";
import { useQueries } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Kbd } from "../ui/bits.js";
import { BareButton } from "../ui/parts/Bare.js";
import { type Command, CommandBar } from "../ui/parts/CommandBar.js";
import { casesQuery } from "./api.js";
import { at, useGo } from "./go.js";
import { W } from "./words.js";

const EXAMPLE = "Sayfa, ekip ya da şirket arayın";

export function Search({ frame }: { frame: WorkFrame }) {
  const go = useGo();
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState("");
  const q = words.trim().length > 1 ? words.trim() : undefined;
  const found = useQueries({
    queries: frame.teams.map((team) => ({ ...casesQuery(team.key, { q }), enabled: open && !!q })),
  });
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key !== "k" || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      setOpen((was) => !was);
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);
  const commands = useMemo<Command[]>(() => {
    const page = (label: string, to: string): Command => ({
      group: "Sayfalar",
      label,
      run: () => go.to(to),
    });
    return [
      ...frame.teams.flatMap((team, i) =>
        (found[i]?.data?.rows ?? []).map((row) => ({
          group: team.name,
          label: row.name,
          run: () => go.to(at.case(team.key, row.no)),
        })),
      ),
      ...frame.teams.flatMap((team) => [
        { group: W.teams, label: team.name, run: () => go.to(at.team(team.key)) },
        ...(frame.can.start
          ? [
              {
                group: W.teams,
                label: `${team.name}: ${W.start}`,
                run: () => go.to(at.start(team.key)),
              },
            ]
          : []),
      ]),
      page(W.pages.home, at.home),
      page(W.pages.approvals, at.approvals()),
      page(W.pages.memory, at.memory),
      page(W.pages.log, at.log),
      page(W.pages.system, at.system()),
      page(W.pages.catalogue, at.catalogue),
      page(W.pages.usage, at.usage),
      page(W.pages.people, at.people),
      page(W.pages.connections, at.connections),
      page(W.pages.settings, at.settings),
    ];
  }, [frame, found, go]);
  return (
    <>
      <BareButton
        onPress={() => setOpen(true)}
        label={EXAMPLE}
        className="flex h-8 w-52 items-center justify-between border border-grey-3 bg-grey-1 px-3 text-grey-5 hov:border-grey-4 hov:text-paper max-bar:w-auto max-bar:gap-3 max-rail:hidden"
      >
        {W.search}
        <Kbd>Ctrl K</Kbd>
      </BareButton>
      <CommandBar
        open={open}
        onOpenChange={setOpen}
        commands={commands}
        example={EXAMPLE}
        onQuery={setWords}
      />
    </>
  );
}
