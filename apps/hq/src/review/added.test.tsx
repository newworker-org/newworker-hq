// "Ne kattı" alone: each bilgi line says which kept number it is. The total line is `facts`, the line
// that went in without waiting is `facts:live`; nothing else on it is a bilgi figure.

import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeQueryClient } from "../api/queries.js";
import { Added } from "./Added.js";

const show = (counts: Record<string, number>) =>
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <Added slug="ornek-danismanlik" counts={counts} />
    </QueryClientProvider>,
  );

describe("Ne kattı", () => {
  it("shows facts in the total line and facts:live in its own line, and no other bilgi figure", () => {
    show({ files: 2, pages: 9, facts: 10, "facts:live": 7 });
    const part = screen.getByRole("region", { name: "Ne kattı" });
    expect(within(part).getByText("2 dosya, 9 sayfa, 10 bilgi")).toBeTruthy();
    expect(within(part).getByText(/^7 bilgi onay beklemeden/)).toBeTruthy();
    const figures = (part.textContent ?? "").match(/\d[\d.]* bilgi/g) ?? [];
    expect(figures).toEqual(["10 bilgi", "7 bilgi"]);
  });

  it("counts no boşluk: a drop has no kept boşluk key (only the kind Kapanan boşluk)", () => {
    show({ facts: 10, "facts:live": 7, "area:M": 4 });
    const text = screen.getByRole("region", { name: "Ne kattı" }).textContent ?? "";
    expect(text).not.toMatch(/\d[\d.]* boşluk/i);
  });
});
