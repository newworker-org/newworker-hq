// A job in a window over any page (his word of 14 Dec: "işlerim should open a window on top of the screen as
// everything else"). The tiles of İşlerim on the left strip and the rows of İşler open it; Tam sayfa leads to
// /jobs/<id>, the same job as its own page. While the job runs, Esc and "Sola al" fold it back into its tile.

import { ListChecks } from "lucide-react";
import { jobQuery, useAsked } from "../api/queries.js";
import { PageLoading } from "../ui/parts/PageState.js";
import { type Win, windows } from "../ui/parts/Window.js";
import { Unready } from "../ui/states.js";
import { NotFound } from "./Brain.js";
import { JobOf } from "./Job.js";

export const jobWindowId = (id: string) => `job-${id}`;

/** The window's body: the job read, then the same view as its page. */
export function JobWindowBody({ id }: { id: string }) {
  const asked = useAsked(jobQuery(id));
  if (asked.data === undefined) {
    if (asked.code === "not_found") return <NotFound />;
    return asked.code === null ? (
      <div className="p-gutter">
        <PageLoading blocks={["h-8 w-full", "h-8 w-full", "h-8 w-full"]} />
      </div>
    ) : (
      <Unready asked={asked} />
    );
  }
  return <JobOf job={asked.data.job} inWindow />;
}

/** Opens one job's window. `name` is the tile's own words, until the read names it. */
export function openJob(
  id: string,
  opts: { name?: string; running?: boolean; from?: HTMLElement | null } = {},
) {
  const win: Win = {
    id: jobWindowId(id),
    mode: "serbest",
    icon: ListChecks,
    title: opts.name ?? "İş",
    href: `/jobs/${id}`,
    running: opts.running,
    foldTo: opts.running
      ? () => document.querySelector(`[data-job-id="${CSS.escape(id)}"]`)
      : undefined,
    size: { w: 720, h: 640, wl: 880, hl: 760 },
    body: () => <JobWindowBody id={id} />,
  };
  windows.open(win, opts.from);
}
