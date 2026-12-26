// 공개 파일데이터(CSV)에서 가게, 가로수, 과속방지턱, 버스정류장, 교량을 읽어
// 동네월드가 쓰는 작은 조각(spot/)으로 바꾼다. 지도 도형은 다루지 않는다.
//
//   node tools/spots.mjs "<받은 파일이 든 폴더>"
//
// 원본은 읽기만 한다. 설치할 것은 없다. 어느 파일이 무엇인지는 이름이 아니라 첫 줄(칸 이름)로 안다.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { csv, entries, korea, num, own, place, stop, swap, weigh } from './read.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(root, process.env.DONGNE_SPOT || 'spot'), gov = path.join(root, 'gov');
const CELL = .05, UNIT = 5e-6; // 한 눈금은 약 0.5m
const clean = t => (t || '').replace(/[\t\n\r;|]/g, ' ').replace(/\s+/g, ' ').trim();
const int = t => { const v = parseFloat((t || '').replace(/,/g, '')); return Number.isFinite(v) ? v : 0; };

/** 종류마다: 꼭 있어야 하는 칸 이름, 줄 하나를 읽는 법 */
const KINDS = {
  가게: { need: ['상호명', '상권업종소분류명', '경도', '위도'], read(c, h, put) {
    const n = clean(c[h('상호명')]), b = clean(c[h('지점명')]), p = spot(4326, c[h('경도')], c[h('위도')]); if (!n) return 0; if (!p) return -1;
    const no = c[h('건물본번지')], road = clean(c[h('도로명')]).split(' ').pop(), sub = int(c[h('건물부번지')]);
    const floor = (c[h('층정보')] || '').trim().replace(/층$/, '').replace(/^(지하|지|B)\s*(\d*)$/i, (_, a, d) => '-' + (d || 1));
    put(p, 'P', [road && int(no) ? `${road} ${int(no)}${sub ? '-' + sub : ''}` : '', clean(c[h('건물명')]).slice(0, 30)].join('\t'), [(b && !n.includes(b) ? `${n} ${b}` : n).slice(0, 40), clean(c[h('상권업종소분류명')]), /^-?\d{1,3}$/.test(floor) ? floor : ''].join('|')); return 1;
  } },
  가로수: { need: ['수종명', '지역X좌표', '지역Y좌표'], read(c, h, put) {
    const p = spot(int((c[h('좌표계코드')] || '5186').replace(/\D/g, '')), c[h('지역X좌표')], c[h('지역Y좌표')]); if (!p) return -1;
    put(p, 'T', clean(c[h('수종명')]).slice(0, 20) || '나무', Math.min(200, Math.max(0, Math.round(int(c[h('수목흉고직경')]))))); return 1;
  } },
  방지턱: { need: [/과속방지턱/], read(c, h, put) {
    const la = h(/위도/), lo = h(/경도/), x = h(/^X|좌표.*X/i), y = h(/^Y|좌표.*Y/i), p = la >= 0 && lo >= 0 && int(c[la]) ? spot(4326, c[lo], c[la]) : x >= 0 && y >= 0 ? spot(5174, c[x], c[y]) : null; if (!p) return -1;
    put(p, 'H', [clean(c[h(/형태|종류|구분/)]).slice(0, 20), Math.round(int(c[h(/높이/)])), int(c[h(/폭|너비/)]), int(c[h(/연장|길이/)])].join('\t'), ''); return 1;
  } },
  정류장: { need: ['정류장명', '위도', '경도'], read(c, h, put) {
    const p = spot(4326, c[h('경도')], c[h('위도')]), n = clean(c[h('정류장명')]); if (!n) return 0; if (!p) return -1;
    put(p, 'B', `${n.slice(0, 40)}\t${clean(c[h('모바일단축번호')])}`, ''); return 1;
  } },
  교량: { need: ['교량명', '교량시작점위도', '교량종료점위도'], read(c, h, put) {
    const a = spot(4326, c[h('교량시작점경도')], c[h('교량시작점위도')]), b = spot(4326, c[h('교량종료점경도')], c[h('교량종료점위도')]), n = clean(c[h('교량명')]); if (!a || !b || Math.hypot((a[0] - b[0]) * .8, a[1] - b[1]) > .15) return -1;
    const o = home(a), q = [Math.round((b[0] - o[0] * CELL) / UNIT), Math.round((b[1] - o[1] * CELL) / UNIT)];
    put(a, 'G', [...q, n.slice(0, 30), ...['교량연장', '교량폭', '교량보도폭', '교량높이', '차로수', '상부구조형식', '교량준공연도', '도로노선명', '시설물종별등급구분'].map(k => clean(c[h(k)]).slice(0, 30))].join('\t'), ''); return 1;
  } },
};
const home = p => [Math.floor(p[0] / CELL), Math.floor(p[1] / CELL)];
let land; // 건물이 하나라도 있는 칸. 바다나 북쪽에 찍힌 점은 잘못 적힌 좌표다.
const onLand = p => korea(p) && land.has(home(p).join('_'));
const spot = (e, x, y) => place(e, int(x), int(y), onLand);

/** 첫 줄에서 칸 이름을 찾아 주는 함수를 만든다. */
function head(c) {
  // 글로 물으면 괄호 속 풀이를 뺀 이름과 견주고, 규칙으로 물으면 적힌 그대로 견준다.
  const all = c.map(t => t.replace(/^\ufeff/, '').replace(/\s+/g, '')), v = all.map(t => t.replace(/\(.*?\)/g, '')), memo = new Map();
  return k => { const id = String(k); if (!memo.has(id)) memo.set(id, typeof k === 'string' ? v.indexOf(k) : all.findIndex(t => k.test(t))); return memo.get(id); };
}
async function kindOf(file, e) {
  let first; const enough = /끝/;
  try { await csv(file, e, c => { first = c; throw enough; }); } catch (x) { if (x !== enough) throw x; }
  if (!first) return null; const h = head(first);
  // 방지턱은 칸 이름에 "과속방지턱"이 들어 있다.
  return Object.keys(KINDS).find(k => KINDS[k].need.every(n => h(n) >= 0)) || null;
}

async function main() {
  const dir = process.argv[2]; if (!dir) stop('받은 파일이 든 폴더의 경로를 적어 주세요.'); if (!fs.existsSync(dir)) stop(`"${dir}"가 없어요.`);
  if (!fs.existsSync(gov)) stop('gov 폴더가 없어요. 저장소 폴더에서 돌려 주세요.');
  land = new Set(fs.readdirSync(gov).filter(f => /^\d+_\d+\.\w+\.bin$/.test(f)).map(f => f.split('.')[0]));
  const t0 = Date.now(), found = {}, bad = [];
  for (const n of fs.readdirSync(dir).sort()) {
    const f = path.join(dir, n); if (!/\.(csv|zip)$/i.test(n) || !fs.statSync(f).isFile()) continue;
    try {
      const list = /\.zip$/i.test(n) ? (entries(f) || []).filter(e => /\.csv$/i.test(e.name)) : [null];
      for (const e of list) { const k = await kindOf(f, e); if (k) (found[k] ||= []).push({ f, e, at: fs.statSync(f).mtimeMs, size: fs.statSync(f).size }); }
    } catch (x) { bad.push(`${n}: ${x.message}`); }
  }
  // 같은 것을 두 번 받았으면 새것 하나만. 한 zip에 여러 벌이 든 것(가게는 시·도마다 하나)은 모두 쓴다.
  for (const k of Object.keys(found)) { const last = found[k].reduce((a, b) => b.at > a.at ? b : a).f; found[k] = found[k].filter(v => v.f === last); }
  if (bad.length) console.log('읽지 못한 파일:\n  ' + bad.join('\n  '));
  const none = Object.keys(KINDS).filter(k => !found[k]);
  if (none.length === Object.keys(KINDS).length) stop('읽을 수 있는 파일이 하나도 없어요.');

  const cells = new Map(), sums = {};
  for (const [k, v] of Object.entries(KINDS)) {
    if (!found[k]) continue;
    let rows = 0, good = 0, lost = 0, same = 0, top = '', one = ''; const seen = new Set(), mine = new Map();
    for (const { f, e } of found[k]) {
      let h = null;
      await csv(f, e, c => {
        if (!h) { h = head(c); top = c.join(' | '); return; }
        if (c.length < 3) return; if (!rows++) one = c.join(' | ');
        const r = v.read(c, h, (p, t, key, item) => {
          const o = home(p), x = Math.round((p[0] - o[0] * CELL) / UNIT), y = Math.round((p[1] - o[1] * CELL) / UNIT), id = o.join('_');
          if (t !== 'P') { const s = `${id},${x},${y}`; if (seen.has(s)) { same++; return; } seen.add(s); }
          let m = mine.get(id); if (!m) mine.set(id, m = new Map());
          // 가게는 건물 자리마다, 나무는 수종마다 한 줄로 모은다.
          const g = own(t === 'T' ? `T\t${key}` : `${t}\t${x}\t${y}\t${key}`), l = m.get(g);
          const it = t === 'T' ? [x, y, item] : own(item); if (l) l.push(it); else m.set(g, [it]);
        });
        if (r > 0) good++; else if (r < 0) lost++;
      });
    }
    console.log(`${k}: ${num(good - same)}개 담음, 원본 ${num(rows)}줄, 좌표가 없거나 이상해 뺀 것 ${num(lost)}, 겹친 것 ${num(same)} (${path.basename(found[k][0].f)}${found[k].length > 1 ? ` 속 ${found[k].length}개` : ''})`);
// 하나가 예상과 달라도 나머지는 담는다. 고칠 수 있게 칸 이름을 보여 준다.
    if (!rows || good < rows * .3) { console.log(`  → ${k}는 담지 않았어요. 쓸 수 있는 줄이 ${rows ? Math.round(good / rows * 100) : 0}%뿐이에요.\n  칸 이름: ${top.slice(0, 600)}\n  첫 줄: ${one.slice(0, 600)}`); none.push(k); continue; }
    sums[k] = good - same;
    for (const [id, m] of mine) { const o = cells.get(id); if (o) for (const [g, l] of m) o.set(g, l); else cells.set(id, m); }
  }
  if (none.length) console.log(`담지 않은 것(파일이 없거나 모양이 다름): ${none.join(', ')}`);

  if (!cells.size) stop('담을 것이 없어요.');
  const date = new Date().toISOString().slice(0, 10), tmp = out + '-새것'; fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  let size = 0; const per = {};
  for (const [id, m] of cells) {
    const l = [...m].map(([g, v]) => {
      if (g[0] === 'T') { let a = 0, b = 0; v.sort((p, q) => (p[1] >> 6) - (q[1] >> 6) || p[0] - q[0]); return `${g}\t${v.map(([x, y, d]) => { const t = `${x - a},${y - b},${d}`; a = x; b = y; return t; }).join(' ')}`; }
      return g[0] === 'P' ? `${g}\t${[...new Set(v)].join(';')}` : g;
    }).sort();
    const b = zlib.deflateSync(['DNSPOT1', date, id, ...l].join('\n'), { level: 9 }); fs.writeFileSync(path.join(tmp, id + '.bin'), b); size += b.length;
    for (const t of l) per[t[0]] = (per[t[0]] || 0) + Buffer.byteLength(t);
  }
  fs.writeFileSync(path.join(tmp, 'index.json'), JSON.stringify({ date, sums, cells: [...cells.keys()].sort() }));
  swap(tmp, out);
  const all = Object.values(per).reduce((a, b) => a + b, 0), KO = { P: '가게', T: '가로수', H: '방지턱', B: '정류장', G: '교량' };
  console.log(`몫: ${Object.entries(per).map(([k, v]) => `${KO[k]} ${(v / all * 100).toFixed(0)}%`).join(', ')}`);
  console.log(`다 담았어요: 조각 ${num(cells.size)}개, ${(size / 1e6).toFixed(1)}MB, 사이트 전체 ${weigh(root).toFixed(0)}MB, ${((Date.now() - t0) / 1000).toFixed(0)}초`);
  if (weigh(root) > 950) console.log('주의: 사이트 전체가 950MB를 넘어요. 올리지 말고 이 글을 알려 주세요.');
}
main().catch(e => stop(e.stack));
