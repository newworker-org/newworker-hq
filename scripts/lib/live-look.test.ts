// The pure parts of the live look: headers only to the HQ's own address, reads only, redirects away fail.

import { describe, expect, it } from "vitest";
import {
  brainSlugs,
  leavesTheHq,
  originOf,
  parsePaths,
  pictureName,
  planRequest,
  withAccessHeaders,
  withoutAccessHeaders,
} from "./live-look.js";

const HQ = "https://hq.ornek.example";

describe("which requests get the Access headers", () => {
  it("a read of the HQ's own address does", () => {
    expect(planRequest(HQ, `${HQ}/api/brains`, "GET", false)).toBe("with-headers");
    expect(planRequest(HQ, `${HQ}/today`, "HEAD", true)).toBe("with-headers");
    expect(planRequest(HQ, `${HQ}/today`, "get", true)).toBe("with-headers");
  });

  it("anything that is not a GET or a HEAD to the HQ is stopped", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      expect(planRequest(HQ, `${HQ}/api/brains`, method, false)).toBe("abort");
    }
  });

  it("another host, another scheme or another port is not the HQ: no headers", () => {
    expect(planRequest(HQ, "https://fonts.ornek.example/a.woff2", "GET", false)).toBe("plain");
    expect(planRequest(HQ, "http://hq.ornek.example/api", "GET", false)).toBe("plain");
    expect(planRequest(HQ, "https://hq.ornek.example:8443/api", "GET", false)).toBe("plain");
    expect(planRequest(HQ, "https://hq.ornek.example.evil.example/api", "GET", false)).toBe(
      "plain",
    );
    expect(planRequest(HQ, "https://x.ornek.example/api", "POST", false)).toBe("plain");
  });

  it("a page of another origin is never opened", () => {
    expect(planRequest(HQ, "https://login.ornek.example/cdn-cgi/access", "GET", true)).toBe(
      "abort",
    );
  });

  it("the headers are put in, and taken out in any case of letters", () => {
    const put = withAccessHeaders({ accept: "*/*", "cf-access-client-id": "old" }, "id", "secret");
    expect(put).toEqual({
      accept: "*/*",
      "CF-Access-Client-Id": "id",
      "CF-Access-Client-Secret": "secret",
    });
    expect(
      withoutAccessHeaders({
        Accept: "*/*",
        "CF-Access-Client-Id": "x",
        "cf-access-client-secret": "y",
      }),
    ).toEqual({ Accept: "*/*" });
  });
});

describe("a redirect to another origin is a failure", () => {
  it("only a 3xx from the HQ whose Location leaves the HQ", () => {
    expect(leavesTheHq(HQ, `${HQ}/today`, 302, "https://team.ornek.example/login")).toBe(true);
    expect(leavesTheHq(HQ, `${HQ}/today`, 302, "http://hq.ornek.example/today")).toBe(true);
    expect(leavesTheHq(HQ, `${HQ}/today`, 302, "/brains")).toBe(false);
    expect(leavesTheHq(HQ, `${HQ}/today`, 301, `${HQ}/brains`)).toBe(false);
    expect(leavesTheHq(HQ, `${HQ}/today`, 200, "https://team.ornek.example/")).toBe(false);
    expect(leavesTheHq(HQ, `${HQ}/today`, 302, null)).toBe(false);
    expect(leavesTheHq(HQ, "https://other.ornek.example/", 302, "https://x.example/")).toBe(false);
  });
});

describe("the small helpers", () => {
  it("originOf", () => {
    expect(originOf("https://hq.ornek.example/a?b")).toBe(HQ);
    expect(originOf("not an address")).toBeNull();
  });

  it("paths: a comma list, each from the root", () => {
    expect(parsePaths("/today, /brains,")).toEqual(["/today", "/brains"]);
    expect(() => parsePaths("today")).toThrow();
    expect(() => parsePaths("//evil.example")).toThrow();
    expect(() => parsePaths("https://evil.example/")).toThrow();
  });

  it("slugs from the Brain list, and nothing odd", () => {
    expect(brainSlugs({ brains: [{ slug: "ornek-bir" }, { slug: "../x" }, {}, null] })).toEqual([
      "ornek-bir",
    ]);
    expect(brainSlugs(null)).toEqual([]);
    expect(brainSlugs({ brains: "x" })).toEqual([]);
  });

  it("pictures are numbered, never named by address", () => {
    expect(pictureName(0)).toBe("01.png");
    expect(pictureName(11)).toBe("12.png");
    expect(pictureName(0, 1)).toBe("01-2.png");
    expect(pictureName(2, 4)).toBe("03-5.png");
  });
});
