// The tasks of both sides, wherever they stand: in a meeting, in the plan.

import type { HubTask } from "@hq/contracts";
import { Tick } from "../ui/parts/Pick.js";
import { sayFailure, useAct } from "./api.js";
import { dayMonth, placeInTime } from "./dates.js";
import { nameOf } from "./People.js";
import { isOurs } from "./place.js";
import { Quiet, useFrame } from "./windows/bits.js";
import { W } from "./words.js";

/** Who does what by when: the open ones first, a late one in red, my own with a box to tick. */
export function Tasks({ tasks }: { tasks: HubTask[] }) {
  const { today, me } = useFrame();
  const tick = useAct("tick_task");
  if (tasks.length === 0) return <Quiet>{W.noTasks}</Quiet>;
  const open = (task: HubTask) => task.done_at === null;
  const sorted = [...tasks].sort((a, b) => Number(open(b)) - Number(open(a)));
  return (
    <ul className="grid gap-3">
      {sorted.map((task) => {
        const late = open(task) && task.due !== null && task.due < today;
        const mine = task.owner.id === me.id;
        return (
          <li key={task.id} className="flex gap-3">
            <span className="mt-0.5">
              <Tick
                on={!open(task)}
                label={`${W.markDone}: ${task.text}`}
                busy={tick.isPending && tick.variables?.body.task_id === task.id}
                onPress={
                  open(task) && mine && !isOurs()
                    ? () => tick.mutate({ task_id: task.id })
                    : undefined
                }
              />
            </span>
            <span className="grid min-w-0 flex-1">
              <span className={open(task) ? "" : "text-grey-5"}>{task.text}</span>
              <span className="text-grey-5">
                {mine ? W.you : nameOf(task.owner)}
                {task.done_at !== null
                  ? `, ${W.doneOn(dayMonth(placeInTime(task.done_at).day))}`
                  : null}
                {tick.error && tick.variables?.body.task_id === task.id && (
                  <span role="alert" className="block text-(--nw-late-word)">
                    {sayFailure(tick.error)}
                  </span>
                )}
              </span>
            </span>
            {open(task) && task.due && (
              <span
                className={`flex-none ${late ? "self-start bg-(--nw-late-soft) px-2 text-(--nw-late-word)" : ""}`}
              >
                {dayMonth(task.due)}
                {late && <span className="sr-only">, {W.late}</span>}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
