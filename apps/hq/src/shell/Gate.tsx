// Signed in or not. The page asks who is there, then shows the frame or one bare screen.
// The bare screens have no bar and no strip.

import { useQuery } from "@tanstack/react-query";
import { Outlet, useLocation } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { doorQuery, meQuery, useAsked } from "../api/queries.js";
import { button, Mark, useTitle } from "../ui/bits.js";
import { failureLine, Loading, NoAccess, TryAgain } from "../ui/states.js";
import { Frame } from "./Frame.js";
import { useSignOut } from "./signOut.js";

function Bare({ line, children }: { line: string; children: ReactNode }) {
  useTitle();
  return (
    <main className="grid h-full place-items-center p-gutter">
      <div className="grid justify-items-start gap-4">
        <Mark className="size-[22px]" />
        <h1 className="text-head leading-[1.3] font-medium" aria-live="polite">
          {line}
        </h1>
        {children}
      </div>
    </main>
  );
}

function SignIn() {
  // A full load of the address the person is at, not a move inside the page.
  // In production Cloudflare Access sits in front and answers that load with its e-mail code page.
  const here = useLocation({ select: (location) => location.href });
  return (
    <Bare line="E-postanızla giriş yapın.">
      <a href={here} className={button(true)}>
        Giriş yapın
      </a>
    </Bare>
  );
}

function NotOnTheList() {
  const out = useSignOut();
  return (
    <Bare line="Bu adres listede yok.">
      <NoAccess
        action={
          <button type="button" className={button()} onClick={() => out.mutate()}>
            Çıkış
          </button>
        }
      />
      {out.isError && <p role="alert">Çıkış yapılamadı.</p>}
    </Bare>
  );
}

export function Gate() {
  const me = useAsked(meQuery);
  const door = useQuery(doorQuery);
  // These two leave the frame. Any other failure keeps it, once a person is known:
  // what they typed stays, and the page they are on says what went wrong.
  if (!door.data || me.code === "not_signed_in") return <SignIn />;
  if (me.code === "not_on_the_list") return <NotOnTheList />;
  if (me.data) {
    return (
      <Frame person={me.data.person}>
        <Outlet />
      </Frame>
    );
  }
  if (me.code === null) {
    return (
      <main className="grid h-full place-items-center p-gutter">
        <Loading />
      </main>
    );
  }
  return (
    <Bare line={failureLine(me)}>
      <TryAgain asked={me} />
    </Bare>
  );
}
