// 국토교통부 GIS건물통합정보(V-World에서 받은 zip)를 동네월드가 읽는 작은 조각으로 바꾼다.
//
//   node tools/convert.mjs "<zip이 든 폴더나 zip 파일>"   바꾸고 검사한 뒤 gov/ 에 담는다
//   node tools/convert.mjs --pack <폴더>              gov/ 를 30MB 아래 파일 몇 개로 묶는다(저장소에 올릴 수 없을 때)
//   node tools/convert.mjs <묶은 .dongne 파일들>       묶은 것을 gov/ 에 다시 푼다
//   node tools/convert.mjs --check                       gov/ 에 담긴 것을 다시 검사한다
//
// Node 20 이상이면 되고 따로 설치할 것은 없다. 원본은 읽기만 하고 고치지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(root, 'gov');
const stop = m => { console.error('\n멈춤: ' + m); process.exit(1); };
if (+process.versions.node.split('.')[0] < 20) stop(`Node 20 이상이 필요해요. 지금은 ${process.version}이에요.`);
const Gov = createRequire(import.meta.url)('../gov.js');

// ---- 엔진(dongne.wasm)
const ex = (await WebAssembly.instantiate(fs.readFileSync(path.join(root, 'dongne.wasm')), {})).instance.exports, dec = new TextDecoder();
function call(name, input, ...args) {
  if (input !== undefined) { const b = typeof input === 'string' ? new TextEncoder().encode(input) : input, p = ex.input(b.length); new Uint8Array(ex.memory.buffer, p, b.length).set(b); }
  const bad = ex[name](...args), r = new Uint8Array(ex.memory.buffer, ex.out_ptr(), ex.out_len()).slice();
  if (bad) throw new Error(dec.decode(r));
  return r;
}
const readIndex = () => { try { const j = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8')); return j.sets ? j : { sets: {}, cells: {} }; } catch { return { sets: {}, cells: {} }; } };
const mb = n => (n / 1e6).toFixed(1) + 'MB';

// 그 시·도의 옛 조각을 치운다.
function wipe(ix, tag) {
  for (const n of fs.readdirSync(out)) if (n.endsWith(`.${tag}.bin`)) fs.unlinkSync(path.join(out, n));
  for (const k in ix.cells) { ix.cells[k] = ix.cells[k].filter(t => t !== tag); if (!ix.cells[k].length) delete ix.cells[k]; }
}

// ---- 담긴 조각 검사: 빠진 파일, 깨진 파일, 크기
function check() {
  const ix = readIndex(); let files = 0, size = 0, big = 0, n = 0;
  for (const [k, tags] of Object.entries(ix.cells)) for (const t of tags) {
    const p = path.join(out, `${k}.${t}.bin`);
    if (!fs.existsSync(p)) stop(`${k}.${t}.bin 조각이 없어요.`);
    const b = fs.readFileSync(p); files++; size += b.length; big = Math.max(big, b.length);
    try { n += JSON.parse(dec.decode(call('gov_look', b))).n; } catch (e) { stop(`${k}.${t}.bin 조각이 깨졌어요: ${e.message}`); }
  }
  const want = Object.values(ix.sets).reduce((a, s) => a + s.kept, 0);
  if (n !== want) stop(`조각 속 건물 ${n}채가 목록의 ${want}채와 달라요.`);
  if (big > 50e6) stop(`조각 하나가 ${mb(big)}라 GitHub에 올릴 수 없어요.`);
  if (size > 600e6) stop(`모두 ${mb(size)}라 GitHub Pages 한도(1GB)에 가까워요.`);
  for (const [t, s] of Object.entries(ix.sets)) console.log(`  ${t}: ${s.name}, ${s.date || '기준일 모름'}, 건물 ${s.kept.toLocaleString()}채`);
  console.log(`검사 통과: 조각 ${files}개, 모두 ${mb(size)}, 가장 큰 것 ${mb(big)}`);
}

const arg = process.argv[2];
if (arg === '--check') { check(); process.exit(0); }
// ---- 묶고 풀기
if (arg === '--pack') {
  const to = process.argv[3] || stop('묶은 파일을 둘 폴더를 적어 주세요.'), ix = readIndex(); check(); fs.mkdirSync(to, { recursive: true });
  for (const [t, s] of Object.entries(ix.sets)) {
    let v = [], size = 0, i = 0;
    const cut = () => { if (!v.length) return; const p = path.join(to, `gov-${t}-${s.date || 'none'}-${++i}.dongne`); fs.writeFileSync(p, Buffer.concat([Buffer.from('DNGOVS1'), ...v])); console.log(`  ${p} (${mb(size)})`); v = []; size = 0; };
    for (const [k, tags] of Object.entries(ix.cells)) if (tags.includes(t)) { const b = call('gov_piece', fs.readFileSync(path.join(out, `${k}.${t}.bin`)), ...k.split('_').map(Number)); if (size + b.length > 24e6) cut(); v.push(b); size += b.length; }
    cut();
  }
  process.exit(0);
}
const packed = process.argv.slice(2).filter(p => /\.dongne$/i.test(p));
if (packed.length) {
  fs.mkdirSync(out, { recursive: true }); const ix = readIndex(), wiped = new Set();
  for (const p of packed) {
    const m = /gov-(\d+)-([\d-]+|none)-\d+\.dongne$/i.exec(p) || stop(`${p}: 이름이 gov-<시도>-<기준일>-<번호>.dongne 이어야 해요.`), t = m[1];
    if (!wiped.has(t)) { wiped.add(t); wipe(ix, t); ix.sets[t] = { name: `AL_D010_${t}`, date: m[2] === 'none' ? '' : m[2], kept: 0, source: '국토교통부 GIS건물통합정보 (CC BY)' }; }
    for (const [x, y] of JSON.parse(dec.decode(call('gov_split', fs.readFileSync(p))))) { const b = call('gov_take', undefined, x, y); ix.sets[t].kept += JSON.parse(dec.decode(call('gov_look', b))).n; fs.writeFileSync(path.join(out, `${x}_${y}.${t}.bin`), b); (ix.cells[`${x}_${y}`] ||= []).push(t); }
  }
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(ix)); check(); process.exit(0);
}
if (!arg) stop('zip이 든 폴더나 zip 파일의 경로를 적어 주세요.');
if (!fs.existsSync(arg)) stop(`"${arg}"가 없어요.`);

// ---- 폴더에서 자료 찾기. 하위 폴더도 두 단계까지 본다.
const found = [];
(function look(p, depth) {
  if (fs.statSync(p).isFile()) { if (/\.(zip|shp|dbf|prj)$/i.test(p)) found.push(p); return; }
  if (depth < 3) for (const n of fs.readdirSync(p)) look(path.join(p, n), depth + 1);
})(arg, 0);
if (!found.length) stop('그 폴더에 zip이나 shp 파일이 없어요.');
console.log('찾은 파일:'); for (const p of found) console.log(`  ${path.basename(p)} (${mb(fs.statSync(p).size)})`);

let sets;
try {
  const files = await Promise.all(found.map(async p => { const b = await fs.openAsBlob(p); Object.defineProperty(b, 'name', { value: path.basename(p) }); return b; }));
  sets = await Gov.sets(files);
} catch (e) { stop(`파일을 열지 못했어요: ${e.message}`); }
const ours = sets.filter(s => /AL_D010/i.test(s.name));
for (const s of sets) if (!ours.includes(s)) console.log(`  건너뜀: ${s.name} (GIS건물통합정보 전체데이터가 아님)`);
if (!ours.length) stop('GIS건물통합정보 전체데이터(AL_D010_…)가 없어요.');
// 같은 시·도가 둘이면(zip과 압축을 푼 폴더처럼) 기준일이 새로운 하나만 쓴다.
const pick = new Map();
for (const s of ours) { const t = /AL_D010_(\d+)_?(\d*)/i.exec(s.name), old = pick.get(t[1]); if (!old || t[2] > old.d) pick.set(t[1], { s, d: t[2] }); }

fs.mkdirSync(out, { recursive: true });
for (const { s } of pick.values()) {
  console.log(`\n${s.name} 바꾸는 중`);
  const tmp = new Map(); let last = '', t0 = Date.now(), res;
  try { res = await Gov.turn(s, call, m => { const k = m.replace(/\d+%$/, v => Math.floor(parseInt(v) / 20) * 20 + '%'); if (k !== last) { last = k; if (!/담는/.test(k)) console.log('  ' + k); } }, (k, b) => { tmp.set(k, b); }, zlib.crc32); }
  catch (e) { stop(`${e.message}\n원본이 덜 받아졌거나 다른 파일일 수 있어요. gov/ 폴더는 그대로 두었어요.`); }
  const { tag, r } = res, pct = (a, b) => (a / Math.max(1, b) * 100).toFixed(1) + '%';
  const kept = [...tmp.values()].reduce((a, b) => a + JSON.parse(dec.decode(call('gov_look', b))).n, 0);
  console.log(`  건물 ${r.n.toLocaleString()}채, 층수 있음 ${pct(r.floors, r.n)}, 높이 있음 ${pct(r.highs, r.n)}, 우리나라 밖 좌표 ${r.away}, 조각 ${tmp.size}개, ${((Date.now() - t0) / 1000).toFixed(0)}초`);
  // 하나라도 이상하면 담지 않는다.
  if (r.n < 1000 && !process.argv.includes('--small')) stop('건물이 1,000채도 안 돼요. 변동자료이거나 잘린 파일일 수 있어요.');
  if (r.away > r.n * .001 + 5) stop('좌표가 우리나라 밖인 건물이 많아요. 좌표계가 잘못 읽혔어요.');
  if (r.floors < r.n * .3) stop('층수가 있는 건물이 30%도 안 돼요. 열 순서가 바뀐 파일일 수 있어요.');
  if (r.broken > r.words * .001 + 5) stop('한글이 깨진 이름이 많아요. 문자 부호가 다른 파일이에요.');
  const ix = readIndex();
  wipe(ix, tag);
  for (const [k, b] of tmp) { fs.writeFileSync(path.join(out, k + '.bin'), b); const c = k.slice(0, k.indexOf('.')); (ix.cells[c] ||= []).push(tag); }
  ix.sets[tag] = { name: s.name, date: r.date, kept, source: '국토교통부 GIS건물통합정보 (CC BY)' };
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(ix));
}
console.log('\n담은 것 검사'); check();
