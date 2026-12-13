// Stuck jobs and their "Tekrar dene" (the left strip's card, the job page, research rounds) (CA3, POST /api/jobs/:id/retry).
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
