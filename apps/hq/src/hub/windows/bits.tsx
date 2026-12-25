// What the hub's windows share: a titled part, a page that is being read or could not be, a day as a calendar leaf.

import type { UseQueryResult } from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Button } from "../../ui/parts/Button.js";
import { PageEmpty, PageLoading } from "../../ui/parts/PageState.js";
import { codeOf, frameQuery, sayFailure } from "../api.js";
import { dayName, dayNumber, monthOf } from "../dates.js";
import { W } from "../words.js";

/** Who I am and what day it is. Everything in the hub stands under HubFrame, which draws nothing before it is known. */
export function useFrame() {
  const { data } = useQuery(frameQuery);
  if (!data) throw new Error("the hub's frame is not read yet");
  return data;
}

/** A part of a window: its name, how many, and what is in it. */
export function Part({
  name,
  count,
  children,
  className = "",
}: {
  name: ReactNode;
  count?: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`grid content-start gap-3 ${className}`}>
      <h3 className="flex items-baseline gap-2 text-lead font-medium">
        {name}
        {count !== undefined && count > 0 && <span className="num text-grey-5">{count}</span>}
      </h3>
      {children}
    </section>
  );
}

export const Quiet = ({ children }: { children: ReactNode }) => (
  <p className="text-grey-5">{children}</p>
);

/** What a window shows before its answer is there. */
export function Reading({ query, blocks }: { query: UseQueryResult; blocks: string[] }) {
  return (
    <div className="p-6 max-rail:p-4">
      {query.error ? (
        <PageEmpty
          line={sayFailure(query.error)}
          action={
            codeOf(query.error) === "not_found" ? undefined : (
              <Button
                label={W.retry}
                loading={query.isFetching}
                onPress={() => void query.refetch()}
              />
            )
          }
        />
      ) : (
        <PageLoading blocks={blocks} />
      )}
    </div>
  );
}

const LEAF = {
  plain: "border-grey-3 bg-grey-1 text-paper",
  quiet: "border-grey-2 bg-night text-grey-5",
  wait: "border-transparent bg-(--nw-wait-soft) text-(--nw-wait-word)",
  good: "border-transparent bg-(--nw-good-soft) text-(--nw-good-word)",
  meet: "border-transparent bg-(--nw-meet-soft) text-(--nw-meet-word)",
};
/** A day as a leaf of a calendar. The colour says what kind of day it is, the words say it too. */
export function Leaf({
  day,
  look = "plain",
  large = false,
}: {
  day: string;
  look?: keyof typeof LEAF;
  large?: boolean;
}) {
  return (
    <span
      className={`grid flex-none place-items-center content-center border ${LEAF[look]} ${large ? "h-32 w-full gap-0.5" : "h-16 w-16"}`}
    >
      <span className={large ? "" : "num"}>{monthOf(day)}</span>
      <b className={`font-medium ${large ? "text-figure leading-none" : "text-head leading-none"}`}>
        {dayNumber(day)}
      </b>
      {large && <span>{dayName(day)}</span>}
    </span>
  );
}
