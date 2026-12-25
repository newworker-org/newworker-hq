// robots.txt the way RFC 9309 reads it (src/pages/robots.ts). Pure.

import { describe, expect, it } from "vitest";
import { robotsClosedTo, robotsPauseFor } from "../../src/pages/robots.js";

const NAMES = ["newworker", "Claude-User"];
const closed = (text: string, path: string) => robotsClosedTo(text, path, NAMES);

describe("robots.txt", () => {
  it("lets everything through when it says nothing for us", () => {
    expect(closed("", "/a")).toBeNull();
    expect(closed("User-agent: GPTBot\nDisallow: /", "/a")).toBeNull();
    expect(closed("User-agent: *\nDisallow:", "/a")).toBeNull();
  });

  it("closes by the group for every robot, when none names us", () => {
    const text = "User-agent: *\nDisallow: /ara\nAllow: /ara/acik";
    expect(closed(text, "/ara?q=ornek")).toBe("*");
    expect(closed(text, "/ara/acik")).toBeNull();
    expect(closed(text, "/haber")).toBeNull();
  });

  it("follows the group that names us, not the one for every robot", () => {
    const text = "User-agent: *\nDisallow: /\n\nUser-agent: NewWorker\nDisallow: /ozel";
    expect(robotsClosedTo(text, "/haber", ["newworker"])).toBeNull();
    expect(robotsClosedTo(text, "/ozel/1", ["newworker"])).toBe("newworker");
  });

  it("is closed when any one of our names is", () => {
    expect(closed("User-agent: Claude-User\nDisallow: /", "/")).toBe("Claude-User");
    // Nobody but the group for every robot speaks to newworker here, and it is open.
    expect(closed("User-agent: *\nAllow: /\nUser-agent: Claude-User\nAllow: /", "/")).toBeNull();
  });

  it("reads several names in one group, and one name in several groups", () => {
    const text =
      "User-agent: a\nUser-agent: newworker # us\nDisallow: /bir\n\nUser-agent: newworker\nDisallow: /iki";
    expect(closed(text, "/bir")).toBe("newworker");
    expect(closed(text, "/iki")).toBe("newworker");
    expect(closed(text, "/uc")).toBeNull();
  });

  it("knows * in the middle and $ at the end, and the longest rule wins, allow on a tie", () => {
    expect(closed("User-agent: *\nDisallow: /*?s=", "/?s=ornek")).toBe("*");
    expect(closed("User-agent: *\nDisallow: /*?s=", "/haber")).toBeNull();
    expect(closed("User-agent: *\nDisallow: /*.pdf$", "/a/b.pdf")).toBe("*");
    expect(closed("User-agent: *\nDisallow: /*.pdf$", "/a/b.pdf?x=1")).toBeNull();
    expect(closed("User-agent: *\nDisallow: /a\nAllow: /a", "/a")).toBeNull();
    expect(closed("User-agent: *\nDisallow: /\nAllow: /haber*", "/haber/1")).toBeNull();
  });

  it("compares letters outside ASCII written either way", () => {
    expect(closed("User-agent: *\nDisallow: /iletişim", "/ileti%C5%9Fim")).toBe("*");
    expect(closed("User-agent: *\nDisallow: /ileti%c5%9fim", "/iletişim")).toBe("*");
  });

  it("is not slowed down by a rule made of stars", () => {
    const text = `User-agent: *\nDisallow: /${"*a".repeat(2000)}b`;
    const from = performance.now();
    expect(closed(text, `/${"a".repeat(2000)}`)).toBeNull();
    expect(performance.now() - from).toBeLessThan(1000);
  });

  describe("the pause a site asks for", () => {
    const pause = (text: string) => robotsPauseFor(text, NAMES);
    it("is the one of the group that names us, or of the group for every robot when none does", () => {
      expect(pause("User-agent: *\nCrawl-delay: 30\nDisallow: /ara")).toBe(30);
      expect(pause("User-agent: *\nDisallow: /ara\ncrawl-delay : 2.5 # saniye")).toBe(2.5);
      expect(
        robotsPauseFor("User-agent: *\nCrawl-delay: 30\n\nUser-agent: newworker\nDisallow:", [
          "newworker",
        ]),
      ).toBe(0);
      expect(pause("User-agent: GPTBot\nCrawl-delay: 90\n\nUser-agent: *\nDisallow:")).toBe(0);
      expect(pause("Crawl-delay: 30")).toBe(0);
    });
    it("is the longest, when our names are given different ones", () => {
      expect(
        pause("User-agent: *\nCrawl-delay: 5\n\nUser-agent: Claude-User\nCrawl-delay: 20"),
      ).toBe(20);
      expect(pause("User-agent: *\nCrawl-delay: 5\n\nUser-agent: *\nCrawl-delay: 9")).toBe(9);
    });
    it("belongs to the names above it, not to those that come after", () => {
      // The next name begins no new group here (RFC 9309 knows no such line), but the pause was not meant for it.
      const text = "User-agent: yavas-robot\nCrawl-delay: 90\nUser-agent: *\nDisallow: /ara";
      expect(pause(text)).toBe(0);
      expect(closed(text, "/ara")).toBe("*");
    });
    it("is none when nobody can tell how long", () => {
      for (const said of ["", "on", "-5", "0", "NaN"])
        expect(pause(`User-agent: *\nCrawl-delay: ${said}`), said).toBe(0);
    });
  });
});
