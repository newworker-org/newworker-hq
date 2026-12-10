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
  "Tekrar denerseniz adım baştan çalışır. Yarıda kalan kısmın ücreti geri gelmez.";

/** What a refused press says, by the service's code. */
export const RETRY_REFUSED: Partial<Record<FailureCode, string>> = {
  not_stuck: "Bu iş takılı değil ya da az önce yeniden denendi.",
  held: "Bu adım şu an yazılıyor ya da deneme hakkı bitti.",
  job_ended: "Bu iş bitmiş.",
};

/** My stuck jobs, the longest stuck first; inside a Brain only that Brain's. */
export function stuckJobs(
  jobs: readonly JobLine[],
  now: number,
  scope: string | undefined,
): { job: JobLine; minutes: number }[] {
  return (
    jobs
      // An upload is stopped by its files, never by "Tekrar dene" (the service answers job_ended).
      .filter((job) => job.kind !== "upload" && tileState(job, now) === "stuck")
      .filter((job) => scope === undefined || job.brain?.slug === scope)
      .map((job) => ({ job, minutes: minutesStill(job, now) ?? 0 }))
      .sort((a, b) => b.minutes - a.minutes)
  );
}

/** "Tekrar dene" for one stuck job: puts its stuck steps back (CA3); a refusal says why in words. */
export function RetryButton({ job }: { job: Pick<JobLine, "id"> }) {
  const client = useQueryClient();
  const retry = useMutation({
    mutationFn: () => api.retryJob(job.id),
    // Asked again after a refusal too: the job may have moved or ended meanwhile.
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["jobs"] });
      void client.invalidateQueries({ queryKey: ["queues"] });
    },
  });
  const refused = retry.isError
    ? (RETRY_REFUSED[failureCode(retry.error)] ?? "Olmadı; biraz sonra yeniden deneyin.")
    : undefined;
  return (
    <Button
      size="S"
      label="Tekrar dene"
      loading={retry.isPending}
      {...(retry.isSuccess ? { done: "Sıraya kondu" } : {})}
      {...(refused ? { error: refused } : {})}
      onPress={() => retry.mutate()}
    />
  );
}

function StuckRow({ job, minutes, name }: { job: JobLine; minutes: number; name?: string }) {
  return (
    <li className="flex min-h-row items-center gap-3 border-b border-grey-2 px-gutter py-1 last:border-b-0">
      <span className="min-w-0 truncate font-medium">{name ?? jobName(job)}</span>
      <span className="num flex-none text-risk">Takıldı · {minutes} dk</span>
      <span className="ml-auto flex-none">
        <RetryButton job={job} />
      </span>
    </li>
  );
}

/** "Araştırma takıldı · 42 dk": the strip's news line while one of my jobs is stuck. */
export const stuckNews = (name: string, minutes: number) => `${name} takıldı · ${minutes} dk`;

/**
 * My stuck jobs with "Tekrar dene". `total` is how many the service counts stuck here (CA2); the ones
 * beyond mine are someone else's and are only counted, so the strip's number and this list agree.
 */
export function StuckList({
  stuck,
  total,
}: {
  stuck: readonly { job: JobLine; minutes: number; name?: string }[];
  total?: number | undefined;
}) {
  const others = Math.max(0, (total ?? 0) - stuck.length);
  if (stuck.length === 0 && others === 0) return null;
  return (
    <div>
      {stuck.length > 0 && <p className="px-gutter py-1 text-grey-5">{RETRY_NOTE}</p>}
      {stuck.length > 0 && (
        <ol aria-label="Takılan işler" className="grid">
          {stuck.map(({ job, minutes, name }) => (
            <StuckRow key={job.id} job={job} minutes={minutes} {...(name ? { name } : {})} />
          ))}
        </ol>
      )}
      {others > 0 && (
        <p className="border-b border-grey-2 px-gutter py-1 text-grey-5">
          {others} iş daha takıldı; bu liste yalnız sizin işlerinizi gösterir.
        </p>
      )}
    </div>
  );
}
