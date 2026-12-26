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

// The pages of the app allow no style inside themselves, so the note brings its own small file.
const NOTE_CSS = `.demo-note{margin:0;position:fixed;right:0;bottom:0;z-index:9;padding:4px 10px;background:#ffd400;color:#111;
font:600 12px/1.4 system-ui,sans-serif;text-decoration:none}@media print{.demo-note{display:none}}`;

/** What every page of the demo says in its corner; with a door it leads back to it. */
export async function withNote(request: Request, response: Response, door: boolean) {
  if (new URL(request.url).pathname === "/demo/note.css")
    return new Response(NOTE_CSS, { headers: { "content-type": "text/css; charset=utf-8" } });
  if (!response.headers.get("content-type")?.startsWith("text/html")) return response;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  const note = door
    ? '<a class="demo-note" href="/demo">Deneme: model, arama ve web uydurma. Kişi değiştir</a>'
    : '<p class="demo-note">Deneme: model, arama ve web uydurma. Para harcanmaz</p>';
  const html = (await response.text())
    .replace("</head>", '<link rel="stylesheet" href="/demo/note.css"></head>')
    .replace(/<body[^>]*>/, (body) => body + note);
  return new Response(html, { status: response.status, headers });
}

/** The door that stands before the app, one for the whole demo. `code` gives the last code that was mailed to an address. */
export function doorOf(guests: Guest[], code: (email: string) => string | null) {
  // Who came in before comes in again with the same session: the service sends one code a minute and no more.
  const kept = new Map<string, string[]>();
  const stillIn = async (app: Fetch, request: Request, email: string) => {
    const cookie = (kept.get(email) ?? []).map((one) => one.split(";", 1)[0]).join("; ");
    if (cookie === "") return false;
    return (await app(new Request(new URL("/api/c/session", request.url), { headers: { cookie } })))
      .ok;
  };
  const ask = (app: Fetch, request: Request, path: string, body: object) =>
    app(
      new Request(new URL(path, request.url), {
        method: "POST",
        headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
        body: JSON.stringify(body),
      }),
    );
  // One after the other: a second code to the same address takes the place of the first.
  let last: Promise<unknown> = Promise.resolve();
  const enter = async (app: Fetch, request: Request, email: string): Promise<string[]> => {
    if (await stillIn(app, request, email)) return kept.get(email) ?? [];
    await ask(app, request, "/api/c/code", { email });
    const answer = await ask(app, request, "/api/c/sign-in", { email, code: code(email) ?? "" });
    const cookies = answer.ok ? answer.headers.getSetCookie() : [];
    kept.set(email, cookies);
    return cookies;
  };
  return async (request: Request, app: Fetch): Promise<Response> => {
    const { pathname } = new URL(request.url);
    if (pathname === "/" || pathname === "/demo")
      return new Response(PAGE(guests), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    const wanted = /^\/demo\/(.+)$/.exec(pathname)?.[1];
    if (!wanted || request.method !== "POST") return app(request);
    const guest = guests.find((g) => g.email === decodeURIComponent(wanted));
    if (!guest) return new Response("Not found", { status: 404 });
    const turn = last.then(() => enter(app, request, guest.email));
    last = turn.catch(() => {});
    const cookies = await turn;
    if (cookies.length === 0)
      return new Response("Bir dakika sonra yeniden deneyin.", { status: 409 });
    const headers = new Headers({ location: guest.to });
    for (const cookie of cookies) headers.append("set-cookie", cookie);
    return new Response(null, { status: 303, headers });
  };
}
