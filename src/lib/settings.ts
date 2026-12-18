import 'server-only';
import { exec, one } from './db';

/** On/off settings kept in app_settings ('1' = on). */
export async function flag(k: string): Promise<boolean> {
  const r = await one<{ v: string | null }>('SELECT v FROM app_settings WHERE k = ?', [k]).catch(() => null);
  return r?.v === '1';
}
export async function setFlag(k: string, on: boolean, user: string) {
  await exec('INSERT INTO app_settings (k, v, updated_by) VALUES (?,?,?) ON DUPLICATE KEY UPDATE v = VALUES(v), updated_by = VALUES(updated_by)', [k, on ? '1' : '0', user]);
}
/** Deleting GL / GSL in Charts of Accounts is off until turned on in Settings. */
export const COA_DELETE = 'allow_coa_delete';
