// 국토지리정보원 국가기본도(V-World에서 받은 zip)를 동네월드가 읽는 작은 조각으로 바꾼다.
//
//   node tools/basemap.mjs "<zip이 든 폴더>"
//
// 건물은 이미 담긴 GIS건물통합정보와 합쳐 gov/ 에, 길과 담장과 물 따위는 base/ 에 담는다.
// 아직 없거나 덜 받아진 파일은 이름을 알려 주고 나머지로 만든다. 나중에 채워서 다시 돌리면
// 전에 바꿔 둔 것은 그대로 쓰고 새 파일만 더 읽는다(바꿔 둔 것은 저장소 옆 "dongneworld-작업" 폴더에 있다).
// Node 20 이상이면 되고 따로 설치할 것은 없다. 원본은 읽기만 하고 고치지 않는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const me = fileURLToPath(import.meta.url), root = path.resolve(path.dirname(me), '..');
const work = process.env.DONGNE_WORK || path.join(root, '..', 'dongneworld-작업'), oldDir = path.join(work, '옛건물');
const govDir = path.join(root, 'gov'), baseDir = path.join(root, 'base');
const Gov = createRequire(import.meta.url)('../gov.js'), dec = new TextDecoder();
// 새 파일과 옛 건물의 시·도 번호
const REGIONS = { 서울: ['11'], 부산: ['26'], 대구: ['27'], 인천: ['28'], 대전: ['30'], 울산: ['31'], 세종: ['36'], 경기: ['41'], 강원특별자치도: ['51', '42'], 충북: ['43'], 충남: ['44'], 전북특별자치도: ['52', '45'], 전남광주통합특별시: ['12', '46', '29'], 경북: ['47'], 경남: ['48'], 제주: ['50'] };
const LAYERS = ['건물', '차도경계면', '보도경계면', '면형도로시설', '선형도로시설', '점형도로시설', '면형구조시설', '선형구조시설', '면형지형', '실폭하천', '건물부속시설'];
const DATE = '2026-07', mb = n => (n / 1e6).toFixed(1) + 'MB', num = n => n.toLocaleString();
const LIMIT = +process.env.DONGNE_LIMIT || 930e6;

// ---- 엔진
let mod, ex; const fresh = () => { mod ||= new WebAssembly.Module(fs.readFileSync(path.join(root, 'dongne.wasm'))); ex = new WebAssembly.Instance(mod, {}).exports; };
function call(name, input, ...args) {
  if (input !== undefined) { const b = typeof input === 'string' ? new TextEncoder().encode(input) : input, p = ex.input(b.length); new Uint8Array(ex.memory.buffer, p, b.length).set(b); }
  const bad = ex[name](...args), r = new Uint8Array(ex.memory.buffer, ex.out_ptr(), ex.out_len()).slice();
  if (bad) throw new Error(dec.decode(r));
  return r;
}
const json = b => JSON.parse(dec.decode(b));

// ---- 바꿔 둔 묶음: [머리글 길이][머리글 JSON][토막들]
const rough = (isMainThread ? process.argv : workerData).includes('--rough'), BIG = ['차도경계면', '보도경계면', '면형지형', '실폭하천'];
const packOf = (layer, region) => path.join(work, `${layer}_${region}${rough && BIG.includes(layer) ? '_성기게' : ''}.pack`);
function readHead(p) {
  const f = fs.openSync(p, 'r');
  try { const n = Buffer.alloc(4); fs.readSync(f, n, 0, 4, 0); const h = Buffer.alloc(n.readUInt32LE()); fs.readSync(f, h, 0, h.length, 4); const j = JSON.parse(h); if (fs.fstatSync(f).size !== 4 + h.length + j.size) return null; j.at = 4 + h.length; return j; } catch { return null; } finally { fs.closeSync(f); }
}
const headOf = p => fs.existsSync(p) ? readHead(p) : null;

async function convert({ layer, region, file }) {
  fresh();
  const blob = await fs.openAsBlob(file); Object.defineProperty(blob, 'name', { value: path.basename(file) });
  const sets = await Gov.sets([blob]); if (!sets.length) throw new Error('파일 안에 지도(.shp, .dbf)가 없어요.');
  const cells = new Map(); const info = { n: 0, lost: 0, codes: {}, floors: 0 };
  for (const s of sets) {
    if (!s.prj) throw new Error('좌표계 파일(.prj)이 없어요.');
    const house = layer === '건물', prj = await new Response(await s.prj.get()).text();
    const rows = house || dec.decode(call(house ? 'gov_begin' : 'base_begin', (house ? '국가기본도_건물.shp' : layer + (rough && BIG.includes(layer) ? '*2.2' : '')) + '\n' + prj)) === '1';
    if (house) call('gov_begin', '국가기본도_건물.shp\n' + prj);
    const want = await count(s);
    for (const [k, part] of rows ? [[0, s.shp], [1, s.dbf]] : [[0, s.shp]]) {
      let got = 0, sum = 0; const rd = (await part.get()).getReader();
      for (;;) { const { done, value } = await rd.read(); if (done) break; call(house ? 'gov_feed' : 'base_feed', value, k); got += value.length; sum = zlib.crc32 ? zlib.crc32(value, sum) : 0; }
      if (part.size && got !== part.size) throw new Error(`끊긴 파일이에요 (${got} / ${part.size}).`);
      if (zlib.crc32 && part.crc !== undefined && sum >>> 0 !== part.crc) throw new Error('내용이 상한 파일이에요.');
    }
    const raw = call(house ? 'gov_raw' : 'base_raw'); let words;
    try { words = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { words = new TextDecoder('euc-kr').decode(raw); }
    if ((words.match(/\ufffd/g) || []).length > raw.length * .001 + 5) throw new Error('한글이 깨진 이름이 많아요.');
    const r = json(call(house ? 'gov_finish' : 'base_finish', words));
    if (r.n !== want) throw new Error(`원본에는 ${want}개라고 적혀 있는데 ${r.n}개만 읽혔어요.`);
    const lost = house ? r.n - r.keep : r.lost; if (lost > want * .01 + 5) throw new Error(`${want}개 가운데 ${lost}개의 모양을 읽지 못했어요.`);
    info.n += r.n; info.lost += lost; info.floors += r.floors || 0; for (const c in r.codes || {}) info.codes[c] = (info.codes[c] || 0) + r.codes[c];
    for (const [x, y] of r.cells) { const k = `${x}_${y}`; (cells.get(k) || cells.set(k, []).get(k)).push(call('gov_take', undefined, x, y)); }
  }
  // 한 zip에 여러 벌이 들었으면 토막도 여러 개다.
  const list = [], bits = []; let size = 0;
  for (const [k, v] of cells) for (const b of v) { list.push([k, size, b.length]); bits.push(b); size += b.length; }
  const st = fs.statSync(file), head = Buffer.from(JSON.stringify({ file: path.basename(file), bytes: st.size, info, size, cells: list })), len = Buffer.alloc(4); len.writeUInt32LE(head.length);
  const p = packOf(layer, region), f = fs.createWriteStream(p + '.tmp'); for (const b of [len, head, ...bits]) if (!f.write(b)) await new Promise(ok => f.once('drain', ok));
  await new Promise((ok, no) => f.end(e => e ? no(e) : ok())); fs.renameSync(p + '.tmp', p);
  return info;
}
async function count(s) { const rd = (await s.dbf.get()).getReader(); let b = Buffer.alloc(0); while (b.length < 8) { const { done, value } = await rd.read(); if (done) break; b = Buffer.concat([b, value]); } await rd.cancel().catch(() => {}); return b.readUInt32LE(4); }

// ---- 합치기: 일꾼마다 묶음 파일을 열어 두고 필요한 토막만 읽는다.
let packs;
function bitsAt(layers, k) { return layers.flatMap(l => (packs.get(l) || []).flatMap(p => (p.map.get(k) || []).map(([at, n]) => { const b = Buffer.alloc(n); fs.readSync(p.fd, b, 0, n, p.at + at); return b; }))); }
function openPacks(list) {
  packs = new Map();
  for (const [layer, region] of list) { const p = packOf(layer, region), h = readHead(p), map = new Map(); for (const [k, at, n] of h.cells) (map.get(k) || map.set(k, []).get(k)).push([at, n]); (packs.get(layer) || packs.set(layer, []).get(layer)).push({ fd: fs.openSync(p, 'r'), at: h.at, map }); }
}
let oldIx;
function blend(k, known, date, dir) {
  const [x, y] = k.split('_').map(Number), near = []; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) near.push(`${x + i}_${y + j}`);
  oldIx ||= JSON.parse(fs.readFileSync(path.join(oldDir, 'index.json'), 'utf8')).cells;
  // 옆 칸은 경계에 걸친 건물의 짝을 찾을 때만 쓴다.
  for (const n of near) { for (const b of bitsAt(['건물'], n)) call('bit', b, 0); for (const t of oldIx[n] || []) call('bit', fs.readFileSync(path.join(oldDir, `${n}.${t}.bin`)), known.includes(t.split('p')[0]) ? 1 : 2); }
  const r = call('gov_blend', date, x, y), n = [0, 4, 8, 12].map(i => new DataView(r.buffer).getUint32(i, true)), b = r.subarray(16);
  if (n[0] + n[2]) fs.writeFileSync(path.join(dir, `${k}.kr.bin`), b);
  return [...n, b.length];
}
function lay(k, dir) {
  const [x, y] = k.split('_').map(Number); for (const b of bitsAt(LAYERS.slice(1), k)) call('bit', b, 0);
  const b = call('base_join', undefined, x, y); fs.writeFileSync(path.join(dir, `${k}.bin`), b);
  return b.length;
}

if (!isMainThread) {
  parentPort.on('message', async m => {
    try {
      if (m.t === 'open') { fresh(); openPacks(m.list); parentPort.postMessage({ ok: 1 }); return; }
      parentPort.postMessage({ ok: 1, r: m.t === 'convert' ? await convert(m) : m.t === 'blend' ? blend(m.k, m.known, m.date, m.dir) : lay(m.k, m.dir) });
    } catch (e) { parentPort.postMessage({ ok: 0, e: e.message }); }
  });
} else await main();

async function main() {
  const stop = m => { console.error('\n멈춤: ' + m); process.exit(1); };
  if (+process.versions.node.split('.')[0] < 20) stop(`Node 20 이상이 필요해요. 지금은 ${process.version}이에요.`);
  const arg = process.argv[2]; if (!arg) stop('zip이 든 폴더의 경로를 적어 주세요.'); if (!fs.existsSync(arg)) stop(`"${arg}"가 없어요.`);
  fs.mkdirSync(work, { recursive: true });
  const cores = Math.max(1, Math.min(6, os.cpus().length - 1, Math.floor(os.freemem() / 2.5e9))), t0 = Date.now();
  // 일꾼들에게 일을 나눠 준다.
  const crew = Array.from({ length: cores }, () => new Worker(me, { workerData: process.argv }));
  const ask = (w, m) => new Promise((ok, no) => { const done = f => v => { w.off('message', a); w.off('error', b); f(v); }, a = done(ok), b = done(no); w.on('message', a); w.on('error', b); w.postMessage(m); });
  const all = async (jobs, each) => { let i = 0; await Promise.all(crew.map(async w => { while (i < jobs.length) { const j = jobs[i++]; each(j, await ask(w, j)); } })); };

  // ---- 1. 파일 찾기와 바꾸기
  const found = new Map();
  (function look(p, d) { if (fs.statSync(p).isFile()) { const m = /^국가기본도_(.+?)_([^_]+?)(?: ?\(\d+\))?\.zip$/i.exec(path.basename(p).normalize('NFC')); if (m && LAYERS.includes(m[1]) && REGIONS[m[2]]) { const k = m[1] + '_' + m[2]; (found.get(k) || found.set(k, []).get(k)).push(p); } return; } if (d < 3) for (const n of fs.readdirSync(p)) look(path.join(p, n), d + 1); })(arg, 0);
  if (!found.size) stop('그 폴더에 국가기본도 zip이 없어요.');
  const jobs = [], missing = [], absent = []; let kept = 0;
  for (const layer of LAYERS) for (const region of Object.keys(REGIONS)) {
    // 다시 받은 "(1)"이 있으면 새것부터 본다.
    const files = (found.get(`${layer}_${region}`) || []).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs), h = headOf(packOf(layer, region));
    if (h && (!files.length || files.some(f => path.basename(f) === h.file && fs.statSync(f).size === h.bytes))) { kept++; continue; }
    if (files.length) jobs.push({ t: 'convert', layer, region, files, big: fs.statSync(files[0]).size }); else absent.push([layer, region]);
  }
  console.log(`국가기본도 파일 ${jobs.length}개를 바꿔요${kept ? ` (전에 바꿔 둔 ${kept}개는 그대로 써요)` : ''}. 일꾼 ${cores}명`);
  let done = 0; const total = jobs.length;
  // 큰 파일부터 하되, 상한 파일이면 같은 이름의 다른 파일로 한 번 더 해 본다.
  for (let round = jobs.sort((a, b) => b.big - a.big); round.length;) {
    const again = [];
    await all(round.map(j => ({ ...j, file: j.files[0] })), (j, r) => {
      if (r.ok) { console.log(`  [${++done}/${total}] ${j.layer} ${j.region}: ${num(r.r.n)}개${r.r.floors ? `, 층수 있음 ${(r.r.floors / r.r.n * 100).toFixed(1)}%` : ''}${r.r.lost ? `, 못 읽은 모양 ${r.r.lost}개` : ''}`); return; }
      console.log(`  ${path.basename(j.file)}: ${r.e}`);
      if (j.files.length > 1) again.push({ ...j, files: j.files.slice(1) }); else { done++; missing.push(`${j.layer} ${j.region}: 받은 파일이 상했거나 덜 받아졌어요 (${path.basename(j.file)})`); }
    });
    round = again;
  }
  const list = LAYERS.flatMap(l => Object.keys(REGIONS).filter(r => headOf(packOf(l, r))).map(r => [l, r]));
  console.log('\n층마다 담은 수');
  const codes = {};
  for (const l of LAYERS) { const hs = list.filter(q => q[0] === l).map(q => headOf(packOf(...q))), c = {}; for (const h of hs) for (const k in h.info.codes) c[k] = (c[k] || 0) + h.info.codes[k]; codes[l] = hs.reduce((a, h) => a + h.info.n, 0); console.log(`  ${l}: 시·도 ${hs.length}곳, ${num(codes[l])}개, ${mb(hs.reduce((a, h) => a + h.size, 0))}${Object.keys(c).length ? '  종류 ' + Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}번 ${num(v)}`).join(', ') : ''}`); }

  // ---- 2. 옛 건물 자료는 따로 옮겨 두고 늘 그것과 합친다.
  if (!fs.existsSync(path.join(oldDir, 'index.json'))) {
    const ix = JSON.parse(fs.readFileSync(path.join(govDir, 'index.json'), 'utf8'));
    if (ix.sets.kr) stop('gov/ 에는 이미 합친 건물이 있는데, 합치기 전의 건물을 둔 "dongneworld-작업/옛건물" 폴더가 없어요. 그 폴더가 있는 PC에서 해 주세요.');
    fs.rmSync(oldDir + '.tmp', { recursive: true, force: true }); fs.cpSync(govDir, oldDir + '.tmp', { recursive: true }); fs.renameSync(oldDir + '.tmp', oldDir);
    console.log('\n합치기 전 건물 자료를 작업 폴더에 따로 두었어요.');
  }
  const was = JSON.parse(fs.readFileSync(path.join(oldDir, 'index.json'), 'utf8')), oldDate = Object.values(was.sets).map(s => s.date).sort().pop() || '';
  const have = list.filter(q => q[0] === '건물').map(q => q[1]), known = have.flatMap(r => REGIONS[r]);
  for (const w of crew) { const r = await ask(w, { t: 'open', list }); if (!r.ok) stop(r.e); }
  const tmpG = path.join(work, 'gov-새것'), tmpB = path.join(work, 'base-새것'); for (const d of [tmpG, tmpB]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
  const cellsOf = ls => { const s = new Set(); for (const q of list) if (ls.includes(q[0])) for (const c of headOf(packOf(...q)).cells) s.add(c[0]); return s; };
  const sum = [0, 0, 0, 0, 0], ix = { sets: {}, cells: {} };
  const tick = (what, n) => { let i = 0, last = 0; return () => { if (++i === n || Date.now() - last > 15000) { last = Date.now(); console.log(`  ${what} ${i}/${n}`); } }; };
  if (have.length) {
    const cells = [...new Set([...cellsOf(['건물']), ...Object.keys(was.cells)])], t = tick('건물 합치는 중', cells.length); console.log('');
    await all(cells.map(k => ({ t: 'blend', k, known, date: `${oldDate}+${DATE}`, dir: tmpG })), (j, r) => { if (!r.ok) stop(`${j.k} 조각: ${r.e}`); r.r.forEach((v, i) => sum[i] += v); if (r.r[0] + r.r[2]) ix.cells[j.k] = ['kr']; t(); });
    const n = list.filter(q => q[0] === '건물').reduce((a, q) => { const h = headOf(packOf(...q)); return a + h.info.n - h.info.lost; }, 0);
    // 조각 경계에서 빠지거나 두 번 담긴 건물이 없어야 한다.
    if (Math.abs(sum[0] - n) > n * 1e-4 + 2) stop(`새 건물 ${num(n)}채 가운데 ${num(sum[0])}채가 담겼어요.`);
    // 새 자료가 온 시·도에서 옛 건물이 너무 많이 사라지면 자료가 모자란 것이다.
    const there = Object.entries(was.sets).filter(([k]) => known.includes(k.split('p')[0])).reduce((a, [, s]) => a + s.kept, 0);
    if (sum[3] > there * .35 && !process.argv.includes('--sample')) stop(`새 자료가 온 시·도의 옛 건물 ${num(there)}채 가운데 ${num(sum[3])}채가 새 자료에 없어요. 너무 많아서 아무것도 바꾸지 않았어요. 이 글을 그대로 알려 주세요.`);
    ix.sets.kr = { name: '국가기본도 건물과 GIS건물통합정보', date: `${oldDate}+${DATE}`, kept: sum[0] + sum[2], regions: have, source: '국토지리정보원 국가기본도, 국토교통부 GIS건물통합정보 (CC BY)' };
    console.log(`  새 건물 ${num(sum[0])}채 (옛 자료에서 높이나 쓰임을 옮긴 것 ${num(sum[1])}채), 남긴 옛 건물 ${num(sum[2])}채, 헐린 것으로 보고 뺀 옛 건물 ${num(sum[3])}채, ${mb(sum[4])}`);
  }
  // ---- 3. 길과 담장과 물
  const cells = [...cellsOf(LAYERS.slice(1))].sort(), t = tick('길과 시설 묶는 중', cells.length); let size = 0;
  await all(cells.map(k => ({ t: 'lay', k, dir: tmpB })), (j, r) => { if (!r.ok) stop(`${j.k} 조각: ${r.e}`); size += r.r; t(); });
  for (const w of crew) w.terminate();
  fresh(); let seen = 0; for (const k of cells) for (const v of Object.values(json(call('base_look', fs.readFileSync(path.join(tmpB, k + '.bin')))))) seen += v;
  // ---- 4. 크기를 보고 옮긴다.
  let rest = 0; (function go(p) { for (const n of fs.readdirSync(p)) { if (p === root && (n === '.git' || n === 'base' || n === 'gov' && have.length)) continue; const q = path.join(p, n), s = fs.statSync(q); if (s.isDirectory()) go(q); else rest += s.size; } })(root);
  const whole = rest + size + sum[4]; console.log(`\n크기: 건물 ${mb(sum[4])}, 길과 시설 ${mb(size)} (조각 ${cells.length}개, 도형 ${num(seen)}개), 나머지 ${mb(rest)}, 모두 ${mb(whole)}`);
  if (whole > LIMIT && !rough) {
    console.log('\n한도에 가까워서 길과 물의 굴곡을 조금 더 펴서 다시 담아요.');
    process.exit(spawnSync(process.execPath, [...process.argv.slice(1), '--rough'], { stdio: 'inherit' }).status ?? 1);
  }
  if (whole > LIMIT) stop(`사이트가 ${mb(whole)}가 되어 GitHub Pages 한도(1GB)에 너무 가까워요. 아무것도 바꾸지 않았어요. 이 글을 그대로 알려 주세요.`);
  const swap = (from, to) => { fs.rmSync(to, { recursive: true, force: true }); fs.cpSync(from, to, { recursive: true }); fs.rmSync(from, { recursive: true, force: true }); };
  if (have.length) { fs.writeFileSync(path.join(tmpG, 'index.json'), JSON.stringify(ix)); swap(tmpG, govDir); }
  fs.writeFileSync(path.join(tmpB, 'index.json'), JSON.stringify({ date: DATE, layers: codes, cells })); swap(tmpB, baseDir);
  console.log(`\n다 담았어요: gov/ 와 base/. ${Math.round((Date.now() - t0) / 1000)}초 걸렸어요.`);
  for (const l of LAYERS) { const r = absent.filter(a => a[0] === l).map(a => a[1]); if (r.length) missing.push(`${l}: ${r.join(', ')} 파일이 없어요`); }
  if (missing.length) { console.log('\n아직 없는 것 (받아서 같은 폴더에 넣고 다시 돌리면 더해져요):'); for (const m of missing) console.log('  ' + m); }
}
