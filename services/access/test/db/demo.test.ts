// pnpm demo (scripts/demo/main.ts) as a person uses it: it starts, the three invented brands go to their three ends through
// its pages, and it ends without leaving anything. No pause between the model's answers, so it takes seconds.

import { spawn } from "node:child_process";
import { join } from "node:path";
import { expect, it } from "vitest";
import { asOwner, OWNER_URL } from "./support.js";

const ROOT = join(import.meta.dirname, "..", "..", "..", "..");

it("starts, takes each brand to its end, and leaves nothing behind", async () => {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "scripts/demo/main.ts", "--run-seconds", "0", "--port", "0", "--no-build"],
    {
      cwd: ROOT,
      env: { ...process.env, DATABASE_URL: OWNER_URL },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let said = "";
  child.stdout.on("data", (d) => {
    said += d;
  });
  child.stderr.on("data", (d) => {
    said += d;
  });
  const ended = new Promise<number | null>((done) => child.once("close", done));
  try {
    const address = /http:\/\/127\.0\.0\.1:\d+(?=\/cases)/;
    await expect.poll(() => said, { timeout: 60_000 }).toMatch(address);
    const base = address.exec(said)?.[0] ?? "";

    const wait = { timeout: 30_000, interval: 250 };
    /** A page as a browser gets it. Each one says what is made up. */
    const look = async (path: string, form?: Record<string, string>) => {
      const body = form && new FormData();
      for (const [k, v] of Object.entries(form ?? {})) body?.set(k, v);
      const headers = { accept: "text/html", "sec-fetch-site": "same-origin" };
      const reply = await fetch(base + path, {
        headers,
        ...(body ? { method: "POST", body } : {}),
      });
      expect(reply.status).toBe(200);
      const html = await reply.text();
      expect(html).toContain("model, arama ve web uydurma");
      return html;
    };
    const list = await look("/cases");
    const idOf = (name: string) =>
      new RegExp(`href="/cases/([0-9a-f-]{36})">${name}<`).exec(list)?.[1] ?? "";
    const runOn = async (name: string) =>
      /\/cases\/runs\/([0-9a-f-]{36})/.exec(await look(`/cases/${idOf(name)}`))?.[1] ?? "";
    /** How a case stands on the list. */
    const stands = async (name: string) =>
      new RegExp(`>${name}</a><span>([^<]*)`).exec(await look("/cases"))?.[1] ?? "";

    for (const name of ["Örnek Ambalaj", "Örnek Cam"])
      await look("/api/cases/run", { case: idOf(name), setup: "deneme", limit: "5" });
    // One that the person adds, with no web address: the model finds nothing, and the run still ends well.
    const product = /name="product" value="([0-9a-f-]{36})"/.exec(list)?.[1] ?? "";
    await look("/api/cases/start", { product, name: "Örnek Halat", mode: "list" });
    const added =
      /href="\/cases\/([0-9a-f-]{36})">Örnek Halat</.exec(await look("/cases"))?.[1] ?? "";
    await look("/api/cases/run", { case: added, setup: "deneme", limit: "5" });
    const nothing = `/cases/runs/${/\/cases\/runs\/([0-9a-f-]{36})/.exec(await look(`/cases/${added}`))?.[1]}`;
    await expect.poll(() => look(nothing), wait).toContain("sınırın altında kaldı");
    // Ordered at the start, with little money: it stops on its way, and goes on with more.
    const short = await runOn("Örnek Matbaa");
    await expect.poll(() => look(`/cases/runs/${short}`), wait).toContain("para sınırına geldi");
    expect(await stands("Örnek Matbaa")).not.toContain("Karar bekliyor");
    await look("/api/cases/run/go-on", { run: short, limit: "5" });

    for (const name of ["Örnek Ambalaj", "Örnek Matbaa"]) {
      await expect.poll(() => stands(name), wait).toContain("Karar bekliyor");
      const page = await look(`/cases/${idOf(name)}`);
      expect(page).toContain("Değerlendirin");
      // The number of plants fell in its check and the repair found it again.
      expect(page).toContain("85 puan");
    }
    await expect.poll(() => stands("Örnek Cam"), wait).toContain("Kapandı");
    expect(await look(`/cases/runs/${await runOn("Örnek Cam")}`)).toContain("Durdu: İflas etmiş");

    // The customer's hub: a person of each invented customer signs in with the code the terminal shows.
    const post = (path: string, body: unknown, cookie = "") =>
      fetch(base + path, {
        method: "POST",
        headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", cookie },
        body: JSON.stringify(body),
      });
    // One of them has the dashboard too: the company's Brain.
    for (const [to, company, brain] of [
      ["derya@ornek-ajans.example", "Örnek Ajans", null],
      ["kerem@ornek-ajans.example", "Örnek Ajans", { slug: "ornek-ajans", name: "Örnek Ajans" }],
      ["orhan@ornek-uretim.example", "Örnek Üretim", null],
    ] as const) {
      expect(said).toContain(to);
      expect((await post("/api/c/code", { email: to })).status).toBe(200);
      const mail = new RegExp(`Mail to ${to.replaceAll(".", "\\.")}: \\D*(\\d{6})`);
      await expect.poll(() => said, wait).toMatch(mail);
      const signedIn = await post("/api/c/sign-in", { email: to, code: mail.exec(said)?.[1] });
      expect(await signedIn.json()).toMatchObject({ hub: true, brain });
      const cookie = signedIn.headers.get("set-cookie")?.split(";")[0] ?? "";
      const frame = await fetch(`${base}/api/c/hub/frame`, { headers: { cookie } });
      expect(await frame.json()).toMatchObject({
        company: { name: company },
        sides: { panel: brain && { waits: 0 } },
      });
      const wish = await post(
        "/api/c/hub/acts/send_request",
        { kind: "ask", title: "Örnek soru" },
        cookie,
      );
      expect(wish.status).toBe(200);
    }
  } catch (cause) {
    console.log(said);
    throw cause;
  } finally {
    child.kill("SIGINT");
  }
  expect(await ended).toBe(0);
  expect(
    await asOwner("select 1 from pg_database where datname = $1", [`hq_demo_${child.pid}`]),
  ).toEqual([]);
}, 120_000);
