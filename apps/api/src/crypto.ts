import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';

const VERSION = 'v1';

export function decodeEncryptionKey(base64: string): Buffer {
  const key = Buffer.from(base64, 'base64');
  if (key.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY must decode to 32 bytes.');
  }
  return key;
}

/** AES-256-GCM. Output is `v1.` + base64(iv | tag | ciphertext). A new IV is used every call. */
export function encryptString(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION}.${Buffer.concat([iv, tag, ciphertext]).toString('base64')}`;
}

export function decryptString(payload: string, key: Buffer): string {
  const dot = payload.indexOf('.');
  if (dot < 0 || payload.slice(0, dot) !== VERSION) {
    throw new Error('Unknown token ciphertext.');
  }
  const raw = Buffer.from(payload.slice(dot + 1), 'base64');
  if (raw.length < 12 + 16 + 1) {
    throw new Error('Truncated token ciphertext.');
  }
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function ciphertextsDiffer(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return true;
  return !timingSafeEqual(a, b);
}
