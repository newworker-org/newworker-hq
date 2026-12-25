// Send a request: what kind, a title, a few words, and the product it is about. Sent, it says when the answer is due.

import type { HubRequestKind } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { Pick } from "../../ui/parts/Pick.js";
import { homeQuery, requestQuery, sayFailure, useAct } from "../api.js";
import { placeInTime } from "../dates.js";
import { useTyped } from "../kept.js";
import { ProductName } from "../ProductName.js";
import { W } from "../words.js";
import { AnswerBy } from "./AnswerBy.js";
import { useFrame } from "./bits.js";
import { Foot } from "./MeetingWindow.js";

/** `sent`: the number of the request, once it is sent. */
export type Requesting = { sent: number | null; onSent: (no: number) => void };

const KINDS: HubRequestKind[] = ["ask", "problem", "complaint"];
const isKind = (word: string): word is HubRequestKind => (KINDS as string[]).includes(word);

function useForm() {
  const { me } = useFrame();
  const key = `${me.id}.request`;
  const [kind, setKind] = useTyped(`${key}.kind`);
  const [title, setTitle] = useTyped(`${key}.title`);
  const [text, setText] = useTyped(`${key}.text`);
  const [product, setProduct] = useTyped(`${key}.product`);
  const products = useQuery(homeQuery).data?.products ?? [];
  return {
    ...{ title, setTitle, text, setText, setProduct, products, setKind },
    kind: isKind(kind) ? kind : ("ask" as const),
    // One that is no longer there is not sent.
    product: products.find((one) => one.id === product),
    clear: () => {
      for (const set of [setKind, setTitle, setText, setProduct]) set("");
    },
  };
}

export function RequestBody({ sent }: Requesting) {
  const form = useForm();
  if (sent !== null) return <Sent no={sent} />;
  const twice = (key: string) => form.products.filter((one) => one.product === key).length > 1;
  return (
    <div className="grid gap-6 p-6 max-rail:p-4">
      {/* biome-ignore lint/a11y/useSemanticElements: on and off buttons, one of them is on. */}
      <div role="group" aria-label={W.kindOf} className="flex flex-wrap gap-2">
        {KINDS.map((one) => (
          <Pick
            key={one}
            on={form.kind === one}
            label={W.kind[one]}
            onPress={() => form.setKind(one)}
            className="h-10 px-4"
          >
            {W.kind[one]}
          </Pick>
        ))}
      </div>
      <Field
        label={W.title}
        example={W.titleExample[form.kind]}
        value={form.title}
        onChange={form.setTitle}
        keepOnEsc
        max={200}
      />
      <Field
        kind="many"
        label={W.text}
        value={form.text}
        onChange={form.setText}
        keepOnEsc
        max={5000}
      />
      {form.products.length > 0 && (
        <section aria-label={W.product} className="grid gap-3">
          <h3 className="font-medium">{W.product}</h3>
          <div className="flex flex-wrap gap-2">
            {form.products.map((one) => {
              const on = form.product?.id === one.id;
              const line = twice(one.product) ? one.line : null;
              return (
                <Pick
                  key={one.id}
                  on={on}
                  label={line ? `${one.product}, ${line}` : one.product}
                  onPress={() => form.setProduct(on ? "" : one.id)}
                  className="h-10 gap-2 px-3"
                >
                  <ProductName product={one.product} />
                  {line && <span className="truncate text-grey-6">{line}</span>}
                </Pick>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

function Sent({ no }: { no: number }) {
  const { data } = useQuery(requestQuery(no));
  return (
    <div className="grid gap-5 p-6 max-rail:p-4">
      <p role="status" className="text-lead font-medium text-(--nw-good-word)">
        {W.requestSent}
      </p>
      {data && (
        <>
          <p className="text-pretty">{data.title}</p>
          <AnswerBy {...placeInTime(data.answer_due)} />
        </>
      )}
    </div>
  );
}

export function RequestFoot({ sent, onSent }: Requesting) {
  const form = useForm();
  const send = useAct("send_request");
  if (sent !== null) return null;
  const title = form.title.trim();
  const text = form.text.trim();
  return (
    <Foot
      sum={
        send.error && (
          <span role="alert" className="text-(--nw-late-word)">
            {sayFailure(send.error)}
          </span>
        )
      }
    >
      <Button
        kind="main"
        label={W.send}
        closed={title === ""}
        loading={send.isPending}
        onPress={() =>
          send.mutate(
            {
              kind: form.kind,
              title,
              ...(text === "" ? {} : { text }),
              ...(form.product ? { product_id: form.product.id } : {}),
            },
            {
              onSuccess: ({ no }) => {
                onSent(no);
                form.clear();
              },
            },
          )
        }
      />
    </Foot>
  );
}
