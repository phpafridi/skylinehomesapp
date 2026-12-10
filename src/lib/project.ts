import 'server-only';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { exec, one, q } from './db';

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

export async function logActivity(userName: string, action: string, message: string) {
  await exec('INSERT INTO activity_log (user_name, action, message) VALUES (?,?,?)', [userName, action, message.slice(0, 500)]);
}

export const DEFAULT_APPLICATION_TEXT =
  'Respected,\nI visited the site and wish to purchase a plot. You are requested to approve and allot me an available plot. I assure you that I will follow the society rules & policies. I further agree to pay installments & dues regularly and abide by all the existing rules & regulations prescribed by the society management from time to time.';

export const DEFAULT_OATH_TEXT =
  'یہ کہ میں اس بات کا اعتراف اور اقرار کرتا / کرتی ہوں کہ میری فائل متعلقہ بکنگ / جمع شدہ رقوم ریکارڈز کے ساتھ وژن گروپ آف کمپنیز (مارکیٹر) سے سکائی لائن ہومز (سوسائیٹی) کو منتقل کر دی گئی ہے\nیہ کہ میں فائل کی اس منتقلی کے عمل کو اور اس سے وابستہ متعلقہ تمام انتظامی و مالیاتی امور کو قبول اور تسلیم کرتا / کرتی ہوں\nیہ کہ میں منتقلی کی لاگو دستاویزات اور مجھے باقاعدہ بتائے گئے کمپنی کے قواعد و ضوابط پر پورا عمل کرونگا اور اس کا کسی بھی قسم کی خلاف ورزی کا مرتکب نہیں رہوںگا';
