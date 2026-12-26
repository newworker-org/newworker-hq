// The door of the demo: a page that names its invented people, where one press signs in as one of them. It takes the
// code the service would have mailed, so the real sign-in is used from end to end. It is part of "pnpm demo --door" alone:
// no Worker and no container image takes scripts/demo/ in, and it knows nobody but the demo's own people.

import { WORK_PEOPLE } from "./workspace.js";

type Fetch = (request: Request) => Promise<Response>;
export type Guest = { email: string; name: string; says: string; to: string };

export const guestsOf = (more: Guest[]): Guest[] => [
  ...WORK_PEOPLE.map((p) => ({
    ...{ email: p.email, to: "/c/alan" },
    ...{ name: nameOf(p.email), says: `${p.says}. Örnek Ajans, çalışan bir alan.` },
  })),
  ...more,
];
export const nameOf = (email: string) => {
  const first = email.split("@")[0] ?? email;
  return `Örnek ${first.charAt(0).toLocaleUpperCase("tr")}${first.slice(1)}`;
};

const PAGE = (guests: Guest[]) => `<!doctype html><html lang="tr"><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>Deneme</title>
<style>body{margin:0;background:#131311;color:#f4f4ef;font:14px/1.5 system-ui,sans-serif}
main{max-width:640px;margin:0 auto;padding:72px 24px}h1{font-size:28px;margin:0 0 8px}p{color:#a9a9a0;margin:0 0 32px}
form{margin:0;border:1px solid #33332f;border-bottom:0}form:last-of-type{border-bottom:1px solid #33332f}
button{all:unset;box-sizing:border-box;display:grid;grid-template-columns:160px 1fr;gap:16px;width:100%;padding:14px 16px;cursor:pointer}
button:hover,button:focus-visible{background:#22221f}button b{font-weight:600}button span{color:#a9a9a0}</style>
<main><h1>Kim olarak bakmak istersiniz?</h1><p>Bütün kişiler, şirketler ve markalar uydurma. Model, arama ve web de öyle: para harcanmaz.</p>
${guests.map((g) => `<form method="post" action="/demo/${encodeURIComponent(g.email)}"><button><b>${g.name}</b><span>${g.says}</span></button></form>`).join("\n")}
</main></html>`;

/** Puts the door before the app. `code` gives the last code that was mailed to an address. */
export function withDoor(app: Fetch, guests: Guest[], code: (email: string) => string | null) {
  const ask = (request: Request, path: string, body: object) =>
    app(
      new Request(new URL(path, request.url), {
        method: "POST",
        headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
        body: JSON.stringify(body),
      }),
    );
  return async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url);
    if (pathname === "/" || pathname === "/demo")
      return new Response(PAGE(guests), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    const wanted = /^\/demo\/(.+)$/.exec(pathname)?.[1];
    if (!wanted || request.method !== "POST") return app(request);
    const guest = guests.find((g) => g.email === decodeURIComponent(wanted));
    if (!guest) return new Response("Not found", { status: 404 });
    await ask(request, "/api/c/code", { email: guest.email });
    const signedIn = await ask(request, "/api/c/sign-in", {
      ...{ email: guest.email, code: code(guest.email) ?? "" },
    });
    if (!signedIn.ok) return new Response("The sign-in was refused. Try again.", { status: 409 });
    const headers = new Headers({ location: guest.to });
    for (const cookie of signedIn.headers.getSetCookie()) headers.append("set-cookie", cookie);
    return new Response(null, { status: 303, headers });
  };
}
