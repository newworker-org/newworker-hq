// What comes next after something was sent: the day and the hour by which we answer.

import { fullDay } from "../dates.js";
import { W } from "../words.js";
import { Leaf, useFrame } from "./bits.js";

export function AnswerBy({ day, time }: { day: string; time: string }) {
  const { today } = useFrame();
  return (
    <p className="flex items-center gap-4">
      <Leaf day={day} look="meet" />
      <span className="grid gap-0.5">
        <span className="text-grey-5">{W.answerBy}</span>
        <span className="text-lead font-medium">
          {day === today ? W.today : fullDay(day)}, {time}
        </span>
      </span>
    </p>
  );
}
