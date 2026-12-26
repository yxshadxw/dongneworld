#!/usr/bin/env node
// 시험용: V-World API의 도로명주소 건물(LT_C_SPBD)에, 우리 자료에 건물 모양이 없는 고덕 네 곳이 있는지 물어본다.
//   node tools/addr.mjs            네 곳만 묻고 결과를 화면에 요약한다. 받은 모양은 어디에도 저장하지 않는다.
// 인증키는 환경 변수 VWORLD_KEY에서만 읽고, 화면과 오류 글과 파일에 남기지 않는다. 키를 명령줄에 적지 말 것.
// 아직 전국으로 돌리면 안 된다. 응답을 저장하거나 바꿔 써도 되는지 이용 조건을 먼저 확인해야 한다.
const key = (process.env.VWORLD_KEY || '').trim(), site = process.env.VWORLD_DOMAIN || 'https://yxshadxw.github.io/dongneworld/';
const stop = t => { console.error('멈춤: ' + t); process.exit(1); };
if (!key) stop('환경 변수 VWORLD_KEY가 비어 있어요. 저장한 뒤에는 터미널을 새로 열어야 보여요.');
// 무엇을 찍든 키는 지운다.
const hide = t => String(t).split(key).join('(키)').split(encodeURIComponent(key)).join('(키)').replace(/([?&]key=)[^&\s"']+/gi, '$1(키)');
process.on('uncaughtException', e => stop(hide(e.message))); process.on('unhandledRejection', e => stop(hide(e?.message || e)));

const SITES = [
  {"name":"평택고덕LH15단지","ring":[[127.027531,37.035869],[127.025974,37.034852],[127.027453,37.033485],[127.028947,37.034541]],"dongs":[["1547동",590,12],["1544동",753,19],["1542동",585,12],["1543동",1180,11],["1550동",357,18],["1546동",582,12],["1541동",457,12],["1548동",484,24],["1545동",671,13],["1549동",822,25]]},
  {"name":"고덕국제신도시양우내안에","ring":[[127.026166,37.03718],[127.025567,37.037744],[127.023913,37.036623],[127.024512,37.03606]],"dongs":[["1216동",603,15],["1212동",524,25],["1211동",524,25],["1215동",358,15],["1214동",358,15],["1213동",337,15]]},
  {"name":"해창초등학교","ring":[[127.023265,37.035187],[127.023815,37.034849],[127.024831,37.035481],[127.024377,37.035938]],"dongs":[["교사동",0,4]]},
  {"name":"고덕대광로제비앙모아엘가에듀센트럴","ring":[[127.020677,37.037381],[127.017725,37.035282],[127.019273,37.033873],[127.022316,37.035926]],"dongs":[["101동",807,15],["119동",807,15],["116동",658,20],["106동",650,20],["118동",800,20],["114동",807,12],["117동",658,20],["115동",800,20],["110동",317,12],["107동",800,20],["105동",683,20],["120동",783,15],["111동",683,12],["109동",342,12],["112동",683,12],["104동",466,9],["113동",683,12],["103동",626,12],["108동",683,20],["102동",683,15]]},
];

async function ask(box, page) {
  const q = new URLSearchParams({ service: 'data', version: '2.0', request: 'GetFeature', data: 'LT_C_SPBD', key, domain: site, format: 'json', size: '1000', page: String(page), geometry: 'true', attribute: 'true', crs: 'EPSG:4326', geomFilter: `BOX(${box.join(',')})` });
  let r; try { r = await fetch('https://api.vworld.kr/req/data?' + q, { redirect: 'error', signal: AbortSignal.timeout(20000) }); } catch (e) { stop('V-World에 닿지 못했어요: ' + hide(e.cause?.code || e.name)); }
  const t = await r.text(); let j; try { j = JSON.parse(t).response; } catch { stop(`JSON이 아닌 답이 왔어요 (${r.status}): ${hide(t).replace(/\s+/g, ' ').slice(0, 200)}`); }
  if (j.status === 'NOT_FOUND') return { list: [], more: false };
  if (j.status !== 'OK') stop(`V-World가 거절했어요: ${hide([j.error?.level, j.error?.code, j.error?.text].filter(Boolean).join(' '))}`);
  return { list: j.result.featureCollection.features, more: +j.page?.total > page };
}
const inside = (p, r) => { let c = false; for (let i = 0, k = r.length - 1; i < r.length; k = i++) if ((r[i][1] > p[1]) !== (r[k][1] > p[1]) && p[0] < (r[k][0] - r[i][0]) * (p[1] - r[i][1]) / (r[k][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const area = r => { const k = 111320 * Math.cos(r[0][1] * Math.PI / 180), o = r[0]; let s = 0; for (let i = 0; i + 1 < r.length; i++) s += (r[i][0] - o[0]) * k * (r[i + 1][1] - o[1]) * 110950 - (r[i + 1][0] - o[0]) * k * (r[i][1] - o[1]) * 110950; return Math.abs(s / 2); };
const digits = t => (/(\d{2,5})\s*동?$/.exec(String(t || '').trim()) || [])[1];
let told = false, found = 0;
for (const s of SITES) {
  const x = s.ring.map(p => p[0]), y = s.ring.map(p => p[1]), box = [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]; let all = [];
  for (let p = 1; ; p++) { const a = await ask(box, p); all.push(...a.list); if (!a.more || p > 9) break; }
  const mine = all.map(f => { const g = f.geometry, r = g.type === 'MultiPolygon' ? g.coordinates[0][0] : g.coordinates[0]; return { p: f.properties, r, a: area(r), c: r.reduce((o, q) => [o[0] + q[0] / r.length, o[1] + q[1] / r.length], [0, 0]) }; }).filter(f => inside(f.c, s.ring));
  if (!told && all.length) { told = true; console.log('속성 칸: ' + Object.keys(all[0].properties).join(', ')); }
  const big = mine.filter(f => f.a > 150); found += big.length > 0;
  // 어느 칸에 동 번호가 있는지 모르므로 다 본다.
  const want = new Map(s.dongs.map(d => [digits(d[0]) || d[0], d])), hit = new Map();
  for (const f of big) for (const v of Object.values(f.p)) { const d = want.get(digits(v)); if (d && !hit.has(d[0])) hit.set(d[0], [d, f]); }
  console.log(`\n${s.name}: 네모 안 ${all.length}개, 터 안 ${mine.length}개, 그 가운데 150㎡ 넘는 것 ${big.length}개 (대장의 동 ${s.dongs.length}개)`);
  console.log(`  동 번호가 맞은 것 ${hit.size}개` + (hit.size ? ': ' + [...hit.values()].map(([d, f]) => `${d[0]} 대장 ${d[1]}㎡ / 모양 ${Math.round(f.a)}㎡`).join(', ') : ''));
  for (const f of big.slice(0, 2)) console.log('  보기: ' + hide(JSON.stringify(f.p)).slice(0, 500));
}
console.log(`\n네 곳 가운데 ${found}곳에 건물 모양이 있어요. 받은 모양은 저장하지 않았어요.`);
