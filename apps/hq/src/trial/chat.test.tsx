import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Chat, Panel } from "./Chat.js";
import * as fake from "./fakeApi.js";

// The kit measures its viewport with ResizeObserver, which jsdom does not have.
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(fake, "ask").mockImplementation(async (q, onStep) => {
    onStep("Beyin okunuyor");
    return {
      answer_id: "ans_t1",
      known: [{ text: `Cevap: ${q}`, marks: [1] }],
      reading: "Örnek yorum.",
      sources: [{ n: 1, title: "Örnek kaynak" }],
    };
  });
});

describe("K1 trial", () => {
  it("shows five starters, then the answer arrives whole with its actions", async () => {
    const user = userEvent.setup();
    render(<Chat size="page" />);
    expect(
      screen.getAllByRole("button").filter((b) => fake.starters.includes(b.textContent ?? "")),
    ).toHaveLength(5);
    await user.type(screen.getByPlaceholderText("Bir şey sor"), "Merhaba{Enter}");
    await screen.findByText("BİLİNEN");
    for (const n of ["Kaydet", "Kopyala", "Yanlış işaretle", "Ayrıntılar"])
      expect(screen.getByRole("button", { name: new RegExp(n) })).toBeTruthy();
    expect(document.querySelector("[data-answer-id='ans_t1']")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "1 adım" }));
    expect(screen.getByText("Beyin okunuyor")).toBeTruthy();
  });

  it("single letters are dead while typing, alive outside", async () => {
    const user = userEvent.setup();
    const saved = vi.fn();
    render(<Chat size="page" onSaved={saved} />);
    const box = screen.getByPlaceholderText("Bir şey sor");
    await user.type(box, "Selam{Enter}");
    await screen.findByText("BİLİNEN");
    await user.type(box, "sss");
    expect(saved).not.toHaveBeenCalled();
    await act(async () => (document.activeElement as HTMLElement).blur());
    await user.keyboard("s");
    expect(saved).toHaveBeenCalledWith("ans_t1");
  });

  it("Escape in the input keeps the draft; Escape on the panel retracts it, reopening brings it back", async () => {
    const user = userEvent.setup();
    render(<Panel />);
    const box = screen.getByPlaceholderText("Bir şey sor") as HTMLTextAreaElement;
    await user.type(box, "taslak");
    await user.keyboard("{Escape}");
    const aside = document.querySelector("aside") as HTMLElement;
    await waitFor(() => expect(aside.dataset.open).toBe("false"));
    await user.click(screen.getByRole("button", { name: "ASK" }));
    expect(aside.dataset.open).toBe("true");
    expect((screen.getByPlaceholderText("Bir şey sor") as HTMLTextAreaElement).value).toBe(
      "taslak",
    );
  });
});
