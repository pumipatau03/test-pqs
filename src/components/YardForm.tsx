import { useCallback, useEffect, useState } from 'react';
import { createYard, updateYard, deleteYard, getYardDeleteBlock, getBranches, type YardFull, type YardInput, type BranchPin } from '@/lib/queries';
import { usePermissions } from '@/lib/permissions';
import { NETWORK_TYPES, networkColor } from '@/lib/colors';
import { haversineKm } from '@/lib/geo';
import { reverseGeocode } from '@/lib/geocode';
import MiniMapPicker from './MiniMapPicker';
import LocationSelect from './LocationSelect';
import PendingFiles from './PendingFiles';
import AttachmentsPanel from './AttachmentsPanel';
import { toast, ModalHeader, confirmDialog } from '@/lib/ui';
import { uploadAttachment } from '@/lib/attachments';

export default function YardForm({
  yard,
  preset,
  onClose,
  onSaved,
}: {
  yard?: YardFull | null;
  // ปักหมุดจากหน้าแผนที่ (คุณเบนส์ 23 พ.ย. 2569): พิกัด + ประเภทตั้งให้เลย
  preset?: { latitude: number; longitude: number; network_type?: string } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState<YardInput>({
    yard_name: yard?.yard_name ?? '',
    owner_name: yard?.owner_name ?? '',
    phone: yard?.phone ?? '',
    province: yard?.province ?? '',
    district: yard?.district ?? '',
    subdistrict: yard?.subdistrict ?? '',
    latitude: yard?.latitude != null ? String(yard.latitude) : preset ? preset.latitude.toFixed(6) : '',
    longitude: yard?.longitude != null ? String(yard.longitude) : preset ? preset.longitude.toFixed(6) : '',
    radius_km: yard?.radius_km != null ? String(yard.radius_km) : '',
    network_type: yard?.network_type ?? preset?.network_type ?? '',
    distance_km: yard?.distance_km != null ? String(yard.distance_km) : '',
  });
  const [busy, setBusy] = useState(false);
  const isFactory = f.network_type === 'โรงงานคู่แข่ง';
  // ลบลาน (คุณตั้ม 14 ธ.ค. 69): Power Admin ลบได้ทันที · Agri/Sourcing ต้องใส่เหตุผล · ลานที่ผูก D365 แล้วห้ามลบ ให้แก้ข้อมูลแทน
  const { canWrite, isPowerAdmin } = usePermissions();
  const [delBlock, setDelBlock] = useState<string | null>(null);
  const [delOpen, setDelOpen] = useState(false);
  const [delReason, setDelReason] = useState('');
  useEffect(() => {
    if (!yard) return;
    getYardDeleteBlock(yard.yard_id).then(setDelBlock).catch(() => setDelBlock(null));
  }, [yard]);
  const noun = isFactory ? 'โรงงาน' : 'ลาน';
  async function doDelete(reason?: string) {
    if (!yard) return;
    setBusy(true);
    setErr('');
    try {
      await deleteYard(yard.yard_id, reason);
      toast(`ลบ${noun} "${yard.yard_name ?? yard.yard_id}" แล้ว`, 'success');
      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
      setDelOpen(false);
    }
  }
  async function askDelete() {
    if (!yard || delBlock) return;
    if (isPowerAdmin) {
      if (await confirmDialog(`ลบ${noun} "${yard.yard_name ?? yard.yard_id}"? ใบชั่งที่ผูกจะถูกปลดออก (ไม่ลบใบชั่ง)`, { danger: true, confirmText: 'ลบ' })) await doDelete();
      return;
    }
    setDelReason('');
    setDelOpen(true);
  }
  // ปักหมุดมา → เติมจังหวัด/อำเภอ/ตำบลจากพิกัดให้เอง (แก้ได้)
  useEffect(() => {
    if (yard || !preset) return;
    reverseGeocode(preset.latitude, preset.longitude)
      .then((g) => setF((prev) => ({ ...prev, province: prev.province || g.province || '', district: prev.district || g.district || '', subdistrict: prev.subdistrict || g.subdistrict || '' })))
      .catch(() => { /* geocode ล่ม → กรอกเอง */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [err, setErr] = useState('');
  // ลานใหม่ยังไม่มีรหัส → ไฟล์พักไว้ในฟอร์ม อัปโหลดหลังบันทึก · ลานเดิมแนบตรงด้วยแผงไฟล์แนบ
  const [pending, setPending] = useState<File[]>([]);
  const [shrinking, setShrinking] = useState(false);
  const [progress, setProgress] = useState('');
  // สาขา (พิกัด) — ใช้คิด "ระยะบริษัท" อัตโนมัติจากสาขาที่ใกล้ลานที่สุด
  const [branches, setBranches] = useState<BranchPin[]>([]);
  const [distNote, setDistNote] = useState('');
  // true = ผู้ใช้พิมพ์ระยะเอง → หยุดคิดอัตโนมัติ (ไม่ทับค่าที่คนกรอก)
  const [distManual, setDistManual] = useState(false);
  useEffect(() => { getBranches().then(setBranches).catch(() => setBranches([])); }, []);

  // ระยะจากสาขาที่ใกล้ที่สุด (กม.) — คืน null ถ้าไม่มีสาขาที่มีพิกัด (ห้าม fallback เป็น 0)
  const nearestBranch = useCallback((lat: number, lng: number): { km: number; name: string } | null => {
    let best: { km: number; name: string } | null = null;
    for (const b of branches) {
      if (b.latitude == null || b.longitude == null) continue;
      const km = haversineKm([lat, lng], [b.latitude, b.longitude]);
      if (!best || km < best.km) best = { km, name: b.branch_name || b.branch_id };
    }
    return best;
  }, [branches]);

  // คิดระยะใหม่ทุกครั้งที่พิกัดเปลี่ยน (วางหมุด/พิมพ์เอง/เปิดฟอร์มลานเก่า)
  // ข้ามเมื่อผู้ใช้พิมพ์ระยะเอง หรือสาขายังโหลดไม่เสร็จ
  const { latitude, longitude } = f;
  useEffect(() => {
    if (distManual || !branches.length) return;
    const la = Number(latitude), ln = Number(longitude);
    if (!latitude || !longitude || !Number.isFinite(la) || !Number.isFinite(ln)) return;
    const near = nearestBranch(la, ln);
    if (!near) { setDistNote('ไม่มีพิกัดสาขา — กรอกระยะเอง'); return; }
    const km = near.km.toFixed(1);
    setF((prev) => (prev.distance_km === km ? prev : { ...prev, distance_km: km }));
    setDistNote(`คิดจากสาขา ${near.name}`);
  }, [latitude, longitude, branches, distManual, nearestBranch]);
  const inp = 'w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-red-400';
  const set = (k: keyof YardInput) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function save() {
    if (!f.yard_name.trim()) {
      setErr(isFactory ? 'กรอกชื่อโรงงาน' : 'กรอกชื่อลาน');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      if (yard) await updateYard(yard.yard_id, f);
      else {
        const id = await createYard(f);
        // ลานบันทึกแล้ว · ไฟล์ไหนอัปไม่ผ่านไม่ย้อนลาน — แจ้งให้แนบเพิ่มที่แท็บไฟล์แนบของลาน
        let failed = 0;
        for (let i = 0; i < pending.length; i++) {
          setProgress(`กำลังอัปโหลดไฟล์ ${i + 1}/${pending.length}…`);
          try { await uploadAttachment('yard', id, pending[i]); } catch { failed++; }
        }
        if (failed) toast(`บันทึกลาน ${id} แล้ว แต่แนบไฟล์ไม่สำเร็จ ${failed} ไฟล์ — เปิดแท็บ "ไฟล์แนบ" ของลานเพื่อแนบเพิ่ม`, 'error');
        else if (pending.length) toast(`บันทึกลาน ${id} พร้อมไฟล์แนบ ${pending.length} ไฟล์แล้ว`, 'success');
      }
      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
      setProgress('');
    }
  }

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <ModalHeader title={yard ? (isFactory ? 'แก้ไขโรงงานคู่แข่ง' : 'แก้ไขลาน') : (isFactory ? 'เพิ่มโรงงานคู่แข่ง' : 'เพิ่มลานรับซื้อ')} onClose={onClose} className="text-red-600" gap="mb-3" />
        <div className="space-y-3 text-sm">
          {/* ประเภท: เลือกที่เดียวบนสุด (คุณเบนส์ 23 พ.ย. 2569: เดิมมีทั้งปุ่มบนและช่องเลือกล่าง ซ้ำกัน) — สีตามหน้าตั้งค่า */}
          <div>
            <span className="text-neutral-500">ประเภท</span>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {/* โรงงานคู่แข่งไว้ท้ายสุด (คุณเบนส์ 23 พ.ย. 2569) */}
              {[...NETWORK_TYPES.filter((n) => n !== 'โรงงานคู่แข่ง'), ...NETWORK_TYPES.filter((n) => n === 'โรงงานคู่แข่ง')].map((n) => {
                const on = f.network_type === n;
                const c = networkColor(n);
                return (
                  <button key={n} type="button" onClick={() => setF((prev) => ({ ...prev, network_type: on ? '' : n }))}
                    className={`flex items-center gap-2 rounded-xl border-2 px-3 py-2.5 text-left text-sm font-medium ${on ? '' : 'border-neutral-200 text-neutral-600'}`}
                    style={on ? { borderColor: c, color: c, background: `${c}14` } : undefined}>
                    <span className={`h-3 w-3 shrink-0 ${n === 'โรงงานคู่แข่ง' ? 'rounded-[3px]' : 'rounded-full'}`} style={{ background: c }} />
                    {n}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="block">
            <span className="text-neutral-500">{isFactory ? 'ชื่อโรงงาน *' : 'ชื่อลาน *'}</span>
            <input value={f.yard_name} onChange={set('yard_name')} className={inp} autoFocus={!!preset} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-neutral-500">เจ้าของ</span>
              <input value={f.owner_name} onChange={set('owner_name')} className={inp} />
            </label>
            <label className="block">
              <span className="text-neutral-500">เบอร์</span>
              <input value={f.phone} onChange={set('phone')} className={inp} />
            </label>
          </div>
          <LocationSelect
            province={f.province}
            district={f.district}
            subdistrict={f.subdistrict}
            showSubdistrict
            onChange={(patch) => setF({ ...f, ...patch })}
            className="grid grid-cols-2 gap-2"
          />
          <div>
            <span className="text-neutral-500">พิกัด (คลิกบนแผนที่เพื่อวางหมุด)</span>
            <div className="mt-1">
              <MiniMapPicker
                lat={f.latitude ? Number(f.latitude) : null}
                lng={f.longitude ? Number(f.longitude) : null}
                onPick={async (la, ln) => {
                  // ระยะบริษัทคิดใหม่เองใน useEffect ที่เฝ้าพิกัด
                  setF((prev) => ({ ...prev, latitude: la.toFixed(6), longitude: ln.toFixed(6) }));
                  // auto-fill จังหวัด/อำเภอ จากพิกัด (แก้เองได้ถ้าผิด)
                  try {
                    const g = await reverseGeocode(la, ln);
                    setF((prev) => ({ ...prev, province: g.province || prev.province, district: g.district || prev.district, subdistrict: g.subdistrict || prev.subdistrict }));
                  } catch { /* geocode ล่ม → ปล่อยให้กรอกเอง */ }
                }}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <label className="block">
              <span className="text-xs text-neutral-500">Lat</span>
              <input value={f.latitude} onChange={set('latitude')} className={inp} placeholder="16.7" />
            </label>
            <label className="block">
              <span className="text-xs text-neutral-500">Lng</span>
              <input value={f.longitude} onChange={set('longitude')} className={inp} placeholder="104.7" />
            </label>
            <label className="block">
              <span className="text-xs text-neutral-500">รัศมีรับซื้อ (กม.)</span>
              <input value={f.radius_km} onChange={set('radius_km')} className={inp} title="รัศมีที่ลานดึงเกษตรกรมาขาย" />
            </label>
            <label className="block">
              <span className="text-xs text-neutral-500">ระยะบริษัท (กม.)</span>
              <input
                value={f.distance_km}
                onChange={(e) => { setDistManual(true); setDistNote('กรอกเอง'); setF({ ...f, distance_km: e.target.value }); }}
                className={inp}
                inputMode="decimal"
                placeholder="อัตโนมัติ"
                title="ระยะจากสาขาที่ใกล้ที่สุดถึงลาน — คิดเองจากพิกัด แก้ทับได้ · ใช้หน้าเทียบราคา"
              />
            </label>
          </div>
          <div className="flex items-center gap-2 text-xs text-neutral-400">
            {distManual && (
              <button
                type="button"
                onClick={() => { setDistManual(false); setDistNote(''); }}
                className="rounded-lg border border-neutral-300 px-2 py-1 text-neutral-600 hover:bg-neutral-50"
              >
                คิดระยะอัตโนมัติอีกครั้ง
              </button>
            )}
            {distNote && <span>{distNote}</span>}
          </div>

          {/* ราคารับซื้อ/กำลังซื้อ ย้ายไปแท็บ "ราคาสำรวจ" ในหน้ารายละเอียดลาน (เก็บประวัติ+วันที่+แหล่ง) */}
          <p className="rounded-lg bg-amber-50/60 p-2 text-xs text-amber-700">
            ราคารับซื้อ / กำลังซื้อ บันทึกที่แท็บ "ราคาสำรวจ" ในหน้ารายละเอียดลาน — เก็บวันที่และแหล่งที่มาทุกครั้ง
          </p>
          {yard
            ? <AttachmentsPanel entityType="yard" entityId={yard.yard_id} title="ไฟล์แนบลาน" />
            : <PendingFiles files={pending} onChange={setPending} disabled={busy} noun="ลาน" hint="รูปหน้าลาน/ตาชั่ง/ป้าย/เอกสาร" onBusyChange={setShrinking} />}
          {progress && <p className="text-xs text-red-700">{progress}</p>}
          {err && <p className="text-red-600">{err}</p>}
        </div>
        {yard && canWrite() && (
          <div className="mt-4 border-t border-neutral-100 pt-3">
            {delBlock
              ? <p className="text-xs text-neutral-500">🔒 {delBlock}</p>
              : <button type="button" onClick={askDelete} disabled={busy}
                  className="rounded-lg border border-red-200 px-3 py-1.5 text-xs text-red-600 disabled:opacity-50">
                  ลบ{noun}นี้{isPowerAdmin ? '' : ' (ต้องใส่เหตุผล)'}
                </button>}
          </div>
        )}
        <div className="mt-4 flex gap-2">
          <button onClick={onClose} className="flex-1 rounded-lg border py-2 text-sm">ยกเลิก</button>
          <button onClick={save} disabled={busy || shrinking} className="flex-1 rounded-lg bg-red-600 py-2 text-sm font-medium text-white disabled:opacity-60">
            {busy ? (progress ? 'อัปโหลดไฟล์…' : 'บันทึก…') : shrinking ? 'กำลังย่อรูป…' : 'บันทึก'}
          </button>
        </div>
      </div>
      {/* ผู้ใช้ที่ไม่ใช่ Power Admin: ลบได้แต่ต้องใส่เหตุผล */}
      {delOpen && yard && (
        <div className="fixed inset-0 z-[1500] grid place-items-center bg-black/40 p-4" onClick={() => !busy && setDelOpen(false)}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 font-bold text-red-700">ลบ{noun} · {yard.yard_name ?? yard.yard_id}</div>
            <label className="text-xs text-neutral-500">เหตุผลที่ลบ</label>
            <textarea value={delReason} onChange={(e) => setDelReason(e.target.value)} rows={3} autoFocus
              className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm" placeholder="เช่น ปักหมุดผิด / ชื่อผิด / ลานซ้ำ" />
            <div className="mt-3 flex justify-end gap-2">
              <button onClick={() => setDelOpen(false)} disabled={busy} className="rounded-lg border px-3 py-1.5 text-sm text-neutral-600">ยกเลิก</button>
              <button onClick={() => doDelete(delReason)} disabled={busy || delReason.trim().length < 3}
                className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">{busy ? 'กำลังลบ…' : 'ลบ'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
