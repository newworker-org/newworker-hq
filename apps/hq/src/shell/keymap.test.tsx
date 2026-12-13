// The key map lists only keys that work (S11), and no Tip promises a key that does nothing.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { KeyMap } from "./KeyMap.js";
import { KeyboardProvider, useVerb } from "./keyboard.js";
import { FRAME_KEYS, VERBS } from "./keys.js";
import { PanelProvider } from "./panel.js";

function Screen({ keep, copy }: { keep?: () => void; copy?: () => void }) {
  useVerb("keep", () => keep?.(), keep !== undefined);
  useVerb("copy", () => copy?.(), copy !== undefined);
  return <p>Ekran</p>;
}

function show(props: { keep?: () => void; copy?: () => void }) {
  const root = createRootRoute({
    component: () => (
      <PanelProvider>
        <KeyboardProvider>
          <Screen {...props} />
          <KeyMap />
        </KeyboardProvider>
      </PanelProvider>
    ),
  });
  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  return userEvent.setup();
}

describe("the key map", () => {
  it("with no handler it lists no verb and draws no head for one", async () => {
    const user = show({});
    await screen.findByText("Ekran");
    await user.keyboard("?");
    const map = await screen.findByRole("dialog", { name: "Tuşlar" });
    for (const verb of VERBS) expect(within(map).queryByText(verb.name)).toBeNull();
    expect(within(map).queryByText("Sık kullanılan")).toBeNull();
    expect(within(map).queryByText("Daha")).toBeNull();
    // The frame's own keys stay.
    for (const key of FRAME_KEYS) expect(within(map).getByText(key.name)).toBeTruthy();
  });

  it("lists exactly the verbs a screen handles, and each listed key runs its handler", async () => {
    const keep = vi.fn();
    const copy = vi.fn();
    const user = show({ keep, copy });
    await screen.findByText("Ekran");
    await user.keyboard("?");
    const map = await screen.findByRole("dialog", { name: "Tuşlar" });
    const rows = within(map)
      .getAllByRole("listitem")
      .map((li) => li.textContent ?? "");
    const verbRows = rows.filter((r) => VERBS.some((v) => r.startsWith(v.name)));
    expect(verbRows.sort()).toEqual(["Kopyalac", "Saklak"]);
    expect(within(map).queryByText("Daha")).toBeNull();
    await user.keyboard("{Escape}");
    await user.keyboard("k");
    await user.keyboard("c");
    expect(keep).toHaveBeenCalledTimes(1);
    expect(copy).toHaveBeenCalledTimes(1);
  });
});

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.(tsx?|ts)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

describe("a tip never promises a dead key", () => {
  it("every literal keys of a tip or a header button in the app is a frame key, `,`, `/`, `Esc`, or the key of a verb that has a useVerb call", () => {
    // All of apps/hq/src, not only the shell: the tips of ask/ and ui/ are the ones that went dead.
    const files = sources(join(import.meta.dirname, ".."));
    const text = files.map((f) => readFileSync(f, "utf8")).join("\n");
    const handled = new Set([...text.matchAll(/useVerb\(\s*"([\w-]+)"/g)].map((m) => m[1]));
    const allowed = new Set<string>([",", "/", "Esc", ...FRAME_KEYS.map((k) => k.key)]);
    for (const v of VERBS) if (handled.has(v.id)) allowed.add(v.key);
    // Every literal keys="x" on any element (a pass-through prop is a literal where it is given).
    const promised = [...text.matchAll(/\bkeys="([^"]+)"/g)].map((m) => m[1] as string);
    // A <Tip keys={...}> that is not a literal hides its key from this scan: only the one known
    // pass-through (the header button of the conversation) may do it.
    const hidden = [...text.matchAll(/<Tip\b[^>]*?\bkeys=\{([^}]*)\}/g)].map((m) => m[1]);
    expect(hidden).toEqual(["keys"]);
    // Pin the reach (the "," tip left with the Sor bar, B4): if the scan shrinks back to one folder, these fail. ("k", Sakla, left the row
    // under an answer for its "…" menu in SW5, so it has no tip; its verb is still handled below.)
    expect(promised).toEqual(expect.arrayContaining(["c", "Esc", "/"]));
    expect(handled.has("keep")).toBe(true);
    expect(promised.filter((k) => !allowed.has(k))).toEqual([]);
  });
});
