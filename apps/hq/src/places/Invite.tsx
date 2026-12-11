// Task C2.3: the Sahip invites colleagues (design page 5, section 4, step 9). A reading page: who is in or invited,
// how many seats are left, one e-mail box and one main button. The service answers every address alike (POST
// /api/c/invitations): an address of ours, a guest's or another Brain's member's is held (0066), so it is listed and
// takes its seat like any other, and nothing on this page says whether a mail went. When every seat is taken the form
// goes: one line says so. An Üye has no such page (door/routes.tsx).

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DoorError, invite, people } from "../door/api.js";
import { H1, useTitle } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { Field } from "../ui/parts/Field.js";
import { PageLoading } from "../ui/parts/PageState.js";
import { PeopleList, seatsLeft } from "./PeopleList.js";

/** Their Brain's people (GET /api/c/people): the Sahip's only. */
export const peopleQuery = { queryKey: ["door", "people"], queryFn: people } as const;

export const INVITE = {
  title: "Ekibinizi davet edin",
  help: "İş arkadaşlarınızı e-postayla davet edin. Her biri e-postasına gelen kodla giriş yapar.",
  left: (n: number) => `${n} kişi daha davet edebilirsiniz.`,
  email: "E-posta",
  send: "Davet gönder",
  // The same line for every address: it never says whether this one could be invited.
  sent: "Alındı. Davet 7 gün geçerlidir.",
  full: (n: number) =>
    `Paketinizdeki ${n} kişilik yer dolu. Yeni biri için newworker'daki kişinizle konuşun.`,
  fullNoNumber: "Paketinizdeki yerler dolu. Yeni biri için newworker'daki kişinizle konuşun.",
  badEmail: "Bu bir e-posta adresine benzemiyor.",
  notOwner: "Davet etmeyi yalnızca Sahip yapabilir.",
  offline: "Çevrimdışısınız. Bağlantınızı kontrol edip yeniden deneyin.",
  failed: "Şu an olmadı. Biraz sonra yeniden deneyin.",
} as const;

const looksLikeEmail = (v: string) => /^[^@\s]+@[^@\s]+$/.test(v.trim());

function refusalLine(err: unknown): string {
  if (!(err instanceof DoorError)) return INVITE.failed;
  if (err.refusal === "no_seat")
    return err.seats === null ? INVITE.fullNoNumber : INVITE.full(err.seats);
  if (err.refusal === "bad_request") return INVITE.badEmail;
  if (err.refusal === "not_allowed") return INVITE.notOwner;
  if (err.refusal === "offline") return INVITE.offline;
  return INVITE.failed;
}

export function Invite({ slug: _slug }: { slug: string }) {
  useTitle(INVITE.title);
  const queries = useQueryClient();
  const list = useQuery(peopleQuery);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<{ text: string; refused: boolean } | null>(null);

  const send = async () => {
    if (busy) return;
    if (!looksLikeEmail(email)) {
      setLine({ text: INVITE.badEmail, refused: true });
      return;
    }
    setBusy(true);
    setLine(null);
    try {
      await invite(email.trim());
      setEmail("");
      setLine({ text: INVITE.sent, refused: false });
    } catch (err) {
      setLine({ text: refusalLine(err), refused: true });
    } finally {
      setBusy(false);
      void queries.invalidateQueries({ queryKey: peopleQuery.queryKey });
    }
  };

  const left = list.data ? seatsLeft(list.data) : null;
  const full = left === 0 && list.data?.seats != null;
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid w-full max-w-[720px] grid-cols-1 content-start gap-8 px-gutter py-6">
        <div className="grid gap-2">
          <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">
            {INVITE.title}
          </H1>
          <p className="leading-normal text-grey-6">{INVITE.help}</p>
        </div>
        {list.data === undefined ? (
          list.error ? (
            <p className="text-grey-5">{INVITE.failed}</p>
          ) : (
            <PageLoading blocks={["h-[120px] w-[440px]"]} />
          )
        ) : (
          <>
            <PeopleList reply={list.data} />
            {full ? (
              <p role="status" data-full="" className="leading-normal text-paper">
                {INVITE.full(list.data.seats ?? 0)}
              </p>
            ) : (
              <form
                className="grid max-w-[440px] gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send();
                }}
              >
                {left !== null && <p className="text-grey-6">{INVITE.left(left)}</p>}
                <Field
                  label={INVITE.email}
                  value={email}
                  onChange={setEmail}
                  onSend={() => void send()}
                />
                <div className="flex gap-3">
                  <Button kind="main" type="submit" label={INVITE.send} loading={busy} />
                </div>
              </form>
            )}
            {/* When every seat is taken the full line says it all: no other line beside it. */}
            {!full && (
              <p
                role={line?.refused ? "alert" : "status"}
                data-refused={line?.refused ? "" : undefined}
                className="min-h-5 text-name text-grey-6"
              >
                {line?.text}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
