// The switch that holds level 3 text back, in the company window (H1c). fetch answers with
// invented Örnek data in the shapes of the contract.

import { type BrainCard, brainReply, privacyReply } from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, signedIn } from "../test/open.js";

const cust: BrainCard = {
  ...sample.brains[4],
  slug: "ornek-tekstil",
  name: "Örnek Tekstil",
  phase: "P3",
  hold_level3: false,
} as BrainCard;

const OFF =
  "Kapalı: kişisel veriler (kimlik, IBAN, telefon, e-posta, plaka, kart) maskelenerek gönderilir.";
const ON = "Açık: bu Beyinden modele 3. düzey ve üstü metin gitmez.";
const ON_MORE =
  "Şimdilik bu Beynin model işleri, kapatılana dek bekler; dosyalar saklanır ve aramada bulunur.";

/** A server of one Brain that keeps its switch, and refuses the post with `refuse` when given. */
function server(refuse?: { status: number; error: string }) {
  let on = false;
  return {
    "GET /api/brains/ornek-tekstil": () =>
      new Response(
        JSON.stringify(brainReply.parse({ ...sample.brain, brain: { ...cust, hold_level3: on } })),
        { status: 200 },
      ),
    "POST /api/brains/ornek-tekstil/privacy": (init?: RequestInit) => {
      if (refuse)
        return new Response(JSON.stringify({ error: refuse.error }), { status: refuse.status });
      on = (JSON.parse(String(init?.body)) as { hold_level3: boolean }).hold_level3;
      return new Response(JSON.stringify(privacyReply.parse({ hold_level3: on })), { status: 200 });
    },
  } as const;
}

const replies = (more: ReturnType<typeof server>) =>
  ({
    ...signedIn,
    "GET /api/brains": [200, { brains: [...sample.brains.filter((b) => b.id !== cust.id), cust] }],
    ...more,
    "GET /api/queue?state=open&limit=50": [200, { items: [], next: null }],
    "GET /api/queue?state=open&brain=ornek-tekstil&limit=50": [200, { items: [], next: null }],
  }) as const;

// The company card is a tile of the band (frame/Band.tsx).
const bar = () => document.querySelector("[data-band]") as HTMLElement;
async function openWindow(more: ReturnType<typeof server>) {
  const app = open("/brains/ornek-tekstil", replies(more));
  await headingIs("Örnek Tekstil");
  await app.user.click(within(bar()).getByRole("button", { name: "Şirket kartı" }));
  const win = await screen.findByRole("dialog", { name: "Örnek Tekstil" });
  await within(win).findByRole("region", { name: "Kim" });
  return { ...app, win };
}
const posts = (app: { calls: { call: string; body: unknown }[] }) =>
  app.calls.filter((c) => c.call === "POST /api/brains/ornek-tekstil/privacy");

describe("the level 3 switch in the company window", () => {
  it("shows in Biz and not in Onlar; off shows the off line", async () => {
    const { win } = await openWindow(server());
    const section = await within(win).findByRole("region", { name: "Kişisel veri ve model" });
    expect(within(section).getByRole("heading", { name: "Kişisel veri ve model" })).toBeTruthy();
    const box = within(section).getByRole("checkbox", { name: "3. düzey metni modele gönderme" });
    expect((box as HTMLInputElement).checked).toBe(false);
    expect(within(section).getByText(OFF)).toBeTruthy();
  });

  it("is not in the Onlar view", async () => {
    const { user } = await openWindow(server());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(within(screen.getByRole("banner")).getByRole("button", { name: "Onlar" }));
    // In Onlar there is no band: the Brain's name opens the card.
    expect(bar()).toBeNull();
    await user.click(
      within(screen.getByRole("banner")).getByRole("button", {
        name: /Örnek Tekstil: şirket kartı/,
      }),
    );
    const win = await screen.findByRole("dialog", { name: "Örnek Tekstil" });
    await within(win).findByRole("region", { name: "Kim" });
    expect(within(win).queryByRole("region", { name: "Kişisel veri ve model" })).toBeNull();
  });

  it("is not drawn when the service does not send the switch", async () => {
    const { hold_level3: _left, ...without } = cust;
    const { win } = await openWindow({
      ...server(),
      "GET /api/brains/ornek-tekstil": () =>
        new Response(JSON.stringify(brainReply.parse({ ...sample.brain, brain: without })), {
          status: 200,
        }),
    });
    expect(within(win).queryByRole("region", { name: "Kişisel veri ve model" })).toBeNull();
    expect(within(win).queryByRole("checkbox")).toBeNull();
  });

  it("pressing on posts true once and shows the on line after the refresh; off asks first", async () => {
    const app = await openWindow(server());
    const { win, user } = app;
    const box = await within(win).findByRole("checkbox", {
      name: "3. düzey metni modele gönderme",
    });
    await user.click(box);
    await within(win).findByText(ON);
    expect(within(win).getByText(ON_MORE)).toBeTruthy();
    expect(within(win).queryByText(OFF)).toBeNull();
    expect(posts(app)).toHaveLength(1);
    expect(posts(app)[0]?.body).toEqual({ hold_level3: true });
    expect((box as HTMLInputElement).checked).toBe(true);

    // Off asks in place; Vazgeç posts nothing.
    await user.click(box);
    expect(
      within(win).getByText("Kapatınca 3. düzey metin yeniden modele gidebilir."),
    ).toBeTruthy();
    expect(document.activeElement).toBe(within(win).getByRole("button", { name: "Vazgeç" }));
    await user.click(within(win).getByRole("button", { name: "Vazgeç" }));
    expect(document.activeElement).toBe(box);
    expect(
      within(win).queryByText("Kapatınca 3. düzey metin yeniden modele gidebilir."),
    ).toBeNull();
    expect(posts(app)).toHaveLength(1);
    expect((box as HTMLInputElement).checked).toBe(true);

    // Kapat posts false.
    await user.click(box);
    await user.click(
      within(within(win).getByRole("group", { name: "Onay" })).getByRole("button", {
        name: "Kapat",
      }),
    );
    await within(win).findByText(OFF);
    expect(document.activeElement).toBe(box);
    expect(posts(app)).toHaveLength(2);
    expect(posts(app)[1]?.body).toEqual({ hold_level3: false });
    expect((box as HTMLInputElement).checked).toBe(false);
  });

  it("while the post runs the switch is disabled and says so; two quick presses post once", async () => {
    let release: () => void = () => {};
    const base = server();
    const app = await openWindow({
      ...base,
      "POST /api/brains/ornek-tekstil/privacy": async (init?: RequestInit) => {
        await new Promise<void>((done) => {
          release = done;
        });
        return base["POST /api/brains/ornek-tekstil/privacy"](init);
      },
      // The test helper answers a promise too; the server's own type says a Response.
    } as unknown as ReturnType<typeof server>);
    const box = (await within(app.win).findByRole("checkbox", {
      name: "3. düzey metni modele gönderme",
    })) as HTMLInputElement;
    await app.user.click(box);
    await app.user.click(box);
    expect(box.disabled).toBe(true);
    expect(within(app.win).getByRole("status").textContent).toBe("Kaydediliyor");
    release();
    await within(app.win).findByText(ON);
    await waitFor(() => expect(box.disabled).toBe(false));
    expect(within(app.win).queryByRole("status")).toBeNull();
    expect(posts(app)).toHaveLength(1);
  });

  it("after a 200 the switch shows the new value even when reading the Brain again fails", async () => {
    const base = server();
    let posted = false;
    const app = await openWindow({
      ...base,
      "GET /api/brains/ornek-tekstil": () =>
        posted
          ? new Response(JSON.stringify({ error: "server_error" }), { status: 500 })
          : base["GET /api/brains/ornek-tekstil"](),
      "POST /api/brains/ornek-tekstil/privacy": (init?: RequestInit) => {
        posted = true;
        return base["POST /api/brains/ornek-tekstil/privacy"](init);
      },
    });
    const box = await within(app.win).findByRole("checkbox", {
      name: "3. düzey metni modele gönderme",
    });
    await app.user.click(box);
    await within(app.win).findByText(ON);
    await waitFor(() => expect((box as HTMLInputElement).disabled).toBe(false));
    expect((box as HTMLInputElement).checked).toBe(true);
    expect(posts(app)).toHaveLength(1);
  });

  it("403 shows its line and the switch goes back; 409 and anything else have their lines", async () => {
    for (const [refuse, line] of [
      [{ status: 403, error: "not_allowed" }, "Bu ayarı yalnızca 4. düzey kişiler değiştirebilir."],
      [{ status: 409, error: "brain_archived" }, "Arşivdeki bir Beyinde değiştirilemez."],
      [{ status: 500, error: "server_error" }, "Kaydedilemedi. Yeniden deneyin."],
    ] as const) {
      const app = await openWindow(server(refuse));
      const { win, user } = app;
      const box = await within(win).findByRole("checkbox", {
        name: "3. düzey metni modele gönderme",
      });
      await user.click(box);
      expect((await within(win).findByRole("alert")).textContent).toBe(line);
      expect((box as HTMLInputElement).checked).toBe(false);
      expect((box as HTMLInputElement).disabled).toBe(false);
      expect(within(win).getByText(OFF)).toBeTruthy();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      document.body.innerHTML = "";
    }
  });
});
