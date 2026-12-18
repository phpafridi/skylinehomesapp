'use server';
import { audited } from '@/lib/audit';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { exec, one, q, tx } from '@/lib/db';
import { logActivity } from '@/lib/project';
import { readPhoto, removePhoto, savePhoto } from '@/lib/photos';

const s = (fd: FormData, k: string) => String(fd.get(k) || '').trim() || null;

async function updateCustomer__run(fd: FormData) {
  const user = await requireUser('customers.edit');
  const id = Number(fd.get('id'));
  const back = `/customers/${id}`;
  const fail = (m: string, field?: string): never => redirect(`${back}?edit=1&err=${encodeURIComponent(m)}${field ? '&f=' + field : ''}`);
  const old = await one<{ name: string; cnic: string }>('SELECT name, cnic FROM customers WHERE id = ?', [id]);
  if (!old) redirect('/customers?err=' + encodeURIComponent('Customer not found'));
  const name = String(fd.get('name') || '').trim();
  const digits = String(fd.get('cnic') || '').replace(/\D/g, '');
  const phone1 = String(fd.get('phone1') || '').trim();
  const address = String(fd.get('address') || '').trim();
  if (name.length < 2) fail('Customer name is required', 'name');
  if (digits.length !== 13) fail('CNIC must be 13 digits (e.g. 17301-7518725-5)', 'cnic');
  if (phone1.length < 7) fail('Contact number is required', 'phone1');
  if (address.length < 3) fail('Address is required', 'address');
  const cnic = `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
  const other = await one<{ name: string }>('SELECT name FROM customers WHERE cnic = ? AND id <> ?', [cnic, id]);
  if (other) fail(`This CNIC already belongs to ${other.name}`, 'cnic');
  const age = Number(fd.get('age')) || null;
  let photo: Awaited<ReturnType<typeof readPhoto>> = null, cnicPic: Awaited<ReturnType<typeof readPhoto>> = null;
  try { photo = await readPhoto(fd.get('photo')); } catch (e) { fail((e as Error).message, 'photo'); }
  try { cnicPic = await readPhoto(fd.get('cnic_photo')); } catch (e) { fail('CNIC picture: ' + (e as Error).message, 'cnic_photo'); }
  await tx(async (c) => {
    if (photo) await savePhoto(id, photo, c);
    else if (fd.get('remove_photo') === 'on') await removePhoto(id, c);
    if (cnicPic) await savePhoto(id, cnicPic, c, 'CNIC');
    else if (fd.get('remove_cnic_photo') === 'on') await removePhoto(id, c, 'CNIC');
    await exec(
      `UPDATE customers SET name=?, father_name=?, cnic=?, gender=?, age=?, phone1=?, phone2=?, address=?, address2=?,
         kin_name=?, kin_father=?, kin_cnic=?, kin_relation=?, kin_phone=? WHERE id=?`,
      [name, s(fd, 'father_name'), cnic, s(fd, 'gender'), age, phone1, s(fd, 'phone2'), address, s(fd, 'address2'),
        s(fd, 'kin_name'), s(fd, 'kin_father'), s(fd, 'kin_cnic'), s(fd, 'kin_relation'), s(fd, 'kin_phone'), id], c);
    // keep the names of this customer's file accounts in step (their history stays)
    if (fd.get('rename_accounts') === 'on' && name !== old!.name) {
      const files = await q<{ gsl_code: number; reg_no: string; plot_no: string; block: string }>(
        `SELECT b.gsl_code, b.reg_no, p.plot_no, bl.name AS block FROM bookings b JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
          WHERE b.customer_id = ? AND b.gsl_code IS NOT NULL`, [id], c);
      for (const f of files) await exec('UPDATE fin_gsl SET GSL_name = ? WHERE GSL_code = ?', [`${f.reg_no} · Plot ${f.plot_no} ${f.block} · ${name}`.slice(0, 100), f.gsl_code], c);
    }
  });
  await logActivity(user.name, 'Customer edited', `${old!.name}${name !== old!.name ? ' → ' + name : ''}${cnic !== old!.cnic ? ` · CNIC ${old!.cnic} → ${cnic}` : ''}`);
  redirect(`${back}?ok=` + encodeURIComponent('Customer details saved. Printed forms use the new details.'));
}

// Every action is written as name__run and exported through audited() so it lands in the audit log.
export async function updateCustomer(...args: Parameters<typeof updateCustomer__run>) {
  return audited('updateCustomer', updateCustomer__run, args);
}
