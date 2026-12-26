// "Görüşme iste": first what is sent and what becomes of it, then the press that sends it. The topic is ours to fill in;
// the service takes no note with it, so the window offers none and says where one can be written.

import { useState } from "react";
import type { z } from "zod";
import { Button } from "../../ui/parts/Button.js";
import { refusalOf, useSend } from "../api.js";
import { failure } from "../words.js";
import { Box } from "./Box.js";

export function TalkButton<T>({
  shape,
  path,
  about,
  main = false,
}: {
  shape: z.ZodType<T>;
  path: string;
  /** What the talk is on: a product, a team. */
  about: string;
  main?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const send = useSend<void, T>(
    shape,
    () => path,
    "POST",
    () => ({}),
  );
  const close = () => setOpen(false);
  return (
    <>
      <Button
        kind={main ? "main" : "quiet"}
        label="Görüşme iste"
        expanded={open}
        onPress={() => setOpen(true)}
      />
      {open && (
        <Box
          open
          onClose={close}
          title="Görüşme iste"
          foot={
            <>
              <Button label="Geri" onPress={close} />
              <Button
                kind="main"
                label="Talebi gönder"
                loading={send.isPending}
                error={send.error ? failure(refusalOf(send.error)) : undefined}
                onPress={() => void send.mutateAsync().then(close, () => {})}
              />
            </>
          }
        >
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2">
            <dt className="text-grey-5">Konu</dt>
            <dd className="text-paper">{about}</dd>
            <dt className="text-grey-5">Giden</dt>
            <dd className="text-grey-7">
              Bu konu ve adınız. Talep, İş birliğimiz bölümünde açılır, yanıtımız da oraya gelir.
              Eklemek istediğinizi talebin altına yazabilirsiniz.
            </dd>
          </dl>
        </Box>
      )}
    </>
  );
}
