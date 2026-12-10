// The whole page's states (design/README.md 11.4): loading draws grey-2 blocks at their final
// sizes; empty is one sentence and one action; error says what went wrong and what to do, with
// "Tekrar dene". The bar and the strip stay alive. Copies Vercel's skeletons, GitHub's empty states.

import type { ReactNode } from "react";
import { Button } from "./Button.js";
import { LONG_WAIT_MS, useAfter } from "./state.js";

/** One block of the skeleton: its final width and height, in classes. */
export type Block = string;

export function PageLoading({
  blocks = ["h-6 w-60", "h-[240px] w-[320px]", "h-[240px] w-[320px]", "h-8 w-full", "h-8 w-full"],
  waitLine = "Sunucu bekleniyor",
  long: forcedLong = false,
}: {
  blocks?: Block[];
  waitLine?: string;
  long?: boolean;
}) {
  const long = useAfter(true, LONG_WAIT_MS) || forcedLong;
  return (
    <div data-part="page.loading" aria-busy="true" className="flex flex-wrap gap-6">
      {blocks.map((block, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed blocks.
        <i key={i} aria-hidden="true" className={`block bg-grey-2 ${block}`} />
      ))}
      {long && (
        <p role="status" className="w-full text-grey-5">
          {waitLine}
        </p>
      )}
    </div>
  );
}

export function PageEmpty({ line, action }: { line: string; action?: ReactNode }) {
  return (
    <div data-part="page.empty" className="grid justify-items-start gap-3">
      <p className="text-grey-5">{line}</p>
      {action}
    </div>
  );
}

export function PageError({
  what,
  todo,
  onRetry,
  retrying = false,
}: {
  what: string;
  todo: string;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  return (
    <div data-part="page.error" className="grid justify-items-start gap-3">
      <p role="alert" className="font-medium">
        {what}
      </p>
      <p className="text-grey-6">{todo}</p>
      <Button label="Tekrar dene" loading={retrying} onPress={onRetry} />
    </div>
  );
}
