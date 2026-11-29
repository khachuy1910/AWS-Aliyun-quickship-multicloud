import OSS from 'ali-oss';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { AppError } from '../../common/errors.js';
import { usesLocalStorage, localDownload } from '../../common/local-download.js';

const unavailable = () => new AppError('DEPENDENCY_UNAVAILABLE', 'Kho ảnh chưa sẵn sàng. Vui lòng thử lại.', 503);

function oss() {
  const { OSS_REGION: region, OSS_BUCKET: bucket, OSS_ENDPOINT: endpoint,
    OSS_ACCESS_KEY_ID: accessKeyId, OSS_ACCESS_KEY_SECRET: accessKeySecret } = process.env;
  if (!region || !bucket || !endpoint?.startsWith('https://') || !accessKeyId || !accessKeySecret) throw unavailable();
  return new OSS({ region, bucket, endpoint, accessKeyId, accessKeySecret, secure: true, authorizationV4: true, timeout: 15000 });
}

function localPath(key: string) {
  return join(process.env.LOCAL_STORAGE_DIR || './data/storage', key);
}

export async function saveProof(key: string, bytes: Buffer, mime: string) {
  try {
    if (usesLocalStorage()) {
      const path = localPath(key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes, { flag: 'wx' });
    } else {
      await oss().put(key, bytes, { headers: {
        'Content-Type': mime, 'Cache-Control': 'private, no-store',
        'x-oss-object-acl': 'private', 'x-oss-forbid-overwrite': 'true'
      } });
    }
  } catch { throw unavailable(); }
}

export async function readProof(key: string): Promise<Buffer> {
  try {
    if (usesLocalStorage()) return await readFile(localPath(key));
    const { content } = await oss().get(key);
    if (Buffer.isBuffer(content)) return content;
  } catch { throw unavailable(); }
  throw unavailable();
}

export async function downloadLink(id: string, key: string) {
  const expires = Date.now() + 300000;
  try {
    if (usesLocalStorage()) return localDownload('/api/v1/proofs/' + id + '/file');
    const url = await oss().signatureUrlV4('GET', 300, { queries: { 'response-content-disposition': 'attachment' } }, key);
    return { url, expiresAt: new Date(expires).toISOString() };
  } catch { throw unavailable(); }
}
