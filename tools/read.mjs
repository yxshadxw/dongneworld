// zip이나 글자 파일을 통째로 올리지 않고 흘려 읽는다. 4GB가 넘는 zip도 된다. 원본은 읽기만 한다.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const num = n => Number(n).toLocaleString('en-US');
export const stop = t => { console.error('멈춤: ' + t); process.exit(1); };

/** zip 속 파일 목록. zip이 아니면 null, 덜 받아졌으면 오류. */
export function entries(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size, at = (p, n) => { const b = Buffer.alloc(Math.max(0, Math.min(n, size - p))); fs.readSync(fd, b, 0, b.length, p); return b; };
    const zipped = at(0, 2).toString('latin1') === 'PK', from = Math.max(0, size - 70000), tail = at(from, 70000), e = tail.lastIndexOf('PK\x05\x06', undefined, 'latin1');
    if (e < 0) { if (zipped) throw new Error('덜 받아졌어요'); return null; }
    let n = tail.readUInt16LE(e + 10), len = tail.readUInt32LE(e + 12), pos = tail.readUInt32LE(e + 16);
    const l = tail.lastIndexOf('PK\x06\x07', undefined, 'latin1');
    if (l >= 0 && (pos === 0xffffffff || n === 0xffff || len === 0xffffffff)) { const z = at(Number(tail.readBigUInt64LE(l + 8)), 56); n = Number(z.readBigUInt64LE(32)); len = Number(z.readBigUInt64LE(40)); pos = Number(z.readBigUInt64LE(48)); }
    const dir = at(pos, len), list = [];
    for (let p = 0, i = 0; i < n; i++) {
      const a = dir.readUInt16LE(p + 28), b = dir.readUInt16LE(p + 30), c = dir.readUInt16LE(p + 32), full = dir.readUInt32LE(p + 24);
      let packed = dir.readUInt32LE(p + 20), off = dir.readUInt32LE(p + 42);
      for (let x = p + 46 + a, end = x + b; x + 4 <= end; x += 4 + dir.readUInt16LE(x + 2)) if (dir.readUInt16LE(x) === 1) {
        let y = x + 4; if (full === 0xffffffff) y += 8;
        if (packed === 0xffffffff) { packed = Number(dir.readBigUInt64LE(y)); y += 8; }
        if (off === 0xffffffff) off = Number(dir.readBigUInt64LE(y));
      }
      // 이름은 끝의 .csv, .txt만 보면 되므로 글자표를 가리지 않는다.
      const name = dir.toString('latin1', p + 46, p + 46 + a), h = at(off, 30);
      if (h.length < 30) throw new Error('덜 받아졌어요');
      const start = off + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
      if (start + packed > size) throw new Error('덜 받아졌어요');
      if (packed) list.push({ name, start, packed, method: dir.readUInt16LE(p + 10), crc: dir.readUInt32LE(p + 16) });
      p += 46 + a + b + c;
    }
    return list;
  } finally { fs.closeSync(fd); }
}
/** 파일 하나, 또는 zip 속 하나(e)의 바이트. */
export async function* bytes(file, e) {
  if (!e) { yield* fs.createReadStream(file, { highWaterMark: 1 << 20 }); return; }
  const s = fs.createReadStream(file, { start: e.start, end: e.start + e.packed - 1, highWaterMark: 1 << 20 });
  if (e.method === 0) yield* s;
  else if (e.method === 8) { const z = zlib.createInflateRaw({ chunkSize: 1 << 20 }); s.on('error', x => z.destroy(x)); yield* s.pipe(z); }
  else throw new Error('모르는 압축 방식이에요');
}
/** 줄마다 부른다. 글자표(UTF-8, 한글 완성형)는 첫 덩어리를 보고 안다. */
export async function lines(file, e, each) {
  let rest = Buffer.alloc(0), dec = null, n = 0;
  const pick = b => { if (dec) return; try { new TextDecoder('utf-8', { fatal: true }).decode(b); const d = new TextDecoder(); dec = b => b.length < 4096 ? b.toString('utf8') : d.decode(b); } catch { const d = new TextDecoder('euc-kr'); dec = b => d.decode(b); } };
  for await (const c of bytes(file, e)) {
    const b = rest.length ? Buffer.concat([rest, c]) : c, end = b.lastIndexOf(10);
    if (end < 0) { rest = b; continue; }
    pick(b.subarray(0, end));
    // 줄마다 따로 푼다. 한꺼번에 풀면 줄에서 떼어 둔 이름 하나가 1MB 덩어리 전체를 메모리에 붙들고 있게 된다.
    for (let p = 0; p <= end;) { let q = b.indexOf(10, p); if (q < 0) q = end; const r = q > p && b[q - 1] === 13 ? q - 1 : q; if (r > p) each(dec(b.subarray(p, r)), n++); p = q + 1; }
    rest = Buffer.from(b.subarray(end + 1));
  }
  if (rest.length) { pick(rest); const l = dec(rest).replace(/\r$/, ''); if (l) each(l, n++); }
  return n;
}
/** 줄에서 잘라 낸 글자를 오래 둘 때, 줄 전체를 붙들지 않게 따로 떼어 낸다. */
export const own = t => t.length < 13 ? t : Buffer.from(t).toString();
/** 쉼표로 나뉜 표. 따옴표 안의 쉼표와 줄바꿈도 읽는다. */
export async function csv(file, e, each) {
  let hold = '';
  const cut = l => {
    if (!l.includes('"')) return l.split(',');
    const v = []; let i = 0;
    for (;;) {
      if (l[i] === '"') {
        let t = '', j = i + 1;
        for (;;) { const q = l.indexOf('"', j); if (q < 0) return null; t += l.slice(j, q); if (l[q + 1] === '"') { t += '"'; j = q + 2; } else { i = q + 1; break; } }
        const k = l.indexOf(',', i); v.push(t); if (k < 0) return v; i = k + 1;
      } else { const k = l.indexOf(',', i); if (k < 0) { v.push(l.slice(i)); return v; } v.push(l.slice(i, k)); i = k + 1; }
    }
  };
  let n = 0;
  await lines(file, e, l => {
    const t = hold ? hold + ' ' + l : n ? l : l.replace(/^\ufeff/, ''), c = cut(t);
    // 따옴표가 닫히지 않으면 다음 줄까지 한 줄이다. 너무 길어지면 잘못 적힌 따옴표로 본다.
    if (!c && t.length < 4000) { hold = t; return; }
    hold = ''; each(c || t.replace(/"/g, '').split(','), n++);
  });
  return n;
}

// ------------------------------------------------------------ 우리나라 좌표계 → 경위도
const D = Math.PI / 180;
function tm({ a, f, lon, lat = 38, k = 1, x: fx, y: fy, old }) {
  const e2 = f * (2 - f), ep = e2 / (1 - e2), arc = p => a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p) + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p) - 35 * e2 ** 3 / 3072 * Math.sin(6 * p));
  const m0 = arc(lat * D), e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  return (x, y) => {
    const mu = (m0 + (y - fy) / k) / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256));
    const p = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + 151 * e1 ** 3 / 96 * Math.sin(6 * mu);
    const s = Math.sin(p), c = Math.cos(p), t = Math.tan(p) ** 2, q = ep * c * c, n = a / Math.sqrt(1 - e2 * s * s), r = a * (1 - e2) / (1 - e2 * s * s) ** 1.5, d = (x - fx) / (n * k);
    let la = p - n * Math.tan(p) / r * (d * d / 2 - (5 + 3 * t + 10 * q - 4 * q * q - 9 * ep) * d ** 4 / 24 + (61 + 90 * t + 298 * q + 45 * t * t - 252 * ep - 3 * q * q) * d ** 6 / 720);
    let lo = lon * D + (d - (1 + 2 * t + q) * d ** 3 / 6 + (5 - 2 * q + 28 * t - 3 * q * q + 8 * ep + 24 * t * t) * d ** 5 / 120) / c;
    if (old) {
      // 베셀 타원체에서 WGS84로 (일곱 변수)
      const S = Math.sin(la), C = Math.cos(la), N = a / Math.sqrt(1 - e2 * S * S), X = N * C * Math.cos(lo), Y = N * C * Math.sin(lo), Z = N * (1 - e2) * S;
      const as = D / 3600, rx = 1.16 * as, ry = -2.31 * as, rz = -1.63 * as, m = 1 + 6.43e-6;
      const X2 = -115.8 + m * (X - rz * Y + ry * Z), Y2 = 474.99 + m * (rz * X + Y - rx * Z), Z2 = 674.11 + m * (-ry * X + rx * Y + Z);
      const A = 6378137, F = 1 / 298.257223563, E = F * (2 - F), h = Math.hypot(X2, Y2); lo = Math.atan2(Y2, X2); la = Math.atan2(Z2, h * (1 - E));
      for (let i = 0; i < 4; i++) { const v = A / Math.sqrt(1 - E * Math.sin(la) ** 2); la = Math.atan2(Z2 + E * v * Math.sin(la), h); }
    }
    return [lo / D, la / D];
  };
}
const G = { a: 6378137, f: 1 / 298.257222101 }, O = { a: 6377397.155, f: 1 / 299.1528128, old: true }, M = 10.405 / 3600;
const T = {
  5179: { ...G, lon: 127.5, k: .9996, x: 1e6, y: 2e6 }, 5178: { ...O, lon: 127.5, k: .9996, x: 1e6, y: 2e6 },
  5180: { ...G, lon: 125, x: 2e5, y: 5e5 }, 5181: { ...G, lon: 127, x: 2e5, y: 5e5 }, 5182: { ...G, lon: 127, x: 2e5, y: 55e4 }, 5183: { ...G, lon: 129, x: 2e5, y: 5e5 }, 5184: { ...G, lon: 131, x: 2e5, y: 5e5 },
  5185: { ...G, lon: 125, x: 2e5, y: 6e5 }, 5186: { ...G, lon: 127, x: 2e5, y: 6e5 }, 5187: { ...G, lon: 129, x: 2e5, y: 6e5 }, 5188: { ...G, lon: 131, x: 2e5, y: 6e5 },
  2096: { ...O, lon: 129, x: 2e5, y: 5e5 }, 2097: { ...O, lon: 127, x: 2e5, y: 5e5 }, 2098: { ...O, lon: 125, x: 2e5, y: 5e5 },
  5173: { ...O, lon: 125 + M, x: 2e5, y: 5e5 }, 5174: { ...O, lon: 127 + M, x: 2e5, y: 5e5 }, 5175: { ...O, lon: 127 + M, x: 2e5, y: 55e4 }, 5176: { ...O, lon: 129 + M, x: 2e5, y: 5e5 }, 5177: { ...O, lon: 131 + M, x: 2e5, y: 5e5 },
};
const made = {};
export const korea = ([x, y]) => x > 124 && x < 132 && y > 33 && y < 39;
/** 좌표계 번호와 두 수에서 경위도. 가로세로가 뒤바뀐 것도 살린다. ok가 아니라는 자리면 null. */
export function place(epsg, x, y, ok = korea) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !x || !y) return null;
  if (Math.abs(x) < 200 && Math.abs(y) < 200) return [[x, y], [y, x]].find(ok) || null;
  if (!T[epsg]) return null;
  const f = made[epsg] ||= tm(T[epsg]);
  return [f(x, y), f(y, x)].find(ok) || null;
}
/** 만든 조각들을 새 폴더에 쓴 뒤에만 앞의 것과 바꾼다. */
export function swap(tmp, out) {
  if (fs.existsSync(out)) { if (!fs.readdirSync(out).every(f => f === 'index.json' || /^-?\d+_-?\d+\.bin$/.test(f))) stop(`${out}에 모르는 파일이 있어 바꾸지 않았어요. 새것은 ${tmp}에 있어요.`); fs.rmSync(out, { recursive: true }); }
  fs.renameSync(tmp, out);
}
/** 사이트 전체 크기(MB). GitHub Pages는 1GB까지다. */
// PC에만 두는 큰 폴더(이름이 big으로 끝남)는 사이트에 올라가지 않으니 세지 않는다.
export function weigh(root) {
  let n = 0; for (const f of fs.readdirSync(root, { withFileTypes: true })) { if (f.name === '.git' || f.name === 'node_modules' || /^[a-z]+big$/.test(f.name)) continue; const p = path.join(root, f.name); if (f.isDirectory()) for (const g of fs.readdirSync(p)) n += fs.statSync(path.join(p, g)).size; else n += fs.statSync(p).size; }
  return n / 1e6;
}
