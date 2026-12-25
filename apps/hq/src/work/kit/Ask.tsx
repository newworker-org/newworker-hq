// What a page shows while it waits, when nothing came, and when it may not be seen. One place, so every page has them.

import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiFailure } from "../../api/client.js";
import { LoadLine } from "../../ui/parts/Busy.js";
import { Button } from "../../ui/parts/Button.js";
import { refusalOf } from "../api.js";
import { failure, W } from "../words.js";

export function Failed({ error, again }: { error: unknown; again?: () => void }) {
  const word = refusalOf(error);
  const line = error instanceof ApiFailure ? error.said?.line : undefined;
  return (
    <div role="alert" className="grid justify-items-start gap-3 py-6">
      <p className="text-grey-6">{failure(word, line)}</p>
      {word === "not_signed_in" ? (
        <Button label={W.signIn} href="/c/giris" />
      ) : (
        again && <Button label={W.retry} onPress={again} />
      )}
    </div>
  );
}

/** The bars of what is on its way, in the place it will take. */
export function Waits({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-busy="true" className="relative">
      <span className="sr-only">{W.loading}</span>
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: blank bars.
        <div key={i} className="flex h-11 items-center border-b border-grey-2 px-4 last:border-b-0">
          <i className={`block h-3 bg-grey-2 ${["w-3/5", "w-2/5", "w-1/2"][i % 3]}`} />
        </div>
      ))}
      <LoadLine />
    </div>
  );
}

/** The page of a question: what came, or why nothing did. What came once stays while it is asked again. */
export function Ask<T>({
  of,
  rows,
  children,
}: {
  of: UseQueryResult<T>;
  rows?: number;
  children: (data: T) => ReactNode;
}) {
  if (of.data !== undefined) return <>{children(of.data)}</>;
  if (of.error) return <Failed error={of.error} again={() => void of.refetch()} />;
  return <Waits rows={rows} />;
}
