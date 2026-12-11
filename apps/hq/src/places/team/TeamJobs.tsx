// İşler on a team's page: the team's jobs in this Brain, newest first, finished ones too (contract
// list 6, A2-R2). One line each: where it stands, what it is, who started it, when, and its cost (only
// for a role that sees money: the read sends none to the others). A line opens the job's page.

import type { BrainCard } from "@hq/contracts";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { meQuery, teamJobsQuery } from "../../api/queries.js";
import { type JobLine, jobName, tileName } from "../../shell/jobs.js";
import { Button } from "../../ui/parts/Button.js";
import { PageEmpty, PageError } from "../../ui/parts/PageState.js";
import { RowsLoading } from "../../ui/parts/Row.js";
import { look } from "../../ui/parts/state.js";
import { NeedsMark } from "../../waiting/Item.js";
import { dollars, jobWord, startedBy, stuckFor, when } from "../Job.js";
import type { TeamLine } from "./Team.js";
import { W } from "./words.js";

/** The sign before a job's word: needs you or alive (yellow), stuck or failed (risk), else none. */
function Sign({ job, now }: { job: JobLine; now: number }) {
  if (job.state === "failed" || stuckFor(job, now) !== null)
    return (
      <i aria-hidden="true" data-sign="risk" className="block size-square flex-none bg-risk" />
    );
  if (job.state === "person" || job.state === "running") return <NeedsMark />;
  return <i aria-hidden="true" className="block size-square flex-none" />;
}

/**
 * What a job is about. An upload names its files ("Ekle · 3 dosya"); a job of another Brain names that
 * Brain. The read sends no subject of its own yet (the company a round of our Brain researched, a
 * meeting's name): asked of the lead.
 */
export const about = (job: JobLine, slug: string): string =>
  job.brain && job.brain.slug !== slug ? jobName(job) : tileName(job, slug);

export function JobRow({
  job,
  slug,
  me,
  now,
}: {
  job: JobLine;
  slug: string;
  me: string | undefined;
  now: number;
}) {
  const cost = job.cost_usd === null ? "" : dollars(job.cost_usd);
  return (
    <li className="border-b border-grey-2">
      <Link
        to="/jobs/$id"
        params={{ id: job.id }}
        data-job={job.id}
        className={`flex h-8 items-center gap-6 px-3 text-grey-6 hov:bg-grey-1 hov:text-paper ${look.motion} ${look.focus} -outline-offset-2`}
      >
        <span className="flex w-56 flex-none items-center gap-2 text-paper">
          <Sign job={job} now={now} />
          <span className="truncate">{jobWord(job, now, me)}</span>
        </span>
        <span className="w-72 flex-none truncate text-paper">{about(job, slug)}</span>
        <span className="truncate">{startedBy(job, me)}</span>
        <span className="num ml-auto flex-none text-grey-5">
          {when(job.started_at, new Date(now))}
        </span>
        {/* A role that sees money keeps the column, so the times line up; one that does not gets none. */}
        {job.cost_usd !== null && (
          <span className="num w-20 flex-none text-right text-grey-5">{cost}</span>
        )}
      </Link>
    </li>
  );
}

export function TeamJobs({ brain, team }: { brain: BrainCard; team: TeamLine }) {
  const me = useQuery(meQuery).data?.person.id;
  const read = useInfiniteQuery(teamJobsQuery(brain.slug, team.key));
  const now = Date.now();
  if (read.data === undefined) {
    if (read.isError)
      return (
        <PageError
          what="İşler okunamadı."
          todo="Yeniden deneyin."
          onRetry={() => void read.refetch()}
          retrying={read.isFetching}
        />
      );
    return <RowsLoading n={5} />;
  }
  const jobs = read.data.pages.flatMap((p) => p.jobs);
  if (jobs.length === 0) return <PageEmpty line={W.noJobs} />;
  return (
    <section aria-label={W.jobs} className="grid justify-items-start gap-3">
      <ol className="w-full border-t border-grey-2">
        {jobs.map((job) => (
          <JobRow key={job.id} job={job} slug={brain.slug} me={me} now={now} />
        ))}
      </ol>
      {read.hasNextPage && (
        <Button
          label={W.more}
          loading={read.isFetchingNextPage}
          onPress={() => void read.fetchNextPage()}
        />
      )}
    </section>
  );
}
