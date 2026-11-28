
import { z } from "zod";

const phoneSchema = z.string().regex(/^\+?[0-9]{8,15}$/);

const uuidSchema = z.uuidv4();

export const documentSnapshotSchema = z.strictObject({
  pickupContactName: z.string().min(1).max(100),
  pickupPhone: phoneSchema,
  pickupAddress: z.string().min(1).max(500),

  recipientName: z.string().min(1).max(100),
  recipientPhone: phoneSchema,
  deliveryAddress: z.string().min(1).max(500),

  weightGram: z.number().int().min(1).max(30000),
  note: z.string().max(1000).optional(),

  orderId: uuidSchema,
  trackingCode: z.string().regex(/^[A-Za-z0-9_-]{22}$/),

  feeVnd: z.number().int().min(0),
  createdAt: z.iso.datetime(),
  trackingUrl: z.url()
});

export const renderDocumentRequestSchema = z.strictObject({
  jobId: uuidSchema,
  payloadHash: z.string().regex(/^[a-f0-9]{64}$/),
  snapshot: documentSnapshotSchema
});

export type DocumentSnapshot = z.infer<
  typeof documentSnapshotSchema
>;

export type RenderDocumentRequest = z.infer<
  typeof renderDocumentRequestSchema
>;
