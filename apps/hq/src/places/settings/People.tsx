// C2.3: Kişiler in a company Brain's Ayarlar, for a founder only: who is in or invited and the seats (GET
// /api/brains/:slug/people), and the founder's invitation (POST /api/brains/:slug/invitations), so the first invitation
// (to the Sahip) can be sent from the HQ. An e-mail, Sahip or Üye, one main button, then one plain line; when the mail
// did not go, "Yeniden gönder" sends it again. The seats hold here too: when they are full the form goes.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiFailure, api } from "../../api/client.js";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { PeopleList, seatsLeft } from "../PeopleList.js";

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
  again: "Yeniden gönder",
  left: (n: number) => `${n} kişi daha davet edilebilir.`,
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
  const queries = useQueryClient();
  const key = ["brains", slug, "people"];
  const list = useQuery({ queryKey: key, queryFn: () => api.people(slug) });
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"owner" | "member">("owner");
  const [busy, setBusy] = useState(false);
  // The invitation whose mail did not go: "Yeniden gönder" sends it again.
  const [unsent, setUnsent] = useState<string | null>(null);
  const [line, setLine] = useState<{ text: string; refused: boolean } | null>(null);

  const answered = (made: Awaited<ReturnType<typeof api.invite>>) => {
    setUnsent(made.mail === "sent" ? null : made.invitation.id);
    setLine({ text: made.mail === "sent" ? PEOPLE.sent : PEOPLE.notSent, refused: false });
  };
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setLine(null);
    try {
      await work();
    } catch (err) {
      setUnsent(null);
      setLine({ text: refusalOf(err), refused: true });
    } finally {
      setBusy(false);
      void queries.invalidateQueries({ queryKey: key });
    }
  };
  const send = () => {
    if (!looksLikeEmail(email)) {
      setLine({ text: PEOPLE.badEmail, refused: true });
      return;
    }
    void run(async () => {
      answered(await api.invite(slug, { email: email.trim(), role }));
      setEmail("");
    });
  };
  const again = (id: string) => void run(async () => answered(await api.inviteAgain(slug, id)));

  const left = list.data ? seatsLeft(list.data) : null;
  const full = left === 0 && list.data?.seats != null;
  return (
    <div className="grid max-w-[560px] gap-4">
      <p className="leading-normal text-grey-6">{PEOPLE.help}</p>
      {list.data && <PeopleList reply={list.data} />}
      {full ? (
        <p data-full="" className="leading-normal text-paper">
          {PEOPLE.full(list.data?.seats ?? 0)}
        </p>
      ) : (
        <form
          className="grid max-w-[440px] gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          {left !== null && <p className="text-grey-6">{PEOPLE.left(left)}</p>}
          <Field label={PEOPLE.email} value={email} onChange={setEmail} onSend={send} />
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
        </form>
      )}
      <div className="flex min-h-7 items-center gap-3">
        <p role={line?.refused ? "alert" : "status"} className="text-name text-grey-6">
          {line?.text}
        </p>
        {unsent !== null && (
          <Button size="S" label={PEOPLE.again} loading={busy} onPress={() => again(unsent)} />
        )}
      </div>
    </div>
  );
}
