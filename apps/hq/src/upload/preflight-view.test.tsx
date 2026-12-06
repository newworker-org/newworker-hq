// The estimate lines of the preflight: none while the rates are null; with both set, the time and the share of the
// month's cap, and the dollar figure only for the roles that see money.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Preflight } from "./Preflight.js";
import type { PlanFile } from "./preflight.js";
import type { PlanState } from "./queue.js";
import { RATES, type Rates } from "./rates.js";

afterEach(() => vi.unstubAllGlobals());

const files: PlanFile[] = Array.from({ length: 10 }, (_, i) => ({
  key: `k${i}`,
  name: `Örnek ${i}.pdf`,
  path: "Örnek klasör",
  bytes: 1000,
  verdict: "read" as const,
  pages: 4600,
  out: false,
}));
const plan: PlanState = {
  slug: "ornek-danismanlik",
  files,
  rev: 1,
  step: "ready",
  done: 10,
  of: 10,
  hidden: 0,
};
const rates: Rates = {
  ...RATES,
  seconds_per_page: { value: 9, measured_on: "2026-12-20", source: "P1" },
  usd_per_page: { value: 0.0004, measured_on: "2026-12-20", source: "P1" },
};

function show(role: "founder" | "guest", r: Rates, cap: number | null) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      const body =
        path === "/api/me"
          ? {
              person: {
                id: "00000000-0000-4000-8000-000000000001",
                name: "Örnek Kişi",
                email: "ornek@example.com",
                role,
              },
              own_brain: null,
            }
          : { month: "2026-12", spent_usd: 1, cap_usd: cap };
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Preflight
        plan={plan}
        rates={r}
        onStart={() => {}}
        onCancel={() => {}}
        onTakeOut={() => {}}
        onTakeOutFolder={() => {}}
      />
    </QueryClientProvider>,
  );
}

describe("the estimate", () => {
  it("shows no time and no share while the rates are null", async () => {
    show("founder", RATES, 100);
    expect(await screen.findByText(/10 dosya/)).toBeTruthy();
    expect(screen.queryByText(/Tahmini/)).toBeNull();
    expect(screen.queryByText(/Aylık sınır/)).toBeNull();
  });

  it("shows the time, the share and the dollar figure to a founder", async () => {
    show("founder", rates, 100);
    // 46,000 pages x 9 s over 3 readers = 38 hours; 46,000 x $0.0004 = $18.40 of $100
    expect(await screen.findByText("Tahmini süre 38 saat.")).toBeTruthy();
    expect(await screen.findByText("Aylık sınırın %18'i.")).toBeTruthy();
    expect(await screen.findByText("Tahmini maliyet $18.40.")).toBeTruthy();
  });

  it("gives a role without money the time and the share, never a dollar figure", async () => {
    show("guest", rates, 100);
    expect(await screen.findByText("Tahmini süre 38 saat.")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("Aylık sınırın %18'i.")).toBeTruthy());
    expect(screen.queryByText(/\$/)).toBeNull();
  });

  it("has no share line when the month has no cap", async () => {
    show("founder", rates, null);
    expect(await screen.findByText("Tahmini süre 38 saat.")).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/Tahmini maliyet/)).toBeTruthy());
    expect(screen.queryByText(/Aylık sınır/)).toBeNull();
  });
});
