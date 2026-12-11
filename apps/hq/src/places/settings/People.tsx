// C2.3: Kişiler in a company Brain's Ayarlar, for a founder only: the founder's invitation (POST
// /api/brains/:slug/invitations), so the first invitation (to the Sahip) can be sent from the HQ. An e-mail, Sahip or
// Üye, one main button, then one plain line. The seats of the package hold here too: the service refuses past them.

import { useState } from "react";
import { ApiFailure, api } from "../../api/client.js";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";

export const PEOPLE = {
  title: "Kişiler",
  help: "Müşterinin bir kişisini bu Beyne davet edin. Davet 7 gün geçerlidir; kişi e-postasına gelen kodla girer.",
  email: "E-posta",
  owner: "Sahip",
  member: "Üye",
  role: "Rol",
  send: "Davet et",
  sent: "Davet gönderildi.",
  notSent: "Davet hazır ama e-posta gitmedi.",
  badEmail: "Bu bir e-posta adresine benzemiyor.",
  refusals: {
    already_member: "Bu adres zaten bir Beynin kişisi. Bir adres yalnızca bir Beyne girer.",
    not_a_customer: "Bu adres bizden biri ya da bir misafir. Müşteri olarak davet edilemez.",
    brain_closed: "Bu Beyin açık bir şirket Beyni değil. Davet gönderilemez.",
    already_invited: "Bu adrese açık bir davet zaten var.",
    not_allowed: "Davet etmeyi yalnızca kurucular yapabilir.",
  } as Record<string, string>,
  full: (n: number) => `Paketteki ${n} kişilik yer dolu. Yeni biri için paketi büyütün.`,
  failed: "Şu an olmadı. Biraz sonra yeniden deneyin.",
} as const;

const looksLikeEmail = (v: string) => /^[^@\s]+@[^@\s]+$/.test(v.trim());

export function refusalOf(err: unknown): string {
  if (!(err instanceof ApiFailure)) return PEOPLE.failed;
  if (err.said?.error === "no_seat" && err.said.seats !== undefined)
    return PEOPLE.full(err.said.seats);
  if (err.code === "bad_request") return PEOPLE.badEmail;
  return PEOPLE.refusals[err.said?.error ?? err.code] ?? PEOPLE.failed;
}

export function PeopleBlock({ slug }: { slug: string }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"owner" | "member">("owner");
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<{ text: string; refused: boolean } | null>(null);

  const send = async () => {
    if (busy) return;
    if (!looksLikeEmail(email)) {
      setLine({ text: PEOPLE.badEmail, refused: true });
      return;
    }
    setBusy(true);
    setLine(null);
    try {
      const made = await api.invite(slug, { email: email.trim(), role });
      setEmail("");
      setLine({ text: made.mail === "sent" ? PEOPLE.sent : PEOPLE.notSent, refused: false });
    } catch (err) {
      setLine({ text: refusalOf(err), refused: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="grid max-w-[440px] gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <p className="leading-normal text-grey-6">{PEOPLE.help}</p>
      <Field label={PEOPLE.email} value={email} onChange={setEmail} onSend={() => void send()} />
      <fieldset aria-label={PEOPLE.role} className="flex gap-2">
        <Button
          size="S"
          label={PEOPLE.owner}
          pressed={role === "owner"}
          onPress={() => setRole("owner")}
        />
        <Button
          size="S"
          label={PEOPLE.member}
          pressed={role === "member"}
          onPress={() => setRole("member")}
        />
      </fieldset>
      <div className="flex gap-3">
        <Button kind="main" type="submit" label={PEOPLE.send} loading={busy} />
      </div>
      <p role={line?.refused ? "alert" : "status"} className="min-h-5 text-name text-grey-6">
        {line?.text}
      </p>
    </form>
  );
}
