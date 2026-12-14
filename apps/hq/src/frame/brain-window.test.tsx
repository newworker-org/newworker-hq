// The Brain window's two tabs: Şirket kartı read only (and its one seam), and Yol's history.

import type { CompanyCard, PhaseItem, PhaseMove } from "@hq/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../api/client.js";
import { englishIn } from "../test/english.js";
import { type CardFieldBody, type CardTagBody, KartBody, mayEditCard } from "./KartTab.js";
import { sampleCard } from "./sampleCard.js";
import { daysSince, passedDays, roadHistory, sinceWords } from "./yol.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const me = { id: id(1), name: "Örnek Kişi" };
const move = (
  n: number,
  from: PhaseMove["from"],
  to: PhaseMove["to"],
  at: string,
  rest = {},
): PhaseMove => ({
  id: id(100 + n),
  at,
  from,
  to,
  missing: [],
  by: me,
  note: null,
  ...rest,
});
const NOW = new Date(2026, 11, 13, 12).getTime();

describe("Yol's history, built from the moves and the ticks", () => {
  const moves = [
    move(3, "P2", "P3", "2026-12-07T09:00:00"),
    move(2, "P1", "P2", "2026-11-18T09:00:00", { missing: ["p1-veri"] }),
    move(1, "P0", "P1", "2026-11-03T09:00:00", { by: null }),
  ];
  it("gives the day under each passed phase and the days of the current one", () => {
    expect(passedDays(moves, "P3")).toEqual(["3 Kas", "18 Kas", "7 Ara"]);
    expect(sinceWords(moves, "P3", NOW)).toBe("6 gündür");
    expect(daysSince("2026-12-13T01:00:00", NOW)).toBe(0);
    // No move says it: nothing is invented.
    expect(passedDays([], "P2")).toEqual([null, null]);
    expect(sinceWords([], "P2", NOW)).toBeNull();
  });
  it("lists moves and the current gate's ticks, newest first, with who", () => {
    const items: PhaseItem[] = [
      {
        id: "p3-yukleme",
        auto: true,
        exam: false,
        tick: { by: null, at: "2026-12-09T09:00:00", source: null },
      },
      {
        id: "p3-anladik",
        auto: false,
        exam: false,
        tick: { by: me, at: "2026-12-10T09:00:00", source: null },
      },
      { id: "p3-sorular", auto: true, exam: false, tick: null },
    ];
    const rows = roadHistory(moves, items, "P3", me.id);
    expect(rows.map((r) => [r.day, r.what, r.who])).toEqual([
      ["10 Ara", "“Anladığımız şu” sayfası onaylandı · işaretlendi", "siz"],
      ["9 Ara", "Yükleme bitti · işaretlendi", "sistem"],
      ["7 Ara", "Yükleniyor aşamasına geçti", "siz"],
      ["18 Kas", "Açıldı aşamasına geçti · eksiklerle", "siz"],
      ["3 Kas", "Görüşüldü aşamasına geçti", "sistem"],
    ]);
  });
});

describe("Şirket kartı", () => {
  const card = sampleCard("Örnek Tekstil");
  it("is read only: no pencil, no field, no add, no remove", () => {
    render(<KartBody card={card} view="their" slug="ornek-tekstil" />);
    expect(document.querySelector("svg.lucide-pencil, input, textarea")).toBeNull();
    expect(screen.queryByText(/Alan ekle|Etiket$/)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("shows every value whole; only a long paragraph folds to three lines, with Tümü (14 Dec)", async () => {
    const sentence =
      "Örnek Lojistik Kocaeli'de üç depo işletir ve on dört ülkeye düzenli sefer yapar.";
    const paragraph = `${sentence} `.repeat(5).trim();
    const who = card.groups.find((g) => g.key === "who");
    const long = {
      ...card,
      groups: card.groups.map((g) =>
        g === who
          ? {
              ...g,
              fields: [
                { label: "Adres", value: sentence, state: "found" as const },
                { label: "Not", value: paragraph, state: "found" as const },
              ],
            }
          : g,
      ),
    };
    render(<KartBody card={long} view="their" slug="x" />);
    const short = screen.getByText(sentence);
    expect(short.className).not.toMatch(/truncate|line-clamp/);
    const para = screen.getByText(paragraph);
    expect(para.className).toContain("line-clamp-3");
    await userEvent.setup().click(screen.getByRole("button", { name: "Tümü" }));
    expect(screen.getByText(paragraph).className).not.toContain("line-clamp");
    expect(screen.getByRole("button", { name: "Kısalt" })).toBeTruthy();
  });
  it("has no Bizim için in the Onlar view", () => {
    render(
      <KartBody
        card={{ ...card, for_us: [{ label: "Not", value: "Örnek not" }] }}
        view="their"
        slug="x"
      />,
    );
    expect(screen.queryByRole("region", { name: "Bizim için" })).toBeNull();
  });
  it("the seam: given onEdit, a row is a button and the press hands the field over", async () => {
    const onEdit = vi.fn();
    render(<KartBody card={card} view="their" slug="x" onEdit={onEdit} />);
    const kim = screen.getByRole("region", { name: "Kim" });
    await userEvent.setup().click(within(kim).getAllByRole("button")[0] as HTMLElement);
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ group: "who" }));
  });
  it("is edited by our founders and engineers in the Biz view only", () => {
    expect(mayEditCard("founder", "our")).toBe(true);
    expect(mayEditCard("engineer", "our")).toBe(true);
    expect(mayEditCard("founder", "their")).toBe(false);
    expect(mayEditCard("customer", "our")).toBe(false);
    expect(mayEditCard(undefined, "our")).toBe(false);
  });
});

/** The Biz view draws the hold switch, which asks the query client. */
const inQuery = (node: ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {node}
  </QueryClientProvider>
);

/** The card as the service gives it back: a new field stands once it is written. */
function Held({
  card,
  onSave,
}: {
  card: CompanyCard;
  onSave: (body: CardFieldBody) => Promise<void>;
}) {
  const [now, setNow] = useState(card);
  return (
    <KartBody
      card={now}
      view="our"
      slug="x"
      onSave={async (body) => {
        await onSave(body);
        setNow((c) => ({
          ...c,
          groups: c.groups.map((g) =>
            g.key === body.group && body.value !== null && body.value !== undefined
              ? {
                  ...g,
                  fields: [
                    ...g.fields,
                    { label: body.label, value: body.value, state: "ours" as const },
                  ],
                }
              : g,
          ),
        }));
      }}
    />
  );
}

describe("Şirket kartı by hand (F6, on F5.8)", () => {
  const card = sampleCard("Örnek Tekstil");
  const setup = (onSave = vi.fn(async (_body: CardFieldBody) => {})) => {
    const keys = vi.fn();
    render(
      inQuery(
        // The window part closes on an Escape nobody prevented: the spy stands in for it.
        // biome-ignore lint/a11y/noStaticElementInteractions: the test's stand-in for the window
        <div onKeyDown={(e) => keys(e.key, e.defaultPrevented)}>
          <KartBody card={card} view="our" slug="x" onSave={onSave} />
        </div>,
      ),
    );
    return { onSave, keys, user: userEvent.setup() };
  };
  const field = () => document.querySelector("[data-editing] input") as HTMLInputElement;

  it("a press turns the value into a field in place, its text selected; Enter saves as Bizden", async () => {
    const { onSave, user } = setup();
    await user.click(screen.getByRole("button", { name: /^Ciro: /u }));
    expect(field().value).toBe("Orta ölçek");
    expect(field().selectionStart).toBe(0);
    expect(field().selectionEnd).toBe("Orta ölçek".length);
    await user.keyboard("Büyük ölçek{Enter}");
    expect(onSave).toHaveBeenCalledWith({
      group: "shape",
      label: "Ciro",
      value: "Büyük ölçek",
      state: "ours",
    });
    expect(await screen.findByText("Kaydedildi")).toBeTruthy();
  });

  it("Geri al writes back what stood, exactly", async () => {
    const { onSave, user } = setup();
    await user.click(screen.getByRole("button", { name: /^Kuruluş: /u }));
    await user.keyboard("1988{Enter}");
    await user.click(await screen.findByRole("button", { name: "Geri al" }));
    expect(onSave).toHaveBeenLastCalledWith({
      group: "who",
      label: "Kuruluş",
      value: "1987",
      state: "confirmed",
    });
  });

  it("a found value written over says Kaydedildi with no Geri al: it cannot be found again by hand", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: /^Grup: /u }));
    await user.keyboard("Örnek Grup{Enter}");
    expect(await screen.findByText("Kaydedildi")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
  });

  it("reads the value out with the label, and gives the focus back to the row after Enter", async () => {
    const { user } = setup();
    const row = screen.getByRole("button", { name: "Ciro: Orta ölçek, düzenle" });
    await user.click(row);
    await user.keyboard("Büyük{Enter}");
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Ciro: /);
  });

  it("a pasted line break becomes a space; an empty value removes nothing", async () => {
    const { onSave, user } = setup();
    await user.click(screen.getByRole("button", { name: /^Kendi sözleriyle: / }));
    await user.paste("Önce güven,\n\tsonra iş.");
    await user.keyboard("{Enter}");
    expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ group: "voice", value: "Önce güven, sonra iş." }),
    );
    await user.click(screen.getByRole("button", { name: /^Büyüme: / }));
    await user.keyboard("{Backspace}{Enter}");
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("a slow save does not end an edit the reader has moved on to", async () => {
    let done: () => void = () => {};
    const onSave = vi.fn(() => new Promise<void>((ok) => (done = ok)));
    const { user } = setup(onSave);
    await user.click(screen.getByRole("button", { name: /^Ciro: / }));
    await user.keyboard("Büyük{Enter}");
    await user.click(screen.getByRole("button", { name: /^Ülke: / }));
    await act(async () => done());
    expect(document.querySelector("[data-editing] input")).toBeTruthy();
  });

  it("Esc leaves the value as it was, at once, and the window does not close", async () => {
    const { onSave, keys, user } = setup();
    await user.click(screen.getByRole("button", { name: /^Ciro: /u }));
    await user.keyboard("başka{Escape}");
    expect(document.querySelector("[data-editing]")).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^Ciro: /u }).textContent).toBe("Orta ölçek");
    expect(keys).not.toHaveBeenCalledWith("Escape", false);
  });

  it("+ Alan ekle writes a new field, and Geri al removes it", async () => {
    const onSave = vi.fn(async (_body: CardFieldBody) => {});
    render(inQuery(<Held card={card} onSave={onSave} />));
    const user = userEvent.setup();
    const kim = screen.getByRole("region", { name: "Kim" });
    await user.click(within(kim).getByRole("button", { name: "+ Alan ekle" }));
    await user.keyboard("Vergi dairesi{Enter}Örnek{Enter}");
    expect(onSave).toHaveBeenCalledWith({
      group: "who",
      label: "Vergi dairesi",
      value: "Örnek",
      state: "ours",
    });
    await user.click(await screen.findByRole("button", { name: "Geri al" }));
    expect(onSave).toHaveBeenLastCalledWith({
      group: "who",
      label: "Vergi dairesi",
      value: null,
      state: "ours",
    });
  });

  it("a refusal stands in the row in words, and the value goes back", async () => {
    const onSave = vi.fn(async () => {
      throw new ApiFailure("no_answer", 409, undefined, { error: "brain_archived" });
    });
    const { user } = setup(onSave);
    await user.click(screen.getByRole("button", { name: /^Ciro: /u }));
    await user.keyboard("Büyük{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("Bu Beyin arşivde.");
    expect(screen.getByRole("button", { name: /^Ciro: /u }).textContent).toBe("Orta ölçek");
  });

  it("Kendi sözleriyle and Bizim için are edited the same way", async () => {
    const onSave = vi.fn(async (_body: CardFieldBody) => {});
    const user = userEvent.setup();
    render(
      inQuery(
        <KartBody
          card={{ ...card, for_us: [{ label: "Not", value: "Örnek not" }] }}
          view="our"
          slug="x"
          onSave={onSave}
        />,
      ),
    );
    await user.click(screen.getByRole("button", { name: /^Not: /u }));
    await user.keyboard("{Control>}a{/Control}Yeni not{Enter}");
    expect(onSave).toHaveBeenCalledWith({
      group: "for_us",
      label: "Not",
      value: "Yeni not",
      state: "ours",
    });
  });

  it("speaks Turkish", () => {
    render(inQuery(<KartBody card={card} view="our" slug="x" onSave={async () => {}} />));
    expect(englishIn(document.body.textContent ?? "")).toEqual([]);
  });
});

describe("Şirket kartı's tags by hand (F7.5)", () => {
  const card = {
    ...sampleCard("Örnek Tekstil"),
    tags: ["Tekstil", "İhracat"],
    tags_ours: ["İhracat"],
  };
  const setup = (onTag = vi.fn(async (_body: CardTagBody) => {}), c: CompanyCard = card) => {
    render(
      inQuery(<KartBody card={c} view="our" slug="x" onSave={async () => {}} onTag={onTag} />),
    );
    return { onTag, user: userEvent.setup() };
  };

  it("+ Etiket adds one in place: Enter writes it, and it stands dashed as ours", async () => {
    const { onTag, user } = setup();
    await user.click(screen.getByRole("button", { name: "+ Etiket" }));
    await user.keyboard("  Örnek   etiket {Enter}");
    expect(onTag).toHaveBeenCalledWith({ tag: "Örnek etiket", op: "add" });
    expect(await screen.findByText("Kaydedildi")).toBeTruthy();
    // Geri al takes the new tag back off.
    await user.click(screen.getByRole("button", { name: "Geri al" }));
    expect(onTag).toHaveBeenLastCalledWith({ tag: "Örnek etiket", op: "remove" });
  });

  it("Esc leaves it as it was: nothing is written", async () => {
    const { onTag, user } = setup();
    await user.click(screen.getByRole("button", { name: "+ Etiket" }));
    await user.keyboard("Yarım{Escape}");
    expect(onTag).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "+ Etiket" })).toBeTruthy();
  });

  it("× removes a tag; only one of ours can be put back exactly", async () => {
    const { onTag, user } = setup();
    await user.click(screen.getByRole("button", { name: "İhracat etiketini kaldır" }));
    expect(onTag).toHaveBeenCalledWith({ tag: "İhracat", op: "remove" });
    expect(await screen.findByRole("button", { name: "Geri al" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Tekstil etiketini kaldır" }));
    expect(onTag).toHaveBeenLastCalledWith({ tag: "Tekstil", op: "remove" });
    await screen.findByText("Kaydedildi");
    expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
  });

  it("a person's tag is dashed; a found one is not", () => {
    setup();
    expect(document.querySelector('[data-tag="İhracat"]')?.hasAttribute("data-ours")).toBe(true);
    expect(document.querySelector('[data-tag="Tekstil"]')?.hasAttribute("data-ours")).toBe(false);
  });

  it("no + Etiket on a card that holds 12", () => {
    const tags = Array.from({ length: 12 }, (_, i) => `Örnek ${i + 1}`);
    setup(undefined, { ...card, tags, tags_ours: [] });
    expect(screen.queryByRole("button", { name: "+ Etiket" })).toBeNull();
  });

  it("a refusal says why in words, and the tag stays", async () => {
    const onTag = vi.fn(async () => {
      throw new ApiFailure("no_answer", 409, undefined, { error: "tag_exists" });
    });
    const { user } = setup(onTag);
    await user.click(screen.getByRole("button", { name: "+ Etiket" }));
    await user.keyboard("İhracat{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("Bu etiket zaten var.");
  });

  it("is not drawn for a customer's view: no × and no + Etiket", () => {
    render(<KartBody card={card} view="their" slug="x" />);
    expect(screen.queryByRole("button", { name: /etiketini kaldır|Etiket/u })).toBeNull();
  });
});
