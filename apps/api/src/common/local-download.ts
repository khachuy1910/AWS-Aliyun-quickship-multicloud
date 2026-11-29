import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';

export const usesLocalStorage = () => process.env.FILE_STORAGE === 'local';

function signature(path: string, expires: number) {
  return createHmac('sha256', config.jwt.secret).update('file-download:' + path + ':' + expires).digest('hex');
}

export function localDownload(path: string) {
  const expires = Date.now() + 300000;
  const url = new URL(path, process.env.PUBLIC_APP_URL);
  url.search = new URLSearchParams({ expires: String(expires), token: signature(path, expires) }).toString();
  return { url: url.href, expiresAt: new Date(expires).toISOString() };
}

export function validLocalDownload(path: string, expires: number, token: string) {
  return usesLocalStorage() && Number.isSafeInteger(expires) && expires > Date.now() && /^[a-f0-9]{64}$/.test(token) &&
    timingSafeEqual(Buffer.from(signature(path, expires)), Buffer.from(token));
}
