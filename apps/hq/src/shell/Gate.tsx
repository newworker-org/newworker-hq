// Signed in or not. The page asks who is there, then shows the frame or one bare screen.
// The bare screens have no bar and no strip.

import { useQuery } from "@tanstack/react-query";
import { Outlet } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { failureCode } from "../api/client.js";
import { meQuery } from "../api/queries.js";
import { button, Mark } from "../ui/bits.js";
import { Frame, useSignOut } from "./Frame.js";

function Bare({ line, children }: { line: string; children: ReactNode }) {
  return (
    <main className="grid h-full place-items-center p-gutter">
      <div className="grid justify-items-start gap-4">
        <Mark className="size-[22px]" />
        <h1 className="text-head leading-[1.3] font-semibold">{line}</h1>
        {children}
      </div>
    </main>
  );
}

export function Gate() {
  const me = useQuery(meQuery);
  const signOut = useSignOut();
  if (me.isPending) return null;
  if (me.isSuccess) {
    return (
      <Frame person={me.data.person}>
        <Outlet />
      </Frame>
    );
  }
  const code = failureCode(me.error);
  if (code === "not_signed_in") {
    // In production Cloudflare Access sits in front and shows its e-mail code page on a reload.
    return (
      <Bare line="Sign in with your e-mail.">
        <a href={window.location.pathname + window.location.search} className={button(true)}>
          SIGN IN
        </a>
      </Bare>
    );
  }
  if (code === "not_on_the_list") {
    return (
      <Bare line="This address is not on the list.">
        <button type="button" className={button()} onClick={() => void signOut()}>
          SIGN OUT
        </button>
      </Bare>
    );
  }
  return (
    <Bare line="The HQ did not answer.">
      <button type="button" className={button()} onClick={() => void me.refetch()}>
        TRY AGAIN
      </button>
    </Bare>
  );
}
