// Task C2.3: the Sahip invites two to five colleagues (design page 5, section 4, step 9). A reading page: one e-mail
// box and one main button. The service answers every address alike (POST /api/c/invitations, routes/customer.ts), so
// this page never lists invitations and never says which address was taken: a list would show the addresses it
// quietly refused. The one refusal it tells is the one that does not depend on the address: every seat of the
// package is taken (the service counts them; data/door.ts, seatsLeft). An Üye has no such page (door/routes.tsx).

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { packageQuery } from "../api/queries.js";
import { DoorError, invite } from "../door/api.js";
import { H1, useTitle } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { Field } from "../ui/parts/Field.js";

export const INVITE = {
  title: "Ekibinizi davet edin",
  help: "İki ile beş iş arkadaşınızı e-postayla davet edin. Her biri e-postasına gelen kodla giriş yapar; şifre yoktur.",
  seats: (n: number) => `Paketiniz ${n} kişilik. Siz de bu sayıya dahilsiniz.`,
  email: "E-posta",
  send: "Davet gönder",
  // The same line for every address: it never says whether this one could be invited.
  sent: "Alındı. Bu adres davet edilebiliyorsa, davet e-postası birkaç dakika içinde gider. Davet 7 gün geçerlidir.",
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

export function Invite({ slug }: { slug: string }) {
  useTitle(INVITE.title);
  const seats = useQuery(packageQuery(slug)).data?.package?.seats ?? null;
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
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid w-full max-w-[720px] grid-cols-1 content-start gap-8 px-gutter py-6">
        <div className="grid gap-2">
          <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">
            {INVITE.title}
          </H1>
          <p className="leading-normal text-grey-6">{INVITE.help}</p>
          {seats !== null && <p className="leading-normal text-grey-5">{INVITE.seats(seats)}</p>}
        </div>
        <form
          className="grid max-w-[440px] gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <Field
            label={INVITE.email}
            value={email}
            onChange={setEmail}
            onSend={() => void send()}
          />
          <div className="flex gap-3">
            <Button kind="main" type="submit" label={INVITE.send} loading={busy} />
          </div>
          <p
            role={line?.refused ? "alert" : "status"}
            data-refused={line?.refused ? "" : undefined}
            className="min-h-5 text-name text-grey-6"
          >
            {line?.text}
          </p>
        </form>
      </div>
    </div>
  );
}
