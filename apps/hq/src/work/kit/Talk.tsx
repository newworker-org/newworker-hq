// "Görüşme iste": first what is sent and what becomes of it, with room for a line of their own, then the press that
// sends it. The topic is ours to fill in.

import { useState } from "react";
import type { z } from "zod";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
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
  const [note, setNote] = useState("");
  const send = useSend<void, T>(
    shape,
    () => path,
    "POST",
    () => (note.trim() ? { note: note.trim() } : {}),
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
          <div className="grid gap-4">
            <p>
              <span className="text-grey-5">Konu: </span>
              {about}
            </p>
            <Field
              kind="many"
              label="Eklemek istediğiniz (zorunlu değil)"
              value={note}
              onChange={setNote}
              max={1000}
              keepOnEsc
            />
            <p className="text-grey-5">
              Yanıtımız İş birliğimiz bölümünde, Talepler sayfasına gelir.
            </p>
          </div>
        </Box>
      )}
    </>
  );
}
