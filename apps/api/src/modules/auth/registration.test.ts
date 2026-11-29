import { afterEach, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApiApp } from '../../app.js';
import { usersService } from '../users/users.service.js';
import { verifiedEmail } from './registration.js';

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail }) } }));
const app = createApiApp({ checkDbReady: async () => true });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.useRealTimers(); });

it('creates only a sender after verifying the mailed code', async () => {
  vi.stubEnv('SMTP_HOST', 'localhost');
  vi.stubEnv('SMTP_FROM', 'sender@example.test');
  const email = 'new@example.test';
  const user = { id: crypto.randomUUID(), email, displayName: 'Shop', role: 'SENDER' as const, isActive: true };
  const create = vi.spyOn(usersService, 'createUser').mockResolvedValue(user);
  const start = await request(app).post('/api/v1/auth/register/email').send({ email }).expect(200);
  expect(Object.keys(start.body.data)).toEqual(['challenge']);
  const message = sendMail.mock.calls[0][0];
  expect(message.to).toBe(email);
  const code = message.text.match(/\b\d{8}\b/)[0];
  const { challenge } = start.body.data;
  const body = { challenge, code, displayName: 'Shop', password: 'example-password' };
  const register = () => request(app).post('/api/v1/auth/register');
  await register().send({ ...body, code: code === '00000000' ? '00000001' : '00000000' }).expect(400);
  await register().send({ ...body, role: 'ADMIN' }).expect(400);
  expect(create).not.toHaveBeenCalled();
  const response = await register().send(body).expect(201);
  expect(create).toHaveBeenCalledWith({ email, displayName: 'Shop', password: body.password, role: 'SENDER' });
  expect(response.body.data.user).toEqual(user);
  const claims = jwt.decode(response.body.data.accessToken) as jwt.JwtPayload;
  expect(response.body.data.expiresIn).toBe(8 * 3600);
  expect(claims.exp! - claims.iat!).toBe(response.body.data.expiresIn);
  vi.useFakeTimers();
  vi.setSystemTime(Date.now() + 16 * 60_000);
  expect(() => verifiedEmail(challenge, code)).toThrow();
});

it('reports unavailable mail delivery before issuing a challenge', async () => {
  vi.stubEnv('SMTP_HOST', '');
  await request(app).post('/api/v1/auth/register/email').send({ email: 'shop@example.test' }).expect(503);
});
