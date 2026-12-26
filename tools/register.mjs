// 건축물대장(건축HUB 대용량 데이터의 표제부와 총괄표제부)에서 아파트 단지와 학교, 그리고 지번마다의
// 지붕 종류(기와, 슬레이트, 판넬 따위)를 골라 동네월드가 읽는 작은 조각(reg/)으로 바꾼다.
// 교육부의 학교 건물 외벽 현황(CSV)이 같은 폴더에 있으면 벽돌로 지은 학교인지도 적는다.
// 지도 모양은 들어 있지 않은 표 자료다.
//
//   node tools/register.mjs "<받은 파일이 든 폴더>"
//
// 원본은 읽기만 한다. 설치할 것은 없다. gov/ 조각에서 법정동이 어느 칸에 있는지를 읽는다.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { csv, entries, lines, num, own, stop, swap, weigh } from './read.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(root, process.env.DONGNE_REG || 'reg'), gov = path.join(root, 'gov');

/** 줄마다 부른다. 칸은 |로 나뉜다. zip이면 속의 것을 차례로 읽는다. */
async function rows(file, each) {
  let n = 0;
  for (const e of entries(file) || [null]) n += await lines(file, e, l => each(l.split('|').map(t => t.trim().replace(/^"|"$/g, ''))));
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

/** 지붕 부호와 글(기타지붕)에서 종류 하나. 평평한 콘크리트 지붕은 적지 않는다. */
function roofOf(code, t) {
  if (/초가|볏짚/.test(t)) return '초'; if (/기와/.test(t)) return '기'; if (/슬레[이]?트|스레[이]?트|슬래이트/.test(t)) return '슬';
  if (/[슁싱]글/.test(t)) return '슁'; if (/판넬|패널|판낼|강판|징크|함석|철판|아연|금속|칼라|메탈|리얼징크/.test(t)) return '판';
  return /슬[라래]브|콘크리트|평/.test(t) ? '' : code === '20' ? '기' : code === '30' ? '슬' : '';
}
/** 이름 앞의 시·도를 한 글자로. 2019년 자료의 옛 이름과도 맞는다. */
const sido = t => ({ 서울: '서', 부산: '부', 대구: '대', 인천: '인', 광주: '전', 대전: '전대', 울산: '울', 세종: '세', 경기: '경', 강원: '강', 충북: '충북', 충남: '충남', 전북: '전북', 전남: '전', 경북: '경북', 경남: '경남', 제주: '제' })[t.replace(/^(충청|전라|경상)(북|남)도/, (_, a, b) => a[0] + b).slice(0, 2)] || '';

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

  // 학교 외벽: 학교마다 치장벽돌 외벽이 있는 건물의 몫
  const walls = new Map(), plain = t => t.replace(/\s|\(.*?\)/g, '');
  for (const f of fs.statSync(dir).isFile() ? [] : fs.readdirSync(dir).filter(f => /\.(csv|zip)$/i.test(f) && /외벽|학교/.test(f.normalize('NFC'))).map(f => path.join(dir, f))) for (const e of (entries(f) || [null]).filter(e => !e || /\.csv$/i.test(e.name))) {
    let h = null;
    await csv(f, e, c => {
      if (!h) { const v = c.map(t => t.replace(/\s/g, '')); h = { edu: v.indexOf('시도교육청'), name: v.indexOf('학교명'), area: v.indexOf('연면적'), brick: v.findIndex(t => /치장벽돌/.test(t)) }; return; }
      if (h.name < 0 || h.brick < 0 || h.edu < 0) return;
      const k = sido(c[h.edu] || '') + plain(c[h.name] || ''), a = Math.max(1, +(c[h.area] || '').replace(/,/g, '') || 1), on = +(c[h.brick] || '').replace(/,/g, '') > 0 || /^[YO유]/i.test(c[h.brick] || '');
      const w = walls.get(k) || [0, 0]; w[0] += a; if (on) w[1] += a; walls.set(k, w);
    });
  }
  console.log(walls.size ? `학교 외벽: ${num(walls.size)}곳` : '학교 외벽: 파일이 없어 건너뜀');

  const roofs = new Map(), lots = new Map(), townOf = t => t.replace(/\s+(산\s*)?\d+(-\d+)?\s*(번지.*)?$/, '').trim(), key = (g, d, s, m, n) => `${g}${d}${s}${m.padStart(4, '0')}${n.padStart(4, '0')}`, clean = t => t.replace(/[\t\n;]/g, ' ').replace(/\s+/g, ' ').trim();
  const round = (t, k) => { const v = +t; return v > 0 ? String(Math.round(v * k) / k) : '0'; };
  let all = 0;
  await rows(files['표제부'], c => {
    if (!isTitle(c)) return; all++;
    const top = c[23] === '0' && +c[11] ? roofOf(c[37], c[39]) : '';
    if (c[23] === '0' && +c[11]) {
      // 한 지번에 지붕이 다른 주건물이 여럿이면 어느 것인지 알 수 없어 뺀다.
      const t = own(townOf(c[5])); let m = roofs.get(t); if (!m) roofs.set(t, m = new Map());
      const l = (c[10] === '1' ? 1e10 : 0) + +c[11] * 1e5 + +c[12], was = m.get(l); m.set(l, was === undefined || was === top ? top : '');
    }
    const apt = c[34].startsWith('02'), school = c[34].startsWith('10') && /학교|유치원/.test(c[7] + c[22] + c[36]), floors = +c[43] || 0;
    if (c[23] !== '0' || !(apt && floors >= 5 || school)) return;
    const k = key(c[8], c[9], c[10], c[11], c[12]) + (school ? 'S' : 'A'); let e = lots.get(k);
    if (!e) lots.set(k, e = { place: own(c[5]), name: '', site: 0, road: '', lot: `${c[10] === '1' ? '산 ' : ''}${+c[11]}${+c[12] ? '-' + +c[12] : ''}`, d: [] });
    if (c[7].length > e.name.length) e.name = own(c[7]); if (!e.road && c[6]) e.road = own(c[6]);
    e.site = Math.max(e.site, +c[25] || 0);
    if (e.d.length < 400) e.d.push(own([clean(c[22]).replace(/\//g, '·').slice(0, 20), round(c[26], 1), String(floors), round(c[42], 100)].join('/')));
  });
  if (all < 1000 && !process.env.DONGNE_SMALL) stop(`표제부가 ${num(all)}줄뿐이에요.`);
  // 칸 순서가 바뀌었으면 건폐율이 맞지 않는다. 그럴 때는 대지면적을 쓰지 않고 멈춘다.
  let good = 0, seen = 0, total = 0;
  await rows(files['총괄표제부'], c => {
    if (!isTotal(c)) return; total++;
    const site = +c[24], foot = +c[25], rate = +c[26];
    if (site > 0 && foot > 0 && rate > 0) { seen++; good += Math.abs(foot / site * 100 / rate - 1) < .05; }
    for (const s of ['A', 'S']) { const e = lots.get(key(c[10], c[11], c[12], c[13], c[14]) + s); if (e) { e.site = Math.max(e.site, site || 0); if (c[9].length > e.name.length) e.name = own(c[9]); } }
  });
  if (seen && good < seen * .7) stop(`총괄표제부의 칸 순서가 예상과 달라요 (맞는 줄 ${num(good)}/${num(seen)}).`);

  // 법정동마다 모으고, gov 조각의 글자표에서 그 법정동이 나오는 칸을 찾는다.
  const towns = new Map(); let named = 0, dongs = 0, known = 0;
  const brick = (k, town, name) => { if (!k.endsWith('S') || !walls.size) return []; const w = walls.get(sido(town) + plain(name)); if (!w) return []; known++; return [w[1] > w[0] / 2 ? '벽돌' : '아님']; };
  for (const [k, e] of lots) {
    if (!e.name) e.name = e.d.length === 1 && k.endsWith('S') ? e.d[0].split('/')[0] : '';
    if (!e.name) continue; named++; dongs += e.d.length;
    const town = townOf(e.place), road = clean(e.road.replace(/\(.*$/, '')).split(' ').slice(-2).join(' ');
    if (!towns.has(town)) towns.set(town, []);
    towns.get(town).push([town, e.lot, clean(e.name), String(Math.round(e.site)), road, k.at(-1), e.d.join(';'), ...brick(k, town, e.name)].join('\t'));
  }
  const kinds = {};
  for (const [town, m] of roofs) {
    const by = new Map(); for (const [l, r] of m) if (r) { if (!by.has(r)) by.set(r, []); by.get(r).push(l); kinds[r] = (kinds[r] || 0) + 1; }
const say = l => `${l >= 1e10 ? '산' : ''}${Math.floor(l % 1e10 / 1e5)}${l % 1e5 ? '-' + l % 1e5 : ''}`;
    for (const [r, l] of by) { if (!towns.has(town)) towns.set(town, []); towns.get(town).push([town, 'R', r, l.sort((a, b) => a - b).map(say).join(',')].join('\t')); }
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
  swap(tmp, out);
  console.log(`표제부 ${num(all)}줄, 총괄표제부 ${num(total)}줄 (건폐율이 맞는 줄 ${num(good)}/${num(seen)})`);
  console.log(`담은 단지와 학교 ${num(named)}곳, 동 ${num(dongs)}개, 이름이 없어 뺀 곳 ${num(lots.size - named)}`);
  console.log(`지번마다의 지붕: ${Object.entries(kinds).map(([k, v]) => `${({ 기: '기와', 슬: '슬레이트', 판: '판넬', 슁: '슁글', 초: '초가' })[k]} ${num(v)}`).join(', ') || '없음'}${walls.size ? `, 외벽을 아는 학교 ${num(known)}곳` : ''}`);
  console.log(`법정동 ${num(placed.size)}/${num(towns.size)}곳을 칸에 놓음${left.length ? ` (못 놓은 곳 예: ${left.slice(0, 3).map(t => t[0]).join(', ')})` : ''}`);
  console.log(`다 담았어요: 조각 ${num(cells.length)}개, ${(size / 1e6).toFixed(1)}MB, 사이트 전체 ${weigh(root).toFixed(0)}MB, ${((Date.now() - t0) / 1000).toFixed(0)}초`);
}
/** gov 조각 머리의 글자표. */
function texts(b) {
  let p = 6; const n = () => { let r = 0, k = 1; for (;;) { const c = b[p++]; r += (c & 127) * k; k *= 128; if (c < 128) return r; } }, t = () => { const l = n(); p += l; return b.toString('utf8', p - l, p); };
  if (b.toString('latin1', 0, 6) !== 'DNGOV1') return [];
  n(); n(); t(); t(); return Array.from({ length: n() }, t);
}
main().catch(e => stop(e.stack));
