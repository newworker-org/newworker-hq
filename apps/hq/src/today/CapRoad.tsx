// The road of a cap card in the decision window (sitting 2, "Sınır"): the job's steps with their counts, the step it
// stopped at lit ("Tur 3 / 3" on a round), then "AÇIK KALAN N SORU". Reads only; drawn from capRoad.ts.

import { useQuery } from "@tanstack/react-query";
import { brainTeamsQuery, jobQuery, roundOpenQuery } from "../api/queries.js";
import { type CapRoad, ROUND_WORKER, roundRoad, teamRoad } from "./capRoadOf.js";

type Job = { id: string; worker: string; kind: string };

export function CapRoadView({ slug, job, team }: { slug: string; job: Job; team: string | null }) {
  const round = job.worker === ROUND_WORKER;
  const live = useQuery({ ...roundOpenQuery(slug, job.id), enabled: round });
  const steps = useQuery({ ...jobQuery(job.id), enabled: !round && team !== null });
  const teams = useQuery({ ...brainTeamsQuery(slug), enabled: !round && team !== null });
  let road: CapRoad | null = null;
  if (round && live.data) road = roundRoad(live.data);
  if (!round && steps.data && teams.data) {
    const t = teams.data.teams.find((x) => x.key === team);
    road = t ? teamRoad(t, steps.data.job) : null;
  }
  if (!road) return null;
  return <RoadDraw road={road} />;
}

/** A road of one to eight steps, side by side; a longer one wraps at eight. */
const COLS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
  5: "grid-cols-5",
  6: "grid-cols-6",
  7: "grid-cols-7",
  8: "grid-cols-8",
};

export function RoadDraw({ road }: { road: CapRoad }) {
  return (
    <div className="grid gap-6">
      <ol
        data-road
        className={`grid gap-px border border-grey-2 bg-grey-2 ${COLS[road.steps.length] ?? "grid-cols-8"}`}
      >
        {road.steps.map((s, i) => {
          const on = i === road.at;
          const past = road.at >= 0 && i < road.at;
          return (
            <li
              key={s.name}
              aria-current={on ? "step" : undefined}
              className={`flex min-w-0 flex-col gap-1 px-4 py-3 ${
                on
                  ? "bg-grey-2 text-paper"
                  : past
                    ? "bg-grey-1 text-grey-6"
                    : "bg-grey-1 text-grey-5"
              }`}
            >
              <span className="flex gap-2 font-medium">
                <b className={`font-medium ${on ? "text-paper" : "text-grey-5"}`}>{i + 1}</b>
                <span className="truncate">{s.name}</span>
              </span>
              {s.count && <span className="truncate">{s.count}</span>}
              {on && road.pass && <span className="lbl mt-1 text-paper">{road.pass}</span>}
            </li>
          );
        })}
      </ol>
      {road.open.length > 0 && (
        <section className="grid gap-2">
          <h3 className="lbl text-grey-5">Açık kalan {road.open.length} soru</h3>
          <ol className="grid gap-1">
            {road.open.map((q, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: two questions may read the same
              <li key={i} className="text-grey-7">
                {q}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
