#!/usr/bin/env node
// 브이월드 연속지적도형정보(국토교통부, 출처표시 CC BY) 16개를 이 PC에만 두는 작은 조각(lotbig/)으로 바꾼다.
//   node tools/lots.mjs check [폴더 …]   16개가 다 있고 온전한지 본다. 아무것도 바꾸지 않는다.
//   node tools/lots.mjs make  [폴더 …]   조각으로 바꾼다. 받은 zip은 풀지 않고 읽기만 한다.
// 폴더를 안 적으면 다운로드 폴더를 본다. 여러 폴더에 나뉘어 있으면 다 적는다.
// Node 20 이상이면 되고 설치할 것은 없다. lotbig/은 git이 건너뛰므로 GitHub에 올라가지 않는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { entries, bytes, num, stop, place } from './read.mjs';

const me = fileURLToPath(import.meta.url), root = path.resolve(path.dirname(me), '..');
const work = process.env.DONGNE_WORK || path.join(root, '..', 'dongneworld-작업');
const gb = n => (n / 1e9).toFixed(1) + 'GB', mb = n => (n / 1e6).toFixed(0) + 'MB';
// 시·도 번호와 이름. 옛 번호로 온 것도 같은 곳으로 본다.
const WANT = { 11: '서울', 12: '전남광주', 26: '부산', 27: '대구', 28: '인천', 30: '대전', 31: '울산', 36: '세종', 41: '경기', 43: '충북', 44: '충남', 47: '경북', 48: '경남', 50: '제주', 51: '강원', 52: '전북' };
const KINDS = '전답과목임광염대장학차주창도철제천구유양수공체원종사묘잡';
const CELL = 0.05, UNIT = 2e-6;

// ---------------------------------------------------------------- 파일 찾기와 검사
function find(dirs) {
  const got = {}, odd = [];
  for (const d of dirs) for (const f of fs.existsSync(d) ? fs.readdirSync(d) : []) {
    const m = /^AL_D002_(\d\d)_(\d{8}).*\.zip$/i.exec(f); if (!m) { if (/^AL_D002_.*\.(crdownload|part|tmp|kdownload)$/i.test(f)) odd.push(f); continue; }
    const p = path.join(d, f), size = fs.statSync(p).size, q = { p, f, size, date: m[2] };
    (got[m[1]] ||= []).push(q);
  }
  for (const v of Object.values(got)) v.sort((a, b) => b.date.localeCompare(a.date) || b.size - a.size);
  return { got, odd };
}
const table = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; });
const crc = zlib.crc32 || ((b, c = 0) => { c = ~c; for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; });
/** 속까지 다 풀어 보며 검사 값을 맞춰 본다. 문제가 있으면 까닭을 돌려준다. */
async function whole(p) {
  try {
    const l = entries(p); if (!l) return 'zip이 아니에요';
    for (const k of ['shp', 'dbf', 'prj']) if (!l.some(e => e.name.toLowerCase().endsWith('.' + k))) return `안에 .${k}가 없어요`;
    for (const e of l) { let c = 0; for await (const b of bytes(p, e)) c = crc(b, c); if (c !== e.crc) return '속이 상했어요'; }
    return '';
  } catch (e) { return e.message; }
}

// ---------------------------------------------------------------- 바꾸기 (일꾼 하나가 시·도 하나)
class Feed {
  constructor(it) { this.it = it[Symbol.asyncIterator](); this.b = Buffer.alloc(0); this.p = 0; }
  has(n) { return this.b.length - this.p >= n; }
  async need(n) {
    const l = [this.b.subarray(this.p)]; let m = l[0].length;
    while (m < n) { const { done, value } = await this.it.next(); if (done) break; l.push(value); m += value.length; }
    this.b = l.length > 1 ? Buffer.concat(l) : l[0]; this.p = 0; return m >= n;
  }
}
class Out {
  constructor() { this.b = Buffer.allocUnsafe(4096); this.n = 0; }
  room(n) { if (this.n + n > this.b.length) { const b = Buffer.allocUnsafe(Math.max(this.b.length * 2, this.n + n)); this.b.copy(b, 0, 0, this.n); this.b = b; } }
  u(v) { this.room(6); while (v > 127) { this.b[this.n++] = v & 127 | 128; v = Math.floor(v / 128); } this.b[this.n++] = v; }
  z(v) { this.u(v < 0 ? -v * 2 - 1 : v * 2); }
  s(t) { const b = Buffer.from(t); this.u(b.length); this.room(b.length); b.copy(this.b, this.n); this.n += b.length; }
  get all() { return this.b.subarray(0, this.n); }
}
const epsgOf = prj => {
  const lon = +(/central_meridian"?\s*,\s*([\d.]+)/i.exec(prj)?.[1] ?? NaN), n = +(/false_northing"?\s*,\s*([\d.]+)/i.exec(prj)?.[1] ?? NaN), k = +(/scale_factor"?\s*,\s*([\d.]+)/i.exec(prj)?.[1] ?? NaN);
  if (/bessel/i.test(prj)) return null;
  if (/^\s*GEOGCS/i.test(prj)) return 4326;
  if (Math.abs(lon - 127.5) < 1e-6 && n === 2e6 && k < 1) return 5179;
  return n === 6e5 ? { 125: 5185, 127: 5186, 129: 5187, 131: 5188 }[lon] : n === 5e5 ? { 125: 5180, 127: 5181, 129: 5183, 131: 5184 }[lon] : null;
};
/** 500m 칸마다 한 번만 정확히 풀고, 그 안에서는 곧은 식으로 옮긴다(어긋남 5cm 아래). */
function mover(epsg) {
  if (epsg === 4326) return (x, y, o) => { o[0] = x; o[1] = y; };
  const memo = new Map(), S = 500; let lk = null, l = null;
  return (x, y, o) => {
    const i = Math.floor(x / S), j = Math.floor(y / S), k = i * 1e5 + j;
    if (k !== lk) {
      l = memo.get(k);
      if (l === undefined) { const X = i * S, Y = j * S, f = (a, b) => place(epsg, a, b, () => true), a = f(X, Y), b = f(X + S, Y), c = f(X, Y + S), d = f(X + S, Y + S); l = a && b && c && d ? [X, Y, a[0], a[1], (b[0] - a[0]) / S, (c[0] - a[0]) / S, (d[0] - b[0] - c[0] + a[0]) / S / S, (b[1] - a[1]) / S, (c[1] - a[1]) / S, (d[1] - b[1] - c[1] + a[1]) / S / S] : null; memo.set(k, l); }
      lk = k;
    }
    if (!l) { o[0] = o[1] = NaN; return; }
    const u = x - l[0], v = y - l[1]; o[0] = l[2] + l[4] * u + l[5] * v + l[6] * u * v; o[1] = l[3] + l[7] * u + l[8] * v + l[9] * u * v;
  };
}
/** 곧은 변 위의 점을 덜어 낸다. 고리는 처음과 끝이 같다. */
function thin(X, Y, n, tol, keep) {
  keep.fill(0, 0, n); keep[0] = keep[n - 1] = 1;
  // 닫힌 고리는 가장 먼 점에서 한 번 가른다.
  let far = 0, fd = -1; for (let i = 1; i < n - 1; i++) { const d = (X[i] - X[0]) ** 2 + (Y[i] - Y[0]) ** 2; if (d > fd) { fd = d; far = i; } }
  keep[far] = 1; const st = [0, far, far, n - 1];
  while (st.length) {
    const b = st.pop(), a = st.pop(); if (b - a < 2) continue;
    const dx = X[b] - X[a], dy = Y[b] - Y[a], q = dx * dx + dy * dy || 1e-12; let m = tol * tol, at = -1;
    for (let i = a + 1; i < b; i++) { const t = Math.max(0, Math.min(1, ((X[i] - X[a]) * dx + (Y[i] - Y[a]) * dy) / q)), d = (X[i] - X[a] - t * dx) ** 2 + (Y[i] - Y[a] - t * dy) ** 2; if (d > m) { m = d; at = i; } }
    if (at > 0) { keep[at] = 1; st.push(a, at, at, b); }
  }
}
async function convert({ file, code, tmp }) {
  const l = entries(file), tiles = new Map(), info = { n: 0, bare: 0, lost: 0, kinds: {} };
  const xy = [0, 0]; let X = new Float64Array(4096), Y = new Float64Array(4096), keep = new Uint8Array(4096);
  for (const shp of l.filter(e => /\.shp$/i.test(e.name))) {
    const mate = x => l.find(e => e.name.toLowerCase() === shp.name.toLowerCase().replace(/shp$/, x)), dbf = mate('dbf'), prj = mate('prj'), cpg = mate('cpg');
    if (!dbf || !prj) throw new Error('.dbf나 .prj가 없어요');
    const text = async e => { const b = []; for await (const c of bytes(file, e)) b.push(c); return Buffer.concat(b).toString('latin1'); };
    const epsg = epsgOf(await text(prj)); if (!epsg) throw new Error('모르는 좌표계예요');
    const move = mover(epsg), a = new Feed(bytes(file, dbf)), g = new Feed(bytes(file, shp));
    await a.need(32); const rows = a.b.readUInt32LE(4), hl = a.b.readUInt16LE(8), rl = a.b.readUInt16LE(10); await a.need(hl);
    const cols = []; for (let p = 32, at = 1; a.b[p] !== 13 && p + 32 <= hl; p += 32) { const n = a.b[p + 16]; cols.push({ name: a.b.toString('latin1', p, p + 11).replace(/\0.*/, ''), at, n }); at += n; }
    a.p = hl;
    // 앞의 몇천 줄을 보고 글자표와 어느 칸이 무엇인지 안다.
    const look = Math.min(rows, 4000); await a.need(look * rl);
    let enc = cpg ? (/utf-?8|65001/i.test(await text(cpg)) ? 'utf-8' : 'euc-kr') : null;
    if (!enc) { try { new TextDecoder('utf-8', { fatal: true }).decode(a.b.subarray(a.p, a.p + look * rl)); enc = 'utf-8'; } catch { enc = 'euc-kr'; } }
    const dec = new TextDecoder(enc), cell = (c, at) => dec.decode(a.b.subarray(at + c.at, at + c.at + c.n)).replace(/\0/g, '').trim();
    const rate = f => c => { let n = 0; for (let i = 0; i < look; i++) if (f(cell(c, a.p + i * rl))) n++; return n / Math.max(1, look); };
    const best = f => { const r = cols.map(rate(f)), i = r.indexOf(Math.max(...r)); return r[i] > .9 ? cols[i] : null; };
    const pnu = best(t => /^\d{19}$/.test(t)), kind = best(t => /\d/.test(t) && KINDS.includes(t.at(-1))), town = best(t => /^[가-힣].*[동리가로읍면]$/.test(t));
    if (rows && (!pnu || !kind)) throw new Error(`필지 번호나 지목 칸을 못 찾았어요 (칸: ${cols.map((c, i) => `${c.name}=${cell(c, a.p)}`).join(', ')})`);
    await g.need(100); if (g.b.readInt32BE(0) !== 9994) throw new Error('모양 파일이 아니에요'); g.p = 100;
    for (let r = 0; r < rows; r++) {
      if (!a.has(rl) && !await a.need(rl)) throw new Error('속성이 끊겼어요');
      if (!g.has(8) && !await g.need(8)) throw new Error('모양이 끊겼어요');
      const len = g.b.readInt32BE(g.p + 4) * 2; if (!g.has(8 + len) && !await g.need(8 + len)) throw new Error('모양이 끊겼어요');
      const at = a.p, sp = g.p + 8; a.p += rl; g.p += 8 + len;
      if (a.b[at] === 42) continue;
      const type = g.b.readInt32LE(sp); if (type !== 5 && type !== 15 && type !== 25) { info.bare++; continue; }
      const id = a.b.toString('latin1', at + pnu.at, at + pnu.at + 19), mark = cell(kind, at).at(-1), k = KINDS.indexOf(mark);
      if (k < 0 || !/^\d{19}$/.test(id)) { info.lost++; continue; }
      const parts = g.b.readInt32LE(sp + 36), pts = g.b.readInt32LE(sp + 40), base = sp + 44 + parts * 4, rings = [];
      let w = 999, s = 999, e = -999, n = -999;
      for (let q = 0; q < parts; q++) {
        const from = g.b.readInt32LE(sp + 44 + q * 4), to = q + 1 < parts ? g.b.readInt32LE(sp + 48 + q * 4) : pts, c = to - from; if (c < 4) continue;
        if (c > X.length) { X = new Float64Array(c * 2); Y = new Float64Array(c * 2); keep = new Uint8Array(c * 2); }
        for (let i = 0; i < c; i++) { X[i] = g.b.readDoubleLE(base + (from + i) * 16); Y[i] = g.b.readDoubleLE(base + (from + i) * 16 + 8); }
        thin(X, Y, c, k === 4 ? 1 : .25, keep);
        const o = []; let lx = NaN, ly = NaN;
        for (let i = 0; i < c - 1; i++) if (keep[i]) { move(X[i], Y[i], xy); const x = Math.round(xy[0] / UNIT), y = Math.round(xy[1] / UNIT); if (x === lx && y === ly) continue; o.push(lx = x, ly = y); if (xy[0] < w) w = xy[0]; if (xy[0] > e) e = xy[0]; if (xy[1] < s) s = xy[1]; if (xy[1] > n) n = xy[1]; }
        if (o.length >= 6) rings.push(o);
      }
      if (!rings.length || !(w > 123 && e < 133 && s > 32 && n < 40)) { info.lost++; continue; }
      info.n++; info.kinds[mark] = (info.kinds[mark] || 0) + 1;
      const tc = id.slice(0, 10), hill = id[10] === '2' ? 1 : 0, bon = +id.slice(11, 15), bu = +id.slice(15);
      for (let i = Math.floor(w / CELL); i <= Math.floor(e / CELL); i++) for (let j = Math.floor(s / CELL); j <= Math.floor(n / CELL); j++) {
        const key = i + '_' + j; let t = tiles.get(key); if (!t) tiles.set(key, t = { towns: new Map(), n: 0, o: new Out() });
        let q = t.towns.get(tc); if (!q) t.towns.set(tc, q = [t.towns.size, town ? cell(town, at) : '']);
        const o = t.o, x0 = Math.round(i * CELL / UNIT), y0 = Math.round(j * CELL / UNIT); t.n++;
        o.u(k); o.u(q[0]); o.u(bon * 2 + hill); o.u(bu); o.u(rings.length);
        for (const g of rings) { o.u(g.length / 2); let px = x0, py = y0; for (let i = 0; i < g.length; i += 2) { o.z(g[i] - px); o.z(g[i + 1] - py); px = g[i]; py = g[i + 1]; } }
      }
      if (info.n % 200000 === 0) parentPort?.postMessage({ code, n: info.n, rows });
    }
  }
  // 시·도 묶음: 조각마다 [동 이름표, 필지들]
  const list = [], out = path.join(tmp, code + '.pack'), fd = fs.openSync(out, 'w'); let at = 0;
  for (const [k, t] of tiles) {
    const h = new Out(); h.u(t.towns.size); for (const [c, q] of t.towns) { h.s(c); h.s(q[1]); } h.u(t.n);
    const len = h.n + t.o.n; fs.writeSync(fd, h.all); fs.writeSync(fd, t.o.all); list.push([k, at, len]); at += len;
  }
  fs.closeSync(fd); fs.writeFileSync(path.join(tmp, code + '.json'), JSON.stringify({ list, info }));
  return info;
}

// ---------------------------------------------------------------- 차례
async function main() {
  const [cmd, ...given] = process.argv.slice(2);
  if (cmd !== 'check' && cmd !== 'make') stop('check, make 가운데 하나를 적어 주세요.');
  const dirs = given.length ? given : [path.join(os.homedir(), 'Downloads')];
  for (const d of dirs) if (!fs.existsSync(d)) console.log(`(폴더가 없어요: ${d})`);
  const { got, odd } = find(dirs), codes = Object.keys(WANT), miss = codes.filter(c => !got[c]), some = process.env.DONGNE_SOME === '1';
  if (odd.length) stop(`아직 받는 중인 파일이 있어요: ${odd.join(', ')}`);
  console.log(`연속지적도형정보 ${codes.length - miss.length}/${codes.length}개를 찾았어요.`);
  let bad = 0, sum = 0; const use = [];
  for (const c of codes.filter(c => got[c])) {
    // 여러 번 받았으면 온전한 것 가운데 가장 새것을 쓴다.
    let ok = null, why = '';
    for (const q of got[c]) { why = await whole(q.p); if (!why) { ok = q; break; } }
    if (ok) { use.push({ code: c, file: ok.p, date: ok.date }); sum += ok.size; console.log(`  ${WANT[c]}: 온전해요. ${ok.f} ${mb(ok.size)}, 기준일 ${ok.date}${got[c].length > 1 ? ` (같은 것 ${got[c].length}개 있음)` : ''}`); }
    else { bad++; console.log(`  ${WANT[c]}: ${why}. ${got[c][0].f} ${mb(got[c][0].size)}. 다시 받아야 해요.`); }
  }
  if (miss.length) console.log(`없는 곳: ${miss.map(c => WANT[c]).join(', ')}`);
  const days = [...new Set(use.map(u => u.date))]; if (days.length > 1) console.log(`기준일이 섞여 있어요: ${days.join(', ')}`);
  const f = fs.statfsSync(root), free = f.bavail * f.bsize, want = Math.max(4e9, sum * .8);
  console.log(`합계 ${use.length}개 ${gb(sum)}. 바꾸는 데 빈자리 ${gb(want)}쯤 필요하고, 지금 ${gb(free)} 남아 있어요.`);
  if (cmd === 'check') { if (bad || miss.length) process.exitCode = 1; else console.log('다 온전해요. make로 바꾸면 돼요.'); return; }
  if ((bad || miss.length) && !some) stop('빠지거나 상한 파일이 있어 바꾸지 않았어요. 앞의 조각은 그대로예요.');
  if (free < want) stop('디스크에 빈자리가 모자라요.');
  const began = Date.now(), tmp = path.join(work, '필지'); fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  const todo = [...use].sort((a, b) => fs.statSync(b.file).size - fs.statSync(a.file).size), all = {}; let n = 0, lost = 0;
  const hands = Math.max(1, Math.min(4, os.cpus().length - 1, Math.floor(os.freemem() / 2e9)));
  console.log(`바꾸는 중 (한 번에 ${hands}곳씩)`);
  await Promise.all(Array.from({ length: hands }, async () => { for (let u; (u = todo.shift());) {
    const i = await new Promise((ok, no) => { const w = new Worker(me, { workerData: { ...u, tmp }, resourceLimits: { maxOldGenerationSizeMb: 4096 } }); w.on('message', m => { if (m.done) ok(m.done); else if (m.bad) no(new Error(`${WANT[u.code]}: ${m.bad}`)); }); w.on('error', no); w.on('exit', c => c && no(new Error(`${WANT[u.code]}: 일꾼이 멈췄어요`))); }).catch(e => stop(e.message + '. 앞의 조각은 그대로예요.'));
    n += i.n; lost += i.lost + i.bare; for (const k in i.kinds) all[k] = (all[k] || 0) + i.kinds[k];
    console.log(`  ${WANT[u.code]}: 필지 ${num(i.n)}개${i.lost + i.bare ? `, 못 읽은 것 ${num(i.lost + i.bare)}개` : ''}`);
  } }));
  if (n < 1000 || lost * 20 > n) stop(`읽힌 필지가 너무 적어요 (${num(n)}개, 못 읽은 것 ${num(lost)}개). 앞의 조각은 그대로예요.`);
  const map = new Map(); for (const u of use) { const j = JSON.parse(fs.readFileSync(path.join(tmp, u.code + '.json'), 'utf8')), fd = fs.openSync(path.join(tmp, u.code + '.pack'), 'r'); for (const [k, at, len] of j.list) { if (!map.has(k)) map.set(k, []); map.get(k).push([fd, at, len]); } }
  const out = path.join(root, 'lotbig'), part = out + '.part'; fs.rmSync(part, { recursive: true, force: true }); fs.mkdirSync(part);
  const keys = [...map.keys()].sort(), date = days.sort().at(-1), pack = promisify(zlib.deflate); let i = 0, size = 0, big = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { while (i < keys.length) {
    const k = keys[i++], v = map.get(k), h = new Out(); h.room(16); h.b.write('DNLOT1', 0, 'latin1'); h.n = 6; h.u(+date); h.u(v.length);
    const b = await pack(Buffer.concat([h.all, ...v.map(([fd, at, len]) => { const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, at); return b; })]), { level: 9 });
    fs.writeFileSync(path.join(part, k + '.bin'), b); size += b.length; if (b.length > big) big = b.length;
  } }));
  fs.writeFileSync(path.join(part, 'index.json'), JSON.stringify({ date: `${date.slice(0, 4)}-${date.slice(4, 6)}`, cells: keys }));
  fs.rmSync(out, { recursive: true, force: true }); fs.renameSync(part, out); 
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { console.log(`(임시 폴더를 못 지웠어요: ${tmp})`); }
  console.log(`\n전국 필지 ${num(n)}개를 조각 ${num(keys.length)}개, ${gb(size)}로 lotbig 폴더에 두었어요. 가장 큰 조각 ${mb(big)}, ${Math.round((Date.now() - began) / 1000)}초.`);
  console.log(`지목: ${Object.entries(all).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${num(n)}`).join(', ')}`);
  console.log('이 폴더는 이 PC에만 있어요. 사이트를 켜 두었다면 한 번 껐다 켜야 보여요.');
}
if (isMainThread) await main();
else convert(workerData).then(done => parentPort.postMessage({ done }), e => parentPort.postMessage({ bad: e.message }));
