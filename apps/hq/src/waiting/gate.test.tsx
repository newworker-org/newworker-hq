// A3.2: a team's gate card. Its body shows the draft in one fixed form, and its four answers send the bodies the
// service takes (decideBodyFor for a gate). Örnek words only.

import { decideBodyFor, type GateView, gateView } from "@hq/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { type DecideBody, DecideForm } from "./DecideForm.js";

afterEach(cleanup);

const GATE: GateView = gateView.parse({
  team: "toplanti",
  team_name: "Toplantı",
  step: "grade",
  label: "Önerilen bilgiler onayınızla Beyne girer.",
  floor: ["Bir kişi hakkında bilgi var."],
  before: "Örnek: toplantı notu.",
  after: "Örnek: üç bilgi önerisi.",
  sources: ["Örnek toplantı notu"],
  score: 0.8,
  unsure: ["Örnek: tarih yazılmamış."],
  back_to: [
    { id: "debrief", label: "debriefer" },
    { id: "check", label: "checker" },
    { id: "grade", label: "grader" },
  ],
});

function setUp() {
  const sent: { body: DecideBody; decision: string }[] = [];
  render(
    <DecideForm
      kind="approve"
      fact={false}
      busy={false}
      message={null}
      gate={GATE}
      onSend={(body, decision) => sent.push({ body, decision })}
    />,
  );
  return { sent, user: userEvent.setup() };
}

const ok = (body: DecideBody) => decideBodyFor("approve", false, true).safeParse(body).success;

describe("a team's gate: four answers (A3.2)", () => {
  it("shows Onayla, Düzelt, Geri gönder and Reddet, and no plain dismiss", () => {
    setUp();
    for (const name of ["Onayla", "Düzelt", "Geri gönder", "Reddet"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    expect(screen.getAllByRole("button", { name: "Reddet" })).toHaveLength(1);
  });

  it("Onayla sends at once", async () => {
    const { sent, user } = setUp();
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    expect(sent).toEqual([{ body: { decision: "approve" }, decision: "approve" }]);
    expect(ok(sent[0]?.body as DecideBody)).toBe(true);
  });

  it("Düzelt opens the draft to edit; Gönder sends the edited draft", async () => {
    const { sent, user } = setUp();
    await user.click(screen.getByRole("button", { name: "Düzelt" }));
    const box = screen.getByRole("textbox", { name: "Taslağı düzeltin" });
    expect((box as HTMLTextAreaElement).value).toBe("Örnek: üç bilgi önerisi.");
    await user.clear(box);
    await user.type(box, "Örnek: iki bilgi önerisi.");
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect(sent).toEqual([
      { body: { decision: "fix", draft: "Örnek: iki bilgi önerisi." }, decision: "fix" },
    ]);
    expect(ok(sent[0]?.body as DecideBody)).toBe(true);
  });

  it("Geri gönder waits for a step and a note, then sends both", async () => {
    const { sent, user } = setUp();
    await user.click(screen.getByRole("button", { name: "Geri gönder" }));
    const go = screen.getByRole("button", { name: "Gönder" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    await user.click(screen.getByRole("radio", { name: "Toplantı özetçisi" }));
    expect(go.disabled).toBe(true);
    await user.type(screen.getByRole("textbox", { name: /Not/ }), "Örnek: yalnız 2025.");
    await user.click(go);
    expect(sent).toEqual([
      {
        body: { decision: "send_back", back_to: "debrief", note: "Örnek: yalnız 2025." },
        decision: "send_back",
      },
    ]);
    expect(ok(sent[0]?.body as DecideBody)).toBe(true);
  });

  it("Reddet waits for a reason; the note is optional", async () => {
    const { sent, user } = setUp();
    await user.click(screen.getByRole("button", { name: "Reddet" }));
    const go = screen.getByRole("button", { name: "Gönder" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    await user.click(screen.getByRole("radio", { name: "Yanlış okundu" }));
    await user.click(go);
    expect(sent).toEqual([{ body: { decision: "reject", reason: "misread" }, decision: "reject" }]);
    expect(ok(sent[0]?.body as DecideBody)).toBe(true);
  });

  it("picks nothing for the person, and keeps one filled button: Onayla is plain while a form is open", async () => {
    const { user } = setUp();
    const approve = screen.getByRole("button", { name: "Onayla" });
    const filled = approve.className;
    await user.click(screen.getByRole("button", { name: "Geri gönder" }));
    for (const r of screen.getAllByRole("radio"))
      expect(r.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("button", { name: "Onayla" }).className).not.toBe(filled);
    await user.click(screen.getByRole("button", { name: "Reddet" }));
    for (const r of screen.getAllByRole("radio"))
      expect(r.getAttribute("aria-checked")).toBe("false");
    // The reasons are said of a piece of work on a gate.
    expect(screen.getByRole("radio", { name: "Yanlış kişi ya da konu" })).toBeTruthy();
  });

  it("offers no Düzelt where no step after the gate reads it, and never cuts a long draft in silence", async () => {
    const sent: { body: DecideBody; decision: string }[] = [];
    render(
      <DecideForm
        kind="approve"
        fact={false}
        busy={false}
        message={null}
        gate={{ ...GATE, fix: false }}
        onSend={(body, decision) => sent.push({ body, decision })}
      />,
    );
    expect(screen.queryByRole("button", { name: "Düzelt" })).toBeNull();
    cleanup();
    const long = "Örnek uzun taslak. ".repeat(150);
    render(
      <DecideForm
        kind="approve"
        fact={false}
        busy={false}
        message={null}
        gate={{ ...GATE, after: long }}
        onSend={(body, decision) => sent.push({ body, decision })}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Düzelt" }));
    expect(
      (screen.getByRole("textbox", { name: "Taslağı düzeltin" }) as HTMLTextAreaElement).value,
    ).toBe(long);
    expect(screen.getByRole("status").textContent).toContain("en çok 2.000 karakter");
    expect((screen.getByRole("button", { name: "Gönder" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
