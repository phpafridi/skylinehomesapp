import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { currentProject } from '@/lib/project';
import { Msg, PageHeader } from '@/components/ui';
import { addBlock, removeBrandImage, revokeShareLink, saveBlockCodes, savePaperStyle, uploadPaper, saveCategories, saveFeatures, savePrintStyle, saveProject, saveShareSettings, saveTheme, setCoaDelete, uploadBrandImage } from './actions';
import PrintStyleForm from './PrintStyleForm';
import PaperForm from './PaperForm';
import TotalPlots from './TotalPlots';
import PhotoInput from '@/components/PhotoInput';
import { getPrintBrand } from '@/lib/printstyle';
import { GROUP_LABEL } from '@/lib/printstyle-shared';
import { shareSettings } from '@/lib/share';
import { fdate } from '@/lib/format';
import LandUses, { type LandUse } from '@/components/LandUses';
import type { AreaUnit } from '@/lib/units';
import { blockCode, normPrefix } from '@/lib/project';
import ThemeForm from './ThemeForm';
import BrandMark from '@/components/BrandMark';
import { PRESETS, getTheme } from '@/lib/theme';
import { COA_DELETE, flag } from '@/lib/settings';

export default async function Settings({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  await requireUser('settings.manage');
  const p = await currentProject();
  if (!p) return <div className="card-pad">No project yet. <Link href="/setup" className="link">Set one up</Link>.</div>;
  const sp = await searchParams;
  const theme = await getTheme();
  const coaDelete = await flag(COA_DELETE);
  const last = await q<{ b: number | null; r: number | null; v: number | null }>(
    "SELECT (SELECT MAX(id) FROM bookings) AS b, (SELECT MAX(id) FROM payments WHERE amount > 0) AS r, (SELECT MAX(mas_vch_id) FROM fin_vch_mas WHERE A_T <> 'Trashed' OR A_T IS NULL) AS v");
  const lb = last[0]?.b, lr = last[0]?.r, lv = last[0]?.v;
  const samples = {
    files: lb ? [{ href: `/print/application/${lb}`, label: 'application form' }, { href: `/print/statement/${lb}`, label: 'statement' }] : [],
    vouchers: [...(lr ? [{ href: `/print/receipt/${lr}`, label: 'receipt' }] : []), ...(lv ? [{ href: `/print/voucher/${lv}`, label: 'voucher' }] : [])],
  };
  const [brand, share, links] = await Promise.all([
    getPrintBrand(),
    shareSettings(),
    q<{ id: number; label: string | null; phone: string | null; created_by: string | null; created_at: string; expires_at: string; revoked_at: string | null; views: number; live: number }>(
      'SELECT id, label, phone, created_by, created_at, expires_at, revoked_at, views, (revoked_at IS NULL AND expires_at > NOW()) AS live FROM share_links ORDER BY id DESC LIMIT 25').catch(() => []),
  ]);
  const plotCount = Number((await q<{ n: number }>('SELECT COUNT(*) AS n FROM plots WHERE project_id = ?', [p.id]))[0]?.n || 0);
  const [uses, plotArea] = await Promise.all([
    q<{ name: string; kind: LandUse['kind']; area_kanal: number; area_value: number | null; area_unit: AreaUnit; notes: string | null }>('SELECT name, kind, area_kanal, area_value, area_unit, notes FROM project_land_uses WHERE project_id = ? ORDER BY id', [p.id]),
    q<{ marla: number; cnt: number }>('SELECT COALESCE(SUM(pc.size_marla), 0) AS marla, COUNT(*) AS cnt FROM plots pl JOIN plot_categories pc ON pc.id = pl.category_id WHERE pl.project_id = ?', [p.id]),
  ]);
  const [blocks, cats, feats] = await Promise.all([
    q<{ id: number; phase: string; name: string; plots: number; code: string | null }>('SELECT b.*, (SELECT COUNT(*) FROM plots p WHERE p.block_id = b.id) AS plots FROM blocks b WHERE b.project_id = ? ORDER BY phase, name', [p.id]),
    q<{ id: number; name: string; size_marla: number; base_price: number; development_charges: number; plots: number }>('SELECT c.*, (SELECT COUNT(*) FROM plots p WHERE p.category_id = c.id) AS plots FROM plot_categories c WHERE c.project_id = ? ORDER BY size_marla', [p.id]),
    q<{ id: number; name: string; charge_pct: number; used: number }>('SELECT f.*, (SELECT COUNT(*) FROM plots x WHERE x.feature_id = f.id) AS used FROM plot_features f WHERE f.project_id = ? ORDER BY charge_pct, id', [p.id]),
  ]);
  return (
    <>
      <PageHeader title="Project settings" sub={p.name}>
        <Link href="/settings/password" className="btn btn-sm">Change my password</Link>
        <Link href="/setup" className="btn btn-sm">+ Add another project</Link>
      </PageHeader>
      <Msg sp={sp} />
      <div id="land" className="card-pad flex flex-wrap justify-between items-center gap-3">
        <div><h2>Land profile &amp; land purchases</h2><p className="text-sm muted">Measures, total land, land cost, buying more land and land use are on the Society profile page.</p></div>
        <Link href="/society" className="btn">Open Society profile</Link>
      </div>
      <section id="accounts" className="card-pad flex flex-col gap-3">
        <div><h2>Accounts</h2><p className="text-sm muted">Safety switches for Charts of Accounts.</p></div>
        <form action={setCoaDelete} className="flex flex-col gap-3">
          <label className="flex items-start gap-2.5 text-sm">
            <input type="checkbox" name="allow_coa_delete" defaultChecked={coaDelete} className="w-4 h-4 mt-0.5 accent-brand" />
            <span><b>Allow deleting GL and GSL</b> <span className="muted">(off by default)</span>
              <span className="block text-xs muted">When on, Charts of Accounts shows working Delete buttons. Only accounts that were never used can be deleted (no voucher lines, no sub-accounts, not a customer file, agent or system account), and a GL only when it has no accounts. Turn it off again when you are done.</span></span>
          </label>
          <button className="btn btn-primary btn-sm self-start">Save</button>
        </form>
      </section>

      <section id="theme" className="card-pad flex flex-col gap-5">
        <div><h2>Theme</h2><p className="text-sm muted">Colours, logo and icon for the whole app and the printed documents.</p></div>
        <ThemeForm action={saveTheme} color={theme.color} accent={theme.accent} presets={PRESETS} name={p.name} />
        <div className="grid md:grid-cols-2 gap-4 pt-4 border-t border-[#E4E7EC]">
          {(['logo', 'icon'] as const).map((kind) => (
            <div key={kind} className="rounded-xl border border-[#E4E7EC] p-4 flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <div className="w-20 h-14 rounded-lg bg-[#F6F7F9] border border-[#EAECF0] grid place-items-center overflow-hidden">
                  {theme[kind]
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={`/brand/${kind}?v=${theme.version}`} alt={kind} className="max-h-12 max-w-[72px] object-contain" />
                    : kind === 'icon' ? <BrandMark name={p.name} size={36} /> : <span className="text-xs muted">No logo</span>}
                </div>
                <div className="text-sm">
                  <b>{kind === 'logo' ? 'Logo' : 'Icon'}</b>
                  <div className="text-xs muted">{kind === 'logo' ? 'Sidebar, login page, receipts, vouchers and forms. PNG/JPG/WEBP, up to 500 KB. A wide logo on a transparent background looks best.' : 'Browser tab and sidebar badge. Square PNG/ICO, up to 200 KB (e.g. 256×256).'}</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                <form action={uploadBrandImage} className="flex gap-2 items-center grow">
                  <input type="hidden" name="kind" value={kind} />
                  <input type="file" name="file" accept="image/png,image/jpeg,image/webp,image/x-icon,.ico" required className="text-xs grow min-w-0" aria-label={`${kind} file`} />
                  <button className="btn btn-sm btn-primary">Upload</button>
                </form>
                {theme[kind] && <form action={removeBrandImage}><input type="hidden" name="kind" value={kind} /><button className="btn btn-sm">Remove</button></form>}
              </div>
            </div>
          ))}
        </div>
      </section>
      <section id="print" className="card-pad flex flex-col gap-4">
        <div><h2>Printed documents</h2><p className="text-sm muted">Logo size and position, and a faint picture behind the page, for forms, letters, receipts and vouchers. The same look is used for PDFs sent on WhatsApp.</p></div>
        <PrintStyleForm action={savePrintStyle} initial={brand.styles} src={brand.src} project={p.name} address={[p.address, p.phone].filter(Boolean).join(' · ') || 'Office address · phone'} />
        <div className="grid md:grid-cols-2 gap-4 pt-4 border-t border-[#E4E7EC]">
          {(['files', 'vouchers'] as const).map((g) => {
            const kind = g === 'files' ? 'print_logo_files' : 'print_logo_vouchers';
            return (
              <div key={g} className="rounded-xl border border-[#E4E7EC] p-4 flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-20 h-14 rounded-lg bg-[#F6F7F9] border border-[#EAECF0] grid place-items-center overflow-hidden">
                    {brand.src[g]
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={brand.src[g]!} alt="" className="max-h-12 max-w-[72px] object-contain" />
                      : <span className="text-xs muted">None</span>}
                  </div>
                  <div className="text-sm">
                    <b>Picture for {GROUP_LABEL[g].toLowerCase()}</b>
                    <div className="text-xs muted">{brand.own[g] ? 'Own picture in use.' : 'Uses the main logo (Theme).'} Upload a different one if these documents need it, e.g. a letterhead logo or a stamp. PNG/JPG/WEBP up to 700 KB.</div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 items-center">
                  <form action={uploadBrandImage} className="flex gap-2 items-center grow">
                    <input type="hidden" name="kind" value={kind} />
                    <input type="file" name="file" accept="image/png,image/jpeg,image/webp" required className="text-xs grow min-w-0" aria-label={`Picture for ${GROUP_LABEL[g]}`} />
                    <button className="btn btn-sm btn-primary">Upload</button>
                  </form>
                  {brand.own[g] && <form action={removeBrandImage}><input type="hidden" name="kind" value={kind} /><button className="btn btn-sm">Use main logo</button></form>}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section id="paper" className="card-pad flex flex-col gap-4">
        <div><h2>Pre-printed paper</h2><p className="text-sm muted">Already have printed letterheads or voucher books? Print only the text and tables onto them, in the blank space. Adjust in millimetres until it lines up.</p></div>
        <PaperForm action={savePaperStyle} initial={brand.paper} bg={brand.paperSrc} samples={samples} />
        <div className="grid md:grid-cols-2 gap-4 pt-4 border-t border-[#E4E7EC]">
          {(['files', 'vouchers'] as const).map((g) => (
            <form key={g} action={uploadPaper} className="rounded-xl border border-[#E4E7EC] p-4 flex flex-col gap-3">
              <input type="hidden" name="kind" value={g === 'files' ? 'paper_files' : 'paper_vouchers'} />
              <PhotoInput current={brand.paperSrc[g]} name="file" removeName="remove" maxPx={1500} wide label={g === 'files' ? 'Picture of the blank letterhead' : 'Picture of the blank voucher sheet'}
                hint="A scan, or a straight photo from above cropped to the paper edges. Only used on screen and in PDFs, never printed." />
              <button className="btn btn-sm btn-primary self-start">Save picture</button>
            </form>
          ))}
        </div>
      </section>

      <section id="whatsapp" className="card-pad flex flex-col gap-4">
        <div><h2>WhatsApp sharing</h2><p className="text-sm muted">Every receipt, voucher, statement and form has a <b>WhatsApp</b> button. It sends the customer a private link to the document (they can view and download the PDF), or the PDF file itself. Who may send: tick “Send documents to customers on WhatsApp” in Users &amp; roles.</p></div>
        <form action={saveShareSettings} className="grid md:grid-cols-[160px_minmax(0,1fr)_auto] gap-3 items-end">
          <label className="label">Links work for (days)<input name="share_days" type="number" min={1} max={365} className="input" defaultValue={share.days} /></label>
          <label className="label">Last line of every message<input name="share_footer" className="input" maxLength={300} defaultValue={share.footer} placeholder="e.g. Skyline Homes office: 091-1234567" /></label>
          <button className="btn btn-primary">Save</button>
        </form>
        <div className="overflow-x-auto">
          <table className="tbl min-w-[720px]">
            <thead><tr><th>Sent</th><th>Document</th><th>To</th><th>By</th><th className="num">Opened</th><th>Until</th><th></th></tr></thead>
            <tbody>
              {links.map((l) => (
                <tr key={l.id} className={Number(l.live) ? '' : 'opacity-60'}>
                  <td className="whitespace-nowrap">{fdate(l.created_at)}</td>
                  <td>{l.label}</td>
                  <td>{l.phone ? '+' + l.phone : '—'}</td>
                  <td>{l.created_by}</td>
                  <td className="num">{l.views}×</td>
                  <td className="whitespace-nowrap">{l.revoked_at ? 'Switched off' : Number(l.live) ? fdate(l.expires_at) : 'Expired'}</td>
                  <td>{Number(l.live) ? <form action={revokeShareLink}><input type="hidden" name="id" value={l.id} /><button className="btn btn-sm btn-danger">Switch off</button></form> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {links.length === 0 && <p className="text-sm muted py-3">No documents sent yet.</p>}
        </div>
      </section>

      <form action={saveProject} className="card-pad flex flex-col gap-4">
        <h2>Project details</h2>
        <div className="grid md:grid-cols-3 gap-3">
          <label className="label">Project name<input name="name" className="input" defaultValue={p.name} required /></label>
          <label className="label">Registration prefix<input name="reg_prefix" className="input" defaultValue={p.reg_prefix} /><span className="text-xs font-normal muted">Each block adds its code: {normPrefix(p.reg_prefix)}A/0001, {normPrefix(p.reg_prefix)}B/0001 …</span></label>
          <label className="label">City<input name="city" className="input" defaultValue={p.city || ''} /></label>
          <label className="label">Office address<input name="address" className="input" defaultValue={p.address || ''} /></label>
          <label className="label">Office phone<input name="phone" className="input" defaultValue={p.phone || ''} /></label>
          <div className="grid grid-cols-3 gap-2">
            <TotalPlots current={plotCount} cats={cats.map((c) => ({ id: c.id, name: c.name, plots: Number(c.plots) }))} blocks={blocks.map((b) => ({ id: b.id, label: `${b.phase} · ${b.name}` }))} />
            <label className="label">Possession %<input name="possession_pct" className="input" defaultValue={Number(p.possession_pct)} /></label>
          </div>
        </div>
        <label className="label">Application form text<textarea name="application_text" className="input" rows={4} defaultValue={p.application_text || ''} /></label>
        <label className="label">Oath text (Urdu, حلف نامہ)<textarea name="oath_text" dir="rtl" className="input" rows={5} defaultValue={p.oath_text || ''} style={{ fontFamily: "'Noto Nastaliq Urdu', serif", lineHeight: 2.2 }} /></label>
        <button className="btn btn-primary self-start">Save details</button>
      </form>

      <form id="categories" action={saveCategories} className="card overflow-hidden">
        <div className="p-4 flex justify-between items-center gap-3"><div><h2>Plot categories &amp; prices</h2><p className="text-xs muted mt-1">Change <b>Plots</b> to add plots (next numbers in the block) or remove free ones (never booked, not reserved). 1 Marla = {Number(p.marla_sqft) || 225} sq ft.</p></div><button className="btn btn-primary btn-sm">Save categories</button></div>
        <div className="overflow-x-auto">
          <table className="tbl min-w-[720px]">
            <thead><tr><th>Name</th><th>Size (Marla)</th><th>Plot price</th><th>Development</th><th>Plots</th><th></th></tr></thead>
            <tbody>
              {cats.map((c) => (
                <tr key={c.id}>
                  <td><input name={`name_${c.id}`} className="input-sm" defaultValue={c.name} aria-label="Name" /></td>
                  <td><input name={`size_${c.id}`} className="input-sm w-24" defaultValue={Number(c.size_marla)} aria-label="Size" /><div className="text-[11px] muted mt-0.5">{(Number(c.size_marla) * (Number(p.marla_sqft) || 225)).toLocaleString('en-US')} sq ft</div></td>
                  <td><input name={`price_${c.id}`} className="input-sm w-36" defaultValue={Number(c.base_price)} aria-label="Price" /></td>
                  <td><input name={`dev_${c.id}`} className="input-sm w-36" defaultValue={Number(c.development_charges)} aria-label="Development" /></td>
                  <td><input name={`count_${c.id}`} className="input-sm w-20 text-right" defaultValue={Number(c.plots)} inputMode="numeric" aria-label={`Number of ${c.name} plots`} /></td>
                  <td>{Number(c.plots) === 0 && <label className="text-xs text-[#B42318] inline-flex items-center gap-1"><input type="checkbox" name={`del_${c.id}`} />Delete</label>}</td>
                </tr>
              ))}
              <tr className="bg-[#F9FAFB]">
                <td><input name="new_name" className="input-sm" placeholder="New, e.g. 7 Marla" aria-label="New category name" /></td>
                <td><input name="new_size" className="input-sm w-24" placeholder="7" aria-label="New size" /></td>
                <td><input name="new_price" className="input-sm w-36" aria-label="New price" /></td>
                <td><input name="new_dev" className="input-sm w-36" aria-label="New development" /></td>
                <td><input name="new_count" className="input-sm w-20 text-right" inputMode="numeric" placeholder="0" aria-label="New category plots" /></td>
                <td className="flex gap-1.5">
                  <select name="new_block" className="input-sm" aria-label="Block for new plots">{blocks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
                  <select name="new_type" className="input-sm" aria-label="Type for new plots"><option value="RESIDENTIAL">Residential</option><option value="COMMERCIAL">Commercial</option></select>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </form>

      <div className="flex flex-wrap gap-5 items-start">
        <form action={saveFeatures} className="card-pad basis-80 grow flex flex-col gap-3">
          <h2>Plot features</h2>
          {feats.map((f) => (
            <div key={f.id} className="flex gap-2 items-center">
              <input name={`fname_${f.id}`} className="input-sm" defaultValue={f.name} aria-label="Feature" />
              <input name={`fpct_${f.id}`} className="input-sm w-20" defaultValue={Number(f.charge_pct)} aria-label="Percent" /><span className="muted text-sm">%</span>
              {Number(f.used) === 0 ? <label className="text-xs text-[#B42318] inline-flex items-center gap-1 ml-1"><input type="checkbox" name={`fdel_${f.id}`} />Delete</label> : <span className="text-xs muted ml-1">{f.used} plots</span>}
            </div>
          ))}
          <div className="flex gap-2 items-center"><input name="new_fname" className="input-sm" placeholder="New feature" aria-label="New feature" /><input name="new_fpct" className="input-sm w-20" placeholder="0" aria-label="New percent" /><span className="muted text-sm">%</span></div>
          <button className="btn btn-primary btn-sm self-start">Save features</button>
        </form>
        <div id="blocks" className="card-pad basis-80 grow flex flex-col gap-3">
          <h2>Phases &amp; blocks</h2>
          <p className="text-xs muted">The block code goes in the file number: a plot sold in Block A gets {normPrefix(p.reg_prefix)}A/0001, in Block B {normPrefix(p.reg_prefix)}B/0001. Each block counts on its own.</p>
          <form action={saveBlockCodes} className="flex flex-col gap-2">
            {blocks.map((b) => (
              <div key={b.id} className="flex items-center gap-2 text-sm">
                <span className="text-xs muted w-14">Phase {b.phase}</span>
                <input name={`bname_${b.id}`} className="input-sm grow min-w-0" defaultValue={b.name} aria-label={`Name of ${b.name}`} />
                <span className="text-xs muted w-16">{b.plots} plots</span>
                <input name={`code_${b.id}`} className="input-sm w-20 uppercase" defaultValue={b.code || blockCode(b.name, b.phase)} aria-label={`Code for ${b.name}`} />
                <span className="text-xs muted w-24">{normPrefix(p.reg_prefix)}{b.code || blockCode(b.name, b.phase)}/0001</span>
                {Number(b.plots) === 0 && <label className="text-xs text-[#B42318] inline-flex items-center gap-1"><input type="checkbox" name={`bdel_${b.id}`} />Delete</label>}
              </div>
            ))}
            {blocks.length > 0 && <button className="btn btn-sm self-start">Save blocks</button>}
          </form>
          <form action={addBlock} className="flex gap-2 items-end border-t border-[#EAECF0] pt-3">
            <label className="label w-20">Phase<input name="phase" className="input-sm" required /></label>
            <label className="label grow">Block name<input name="name" className="input-sm" required placeholder="Block B" /></label>
            <label className="label w-20">Code<input name="code" className="input-sm uppercase" placeholder="auto" /></label>
            <button className="btn btn-sm">Add</button>
          </form>
        </div>
      </div>
    </>
  );
}
