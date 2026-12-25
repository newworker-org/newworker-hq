// Which sites the page reader opens (src/pages/doors.ts). Pure, made-up names.

import { describe, expect, it } from "vitest";
import { type Doors, shutTo } from "../../src/pages/doors.js";

const doors = (more: Partial<Doors> = {}): Doors => ({
  closed: ["ornek-kanal.example"],
  sites: [
    { host: "ornek-dergi.example", verdict: "open" },
    { host: "ornek-pazar.example", verdict: "ask" },
    { host: "ornek-ilan.example", verdict: "closed" },
    { host: "arsiv.ornek-dergi.example", verdict: "ask" },
  ],
  own: ["ornek-marka.example"],
  elsewhere: [],
  ...more,
});

describe("which sites are opened", () => {
  it("opens a site nobody has met before", () => {
    expect(shutTo("www.ornek-yeni.example", doors())).toBeNull();
  });

  it("never opens a closed host or anything below it", () => {
    expect(shutTo("ornek-kanal.example", doors())).toBe("closed");
    expect(shutTo("www.ornek-kanal.example", doors())).toBe("closed");
    expect(shutTo("m.ornek-kanal.example", doors())).toBe("closed");
    expect(shutTo("baska-ornek-kanal.example", doors())).toBeNull();
  });

  it("goes by the line that was written when a site's terms were read", () => {
    expect(shutTo("www.ornek-dergi.example", doors())).toBeNull();
    expect(shutTo("ornek-pazar.example", doors())).toBe("ask");
    expect(shutTo("ornek-ilan.example", doors())).toBe("closed");
  });

  it("takes the line that names a site most exactly", () => {
    expect(shutTo("arsiv.ornek-dergi.example", doors())).toBe("ask");
    expect(shutTo("haber.ornek-dergi.example", doors())).toBeNull();
  });

  it("shuts a site without a line when it was opened for another brand", () => {
    const met = doors({ elsewhere: ["ornek-liste.example"] });
    expect(shutTo("ornek-liste.example", met)).toBe("terms");
    expect(shutTo("www.ornek-liste.example", met)).toBe("terms");
    expect(shutTo("ara.ornek-liste.example", met)).toBe("terms");
    expect(shutTo("ornek-dergi.example", doors({ elsewhere: ["ornek-dergi.example"] }))).toBeNull();
    // One was opened below the other: it is the same house either way round.
    expect(shutTo("ornek-liste.example", doors({ elsewhere: ["ara.ornek-liste.example"] }))).toBe(
      "terms",
    );
  });

  it("opens the brand's own site also when another brand's work met it before", () => {
    const met = doors({ elsewhere: ["ornek-marka.example"] });
    expect(shutTo("www.ornek-marka.example", met)).toBeNull();
    expect(shutTo("magaza.ornek-marka.example", met)).toBeNull();
  });

  it("a closed host stays closed, whatever a line or the brand says", () => {
    const same = "ornek-kanal.example";
    expect(shutTo(same, doors({ own: [same], sites: [{ host: same, verdict: "open" }] }))).toBe(
      "closed",
    );
  });
});
