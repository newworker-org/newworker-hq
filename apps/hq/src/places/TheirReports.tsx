// Task C2.3: Raporlar in a customer's own frame (plan 4's pick: the customer gets Raporlar). The list is P.1's
// (GET reports with no scope): the service gives them only the guest edition and the first report, never "Bizim
// görüşümüz" (auth/face.ts, reportList and reportOne). A press unfolds a report in place, to read: no request for a
// new one, no group pages, which stay ours.

import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { api } from "../api/client.js";
import { reportQuery } from "../api/queries.js";
import { Lines } from "../reports/Lines.js";
import { WORDS } from "../reports/words.js";
import { H1, useTitle } from "../ui/bits.js";
import { trDay } from "../ui/dates.js";
import { PageEmpty, PageLoading } from "../ui/parts/PageState.js";
import { Row } from "../ui/parts/Row.js";
import { Failed } from "../ui/states.js";

export const THEIR_REPORTS = {
  title: "Raporlar",
  none: "Henüz rapor yok. İlk okuma raporu dosyalarınız okununca burada görünür.",
  number: (n: number) => `R-${String(n).padStart(4, "0")}`,
  kind: (kind: string, made: "research" | "files") =>
    kind === "guest"
      ? "Misafir sürümü"
      : made === "research"
        ? "İlk araştırma raporu"
        : "İlk okuma raporu",
  failed: "Raporlar yüklenemedi.",
  gone: "Bu rapor yok ya da size açık değil.",
} as const;

function Frame({ title, children }: { title: string; children: ReactNode }) {
  useTitle(title);
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid w-full max-w-[720px] grid-cols-1 content-start gap-6 px-gutter py-6">
        {children}
      </div>
    </div>
  );
}

export function TheirReports({ slug }: { slug: string }) {
  const list = useQuery({
    queryKey: ["brains", slug, "reports", "list"],
    queryFn: () => api.reportList(slug),
  });
  return (
    <Frame title={THEIR_REPORTS.title}>
      <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">
        {THEIR_REPORTS.title}
      </H1>
      {list.data === undefined ? (
        list.isError ? (
          <Failed what={THEIR_REPORTS.failed} onRetry={() => void list.refetch()} />
        ) : (
          <PageLoading blocks={["h-8 w-[720px]", "h-8 w-[720px]"]} />
        )
      ) : list.data.reports.length === 0 ? (
        <PageEmpty line={THEIR_REPORTS.none} />
      ) : (
        <div className="border-t border-grey-2">
          {list.data.reports.map((r, i) => (
            <Row
              key={r.id}
              open={i === 0}
              columns="grid-cols-[72px_1fr_96px]"
              cells={[
                THEIR_REPORTS.number(r.number),
                `${THEIR_REPORTS.kind(r.kind, list.data.made)} · ${r.title}`,
                trDay(r.written_at),
              ]}
              detail={<TheirReport slug={slug} id={r.id} />}
            />
          ))}
        </div>
      )}
    </Frame>
  );
}

/** One report, unfolded under its row: its lead and its parts, each line with its sources. */
function TheirReport({ slug, id }: { slug: string; id: string }) {
  const asked = useQuery(reportQuery(slug, id));
  const report = asked.data?.report;
  const part = (title: string, lines: readonly { text: string; claims: readonly string[] }[]) =>
    lines.length === 0 ? null : (
      <section aria-label={title} className="grid gap-1 border-t border-grey-2 pt-4">
        <h2 className="lbl text-grey-5">{title}</h2>
        <Lines slug={slug} lines={lines} />
      </section>
    );
  if (report === undefined)
    return asked.isError ? (
      <p className="text-grey-5">{THEIR_REPORTS.gone}</p>
    ) : (
      <PageLoading blocks={["h-[120px] w-[640px]"]} />
    );
  return (
    <div className="grid gap-4 pt-2">
      <p className="max-w-[62ch] text-[18px] leading-[1.62] text-paper">{report.body.lead.text}</p>
      {part(WORDS.sections.notable, report.body.notable)}
      {part(WORDS.sections.people, report.body.people)}
      {part(WORDS.sections.changed, report.body.changed)}
      {part(WORDS.sections.next, report.body.next)}
      {part(WORDS.unknowns, report.body.gaps)}
    </div>
  );
}
