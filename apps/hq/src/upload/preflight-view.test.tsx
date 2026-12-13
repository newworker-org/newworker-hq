// The estimate lines of the preflight: none while the rates are null; with both set, the time and the share of the
// month's cap, and the dollar figure only for the roles that see money.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

describe("the preflight's frame", () => {
  it("keeps the action row outside the scrolling list, and cuts a very long name", async () => {
    const long = `Örnek ${"uzun ".repeat(60)}.pdf`;
    const many: PlanFile[] = [{ ...files[0], key: "long", name: long } as PlanFile, ...files];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 200 })),
    );
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <Preflight
          plan={{ ...plan, files: many }}
          onStart={() => {}}
          onCancel={() => {}}
          onTakeOut={() => {}}
          onTakeOutFolder={() => {}}
        />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: /^Tümü/ }));
    const root = container.querySelector("[data-preflight]") as HTMLElement;
    const scroller = root.querySelector('[data-part="list"]') as HTMLElement;
    expect(scroller.className).toContain("overflow-y-auto");
    expect(scroller.className).toContain("min-h-0");
    for (const name of ["Yüklemeyi başlat", "Vazgeç"]) {
      const b = screen.getByRole("button", { name });
      expect(scroller.contains(b)).toBe(false);
      expect(b.closest('[data-part="foot"]')?.className).toContain("flex-none");
    }
    expect(scroller.contains(screen.getByText("Bu yükleme ne?"))).toBe(false);
    const name = screen.getByText(long);
    expect(name.className).toContain("truncate");
    expect(name.getAttribute("title")).toContain(long);
    // Every ancestor up to the panel (the preflight's root) may shrink, so the name never widens it.
    for (
      let el: HTMLElement | null = name;
      el && el !== root.parentElement;
      el = el.parentElement
    ) {
      if (el === name) continue;
      expect(el.className, el.tagName).toContain("min-w-0");
    }
  });

  it("keeps only the status sentence in the head: the notes and estimates scroll with the list", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 200 })),
    );
    const held: PlanFile[] = [
      { ...files[0], key: "n1", name: "Örnek gizli.pdf", verdict: "never" } as PlanFile,
      { ...files[1], key: "o1", out: true } as PlanFile,
      ...files.slice(2),
    ];
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <Preflight
          plan={{ ...plan, files: held, hidden: 3 }}
          rates={rates}
          onStart={() => {}}
          onCancel={() => {}}
          onTakeOut={() => {}}
          onTakeOutFolder={() => {}}
        />
      </QueryClientProvider>,
    );
    const root = container.querySelector("[data-preflight]") as HTMLElement;
    const head = root.querySelector('[data-part="head"]') as HTMLElement;
    const list = root.querySelector('[data-part="list"]') as HTMLElement;
    expect(head.querySelectorAll("p")).toHaveLength(1);
    expect(head.getAttribute("class")).toContain("flex-none");
    expect(await screen.findByText(/Tahmini süre/)).toBeTruthy();
    for (const text of [/Tahmini süre/, /dosya çıkarıldı\./, /gizli dosya atlandı\./]) {
      const line = screen.getByText(text);
      expect(list.contains(line)).toBe(true);
      expect(head.contains(line)).toBe(false);
    }
  });
});

describe("a drop where no file is new", () => {
  it("says so in one sentence and offers only Kapat", async () => {
    const seen: PlanState = {
      ...plan,
      files: files.slice(0, 3).map((f) => ({ ...f, verdict: "seen" as const })),
    };
    const closed = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Preflight
          plan={seen}
          onStart={() => {}}
          onCancel={closed}
          onTakeOut={() => {}}
          onTakeOutFolder={() => {}}
        />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText("Bu dosyaların hepsi zaten Beyinde. Gönderilecek bir şey yok."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Yüklemeyi başlat" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Vazgeç" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Kapat" }));
    expect(closed).toHaveBeenCalledOnce();
  });

  it("leaves a next step: each file opens as the Brain holds it (G0, 12 Dec)", async () => {
    const seen: PlanState = {
      ...plan,
      files: files
        .slice(0, 2)
        .map((f, i) => ({ ...f, verdict: "seen" as const, record: `rec-${i}` })),
    };
    const opened = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Preflight
          plan={seen}
          onStart={() => {}}
          onCancel={() => {}}
          onTakeOut={() => {}}
          onTakeOutFolder={() => {}}
          onOpen={opened}
        />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText(
        "Bu dosyaların hepsi zaten Beyinde. Gönderilecek bir şey yok; her birini aşağıdan açabilirsiniz.",
      ),
    ).toBeTruthy();
    // The list stands open by itself, each line with its "Beyinde aç".
    await userEvent.click(screen.getByRole("button", { name: "Beyinde aç: Örnek 1.pdf" }));
    expect(opened).toHaveBeenCalledWith("rec-1");
  });
});
