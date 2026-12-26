// 국토교통부 GIS건물통합정보(V-World에서 받은 zip)를 동네월드가 읽는 작은 조각으로 바꾼다.
//
//   node tools/convert.mjs "<zip이 든 폴더나 zip 파일>"   바꾸고 검사한 뒤 gov/ 에 담는다. 시·도 파일이 여럿이면 차례로 모두 한다
//   node tools/convert.mjs --look "<폴더>"               무슨 자료인지, 어떤 열과 값이 들었는지 보기만 하고 아무것도 담지 않는다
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
// 시·도마다 새로 띄워서 앞 자료가 메모리에 남지 않게 한다.
const wasm = new WebAssembly.Module(fs.readFileSync(path.join(root, 'dongne.wasm'))), dec = new TextDecoder();
let ex; const fresh = () => { ex = new WebAssembly.Instance(wasm, {}).exports; }; fresh();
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

const only = process.argv[2] === '--look', arg = process.argv[only ? 3 : 2];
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
    const m = /gov-(\w+)-([\d-]+|none)-\d+\.dongne$/i.exec(p) || stop(`${p}: 이름이 gov-<시도>-<기준일>-<번호>.dongne 이어야 해요.`), t = m[1];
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
// 다운로드 폴더처럼 다른 파일이 섞인 곳에서는 지도 자료만 연다.
const MAP = /국가기본도|AL_D\d|LSMD/i, mine = found.filter(p => MAP.test(path.basename(p).normalize('NFC')));
if (mine.length && mine.length < found.length) { console.log(`지도 자료가 아닌 파일 ${found.length - mine.length}개는 열지 않아요.`); found.splice(0, found.length, ...mine); }
if (!found.length) stop('그 폴더에 zip이나 shp 파일이 없어요.');
console.log('찾은 파일:'); for (const p of found) console.log(`  ${path.basename(p)} (${mb(fs.statSync(p).size)})`);

// zip 하나가 상했어도 나머지는 계속한다.
const sets = [], failed = [];
for (const [dir, list] of Map.groupBy ? Map.groupBy(found, p => /\.zip$/i.test(p) ? p : path.dirname(p)) : [['', found]]) {
  try {
    const files = await Promise.all(list.map(async p => { const b = await fs.openAsBlob(p); Object.defineProperty(b, 'name', { value: path.basename(p) }); return b; }));
    for (const s of await Gov.sets(files)) sets.push(Object.assign(s, { zip: path.basename(dir || list[0]) }));
  } catch (e) { failed.push(`${path.basename(dir)}: ${e.message}`); }
}
// 무슨 자료인지 머리글과 첫 줄만 읽어 알려 준다.
async function describe(s) {
  const head = async (part, n) => { const r = (await part.get()).getReader(); let b = Buffer.alloc(0); while (b.length < n) { const { done, value } = await r.read(); if (done) break; b = Buffer.concat([b, value]); } await r.cancel().catch(() => {}); return b; };
  const d = await head(s.dbf, 200000), hl = d.readUInt16LE(8), rl = d.readUInt16LE(10), kr = new TextDecoder('euc-kr'), cols = [];
  for (let o = 32, at = 1; o + 32 <= hl && d[o] !== 13; o += 32) { const n = kr.decode(d.subarray(o, o + 11)).split('\0')[0]; cols.push([n, String.fromCharCode(d[o + 11]), at, d[o + 16]]); at += d[o + 16]; }
  const kind = { 1: '점', 3: '선', 5: '면', 8: '점 묶음', 11: '점', 13: '선', 15: '면', 21: '점', 23: '선', 25: '면' }[(await head(s.shp, 100)).readInt32LE(32)] || '모름';
  const prj = s.prj ? (await new Response(await s.prj.get()).text()).match(/^\w+\["([^"]+)/)?.[1] : '없음';
  const cell = i => cols.map(([n, , at, l]) => `${n}=${kr.decode(d.subarray(hl + rl * i + at, hl + rl * i + at + l)).replace(/\0/g, '').trim()}`).join(' | ').slice(0, 900);
  console.log(`\n[${s.name}] ${kind} ${d.readUInt32LE(4).toLocaleString()}개, 좌표계 ${prj}, shp ${mb(s.shp.size)}, dbf ${mb(s.dbf.size)}\n  열: ${cols.map(c => `${c[0]}(${c[1]}${c[3]})`).join(' ')}\n  첫 줄: ${cell(0)}\n  둘째 줄: ${cell(1)}`);
}
// 국가기본도는 "국가기본도_<층>_<시·도>.zip"으로 온다. 층마다 어느 시·도가 왔는지, 어떤 열과 값이 들었는지 모아 보여 준다.
const REGIONS = ['서울', '부산', '대구', '인천', '대전', '울산', '세종', '경기', '강원특별자치도', '충북', '충남', '전북특별자치도', '전남광주통합특별시', '경북', '경남', '제주'];
const baseOf = z => /^국가기본도_(.+?)_([^_]+?)(?: ?\(\d+\))?\.zip$/i.exec(z.normalize('NFC'));
async function values(s) {
  const kr = new TextDecoder('euc-kr'), rd = (await s.dbf.get()).getReader(); let b = Buffer.alloc(0), cols = null, hl, rl, n = 0;
  const count = [];
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    b = b.length ? Buffer.concat([b, value]) : Buffer.from(value);
    if (!cols) {
      if (b.length < 32 || b.length < b.readUInt16LE(8)) continue;
      hl = b.readUInt16LE(8); rl = b.readUInt16LE(10); cols = [];
      for (let o = 32, at = 1; o + 32 <= hl && b[o] !== 13; o += 32) { cols.push([kr.decode(b.subarray(o, o + 11)).split('\0')[0], at, b[o + 16]]); count.push(new Map()); at += b[o + 16]; }
      b = b.subarray(hl);
    }
    let i = 0;
    for (; i + rl <= b.length; i += rl) { n++; cols.forEach(([, at, l], c) => { const m = count[c]; if (!m) return; const k = b.toString('latin1', i + at, i + at + l); m.set(k, (m.get(k) || 0) + 1); if (m.size > 400) count[c] = null; }); }
    b = b.subarray(i);
  }
  return cols.map(([name], c) => count[c] ? `    ${name}: ` + [...count[c]].sort((a, b) => b[1] - a[1]).slice(0, 45).map(([k, v]) => `${kr.decode(Buffer.from(k, 'latin1')).replace(/\0/g, '').trim() || '(빈칸)'} ${v}`).join(', ') : `    ${name}: 값이 400가지가 넘어요`).join('\n');
}
// 테이블정의서(xlsx)의 글자만 줄마다 읽는다.
async function sheet(p) {
  const f = await fs.openAsBlob(p), files = await Gov.entries(f), text = async n => { const it = files.find(q => q.name === n); return it ? await new Response(await Gov.open(f, it)).text() : ''; };
  const un = t => t.replace(/<rPh[\s\S]*?<\/rPh>/g, '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const words = [...(await text('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => un(m[1]));
  let r = '';
  for (const it of files.filter(q => /^xl\/worksheets\/sheet\d+\.xml$/.test(q.name))) for (const row of (await text(it.name)).matchAll(/<row[\s\S]*?<\/row>/g)) {
    const v = [...row[0].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(m => { const x = un((/<v>([\s\S]*?)<\/v>/.exec(m[2] || '') || /<is>([\s\S]*?)<\/is>/.exec(m[2] || '') || [])[1] || ''); return /t="s"/.test(m[1]) ? words[+x] || '' : x; }).filter(Boolean);
    if (v.length) r += '    ' + v.join(' | ') + '\n';
  }
  return r;
}
async function survey() {
  const by = new Map();
  for (const s of sets) { const m = baseOf(s.zip); if (m) { const l = by.get(m[1]) || by.set(m[1], new Map()).get(m[1]); (l.get(m[2]) || l.set(m[2], []).get(m[2])).push(s); } }
  for (const [layer, l] of [...by].sort()) {
    console.log(`\n================ 국가기본도 ${layer}`);
    const none = REGIONS.filter(r => !l.has(r)); console.log(`  받은 시·도 ${l.size}곳${none.length ? `, 없는 곳: ${none.join(', ')}` : ''}, 압축을 풀면 ${mb([...l.values()].flat().reduce((a, s) => a + s.shp.size + s.dbf.size, 0))}`);
    const [r, small] = [...l].sort((a, b) => a[1].reduce((n, s) => n + s.dbf.size, 0) - b[1].reduce((n, s) => n + s.dbf.size, 0))[0];
    console.log(`  아래는 가장 작은 ${r}의 내용`);
    for (const s of small) { try { await describe(s); console.log('  값마다 몇 개인지'); console.log(await values(s)); } catch (e) { console.log(`  ${s.name}: 읽지 못했어요 (${e.message})`); } }
  }
  const all = []; (function go(p, d) { if (fs.statSync(p).isFile()) all.push(p); else if (d < 3) for (const n of fs.readdirSync(p)) go(path.join(p, n), d + 1); })(arg, 0);
  for (const p of all.filter(p => /테이블정의서.*\.xlsx$/i.test(p.normalize('NFC')) && !/\(\d+\)\.xlsx$/.test(p))) { console.log(`\n---------------- ${path.basename(p)}`); try { console.log(await sheet(p)); } catch (e) { console.log(`  읽지 못했어요 (${e.message})`); } }
  const half = all.filter(p => /\.(crdownload|part|tmp)$/i.test(p)); if (half.length) console.log(`\n아직 다 받지 않은 파일 ${half.length}개: ${half.map(p => path.basename(p)).join(', ')}`);
}
const ours = sets.filter(s => /AL_D010/i.test(s.name));
if (only) await survey();
for (const s of sets) if (!baseOf(s.zip) && (only || !ours.includes(s))) { if (!only) console.log(`\n아직 쓰지 않는 자료라 건너뛰어요: ${s.name}`); try { await describe(s); } catch (e) { console.log(`  ${s.name}: 머리글을 읽지 못했어요 (${e.message})`); } }
for (const f of failed) console.log(`\n열지 못한 파일: ${f}`);
if (only) process.exit(failed.length ? 1 : 0);
if (readIndex().sets.kr) stop('gov/ 에는 국가기본도와 합친 건물이 있어요. 이 도구로 바꾸면 겹치니 먼저 알려 주세요.');
if (!ours.length) stop('GIS건물통합정보 전체데이터(AL_D010_…)가 없어요.');
// 100만 채가 넘는 시·도는 zip 하나에 (2), (3)이 붙은 여러 벌로 들어 있다. 모두 써야 한다.
// 같은 벌이 두 번 있을 때만(같은 파일을 두 번 받은 때처럼) 하나를 고르고, 기준일이 다르면 새 기준일의 벌들만 쓴다.
const newest = new Map(), dateIn = s => /AL_D010_\d+_(\d+)/i.exec(s.name)?.[1] || '', codeOf = s => /AL_D010_(\d+)/i.exec(s.name)[1];
for (const s of ours) if (dateIn(s) > (newest.get(codeOf(s)) || '')) newest.set(codeOf(s), dateIn(s));
const pick = new Map(); let same = 0, older = 0;
for (const s of ours) {
  if (dateIn(s) !== (newest.get(codeOf(s)) || '')) { older++; continue; }
  const t = Gov.tagOf(s.name), old = pick.get(t);
  if (old) same++;
  if (!old || s.dbf.size > old.s.dbf.size) pick.set(t, { s, d: dateIn(s) });
}
if (same) console.log(`\n똑같은 벌이 겹친 ${same}개는 하나만 써요.`);
if (older) console.log(`\n기준일이 더 오래된 ${older}벌은 쓰지 않아요.`);
for (const c of newest.keys()) { const n = [...pick.values()].filter(v => codeOf(v.s) === c).length; if (n > 1) console.log(`\n시·도 ${c}은(는) ${n}벌로 나뉘어 있어 모두 담아요.`); }
// 1벌이 없이 2벌만 있거나 가운데가 빠졌으면 덜 풀린 것이다.
for (const t of pick.keys()) { const m = /^(\d+)p(\d+)$/.exec(t); if (m && !pick.has(m[2] === '2' ? m[1] : `${m[1]}p${m[2] - 1}`)) failed.push(`시·도 ${m[1]}: ${m[2]}번째 벌은 있는데 그 앞의 벌이 없어요.`); }
// 자료 머리글에 적힌 건물 수
async function countOf(s) { const rd = (await s.dbf.get()).getReader(); let b = Buffer.alloc(0); while (b.length < 8) { const { done, value } = await rd.read(); if (done) break; b = Buffer.concat([b, value]); } await rd.cancel().catch(() => {}); return b.readUInt32LE(4); }

fs.mkdirSync(out, { recursive: true });
let turnNo = 0;
for (const [code, { s, d }] of pick) {
  turnNo++;
  const had = readIndex().sets[code];
  if (had && had.kept === had.expect && had.size === s.dbf.size && had.date.replace(/-/g, '') === d && !process.argv.includes('--again')) { console.log(`\n[${turnNo}/${pick.size}] ${s.name}: 이미 담겨 있어 건너뛰어요.`); continue; }
  fresh();
  const bad = m => { failed.push(`${s.name}: ${m}`); console.log('  담지 않음: ' + m); };
  console.log(`\n[${turnNo}/${pick.size}] ${s.name} 바꾸는 중`);
  const tmp = new Map(); let last = '', t0 = Date.now(), res;
  try { res = await Gov.turn(s, call, m => { const k = m.replace(/\d+%$/, v => Math.floor(parseInt(v) / 20) * 20 + '%'); if (k !== last) { last = k; if (!/담는/.test(k)) console.log('  ' + k); } }, (k, b) => { tmp.set(k, b); }, zlib.crc32); }
  catch (e) { bad(e.message); continue; }
  const { tag, r } = res, pct = (a, b) => (a / Math.max(1, b) * 100).toFixed(1) + '%';
  const kept = [...tmp.values()].reduce((a, b) => a + JSON.parse(dec.decode(call('gov_look', b))).n, 0);
  console.log(`  건물 ${r.n.toLocaleString()}채, 층수 있음 ${pct(r.floors, r.n)}, 높이 있음 ${pct(r.highs, r.n)}, 우리나라 밖 좌표 ${r.away}, 조각 ${tmp.size}개, ${((Date.now() - t0) / 1000).toFixed(0)}초`);
  // 하나라도 이상하면 담지 않는다.
  const want = await countOf(s);
  if (r.n !== want) { bad(`원본에는 ${want}채라고 적혀 있는데 ${r.n}채만 읽혔어요.`); continue; }
  if (kept !== r.keep || r.keep < want * .995) { bad(`원본 ${want}채 가운데 ${kept}채만 담겼어요.`); continue; }
  if (r.n < 1000 && !process.argv.includes('--small')) { bad('건물이 1,000채도 안 돼요. 변동자료이거나 잘린 파일일 수 있어요.'); continue; }
  if (r.away > r.n * .001 + 5) { bad('좌표가 우리나라 밖인 건물이 많아요. 좌표계가 잘못 읽혔어요.'); continue; }
  if (r.floors < r.n * .3) { bad('층수가 있는 건물이 30%도 안 돼요. 열 순서가 바뀐 파일일 수 있어요.'); continue; }
  if (r.broken > r.words * .001 + 5) { bad('한글이 깨진 이름이 많아요. 문자 부호가 다른 파일이에요.'); continue; }
  const ix = readIndex();
  wipe(ix, tag);
  // 같은 시·도의 옛 기준일 벌이 남아 있으면 치운다.
  for (const t of Object.keys(ix.sets)) if (t.split('p')[0] === tag.split('p')[0] && !pick.has(t)) { wipe(ix, t); delete ix.sets[t]; }
  for (const [k, b] of tmp) { fs.writeFileSync(path.join(out, k + '.bin'), b); const c = k.slice(0, k.indexOf('.')); (ix.cells[c] ||= []).push(tag); }
  ix.sets[tag] = { name: s.name, date: r.date, source_count: want, expect: r.keep, kept, size: s.dbf.size, source: '국토교통부 GIS건물통합정보 (CC BY)' };
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(ix));
}
console.log('\n시·도마다 원본과 담은 수');
{ const ix = readIndex(), by = {}; for (const [t, s] of Object.entries(ix.sets)) { const c = by[t.split('p')[0]] ||= { n: 0, src: 0, kept: 0 }; c.n++; c.src += s.source_count || 0; c.kept += s.kept; }
  // 이번에 읽은 벌이 목록에 모두 남아 있는지 마지막으로 한 번 더 본다.
  for (const t of pick.keys()) if (!ix.sets[t] && !failed.some(f => f.startsWith(pick.get(t).s.name))) failed.push(`${pick.get(t).s.name}: 담은 목록에 없어요.`);
  for (const [c, v] of Object.entries(by)) console.log(`  ${c}: ${v.n}벌, 원본 ${v.src.toLocaleString()}채, 담음 ${v.kept.toLocaleString()}채`); }
console.log('\n담은 것 검사'); check();
if (failed.length) { console.log(`\n담지 못한 것 ${failed.length}개:`); for (const f of failed) console.log('  ' + f); process.exit(1); }
