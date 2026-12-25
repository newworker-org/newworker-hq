// Which sites the page reader opens (src/pages/doors.ts). Pure, made-up names.

import { describe, expect, it } from "vitest";
import { doorOf, type Lines } from "../../src/pages/doors.js";

const doors = (more: Partial<Lines> = {}): Lines => ({
  closed: ["ornek-kanal.example"],
  sites: [
    { host: "ornek-dergi.example", verdict: "open" },
    { host: "ornek-pazar.example", verdict: "ask" },
    { host: "ornek-ilan.example", verdict: "closed" },
    { host: "arsiv.ornek-dergi.example", verdict: "ask" },
  ],
  own: ["ornek-marka.example"],
  ...more,
});

describe("which sites are opened", () => {
  it("says of a site without a line that nobody has read its terms", () => {
    expect(doorOf("www.ornek-yeni.example", doors())).toBe("unread");
  });

  it("never opens a closed host or anything below it", () => {
    expect(doorOf("ornek-kanal.example", doors())).toBe("closed");
    expect(doorOf("www.ornek-kanal.example", doors())).toBe("closed");
    expect(doorOf("m.ornek-kanal.example", doors())).toBe("closed");
    expect(doorOf("baska-ornek-kanal.example", doors())).toBe("unread");
  });

  it("goes by the line that was written when a site's terms were read", () => {
    expect(doorOf("www.ornek-dergi.example", doors())).toBe("open");
    expect(doorOf("ornek-pazar.example", doors())).toBe("ask");
    expect(doorOf("ornek-ilan.example", doors())).toBe("closed");
  });

  it("takes the line that names a site most exactly", () => {
    expect(doorOf("arsiv.ornek-dergi.example", doors())).toBe("ask");
    expect(doorOf("haber.ornek-dergi.example", doors())).toBe("open");
  });

  it("opens the brand's own site without a line", () => {
    expect(doorOf("www.ornek-marka.example", doors())).toBe("open");
    expect(doorOf("magaza.ornek-marka.example", doors())).toBe("open");
    // Its line counts first: the terms bind us there too.
    expect(doorOf("ornek-pazar.example", doors({ own: ["ornek-pazar.example"] }))).toBe("ask");
  });

  it("goes by what a program read only where no line of a person and no own site says something", () => {
    const read = [
      { host: "ornek-yeni.example", verdict: "ask" as const },
      { host: "blog.ornek-yeni.example", verdict: "open" as const },
      { host: "ornek-dergi.example", verdict: "closed" as const },
      { host: "ornek-pazar.example", verdict: "open" as const },
      { host: "ornek-marka.example", verdict: "ask" as const },
      { host: "ornek-kanal.example", verdict: "open" as const },
    ];
    const lines = doors({ read });
    expect(doorOf("www.ornek-yeni.example", lines)).toBe("ask");
    expect(doorOf("blog.ornek-yeni.example", lines)).toBe("open");
    expect(doorOf("ornek-dergi.example", lines)).toBe("open");
    expect(doorOf("ornek-pazar.example", lines)).toBe("ask");
    expect(doorOf("ornek-marka.example", lines)).toBe("open");
    expect(doorOf("ornek-kanal.example", lines)).toBe("closed");
  });

  it("a closed host stays closed, whatever a line or the brand says", () => {
    const same = "ornek-kanal.example";
    expect(doorOf(same, doors({ own: [same], sites: [{ host: same, verdict: "open" }] }))).toBe(
      "closed",
    );
  });
});
