import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import { z } from 'zod/v3';
import { AppError } from '../../common/errors.js';
import { CreateUserRequestSchema } from '../users/users.schema.js';

export const RegistrationEmail = z.object({
  email: z.string().trim().email().max(254).toLowerCase(),
}).strict();
export const CompleteRegistration = z.object({
  displayName: z.string().trim().min(1).max(100),
  password: CreateUserRequestSchema.shape.password.refine(value => Buffer.byteLength(value) <= 72, 'Mật khẩu vượt quá 72 byte.'),
  challenge: z.string().min(1).max(2048),
  code: z.string().regex(/^\d{8}$/),
}).strict();

// Separate the verification token and code keys from session signing.
const root = process.env.JWT_SECRET || randomBytes(32);
const key = (purpose: string) => createHmac('sha256', root).update(purpose).digest();
const signingKey = key('quickship-registration-token-v1');
const codeKey = key('quickship-registration-code-v1');
function emailCode(challenge: string) {
  const digest = createHmac('sha256', codeKey).update(challenge).digest();
  return String(digest.readUInt32BE() % 100_000_000).padStart(8, '0');
}

export async function requestRegistration(email: string) {
  const { SMTP_HOST: host, SMTP_FROM: from, SMTP_USER: user, SMTP_PASSWORD: pass } = process.env;
  const unavailable = () => new AppError('DEPENDENCY_UNAVAILABLE', 'Chưa gửi được mã qua email. Vui lòng thử lại sau.', 503);
  if (!host || !from || Boolean(user) !== Boolean(pass)) throw unavailable();
  const port = Number(process.env.SMTP_PORT || 587);
  const mail = nodemailer.createTransport({
    host, port, secure: port === 465, requireTLS: port !== 465 && !['localhost', '127.0.0.1'].includes(host),
    auth: user && pass ? { user, pass } : undefined,
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10000,
  });
  const challenge = jwt.sign({ email }, signingKey, {
    algorithm: 'HS256', expiresIn: '15m', jwtid: randomUUID(),
  });
  try {
    await mail.sendMail({
      from, to: email, subject: 'Mã xác minh đăng ký QuickShip',
      text: 'Mã xác minh của bạn là ' + emailCode(challenge) + '. Mã có hiệu lực trong 15 phút.',
    });
  } catch {
    throw unavailable();
  }
  return { challenge };
}

export function verifiedEmail(challenge: string, code: string): string {
  try {
    const claims = jwt.verify(challenge, signingKey, { algorithms: ['HS256'] });
    if (typeof claims !== 'string' && typeof claims.email === 'string' &&
        timingSafeEqual(Buffer.from(emailCode(challenge)), Buffer.from(code))) return claims.email;
  } catch { /* Expired and invalid challenges have the same public error. */ }
  throw AppError.badRequest('Mã xác minh sai hoặc đã hết hạn. Kiểm tra email hoặc yêu cầu mã mới.');
}
