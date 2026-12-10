// Stuck jobs in the deck's Sorunlar tab, each with "Tekrar dene" (CA3, POST /api/jobs/:id/retry).
// The list is the person's own jobs from GET /api/jobs that have not moved for STUCK_MINUTES
// (jobs.ts): no read lists every stuck job of the system, only their count (GET /api/queues, CA2).
// The service has the last word: a press on a job it does not call stuck says so in words.
// "Tekrar dene" says on screen what it costs: a model call already running is paid for, and the step
// runs again from its start.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type FailureCode, failureCode } from "../api/client.js";
import { Button } from "../ui/parts/Button.js";
import { type JobLine, jobName, minutesStill, tileState } from "./jobs.js";

/** What "Tekrar dene" costs, said once above the list. */
export const RETRY_NOTE =
  "Tekrar dene: o an çalışan bir model çağrısı varsa ücreti ödenmiş olur; adım baştan çalışır.";

/** What a refused press says, by the service's code. */
export const RETRY_REFUSED: Partial<Record<FailureCode, string>> = {
  not_stuck: "Bu iş takılı değil ya da az önce yeniden denendi.",
  held: "Şu an bu adımı bir çalışan yazıyor; biraz sonra deneyin.",
  job_ended: "Bu iş bitmiş.",
};

/** My stuck jobs, the longest stuck first; inside a Brain only that Brain's. */
export function stuckJobs(
  jobs: readonly JobLine[],
  now: number,
  scope: string | undefined,
): { job: JobLine; minutes: number }[] {
  return jobs
    .filter((job) => tileState(job, now) === "stuck")
    .filter((job) => scope === undefined || job.brain?.slug === scope)
    .map((job) => ({ job, minutes: minutesStill(job, now) ?? 0 }))
    .sort((a, b) => b.minutes - a.minutes);
}

function StuckRow({ job, minutes }: { job: JobLine; minutes: number }) {
  const client = useQueryClient();
  const retry = useMutation({
    mutationFn: () => api.retryJob(job.id),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["jobs"] });
      void client.invalidateQueries({ queryKey: ["queues"] });
    },
  });
  const refused = retry.isError
    ? (RETRY_REFUSED[failureCode(retry.error)] ?? "Olmadı; biraz sonra yeniden deneyin.")
    : undefined;
  return (
    <li className="flex min-h-row items-center gap-3 border-b border-grey-2 px-gutter py-1 last:border-b-0">
      <span className="min-w-0 truncate font-medium">{jobName(job)}</span>
      <span className="num flex-none text-risk">Takıldı · {minutes} dk</span>
      <span className="ml-auto flex-none">
        <Button
          size="S"
          label="Tekrar dene"
          loading={retry.isPending}
          {...(retry.isSuccess ? { done: "Sıraya kondu" } : {})}
          {...(refused ? { error: refused } : {})}
          onPress={() => retry.mutate()}
        />
      </span>
    </li>
  );
}

export function StuckList({ stuck }: { stuck: readonly { job: JobLine; minutes: number }[] }) {
  if (stuck.length === 0) return null;
  return (
    <div>
      <p className="px-gutter py-1 text-grey-5">{RETRY_NOTE}</p>
      <ol aria-label="Takılan işler" className="grid">
        {stuck.map(({ job, minutes }) => (
          <StuckRow key={job.id} job={job} minutes={minutes} />
        ))}
      </ol>
    </div>
  );
}
