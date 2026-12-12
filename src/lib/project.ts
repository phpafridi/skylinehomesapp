import 'server-only';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { exec, nextCounter, one, q } from './db';
import type { PoolConnection as Conn } from 'mysql2/promise';

export type Project = {
  id: number;
  name: string;
  reg_prefix: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  total_area_kanal: number;
  total_plots: number;
  possession_pct: number;
  application_text: string | null;
  oath_text: string | null;
  land_cost: number;
  marla_sqft: number;
  kanal_marla: number;
  land_area_value: number | null;
  land_area_unit: 'KANAL' | 'MARLA' | 'ACRE' | 'SQFT';
};

export const PROJECT_COOKIE = 'skyline_project';

/** The project the user is working in (cookie), or the first one. */
export const currentProject = cache(async (): Promise<Project | null> => {
  const id = Number((await cookies()).get(PROJECT_COOKIE)?.value || 0);
  if (id) {
    const p = await one<Project>('SELECT * FROM projects WHERE id = ?', [id]);
    if (p) return p;
  }
  return one<Project>('SELECT * FROM projects ORDER BY id LIMIT 1');
});

export async function allProjects() {
  return q<{ id: number; name: string }>('SELECT id, name FROM projects ORDER BY id');
}

/** Short block code for file numbers: "Block A" → A, "Commercial Avenue" → COM. */
export function blockCode(name: string, phase = ''): string {
  const m = /^block\s+(.+)$/i.exec(name.trim());
  const raw = m ? m[1] : name.replace(/\s+/g, '').slice(0, 3) || phase;
  return raw.replace(/[^A-Za-z0-9-]/g, '').toUpperCase().slice(0, 10) || 'X';
}

/** Prefix always ends with "/" so the block code sits in its own part: SLH/ + A + /0001. */
export const normPrefix = (p: string) => (p.trim() ? (p.trim().endsWith('/') ? p.trim() : p.trim() + '/') : '');

/** File number as it will look for a block (preview only). */
export async function regPreviewFor(project: Pick<Project, 'id' | 'reg_prefix'>, blockId: number) {
  const b = await one<{ code: string | null; name: string; phase: string }>('SELECT code, name, phase FROM blocks WHERE id = ?', [blockId]);
  const code = b?.code || blockCode(b?.name || '', b?.phase);
  const c = await one<{ value: number }>('SELECT value FROM counters WHERE `key` = ?', [`reg:${project.id}:${blockId}`]);
  return `${normPrefix(project.reg_prefix)}${code}/${String((c?.value ?? 0) + 1).padStart(4, '0')}`;
}

/** Next free file number for a block (inside the booking's transaction). Each block counts on its own. */
export async function nextRegNo(c: Conn, project: Pick<Project, 'id' | 'reg_prefix'>, blockId: number): Promise<string> {
  const b = await one<{ code: string | null; name: string; phase: string }>('SELECT code, name, phase FROM blocks WHERE id = ?', [blockId], c);
  const code = b?.code || blockCode(b?.name || '', b?.phase);
  for (let i = 0; i < 10000; i++) {
    const n = await nextCounter(`reg:${project.id}:${blockId}`, c);
    const reg = `${normPrefix(project.reg_prefix)}${code}/${String(n).padStart(4, '0')}`;
    if (!(await one('SELECT id FROM bookings WHERE reg_no = ?', [reg], c))) return reg; // skip numbers already used (older files)
  }
  throw new Error('Could not find a free file number');
}

export async function logActivity(userName: string, action: string, message: string) {
  await exec('INSERT INTO activity_log (user_name, action, message) VALUES (?,?,?)', [userName, action, message.slice(0, 500)]);
}

export const DEFAULT_APPLICATION_TEXT =
  'Respected,\nI visited the site and wish to purchase a plot. You are requested to approve and allot me an available plot. I assure you that I will follow the society rules & policies. I further agree to pay installments & dues regularly and abide by all the existing rules & regulations prescribed by the society management from time to time.';

export const DEFAULT_OATH_TEXT =
  'یہ کہ میں اس بات کا اعتراف اور اقرار کرتا / کرتی ہوں کہ میری فائل متعلقہ بکنگ / جمع شدہ رقوم ریکارڈز کے ساتھ وژن گروپ آف کمپنیز (مارکیٹر) سے سکائی لائن ہومز (سوسائیٹی) کو منتقل کر دی گئی ہے\nیہ کہ میں فائل کی اس منتقلی کے عمل کو اور اس سے وابستہ متعلقہ تمام انتظامی و مالیاتی امور کو قبول اور تسلیم کرتا / کرتی ہوں\nیہ کہ میں منتقلی کی لاگو دستاویزات اور مجھے باقاعدہ بتائے گئے کمپنی کے قواعد و ضوابط پر پورا عمل کرونگا اور اس کا کسی بھی قسم کی خلاف ورزی کا مرتکب نہیں رہوںگا';
