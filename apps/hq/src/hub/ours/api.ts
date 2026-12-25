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
  hubOursCustomers,
} from "@hq/contracts";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { ask } from "../../api/client.js";
import { homeQuery, readAgain, stageQuery } from "../api.js";
import { place } from "../place.js";

export const customersQuery = queryOptions({
  queryKey: ["customers"],
  queryFn: ({ signal }) => ask(hubOursCustomers, "/customers", undefined, signal),
});

/** The same answers as the customer's, read through our shapes (place.ts): `marks` is in them. */
const marksIn = <M = HubOursMarks>(answer: object | undefined) =>
  (answer as { marks?: M } | undefined)?.marks;
export const homeMarks = (home: object) => marksIn<HubOursHome["marks"]>(home);
export const useHomeMarks = () => homeMarks(useQuery(homeQuery).data ?? {});
export const useStageMarks = (no: number) => marksIn(useQuery(stageQuery(no)).data);

type Body<A extends HubOursAct> = z.input<(typeof HUB_OURS_ACTS)[A]["body"]>;
type Answer<A extends HubOursAct> = z.output<(typeof HUB_OURS_ACTS)[A]["answer"]>;
/** Does one act of ours. After it everything of this customer is read again. */
export function useOursAct<A extends HubOursAct>(act: A) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (body: Body<A>) =>
      ask(
        HUB_OURS_ACTS[act].answer as unknown as z.ZodType<Answer<A>>,
        `${place().api}/acts/${act}`,
        { method: "POST", body: HUB_OURS_ACTS[act].body.parse(body) },
      ),
    onSettled: () => readAgain(queries),
  });
}
