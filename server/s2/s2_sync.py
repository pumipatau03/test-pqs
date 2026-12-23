"""SYS-011 ระบบข้อมูลเกษตรกร: ดึงความเขียว (NDVI) ของทุกแปลงจากภาพดาวเทียม Sentinel-2 แล้วตัดสินว่าตรงกับรอบปลูกที่บันทึกไหม
คุณตั้ม 11 ธ.ค. 69 · รันบน Server ทุกวัน (Task Scheduler "PQS-SYS011 S2 Sync") · ดึงเฉพาะภาพใหม่ที่ยังไม่มี
แหล่งภาพ: Microsoft Planetary Computer (sentinel-2-l2a) ฟรี ไม่ต้องใช้ key
ฐาน: Supabase Singapore (sys011.*) รหัสจาก pqs_secrets.supabase_sg_password() เท่านั้น ไม่มีค่าลับในไฟล์นี้
เขียนเฉพาะ sys011.s2_scene / s2_plot_obs / s2_plot_verdict และ monitor.job_run · ไม่แตะตารางอื่น

python s2_sync.py              รันปกติ (ภาพใหม่ + ตัดสินใหม่ทุกแปลง)
python s2_sync.py --judge-only ตัดสินใหม่อย่างเดียว ไม่ดึงภาพ
"""
import sys, io, json, math, time, socket, datetime as dt, collections, concurrent.futures as cf
import requests, numpy as np, pg8000

for _p in (r"O:\00.PQS_Central_Config\SYS-006_PQS-PL Smart Logisticr-ขนส่ง F\sql_agent",
           r"\\192.168.88.13\IT_Dev\00.PQS_Central_Config\SYS-006_PQS-PL Smart Logisticr-ขนส่ง F\sql_agent"):
    sys.path.append(_p)  # Task Scheduler อาจไม่มีไดรฟ์ O: → ใช้ที่อยู่ NAS แทน
import pqs_secrets  # noqa: E402

API = "https://planetarycomputer.microsoft.com/api"
START = "2024-10-01"          # ย้อนหลังราว 2 ปี (มันอยู่ในดิน 8-12 เดือน)
GRID = 0.1                    # กลุ่มแปลงตามช่อง 0.1° (~11 กม.) ดึงภาพครั้งเดียวต่อช่อง
CLEAR = 0.05                  # ใช้ค่าเฉพาะวันที่เมฆบังแปลงไม่ถึง 5%
GREEN, BARE = 0.40, 0.25      # NDVI: มันโตเต็มที่ ≥ 0.40 · ดินเปล่า ≤ 0.25
MIN_RAI = 1.5                 # แปลงเล็กกว่านี้ ภาพ 10 ม. ไม่พอ
TODAY = dt.date.today()


def log(*a):
    print(dt.datetime.now().strftime("%H:%M:%S"), *a, flush=True)


def connect():
    return pg8000.connect(user="postgres.fpzsvsjunjgtwfpwcbwx", password=pqs_secrets.supabase_sg_password(),
                          host="aws-0-ap-southeast-1.pooler.supabase.com", port=5432, database="postgres",
                          ssl_context=True, timeout=120)


def rings_of(gj):
    if not gj:
        return []
    if gj.get("type") == "Feature":
        gj = gj.get("geometry") or {}
    if gj.get("type") == "FeatureCollection":
        out = []
        for f in gj.get("features", []):
            out += rings_of(f)
        return out
    t, c = gj.get("type"), gj.get("coordinates")
    if t == "Polygon" and c:
        return [c[0]]
    if t == "MultiPolygon" and c:
        return [p[0] for p in c if p]
    return []


def load_plots(con):
    cur = con.cursor()
    cur.execute("""select p.plot_id, p.area_rai, p.geojson from sys011.plots p
                   where p.is_active and p.geojson is not null""")
    plots = {}
    for pid, area, gj in cur.fetchall():
        if isinstance(gj, str):
            gj = json.loads(gj)
        rs = [[(float(x), float(y)) for x, y, *_ in r] for r in rings_of(gj) if len(r) >= 4]
        if rs:
            plots[pid] = {"id": pid, "area": float(area or 0), "rings": rs}
    cur.execute("""select plot_id, cycle_id, plant_type, start_date, harvest_date, status from sys011.cycles
                   where start_date is not null order by plot_id, start_date""")
    for pid, cid, pt, s, h, st in cur.fetchall():
        if pid in plots:
            plots[pid].setdefault("cycles", []).append(dict(id=cid, plant=pt or "", start=s, harvest=h, status=st))
    return plots


def clusters_of(plots):
    cl = collections.defaultdict(list)
    for p in plots.values():
        xs = [x for r in p["rings"] for x, _ in r]; ys = [y for r in p["rings"] for _, y in r]
        cl[f"{math.floor(sum(xs)/len(xs)/GRID)}_{math.floor(sum(ys)/len(ys)/GRID)}"].append(p)
    out = {}
    for k, ps in cl.items():
        xs = [x for p in ps for r in p["rings"] for x, _ in r]; ys = [y for p in ps for r in p["rings"] for _, y in r]
        out[k] = {"key": k, "plots": ps, "bbox": [min(xs) - .002, min(ys) - .002, max(xs) + .002, max(ys) + .002]}
    return out


def masks_for(c):
    B = c["bbox"]
    W = max(8, round((B[2] - B[0]) * 111320 * math.cos(math.radians((B[1] + B[3]) / 2)) / 10))
    H = max(8, round((B[3] - B[1]) * 110574 / 10))
    xs = B[0] + (np.arange(W) + .5) * (B[2] - B[0]) / W
    ys = B[3] - (np.arange(H) + .5) * (B[3] - B[1]) / H
    X, Y = np.meshgrid(xs, ys)
    masks = {}
    for p in c["plots"]:
        m = np.zeros(X.shape, bool)
        for ring in p["rings"]:
            r = np.zeros(X.shape, bool)
            for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
                if y1 == y2:
                    continue
                r ^= ((y1 > Y) != (y2 > Y)) & (X < (x2 - x1) * (Y - y1) / (y2 - y1) + x1)
            m |= r
        if m.sum() == 0:  # แปลงเล็กกว่า 1 พิกเซล: ใช้พิกเซลที่จุดศูนย์กลาง
            cx = sum(x for x, _ in p["rings"][0]) / len(p["rings"][0]); cy = sum(y for _, y in p["rings"][0]) / len(p["rings"][0])
            m[min(H - 1, max(0, int((B[3] - cy) / (B[3] - B[1]) * H))), min(W - 1, max(0, int((cx - B[0]) / (B[2] - B[0]) * W)))] = True
        masks[p["id"]] = m
    return W, H, masks


def search(bbox, since):
    feats, body = [], {"collections": ["sentinel-2-l2a"], "bbox": bbox, "datetime": f"{since}/{TODAY}",
                       "query": {"eo:cloud_cover": {"lt": 70}}, "limit": 500}
    for _ in range(3):
        try:
            r = requests.post(API + "/stac/v1/search", json=body, timeout=120); r.raise_for_status()
            feats = r.json().get("features", []); break
        except Exception as e:
            err = e; time.sleep(5)
    else:
        raise RuntimeError(f"STAC search failed: {err}")
    byd = collections.defaultdict(list)
    for it in feats:
        byd[it["properties"]["datetime"][:10]].append(it)
    return byd


def read_item(item, B, W, H, masks):
    for i in range(3):
        try:
            r = requests.get(f"{API}/data/v1/item/bbox/{B[0]},{B[1]},{B[2]},{B[3]}/{W}x{H}.npy",
                             params={"collection": "sentinel-2-l2a", "item": item["id"], "assets": ["B04", "B08", "SCL"],
                                     "asset_as_band": "true"}, timeout=300)
            r.raise_for_status()
            red, nir, scl, ok = np.load(io.BytesIO(r.content), allow_pickle=False).astype(float)
            nd = (nir - red) / np.maximum(nir + red, 1)
            bad = np.isin(scl, [3, 8, 9, 10])          # เงาเมฆ เมฆ เมฆบาง
            valid = (ok > 0) & (scl > 0)
            out = {}
            for pid, m in masks.items():
                mv = m & valid
                n = int(mv.sum())
                if n == 0:
                    continue
                good = mv & ~bad
                out[pid] = (round(float(nd[good].mean()), 3) if good.sum() else None, round(float(bad[mv].mean()), 2), n)
            av = int(valid.sum())
            return out, (round(float((bad & valid).sum() / av), 2) if av else None)
        except Exception as e:
            err = e; time.sleep(3 * (i + 1))
    log("  fail", item["id"], str(err)[:120]); return None, None


def fetch(con, plots):
    cur = con.cursor()
    cur.execute("select cluster, max(obs_date) from sys011.s2_scene group by 1")
    last = dict(cur.fetchall())
    total = 0
    for k, c in sorted(clusters_of(plots).items()):
        since = str(last[k] + dt.timedelta(days=1)) if k in last else START
        byd = search(c["bbox"], since)
        dates = sorted(d for d in byd if d >= since)
        if not dates:
            continue
        W, H, masks = masks_for(c)
        log(f"cluster {k}: {len(c['plots'])} แปลง {W}x{H}px ภาพใหม่ {len(dates)} วัน")

        def one(d):
            best, acl, iid = {}, None, byd[d][0]["id"]
            for it in byd[d]:                     # วันเดียวกันอาจมีหลายภาพ (ขอบภาพ) เลือกค่าที่ครอบแปลงมากสุด
                out, cl = read_item(it, c["bbox"], W, H, masks)
                if out is None:
                    return d, None, None, None
                for pid, v in out.items():
                    if pid not in best or v[2] > best[pid][2]:
                        best[pid] = (*v, it["id"])
                if cl is not None and (acl is None or cl < acl):
                    acl, iid = cl, it["id"]
            return d, best, acl, iid

        with cf.ThreadPoolExecutor(4) as ex:
            for d, best, acl, iid in ex.map(one, dates):
                if best is None:
                    continue  # ล้มเหลว ไม่บันทึกวันนี้ รอบหน้าดึงใหม่ไม่ได้ถ้าวันหลังกว่าเก็บแล้ว → ดึงซ้ำด้วยการตัด since
                rows = [(pid, d, v[0], v[1], v[3]) for pid, v in best.items()]
                if rows:
                    cur.executemany("""insert into sys011.s2_plot_obs (plot_id, obs_date, ndvi, cloud_frac, item_id)
                        values (%s,%s,%s,%s,%s) on conflict (plot_id, obs_date) do update
                        set ndvi=excluded.ndvi, cloud_frac=excluded.cloud_frac, item_id=excluded.item_id""", rows)
                cur.execute("""insert into sys011.s2_scene (item_id, cluster, obs_date, area_cloud) values (%s,%s,%s,%s)
                    on conflict (cluster, obs_date) do update set item_id=excluded.item_id, area_cloud=excluded.area_cloud,
                    fetched_at=now()""", (iid, k, d, acl))
                con.commit(); total += 1
    return total


def judge(p, pts):
    """pts = [(date, ndvi)] เฉพาะวันที่เมฆน้อย เรียงตามวัน · คืน dict ผลตัดสิน"""
    last = pts[-1] if pts else (None, None)
    state = None
    if last[1] is not None:
        state = "green" if last[1] >= GREEN else "bare" if last[1] <= BARE else "mid"
    base = dict(cycle_id=None, sat_state=state, last_obs_date=last[0], last_ndvi=last[1], bare_near_start=None,
                green_max=None, drop_date=None, n_obs=len(pts))
    cyc = [c for c in p.get("cycles", []) if "มัน" in c["plant"] or "cassava" in c["plant"].lower()]
    if not cyc:
        return dict(base, verdict="skip", reason="ไม่มีรอบปลูกมันที่บันทึกไว้")
    c = cyc[-1]
    base["cycle_id"] = c["id"]
    if p["area"] and p["area"] < MIN_RAI:
        return dict(base, verdict="skip", reason=f"แปลงเล็กกว่า {MIN_RAI} ไร่ ภาพละเอียด 10 เมตรไม่พอ")
    s = c["start"]
    h = c["harvest"] if c["harvest"] and c["harvest"] > s + dt.timedelta(days=60) else s + dt.timedelta(days=300)
    win = lambda a, b: [(d, v) for d, v in pts if a <= d <= b]
    bare = win(s - dt.timedelta(days=45), s + dt.timedelta(days=45))
    gend = min(h, TODAY)
    grow = win(s + dt.timedelta(days=90), gend) if gend > s + dt.timedelta(days=90) else None
    b = (min(v for _, v in bare) <= BARE) if bare else None
    gmax = max(v for _, v in grow) if grow else None
    g = (gmax >= GREEN) if grow else None
    base.update(bare_near_start=b, green_max=gmax)
    # หาวันที่ภาพกลับเป็นดินเปล่าหลังจากเขียวเต็มที่ (คาดว่าขุดแล้ว) นับตั้งแต่วันปลูก
    peak = None
    for d, v in pts:
        if d < s + dt.timedelta(days=60):  # พืชรอบก่อนที่ยังเขียวตอนวันปลูก ไม่นับเป็นยอดของรอบนี้
            continue
        if v >= GREEN:
            peak = d
        elif peak and v <= BARE:
            base["drop_date"] = d; break
    active = (c["status"] or "Active") == "Active"
    if active and base["drop_date"] and state == "bare" and TODAY < h:
        return dict(base, verdict="miss", reason=f"บันทึกว่ายังมีมัน (กำหนดเก็บเกี่ยว {h:%d/%m/%Y}) แต่ภาพเห็นดินเปล่าตั้งแต่ {base['drop_date']:%d/%m/%Y} อาจขุดแล้ว")
    if g is None and b is None:
        return dict(base, verdict="skip", reason="ไม่มีภาพเมฆน้อยช่วงที่ต้องดู")
    if g is None:
        return dict(base, verdict="match", reason="เพิ่งปลูก ภาพช่วงปลูกเป็นดินเปล่า ตรงกัน") if b else \
               dict(base, verdict="partial", reason="เพิ่งปลูก แต่ภาพช่วงวันปลูกยังมีพืชคลุม วันปลูกอาจคลาด")
    if g and b:
        return dict(base, verdict="match", reason="ช่วงปลูกเป็นดินเปล่า แล้วเขียวขึ้นจนโตเต็มที่ ตรงกับที่บันทึก")
    if g and b is None:
        return dict(base, verdict="partial", reason="มีพืชโตในช่วงที่บันทึก แต่ไม่มีภาพเมฆน้อยช่วงวันปลูก")
    if g:
        return dict(base, verdict="partial", reason="มีพืชโตในช่วงที่บันทึก แต่ช่วงวันปลูกยังมีพืชคลุม วันปลูกอาจคลาด")
    if gmax >= 0.33:
        return dict(base, verdict="partial", reason=f"เขียวปานกลาง สูงสุด {gmax:.2f} ต่ำกว่ามันโตเต็มที่ทั่วไป (0.40 ขึ้นไป)")
    if b:
        return dict(base, verdict="miss", reason="ช่วงปลูกเป็นดินเปล่า แต่หลังจากนั้นไม่เขียวถึงระดับมันโต")
    return dict(base, verdict="miss", reason="ทั้งช่วงที่บันทึกไม่เห็นพืชโตเต็มที่")


def judge_all(con, plots):
    cur = con.cursor()
    cur.execute("select plot_id, obs_date, ndvi from sys011.s2_plot_obs where ndvi is not null and cloud_frac < %s order by plot_id, obs_date", (CLEAR,))
    ser = collections.defaultdict(list)
    for pid, d, v in cur.fetchall():
        ser[pid].append((d, float(v)))
    rows, cnt = [], collections.Counter()
    for pid, p in plots.items():
        r = judge(p, ser.get(pid, []))
        cnt[r["verdict"]] += 1
        rows.append((pid, r["cycle_id"], r["verdict"], r["reason"], r["sat_state"], r["last_obs_date"], r["last_ndvi"],
                     r["bare_near_start"], r["green_max"], r["drop_date"], r["n_obs"]))
    cur.executemany("""insert into sys011.s2_plot_verdict (plot_id, cycle_id, verdict, reason, sat_state, last_obs_date, last_ndvi,
            bare_near_start, green_max, drop_date, n_obs, computed_at) values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,now())
        on conflict (plot_id) do update set cycle_id=excluded.cycle_id, verdict=excluded.verdict, reason=excluded.reason,
            sat_state=excluded.sat_state, last_obs_date=excluded.last_obs_date, last_ndvi=excluded.last_ndvi,
            bare_near_start=excluded.bare_near_start, green_max=excluded.green_max, drop_date=excluded.drop_date,
            n_obs=excluded.n_obs, computed_at=now()""", rows)
    # แปลงที่ถูกลบ/ไม่มีขอบแล้ว ไม่ต้องแสดงผล
    cur.execute("delete from sys011.s2_plot_verdict where plot_id <> all(%s)", (list(plots),))
    con.commit()
    return cnt


def job(con, status=None, run=None, msg=None):
    cur = con.cursor()
    if run is None:
        cur.execute("""insert into monitor.job_run (job, host, attempt, triggered_by, started_at, status)
                       values ('SYS011_S2_Sync', %s, 1, 'schedule', now(), 'running') returning run_id""", (socket.gethostname(),))
        r = cur.fetchone()[0]; con.commit(); return r
    cur.execute("""update monitor.job_run set status=%s, ended_at=now(), duration_sec=round(extract(epoch from now()-started_at)::numeric,1),
                   exit_code=%s, error_msg=left(%s,2000) where run_id=%s""", (status, 1 if status == "fail" else 0, msg, run))
    con.commit()


def main():
    con = connect()
    run = None
    try:
        run = job(con)
    except Exception as e:
        log("monitor.job_run ใช้ไม่ได้:", str(e)[:120]); con.rollback()
    try:
        plots = load_plots(con)
        log(f"แปลงที่มีขอบ {len(plots)} แปลง")
        n = 0 if "--judge-only" in sys.argv else fetch(con, plots)
        cnt = judge_all(con, plots)
        msg = f"ภาพใหม่ {n} วัน-กลุ่ม · ผล {dict(cnt)}"
        log(msg)
        if run:
            job(con, "pass", run, msg)
    except Exception as e:
        log("FAIL", repr(e)[:500]); con.rollback()
        if run:
            job(con, "fail", run, repr(e))
        raise


if __name__ == "__main__":
    main()
