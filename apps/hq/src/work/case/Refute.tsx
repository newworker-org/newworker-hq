// "Bu yanlış" on a finding: a person who knows better says so, with the reason. What will happen is said before it does.

import { type WorkCase, type WorkClaim, workCase } from "@hq/contracts";
import { useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { toasts } from "../../ui/parts/Toast.js";
import { refusalOf, sentenceIn, useSend } from "../api.js";
import { useFrame } from "../Shell.js";
import { failure } from "../words.js";

/** What fell already, or was never found, cannot be said to be wrong. */
const stands = (claim: WorkClaim) => claim.mark !== "unknown" && claim.check !== "does_not_hold";

export function Refute({ claim, team, no }: { claim: WorkClaim; team: string; no: number }) {
  const { can } = useFrame();
  const [why, setWhy] = useState<string | null>(null);
  const send = useSend<{ why: string }, WorkCase>(
    workCase,
    () => `teams/${team}/cases/${no}/claims/${claim.no}/refute`,
  );
  if (!can.decide || !stands(claim)) return null;
  if (why === null)
    return (
      <div>
        <Button size="S" label="Bu yanlış" onPress={() => setWhy("")} />
      </div>
    );
  const ready = why.trim().length > 2;
  const go = () =>
    ready &&
    void send.mutateAsync({ why: why.trim() }).then(
      ({ score }) => {
        setWhy(null);
        toasts.show({
          line: `Bulgu ${claim.no} artık sayılmıyor.${score ? ` Puan ${score.value}, sınır ${score.line}.` : ""}`,
        });
      },
      () => {},
    );
  return (
    <div className="grid max-w-140 gap-4 border-t border-grey-2 pt-4">
      <p className="text-grey-6">
        Bu bulgu artık sayılmaz ve dosyanın puanı yeniden hesaplanır.{" "}
        {claim.carries.length > 0
          ? `Etkilenecek yer: ${claim.carries.join(", ")}. `
          : "Puanda bir yeri yok, puan değişmeyebilir. "}
        Bulgu silinmez, adınız ve nedeniniz yanında kalır.
      </p>
      <Field
        kind="many"
        label="Neden yanlış? Doğrusunu biliyorsanız yazın."
        value={why}
        onChange={setWhy}
        onSend={go}
        max={1000}
      />
      {send.error && (
        <p role="alert" className="text-(--nw-late-word)">
          {failure(refusalOf(send.error), sentenceIn(send.error))}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button label="Geri" onPress={() => setWhy(null)} />
        <Button
          kind="danger"
          label="Yanlış olarak işaretle"
          closed={!ready}
          loading={send.isPending}
          onPress={go}
        />
      </div>
    </div>
  );
}
