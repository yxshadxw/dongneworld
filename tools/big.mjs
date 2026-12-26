#!/usr/bin/env node
// 너무 커서 GitHub 사이트에는 넣지 않은 자료를 이 PC의 저장소 폴더에만 받아 둔다. Node 20 이상이면 되고 설치할 것은 없다.
//   node tools/big.mjs get      받기. 받은 폴더(이름이 big으로 끝남)는 git이 건너뛰니 올라가지 않는다.
//   node tools/big.mjs check    잘 받아졌는지 보기
//   node tools/big.mjs pack <폴더> <파일>   폴더 하나를 받기용 파일 하나로 묶기 (만드는 쪽에서 쓴다)
// 사이트(tools/pc-serve.mjs)를 켜 둔 채 받았으면 한 번 껐다 켜야 새 폴더가 나간다.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stop = m => { console.error('\n멈춤: ' + m); process.exit(1); };
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const PACKS = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'big.json'), 'utf8'));
const mb = n => (n / 1e6).toFixed(0) + 'MB';

/** 묶음: 머리글 길이(4바이트), 머리글 JSON { date, list: [[이름, 길이], …] }, 조각들 */
function pack(dir, out) {
  const ix = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  const body = ix.cells.map(k => fs.readFileSync(path.join(dir, k + '.bin')));
  const head = Buffer.from(JSON.stringify({ date: ix.date, list: ix.cells.map((k, i) => [k, body[i].length]) })), n = Buffer.alloc(4);
  n.writeUInt32LE(head.length);
  const all = Buffer.concat([n, head, ...body]); fs.writeFileSync(out, all);
  console.log(JSON.stringify({ dir: path.basename(dir), size: all.length, sha256: sha(all) }));
}
function open(b) {
  const n = b.readUInt32LE(0), { date, list } = JSON.parse(b.toString('utf8', 4, 4 + n)); let at = 4 + n;
  return { date, list: list.map(([k, len]) => { if (!/^\d{1,5}_\d{1,5}$/.test(k)) stop('이상한 조각 이름이 있어요.'); at += len; return [k, b.subarray(at - len, at)]; }), end: at };
}
function good(p) {
  try {
    const d = path.join(root, p.dir), ix = JSON.parse(fs.readFileSync(path.join(d, 'index.json'), 'utf8'));
    return ix.from === p.sha256 && ix.cells.every(k => fs.existsSync(path.join(d, k + '.bin'))) && ix.cells.length;
  } catch { return 0; }
}
async function get(p) {
  if (!/^[a-z]+big$/.test(p.dir)) stop('폴더 이름이 이상해요.');
  if (good(p)) return console.log(`${p.what}: 이미 있어요.`);
  const f = fs.statfsSync(root), free = f.bavail * f.bsize;
  if (free < p.size * 3 + 1e9) stop(`디스크에 빈자리가 모자라요. ${mb(p.size * 3 + 1e9)}쯤 필요한데 ${mb(free)} 남았어요.`);
  console.log(`${p.what}: ${mb(p.size)} 받는 중`);
  const r = await fetch(p.url); if (!r.ok) stop(`받지 못했어요 (${r.status}). 잠시 뒤에 다시 해 주세요.`);
  const got = []; let n = 0, told = 0;
  for await (const c of r.body) { got.push(c); n += c.length; if (n - told > 5e7) { told = n; console.log(`  ${mb(n)} / ${mb(p.size)}`); } }
  const b = Buffer.concat(got); if (b.length !== p.size || sha(b) !== p.sha256) stop('받은 파일이 원래 것과 달라요. 다시 해 주세요.');
  const { date, list, end } = open(b); if (end !== b.length) stop('파일이 끊겼어요.');
  // 다 푼 다음에 이름을 바꿔, 도중에 꺼져도 반쪽짜리가 남지 않게 한다.
  const d = path.join(root, p.dir), t = d + '.part'; fs.rmSync(t, { recursive: true, force: true }); fs.mkdirSync(t);
  for (const [k, v] of list) fs.writeFileSync(path.join(t, k + '.bin'), v);
  fs.writeFileSync(path.join(t, 'index.json'), JSON.stringify({ date, from: p.sha256, cells: list.map(l => l[0]) }));
  fs.rmSync(d, { recursive: true, force: true }); fs.renameSync(t, d);
  console.log(`  조각 ${list.length}개를 ${p.dir} 폴더에 두었어요.`);
}
const [cmd, a, b] = process.argv.slice(2);
if (cmd === 'pack') pack(a, b);
else if (cmd === 'get') { for (const p of PACKS) await get(p); console.log('\n다 받았어요. 사이트를 켜 두었다면 한 번 껐다 켜 주세요.'); }
else if (cmd === 'check') { let bad = 0; for (const p of PACKS) { const n = good(p); console.log(`${p.what}: ${n ? `좋아요 (조각 ${n}개)` : '없거나 모자라요'}`); bad ||= !n; } if (bad) stop('get 으로 받아 주세요.'); }
else stop('get, check 가운데 하나를 적어 주세요.');
