// What our side asks beside the customer's own reads (docs/contracts/api.md, "Our side of the hub").
//
//   GET  /api/customers                          every customer, by name
//   GET  /api/customers/<short>/hub/...          the customer's reads (../api.ts), each with `marks`: what only we see
//   POST /api/customers/<short>/hub/acts/<act>   one thing one of us does (HUB_OURS_ACTS)

import {
  HUB_OURS_ACTS,
  type HubOursAct,
  type HubOursHome,
  type HubOursMarks,
  hubOursChanges,
  hubOursCustomers,
} from "@hq/contracts";
import { queryOptions, useQuery } from "@tanstack/react-query";
import type { z } from "zod";
import { ApiFailure, ask } from "../../api/client.js";
import { homeQuery, planQuery, sayFailure, stageQuery, useWrite } from "../api.js";
import { place } from "../place.js";
import { marksOf } from "./drafts.js";
import { O } from "./words.js";

export const customersQuery = queryOptions({
  queryKey: ["customers"],
  queryFn: ({ signal }) => ask(hubOursCustomers, "/customers", undefined, signal),
});

/** Everything of this customer that is not published. Its key is the hub's, so it is read again after every act. */
export const changesQuery = queryOptions({
  queryKey: ["hub", "changes"],
  queryFn: ({ signal }) => ask(hubOursChanges, `${place().api}/changes`, undefined, signal),
});

/** The same answers as the customer's, read through our shapes (place.ts): `marks` is in them. */
const marksIn = <M = HubOursMarks>(answer: object | undefined) =>
  (answer as { marks?: M } | undefined)?.marks;
export const homeMarks = (home: object) => marksIn<HubOursHome["marks"]>(home);
export const useHomeMarks = () => homeMarks(useQuery(homeQuery).data ?? {});
export const useStageMarks = (no: number) => marksIn(useQuery(stageQuery(no)).data);

type Body<A extends HubOursAct> = z.input<(typeof HUB_OURS_ACTS)[A]["body"]>;
type Answer<A extends HubOursAct> = z.output<(typeof HUB_OURS_ACTS)[A]["answer"]>;
/** Does one act of ours, as useAct does the customer's. */
export const useOursAct = <A extends HubOursAct>(act: A) =>
  useWrite((body: Body<A>) =>
    ask(
      HUB_OURS_ACTS[act].answer as unknown as z.ZodType<Answer<A>>,
      `${place().api}/acts/${act}`,
      {
        method: "POST",
        body: HUB_OURS_ACTS[act].body.parse(body),
      },
    ),
  );

/** Every change that is not published, on whatever page. */
export const useDrafts = () => marksOf(useQuery(planQuery).data);

export const sayOurs = (error: unknown): string =>
  (error instanceof ApiFailure && O.refused[error.said?.error ?? ""]) || sayFailure(error);
