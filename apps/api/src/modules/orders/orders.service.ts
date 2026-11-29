import { localDownload, usesLocalStorage } from '../../common/local-download.js';
import crypto from 'node:crypto';
import { pool } from '../../database/pool.js';
import { AppError } from '../../common/errors.js';
import { canonicalJsonStringify } from '../../common/canonical-json.js';
import { PUBLIC_EVENT_COLUMNS, toPublicEvent } from './public-event.js';
import type { CreateOrderRequest, ListOrdersQuery, QuoteRequest } from './orders.schema.js';
import type { AuthUser } from '../../middleware/auth.js';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

export interface OrderDto {
  id: string;
  trackingCode: string;
  senderId: string;
  currentDriverId: string | null;
  pickupContactName: string;
  pickupPhone: string;
  pickupAddress: string;
  recipientName: string;
  recipientPhone: string;
  deliveryAddress: string;
  weightGram: number;
  feeVnd: number;
  note?: string;
  status: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentJobDto {
  id: string;
  orderId: string;
  status: 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED';
  attempts: number;
  lastErrorCode: string | null;
  updatedAt: string;
}

export function mapRowToOrderDto(row: RowDataPacket): OrderDto {
  return {
    id: row.id,
    trackingCode: row.tracking_code,
    senderId: row.sender_id,
    currentDriverId: row.current_driver_id || null,
    pickupContactName: row.pickup_contact_name,
    pickupPhone: row.pickup_phone,
    pickupAddress: row.pickup_address,
    recipientName: row.recipient_name,
    recipientPhone: row.recipient_phone,
    deliveryAddress: row.delivery_address,
    weightGram: row.weight_gram,
    feeVnd: row.fee_vnd,
    note: row.note ?? undefined,
    status: row.status,
    version: row.version,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export class OrdersService {
  /**
   * Calculate standard QuickShip fee formula (docs/03-domain.md line 10)
   */
  calculateFeeVnd(weightGram: number): number {
    if (weightGram < 1 || weightGram > 30000) {
      throw AppError.badRequest('Khối lượng hàng hóa phải từ 1g đến 30,000g.');
    }
    return 20000 + Math.max(0, Math.ceil(weightGram / 1000) - 1) * 5000;
  }

  quote(input: QuoteRequest): { weightGram: number; feeVnd: number } {
    const feeVnd = this.calculateFeeVnd(input.weightGram);
    return {
      weightGram: input.weightGram,
      feeVnd,
    };
  }

  async createOrder(input: CreateOrderRequest, user: Pick<AuthUser, "id">, connection: PoolConnection): Promise<OrderDto> {
    const feeVnd = this.calculateFeeVnd(input.weightGram);
    const orderId = crypto.randomUUID();
    // 128-bit random encode base64url (22 characters) per docs/03-domain.md line 5
    const trackingCode = crypto.randomBytes(16).toString('base64url');
    const now = new Date();

    // 1. Insert Order
    await connection.query(
      `INSERT INTO orders (
         id, tracking_code, sender_id, current_driver_id,
         pickup_contact_name, pickup_phone, pickup_address,
         recipient_name, recipient_phone, delivery_address,
         weight_gram, fee_vnd, note, status, version, created_at, updated_at
       ) VALUES (
         ?, ?, ?, NULL,
         ?, ?, ?,
         ?, ?, ?,
         ?, ?, ?, 'PENDING', 1, ?, ?
       );`,
      [
        orderId, trackingCode, user.id,
        input.pickupContactName.trim(), input.pickupPhone.trim(), input.pickupAddress.trim(),
        input.recipientName.trim(), input.recipientPhone.trim(), input.deliveryAddress.trim(),
        input.weightGram, feeVnd, input.note ? input.note.trim() : null, now, now
      ]
    );

    // 2. Insert Tracking Event
    await connection.query(
      `INSERT INTO tracking_events (
         id, order_id, actor_id, event_type, order_status, public_message, internal_note, created_at
       ) VALUES (
         ?, ?, ?, 'ORDER_CREATED', 'PENDING', 'Đơn hàng đã được tạo thành công trên hệ thống.', NULL, ?
       );`,
      [crypto.randomUUID(), orderId, user.id, now]
    );

    // 3. Insert Document Job (Async Aliyun render queue)
    const snapshot = {
      pickupContactName: input.pickupContactName.trim(),
      pickupPhone: input.pickupPhone.trim(),
      pickupAddress: input.pickupAddress.trim(),
      recipientName: input.recipientName.trim(),
      recipientPhone: input.recipientPhone.trim(),
      deliveryAddress: input.deliveryAddress.trim(),
      weightGram: input.weightGram,
      orderId,
      trackingCode,
      feeVnd,
      createdAt: now.toISOString(),
      trackingUrl: new URL(`/track/${trackingCode}`, process.env.PUBLIC_APP_URL).href,
      ...(input.note ? { note: input.note.trim() } : {}),
    };

    const canonicalSnapshot = canonicalJsonStringify(snapshot);
    const payloadHash = crypto.createHash('sha256').update(canonicalSnapshot, 'utf8').digest('hex');

    await connection.query(
      `INSERT INTO document_jobs (
         id, order_id, status, payload_json, payload_hash, attempts, next_attempt_at, created_at, updated_at
       ) VALUES (
         ?, ?, 'PENDING', ?, ?, 0, ?, ?, ?
       );`,
      [crypto.randomUUID(), orderId, JSON.stringify(snapshot), payloadHash, now, now, now]
    );

    return {
      id: orderId,
      trackingCode,
      senderId: user.id,
      currentDriverId: null,
      pickupContactName: input.pickupContactName.trim(),
      pickupPhone: input.pickupPhone.trim(),
      pickupAddress: input.pickupAddress.trim(),
      recipientName: input.recipientName.trim(),
      recipientPhone: input.recipientPhone.trim(),
      deliveryAddress: input.deliveryAddress.trim(),
      weightGram: input.weightGram,
      feeVnd,
      note: input.note ? input.note.trim() : undefined,
      status: 'PENDING',
      version: 1,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
  }

  async listOrders(query: ListOrdersQuery, user: AuthUser): Promise<{ orders: OrderDto[]; total: number }> {
    const page = query.page;
    const pageSize = query.pageSize;
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const params: string[] = [];

    // Role-based scope (docs/05-api-integration.md line 13 & docs/04-data.md line 18)
    if (user.role === 'SENDER') {
      conditions.push('sender_id = ?');
      params.push(user.id);
    } else if (user.role === 'DRIVER') {
      conditions.push('current_driver_id = ?');
      params.push(user.id);
    } // DISPATCHER & ADMIN see all orders

    if (query.status) {
      conditions.push('status = ?');
      params.push(query.status);
    }

    if (query.q) {
      conditions.push('(LOCATE(CAST(? AS BINARY), CAST(tracking_code AS BINARY)) > 0 OR LOCATE(?, recipient_name) > 0)');
      params.push(query.q, query.q);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // Count query
    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as total FROM orders ${whereClause};`,
      params
    );
    const total = Number(countRows[0].total);

    // List query with deterministic pagination
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM orders ${whereClause} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?;`,
      [...params, pageSize, offset]
    );

    const orders = rows.map(mapRowToOrderDto);
    return { orders, total };
  }

  async getOrder(orderId: string, user: AuthUser): Promise<OrderDto> {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM orders WHERE id = ? LIMIT 1;`,
      [orderId]
    );

    if (rows.length === 0) {
      throw AppError.notFound('Không tìm thấy đơn hàng yêu cầu.');
    }

    const row = rows[0];

    // Ownership check: if SENDER/DRIVER does not own the order, return 404 to avoid leaking existence
    if (user.role === 'SENDER' && row.sender_id !== user.id) {
      throw AppError.notFound('Không tìm thấy đơn hàng yêu cầu.');
    }
    if (user.role === 'DRIVER' && row.current_driver_id !== user.id) {
      throw AppError.notFound('Không tìm thấy đơn hàng yêu cầu.');
    }

    return mapRowToOrderDto(row);
  }

  async cancelOrder(orderId: string, user: Pick<AuthUser, "id" | "role">, reason: string, connection: PoolConnection): Promise<OrderDto> {
    const [rows] = await connection.query<RowDataPacket[]>(
      `SELECT * FROM orders WHERE id = ? FOR UPDATE;`,
      [orderId]
    );

    if (rows.length === 0) {
      throw AppError.notFound('Không tìm thấy đơn hàng yêu cầu.');
    }

    const order = rows[0];

    // Ownership check for SENDER
    if (user.role === 'SENDER' && order.sender_id !== user.id) {
      throw AppError.notFound('Không tìm thấy đơn hàng yêu cầu.');
    }

    // Check allowed transition: only PENDING or ASSIGNED can be cancelled (docs/03-domain.md line 18)
    if (order.status !== 'PENDING' && order.status !== 'ASSIGNED') {
      throw AppError.stateConflict(
        `Không thể hủy đơn hàng ở trạng thái ${order.status}. Chỉ có thể hủy đơn khi đang chờ hoặc vừa phân công.`
      );
    }

    const now = new Date();

    // If ASSIGNED, close active assignment
    if (order.status === 'ASSIGNED') {
      await connection.query(
        `UPDATE assignments
         SET ended_at = ?, end_reason = 'Đơn hàng đã bị hủy bởi người dùng'
         WHERE order_id = ? AND ended_at IS NULL;`,
        [now, orderId]
      );
    }

    // Update Order to CANCELLED
    await connection.query(
      `UPDATE orders
       SET status = 'CANCELLED', current_driver_id = NULL, version = version + 1, updated_at = ?
       WHERE id = ?;`,
      [now, orderId]
    );

    // Add Tracking Event
    await connection.query(
      `INSERT INTO tracking_events (
         id, order_id, actor_id, event_type, order_status, public_message, internal_note, created_at
       ) VALUES (
         ?, ?, ?, 'ORDER_CANCELLED', 'CANCELLED', 'Đơn hàng đã được hủy bỏ.', ?, ?
       );`,
      [crypto.randomUUID(), orderId, user.id, reason, now]
    );

    return {
      ...mapRowToOrderDto(order),
      status: 'CANCELLED',
      currentDriverId: null,
      version: order.version + 1,
      updatedAt: now.toISOString(),
    };
  }

  async getOrderTimeline(orderId: string, user: AuthUser) {
    // Check ownership first
    await this.getOrder(orderId, user);

    // OrderTimeline theo OpenAPI: events là PublicEvent, không có actorId/internalNote (có thể chứa PII).
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT ${PUBLIC_EVENT_COLUMNS}
       FROM tracking_events
       WHERE order_id = ?
       ORDER BY created_at ASC, id ASC;`,
      [orderId]
    );

    return { orderId, events: rows.map(toPublicEvent) };
  }

  async getDocumentJob(orderId: string, user: AuthUser): Promise<DocumentJobDto> {
    await this.getOrder(orderId, user);

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id, order_id, status, attempts, last_error_code, updated_at
       FROM document_jobs
       WHERE order_id = ?
       LIMIT 1;`,
      [orderId]
    );

    if (rows.length === 0) {
      throw AppError.notFound('Không tìm thấy tài liệu của đơn hàng.');
    }

    const row = rows[0];
    return {
      id: row.id,
      orderId: row.order_id,
      status: row.status,
      attempts: row.attempts,
      lastErrorCode: row.last_error_code,
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  async downloadDocument(orderId: string, user: AuthUser): Promise<{ url: string; expiresAt: string }> {
    const job = await this.getDocumentJob(orderId, user);
    if (job.status !== 'READY') throw AppError.stateConflict('Phiếu gửi hàng chưa sẵn sàng.');
    if (usesLocalStorage()) return localDownload('/api/v1/orders/' + orderId + '/document/file/' + job.id);
    const endpoint = process.env.DOCUMENT_SERVICE_URL;
    const token = process.env.INTERNAL_SERVICE_TOKEN;
    const unavailable = new AppError('DEPENDENCY_UNAVAILABLE', 'Chưa lấy được liên kết tải phiếu. Vui lòng thử lại.', 503);
    if (!endpoint || !token) throw unavailable;
    try {
      const url = new URL(endpoint);
      if (url.pathname === '/') url.pathname = '/internal/v1/documents';
      url.searchParams.set('orderId', job.orderId);
      url.searchParams.set('jobId', job.id);
      const response = await fetch(url, {
        redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { Authorization: 'Bearer ' + token }
      });
      if (!response.ok) throw unavailable;
      const { data } = await response.json();
      if (typeof data?.url !== 'string' || new URL(data.url).protocol !== 'https:' ||
          !(Date.parse(data.expiresAt) > Date.now())) throw unavailable;
      return { url: data.url, expiresAt: data.expiresAt };
    } catch {
      throw unavailable;
    }
  }

  async retryDocument(orderId: string, user: AuthUser): Promise<DocumentJobDto> {
    await this.getOrder(orderId, user);

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id, status, payload_json, payload_hash FROM document_jobs WHERE order_id = ? LIMIT 1;`,
      [orderId]
    );

    if (rows.length === 0) {
      throw AppError.notFound('Không tìm thấy tài liệu của đơn hàng.');
    }

    const job = rows[0];
    // Only FAILED jobs can be retried (contracts/openapi.json line 1703)
    if (job.status !== 'FAILED') {
      throw AppError.stateConflict(`Chỉ có thể thử lại các job ở trạng thái FAILED (hiện tại: ${job.status}).`);
    }

    const snapshot = typeof job.payload_json === 'string' ? JSON.parse(job.payload_json) : job.payload_json;
    const trackingUrl = new URL('/track/' + snapshot.trackingCode, process.env.PUBLIC_APP_URL).href;
    let nextJobId = job.id;
    let payloadHash = job.payload_hash;
    if (snapshot.trackingUrl !== trackingUrl) {
      if (crypto.createHash('sha256').update(canonicalJsonStringify(snapshot)).digest('hex') !== payloadHash) {
        throw AppError.stateConflict('Không thể xác minh dữ liệu gốc của phiếu.');
      }
      // A corrected QR changes the immutable render request. Give it a new storage identity.
      snapshot.trackingUrl = trackingUrl;
      payloadHash = crypto.createHash('sha256').update(canonicalJsonStringify(snapshot)).digest('hex');
      nextJobId = crypto.randomUUID();
    }

    const now = new Date();
    const [update] = await pool.query<ResultSetHeader>(
      `UPDATE document_jobs
       SET id = ?, payload_json = ?, payload_hash = ?, status = 'PENDING', attempts = 0,
           last_error_code = NULL, lease_token = NULL, lease_until = NULL, next_attempt_at = ?, updated_at = ?
       WHERE id = ? AND status = 'FAILED';`,
      [nextJobId, JSON.stringify(snapshot), payloadHash, now, now, job.id]
    );

    if (!update.affectedRows) throw AppError.stateConflict('Phiếu gửi đã được yêu cầu tạo lại.');
    return {
      id: nextJobId,
      orderId,
      status: 'PENDING',
      attempts: 0,
      lastErrorCode: null,
      updatedAt: now.toISOString(),
    };
  }
}

export const ordersService = new OrdersService();
