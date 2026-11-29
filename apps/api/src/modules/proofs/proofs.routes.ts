import express, { Router, type Request, type Response } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { AppError } from '../../common/errors.js';
import { pool } from '../../database/pool.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { ordersService } from '../orders/orders.service.js';
import { parseOrBadRequest } from '../delivery/http.js';
import { IdSchema } from '../delivery/schemas.js';
import { PageQuerySchema } from '../incidents/incidents.service.js';
import { validLocalDownload } from '../../common/local-download.js';
import { downloadLink, readProof, saveProof } from './storage.js';

const router = Router();
const maxBytes = 5 * 1024 * 1024;
const tooLarge = () => new AppError('FILE_TOO_LARGE', 'Ảnh vượt quá 5 MiB.', 413);
const multipart = express.raw({ type: 'multipart/form-data', limit: maxBytes + 65536, inflate: false });
const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
type Mime = keyof typeof ext;

export function imageType(bytes: Buffer): Mime {
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  throw new AppError('UNSUPPORTED_MEDIA', 'Chỉ chấp nhận ảnh JPEG, PNG hoặc WebP.', 415);
}

async function uploadedImage(req: Request) {
  const contentType = req.get('Content-Type');
  if (!Buffer.isBuffer(req.body) || !contentType) throw AppError.badRequest('Thiếu ảnh bằng chứng.');
  const form = await new globalThis.Response(new Uint8Array(req.body), { headers: { 'Content-Type': contentType } })
    .formData().catch(() => { throw AppError.badRequest('Biểu mẫu tải ảnh không hợp lệ.'); });
  const file = form.get('file');
  if ([...form.keys()].length !== 1 || !file || typeof file === 'string' || !file.size)
    throw AppError.badRequest('Chọn một ảnh bằng chứng.');
  if (file.size > maxBytes) throw tooLarge();
  const bytes = Buffer.from(await file.arrayBuffer());
  const mime = imageType(bytes);
  if (file.type && file.type !== mime) throw new AppError('UNSUPPORTED_MEDIA', 'Nội dung ảnh không khớp định dạng.', 415);
  return { bytes, mime };
}

async function proof(id: string) {
  const [rows] = await pool.execute<RowDataPacket[]>('SELECT * FROM delivery_proofs WHERE id = ?', [id]);
  if (!rows[0]) throw AppError.notFound();
  const row = rows[0];
  if (!/^proofs\/[\da-f-]{36}\/[\da-f-]{36}\.(?:jpe?g|png|webp)$/i.test(row.object_key) ||
      !row.object_key.startsWith('proofs/' + row.order_id + '/') || !Object.hasOwn(ext, row.mime_type)) throw AppError.internal();
  return row;
}

router.post('/orders/:orderId/proofs', requireAuth, requireRole('DRIVER'),
  (req, res, next) => multipart(req, res, err => next(err?.status === 413 ? tooLarge() : err)),
  async (req, res) => {
    if (!req.user) throw AppError.unauthenticated();
    const orderId = parseOrBadRequest(IdSchema, req.params.orderId);
    const order = await ordersService.getOrder(orderId, req.user);
    if (order.status !== 'IN_TRANSIT') throw AppError.stateConflict('Chỉ tải ảnh khi đơn đang giao.');
    const { bytes, mime } = await uploadedImage(req);
    const id = randomUUID();
    const key = 'proofs/' + orderId + '/' + id + '.' + ext[mime];
    const conn = await pool.getConnection();
    let stored = false;
    try {
      await conn.beginTransaction();
      const [orders] = await conn.execute<RowDataPacket[]>('SELECT current_driver_id, status FROM orders WHERE id = ? FOR UPDATE', [orderId]);
      if (orders[0]?.current_driver_id !== req.user.id) throw AppError.notFound();
      if (orders[0].status !== 'IN_TRANSIT') throw AppError.stateConflict('Đơn đã thay đổi trạng thái.');
      const now = new Date();
      await saveProof(key, bytes, mime);
      stored = true;
      await conn.execute('INSERT INTO delivery_proofs (id, order_id, uploaded_by, object_key, mime_type, size_bytes, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [id, orderId, req.user.id, key, mime, bytes.length, createHash('sha256').update(bytes).digest('hex'), now]);
      await conn.commit();
      res.status(201).json({ data: { id, orderId, mimeType: mime, sizeBytes: bytes.length, createdAt: now.toISOString() } });
    } catch (error) {
      if (stored) console.warn(JSON.stringify({ event: "proof.verify-storage", orderId, objectKey: key }));
      await conn.rollback();
      throw error;
    } finally { conn.release(); }
  });

router.get('/orders/:orderId/proofs', requireAuth, async (req, res) => {
  if (!req.user) throw AppError.unauthenticated();
  const orderId = parseOrBadRequest(IdSchema, req.params.orderId);
  await ordersService.getOrder(orderId, req.user);
  const { page, pageSize } = parseOrBadRequest(PageQuerySchema, req.query);
  const [count] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS total FROM delivery_proofs WHERE order_id = ?', [orderId]);
  const [data] = await pool.query<RowDataPacket[]>('SELECT id, order_id AS orderId, mime_type AS mimeType, size_bytes AS sizeBytes, created_at AS createdAt FROM delivery_proofs WHERE order_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?', [orderId, pageSize, (page - 1) * pageSize]);
  res.json({ data, meta: { page, pageSize, total: Number(count[0].total) } });
});

async function sendImage(res: Response, row: RowDataPacket, attachment = false) {
  const bytes = await readProof(row.object_key);
  if (attachment) res.attachment(row.id + '.' + ext[row.mime_type as Mime]);
  res.set('Cache-Control', 'private, no-store').set('X-Content-Type-Options', 'nosniff').type(row.mime_type).send(bytes);
}

router.get('/proofs/:id/file', async (req, res) => {
  const id = parseOrBadRequest(IdSchema, req.params.id);
  if (!validLocalDownload(req.baseUrl + req.path, Number(req.query.expires), String(req.query.token || ''))) throw AppError.notFound();
  await sendImage(res, await proof(id), true);
});

router.get(['/proofs/:id/content', '/proofs/:id/download'], requireAuth, async (req, res) => {
  if (!req.user) throw AppError.unauthenticated();
  const id = parseOrBadRequest(IdSchema, req.params.id);
  const row = await proof(id);
  await ordersService.getOrder(row.order_id, req.user);
  if (req.path.endsWith('/download')) {
    res.set('Cache-Control', 'private, no-store').json({ data: await downloadLink(id, row.object_key) });
  } else await sendImage(res, row);
});

export const proofsRouter = router;
