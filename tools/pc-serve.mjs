#!/usr/bin/env node
// 이 PC에서 gov/ 와 base/ 의 지도 조각만 사이트에 내보낸다. Node 20 이상과 Tailscale 이 있어야 한다.
//   node tools/pc-serve.mjs on      켜기. 이 창을 닫거나 Ctrl+C 를 누르면 꺼진다.
//   node tools/pc-serve.mjs off     다른 창에서 끄기
//   node tools/pc-serve.mjs check   켜져 있는지, 조각만 나가는지 보기
// 읽기만 하고, 저장소의 파일은 where.json(바깥 주소) 하나만 고친다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const opt = Object.fromEntries(process.argv.filter(a => a.startsWith('--')).map(a => a.slice(2).split('=')));
const cmd = process.argv[2], ROOT = fs.realpathSync(opt.root || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const PORT = +(opt.port || 8787), DAY = +(opt.gb || 5) * 1e9, SITE = 'https://yxshadxw.github.io', NOTE = path.join(os.tmpdir(), 'dongne-pc-serve.json');
const stop = m => { console.error('\n멈춤: ' + m); process.exit(1); };
const local = p => fetch(`http://127.0.0.1:${PORT}/${p}`, { headers: { origin: SITE }, signal: AbortSignal.timeout(3000) });
const note = () => { try { return JSON.parse(fs.readFileSync(NOTE, 'utf8')); } catch { return null; } };

// ---- 내보내기: 이름이 "숫자_숫자….bin" 꼴인 조각 말고는 어떤 주소도 받지 않는다.
const NAME = /^\/(gov|base)\/(\d{1,5}_\d{1,5}(?:\.[a-z0-9]{1,12})?\.bin)$/;
function serve(id) {
  let day = '', sent = 0, busy = 0, count = 0;
  const say = (r, code, h = {}) => { r.writeHead(code, { 'content-length': 0, ...h }); r.end(); };
  const s = http.createServer({ maxHeaderSize: 8192, requestTimeout: 15000 }, (q, r) => {
    r.setHeader('access-control-allow-origin', SITE); r.setHeader('vary', 'Origin'); r.setHeader('x-content-type-options', 'nosniff');
    // 중간에 있는 서비스는 사본을 두지 말라는 뜻. 보는 사람의 브라우저만 하루 갖고 있는다.
    r.setHeader('cache-control', 'private, no-store');
    if (q.method !== 'GET') return say(r, 405, { allow: 'GET' });
    if (q.headers.origin !== SITE) return say(r, 403);
    const p = (q.url || '').split('?')[0];
    if (p === '/alive') { r.setHeader('x-run', id); return r.end('dongne'); }
    const m = NAME.exec(p); if (!m) return say(r, 404);
    const f = path.join(ROOT, m[1], m[2]); let st;
    try { st = fs.lstatSync(f); } catch { return say(r, 404); }
    if (!st.isFile() || fs.realpathSync(path.dirname(f)) !== path.join(ROOT, m[1])) return say(r, 404);
    const now = new Date().toDateString(); if (now !== day) { day = now; sent = 0; }
    // 한꺼번에 몰리거나 하루 몫을 넘으면 받지 않는다. 사이트는 GitHub 자료로 넘어간다.
    if (busy >= 40 || sent + st.size > DAY) return say(r, 503);
    busy++; sent += st.size; count++;
    r.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': st.size, 'cache-control': 'private, max-age=86400' });
    const g = fs.createReadStream(f); g.on('error', () => r.destroy()); r.on('close', () => { busy--; g.destroy(); }); g.pipe(r);
    if (process.stdout.isTTY) process.stdout.write(`\r조각 ${count}개, 오늘 ${(sent / 1e6).toFixed(1)}MB 내보냄   `);
  });
  s.maxConnections = 200;
  return new Promise((ok, no) => s.once('error', no).listen(PORT, '127.0.0.1', () => ok(s)));
}

// ---- 바깥 주소: Tailscale Funnel
function ts() {
  for (const p of [opt.tailscale, 'tailscale', 'C:\\Program Files\\Tailscale\\tailscale.exe'].filter(Boolean)) { const r = spawnSync(p, ['status', '--json'], { encoding: 'utf8', windowsHide: true }); if (!r.error) { try { return { exe: p, st: JSON.parse(r.stdout) }; } catch { return { exe: p, st: {} }; } } }
  return null;
}

if (cmd === 'on') {
  if (!fs.existsSync(path.join(ROOT, 'gov', 'index.json')) || !fs.existsSync(path.join(ROOT, 'base', 'index.json'))) stop('이 저장소에 gov/ 와 base/ 가 없어요. git pull 을 먼저 해 주세요.');
  const t = ts();
  if (!t) stop('Tailscale 이 없어요. 설치는 사용자에게 먼저 물어봐 주세요.');
  if (t.st.BackendState !== 'Running' || !t.st.Self?.DNSName) stop('Tailscale 에 로그인되어 있지 않아요. 로그인은 사용자가 직접 해야 해요.');
  const host = t.st.Self.DNSName.replace(/\.$/, '').toLowerCase(), home = `https://${host}/`, id = crypto.randomUUID();
  if (!/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(host)) stop('바깥 주소를 알아보지 못했어요.');
  try { await serve(id); } catch (e) { stop(e.code === 'EADDRINUSE' ? `${PORT}번 문을 이미 쓰고 있어요. 벌써 켜 둔 것이면 off 로 끄고 다시 해 주세요.` : e.message); }
  // 앞에 띄워 두는 방식이라 이 창이 닫히면 바깥 주소도 닫힌다.
  const tun = spawn(t.exe, ['funnel', String(PORT)], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  fs.writeFileSync(NOTE, JSON.stringify({ pid: process.pid, id, port: PORT }));
  let over = false;
  const end = code => { if (over) return; over = true; try { tun.kill(); } catch {} try { if (note()?.id === id) fs.unlinkSync(NOTE); } catch {} process.exit(code); };
  for (const g of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(g, () => { console.log('\n껐어요.'); end(0); });
  for (const o of [tun.stdout, tun.stderr]) o.on('data', b => process.stdout.write('[Tailscale] ' + b));
  tun.on('error', e => { console.error('\n멈춤: Tailscale 을 띄우지 못했어요. ' + e.message); end(1); });
  tun.on('exit', c => { if (!over) { console.error(`\n멈춤: 바깥 주소가 닫혔어요 (${c}). 위에 나온 글을 보여 주세요.`); end(1); } });
  const w = path.join(ROOT, 'where.json'); let was = ''; try { was = JSON.parse(fs.readFileSync(w, 'utf8')).home; } catch {}
  if (was !== home) fs.writeFileSync(w, JSON.stringify({ home }) + '\n');
  console.log(`PC 안의 서버를 켰어요. 하루 ${DAY / 1e9}GB까지만 내보내요. [Tailscale] 줄에 아래 주소가 나오면 바깥에서도 열린 거예요.\n바깥 주소: ${home}\n` + (was === home ? '사이트가 이미 이 주소를 알고 있어요.' : 'where.json 에 새 주소를 적었어요. 이 파일 하나만 올려 주세요.') + '\n끄려면 이 창을 닫거나 Ctrl+C 를 눌러 주세요.');
} else if (cmd === 'off') {
  const n = note(); let run = '';
  try { run = (await local('alive')).headers.get('x-run'); } catch {}
  if (!run) console.log('켜져 있지 않아요.');
  else if (n?.id !== run) stop(`${PORT}번 문을 쓰는 것이 이 도구가 켠 것인지 알 수 없어 그대로 두었어요.`);
  else { if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(n.pid), '/T', '/F'], { windowsHide: true }); else process.kill(n.pid); await new Promise(f => setTimeout(f, 800)); try { await local('alive'); stop('아직 켜져 있어요. 켜 둔 창을 직접 닫아 주세요.'); } catch { try { fs.unlinkSync(NOTE); } catch {} console.log('껐어요. 사이트는 GitHub 자료로 넘어가요.'); } }
  const t = ts(); if (t) { const r = spawnSync(t.exe, ['funnel', 'status'], { encoding: 'utf8', windowsHide: true }); console.log('[Tailscale] ' + ((r.stdout || '') + (r.stderr || '')).trim()); }
} else if (cmd === 'check') {
  const one = d => fs.readdirSync(path.join(ROOT, d)).find(f => NAME.test(`/${d}/${f}`)), bad = [];
  const raw = (p, o = {}) => new Promise((ok, no) => http.request({ host: '127.0.0.1', port: PORT, path: p, method: o.m || 'GET', headers: o.h || { origin: SITE } }, r => { const b = []; r.on('data', x => b.push(x)).on('end', () => ok({ s: r.statusCode, b: Buffer.concat(b) })); }).on('error', no).end());
  try { await raw('/alive'); } catch { stop('켜져 있지 않아요.'); }
  for (const d of ['gov', 'base']) { const f = one(d), r = await raw(`/${d}/${f}?d=1`); if (r.s !== 200 || !r.b.equals(fs.readFileSync(path.join(ROOT, d, f)))) bad.push(`${d}/${f} 이(가) 제대로 안 나가요 (${r.s})`); }
  for (const p of ['/', '/gov/', '/gov/index.json', '/README.md', '/.git/config', '/gov/../README.md', '/gov/..%2fREADME.md', '/gov/..\\README.md', '//gov/1_1.bin', '/C:/Windows/win.ini', '/gov/1_1.bin:x', '/gov/1_1.kr.bin%00', '/tools/pc-serve.mjs', 'http://x/README.md']) { const r = await raw(p); if (r.s !== 404 || r.b.length) bad.push(`막혀야 할 ${p} 이(가) ${r.s}`); }
  for (const m of ['POST', 'PUT', 'DELETE', 'HEAD', 'OPTIONS']) { const r = await raw('/alive', { m }); if (r.s !== 405) bad.push(`${m} 이(가) ${r.s}`); }
  for (const h of [{}, { origin: 'https://example.com' }]) { const r = await raw(`/gov/${one('gov')}`, { h }); if (r.s !== 403) bad.push(`다른 사이트의 요청이 ${r.s}`); }
  if (bad.length) stop(bad.join('\n'));
  console.log('좋아요. 지도 조각만 나가고, 다른 파일과 다른 사이트의 요청은 막혀요.');
} else stop('on, off, check 가운데 하나를 적어 주세요.');
