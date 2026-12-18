import 'server-only';
import type { PoolConnection } from 'mysql2/promise';
import { exec, pool } from './db';

const MAX = 1_900_000; // the browser shrinks pictures first; this is only a safety limit

/** Picture type from the file's first bytes (the browser's own label is not trusted). */
function sniff(b: Buffer): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/** Read an uploaded photo from a form; null when none was chosen. Throws a clear message for a bad file. */
export async function readPhoto(v: FormDataEntryValue | null): Promise<{ mime: string; data: Buffer } | null> {
  if (!v || typeof v === 'string' || v.size === 0) return null;
  if (v.size > MAX) throw new Error('Picture is too big (max 1.9 MB). Choose a smaller one.');
  const data = Buffer.from(await v.arrayBuffer());
  const mime = sniff(data);
  if (!mime) throw new Error('Pictures must be JPG, PNG or WebP');
  return { mime, data };
}

export type PhotoKind = 'PHOTO' | 'CNIC';

export async function savePhoto(customerId: number, photo: { mime: string; data: Buffer }, c: PoolConnection | typeof pool = pool, kind: PhotoKind = 'PHOTO') {
  await exec('INSERT INTO customer_photos (customer_id, kind, mime, data) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE mime = VALUES(mime), data = VALUES(data)', [customerId, kind, photo.mime, photo.data], c);
}

export async function removePhoto(customerId: number, c: PoolConnection | typeof pool = pool, kind: PhotoKind = 'PHOTO') {
  await exec('DELETE FROM customer_photos WHERE customer_id = ? AND kind = ?', [customerId, kind], c);
}
