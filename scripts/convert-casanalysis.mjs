/**
 * Convert Shapefiles in `casanalysis/` (WGS_1984_UTM_Zone_47N)
 * into per-date, per-province GeoJSON files + a lightweight `summary.json`
 * in `public/casanalysis/`.
 *
 * Usage: node scripts/convert-casanalysis.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const IN_DIR = path.join(ROOT, 'casanalysis');
const OUT_DIR = path.join(ROOT, 'public', 'casanalysis');

// Douglas-Peucker simplification tolerance in UTM meters (data is 40m grid)
const SIMPLIFY_TOL_M = 40;

const TH_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const TH_MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

function formatThaiDate(yyyymmdd) {
  const y = Number(yyyymmdd.slice(0, 4)) + 543;
  const m = Number(yyyymmdd.slice(4, 6));
  const d = Number(yyyymmdd.slice(6, 8));
  return {
    label: `${d} ${TH_MONTHS_SHORT[m - 1]} ${String(y).slice(-2)}`,
    fullLabel: `${d} ${TH_MONTHS_FULL[m - 1]} ${y}`,
  };
}

// WGS 84 / UTM Zone 47N (EPSG:32647) -> WGS84 [lng, lat]
const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = WGS84_F * (2 - WGS84_F);
const WGS84_EP2 = WGS84_E2 / (1 - WGS84_E2);
const UTM_K0 = 0.9996;
const UTM_FE = 500000.0;
const UTM_LON0 = (99.0 * Math.PI) / 180.0;
const E1 = (1 - Math.sqrt(1 - WGS84_E2)) / (1 + Math.sqrt(1 - WGS84_E2));

function utm47nToWgs84(easting, northing) {
  const x = easting - UTM_FE;
  const y = northing;
  const M = y / UTM_K0;
  const mu = M / (WGS84_A * (1 - WGS84_E2 / 4 - (3 * WGS84_E2 ** 2) / 64 - (5 * WGS84_E2 ** 3) / 256));

  const phi1 =
    mu +
    ((3 * E1) / 2 - (27 * E1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * E1 ** 2) / 16 - (55 * E1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * E1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * E1 ** 4) / 512) * Math.sin(8 * mu);

  const sinP = Math.sin(phi1);
  const cosP = Math.cos(phi1);
  const tanP = Math.tan(phi1);
  const N1 = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinP * sinP);
  const T1 = tanP * tanP;
  const C1 = WGS84_EP2 * cosP * cosP;
  const R1 = (WGS84_A * (1 - WGS84_E2)) / Math.pow(1 - WGS84_E2 * sinP * sinP, 1.5);
  const D = x / (N1 * UTM_K0);

  const latRad =
    phi1 -
    ((N1 * tanP) / R1) *
      ((D * D) / 2 -
        ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * WGS84_EP2) * D ** 4) / 24 +
        ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * WGS84_EP2 - 3 * C1 * C1) * D ** 6) / 720);

  const lonRad =
    UTM_LON0 +
    (D -
      ((1 + 2 * T1 + C1) * D ** 3) / 6 +
      ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * WGS84_EP2 + 24 * T1 * T1) * D ** 5) / 120) /
      cosP;

  const lng = Math.round(((lonRad * 180) / Math.PI) * 1e5) / 1e5;
  const lat = Math.round(((latRad * 180) / Math.PI) * 1e5) / 1e5;
  return [lng, lat];
}

// Douglas-Peucker in 2D (UTM meters)
function perpDistSq(p, a, b) {
  let dx = b[0] - a[0];
  let dy = b[1] - a[1];
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      a = b;
    } else if (t > 0) {
      dx = a[0] + dx * t;
      dy = a[1] + dy * t;
      return (p[0] - dx) ** 2 + (p[1] - dy) ** 2;
    }
  }
  return (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2;
}

function simplifyDP(pts, tolSq) {
  const n = pts.length;
  if (n <= 4) return pts;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length > 0) {
    const [s, e] = stack.pop();
    let maxD = 0;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = perpDistSq(pts[i], pts[s], pts[e]);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > tolSq && idx !== -1) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

function ringSignedArea(ring) {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return area / 2;
}

function parseDbfSchema(fd) {
  const dh = Buffer.alloc(32);
  fs.readSync(fd, dh, 0, 32, 0);
  const numRec = dh.readUInt32LE(4);
  const hdrLen = dh.readUInt16LE(8);
  const recLen = dh.readUInt16LE(10);
  const fbuf = Buffer.alloc(hdrLen - 32);
  fs.readSync(fd, fbuf, 0, hdrLen - 32, 32);

  const fields = [];
  let offset = 1; // skip deletion flag
  for (let p = 0; p < fbuf.length; p += 32) {
    if (fbuf[p] === 0x0d) break;
    const name = fbuf.slice(p, p + 11).toString('ascii').replace(/\0/g, '');
    const len = fbuf[p + 16];
    fields.push({ name, offset, len });
    offset += len;
  }
  return { numRec, hdrLen, recLen, fields };
}

const KEEP_FIELDS = new Set([
  'p_code', 'p_name', 'a_name', 't_name',
  'rai', 'product', 'yield',
  'start_date', 'start_name', 'harv_date', 'harv_name', 'age', 'legend',
]);

function readDbfRow(buf, fields) {
  const row = {};
  for (const f of fields) {
    if (!KEEP_FIELDS.has(f.name)) continue;
    row[f.name] = buf.slice(f.offset, f.offset + f.len).toString('utf8').trim();
  }
  return row;
}

function processSnapshot(folderName) {
  const dateId = folderName.slice(0, 8);
  const base = path.join(IN_DIR, folderName, folderName);
  const shpPath = `${base}.shp`;
  const dbfPath = `${base}.dbf`;

  if (!fs.existsSync(shpPath) || !fs.existsSync(dbfPath)) {
    console.warn(`Skipping ${folderName}: missing .shp or .dbf`);
    return null;
  }

  console.log(`Processing ${folderName}...`);
  const shpBuf = fs.readFileSync(shpPath);
  const dbfFd = fs.openSync(dbfPath, 'r');
  const { numRec, hdrLen, recLen, fields } = parseDbfSchema(dbfFd);
  const dbfFields = fields.filter((f) => KEEP_FIELDS.has(f.name));
  const rowBuf = Buffer.alloc(recLen);

  const tolSq = SIMPLIFY_TOL_M * SIMPLIFY_TOL_M;
  const byProvince = new Map(); // p_code -> { code, name, features: [], rai, yield, latSum, lngSum, ptCount, amphoes: Map }

  let pos = 100;
  let recIdx = 0;

  while (pos < shpBuf.length && recIdx < numRec) {
    const contentLen = shpBuf.readInt32BE(pos + 4) * 2;
    const cStart = pos + 8;
    const shpType = shpBuf.readInt32LE(cStart);

    fs.readSync(dbfFd, rowBuf, 0, recLen, hdrLen + recIdx * recLen);
    const row = readDbfRow(rowBuf, dbfFields);
    const pCode = row.p_code || '00';
    const pName = row.p_name || 'ไม่ทราบจังหวัด';

    if (shpType === 5) {
      const numParts = shpBuf.readInt32LE(cStart + 36);
      const numPts = shpBuf.readInt32LE(cStart + 40);
      const partsOffset = cStart + 44;
      const ptsOffset = partsOffset + numParts * 4;

      const partStarts = new Array(numParts);
      for (let i = 0; i < numParts; i++) {
        partStarts[i] = shpBuf.readInt32LE(partsOffset + i * 4);
      }

      const polygons = []; // array of polygon [outerRing, ...holes]
      let curPoly = null;
      let sumLat = 0;
      let sumLng = 0;
      let cnt = 0;

      for (let i = 0; i < numParts; i++) {
        const start = partStarts[i];
        const end = i + 1 < numParts ? partStarts[i + 1] : numPts;
        const rawPts = [];
        for (let k = start; k < end; k++) {
          const off = ptsOffset + k * 16;
          rawPts.push([shpBuf.readDoubleLE(off), shpBuf.readDoubleLE(off + 8)]);
        }

        const simp = simplifyDP(rawPts, tolSq);
        if (simp.length < 4) continue;
        // Ensure closed ring
        const first = simp[0];
        const last = simp[simp.length - 1];
        if (first[0] !== last[0] || first[1] !== last[1]) {
          simp.push([first[0], first[1]]);
        }

        const area = ringSignedArea(simp);
        if (Math.abs(area) < 400) continue; // skip tiny < 400 m2 artifact

        const wgsRing = simp.map(([x, y]) => {
          const ll = utm47nToWgs84(x, y);
          sumLng += ll[0];
          sumLat += ll[1];
          cnt++;
          return ll;
        });

        // In Shapefile: clockwise (negative signed area in standard XY) = outer ring, CCW (positive) = hole
        if (area < 0 || !curPoly) {
          curPoly = [wgsRing];
          polygons.push(curPoly);
        } else {
          curPoly.push(wgsRing);
        }
      }

      if (polygons.length > 0) {
        let prov = byProvince.get(pCode);
        if (!prov) {
          prov = {
            code: pCode,
            name: pName,
            features: [],
            rai: 0,
            yield: 0,
            latSum: 0,
            lngSum: 0,
            ptCount: 0,
            amphoes: new Map(),
          };
          byProvince.set(pCode, prov);
        }

        const rai = parseFloat(row.rai) || 0;
        const yld = parseFloat(row.yield) || 0;
        const prod = parseFloat(row.product) || 0;
        prov.rai += rai;
        prov.yield += yld;
        prov.latSum += sumLat;
        prov.lngSum += sumLng;
        prov.ptCount += cnt;

        const aName = row.a_name || '-';
        const amp = prov.amphoes.get(aName) || { rai: 0, features: 0 };
        amp.rai += rai;
        amp.features += 1;
        prov.amphoes.set(aName, amp);

        prov.features.push({
          type: 'Feature',
          properties: {
            a: aName,
            t: row.t_name || '-',
            r: Math.round(rai * 100) / 100,
            y: Math.round(yld * 100) / 100,
            p: Math.round(prod * 100) / 100,
            sd: row.start_date || '',
            sn: row.start_name || '',
            hd: row.harv_date || '',
            hn: row.harv_name || '',
            age: Number(row.age) || 0,
            lg: Number(row.legend) || 0,
          },
          geometry:
            polygons.length === 1
              ? { type: 'Polygon', coordinates: polygons[0] }
              : { type: 'MultiPolygon', coordinates: polygons },
        });
      }
    }

    pos += 8 + contentLen;
    recIdx++;
  }

  fs.closeSync(dbfFd);

  // Write per-province GeoJSON files
  const dateOutDir = path.join(OUT_DIR, dateId);
  fs.mkdirSync(dateOutDir, { recursive: true });

  let totalRai = 0;
  let totalFeatures = 0;
  let totalBytes = 0;

  for (const [pCode, prov] of byProvince) {
    totalRai += prov.rai;
    totalFeatures += prov.features.length;
    const fc = {
      type: 'FeatureCollection',
      features: prov.features,
    };
    const jsonStr = JSON.stringify(fc);
    totalBytes += jsonStr.length;
    fs.writeFileSync(path.join(dateOutDir, `${pCode}.geojson`), jsonStr, 'utf8');
  }

  console.log(
    `  -> ${dateId}: ${byProvince.size} provinces, ${totalFeatures} features, ${Math.round(totalRai).toLocaleString()} rai, ${(totalBytes / 1024 / 1024).toFixed(2)} MB GeoJSON`
  );

  return {
    dateId,
    totalRai: Math.round(totalRai * 100) / 100,
    totalFeatures,
    totalProvinces: byProvince.size,
    byProvince,
  };
}

function main() {
  if (!fs.existsSync(IN_DIR)) {
    console.error('casanalysis folder not found!');
    process.exit(1);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const folders = fs
    .readdirSync(IN_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^\d{8}_/.test(d.name))
    .map((d) => d.name)
    .sort();

  const dates = [];
  const provinceMap = new Map(); // pCode -> { code, name, latSum, lngSum, ptCount, byDate: {} }

  for (const folder of folders) {
    const res = processSnapshot(folder);
    if (!res) continue;

    const { label, fullLabel } = formatThaiDate(res.dateId);
    dates.push({
      id: res.dateId,
      label,
      fullLabel,
      totalRai: res.totalRai,
      totalFeatures: res.totalFeatures,
      totalProvinces: res.totalProvinces,
    });

    for (const [pCode, prov] of res.byProvince) {
      let entry = provinceMap.get(pCode);
      if (!entry) {
        entry = {
          code: pCode,
          name: prov.name,
          latSum: 0,
          lngSum: 0,
          ptCount: 0,
          byDate: {},
        };
        provinceMap.set(pCode, entry);
      }
      entry.latSum += prov.latSum;
      entry.lngSum += prov.lngSum;
      entry.ptCount += prov.ptCount;

      const amphoes = {};
      for (const [aName, aVal] of [...prov.amphoes.entries()].sort((a, b) => b[1].rai - a[1].rai)) {
        amphoes[aName] = {
          rai: Math.round(aVal.rai * 100) / 100,
          features: aVal.features,
        };
      }

      entry.byDate[res.dateId] = {
        rai: Math.round(prov.rai * 100) / 100,
        yield: Math.round(prov.yield * 100) / 100,
        features: prov.features.length,
        amphoes,
      };
    }
  }

  const provinces = [...provinceMap.values()]
    .map((p) => ({
      code: p.code,
      name: p.name,
      center:
        p.ptCount > 0
          ? [Math.round((p.latSum / p.ptCount) * 1e4) / 1e4, Math.round((p.lngSum / p.ptCount) * 1e4) / 1e4]
          : [15.5, 102.5],
      byDate: p.byDate,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'th'));

  const summary = { dates, provinces };
  const summaryPath = path.join(OUT_DIR, 'summary.json');
  fs.writeFileSync(summaryPath, JSON.stringify(summary), 'utf8');
  console.log(`\nWrote ${summaryPath} (${(fs.statSync(summaryPath).size / 1024).toFixed(1)} KB)`);
}

main();
