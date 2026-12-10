import 'server-only';
import { q } from '@/lib/db';

export type VRow = {
  mas_vch_id: number; vchr_type: string; RefNo: string; VoucherDate: string; Payee: string | null; BookNo: string | null;
  UserName: string | null; A_T: string | null; Authenticate: string | null; Source: string; line_cnt: number; td: number; tc: number;
};

export function voucherRows(where: string, params: (string | number)[] = [], limit = 300) {
  return q<VRow>(
    `SELECT m.mas_vch_id, m.vchr_type, m.RefNo, m.VoucherDate, m.Payee, m.BookNo, m.UserName, m.A_T, m.Authenticate, m.Source,
            COUNT(c.chld_vch_id) AS line_cnt, COALESCE(SUM(c.Debit),0) AS td, COALESCE(SUM(c.Credit),0) AS tc
       FROM fin_vch_mas m LEFT JOIN fin_vch_chld c ON c.mas_vch_id = m.mas_vch_id
      WHERE ${where}
      GROUP BY m.mas_vch_id ORDER BY m.mas_vch_id DESC LIMIT ${Number(limit)}`,
    params,
  );
}
