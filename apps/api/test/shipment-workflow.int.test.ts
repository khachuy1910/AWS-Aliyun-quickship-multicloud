import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createDocumentApp } from '../../document-service/src/app.js';
import { createHttpDbEnv, type HttpDbEnv } from './support/http-db.js';

describe.skipIf(!process.env.TEST_MYSQL_URL)('Shipment actions with MySQL and local private storage', () => {
  let env: HttpDbEnv;
  let storage: string;
  beforeAll(async () => {
    storage = await mkdtemp(join(tmpdir(), 'qs-private-files-'));
    process.env.LOCAL_STORAGE_DIR = storage;
    process.env.FILE_STORAGE = 'local';
    process.env.PUBLIC_APP_URL = 'http://localhost';
    env = await createHttpDbEnv(process.env.TEST_MYSQL_URL!, 'qs_shipment');
  });
  afterAll(async () => {
    await env?.close();
    if (storage) await rm(storage, { recursive: true, force: true });
  });

  it('creates one order and PDF job on concurrent retry, keeps cancellation reason private', async () => {
    const user = await env.createUser('SENDER');
    const route = request(env.app);
    const body = { pickupContactName: 'A', pickupPhone: '0900000001', pickupAddress: 'Điểm A',
      recipientName: 'B', recipientPhone: '0900000002', deliveryAddress: 'Điểm B', weightGram: 1500 };
    const key = randomUUID();
    const create = () => route.post('/api/v1/orders').auth(user.token, { type: 'bearer' }).set('Idempotency-Key', key).send(body).expect(201);
    const [first, second] = await Promise.all([create(), create()]);
    expect(first.body).toEqual(second.body);
    const { id, trackingCode } = first.body.data;
    expect(await env.count('SELECT COUNT(*) FROM document_jobs WHERE order_id = ?', [id])).toBe(1);
    const order = '/api/v1/orders/' + id;
    const { body: { data: job } } = await route.get(order + '/document').auth(user.token, { type: 'bearer' }).expect(200);
    process.env.INTERNAL_SERVICE_TOKEN = randomUUID();
    const server = createDocumentApp().listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      process.env.DOCUMENT_SERVICE_URL = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
      const { DocumentWorker } = await import('../src/modules/orders/document-worker.js');
      // Reproduce the old AWS placeholder in an otherwise valid, immutable render request.
      const jobSql = 'SELECT payload_json FROM document_jobs WHERE id = ?';
      const { pool } = await import('../src/database/pool.js');
      const { canonicalJsonStringify } = await import('../src/common/canonical-json.js');
      const { createHash } = await import('node:crypto');
      const [rows] = await pool.query<import('mysql2/promise').RowDataPacket[]>(jobSql, [job.id]);
      const snapshot = rows[0].payload_json;
      snapshot.trackingUrl = 'https://example.com/track/' + snapshot.trackingCode;
      const hash = createHash('sha256').update(canonicalJsonStringify(snapshot)).digest('hex');
      await pool.execute('UPDATE document_jobs SET payload_json = ?, payload_hash = ? WHERE id = ?', [JSON.stringify(snapshot), hash, job.id]);
      await new DocumentWorker().pollJobs();
      const failed = await route.get(order + '/document').auth(user.token, { type: 'bearer' }).expect(200);
      expect(failed.body.data).toMatchObject({status: 'FAILED', attempts: 1, lastErrorCode: 'DOCUMENT_REQUEST_INVALID'});
      const retry = await route.post(order + '/document/retry').auth(user.token, { type: 'bearer' }).expect(202);
      expect(retry.body.data.id).not.toBe(job.id);
      job.id = retry.body.data.id;
      await new DocumentWorker().pollJobs();
      expect(await env.count("SELECT COUNT(*) FROM document_jobs WHERE id = ? AND status = 'READY'", [job.id])).toBe(1);
    } finally { server.close(); }
    const { body: link } = await route.get(order + '/document/download').auth(user.token, { type: 'bearer' }).expect(200);
    const target = new URL(link.data.url);
    const pdf = await route.get(target.pathname + target.search).expect('Content-Type', /pdf/).expect(200);
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    await route.get(target.pathname).expect(404);
    const cancelKey = randomUUID();
    const cancel = () => route.post(order + '/cancel').auth(user.token, { type: 'bearer' }).set('Idempotency-Key', cancelKey).send({ reason: 'Private reason' }).expect(200);
    await cancel();
    await cancel().expect('Idempotent-Replay', 'true');
    expect(await env.count("SELECT COUNT(*) FROM tracking_events WHERE order_id = ? AND internal_note = 'Private reason'", [id])).toBe(1);
    const tracking = await route.get('/api/v1/tracking/' + trackingCode).expect(200);
    expect(tracking.text).not.toContain('Private reason');
  });

  it('uploads, previews, downloads and delivers with the stored proof and enforces order ownership', async () => {
    const sender = await env.createUser('SENDER'), driver = await env.createUser('DRIVER'), other = await env.createUser('DRIVER');
    const id = await env.createOrder(sender, { status: 'IN_TRANSIT', driver });
    const route = request(env.app), order = '/api/v1/orders/' + id;
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlRMfQAAAAASUVORK5CYII=', 'base64');
    const upload = (token: string, bytes: Buffer) => route.post(order + '/proofs').auth(token, { type: 'bearer' }).attach('file', bytes, 'receipt.png');
    await upload(other.token, png).expect(404);
    await upload(driver.token, Buffer.from('wrong format')).expect(415);
    await upload(driver.token, Buffer.alloc(5 * 1024 * 1024 + 1)).expect(413);
    const { body: { data: proof } } = await upload(driver.token, png).expect(201);
    const photo = '/api/v1/proofs/' + proof.id;
    const list = await route.get(order + '/proofs').auth(sender.token, { type: 'bearer' }).expect(200);
    expect(list.body.data).toEqual([proof]);
    expect((await route.get(photo + '/content').auth(sender.token, { type: 'bearer' }).expect(200)).body).toEqual(png);
    await route.get(photo + '/content').auth(other.token, { type: 'bearer' }).expect(404);
    const { body: link } = await route.get(photo + '/download').auth(driver.token, { type: 'bearer' }).expect(200);
    const target = new URL(link.data.url);
    expect((await route.get(target.pathname + target.search).expect(200)).body).toEqual(png);
    await route.get(target.pathname).expect(404);
    await route.post(order + '/deliver').auth(driver.token, { type: 'bearer' }).set('Idempotency-Key', randomUUID()).send({ proofId: proof.id }).expect(200);
    await route.get(photo + '/content').auth(driver.token, { type: 'bearer' }).expect(404);
  });
});
