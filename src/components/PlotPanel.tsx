import { confirmDialog } from "@/lib/ui";
import { useState } from 'react';
import { useAsync } from '@/lib/useAsync';
import {
  getCyclesByPlot,
  getActivitiesByPlot,
  getSubPlots,
  getPlotHistory,
  getPlotOwner,
  getPlotYieldByYear,
  updatePlot,
  propagateOwnerToSubs,
  deletePlot,
  promotePlot,
  daysSince,
  thDate,
  STALE_DAYS,
  PERMANENT_STATUS,
  type Plot,
  type FarmerWithStats,
} from '@/lib/queries';

const LOST_STATUS = ['ที่อยู่อาศัย', 'บ่อน้ำ', 'ขายแล้ว', 'โอน/มรดก'];
const PROTECTED = ['ขายแล้ว', 'โอน/มรดก']; // แปลงรองที่โอน/ขาย → ล็อก แก้ได้แค่สถานะ
import { X, Pencil, Scissors, ArrowUp, History, ScrollText, Clock, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import PlotReplay from './PlotReplay';
import { STATUS_COLORS, PLANT_COLORS, plotColor } from '@/lib/colors';
import { detailPairs } from '@/lib/activityTemplates';
import ActivityForm from './ActivityForm';
import CycleForm from './CycleForm';
import PlantChangeForm from './PlantChangeForm';
import TransferForm from './TransferForm';
import CycleYieldForm from './CycleYieldForm';
import FarmerDeliveryHistory from './FarmerDeliveryHistory';
import LocationSelect from './LocationSelect';
import AttachmentsPanel from './AttachmentsPanel';
import NavigateButton from './NavigateButton';
import GistdaPlotTimeline from './GistdaPlotTimeline';
import S2PlotPanel from './S2PlotPanel';
import { labelPoint, parseRing } from '@/lib/geo';
import type { Cycle, ActivityRow } from '@/lib/queries';
import { usePermissions } from '@/lib/permissions';

// อ่านตอน render (ไม่ใช่ตอน import) → เปลี่ยนตาม Master_Config ได้

export default function PlotPanel({
  plot,
  lastMovedAt,
  farmers,
  onClose,
  onChanged,
  onDrawSub,
  onSplit,
  onEditGeo,
  onOpenPlot,
}: {
  plot: Plot;
  // undefined = ยังโหลดไม่เสร็จ · null = ไม่มีบันทึกเวลาเลย (ข้อมูลนำเข้าเดิม)
  lastMovedAt?: string | null;
  farmers: FarmerWithStats[];
  onClose: () => void;
  onChanged: () => void;
  onDrawSub: (id: string, farmerId: string | null, name: string, geojson: unknown) => void;
  onSplit: (id: string, farmerId: string | null, name: string, geojson: unknown) => void;
  onEditGeo: (id: string) => void;
  onOpenPlot: (plotId: string) => void;
}) {
  const { canWrite, canDelete } = usePermissions();
  const canEdit = canWrite();
  const [reload, setReload] = useState(0);
  const { data, loading } = useAsync(
    async () => ({
      cycles: await getCyclesByPlot(plot.plot_id),
      acts: await getActivitiesByPlot(plot.plot_id),
      subs: plot.parent_plot_id ? [] : await getSubPlots(plot.plot_id),
      history: await getPlotHistory(plot.plot_id),
      masterOwner: plot.parent_plot_id ? await getPlotOwner(plot.parent_plot_id) : null,
      yieldYears: await getPlotYieldByYear(plot.plot_id),
    }),
    [plot.plot_id, reload]
  );

  // วิเคราะห์การใช้พื้นที่ (แปลงหลักที่มีแปลงรอง)
  const subs = data?.subs ?? [];
  const masterArea = Number(plot.area_rai) || 0;
  const rai = (arr: Plot[]) => arr.reduce((s, p) => s + (Number(p.area_rai) || 0), 0);
  const subArea = rai(subs);
  const plantedSubs = subs.filter((p) => p.plot_status === 'ปลูก');
  const plantedArea = rai(plantedSubs);
  const lostArea = rai(subs.filter((p) => LOST_STATUS.includes(p.plot_status ?? '')));
  const byPlant = new Map<string, number>();
  plantedSubs.forEach((p) => { if (p.plant_type) byPlant.set(p.plant_type, (byPlant.get(p.plant_type) ?? 0) + (Number(p.area_rai) || 0)); });
  const pct = (v: number) => (masterArea > 0 ? ((v / masterArea) * 100).toFixed(1) : '0');

  const [edit, setEdit] = useState(false);
  const [replay, setReplay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [form, setForm] = useState({
    plot_name: plot.plot_name ?? '',
    farmer_id: plot.farmer_id ?? '',
    plot_status: plot.plot_status ?? 'ว่าง',
    plant_type: plot.plant_type ?? '',
    province: plot.province ?? '',
    district: plot.district ?? '',
    subdistrict: plot.subdistrict ?? '',
    year_registered: plot.year_registered ?? '',
    notes: plot.notes ?? '',
  });
  const [showAct, setShowAct] = useState(false);
  const [showCycle, setShowCycle] = useState(false);
  const [showPlant, setShowPlant] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [showDelivery, setShowDelivery] = useState(false);
  const [yieldCycle, setYieldCycle] = useState<Cycle | null>(null);
  const [editCycle, setEditCycle] = useState<Cycle | null>(null);
  const [editAct, setEditAct] = useState<ActivityRow | null>(null);
  const [showAllActs, setShowAllActs] = useState(false);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const ACT_CAP = 6;
  const HIST_CAP = 8;

  const farmer = farmers.find((f) => f.farmer_id === plot.farmer_id);
  const STATUS = Object.keys(STATUS_COLORS);
  const PLANTS = Object.keys(PLANT_COLORS);
  // แปลงรองที่โอน/ขาย = ล็อก (แก้ได้เฉพาะสถานะ · กลับเป็นปลูกได้)
  const locked = !!plot.parent_plot_id && PROTECTED.includes(plot.plot_status ?? '');

  async function saveEdit() {
    setBusy(true);
    setErr('');
    try {
      const wasProtected = PROTECTED.includes(plot.plot_status ?? '');
      const nowProtected = PROTECTED.includes(form.plot_status);
      // แปลงรองปลดล็อก (โอน/ขาย → ปลูก) → เจ้าของกลับเป็นแปลงหลัก
      let ownerId = form.farmer_id || null;
      if (plot.parent_plot_id && wasProtected && !nowProtected) ownerId = data?.masterOwner ?? null;
      await updatePlot(plot.plot_id, {
        plot_name: form.plot_name,
        farmer_id: ownerId,
        plot_status: form.plot_status,
        plant_type: form.plant_type || null,
        province: form.province.trim() || null,
        district: form.district.trim() || null,
        subdistrict: form.subdistrict.trim() || null,
        year_registered: form.year_registered.trim() || null,
        notes: form.notes.trim() || null,
        owner_known: !!ownerId,
      });
      // เจ้าของแปลงหลักเปลี่ยน → ไหลไปแปลงรอง (ยกเว้นรองที่โอน/ขายแล้ว)
      if (!plot.parent_plot_id && (form.farmer_id || null) !== (plot.farmer_id ?? null)) {
        await propagateOwnerToSubs(plot.plot_id, form.farmer_id || null);
      }
      setEdit(false);
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!(await confirmDialog(`ลบแปลง "${plot.plot_name ?? plot.plot_id}"?`, { danger: true, confirmText: "ลบ" }))) return;
    setBusy(true);
    try {
      await deletePlot(plot.plot_id);
      onChanged();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <div className="absolute right-0 top-0 z-[1300] flex h-full w-full max-w-sm flex-col overflow-y-auto border-l border-neutral-200 bg-white shadow-xl">
      <div className="flex items-center gap-2 border-b border-neutral-100 p-4">
        <span className="h-3 w-3 rounded-full" style={{ background: plotColor(plot) }} />
        <span className="font-bold">{plot.plot_name ?? plot.plot_id}</span>
        {plot.parent_plot_id
          ? <span className="rounded bg-neutral-100 px-1.5 text-xs text-neutral-500">แปลงรอง</span>
          : <span className="rounded bg-emerald-100 px-1.5 text-xs text-emerald-700">แปลงหลัก</span>}
        <span className="ml-auto" />
        {(() => { const c = labelPoint(parseRing(plot.geojson)); return c ? <NavigateButton lat={c[0]} lng={c[1]} /> : null; })()}
        <button onClick={onClose} className="text-neutral-400 hover:text-neutral-700"><X size={18} /></button>
      </div>
      {plot.parent_plot_id && (
        <button onClick={() => onOpenPlot(plot.parent_plot_id!)} className="flex items-center gap-1 border-b border-neutral-100 bg-neutral-50 px-4 py-1.5 text-xs text-emerald-700 hover:bg-neutral-100">
          <ArrowUp size={13} /> ไปแปลงหลัก
        </button>
      )}

      <div className="space-y-4 p-4 text-sm">
        {locked && (
          <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
            แปลงนี้ <b>{plot.plot_status}</b> — ล็อกแล้ว ยังอยู่ในแปลงหลักแต่คนละเจ้าของ · ทำได้แค่เปลี่ยนสถานะกลับเป็น "ปลูก" เพื่อปลดล็อก (เจ้าของกลับเป็นแปลงหลัก)
          </div>
        )}
        {!edit ? (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
            <dt className="text-neutral-400">รหัส</dt><dd>{plot.plot_id}</dd>
            <dt className="text-neutral-400">เจ้าของ</dt><dd className="font-medium">{farmer?.full_name ?? (plot.owner_known === false ? 'ไม่ทราบเจ้าของ' : '—')}</dd>
            <dt className="text-neutral-400">พื้นที่</dt><dd>{(Number(plot.area_rai) || 0).toFixed(2)} ไร่</dd>
            <dt className="text-neutral-400">สถานะ</dt><dd>{plot.plot_status ?? 'ว่าง'}</dd>
            <dt className="text-neutral-400">พืช</dt><dd>{plot.plant_type ?? '—'}</dd>
            <dt className="text-neutral-400">ที่ตั้ง</dt><dd>{[plot.subdistrict, plot.district, plot.province].filter(Boolean).join(' · ') || '—'}</dd>
            <dt className="text-neutral-400">ปีขึ้นทะเบียน</dt><dd>{plot.year_registered ?? '—'}</dd>
            {plot.notes && <><dt className="text-neutral-400">หมายเหตุ</dt><dd>{plot.notes}</dd></>}
          </dl>
        ) : (
          <div className="space-y-2">
            <input value={form.plot_name} disabled={locked} onChange={(e) => setForm({ ...form, plot_name: e.target.value })} placeholder="ชื่อแปลง" className="w-full rounded-lg border border-neutral-300 px-3 py-2 outline-none focus:border-emerald-500 disabled:bg-neutral-100 disabled:text-neutral-400" />
            <select value={form.farmer_id} disabled={locked} onChange={(e) => setForm({ ...form, farmer_id: e.target.value })} className="w-full rounded-lg border border-neutral-300 px-3 py-2 disabled:bg-neutral-100 disabled:text-neutral-400">
              <option value="">— เจ้าของ —</option>
              {farmers.map((f) => <option key={f.farmer_id} value={f.farmer_id}>{f.full_name ?? f.farmer_id}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <select value={form.plot_status} onChange={(e) => setForm({ ...form, plot_status: e.target.value })} className="rounded-lg border border-neutral-300 px-3 py-2">
                {STATUS.map((s) => <option key={s}>{s}</option>)}
              </select>
              <select value={form.plant_type} disabled={locked} onChange={(e) => setForm({ ...form, plant_type: e.target.value })} className="rounded-lg border border-neutral-300 px-3 py-2 disabled:bg-neutral-100 disabled:text-neutral-400">
                <option value="">— พืช —</option>
                {PLANTS.map((p) => <option key={p}>{p}</option>)}
              </select>
            </div>
            <LocationSelect
              province={form.province}
              district={form.district}
              subdistrict={form.subdistrict}
              disabled={locked}
              onChange={(patch) => setForm({ ...form, ...patch })}
            />
            <input value={form.year_registered} disabled={locked} onChange={(e) => setForm({ ...form, year_registered: e.target.value })} placeholder="ปีขึ้นทะเบียน (พ.ศ.)" className="w-full rounded-lg border border-neutral-300 px-3 py-2 disabled:bg-neutral-100" />
            <textarea value={form.notes} disabled={locked} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="หมายเหตุ" rows={2} className="w-full rounded-lg border border-neutral-300 px-3 py-2 disabled:bg-neutral-100" />
          </div>
        )}

        {farmer && !edit && ( // Academic เห็นได้: ยอดส่งมันไร่ เบลอชื่อ/ทะเบียน ไม่มีส่วนลาน (14 ธ.ค. 69)
          <button onClick={() => setShowDelivery(true)} className="w-full rounded-lg border border-amber-300 py-1.5 text-sm text-amber-700 hover:bg-amber-50">
            ประวัติการส่งของ
          </button>
        )}

        {err && <p className="text-red-600">{err}</p>}

        <div className="flex gap-2">
          {!edit ? (
            <>
              {canEdit && <button onClick={() => setEdit(true)} className="flex-1 rounded-lg border py-2 text-sm">แก้ไข</button>}
              {canDelete && <button onClick={remove} disabled={busy} className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-600 disabled:opacity-50">ลบ</button>}
            </>
          ) : (
            <>
              <button onClick={() => setEdit(false)} className="flex-1 rounded-lg border py-2 text-sm">ยกเลิก</button>
              <button onClick={saveEdit} disabled={busy} className="flex-1 rounded-lg bg-emerald-600 py-2 text-sm font-medium text-white disabled:opacity-60">
                {busy ? 'บันทึก…' : 'บันทึก'}
              </button>
            </>
          )}
        </div>

        {!edit && lastMovedAt !== undefined && !PERMANENT_STATUS.includes(plot.plot_status ?? '') && (() => {
          const d = daysSince(lastMovedAt);
          if (d !== null && d < STALE_DAYS) return null;
          return (
            // แปลงไม่ได้อัปเดตนาน — กล่องเตือนสีเหลืองแบบเดียวกับกล่องเตือนอื่นในเว็บ (คุณเบนส์ขอ 20 พ.ย. 2569)
            <Link to={`/plots/${encodeURIComponent(plot.plot_id)}/history`}
              className="group flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 hover:bg-amber-50">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-amber-200 bg-white text-amber-600">
                <Clock size={18} />
              </span>
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-semibold text-amber-900">
                  {d === null ? 'ยังไม่เคยอัปเดตแปลงนี้' : `ไม่ได้อัปเดตมา ${d.toLocaleString()} วัน`}
                </div>
                <div className="text-xs text-amber-800/80">
                  {d === null ? 'ยังไม่มีใครบันทึกกิจกรรมหรือแก้ไขแปลงนี้' : `อัปเดตล่าสุด ${thDate(lastMovedAt)}`} · ควรลงพื้นที่หรือบันทึกกิจกรรม
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center text-xs font-medium text-amber-700 group-hover:underline">
                ดูประวัติ <ChevronRight size={14} />
              </span>
            </Link>
          );
        })()}

        {!edit && (
          <div className="flex gap-2">
            <Link to={`/plots/${encodeURIComponent(plot.plot_id)}/history`} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50/60 py-1.5 text-sm font-medium text-sky-700">
              <ScrollText size={14} /> ประวัติแปลง
            </Link>
            <button onClick={() => setReplay(true)} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/60 py-1.5 text-sm font-medium text-emerald-700">
              <History size={14} /> ขอบเขต (Replay)
            </button>
          </div>
        )}

        {!edit && !locked && canEdit && (
          <div className="flex gap-2">
            <button onClick={() => onEditGeo(plot.plot_id)} className="flex-1 rounded-lg border py-1.5 text-sm">แก้ขอบเขต</button>
            {plot.parent_plot_id && (
              <button
                onClick={async () => { setBusy(true); try { await promotePlot(plot.plot_id); onChanged(); onClose(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false); } }}
                disabled={busy}
                className="flex-1 rounded-lg border border-emerald-300 py-1.5 text-sm text-emerald-700 disabled:opacity-50"
              >
                เลื่อนเป็นแปลงหลัก
              </button>
            )}
          </div>
        )}

        {/* action */}
        {!edit && canEdit && (
          <div className="space-y-2">
            {!plot.parent_plot_id && (
              <div className="flex gap-2">
                <button
                  onClick={() => onDrawSub(plot.plot_id, plot.farmer_id, plot.plot_name ?? plot.plot_id, plot.geojson)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 py-2 text-sm font-medium text-amber-700"
                >
                  <Pencil size={14} /> วาดแปลงรอง
                </button>
                <button
                  onClick={() => onSplit(plot.plot_id, plot.farmer_id, plot.plot_name ?? plot.plot_id, plot.geojson)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 py-2 text-sm font-medium text-indigo-700"
                >
                  <Scissors size={14} /> แยกแปลง
                </button>
              </div>
            )}
            <div className="flex gap-2">
              <button onClick={() => setShowCycle(true)} className="flex-1 rounded-lg bg-emerald-600 py-2 text-sm font-medium text-white">
                + เปิดรอบปลูก
              </button>
              <button onClick={() => setShowAct(true)} className="flex-1 rounded-lg bg-cyan-600 py-2 text-sm font-medium text-white">
                + บันทึกกิจกรรม
              </button>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setShowPlant(true)} className="flex-1 rounded-lg border border-emerald-300 py-1.5 text-sm text-emerald-700">
                เปลี่ยนพืช
              </button>
              <button onClick={() => setShowTransfer(true)} className="flex-1 rounded-lg border border-red-300 py-1.5 text-sm text-red-600">
                ขาย/โอน
              </button>
            </div>
          </div>
        )}

        {/* วิเคราะห์การใช้พื้นที่ (แปลงหลัก) */}
        {!plot.parent_plot_id && subs.length > 0 && (
          <div className="rounded-xl border border-neutral-100 bg-neutral-50/50 p-3 text-xs">
            <div className="mb-1 font-semibold text-neutral-700">การใช้พื้นที่</div>
            <div className="flex justify-between"><span className="text-neutral-500">พื้นที่แปลงหลัก</span><b>{masterArea.toFixed(2)} ไร่</b></div>
            <div className="flex justify-between"><span className="text-neutral-500">แบ่งเป็นแปลงรอง</span><span>{subArea.toFixed(2)} ไร่ · {subs.length} แปลง</span></div>
            <div className="mt-1 flex justify-between font-medium text-emerald-700"><span>ทำเกษตรได้</span><span>{plantedArea.toFixed(2)} ไร่ ({pct(plantedArea)}%)</span></div>
            {[...byPlant.entries()].map(([name, a]) => (
              <div key={name} className="flex justify-between pl-3 text-neutral-500"><span>· {name}</span><span>{a.toFixed(2)} ไร่</span></div>
            ))}
            {lostArea > 0 && <div className="mt-1 flex justify-between font-medium text-red-600"><span>หายไปจากเกษตร</span><span>{lostArea.toFixed(2)} ไร่ ({pct(lostArea)}%)</span></div>}
          </div>
        )}

        {/* รายการแปลงรอง */}
        {subs.length > 0 && (
          <div>
            <div className="mb-1 font-semibold">รายการแปลงรอง ({subs.length})</div>
            <div className="space-y-1">
              {subs.map((s) => (
                <button key={s.plot_id} onClick={() => onOpenPlot(s.plot_id)} className="flex w-full items-center gap-2 rounded-lg border border-neutral-100 px-3 py-1 text-left text-xs hover:border-emerald-300 hover:bg-emerald-50/40">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: plotColor(s) }} />
                  <span className="font-medium">{s.plot_name ?? s.plot_id}</span>
                  <span className="text-neutral-400">{(Number(s.area_rai) || 0).toFixed(1)} ไร่ · {s.plot_status ?? 'ว่าง'}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ไทม์ไลน์พื้นที่มันจากดาวเทียม GISTDA (เก็บทุกรอบ ~2 สัปดาห์ · 8 ธ.ค. 69) */}
        {!edit && <GistdaPlotTimeline geojson={plot.geojson} />}

        {/* ความเขียวจากดาวเทียม Sentinel-2 + ภาพ + บันทึกผลลงตรวจ (คุณตั้ม 11 ธ.ค. 69) */}
        {!edit && <S2PlotPanel plotId={plot.plot_id} geojson={plot.geojson} cycles={data?.cycles ?? []} />}

        {/* ไฟล์แนบของแปลง (รูปสำรวจ/เอกสารที่ดิน ฯลฯ · สูงสุด 10 ไฟล์) */}
        {!edit && <AttachmentsPanel entityType="plot" entityId={plot.plot_id} title="ไฟล์แนบแปลง" />}

        {/* รอบปลูก */}
        <div>
          <div className="mb-1 font-semibold text-emerald-700">รอบปลูก {loading ? '' : `(${data?.cycles.length ?? 0})`}</div>
          {(data?.cycles ?? []).slice(0, 5).map((c) => (
            <div key={c.cycle_id} className="flex items-center gap-2 rounded-lg border border-neutral-100 px-3 py-1.5 text-xs">
              <span className="flex-1">
                <b>{c.plant_type ?? '-'}</b> · {c.start_date ?? '-'} → {c.harvest_date ?? '-'} · {c.status ?? ''}
                {c.yield_ton_per_rai ? ` · ${c.yield_ton_per_rai} ตัน/ไร่` : ''}
              </span>
              {canEdit && (
                <button onClick={() => setYieldCycle(c)} className="shrink-0 rounded border border-emerald-300 px-2 py-0.5 text-emerald-700">
                  ผลผลิต
                </button>
              )}
              {canEdit && <button onClick={() => setEditCycle(c)} className="shrink-0 rounded border border-neutral-300 px-2 py-0.5 text-neutral-600">แก้</button>}
            </div>
          ))}
          {!loading && (data?.cycles.length ?? 0) === 0 && <div className="text-xs text-neutral-400">ยังไม่มีรอบปลูก</div>}
        </div>

        {/* ผลผลิตรายปี (จากใบชั่งที่จับคู่แปลง) */}
        {(data?.yieldYears.length ?? 0) > 0 && (
          <div>
            <div className="mb-1 font-semibold text-amber-700">ผลผลิตรายปี (จากใบชั่ง)</div>
            {(() => {
              const rows = data!.yieldYears;
              const max = Math.max(1, ...rows.map((r) => r.tons));
              return rows.map((r) => (
                <div key={r.year} className="flex items-center gap-2 py-0.5 text-xs">
                  <span className="w-10 shrink-0 text-neutral-500">{r.year}</span>
                  <div className="h-3 flex-1 overflow-hidden rounded bg-neutral-100"><div className="h-full rounded bg-amber-400" style={{ width: `${(r.tons / max) * 100}%` }} /></div>
                  <span className="w-24 shrink-0 text-right">{r.tons.toFixed(1)} ตัน{masterArea > 0 ? ` · ${(r.tons / masterArea).toFixed(2)} ต/ไร่` : ''}</span>
                </div>
              ));
            })()}
          </div>
        )}

        {/* กิจกรรม */}
        <div>
          <div className="mb-1 font-semibold text-cyan-700">กิจกรรม {loading ? '' : `(${data?.acts.length ?? 0})`}</div>
          {(showAllActs ? (data?.acts ?? []) : (data?.acts ?? []).slice(0, ACT_CAP)).map((a) => {
            const ps = detailPairs(a.details);
            const body = (
              <>
                <div className="flex w-full items-center justify-between">
                  <span>{a.activity_type ?? '-'}{a.worker ? ` · ${a.worker}` : ''}</span>
                  <span className="text-neutral-400">{a.activity_date ?? ''}</span>
                </div>
                {ps.length > 0 && (
                  <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-cyan-700">
                    {ps.map((p) => <span key={p.label}>{p.label}: <b>{p.val}</b></span>)}
                  </div>
                )}
              </>
            );
            // คลิกดูได้ทุก role — ActivityForm เองจะสลับเป็น read-only ถ้าไม่ใช่ Power Admin
            return (
              <button key={a.activity_id} onClick={() => setEditAct(a)} className="block w-full rounded-lg border border-neutral-100 px-3 py-1.5 text-left text-xs hover:border-cyan-300">
                {body}
              </button>
            );
          })}
          {!loading && (data?.acts.length ?? 0) === 0 && <div className="text-xs text-neutral-400">ยังไม่มีกิจกรรม</div>}
          {(data?.acts.length ?? 0) > ACT_CAP && (
            <button onClick={() => setShowAllActs((s) => !s)} className="mt-1 text-xs text-cyan-700 hover:underline">
              {showAllActs ? 'ย่อ' : `ดูทั้งหมด (${data?.acts.length})`}
            </button>
          )}
        </div>

        {/* ประวัติการเปลี่ยนแปลง */}
        {(data?.history.length ?? 0) > 0 && (
          <div>
            <div className="mb-1 font-semibold text-neutral-700">ประวัติการเปลี่ยนแปลง ({data!.history.length})</div>
            <div className="space-y-1">
              {(showAllHistory ? (data?.history ?? []) : (data?.history ?? []).slice(0, HIST_CAP)).map((h) => (
                <div key={h.history_id} className="rounded-lg border border-neutral-100 px-3 py-1.5 text-xs">
                  <div className="flex justify-between">
                    <b>{h.change_type ?? '-'}</b>
                    <span className="text-neutral-400">{h.change_date ?? ''}</span>
                  </div>
                  {h.description && <div className="text-neutral-500">{h.description}</div>}
                </div>
              ))}
              {(data?.history.length ?? 0) > HIST_CAP && (
                <button onClick={() => setShowAllHistory((s) => !s)} className="text-xs text-neutral-600 hover:underline">
                  {showAllHistory ? 'ย่อ' : `ดูทั้งหมด (${data?.history.length})`}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {(showCycle || editCycle) && (
        <CycleForm
          plotId={plot.plot_id}
          cycle={editCycle}
          onClose={() => { setShowCycle(false); setEditCycle(null); }}
          onSaved={() => {
            setReload((r) => r + 1);
            onChanged();
          }}
        />
      )}
      {(showAct || editAct) && (
        <ActivityForm
          plotId={plot.plot_id}
          cycles={data?.cycles ?? []}
          activity={editAct}
          onClose={() => { setShowAct(false); setEditAct(null); }}
          onSaved={() => {
            setReload((r) => r + 1);
            onChanged();
          }}
        />
      )}
      {showPlant && (
        <PlantChangeForm
          plotId={plot.plot_id}
          farmerId={plot.farmer_id}
          oldPlant={plot.plant_type}
          onClose={() => setShowPlant(false)}
          onSaved={() => { onChanged(); onClose(); }}
        />
      )}
      {showTransfer && (
        <TransferForm
          plotId={plot.plot_id}
          farmerId={plot.farmer_id}
          oldStatus={plot.plot_status}
          onClose={() => setShowTransfer(false)}
          onSaved={() => { onChanged(); onClose(); }}
        />
      )}
      {replay && <PlotReplay plotId={plot.plot_id} plotName={plot.plot_name ?? plot.plot_id} onClose={() => setReplay(false)} />}
      {yieldCycle && (
        <CycleYieldForm
          cycle={yieldCycle}
          onClose={() => setYieldCycle(null)}
          onSaved={() => setReload((r) => r + 1)}
        />
      )}
      {showDelivery && farmer && (
        <FarmerDeliveryHistory
          farmerId={farmer.farmer_id}
          farmerName={farmer.full_name ?? farmer.farmer_id}
          onClose={() => setShowDelivery(false)}
        />
      )}
    </div>
  );
}
