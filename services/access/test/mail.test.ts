import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  FakeMail,
  heldMail,
  invitationMail,
  MailHeld,
  mailFromSettings,
  resendMail,
} from "../src/mail/index.js";
import { readMailSettings } from "../src/settings.js";

const KEY = "re_ornek_secret_key_123";
const FROM = "newworker <davet@ornek.example>";

describe("the fake mail", () => {
  it("records every mail, in order", async () => {
    const mail = new FakeMail();
    await mail.send("a@ornek.example", "Bir", "metin 1");
    await mail.send("b@ornek.example", "İki", "metin 2");
    expect(mail.sent).toEqual([
      { to: "a@ornek.example", subject: "Bir", text: "metin 1" },
      { to: "b@ornek.example", subject: "İki", text: "metin 2" },
    ]);
  });
});

describe("the real sender", () => {
  it("sends the request Resend expects", async () => {
    const fetcher = vi.fn(async () => new Response('{"id":"x"}', { status: 200 }));
    await resendMail(KEY, FROM, fetcher as unknown as typeof fetch).send(
      "kisi@ornek.example",
      "Konu",
      "Metin",
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      authorization: `Bearer ${KEY}`,
      "content-type": "application/json",
    });
    expect(JSON.parse(init.body as string)).toEqual({
      from: FROM,
      to: ["kisi@ornek.example"],
      subject: "Konu",
      text: "Metin",
    });
  });

  it.each([400, 401, 422, 429, 500, 503])(
    "throws on %i, naming the status, never the key or the mail",
    async (status) => {
      const fetcher = async () =>
        new Response(`{"message":"bad ${KEY} kisi@ornek.example Gizli metin"}`, { status });
      const send = resendMail(KEY, FROM, fetcher as unknown as typeof fetch).send(
        "kisi@ornek.example",
        "Konu",
        "Gizli metin",
      );
      const error = await send.then(
        () => null,
        (e: Error) => e,
      );
      expect(error?.message).toContain(String(status));
      for (const secret of [KEY, "kisi@ornek.example", "Gizli metin"]) {
        expect(error?.message).not.toContain(secret);
      }
    },
  );

  it("throws plainly when the network fails, without the key", async () => {
    const fetcher = async () => {
      throw new Error(`connect failed with ${KEY}`);
    };
    const error = await resendMail(KEY, FROM, fetcher as unknown as typeof fetch)
      .send("kisi@ornek.example", "K", "M")
      .then(
        () => null,
        (e: Error) => e,
      );
    expect(error).not.toBeNull();
    expect(error?.message).not.toContain(KEY);
  });
});

describe("the real sender lets go of the answer and does not wait for ever", () => {
  function answer(status: number) {
    const state = { cancelled: false };
    const body = new ReadableStream({
      pull(c) {
        c.enqueue(new TextEncoder().encode("x"));
      },
      cancel() {
        state.cancelled = true;
      },
    });
    return { state, res: new Response(body, { status }) };
  }

  it.each([200, 500])("cancels the body of a %i answer", async (status) => {
    const { state, res } = answer(status);
    await resendMail(KEY, FROM, (async () => res) as unknown as typeof fetch)
      .send("kisi@ornek.example", "K", "M")
      .catch(() => undefined);
    expect(state.cancelled).toBe(true);
  });

  it("throws on a timeout, naming neither key, address nor body", async () => {
    const fetcher = (_url: string, init: RequestInit) =>
      new Promise<Response>((_ok, fail) => {
        init.signal?.addEventListener("abort", () => fail(init.signal?.reason));
      });
    const error = await resendMail(KEY, FROM, fetcher as unknown as typeof fetch, 20)
      .send("kisi@ornek.example", "K", "Gizli metin")
      .then(
        () => null,
        (e: Error) => e,
      );
    expect(error?.name).toBe("MailError");
    expect(error?.message).toContain("did not answer");
    for (const secret of [KEY, "kisi@ornek.example", "Gizli metin"]) {
      expect(error?.message).not.toContain(secret);
    }
  });

  it("passes a timeout signal to fetch", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 200 }));
    await resendMail(KEY, FROM, fetcher as unknown as typeof fetch).send(
      "a@ornek.example",
      "K",
      "M",
    );
    const init = (fetcher.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("mail settings and the rule when there is no key", () => {
  it("reads a key and an address", () => {
    expect(readMailSettings({ MAIL_API_KEY: KEY, MAIL_FROM: FROM })).toEqual({
      apiKey: KEY,
      from: FROM,
      missing: null,
    });
  });

  it.each([
    [{}, "no key"],
    [{ MAIL_API_KEY: "", MAIL_FROM: FROM }, "no key"],
    [{ MAIL_API_KEY: "re_ornek_not_a_real_key", MAIL_FROM: FROM }, "no key (still the fake value)"],
    [{ MAIL_API_KEY: KEY }, "no sending address (MAIL_FROM)"],
  ])("holds mail for %j", async (env, why) => {
    const settings = readMailSettings(env);
    expect(settings.missing).toBe(why);
    const lines: string[] = [];
    const fetcher = vi.fn();
    const mail = mailFromSettings(
      settings,
      (l) => lines.push(l),
      fetcher as unknown as typeof fetch,
    );
    await expect(mail.send("kisi@ornek.example", "Konu", "Gizli metin")).rejects.toBeInstanceOf(
      MailHeld,
    );
    expect(fetcher).not.toHaveBeenCalled();
    expect(lines).toEqual([`mail held: ${why}`]);
    expect(lines.join()).not.toContain("kisi@ornek.example");
    expect(lines.join()).not.toContain("Gizli metin");
  });

  it("never puts the key in the reason", () => {
    const settings = readMailSettings({ MAIL_API_KEY: `${KEY} x`, MAIL_FROM: FROM });
    expect(settings.apiKey).toBeNull();
    expect(JSON.stringify(settings)).not.toContain(KEY);
  });

  it("uses the real sender when both are set", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 200 }));
    const mail = mailFromSettings(
      readMailSettings({ MAIL_API_KEY: KEY, MAIL_FROM: FROM }),
      () => undefined,
      fetcher as unknown as typeof fetch,
    );
    await mail.send("kisi@ornek.example", "K", "M");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("heldMail logs only the reason and throws MailHeld, with no address or text in either", async () => {
    const lines: string[] = [];
    const error = await heldMail((l) => lines.push(l))
      .send("kisi@ornek.example", "Konu", "Gizli metin")
      .then(
        () => null,
        (e: Error) => e,
      );
    expect(lines).toEqual(["mail held: no key"]);
    expect(error).toBeInstanceOf(MailHeld);
    expect(error?.message).toBe("The mail was not sent: no key.");
  });

  it("both entries build the sender from the settings the same way", () => {
    for (const file of ["server.ts", "worker-start.ts"]) {
      const text = readFileSync(join(__dirname, "..", "src", file), "utf8");
      expect(text, file).toContain("mailFromSettings(");
      expect(text, file).toContain("readMailSettings(");
    }
  });
});

describe("the invitation text", () => {
  const link = "https://newworker.site/davet/ornek-kod";
  const { subject, text } = invitationMail({
    company: "Örnek A.Ş.",
    inviter: "Örnek Kişi",
    link,
  });

  it("names the company, who invited, the link and 7 days", () => {
    expect(subject).toBe("Örnek A.Ş. sizi newworker'a davet etti");
    expect(text).toContain("Örnek A.Ş. sizi newworker'a davet etti.");
    expect(text).toContain("Örnek Kişi");
    expect(text).toContain(link);
    expect(text).toContain("7 gün");
  });

  it("holds nothing else: every line is one of the four", () => {
    const lines = text.split("\n").filter((l) => l !== "");
    expect(lines).toEqual([
      "Örnek A.Ş. sizi newworker'a davet etti.",
      "Davet eden: Örnek Kişi.",
      "Girmek için bu bağlantıyı açın:",
      link,
      "Bağlantı 7 gün geçerlidir.",
    ]);
  });
});

describe("the sender of a container behind a Worker", () => {
  const settings = readMailSettings({ MAIL_URL: "http://192.0.2.1/", MAIL_API_KEY: KEY });
  it("hands the mail to the Worker, with no key and no sender", async () => {
    const asked: [string, unknown][] = [];
    const mail = mailFromSettings(
      settings,
      () => {},
      async (url, init) => {
        asked.push([String(url), JSON.parse(String(init?.body))]);
        return new Response(null, { status: 202 });
      },
    );
    await mail.send("a@ornek.example", "Kod", "123456");
    expect(asked).toEqual([
      ["http://192.0.2.1/", { to: "a@ornek.example", subject: "Kod", text: "123456" }],
    ]);
  });
  it("says that it was not sent, without the address", async () => {
    for (const fetcher of [
      async () => new Response(null, { status: 502 }),
      async () => Promise.reject(new Error("a@ornek.example")),
    ])
      await expect(
        mailFromSettings(settings, () => {}, fetcher).send("a@ornek.example", "Kod", "1"),
      ).rejects.toThrow(
        /^(The mail was not sent: status 502\.|The Worker that sends the mails could not be reached\.)$/,
      );
  });
});
