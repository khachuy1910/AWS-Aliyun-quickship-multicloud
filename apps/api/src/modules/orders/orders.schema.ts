import { z } from 'zod/v3';

export const QuoteRequestSchema = z.object({
  weightGram: z.number().int().min(1, 'Khối lượng tối thiểu 1 gram').max(30000, 'Khối lượng tối đa 30,000 gram'),
}).strict();

export const CreateOrderRequestSchema = z.object({
  pickupContactName: z.string().min(1, 'Tên người gửi không được để trống').max(100),
  pickupPhone: z.string().regex(/^\+?[0-9]{8,15}$/, 'Số điện thoại người gửi không hợp lệ (8-15 chữ số)'),
  pickupAddress: z.string().min(1, 'Địa chỉ lấy hàng không được để trống').max(500),
  recipientName: z.string().min(1, 'Tên người nhận không được để trống').max(100),
  recipientPhone: z.string().regex(/^\+?[0-9]{8,15}$/, 'Số điện thoại người nhận không hợp lệ (8-15 chữ số)'),
  deliveryAddress: z.string().min(1, 'Địa chỉ giao hàng không được để trống').max(500),
  weightGram: z.number().int().min(1, 'Khối lượng tối thiểu 1 gram').max(30000, 'Khối lượng tối đa 30,000 gram'),
  note: z.string().max(1000).optional(),
}).strict();

export const OrderIdParamSchema = z.object({
  orderId: z.string().uuid('ID đơn hàng phải là UUID hợp lệ'),
}).strict();

export const TrackingCodeParamSchema = z.object({
  trackingCode: z.string().regex(/^[A-Za-z0-9_-]{22}$/, 'Mã vận đơn phải gồm đúng 22 ký tự base64url'),
}).strict();

export const ListOrdersQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum([
    'PENDING', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'DELIVERY_FAILED', 'RETURNED', 'CANCELLED'
  ]).optional(),
}).strict();

export type QuoteRequest = z.infer<typeof QuoteRequestSchema>;
export type CreateOrderRequest = z.infer<typeof CreateOrderRequestSchema>;
export type ListOrdersQuery = z.infer<typeof ListOrdersQuerySchema>;
