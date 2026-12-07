import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  BudgetReached,
  Empty,
  Failed,
  Loading,
  ModelDown,
  NoAccess,
  NotSaved,
  PartlyDone,
  Working,
} from "./states.js";

describe("the nine other states, each one small shared part", () => {
  it("1 empty: says what would fill it, offers the one action, never blank", () => {
    render(<Empty what="Henüz kaynak yok." action={<button type="button">Ekle</button>} />);
    expect(screen.getByText("Henüz kaynak yok.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ekle" })).toBeTruthy();
  });

  it("2 loading: nothing at first, then one quiet line, no spinner", () => {
    vi.useFakeTimers();
    render(<Loading />);
    expect(screen.getByRole("status").textContent).toBe("");
    act(() => void vi.advanceTimersByTime(400));
    expect(screen.getByRole("status").textContent).toBe("Yükleniyor.");
  });

  it("3 working: what runs, the cost so far, and Durdur with no key (no key does it)", async () => {
    const stop = vi.fn();
    render(<Working what="Okunuyor: Örnek rapor" cost="$0.12" onStop={stop} />);
    expect(screen.getByText("Okunuyor: Örnek rapor")).toBeTruthy();
    expect(screen.getByText("Şu ana kadar $0.12")).toBeTruthy();
    const button = screen.getByRole("button", { name: /Durdur/ });
    expect(button.querySelector("[role=tooltip]")?.textContent).toBe("Durdur");
    await userEvent.click(button);
    expect(stop).toHaveBeenCalled();
  });

  it("3 working: no Durdur when nothing can be stopped", () => {
    render(<Working what="Okunuyor" cost="$0.01" />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("4 partly done: what is ready, what is not, and why", () => {
    render(<PartlyDone ready="12 sayfa" notReady="3 sayfa" why="Dosya bozuk." />);
    expect(screen.getByText("Hazır: 12 sayfa")).toBeTruthy();
    expect(screen.getByText("Hazır değil: 3 sayfa")).toBeTruthy();
    expect(screen.getByText("Neden: Dosya bozuk.")).toBeTruthy();
  });

  it("5 failed: what failed, what was kept, one button; the button keeps its place while it retries", async () => {
    const again = vi.fn();
    const { rerender } = render(
      <Failed what="Kaydedilemedi." kept="Yazdığınız duruyor." onRetry={again} />,
    );
    expect(screen.getByRole("alert").textContent).toBe("Kaydedilemedi.");
    expect(screen.getByText("Yazdığınız duruyor.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Yeniden dene" }));
    expect(again).toHaveBeenCalledTimes(1);
    rerender(<Failed what="Kaydedilemedi." onRetry={again} retrying />);
    await userEvent.click(screen.getByRole("button", { name: "Yeniden dene" }));
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("6 model down: reading works, asking waits, typed text stays", () => {
    render(<ModelDown />);
    expect(screen.getByText("Model şu an çalışmıyor.")).toBeTruthy();
    expect(screen.getByText(/Okuma ve bakma sürüyor/).textContent).toMatch(/Yazdığınız duruyor/);
  });

  it("7 budget reached: paid work pauses, free work goes on, a Yönetici can lift it", () => {
    render(<BudgetReached />);
    expect(screen.getByText("Bütçe doldu.")).toBeTruthy();
    expect(screen.getByText(/ücretsiz işler sürüyor.*Yönetici/i)).toBeTruthy();
  });

  it("8 no access: a locked outline and Erişim isteyin; lost sign-in says Giriş yapın", () => {
    const { container, rerender } = render(<NoAccess />);
    expect(screen.getByText("Erişim isteyin.")).toBeTruthy();
    expect(container.querySelector("svg")).toBeTruthy();
    rerender(<NoAccess signedOut />);
    expect(screen.getByText("Giriş yapın.")).toBeTruthy();
    expect(screen.getByText(/e-postanıza gelen kod/i)).toBeTruthy();
  });

  it("9 not saved: stays in sight, with a way to try again when there is one", async () => {
    const again = vi.fn();
    const { rerender } = render(<NotSaved />);
    expect(screen.getByRole("status").textContent).toBe("Kaydedilmedi");
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<NotSaved onRetry={again} />);
    await userEvent.click(screen.getByRole("button", { name: "Yeniden dene" }));
    expect(again).toHaveBeenCalled();
  });

  it("no message carries a code: nothing like an error name or a status number", () => {
    const { container } = render(
      <>
        <Empty what="Henüz bir şey yok." />
        <Failed what="HQ yanıt vermedi." onRetry={() => {}} />
        <ModelDown />
        <BudgetReached />
        <NoAccess />
        <NotSaved />
      </>,
    );
    expect(container.textContent).not.toMatch(/model_down|budget_reached|not_allowed|\b[45]\d\d\b/);
  });
});
