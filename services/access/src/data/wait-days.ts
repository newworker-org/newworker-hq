// A1.1 (0051): how long a step waits for a person before it turns "Durdu" (wait_expired), per Brain.

import { PERSON_WAIT_DAYS } from "@hq/contracts";

/**
 * The days a step of a task's Brain waits for a person, as SQL over a task row named `alias`: its Brain's
 * person_wait_days, or PERSON_WAIT_DAYS for a task with no Brain. `alias` is always a name written in code.
 */
export const waitDaysOf = (alias: string) =>
  `coalesce((select b.person_wait_days from brain b where b.id = ${alias}.brain_id), ${PERSON_WAIT_DAYS})`;
