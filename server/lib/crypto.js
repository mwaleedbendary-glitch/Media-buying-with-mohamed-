import crypto from 'node:crypto';

// AES-256-GCM. Key comes from TOKEN_ENC_KEY (any string, hashed to 32 bytes) or is derived from the JWT secret.
export const deriveKey = (secret) => crypto.createHash('sha256').update(`mbos-token-key:${secret}`).digest();
export function encrypt(plain, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}
export function decrypt(blob, key) {
  const [iv, tag, enc] = String(blob).split('.').map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}
