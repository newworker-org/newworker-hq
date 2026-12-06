// The shapes of the Queue calls, read from the contract's schemas (the contract package names no types for them).

import type { clashGroupReply, clashGroupView, queueLine, queueReply } from "@hq/contracts";
import type { z } from "zod";

export type QueueLine = z.infer<typeof queueLine>;
export type QueuePage = z.infer<typeof queueReply>;
export type ClashGroupView = z.infer<typeof clashGroupView>;
export type ClashGroupData = z.infer<typeof clashGroupReply>;
