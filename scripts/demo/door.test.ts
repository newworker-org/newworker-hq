import { describe, expect, it } from "vitest";
import { doorOf, type Guest, withNote } from "./door.js";

const GUEST: Guest = {
  ...{ email: "derya@ornek-ajans.example", name: "Örnek Derya" },
  ...{ says: "Yönetici.", to: "/c/alan" },
};
const AT = "http://127.0.0.1:8787";

/** A service that mails one code and lets nobody in twice with it, as the real one does within a minute. */
function service() {
  const calls: string[] = [];
  let code: string | null = null;
  let open = true;
  const app = async (request: Request) => {
    const { pathname } = new URL(request.url);
    calls.push(pathname);
    if (pathname === "/api/c/code") {
      if (calls.filter((c) => c === pathname).length === 1) code = "123456";
      return Response.json({});
    }
    if (pathname === "/api/c/sign-in") {
      const given = (await request.json()) as { code: string };
      if (code === null || given.code !== code) return Response.json({}, { status: 401 });
      code = null;
      return Response.json({}, { headers: { "set-cookie": "hq_customer=one; Path=/" } });
    }
    if (pathname === "/api/c/session")
      return Response.json(
        {},
        { status: open && request.headers.get("cookie") === "hq_customer=one" ? 200 : 401 },
      );
    return new Response("the app");
  };
  const close = () => {
    open = false;
  };
  return { app, calls, code: () => code, close };
}
const press = (door: (r: Request) => Promise<Response>, email = GUEST.email) =>
  door(new Request(`${AT}/demo/${encodeURIComponent(email)}`, { method: "POST" }));

describe("the door of the demo", () => {
  it("names its people and signs in with the code that was mailed", async () => {
    const s = service();
    const open = doorOf([GUEST], s.code);
    const door = (request: Request) => open(request, s.app);
    expect(await (await door(new Request(`${AT}/`))).text()).toContain("Örnek Derya");
    const answer = await press(door);
    expect(answer.status).toBe(303);
    expect(answer.headers.get("location")).toBe("/c/alan");
    expect(answer.headers.getSetCookie()).toEqual(["hq_customer=one; Path=/"]);
  });

  it("lets the same person in again without a second code, while the session is open", async () => {
    const s = service();
    const open = doorOf([GUEST], s.code);
    const door = (request: Request) => open(request, s.app);
    const both = await Promise.all([press(door), press(door)]);
    expect(both.map((a) => a.status)).toEqual([303, 303]);
    expect(s.calls.filter((c) => c === "/api/c/code")).toHaveLength(1);
    s.close();
    expect((await press(door)).status).toBe(409);
  });

  it("knows nobody else and leaves every other address to the app", async () => {
    const s = service();
    const open = doorOf([GUEST], s.code);
    const door = (request: Request) => open(request, s.app);
    expect((await press(door, "someone@else.example")).status).toBe(404);
    expect(s.calls).toEqual([]);
    expect(await (await door(new Request(`${AT}/c/alan`))).text()).toBe("the app");
  });

  it("puts its note on pages and on nothing else", async () => {
    const at = new Request(`${AT}/c/alan`);
    const html = () =>
      new Response("<html><head></head><body><p>x</p></body></html>", {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    expect(await (await withNote(at, html(), true)).text()).toContain('href="/demo"');
    expect(await (await withNote(at, html(), false)).text()).not.toContain('href="/demo"');
    expect(await (await withNote(at, Response.json({ a: 1 }), true)).json()).toEqual({ a: 1 });
  });
});
