// The shapes the sheets read, from the contract.

import type { claimSheet, recordSheet, thingSheet } from "@hq/contracts";
import type { z } from "zod";

export type ThingSheetData = z.infer<typeof thingSheet>;
export type ClaimSheetData = z.infer<typeof claimSheet>["claim"];
export type RecordSheetData = z.infer<typeof recordSheet>["record"];
export type ClaimRef = ThingSheetData["claims"][number];
export type ClaimKind = ClaimRef["kind"];
export type ClaimTrust = ClaimRef["trust"];
export type ClaimState = ClaimSheetData["state"];
export type RecordState = RecordSheetData["state"];
