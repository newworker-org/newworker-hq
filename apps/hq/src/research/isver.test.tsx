// İş ver (B3): the body's blocks, the arrow keys, and the two presses that start something.

import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../api/queries.js";
import { ISVER_STATES, IsverStage } from "../bench/isver.js";
import { open, signedIn } from "../test/open.js";
import { type IsverTeam, IsverView, isver } from "./Isver.js";

const BRAIN = "ornek-danismanlik";
const job = (id: string, press = () => {}) => ({
  id,
  label: `Örnek ${id}`,
  meta: "en çok 2 $",
  press,
});
const team = (key: string, jobs: IsverTeam["jobs"]): IsverTeam => ({
  key,
  name: `Örnek ${key}`,
  line: "Örnek satır.",
  jobs,
});

describe("İş ver body", () => {
  it("draws a block for each team, a job with its cap, and the foot note", () => {
    render(
      <IsverView
        ours={false}
        teams={[
          { ...team("beyin", []), self: { add: () => {} } },
          team("teklif", [job("teklif")]),
          team("bos", []),
        ]}
      />,
    );
    expect(screen.getByText("Hangi iş başlasın?")).toBeTruthy();
    expect(screen.getByText(isver.leadTheirs)).toBeTruthy();
    const rows = within(screen.getByRole("list", { name: "Ekipler" })).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain("Kendiliğinden çalışır.");
    expect(within(rows[0] as HTMLElement).getByRole("button", { name: "Dosya ekle" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Örnek teklif.*en çok 2 \$/ })).toBeTruthy();
    expect(within(rows[2] as HTMLElement).queryAllByRole("button")).toEqual([]);
    expect(screen.getByText("Yeni ekip, Ekipler sekmesinden kurulur.")).toBeTruthy();
  });

  it("leaves out the figure the data does not give", () => {
    render(
      <IsverView
        ours
        teams={[team("a", [{ id: "a", label: "Örnek iş", meta: null, press: () => {} }])]}
      />,
    );
    expect(screen.getByText(isver.leadOurs)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Örnek iş" }).textContent).toBe("Örnek iş");
  });

  it("moves between the job buttons with the arrow keys and presses with Enter", async () => {
    const user = userEvent.setup();
    const one = vi.fn();
    const two = vi.fn();
    render(<IsverView ours teams={[team("a", [job("bir", one)]), team("b", [job("iki", two)])]} />);
    const first = screen.getByRole("button", { name: /Örnek bir/ });
    const second = screen.getByRole("button", { name: /Örnek iki/ });
    first.focus();
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(second);
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(first);
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(second);
    await user.keyboard("{Enter}");
    expect(two).toHaveBeenCalledTimes(1);
    expect(one).not.toHaveBeenCalled();
  });
});

describe("İş ver on the bench", () => {
  for (const state of ISVER_STATES) {
    it(`draws ${state} as a window of 720 with the question`, async () => {
      render(
        <QueryClientProvider client={makeQueryClient()}>
          <IsverStage state={state} wide={false} />
        </QueryClientProvider>,
      );
      expect(await screen.findByText("Hangi iş başlasın?")).toBeTruthy();
      expect(screen.getByRole("dialog").getAttribute("aria-label")).toContain("İş ver");
      // No steps column and no side column.
      expect(document.querySelector("[data-plan]")).toBeNull();
    });
  }
  it("a Brain with no team but Beyin ekibi shows that one block", async () => {
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IsverStage state="brain-no-team" wide={false} />
      </QueryClientProvider>,
    );
    const rows = within(await screen.findByRole("list", { name: "Ekipler" })).getAllByRole(
      "listitem",
    );
    expect(rows.map((r) => r.querySelector("p")?.textContent)).toEqual(["Beyin ekibi"]);
  });
  it("the HQ state has the picker in the head", async () => {
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IsverStage state="hq" wide={false} />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("button", { name: /Beyin seç/ })).toBeTruthy();
  });
});

describe("İş ver presses", () => {
  const teams = {
    [`GET /api/brains/${BRAIN}/teams`]: [
      200,
      {
        teams: [
          { key: "beyin", mark: "BE", name: "Beyin ekibi", starts: ["upload"], open_jobs: 0 },
        ],
      },
    ],
  } as const;
  it("Dosya ekle closes İş ver and runs the verb add: the page's Ekle panel opens", async () => {
    const { user } = open(`/brains/${BRAIN}`, { ...signedIn, ...teams });
    await screen.findByRole("button", { name: "Araştır" });
    await user.keyboard("b");
    await user.click(await screen.findByRole("button", { name: "Dosya ekle" }));
    await waitFor(() => expect(screen.queryByText("Hangi iş başlasın?")).toBeNull());
    // The Ekle button of the page goes while its panel is open.
    await waitFor(() => expect(screen.queryByRole("button", { name: "Ekle" })).toBeNull());
  });
  it("Esc closes İş ver and nothing starts", async () => {
    const { user, calls } = open(`/brains/${BRAIN}`, { ...signedIn, ...teams });
    await screen.findByRole("button", { name: "Araştır" });
    await user.keyboard("b");
    await screen.findByText("Hangi iş başlasın?");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByText("Hangi iş başlasın?")).toBeNull());
    expect(calls.some((c) => c.call.startsWith("POST"))).toBe(false);
    expect(screen.queryByText("Araştırma · Örnek Danışmanlık")).toBeNull();
  });
});
