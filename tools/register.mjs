// 건축물대장(건축HUB 대용량 데이터의 표제부와 총괄표제부)에서 아파트 단지와 학교만 골라
// 동네월드가 읽는 작은 조각(reg/)으로 바꾼다. 지도 모양은 들어 있지 않은 표 자료다.
//
//   node tools/register.mjs "<받은 파일이 든 폴더>"
//
// 원본은 읽기만 한다. 설치할 것은 없다. gov/ 조각에서 법정동이 어느 칸에 있는지를 읽는다.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(root, process.env.DONGNE_REG || 'reg'), gov = path.join(root, 'gov');
const num = n => n.toLocaleString(), stop = t => { console.error('멈춤: ' + t); process.exit(1); };

// ------------------------------------------------------------ zip 속 글자 파일을 흘려 읽기 (4GB가 넘어도 된다)
function entries(file) {
  const fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size, at = (p, n) => { const b = Buffer.alloc(Math.min(n, size - p)); fs.readSync(fd, b, 0, b.length, p); return b; };
  const from = Math.max(0, size - 70000), tail = at(from, 70000), e = tail.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  if (e < 0) { fs.closeSync(fd); return null; }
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
    const h = at(off, 30), start = off + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
    if (start + packed > size) stop(`${path.basename(file)}가 덜 받아졌어요. 다시 받아 주세요.`);
    if (packed) list.push({ start, packed, method: dir.readUInt16LE(p + 10) });
    p += 46 + a + b + c;
  }
  fs.closeSync(fd);
  return list;
}
async function* bytes(file) {
  const list = entries(file);
  if (!list) { yield* fs.createReadStream(file, { highWaterMark: 1 << 20 }); return; }
  for (const e of list) {
    const s = fs.createReadStream(file, { start: e.start, end: e.start + e.packed - 1, highWaterMark: 1 << 20 });
    if (e.method === 0) yield* s; else if (e.method === 8) yield* s.pipe(zlib.createInflateRaw({ chunkSize: 1 << 20 })); else stop('모르는 압축 방식이에요.');
  }
}
/** 줄마다 부른다. 칸은 |로 나뉜다. */
async function rows(file, each) {
  let rest = Buffer.alloc(0), dec = null, n = 0;
  for await (const c of bytes(file)) {
    const b = rest.length ? Buffer.concat([rest, c]) : c, end = b.lastIndexOf(10);
    if (end < 0) { rest = b; continue; }
    const head = b.subarray(0, end); rest = Buffer.from(b.subarray(end + 1));
    if (!dec) { try { new TextDecoder('utf-8', { fatal: true }).decode(head); dec = new TextDecoder(); } catch { dec = new TextDecoder('euc-kr'); } }
    for (const l of dec.decode(head).split('\n')) if (l) { each(l.replace(/\r$/, '').split('|').map(t => t.trim().replace(/^"|"$/g, '')), n++); }
  }
  if (rest.length) each((dec || new TextDecoder()).decode(rest).replace(/\r$/, '').split('|').map(t => t.trim().replace(/^"|"$/g, '')), n++);
  return n;
}

// ------------------------------------------------------------ 어느 파일이 무엇인지 알아보기
const five = t => /^\d{5}$/.test(t), four = t => /^\d{1,4}$/.test(t);
const isTitle = c => c.length >= 70 && five(c[8]) && five(c[9]) && four(c[11]) && /^[01]$/.test(c[23]);
const isTotal = c => c.length >= 55 && c.length < 70 && five(c[10]) && five(c[11]) && four(c[13]);
async function kind(file) {
  let t = 0, s = 0, n = 0; const r = /끝/;
  try { await rows(file, c => { if (n++ < 500) { t += isTitle(c); s += isTotal(c); } else throw r; }); } catch (e) { if (e !== r) throw e; }
  return n && t > Math.min(n, 500) * .9 ? '표제부' : n && s > Math.min(n, 500) * .9 ? '총괄표제부' : null;
}

async function main() {
  const dir = process.argv[2]; if (!dir) stop('받은 파일이 든 폴더의 경로를 적어 주세요.'); if (!fs.existsSync(dir)) stop(`"${dir}"가 없어요.`);
  if (!fs.existsSync(gov)) stop('gov 폴더가 없어요. 저장소 폴더에서 돌려 주세요.');
  const t0 = Date.now(), files = {};
  for (const f of fs.statSync(dir).isFile() ? [dir] : fs.readdirSync(dir).map(f => path.join(dir, f))) {
    const n = path.basename(f).normalize('NFC');
    if (!/\.(zip|txt)$/i.test(n) || !/표제부|djy_0[23]|OPN\d+/i.test(n) || !fs.statSync(f).isFile()) continue;
    const k = await kind(f); if (!k) { console.log(`건너뜀: ${n} (표제부 모양이 아님)`); continue; }
    if (!files[k] || fs.statSync(files[k]).mtimeMs < fs.statSync(f).mtimeMs) files[k] = f;
  }
  for (const k of ['표제부', '총괄표제부']) { if (!files[k]) stop(`건축물대장 ${k} 파일이 없어요.`); console.log(`${k}: ${path.basename(files[k])}`); }

  const lots = new Map(), key = (g, d, s, m, n) => `${g}${d}${s}${m.padStart(4, '0')}${n.padStart(4, '0')}`, clean = t => t.replace(/[\t\n;]/g, ' ').replace(/\s+/g, ' ').trim();
  const round = (t, k) => { const v = +t; return v > 0 ? String(Math.round(v * k) / k) : '0'; };
  let all = 0, newest = '';
  await rows(files['표제부'], c => {
    if (!isTitle(c)) return; all++;
    const apt = c[34].startsWith('02'), school = c[34].startsWith('10') && /학교|유치원/.test(c[7] + c[22] + c[36]), floors = +c[43] || 0;
    if (c[23] !== '0' || !(apt && floors >= 5 || school)) return;
    const k = key(c[8], c[9], c[10], c[11], c[12]) + (school ? 'S' : 'A'); let e = lots.get(k);
    if (!e) lots.set(k, e = { place: c[5], name: '', site: 0, road: '', lot: `${c[10] === '1' ? '산 ' : ''}${+c[11]}${+c[12] ? '-' + +c[12] : ''}`, d: [] });
    if (c[7].length > e.name.length) e.name = c[7]; if (!e.road && c[6]) e.road = c[6];
    e.site = Math.max(e.site, +c[25] || 0); if (c[76] === undefined && c[74] > newest) newest = c[74];
    if (e.d.length < 400) e.d.push([clean(c[22]).replace(/\//g, '·').slice(0, 20), round(c[26], 1), String(floors), round(c[42], 100)].join('/'));
  });
  if (all < 1000 && !process.env.DONGNE_SMALL) stop(`표제부가 ${num(all)}줄뿐이에요.`);
  // 칸 순서가 바뀌었으면 건폐율이 맞지 않는다. 그럴 때는 대지면적을 쓰지 않고 멈춘다.
  let good = 0, seen = 0, total = 0;
  await rows(files['총괄표제부'], c => {
    if (!isTotal(c)) return; total++;
    const site = +c[24], foot = +c[25], rate = +c[26];
    if (site > 0 && foot > 0 && rate > 0) { seen++; good += Math.abs(foot / site * 100 / rate - 1) < .05; }
    for (const s of ['A', 'S']) { const e = lots.get(key(c[10], c[11], c[12], c[13], c[14]) + s); if (e) { e.site = Math.max(e.site, site || 0); if (c[9].length > e.name.length) e.name = c[9]; } }
  });
  if (seen && good < seen * .7) stop(`총괄표제부의 칸 순서가 예상과 달라요 (맞는 줄 ${num(good)}/${num(seen)}).`);

  // 법정동마다 모으고, gov 조각의 글자표에서 그 법정동이 나오는 칸을 찾는다.
  const towns = new Map(); let named = 0, dongs = 0;
  for (const [k, e] of lots) {
    if (!e.name) e.name = e.d.length === 1 && k.endsWith('S') ? e.d[0].split('/')[0] : '';
    if (!e.name) continue; named++; dongs += e.d.length;
    const town = e.place.replace(/\s+(산\s*)?\d+(-\d+)?\s*(번지.*)?$/, '').trim(), road = clean(e.road.replace(/\(.*$/, '')).split(' ').slice(-2).join(' ');
    if (!towns.has(town)) towns.set(town, []);
    towns.get(town).push([town, e.lot, clean(e.name), String(Math.round(e.site)), road, k.at(-1), e.d.join(';')].join('\t'));
  }
  const month = process.env.DONGNE_MONTH || (d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1));
  const tmp = out + '-새것'; fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  const cells = [], placed = new Set(); let size = 0;
  for (const f of fs.readdirSync(gov).filter(f => /^-?\d+_-?\d+\.\w+\.bin$/.test(f))) {
    const here = texts(zlib.inflateSync(fs.readFileSync(path.join(gov, f)))).filter(t => towns.has(t)); if (!here.length) continue;
    const k = f.split('.')[0], lines = here.sort().flatMap(t => { placed.add(t); return towns.get(t); }), b = zlib.deflateSync(['DNREG1', month, ...lines].join('\n'), { level: 9 });
    fs.writeFileSync(path.join(tmp, k + '.bin'), b); cells.push(k); size += b.length;
  }
  const left = [...towns].filter(([t]) => !placed.has(t));
  if (!cells.length) stop('법정동을 gov 조각에서 하나도 찾지 못했어요.');
  fs.writeFileSync(path.join(tmp, 'index.json'), JSON.stringify({ date: month, estates: named, cells: cells.sort() }));
  // 앞서 만든 reg는 다 만든 뒤에만 바꾼다. 이 도구가 만든 폴더인지 보고 지운다.
  if (fs.existsSync(out)) { if (!fs.readdirSync(out).every(f => f === 'index.json' || /^-?\d+_-?\d+\.bin$/.test(f))) stop(`${out}에 모르는 파일이 있어 바꾸지 않았어요. 새것은 ${tmp}에 있어요.`); fs.rmSync(out, { recursive: true }); }
  fs.renameSync(tmp, out);
  console.log(`표제부 ${num(all)}줄, 총괄표제부 ${num(total)}줄 (건폐율이 맞는 줄 ${num(good)}/${num(seen)})`);
  console.log(`담은 단지와 학교 ${num(named)}곳, 동 ${num(dongs)}개, 이름이 없어 뺀 곳 ${num(lots.size - named)}`);
  console.log(`법정동 ${num(placed.size)}/${num(towns.size)}곳을 칸에 놓음${left.length ? ` (못 놓은 단지 ${num(left.reduce((n, t) => n + t[1].length, 0))}곳, 예: ${left.slice(0, 3).map(t => t[0]).join(', ')})` : ''}`);
  console.log(`다 담았어요: 조각 ${num(cells.length)}개, ${(size / 1e6).toFixed(1)}MB, ${((Date.now() - t0) / 1000).toFixed(0)}초`);
}
/** gov 조각 머리의 글자표. */
function texts(b) {
  let p = 6; const n = () => { let r = 0, k = 1; for (;;) { const c = b[p++]; r += (c & 127) * k; k *= 128; if (c < 128) return r; } }, t = () => { const l = n(); p += l; return b.toString('utf8', p - l, p); };
  if (b.toString('latin1', 0, 6) !== 'DNGOV1') return [];
  n(); n(); t(); t(); return Array.from({ length: n() }, t);
}
main().catch(e => stop(e.stack));
