// Akış on a team's page: the flow drawn from the team file (GET /api/brains/:slug/teams sends its steps,
// contract list 6, A2-R1). One box per step in file order, the line between them; under a step, where
// it goes when it goes somewhere else: on a condition, back in a loop (at most so many times), on to
// another team, and where a person decides. A step an agent does opens its card (A2-R3) beside the
// flow: what it does, what it reads and writes, its cap (only for a role that sees money), its skills.

import type { BrainCard, QueueItemKind } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { brainTeamsQuery, useAsked, workerCardQuery } from "../../api/queries.js";
import { TEAMS } from "../../shell/teams.js";
import { Sheet } from "../../ui/parts/Sheet.js";
import { look } from "../../ui/parts/state.js";
import { Unready } from "../../ui/states.js";
import { workerWord } from "../../ui/words.js";
import { KIND_WORD } from "../../waiting/words.js";
import { dollars } from "../Job.js";
import type { TeamLine } from "./Team.js";
import { doesWord, tableWords, toolWords, W, whenWord } from "./words.js";

type Step = NonNullable<TeamLine["steps"]>[number];

/** Whether a step has an agent card to open: not one still planned, not one the record service does. */
export const hasCard = (step: Step) => !step.planned && step.service === null;

/** The lines under a step, in words: the turns the file writes for it. */
export function stepLines(
  step: Step,
  steps: readonly Step[],
  teamName: (key: string) => string | null,
) {
  const name = (id: string) => {
    const to = steps.find((s) => s.id === id);
    return to ? workerWord(to.worker) : id;
  };
  const lines: {
    kind: "back" | "planned" | "record" | "next" | "loop" | "branch" | "gate";
    text: string;
  }[] = [];
  // The end a loop comes back to says so too, so the loop reads from both of its ends.
  for (const from of steps)
    if (from.loop?.to === step.id && from.id !== step.id)
      lines.push({ kind: "back", text: W.comesBack(workerWord(from.worker)) });
  if (step.planned) lines.push({ kind: "planned", text: W.planned });
  if (step.service === "record") lines.push({ kind: "record", text: W.record(step.worker) });
  if (step.next?.when)
    lines.push({ kind: "next", text: W.goesTo(name(step.next.to), whenWord(step.next.when)) });
  if (step.loop)
    lines.push({
      kind: "loop",
      text: W.backTo(name(step.loop.to), whenWord(step.loop.when), W.times(step.loop.limit)),
    });
  if (step.branch)
    lines.push({
      kind: "branch",
      text: W.branch(teamName(step.branch.team), whenWord(step.branch.when)),
    });
  if (step.gate)
    lines.push({ kind: "gate", text: W.gate(KIND_WORD(step.gate.item as QueueItemKind)) });
  return lines;
}

function StepBox({
  step,
  n,
  slug,
  teamKey,
  open,
  lines,
}: {
  step: Step;
  n: number;
  slug: string;
  teamKey: string;
  open: boolean;
  lines: ReturnType<typeof stepLines>;
}) {
  const name = workerWord(step.worker);
  const box = `flex h-10 w-[280px] items-center gap-3 border px-3 ${step.planned ? "border-dashed border-grey-3 text-grey-5" : "border-grey-3"}`;
  const inner = (
    <>
      <span className="num w-4 flex-none text-grey-5">{n}</span>
      <span className="truncate font-medium">{name}</span>
    </>
  );
  return (
    <li data-step={step.id} className="grid gap-1">
      {n > 1 && <i aria-hidden="true" className="ml-[22px] block h-4 w-px bg-grey-4" />}
      {hasCard(step) ? (
        <Link
          to="/brains/$slug/teams/$key"
          params={{ slug, key: teamKey }}
          search={{ sekme: "akis", adim: step.id }}
          aria-current={open ? "true" : undefined}
          className={`${box} hov:bg-grey-1 aria-[current]:border-paper aria-[current]:bg-grey-2 ${look.motion} ${look.focus}`}
        >
          {inner}
        </Link>
      ) : (
        <div className={box}>{inner}</div>
      )}
      {lines.length > 0 && (
        <ul className="grid gap-1 pl-7">
          {lines.map((line, i) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: a turn's place under its step is its key.
              key={`${line.kind}-${i}`}
              data-turn={line.kind}
              className={
                line.kind === "gate" ? "flex items-center gap-2 text-grey-6" : "text-grey-6"
              }
            >
              {line.kind === "gate" && (
                // The gate mark of the flow window (ui/parts/Flow.tsx): a filled square on the line.
                <span aria-hidden="true" className="flex flex-none items-center">
                  <i className="block h-px w-3 bg-grey-4" />
                  <i className="block size-[9px] bg-paper" />
                  <i className="block h-px w-3 bg-grey-4" />
                </span>
              )}
              {line.text}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <dt className="lbl text-grey-5">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** The card of the step that is open, beside the flow. */
function AgentCard({ step, onClose }: { step: Step; onClose: () => void }) {
  const asked = useAsked(workerCardQuery(step.worker));
  const card = asked.data?.card;
  const does = doesWord(step.worker);
  return (
    // Docked on the right like the sheets: the flow stays where it is, and the next step replaces it.
    <Sheet
      title={workerWord(step.worker)}
      kind="Ajan"
      onClose={onClose}
      loading={card === undefined && asked.code === null}
    >
      <div data-card={step.worker} className="grid content-start gap-4">
        {card === undefined ? (
          asked.code === "not_found" ? (
            <p className="text-grey-6">{W.noCard}</p>
          ) : asked.code === null ? null : (
            <Unready asked={asked} />
          )
        ) : (
          <>
            {does && <p className="text-grey-6">{does}</p>}
            <dl className="grid gap-4">
              <Fact label={W.reads}>{tableWords(card.reads).join(", ") || W.readsNone}</Fact>
              <Fact label={W.writes}>{tableWords(card.writes).join(", ") || W.writesNone}</Fact>
              {card.cap_usd !== null && card.cap_usd > 0 && (
                <Fact label={W.cap}>
                  <span className="num">{dollars(card.cap_usd)}</span>
                </Fact>
              )}
              <Fact label={W.tools}>{toolWords(card.tools).join(", ") || W.noTools}</Fact>
            </dl>
          </>
        )}
      </div>
    </Sheet>
  );
}

export function TeamFlow({
  brain,
  team,
  step,
}: {
  brain: BrainCard;
  team: TeamLine;
  step: string | undefined;
}) {
  const others = useQuery(brainTeamsQuery(brain.slug)).data?.teams ?? [];
  const teamName = (key: string) =>
    others.find((t) => t.key === key)?.name ?? TEAMS.find((t) => t.key === key)?.name ?? null;
  const steps = team.steps ?? [];
  const open = steps.find((s) => s.id === step && hasCard(s));
  const navigate = useNavigate();
  const close = () =>
    void navigate({
      to: "/brains/$slug/teams/$key",
      params: { slug: brain.slug, key: team.key },
      search: { sekme: "akis" },
    });
  if (steps.length === 0) return <p className="text-grey-5">Bu ekibin akışı okunamadı.</p>;
  return (
    <div className="flex items-start gap-gutter">
      <ol aria-label={W.flow} className="grid content-start gap-0">
        {steps.map((s, i) => (
          <StepBox
            key={s.id}
            step={s}
            n={i + 1}
            slug={brain.slug}
            teamKey={team.key}
            open={s.id === open?.id}
            lines={stepLines(s, steps, teamName)}
          />
        ))}
      </ol>
      {open && <AgentCard key={open.id} step={open} onClose={close} />}
    </div>
  );
}
