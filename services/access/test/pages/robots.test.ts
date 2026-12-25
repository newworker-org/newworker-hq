// robots.txt the way RFC 9309 reads it (src/pages/robots.ts). Pure.

import { describe, expect, it } from "vitest";
import { robotsClosedTo } from "../../src/pages/robots.js";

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
});
