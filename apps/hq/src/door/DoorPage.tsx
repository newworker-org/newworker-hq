// The customer's door (task C2.2; design page 5, sections 4 and 6): the invitation's link, the e-mail, the six-digit
// code, then their Brain's first screen. Two boxes only, the e-mail and the code: no open text bar. Their frame (tabs,
// Bugün and the other places) is task C2.3: door/routes.tsx, every other address under /c (door/main.tsx).
//
//   /c/davet/<token>   an invitation: the company's name, then the e-mail
//   /c/giris           the sign-in: the e-mail
//   /c                 their first screen (the workspace, else the hub, else the Panel) when signed in, else the sign-in

import { type ReactNode, useEffect, useState } from "react";
import { useDesk } from "../hub/look.js";
import { Lockup } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { Digits } from "../ui/parts/Digits.js";
import { Field } from "../ui/parts/Field.js";
import { askCode, DoorError, firstScreen, invitation, signIn, where } from "./api.js";
import { fromTime, W } from "./words.js";
import "../hub/hub.css";
import "../work/work.css";

const SAY: Record<string, string> = {
  wrong_code: W.wrong,
  invitation_closed: W.invitationClosed,
  no_access: W.noAccess,
  not_signed_in: W.ended,
  bad_request: W.badEmail,
  offline: W.offline,
  failed: W.failed,
};
const LOCK_MINUTES = 15;
/** The database sends one code a minute to an address, and says nothing about the others: the page counts it down. */
const NEW_CODE_MS = 60_000;
const hhmm = (d: Date) =>
  `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** The plain line for a refusal. A lock says when it opens, in the viewer's own clock. */
function say(err: unknown): string {
  if (err instanceof DoorError && err.refusal === "locked") {
    const until = err.until ?? new Date(Date.now() + LOCK_MINUTES * 60_000);
    return W.locked(fromTime(hhmm(until)));
  }
  return SAY[err instanceof DoorError ? err.refusal : "failed"] ?? W.failed;
}

/** One address, typed: something, one "@", something. The service checks it again. */
const looksLikeEmail = (v: string) => /^[^@\s]+@[^@\s]+$/.test(v.trim());

export function DoorPage({ path, go }: { path: string; go: (to: string) => void }) {
  const token = /^\/c\/davet\/([A-Za-z0-9_-]{43})\/?$/.exec(path)?.[1] ?? null;
  if (path.startsWith("/c/davet/")) return <Invited token={token} go={go} />;
  if (path === "/c" || path === "/c/") return <Home go={go} />;
  return <SignIn invitation={null} title={W.signIn} help={W.signInHelp} go={go} />;
}

/** One column, in the look of what is behind it: the workspace's face, colours and sizes (hub.css, work.css). */
function Frame({ children }: { children: ReactNode }) {
  useDesk();
  return (
    <div className="h-full overflow-y-auto bg-night">
      <main className="mx-auto w-full max-w-104 px-4 pt-[16vh] pb-16 max-rail:pt-12">
        <div className="mb-10">
          <Lockup />
        </div>
        {children}
      </main>
    </div>
  );
}

function Line({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-pretty text-grey-6">{children}</p>;
}

/** The invitation's link: what it opens, then the e-mail. A used link goes on to the sign-in. */
function Invited({ token, go }: { token: string | null; go: (to: string) => void }) {
  const [state, setState] = useState<
    | { at: "loading" }
    | { at: "open"; company: string }
    | { at: "closed" }
    | { at: "error"; line: string }
  >(token === null ? { at: "closed" } : { at: "loading" });

  useEffect(() => {
    if (token === null) return;
    let live = true;
    invitation(token).then(
      (got) => {
        if (!live) return;
        if (got.state === "open" && got.brain) setState({ at: "open", company: got.brain.name });
        else if (got.state === "used") go("/c/giris");
        else setState({ at: "closed" });
      },
      (err) => live && setState({ at: "error", line: say(err) }),
    );
    return () => {
      live = false;
    };
  }, [token, go]);

  if (state.at === "loading")
    return (
      <Frame>
        <Line>{W.loading}</Line>
      </Frame>
    );
  if (state.at === "closed")
    return (
      <Frame>
        <h1 className="text-title text-pretty">{W.invitationGone}</h1>
        <Line>{W.invitationClosed}</Line>
        <div className="mt-8 flex gap-3">
          <Button kind="quiet" label={W.signIn} onPress={() => go("/c/giris")} />
        </div>
      </Frame>
    );
  if (state.at === "error")
    return (
      <Frame>
        <Line>{state.line}</Line>
      </Frame>
    );
  return (
    <SignIn invitation={token} title={W.invited(state.company)} help={W.invitedHelp} go={go} />
  );
}

/** The whole seconds until `end`, counted down; 0 when it has passed. */
function useSecondsTo(end: number): number {
  const [now, setNow] = useState(Date.now);
  const left = Math.max(0, Math.ceil((end - now) / 1000));
  useEffect(() => {
    setNow(Date.now());
    if (end <= Date.now()) return;
    const clock = setInterval(() => {
      setNow(Date.now());
      if (end <= Date.now()) clearInterval(clock);
    }, 250);
    return () => clearInterval(clock);
  }, [end]);
  return left;
}

/** The e-mail, then the code. "invitation" is the link's token, sent once with the code request. */
export function SignIn({
  invitation: token,
  title,
  help,
  go,
  first,
}: {
  invitation: string | null;
  title: string;
  help: string;
  go: (to: string) => void;
  first?: string;
}) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState(false);
  const [line, setLine] = useState<string | undefined>(first);
  // A lock or a closed access ends the code step: no box and no "Giriş yap", only the line and another address.
  const [stopped, setStopped] = useState(false);
  const [wrong, setWrong] = useState(false);
  // When a new code can go to each address asked for on this page: the same for any address, known or not.
  const [openAt, setOpenAt] = useState<Record<string, number>>({});
  const seconds = useSecondsTo(sentTo === null ? 0 : (openAt[sentTo] ?? 0));

  const ask = async (address: string) => {
    await askCode(address, token);
    setOpenAt((all) => ({ ...all, [address]: Date.now() + NEW_CODE_MS }));
  };

  const send = async () => {
    if (busy) return;
    if (!looksLikeEmail(email)) {
      setLine(W.badEmail);
      return;
    }
    const address = email.trim();
    setBusy(true);
    setLine(undefined);
    try {
      // Back at an address whose code has just gone: that code still holds, and no other would be sent.
      if ((openAt[address] ?? 0) <= Date.now()) await ask(address);
      setSentTo(address);
    } catch (err) {
      setLine(say(err));
    } finally {
      setBusy(false);
    }
  };

  // The code request again, for the same address: the same answer as the first.
  const sendAgain = async () => {
    if (again || seconds > 0 || sentTo === null) return;
    setAgain(true);
    setLine(undefined);
    try {
      await ask(sentTo);
      setCode("");
    } catch (err) {
      setLine(say(err));
    } finally {
      setAgain(false);
    }
  };

  const enter = async () => {
    if (busy || sentTo === null) return;
    const typed = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(typed)) {
      setLine(W.codeShape);
      return;
    }
    setBusy(true);
    setLine(undefined);
    try {
      go(firstScreen(await signIn(sentTo, typed)));
    } catch (err) {
      setLine(say(err));
      setWrong(err instanceof DoorError && err.refusal === "wrong_code");
      setStopped(
        err instanceof DoorError && (err.refusal === "locked" || err.refusal === "no_access"),
      );
      setBusy(false);
    }
  };

  const typeCode = (digits: string) => {
    setCode(digits);
    setWrong(false);
  };
  const otherAddress = () => {
    setSentTo(null);
    setCode("");
    setLine(undefined);
    setStopped(false);
  };

  return (
    <Frame>
      <h1 className="text-title text-pretty">{title}</h1>
      <Line>{sentTo === null ? help : W.codeSent(sentTo)}</Line>
      {sentTo === null ? (
        <form
          className="mt-8 grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <Field label={W.email} value={email} onChange={setEmail} onSend={() => void send()} />
          <Button kind="main" type="submit" label={W.sendCode} loading={busy} className="w-full" />
        </form>
      ) : stopped ? (
        <div className="mt-8 flex gap-3">
          <Button kind="quiet" label={W.otherEmail} onPress={otherAddress} />
        </div>
      ) : (
        <form
          className="mt-8 grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void enter();
          }}
        >
          <Digits label={W.code} value={code} onChange={typeCode} wrong={wrong} />
          <Button kind="main" type="submit" label={W.enter} loading={busy} className="w-full" />
          <div className="flex gap-3 max-rail:flex-col">
            <Button
              kind="quiet"
              label={seconds > 0 ? W.newCodeIn(seconds) : W.newCode}
              className="flex-1"
              closed={seconds > 0}
              loading={again}
              onPress={() => void sendAgain()}
            />
            <Button kind="quiet" label={W.otherEmail} onPress={otherAddress} className="flex-1" />
          </div>
        </form>
      )}
      <p role="alert" className="mt-4 min-h-5 text-pretty text-(--nw-late-word)">
        {line}
      </p>
    </Frame>
  );
}

/** /c: the first screen when this browser is signed in, else the sign-in. */
function Home({ go }: { go: (to: string) => void }) {
  const [out, setOut] = useState(false);
  useEffect(() => {
    let live = true;
    where().then(
      (place) => live && go(firstScreen(place)),
      () => live && setOut(true),
    );
    return () => {
      live = false;
    };
  }, [go]);
  if (!out)
    return (
      <Frame>
        <Line>{W.loading}</Line>
      </Frame>
    );
  return <SignIn invitation={null} title={W.signIn} help={W.signInHelp} go={go} />;
}
