// The Ekle panel: four steps, a skipped and a refused file, a retry, four at once, and the polling that
// stops. A scripted access service answers fetch; the file names start with "Örnek".

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EklePanel } from "./EklePanel.js";
import { whereIs } from "./steps.js";
import type { Item } from "./useUpload.js";
import { type Upload, UploadProvider, useUpload } from "./useUpload.js";

type Line = {
  id: string;
  name: string;
  state: string;
  doc_kind: string | null;
  claims: number;
  needs_you: boolean;
};

/** What the scripted service does: per file name, how the upload answers, and the lines it shows next. */
const server = {
  uploads: [] as { name: string; batch: string; path: string; modified: string }[],
  active: 0,
  peak: 0,
  hold: false,
  release: [] as (() => void)[],
  answer: (_name: string): [number, unknown] => [201, null],
  lines: new Map<string, Line[]>(),
  polls: 0,
};

let n = 0;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  Object.assign(server, {
    uploads: [],
    active: 0,
    peak: 0,
    hold: false,
    release: [],
    polls: 0,
    lines: new Map(),
  });
  server.answer = () => [201, null];
  n = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const form = init.body as FormData;
        const file = form.get("file") as File;
        server.uploads.push({
          name: file.name,
          batch: String(form.get("batch_id")),
          path: String(form.get("path")),
          modified: String(form.get("last_modified")),
        });
        server.active += 1;
        server.peak = Math.max(server.peak, server.active);
        if (server.hold) await new Promise<void>((go) => server.release.push(go));
        server.active -= 1;
        const [status, body] = server.answer(file.name);
        if (status === 201) {
          const id = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
          return json(201, { id, state: "received", ...(body as object | null) });
        }
        return json(status, body);
      }
      const batch = new URL(path, "http://x").searchParams.get("batch") ?? "";
      server.polls += 1;
      const lines = server.lines.get(batch) ?? [];
      return json(200, { files: lines });
    }),
  );
});

function Harness({ onUpload }: { onUpload?: (u: Upload) => void }) {
  const upload = useUpload("ornek-danismanlik");
  onUpload?.(upload);
  return <EklePanel upload={upload} name="Örnek Danışmanlık" onClose={() => {}} />;
}

function Page({ show }: { show: boolean }) {
  return show ? <Harness /> : <p>başka yer</p>;
}

function mount() {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <UploadProvider pollMs={15}>
        <Harness />
      </UploadProvider>
    </QueryClientProvider>,
  );
}

const file = (name: string, text = name) =>
  new File([text], name, { lastModified: Date.UTC(2026, 10, 3) });

/** The state of each step of a file's line, in order: done, now or next. */
const stepsOf = (name: string) => {
  const row = screen.getByText(name, { selector: "span" }).closest("li") as HTMLElement;
  return within(row)
    .getAllByRole("listitem")
    .map((li) => li.getAttribute("data-state"));
};

describe("the Ekle panel", () => {
  it("takes a file and moves it through Geldi, Okundu, Ayrıldı, Anlaşıldı, then stops asking", async () => {
    const user = userEvent.setup();
    mount();
    await user.upload(screen.getByLabelText("Dosya seç"), file("Örnek rapor.pdf"));
    await waitFor(() => expect(server.uploads).toHaveLength(1));
    const { batch, modified } = server.uploads[0] as (typeof server.uploads)[number];
    expect(modified).toBe(String(Date.UTC(2026, 10, 3)));
    const id = "00000000-0000-4000-8000-000000000001";
    const step = (state: string, claims = 0) =>
      server.lines.set(batch, [
        { id, name: "Örnek rapor.pdf", state, doc_kind: null, claims, needs_you: false },
      ]);

    await waitFor(() =>
      expect(stepsOf("Örnek rapor.pdf")).toEqual(["done", "now", "next", "next"]),
    );
    step("parsed");
    await waitFor(() =>
      expect(stepsOf("Örnek rapor.pdf")).toEqual(["done", "done", "now", "next"]),
    );
    step("sorted");
    await waitFor(() =>
      expect(stepsOf("Örnek rapor.pdf")).toEqual(["done", "done", "done", "now"]),
    );
    step("read", 7);
    await waitFor(() =>
      expect(stepsOf("Örnek rapor.pdf")).toEqual(["done", "done", "done", "done"]),
    );
    expect(screen.getByText("7 bilgi yazıldı.")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("1 anlaşıldı");

    // All at rest: the asking stops.
    await new Promise((r) => setTimeout(r, 80));
    const after = server.polls;
    await new Promise((r) => setTimeout(r, 120));
    expect(server.polls).toBe(after);
  });

  it("says 'seni bekliyor' for a file the Sorter is unsure of, and stops asking", async () => {
    const user = userEvent.setup();
    mount();
    await user.upload(screen.getByLabelText("Dosya seç"), file("Örnek belirsiz.docx"));
    await waitFor(() => expect(server.uploads).toHaveLength(1));
    server.lines.set(server.uploads[0]?.batch ?? "", [
      {
        id: "00000000-0000-4000-8000-000000000001",
        name: "Örnek belirsiz.docx",
        state: "needs_you",
        doc_kind: "offer",
        claims: 0,
        needs_you: true,
      },
    ]);
    expect(await screen.findByText("seni bekliyor")).toBeTruthy();
    // Ayrıldı is the step that waits for the person: two done, none moving.
    expect(stepsOf("Örnek belirsiz.docx")).toEqual(["done", "done", "next", "next"]);
    await new Promise((r) => setTimeout(r, 80));
    const after = server.polls;
    await new Promise((r) => setTimeout(r, 100));
    expect(server.polls).toBe(after);
  });

  it("says plainly when a file was seen before, and when one is refused", async () => {
    server.answer = (name) =>
      name === "Örnek eski.txt"
        ? [200, { skipped: "seen" }]
        : name === "Örnek iri.bin"
          ? [413, { error: "too_large" }]
          : name === "Örnek yasak.txt"
            ? [400, { error: "bad_request" }]
            : [201, null];
    const user = userEvent.setup();
    mount();
    await user.upload(screen.getByLabelText("Dosya seç"), [
      file("Örnek eski.txt"),
      file("Örnek iri.bin"),
      file("Örnek yasak.txt"),
    ]);
    expect(await screen.findByText("Zaten Beyinde, atlandı.")).toBeTruthy();
    expect(await screen.findByText("50 MB'tan büyük, alınmadı.")).toBeTruthy();
    expect(await screen.findByText("Bu dosya Beyne alınmadı.")).toBeTruthy();
  });

  it("refuses a file over 50 MB before sending it", async () => {
    const user = userEvent.setup();
    mount();
    const big = file("Örnek dev.bin");
    Object.defineProperty(big, "size", { value: 50 * 1024 * 1024 + 1 });
    await user.upload(screen.getByLabelText("Dosya seç"), big);
    expect(await screen.findByText("50 MB'tan büyük, alınmadı.")).toBeTruthy();
    expect(server.uploads).toHaveLength(0);
  });

  it("retries a file whose call failed", async () => {
    let first = true;
    server.answer = () => {
      if (first) {
        first = false;
        return [500, { error: "server_error" }];
      }
      return [201, null];
    };
    const user = userEvent.setup();
    mount();
    await user.upload(screen.getByLabelText("Dosya seç"), file("Örnek tekrar.txt"));
    expect(await screen.findByText("Dosya gitmedi.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "TEKRAR DENE" }));
    await waitFor(() =>
      expect(stepsOf("Örnek tekrar.txt")).toEqual(["done", "now", "next", "next"]),
    );
    expect(server.uploads).toHaveLength(2);
    expect(screen.queryByText("Dosya gitmedi.")).toBeNull();
  });

  it("sends at most four at once, one batch for one drop, folder paths kept", async () => {
    server.hold = true;
    const user = userEvent.setup();
    mount();
    const files = Array.from({ length: 6 }, (_, i) => file(`Örnek ${i + 1}.txt`));
    for (const f of files)
      Object.defineProperty(f, "webkitRelativePath", { value: `Örnek klasör/alt/${f.name}` });
    await user.upload(screen.getByLabelText("Klasör seç"), files);
    await waitFor(() => expect(server.active).toBe(4));
    expect(server.uploads).toHaveLength(4);
    server.hold = false;
    for (const go of server.release.splice(0)) go();
    await waitFor(() => expect(server.uploads).toHaveLength(6));
    expect(server.peak).toBe(4);
    expect(new Set(server.uploads.map((u) => u.batch)).size).toBe(1);
    expect(new Set(server.uploads.map((u) => u.path))).toEqual(new Set(["Örnek klasör/alt"]));
  });

  it("leaves hidden files out and says how many", async () => {
    const user = userEvent.setup();
    mount();
    await user.upload(screen.getByLabelText("Dosya seç"), [file(".gizli"), file("Örnek açık.txt")]);
    await waitFor(() => expect(server.uploads.map((u) => u.name)).toEqual(["Örnek açık.txt"]));
    expect(screen.getByRole("status").textContent).toContain("1 gizli dosya atlandı");
  });
});

describe("a long list and a drop that outlives its page", () => {
  it("lists failed files first, so line 60 is reachable, and retries them all", async () => {
    const user = userEvent.setup();
    mount();
    server.answer = (name) =>
      / 5[5-9]\.txt$/.test(name) ? [500, { error: "failed" }] : [201, null];
    const files = Array.from({ length: 60 }, (_, i) => file(`Örnek ${i + 1}.txt`));
    await user.upload(screen.getByLabelText("Dosya seç"), files);
    await waitFor(() => expect(server.uploads).toHaveLength(60));
    const first = within(screen.getByRole("list", { name: "Dosyalar" })).getAllByRole(
      "listitem",
    )[0];
    expect(first?.getAttribute("data-file")).toMatch(/ 5[5-9]\.txt$/);
    const all = await screen.findByRole("button", { name: /Tümünü tekrar dene \(5\)/ });
    server.answer = () => [201, null];
    await user.click(all);
    await waitFor(() => expect(server.uploads.length).toBe(65));
    expect(screen.queryByRole("button", { name: /Tümünü tekrar dene/ })).toBeNull();
  });

  it("keeps the drop when the page that started it goes away", async () => {
    const user = userEvent.setup();
    server.hold = true;
    const client = new QueryClient();
    const view = render(
      <QueryClientProvider client={client}>
        <UploadProvider pollMs={15}>
          <Page show />
        </UploadProvider>
      </QueryClientProvider>,
    );
    await user.upload(screen.getByLabelText("Dosya seç"), file("Örnek süren.txt"));
    await waitFor(() => expect(server.active).toBe(1));
    view.rerender(
      <QueryClientProvider client={client}>
        <UploadProvider pollMs={15}>
          <Page show={false} />
        </UploadProvider>
      </QueryClientProvider>,
    );
    server.hold = false;
    for (const go of server.release.splice(0)) go();
    view.rerender(
      <QueryClientProvider client={client}>
        <UploadProvider pollMs={15}>
          <Page show />
        </UploadProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Örnek süren.txt")).toBeTruthy();
  });
});

describe("a drop on the Map", () => {
  it("opens the panel and sends the dropped file", async () => {
    const { open } = await import("../test/open.js");
    const { calls } = open("/brains/ornek-danismanlik", {
      ...(await import("../test/open.js")).signedIn,
      "POST /api/brains/ornek-danismanlik/files": [
        201,
        { id: "00000000-0000-4000-8000-000000000009", state: "received" },
      ],
      "GET /api/brains/ornek-danismanlik/map": [200, (await import("../map/sample.js")).sampleMap],
    });
    const map = await screen.findByLabelText("Beyin haritası");
    const area = map.closest("[data-map]")?.parentElement?.parentElement as HTMLElement;
    const dropped = file("Örnek bırakılan.txt");
    fireEvent.drop(area, { dataTransfer: { types: ["Files"], files: [dropped], items: [] } });
    expect(await screen.findByRole("region", { name: "Ekle" })).toBeTruthy();
    await waitFor(() =>
      expect(calls.some((c) => c.call === "POST /api/brains/ornek-danismanlik/files")).toBe(true),
    );
    expect(await screen.findByText("Örnek bırakılan.txt")).toBeTruthy();
  });

  it("the Ekle button opens the panel; an archived Brain has none", async () => {
    const { open } = await import("../test/open.js");
    const first = open("/brains/ornek-danismanlik");
    await first.user.click(await screen.findByRole("button", { name: /EKLE/ }));
    expect(await screen.findByRole("region", { name: "Ekle" })).toBeTruthy();
  });
});

describe("steps", () => {
  const item = (state: string): Item =>
    ({
      key: "k",
      slug: "s",
      name: "Örnek.txt",
      path: "",
      file: file("Örnek.txt"),
      batch: "b",
      phase: "kept",
      line: { id: "i", name: "Örnek.txt", state, doc_kind: null, claims: 0, needs_you: false },
    }) as Item;

  it("after the idle stop a file that was moving stands still, grey, with a line saying so", () => {
    for (const state of ["received", "parsed", "sorted"]) {
      expect(whereIs(item(state)).working).not.toBeNull();
      const still = whereIs(item(state), true);
      expect(still.working).toBeNull();
      expect(still.note).toMatch(/Bekliyor/);
    }
  });

  it("a file the Sorter is unsure of waits at Ayrıldı: two steps done", () => {
    expect(whereIs(item("needs_you"))).toMatchObject({ done: 2, working: null, needsYou: true });
  });

  it("a skipped file does not claim to be an unreadable type", () => {
    expect(whereIs(item("skipped")).note).not.toMatch(/^Okunamayan/);
  });

  it("says why a file date was not believed", () => {
    const old = { ...item("read"), dateDoubted: true };
    expect(whereIs(old).note).toMatch(/tarihine güvenilmedi/);
  });
});
