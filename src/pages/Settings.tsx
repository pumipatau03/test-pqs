import { toast, confirmDialog } from "@/lib/ui";
import { lazy, Suspense, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import IntegrationSettings from '@/components/IntegrationSettings';
import KpiAccessRequests from '@/components/KpiAccessRequests';
import { Plus, Trash2, Save, MapPin } from 'lucide-react';

// แผนที่ปักหมุดตัวเดียวกับฟอร์มลาน · โหลดเมื่อกดเปิดเท่านั้น
const MiniMapPicker = lazy(() => import('@/components/MiniMapPicker'));
import { usePermissions } from '@/lib/permissions';
import { useAuth } from '@/lib/auth';
import {
  STATUS_COLORS, PLANT_COLORS, MAP_COLORS, ACTIVITY_TYPES, NETWORK_TYPES, networkColor,
} from '@/lib/colors';
import {
  saveConfigOptions, saveConfigColor,
  getBranchesFull, saveBranch, deleteBranch,
  getLocations, addLocation, getUsers, approveUser, setUserActive, rejectUser, deleteUser, APP_ROLES, type Branch,
} from '@/lib/queries';
import { useAsync } from '@/lib/useAsync';

type Tab = 'options' | 'branches' | 'locations' | 'roles' | 'kpi' | 'integrations';
const TABS: Tab[] = ['options', 'branches', 'locations', 'roles', 'kpi', 'integrations'];

// ---------- ตัวเลือก + สี ----------
type Item = { key: string; color?: string };
function OptionsEditor({ title, type, hasColor, initial }: { title: string; type: string; hasColor: boolean; initial: Item[] }) {
  const [items, setItems] = useState<Item[]>(initial);
  const [busy, setBusy] = useState(false);
  const upd = (i: number, patch: Partial<Item>) => setItems((a) => a.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));
  async function save() {
    setBusy(true);
    try {
      await saveConfigOptions(type, items.filter((x) => x.key.trim()).map((x) => ({ key: x.key.trim(), color: x.color })));
      setTimeout(() => window.location.reload(), 400);
    } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); setBusy(false); }
  }
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4">
      <div className="mb-2 flex items-center gap-2">
        <span className="font-bold">{title}</span>
        <button onClick={save} disabled={busy} className="ml-auto inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-50"><Save size={13} /> บันทึก</button>
      </div>
      <div className="space-y-1.5">
        {items.map((it, i) => (
          <div key={i} className="flex items-center gap-2">
            {hasColor && <input type="color" value={it.color ?? '#888888'} onChange={(e) => upd(i, { color: e.target.value })} className="h-7 w-9 shrink-0 cursor-pointer rounded" />}
            <input value={it.key} onChange={(e) => upd(i, { key: e.target.value })} className="flex-1 rounded-lg border border-neutral-200 px-2 py-1 text-sm" placeholder="ชื่อ" />
            <button onClick={() => setItems((a) => a.filter((_, idx) => idx !== i))} className="shrink-0 text-neutral-400 hover:text-red-600"><Trash2 size={14} /></button>
          </div>
        ))}
        <button onClick={() => setItems((a) => [...a, { key: '', color: hasColor ? '#888888' : undefined }])} className="inline-flex items-center gap-1 text-xs text-emerald-700"><Plus size={13} /> เพิ่ม</button>
      </div>
    </div>
  );
}

function OptionsTab() {
  const mapItems = Object.entries(MAP_COLORS).map(([k, c]) => ({ k, c }));
  const [mapDraft, setMapDraft] = useState<Record<string, string>>({});
  async function saveMap() {
    try { for (const [k, c] of Object.entries(mapDraft)) await saveConfigColor('map', k, c); setTimeout(() => window.location.reload(), 400); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
  }
  const MAP_LABEL: Record<string, string> = { master_outline: 'เส้นแปลงหลัก (มีรอง)', branch_pin: 'หมุดสาขาโรงงานเรา' };
  return (
    <div className="space-y-4">
      <OptionsEditor title="สถานะแปลง (ชื่อ + สี)" type="plot_status" hasColor initial={Object.entries(STATUS_COLORS).map(([key, color]) => ({ key, color }))} />
      <OptionsEditor title="พืช (ชื่อ + สี)" type="plant" hasColor initial={Object.entries(PLANT_COLORS).map(([key, color]) => ({ key, color }))} />
      <OptionsEditor title="ประเภทกิจกรรม" type="activity_type" hasColor={false} initial={ACTIVITY_TYPES.map((key) => ({ key }))} />
      <OptionsEditor title="ประเภทลาน / โรงงาน (ชื่อ + สีหมุดบนแผนที่)" type="network_type" hasColor initial={NETWORK_TYPES.map((key) => ({ key, color: networkColor(key) }))} />
      <div className="rounded-2xl border border-neutral-200 bg-white p-4">
        <div className="mb-2 flex items-center gap-2"><span className="font-bold">สีบนแผนที่</span>
          <button onClick={saveMap} disabled={!Object.keys(mapDraft).length} className="ml-auto inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-40"><Save size={13} /> บันทึก</button>
        </div>
        {mapItems.map(({ k, c }) => (
          <label key={k} className="flex items-center gap-2 py-1 text-sm">
            <input type="color" value={mapDraft[k] ?? c} onChange={(e) => setMapDraft((d) => ({ ...d, [k]: e.target.value }))} className="h-7 w-9 rounded" />
            {MAP_LABEL[k] ?? k}
          </label>
        ))}
      </div>
    </div>
  );
}

// ---------- สาขา ----------
function BranchesTab() {
  const [reload, setReload] = useState(0);
  const { data, loading } = useAsync(getBranchesFull, [reload]);
  const [f, setF] = useState<{ branch_id?: string; branch_name: string; address: string; latitude: string; longitude: string; radius_km: string }>({ branch_name: '', address: '', latitude: '', longitude: '', radius_km: '' });
  const [busy, setBusy] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const inp = 'rounded-lg border border-neutral-300 px-2 py-1.5 text-sm';
  function edit(b: Branch) { setShowMap(true); setF({ branch_id: b.branch_id, branch_name: b.branch_name ?? '', address: b.address ?? '', latitude: b.latitude != null ? String(b.latitude) : '', longitude: b.longitude != null ? String(b.longitude) : '', radius_km: b.radius_km != null ? String(b.radius_km) : '' }); }
  async function save() { setBusy(true); try { await saveBranch(f); setShowMap(false); setF({ branch_name: '', address: '', latitude: '', longitude: '', radius_km: '' }); setReload((x) => x + 1); } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); } finally { setBusy(false); } }
  async function del(id: string) { if (!(await confirmDialog('ลบสาขา?', { danger: true, confirmText: 'ลบ' }))) return; try { await deleteBranch(id); setReload((x) => x + 1); } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); } }
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-neutral-200 bg-white p-4">
        <div className="mb-2 font-bold">{f.branch_id ? `แก้สาขา ${f.branch_id}` : 'เพิ่มสาขา'}</div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
          <input value={f.branch_name} onChange={(e) => setF({ ...f, branch_name: e.target.value })} placeholder="ชื่อสาขา" className={inp} />
          <input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} placeholder="ที่อยู่" className={inp} />
          <input value={f.radius_km} onChange={(e) => setF({ ...f, radius_km: e.target.value })} placeholder="รัศมี(กม.)" className={inp} inputMode="decimal" />
          <input value={f.latitude} onChange={(e) => setF({ ...f, latitude: e.target.value })} placeholder="Lat" className={inp} />
          <input value={f.longitude} onChange={(e) => setF({ ...f, longitude: e.target.value })} placeholder="Lng" className={inp} />
          <button type="button" onClick={() => setShowMap((v) => !v)}
            className={`inline-flex items-center justify-center gap-1 rounded-lg border px-3 py-1.5 text-sm ${showMap ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-neutral-200 text-neutral-600 hover:bg-neutral-50'}`}>
            <MapPin size={14} /> {showMap ? 'ปิดแผนที่' : 'ปักหมุดบนแผนที่'}
          </button>
        </div>
        {showMap && (
          <div className="mt-2">
            <div className="mb-1 text-xs text-neutral-500">คลิกบนแผนที่เพื่อวางหมุด · Lat/Lng จะเติมให้เอง (จุดส้ม = ลาน)</div>
            <Suspense fallback={<div className="flex h-56 items-center justify-center rounded-lg border text-sm text-neutral-400">กำลังโหลดแผนที่…</div>}>
              <MiniMapPicker
                key={f.branch_id ?? 'new'}
                lat={f.latitude && Number(f.latitude) ? Number(f.latitude) : null}
                lng={f.longitude && Number(f.longitude) ? Number(f.longitude) : null}
                onPick={(la, ln) => setF((prev) => ({ ...prev, latitude: la.toFixed(6), longitude: ln.toFixed(6) }))}
              />
            </Suspense>
          </div>
        )}
        <div className="mt-2 flex gap-2">
          <button onClick={save} disabled={busy} className="rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">{busy ? 'บันทึก…' : 'บันทึก'}</button>
          {f.branch_id && <button onClick={() => setF({ branch_name: '', address: '', latitude: '', longitude: '', radius_km: '' })} className="rounded-lg border px-3 py-1.5 text-sm">ยกเลิก</button>}
        </div>
      </div>
      {loading ? <div className="text-neutral-400">กำลังโหลด…</div> : (data ?? []).map((b) => (
        <div key={b.branch_id} className="flex items-center gap-2 rounded-lg border border-neutral-100 bg-white px-3 py-2 text-sm">
          <span className="flex-1"><b>{b.branch_name ?? b.branch_id}</b> <span className="text-neutral-400">{[b.address, b.latitude != null ? `${b.latitude},${b.longitude}` : ''].filter(Boolean).join(' · ')}</span></span>
          <button onClick={() => edit(b)} className="text-xs text-neutral-500">แก้</button>
          <button onClick={() => del(b.branch_id)} className="text-neutral-400 hover:text-red-600"><Trash2 size={14} /></button>
        </div>
      ))}
      {!loading && (data ?? []).length === 0 && <div className="text-sm text-neutral-400">ยังไม่มีสาขา</div>}
    </div>
  );
}

// ---------- พื้นที่ ----------
function LocationsTab() {
  const [reload, setReload] = useState(0);
  const { data, loading } = useAsync(getLocations, [reload]);
  const [f, setF] = useState({ province: '', district: '', subdistrict: '', zipcode: '' });
  const [busy, setBusy] = useState(false);
  const inp = 'rounded-lg border border-neutral-300 px-2 py-1.5 text-sm';
  async function add() { if (!f.province.trim()) { toast('ใส่จังหวัด', 'error'); return; } setBusy(true); try { await addLocation(f); setF({ province: '', district: '', subdistrict: '', zipcode: '' }); setReload((x) => x + 1); } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); } finally { setBusy(false); } }
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-neutral-200 bg-white p-4">
        <div className="mb-2 font-bold">เพิ่มพื้นที่</div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <input value={f.province} onChange={(e) => setF({ ...f, province: e.target.value })} placeholder="จังหวัด" className={inp} />
          <input value={f.district} onChange={(e) => setF({ ...f, district: e.target.value })} placeholder="อำเภอ" className={inp} />
          <input value={f.subdistrict} onChange={(e) => setF({ ...f, subdistrict: e.target.value })} placeholder="ตำบล" className={inp} />
          <input value={f.zipcode} onChange={(e) => setF({ ...f, zipcode: e.target.value })} placeholder="รหัสไปรษณีย์" className={inp} />
        </div>
        <button onClick={add} disabled={busy} className="mt-2 rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">{busy ? 'เพิ่ม…' : 'เพิ่ม'}</button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
        <table className="w-full text-sm"><thead className="bg-neutral-50 text-left text-neutral-500"><tr><th className="px-3 py-1.5 font-medium">จังหวัด</th><th className="px-3 py-1.5 font-medium">อำเภอ</th><th className="px-3 py-1.5 font-medium">ตำบล</th><th className="px-3 py-1.5 font-medium">ปณ.</th></tr></thead>
          <tbody>{(data ?? []).slice(0, 500).map((l, i) => (<tr key={i} className="border-t border-neutral-100"><td className="px-3 py-1.5">{l.province}</td><td className="px-3 py-1.5">{l.district}</td><td className="px-3 py-1.5">{l.subdistrict}</td><td className="px-3 py-1.5 text-neutral-400">{l.zipcode}</td></tr>))}</tbody>
        </table>
      </div>
      {loading && <div className="text-neutral-400">กำลังโหลด…</div>}
      {!loading && (data ?? []).length === 0 && <div className="text-sm text-neutral-400">ยังไม่มีข้อมูลพื้นที่</div>}
    </div>
  );
}

// ---------- ผู้ใช้/สิทธิ์ (app_users) ----------
const ROLE_DESC: Record<string, string> = {
  'Power Admin': 'ทุกอย่าง + จัดการผู้ใช้',
  'Agri': 'ข้อมูลเกษตร/แปลง/รอบ',
  'Sourcing': 'ลาน/ราคา/จัดซื้อ',
  'Audit': 'ดูอย่างเดียว',
  'Audit (SC)': 'ดูอย่างเดียว · ข้อมูลส่วนบุคคลถูกเบลอ (PDPA) · ไม่เห็นข้อมูลลาน · เปิด KPI ไม่ได้',
  'Academic': 'อาจารย์/นักวิจัยภายนอก · ดูอย่างเดียว · เบลอข้อมูลส่วนบุคคล · เห็นเฉพาะมันไร่ (เกษตรกร แปลง กิจกรรม) · ไม่มีข้อมูลลาน มันลาน ใบชั่ง · เปิด KPI ไม่ได้',
};
function RolesTab() {
  const [reload, setReload] = useState(0);
  const { data, loading } = useAsync(getUsers, [reload]);
  const [busy, setBusy] = useState('');
  const [sel, setSel] = useState<Record<string, string>>({});
  const { session } = useAuth();
  const myId = session?.user?.id ?? '';
  // กันล็อกตัวเองออกจากระบบ: ถอดสิทธิ์/ปิด/ปฏิเสธ/ลบ "ตัวเอง" หรือ "Power Admin คนสุดท้าย"
  // ถ้าไม่เหลือ Power Admin เลย policy u_admin_update จะเปิดให้ผู้ใช้ที่ login คนไหนก็ได้แก้ users
  // (bootstrap ตั้งใจ แต่เป็นช่วงที่ใครก็ตั้งตัวเองเป็นแอดมินได้ — ต้องกันไว้ก่อน)
  const admins = (data ?? []).filter((u) => u.role === 'Power Admin' && u.status === 'approved' && u.active !== false);
  function lockoutMsg(id: string, nextRole?: string): string | null {
    const u = (data ?? []).find((x) => x.id === id);
    if (!u) return null;
    const isSelf = id === myId;
    const isLastAdmin = admins.length <= 1 && admins.some((a) => a.id === id);
    const losesAdmin = nextRole !== undefined ? nextRole !== 'Power Admin' : true;
    if (!losesAdmin) return null;
    if (isLastAdmin) return 'ทำไม่ได้ — นี่คือ Power Admin คนสุดท้าย ถ้าถอดสิทธิ์จะไม่มีใครจัดการผู้ใช้ได้อีก (ตั้ง Power Admin คนใหม่ก่อน)';
    if (isSelf) return 'ทำไม่ได้ — นี่คือบัญชีของคุณเอง ให้ Power Admin คนอื่นทำแทน';
    return null;
  }
  function blocked(id: string, nextRole?: string): boolean {
    const m = lockoutMsg(id, nextRole);
    if (m) { toast(m, 'error'); return true; }
    return false;
  }
  async function approve(id: string, r: string) { if (!r) { toast('เลือก role ก่อน', 'error'); return; } if (blocked(id, r)) return; setBusy(id); try { await approveUser(id, r); setReload((x) => x + 1); } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); } finally { setBusy(''); } }
  async function toggle(id: string, a: boolean) { if (!a && blocked(id)) return; setBusy(id); try { await setUserActive(id, a); setReload((x) => x + 1); } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); } finally { setBusy(''); } }
  async function reject(id: string) { if (blocked(id)) return; setBusy(id); try { await rejectUser(id); setReload((x) => x + 1); } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); } finally { setBusy(''); } }
  async function del(id: string) { if (blocked(id)) return; if (!(await confirmDialog('ลบบัญชีผู้ใช้นี้ถาวร? ลบทั้งบัญชี login และสิทธิ์ทั้งหมด กู้คืนไม่ได้ ต้องสมัคร/login ใหม่ทั้งหมดถ้าจะกลับเข้าระบบ', { danger: true, confirmText: 'ลบถาวร' }))) return; setBusy(id); try { await deleteUser(id); setReload((x) => x + 1); } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); } finally { setBusy(''); } }
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-neutral-200 bg-white p-4 text-sm">
        <div className="mb-1 font-bold">4 สิทธิ์</div>
        <div className="grid grid-cols-2 gap-1 text-xs text-neutral-500">
          {APP_ROLES.map((r) => <div key={r}><b className="text-neutral-700">{r}</b> — {ROLE_DESC[r]}</div>)}
        </div>
        <p className="mt-2 text-xs text-neutral-400">ผู้ใช้เลือก role ตอน login → รออนุมัติที่นี่ · เลือก role = อนุมัติทันที · สิทธิ์บังคับจริงทั้ง UI และฐานข้อมูล (RLS) แล้ว</p>
      </div>
      {loading ? <div className="text-neutral-400">กำลังโหลด…</div> : (data ?? []).length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-400">ยังไม่มีผู้ใช้ (ต้อง login + รัน SQL users ก่อน)</div>
      ) : (data ?? []).map((u) => (
        <div key={u.id} className={`flex flex-wrap items-center gap-2 rounded-lg border border-neutral-100 bg-white px-3 py-2 text-sm ${u.active === false ? 'opacity-50' : ''}`}>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-medium">{u.full_name ?? u.email}</span>
              {u.status === 'pending' && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-700">รออนุมัติ{u.requested_role ? `: ${u.requested_role}` : ''}</span>}
              {u.status === 'approved' && u.role && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-700">{u.role}</span>}
              {u.status === 'rejected' && <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] text-red-700">ปฏิเสธ</span>}
            </div>
            <div className="truncate text-xs text-neutral-400">{u.email} · {u.provider ?? '-'}</div>
          </div>
          <select value={sel[u.id] ?? u.role ?? u.requested_role ?? ''} disabled={busy === u.id} onChange={(e) => setSel((s) => ({ ...s, [u.id]: e.target.value }))} className="rounded-lg border border-neutral-300 px-2 py-1 text-xs">
            <option value="">— เลือก role —</option>
            {APP_ROLES.map((r) => <option key={r}>{r}</option>)}
          </select>
          <button onClick={() => approve(u.id, sel[u.id] ?? u.role ?? u.requested_role ?? '')} disabled={busy === u.id} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-50">
            {u.status === 'approved' ? 'บันทึก' : 'อนุมัติ'}
          </button>
          <button onClick={() => toggle(u.id, u.active === false)} className="rounded border px-2 py-1 text-xs text-neutral-500">{u.active === false ? 'เปิด' : 'ปิด'}</button>
          {u.status !== 'rejected' && <button onClick={() => reject(u.id)} className="rounded border border-red-200 px-2 py-1 text-xs text-red-600">ปฏิเสธ</button>}
          <button onClick={() => del(u.id)} title="ลบ" className="rounded border border-red-200 px-1.5 py-1 text-red-600 hover:bg-red-50"><Trash2 size={13} /></button>
        </div>
      ))}
    </div>
  );
}

export default function Settings() {
  const { isPowerAdmin, loading } = usePermissions();
  // ?tab=integrations / ?tab=kpi → เปิดแท็บนั้นตรง (ลิงก์จากแถบเตือนรหัสลับใกล้หมดอายุ / คำขอสิทธิ์ KPI)
  const [sp] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => (TABS.includes(sp.get('tab') as Tab) ? (sp.get('tab') as Tab) : 'options'));
  const tabs: [Tab, string][] = [['options', 'ตัวเลือก & สี'], ['branches', 'สาขา'], ['locations', 'พื้นที่'], ['roles', 'ผู้ใช้/สิทธิ์'], ['kpi', 'คำขอสิทธิ์ KPI'], ['integrations', 'การเชื่อมต่อ']];
  if (loading) return <main className="p-6 text-neutral-400">กำลังโหลด…</main>;
  if (!isPowerAdmin) return <Navigate to="/" replace />;
  return (
    <main className="mx-auto max-w-[1600px] space-y-4 p-6">
      <div>
        <h1 className="text-2xl font-bold">ตั้งค่าระบบ · Master_Config</h1>
        <p className="text-sm text-neutral-500">แก้ตัวเลือก/สี/สาขา/พื้นที่/สิทธิ์ ที่เดียว ใช้ทั้งเว็บ · แก้เสร็จกดบันทึก ระบบโหลดใหม่</p>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-neutral-200">
        {tabs.map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-t-lg px-3 py-1.5 text-sm ${tab === k ? 'bg-neutral-100 font-medium' : 'text-neutral-500'}`}>{l}</button>
        ))}
      </div>
      {tab === 'options' && <OptionsTab />}
      {tab === 'branches' && <BranchesTab />}
      {tab === 'locations' && <LocationsTab />}
      {tab === 'roles' && <RolesTab />}
      {tab === 'kpi' && <KpiAccessRequests />}
      {tab === 'integrations' && <IntegrationSettings />}
    </main>
  );
}
