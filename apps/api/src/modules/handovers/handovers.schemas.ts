/**
 * QS-11 (P4) — Zod strict theo contracts/openapi.json (CreateHandoverRequest, ConfirmHandoverRequest).
 */
import { z } from "zod";
import { IdSchema } from "../delivery/schemas.js";

export const HandoverIdParamsSchema = z.strictObject({
  handoverId: IdSchema
});

export const CreateHandoverRequestSchema = z.strictObject({
  incidentId: IdSchema,
  toDriverId: IdSchema
});

export const ConfirmHandoverRequestSchema = z.strictObject({
  code: z.string().regex(/^[0-9]{6}$/)
});

export type CreateHandoverRequest = z.infer<typeof CreateHandoverRequestSchema>;
export type ConfirmHandoverRequest = z.infer<typeof ConfirmHandoverRequestSchema>;
