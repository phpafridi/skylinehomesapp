import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { currentProject } from '@/lib/project';
import { Msg, PageHeader } from '@/components/ui';
import { addBlock, removeBrandImage, saveCategories, saveFeatures, saveProject, saveTheme, uploadBrandImage } from './actions';
import ThemeForm from './ThemeForm';
import BrandMark from '@/components/BrandMark';
import { PRESETS, getTheme } from '@/lib/theme';

export default async function Settings({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  await requireUser('settings.manage');
  const p = await currentProject();
  if (!p) return <div className="card-pad">No project yet. <Link href="/setup" className="link">Set one up</Link>.</div>;
  const sp = await searchParams;
  const theme = await getTheme();
  const [blocks, cats, feats] = await Promise.all([
    q<{ id: number; phase: string; name: string; plots: number }>('SELECT b.*, (SELECT COUNT(*) FROM plots p WHERE p.block_id = b.id) AS plots FROM blocks b WHERE b.project_id = ? ORDER BY phase, name', [p.id]),
    q<{ id: number; name: string; size_marla: number; base_price: number; development_charges: number; plots: number }>('SELECT c.*, (SELECT COUNT(*) FROM plots p WHERE p.category_id = c.id) AS plots FROM plot_categories c WHERE c.project_id = ? ORDER BY size_marla', [p.id]),
    q<{ id: number; name: string; charge_pct: number }>('SELECT * FROM plot_features WHERE project_id = ? ORDER BY charge_pct, id', [p.id]),
  ]);
  return (
    <>
      <PageHeader title="Project settings" sub={p.name}>
        <Link href="/settings/password" className="btn btn-sm">Change my password</Link>
        <Link href="/setup" className="btn btn-sm">+ Add another project</Link>
      </PageHeader>
      <Msg sp={sp} />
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
      <form action={saveProject} className="card-pad flex flex-col gap-4">
        <h2>Project details</h2>
        <div className="grid md:grid-cols-3 gap-3">
          <label className="label">Project name<input name="name" className="input" defaultValue={p.name} required /></label>
          <label className="label">Registration prefix<input name="reg_prefix" className="input" defaultValue={p.reg_prefix} /></label>
          <label className="label">City<input name="city" className="input" defaultValue={p.city || ''} /></label>
          <label className="label">Office address<input name="address" className="input" defaultValue={p.address || ''} /></label>
          <label className="label">Office phone<input name="phone" className="input" defaultValue={p.phone || ''} /></label>
          <div className="grid grid-cols-3 gap-2">
            <label className="label">Kanal<input name="total_area_kanal" className="input" defaultValue={Number(p.total_area_kanal)} /></label>
            <label className="label">Plots<input name="total_plots" className="input" defaultValue={p.total_plots} /></label>
            <label className="label">Possession %<input name="possession_pct" className="input" defaultValue={Number(p.possession_pct)} /></label>
          </div>
        </div>
        <label className="label">Application form text<textarea name="application_text" className="input" rows={4} defaultValue={p.application_text || ''} /></label>
        <label className="label">Oath text (Urdu, حلف نامہ)<textarea name="oath_text" dir="rtl" className="input" rows={5} defaultValue={p.oath_text || ''} style={{ fontFamily: "'Noto Nastaliq Urdu', serif", lineHeight: 2.2 }} /></label>
        <button className="btn btn-primary self-start">Save details</button>
      </form>

      <form action={saveCategories} className="card overflow-hidden">
        <div className="p-4 flex justify-between items-center"><h2>Plot categories &amp; prices</h2><button className="btn btn-primary btn-sm">Save categories</button></div>
        <div className="overflow-x-auto">
          <table className="tbl min-w-[720px]">
            <thead><tr><th>Name</th><th>Size (Marla)</th><th>Plot price</th><th>Development</th><th className="num">Plots</th></tr></thead>
            <tbody>
              {cats.map((c) => (
                <tr key={c.id}>
                  <td><input name={`name_${c.id}`} className="input-sm" defaultValue={c.name} aria-label="Name" /></td>
                  <td><input name={`size_${c.id}`} className="input-sm w-24" defaultValue={Number(c.size_marla)} aria-label="Size" /></td>
                  <td><input name={`price_${c.id}`} className="input-sm w-36" defaultValue={Number(c.base_price)} aria-label="Price" /></td>
                  <td><input name={`dev_${c.id}`} className="input-sm w-36" defaultValue={Number(c.development_charges)} aria-label="Development" /></td>
                  <td className="num">{c.plots}</td>
                </tr>
              ))}
              <tr className="bg-[#F9FAFB]">
                <td><input name="new_name" className="input-sm" placeholder="New, e.g. 7 Marla" aria-label="New category name" /></td>
                <td><input name="new_size" className="input-sm w-24" placeholder="7" aria-label="New size" /></td>
                <td><input name="new_price" className="input-sm w-36" aria-label="New price" /></td>
                <td><input name="new_dev" className="input-sm w-36" aria-label="New development" /></td>
                <td></td>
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
            </div>
          ))}
          <div className="flex gap-2 items-center"><input name="new_fname" className="input-sm" placeholder="New feature" aria-label="New feature" /><input name="new_fpct" className="input-sm w-20" placeholder="0" aria-label="New percent" /><span className="muted text-sm">%</span></div>
          <button className="btn btn-primary btn-sm self-start">Save features</button>
        </form>
        <div className="card-pad basis-80 grow flex flex-col gap-3">
          <h2>Phases &amp; blocks</h2>
          <div className="flex flex-wrap gap-2">{blocks.map((b) => <span key={b.id} className="badge b-gray text-[13px]">Phase {b.phase} · {b.name} ({b.plots})</span>)}</div>
          <form action={addBlock} className="flex gap-2 items-end">
            <label className="label w-24">Phase<input name="phase" className="input-sm" required /></label>
            <label className="label grow">Block name<input name="name" className="input-sm" required /></label>
            <button className="btn btn-sm">Add</button>
          </form>
        </div>
      </div>
    </>
  );
}
