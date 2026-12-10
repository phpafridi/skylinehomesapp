import { requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { todayIso } from '@/lib/format';
import GslSearch from '@/components/GslSearch';
import { PageHeader } from '@/components/ui';
import DateRange from './DateRange';

function Card({ title, sub, r, children }: { title: string; sub: string; r: string; children?: React.ReactNode }) {
  return (
    <div className="card-pad flex flex-col gap-3">
      <div><b>{title}</b><p className="text-sm muted mt-0.5">{sub}</p></div>
      {children}
      <button name="r" value={r} className="btn btn-primary btn-sm self-start mt-auto" formTarget="_blank">Generate report</button>
    </div>
  );
}

export default async function FinanceReports() {
  await requireUser('acc.reports');
  const t = todayIso();
  const [gls, depts, gsls] = await Promise.all([
    q<{ GL_id: number; GL_name: string; rang_start: number }>('SELECT GL_id, GL_name, rang_start FROM fin_gl ORDER BY rang_start'),
    q<{ Code: number; Department: string }>('SELECT * FROM fin_dept ORDER BY Department'),
    q<{ code: number; name: string; gl: string }>('SELECT s.GSL_code AS code, s.GSL_name AS name, g.GL_name AS gl FROM fin_gsl s JOIN fin_gl g ON g.GL_id = s.GL_id ORDER BY s.GSL_code'),
  ]);
  return (
    <>
      <PageHeader title="Finance Reports" sub="Only authenticated vouchers are counted. Reports open in a new tab, ready to print or save as PDF / Excel." />
      <form action="/accounts/reports/view" className="flex flex-col gap-5">
        <DateRange from={t.slice(0, 8) + '01'} to={t} />
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          <Card title="GSL Report (Ledger)" sub="Every entry of one account with running balance." r="ledger">
            <div className="label">Account<GslSearch options={gsls} name="gsl" /></div>
          </Card>
          <Card title="Trial Balance – GL" sub="Opening, period debit/credit and closing for each GL." r="tb-gl" />
          <Card title="Trial Balance – GSL" sub="Same, for every account. Pick a GL or leave all." r="tb-gsl">
            <select name="gl" className="input" aria-label="GL"><option value="">All GLs</option>{gls.map((g) => <option key={g.GL_id} value={g.GL_id}>{g.rang_start} · {g.GL_name}</option>)}</select>
          </Card>
          <Card title="Balance Sheet – GL" sub="Assets, liabilities and profit as at the To date." r="bs-gl" />
          <Card title="Balance Sheet – GSL" sub="Same, account by account." r="bs-gsl" />
          <Card title="Profit & Loss" sub="Revenue and expenses by GL for the period." r="pl" />
          <Card title="Profit & Loss – Overall" sub="Revenue and expenses account by account." r="pl-detail" />
          <Card title="P&L by Department" sub="One column per department." r="pl-dept">
            <select name="dept" className="input" aria-label="Department"><option value="">All departments</option>{depts.map((d) => <option key={d.Code} value={d.Code}>{d.Department}</option>)}</select>
          </Card>
          <Card title="Voucher Type Report" sub="All vouchers of one type with their lines." r="vtype">
            <select name="type" className="input" aria-label="Voucher type">{['CPV', 'CRV', 'BPV', 'BRV', 'JV'].map((x) => <option key={x}>{x}</option>)}</select>
          </Card>
          <Card title="Daily Activity Report" sub="Who entered and authenticated what, in the period." r="activity" />
          <Card title="Cash & Bank" sub="Opening, receipts, payments and closing for cash and each bank." r="cashbank" />
        </div>
      </form>
    </>
  );
}
