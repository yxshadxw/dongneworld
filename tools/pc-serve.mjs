#!/usr/bin/env node
// 이 PC에서 동네월드 사이트를 통째로 열어, 나온 주소로 휴대폰 같은 곳에서 들어올 수 있게 한다.
// Node 20 이상과 cloudflared 가 있어야 한다. 계정이나 로그인은 필요 없다.
//   node tools/pc-serve.mjs on        켜기. 이 창을 닫거나 Ctrl+C 를 누르면 꺼진다. 켤 때마다 주소가 바뀐다.
//   node tools/pc-serve.mjs address   지금 주소 보기 (켜지는 중이면 기다린다)
//   node tools/pc-serve.mjs check     사이트 파일만 나가는지 보기
//   node tools/pc-serve.mjs off       다른 창에서 끄기
// 저장소의 파일은 읽기만 한다. cloudflared 의 기존 설정(.cloudflared)은 읽지도 고치지도 않는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const opt = Object.fromEntries(process.argv.filter(a => a.startsWith('--')).map(a => { const [k, ...v] = a.slice(2).split('='); return [k, v.join('=')]; }));
const cmd = process.argv[2], ROOT = fs.realpathSync(opt.root || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const PORT = +(opt.port || 8787), DAY = +(opt.gb || 5) * 1e9, TMP = path.join(os.tmpdir(), 'dongne-pc-serve'), NOTE = path.join(TMP, 'on.json');
const stop = m => { console.error('\n멈춤: ' + m); process.exit(1); };
const note = () => { try { return JSON.parse(fs.readFileSync(NOTE, 'utf8')); } catch { return null; } };
const nap = ms => new Promise(f => setTimeout(f, ms));

// ---- 내보내도 되는 파일. 여기에 없는 이름은 무엇이든 "없음"으로 답한다.
const TOP = { 'index.html': 'text/html; charset=utf-8', 'app.js': 0, 'atlas.js': 0, 'gov.js': 0, 'map.js': 0, 'packs.js': 0, 'viewer.js': 0, 'where.js': 0, 'worker.js': 0, 'dongne.wasm': 'application/wasm', 'dongne-live.wasm': 'application/wasm', 'index.json': 1, 'map.json': 1, 'where.json': 1 };
// 조각 폴더는 번호표(index.json)가 있는 것을 알아서 찾는다. 그 안에서도 숫자 이름의 조각만 나간다.
const DIRS = ['tiles', ...fs.readdirSync(ROOT, { withFileTypes: true }).filter(d => d.isDirectory() && /^[a-z]+$/.test(d.name) && d.name !== 'tiles' && fs.existsSync(path.join(ROOT, d.name, 'index.json'))).map(d => d.name)];
const PIECE = /^\/([a-z]+)\/(index\.json|\d{1,5}_\d{1,5}(?:\.[a-z0-9]{1,12})?\.bin)$/;
function find(p) {
  if (p === '/') p = '/index.html';
  const m = PIECE.exec(p), top = p.slice(1); let f, type;
  if (m && DIRS.includes(m[1])) { f = path.join(ROOT, m[1], m[2]); type = m[2].endsWith('.json') ? 1 : 'application/octet-stream'; }
  else if (Object.hasOwn(TOP, top)) { f = path.join(ROOT, top); type = TOP[top]; } else return null;
  try { const st = fs.lstatSync(f); return st.isFile() && fs.realpathSync(path.dirname(f)) === path.dirname(f) ? { f, st, type: type === 0 ? 'text/javascript; charset=utf-8' : type === 1 ? 'application/json' : type } : null; } catch { return null; }
}
function serve(id) {
  let day = '', sent = 0, busy = 0, count = 0;
  const small = new Map();   // 화면 파일은 눌러 담아 두고 쓴다. 조각(.bin)은 그대로 흘려보낸다.
  const press = it => { const k = it.f + it.st.mtimeMs + it.st.size; if (!small.has(k)) small.set(k, new Promise((ok, no) => fs.readFile(it.f, (e, b) => e ? no(e) : zlib.gzip(b, { level: 6 }, (e2, z) => e2 ? no(e2) : ok(z))))); return small.get(k); };
  const s = http.createServer({ maxHeaderSize: 16384, requestTimeout: 15000 }, async (q, r) => {
    // private: 중간의 Cloudflare 는 사본을 두지 않고, 보는 사람의 브라우저만 갖고 있는다.
    const h = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex, nofollow' };
    const say = (code, t, more) => { const b = Buffer.from(t); r.writeHead(code, { ...h, 'content-type': 'text/plain; charset=utf-8', 'content-length': b.length, ...more }); r.end(q.method === 'HEAD' ? undefined : b); };
    if (q.method !== 'GET' && q.method !== 'HEAD') return say(405, '', { allow: 'GET, HEAD' });
    const [p, query] = (q.url || '').split('?');
    if (p === '/alive') return say(200, 'dongne', { 'x-run': id });
    const it = find(p); if (!it) return say(404, '없는 주소예요.');
    const now = new Date().toDateString(); if (now !== day) { day = now; sent = 0; }
    if (sent > DAY) return say(503, '오늘 보낼 수 있는 양을 다 썼어요. 내일 다시 열려요.');
    if (busy >= 120) return say(503, '지금 사람이 많아요. 잠시 뒤에 다시 열어 주세요.', { 'retry-after': '5' });
    busy++; r.on('close', () => busy--);
    h['content-type'] = it.type; h['cache-control'] = query ? 'private, max-age=86400' : 'private, no-cache';
    try {
      const zip = !it.f.endsWith('.bin') && /\bgzip\b/.test(q.headers['accept-encoding'] || ''), z = zip && await press(it), n = z ? z.length : it.st.size;
      if (!it.f.endsWith('.bin')) h.vary = 'Accept-Encoding';
      r.writeHead(200, { ...h, 'content-length': n, ...(z && { 'content-encoding': 'gzip' }) });
      if (q.method === 'HEAD') return r.end();
      sent += n; count++;
      if (z) r.end(z); else { const g = fs.createReadStream(it.f); g.on('error', () => r.destroy()); r.on('close', () => g.destroy()); g.pipe(r); }
      if (process.stdout.isTTY) process.stdout.write(`\r파일 ${count}개, 오늘 ${(sent / 1e6).toFixed(1)}MB 보냄   `);
    } catch { r.destroy(); }
  });
  s.maxConnections = 300;
  return new Promise((ok, no) => s.once('error', no).listen(PORT, '127.0.0.1', () => ok(s)));
}

// ---- 바깥 주소: Cloudflare 임시 주소(quick tunnel)
function cloudflared() {
  const e = process.env, W = 'cloudflared\\cloudflared.exe';
  for (const p of [opt.cloudflared, 'cloudflared', e.LOCALAPPDATA && path.join(e.LOCALAPPDATA, 'dongne\\cloudflared.exe'), e['ProgramFiles(x86)'] && path.join(e['ProgramFiles(x86)'], W), e.ProgramFiles && path.join(e.ProgramFiles, W), e.LOCALAPPDATA && path.join(e.LOCALAPPDATA, 'Microsoft\\WinGet\\Links\\cloudflared.exe')].filter(Boolean)) if (!spawnSync(p, ['--version'], { windowsHide: true }).error) return p;
  return null;
}

if (cmd === 'on') {
  const lack = [...Object.keys(TOP), ...DIRS].filter(n => !fs.existsSync(path.join(ROOT, n)));
  if (lack.length) stop(`저장소에 없는 것이 있어요: ${lack.join(', ')}. git pull 을 먼저 해 주세요.`);
  const exe = cloudflared(); if (!exe) stop('cloudflared 가 없어요. 설치는 사용자에게 먼저 물어봐 주세요.');
  const id = crypto.randomUUID();
  try { await serve(id); } catch (e) { stop(e.code === 'EADDRINUSE' ? `${PORT}번 문을 이미 쓰고 있어요. 벌써 켜 둔 것이면 address 로 주소를 보거나 off 로 꺼 주세요.` : e.message); }
  fs.mkdirSync(TMP, { recursive: true });
  // 쓰던 터널 설정이 섞이지 않게 우리 설정 파일을 따로 주고, 터널 환경 변수도 빼고 띄운다.
  const conf = path.join(TMP, 'config.yml'); fs.writeFileSync(conf, 'no-autoupdate: true\n');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^TUNNEL_/i.test(k)));
  const tun = spawn(exe, ['tunnel', '--config', conf, '--no-autoupdate', '--url', `http://127.0.0.1:${PORT}`, ...(opt.quick ? ['--quick-service', opt.quick] : [])], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
  fs.writeFileSync(NOTE, JSON.stringify({ pid: process.pid, id }));
  let over = false, home = '', log = '', told = false;
  const end = code => { if (over) return; over = true; try { tun.kill(); } catch {} try { if (note()?.id === id) fs.unlinkSync(NOTE); } catch {} process.exit(code); };
  for (const g of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(g, () => { console.log('\n껐어요. 이 주소는 다시 쓰이지 않아요.'); end(0); });
  const fail = m => { if (over) return; console.error(`\n멈춤: ${m}\n${log.split('\n').slice(-12).join('\n')}`); end(1); };
  tun.on('error', e => fail('cloudflared 를 띄우지 못했어요. ' + e.message)); tun.on('exit', c => fail(`바깥 주소가 닫혔어요 (${c}).`));
  const up = async () => {
    for (let i = 0; i < 20 && !over; i++) { await nap(3000); try { const r = await fetch(home + '/alive', { signal: AbortSignal.timeout(5000) }); if (r.headers.get('x-run') === id) { fs.writeFileSync(NOTE, JSON.stringify({ pid: process.pid, id, home })); console.log(`\n${'='.repeat(64)}\n\n   동네월드가 열렸어요. 휴대폰에서 이 주소를 열어 주세요.\n\n   ${home}\n\n${'='.repeat(64)}\n\n이 주소를 아는 사람은 누구나 열 수 있어요. 하루 ${DAY / 1e9}GB까지만 보내요.\n끄려면 이 창을 닫거나 Ctrl+C 를 눌러 주세요. 다시 켜면 주소가 바뀌어요.\n`); return; } } catch {} }
    fail(`주소(${home})는 받았는데 바깥에서 열리지 않아요.`);
  };
  for (const o of [tun.stdout, tun.stderr]) o.on('data', b => {
    log = (log + b).slice(-20000);
    home ||= /https:\/\/[a-z0-9-]+\.trycloudflare\.com(?![\w.-])/.exec(log.replaceAll('https://api.trycloudflare.com', ''))?.[0] || '';
    if (home && !told && /Registered tunnel connection/.test(log)) { told = true; up(); }
  });
  console.log('PC 안의 서버를 켰어요. 바깥 주소를 받는 중이에요. 1분쯤 걸릴 수 있어요.');
  setTimeout(() => { if (!told) fail('1분이 지나도 바깥 주소를 받지 못했어요.'); }, 60000);
} else if (cmd === 'address') {
  for (let i = 0; i < 45; i++) { const n = note(); if (n?.home) { console.log(n.home); process.exit(0); } if (!n && i > 4) stop('켜져 있지 않아요.'); await nap(2000); }
  stop('아직 주소가 나오지 않았어요. 켜 둔 창의 글을 봐 주세요.');
} else if (cmd === 'off') {
  const n = note(), run = async () => { try { return (await fetch(`http://127.0.0.1:${PORT}/alive`, { signal: AbortSignal.timeout(3000) })).headers.get('x-run'); } catch { return ''; } }, now = await run();
  if (!now) console.log('켜져 있지 않아요.');
  else if (n?.id !== now) stop(`${PORT}번 문을 쓰는 것이 이 도구가 켠 것인지 알 수 없어 그대로 두었어요.`);
  else {
    // 이 도구가 띄운 것과 그 아래의 cloudflared 만 끈다. 다른 cloudflared 는 건드리지 않는다.
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(n.pid), '/T', '/F'], { windowsHide: true }); else process.kill(n.pid);
    await nap(1000); if (await run()) stop('아직 켜져 있어요. 켜 둔 창을 직접 닫아 주세요.');
    try { fs.unlinkSync(NOTE); } catch {} console.log('껐어요. 그 주소는 이제 열리지 않아요.');
  }
} else if (cmd === 'check') {
  const bad = [], raw = (p, m = 'GET') => new Promise((ok, no) => http.request({ host: '127.0.0.1', port: PORT, path: p, method: m }, r => { const b = []; r.on('data', x => b.push(x)).on('end', () => ok({ s: r.statusCode, h: r.headers, b: Buffer.concat(b) })); }).on('error', no).end());
  try { await raw('/alive'); } catch { stop('켜져 있지 않아요.'); }
  const good = [...Object.keys(TOP), ...DIRS.flatMap(d => fs.readdirSync(path.join(ROOT, d)).filter(f => PIECE.test(`/${d}/${f}`)).slice(0, 2).map(f => `${d}/${f}`))];
  for (const f of good) { const r = await raw(`/${f}?d=1`); if (r.s !== 200 || !r.b.equals(fs.readFileSync(path.join(ROOT, f)))) bad.push(`${f} 이(가) 제대로 안 나가요 (${r.s})`); if (!/private/.test(r.h['cache-control'])) bad.push(`${f} 에 사본 금지 표시가 없어요`); }
  for (const p of ['/README.md', '/.git/config', '/.git/HEAD', '/.gitattributes', '/.github/workflows/pages.yml', '/tools/pc-serve.mjs', '/gov/', '/gov', '/tools/', '/gov/../README.md', '/gov/..%2f.git%2fconfig', '/gov/..\\.git\\config', '/..\\..\\', '//README.md', '/C:/Windows/win.ini', '/gov/1_1.bin:x', '/index.html:x', '/index.html%00', '/INDEX.HTML.', '/constructor', '/__proto__', 'http://x/README.md']) { const r = await raw(p); if (r.s !== 404) bad.push(`막혀야 할 ${p} 이(가) ${r.s}`); }
  for (const m of ['POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH']) { const r = await raw('/', m); if (r.s !== 405) bad.push(`${m} 이(가) ${r.s}`); }
  if (bad.length) stop(bad.join('\n'));
  console.log(`좋아요. 사이트 파일만 나가고 다른 파일은 막혀요. (본 파일 ${good.length}개)`);
} else stop('on, address, check, off 가운데 하나를 적어 주세요.');
