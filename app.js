{
const $ = id => document.getElementById(id), D = document.documentElement;
const SIZES = [[256, '256m'], [512, '512m'], [768, '768m'], [1024, '1km']];
let st = { lon: 127.1003, lat: 37.5118, size: 512, hanok: false, name: '' };
try { Object.assign(st, JSON.parse(localStorage.getItem('dongne') || '{}')); } catch {}
let map, viewer, made = null, busy = false, dirty = 0, live = false, worker, waiting = {};
const LIVE = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/?list-type=2&prefix=release/&delimiter=/';

// ---------------------------------------------------------------- 고르기
const colors = () => {
  const dark = D.dataset.theme ? D.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches;
  const c = dark
    ? { out: '#12161c', land: '#20262f', green: '#24402f', water: '#1c3a58', road: '#3c4553', main: '#8a7434', edge: '#171c23', foot: '#333b48', build: '#39424f', halo: '#171c23', ink: '#eef1f5', dim: '#aab4c2' }
    : { out: '#dfe3e8', land: '#f3f4f1', green: '#cfe8bd', water: '#a5d3f0', road: '#ffffff', main: '#ffd968', edge: '#c9ced5', foot: '#e3e5e2', build: '#d8dbdf', halo: '#ffffff', ink: '#14181f', dim: '#4e5763' };
  return { ...c, pick: '#1746a2', pickFill: '#1746a22e', font: getComputedStyle(document.body).fontFamily };
};
function fit(c) { const r = Math.min(devicePixelRatio || 1, 2), w = c.clientWidth, h = c.clientHeight; if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); } return [w, h, r]; }
let asked = false;
function redraw() { if (!asked) { asked = true; requestAnimationFrame(() => { asked = false; paint(); }); } }
function paint() {
  if (!map || $('pick').hidden) return;
  const c = $('map'), [w, h, r] = fit(c);
  map.draw(c.getContext('2d'), w, h, r, colors(), st, st.size);
  for (const k of map.need()) if (!map.tiles.has(k)) { map.tiles.set(k, null); detail(k); }
}
async function detail(k) {
  if (typeof DecompressionStream === 'undefined') return;
  try {
    const b = await pack('', ...k.split('_').map(Number));
    const j = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).json();
    map.add(k, j[5]); redraw();
  } catch { /* 자세한 그림이 없어도 고르는 데는 지장이 없다 */ }
}
function keep() { try { localStorage.setItem('dongne', JSON.stringify(st)); } catch {} window.claude?.hot?.snapshot?.(() => st); }
function choose(lon, lat, name) {
  st.lon = lon; st.lat = lat;
  const n = name ? { t: name } : map.near(lon, lat);
  st.name = n ? n.t : '우리 동네';
  $('spot').textContent = n ? (name ? n.t : `${n.t} 근처`) : '고른 곳';
  check(); keep(); redraw();
}
function check() {
  const ok = live || map.inside(st.lon, st.lat, st.size);
  $('make').disabled = !ok;
  $('hint').textContent = ok ? '네모 안이 마인크래프트 월드가 돼요. 다른 곳을 누르면 옮겨져요.' : '지금은 서울 안쪽만 만들 수 있어요. 네모를 조금 안으로 옮겨 주세요.';
}
// 손가락 하나는 옮기기, 둘은 확대, 톡 치면 고르기
function gestures(el, on) {
  const p = new Map(); let moved = 0, t0 = 0, many = false;
  el.addEventListener('pointerdown', e => { el.setPointerCapture?.(e.pointerId); p.set(e.pointerId, [e.clientX, e.clientY]); if (p.size === 1) { moved = 0; t0 = e.timeStamp; many = false; } else many = true; });
  el.addEventListener('pointermove', e => {
    const a = p.get(e.pointerId); if (!a) return;
    const b = [e.clientX, e.clientY], dx = b[0] - a[0], dy = b[1] - a[1]; moved += Math.abs(dx) + Math.abs(dy);
    if (p.size === 1) on.drag(dx, dy, e.buttons === 2 || e.shiftKey);
    else if (p.size === 2) { const o = [...p].find(q => q[0] !== e.pointerId)[1], was = Math.hypot(a[0] - o[0], a[1] - o[1]), now = Math.hypot(b[0] - o[0], b[1] - o[1]); on.pinch(now / (was || 1), (b[0] + o[0]) / 2, (b[1] + o[1]) / 2, dx / 2, dy / 2); }
    p.set(e.pointerId, b);
  });
  const end = e => { if (!p.delete(e.pointerId)) return; if (e.type === 'pointerup' && !many && !p.size && moved < 9 && e.timeStamp - t0 < 500) on.tap(e.clientX, e.clientY); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('wheel', e => { e.preventDefault(); on.pinch(Math.exp(-e.deltaY * .0015), e.clientX, e.clientY, 0, 0); }, { passive: false });
  el.addEventListener('contextmenu', e => e.preventDefault());
}
gestures($('map'), {
  drag: (x, y) => { map?.pan(x, y); redraw(); },
  pinch: (f, x, y, dx, dy) => { if (!map) return; map.pan(dx, dy); map.zoom(f, x, y); redraw(); },
  tap: (x, y) => { $('q').blur(); $('hits').hidden = true; if (!map) return; const p = map.at(x, y); choose(p.lon, p.lat); },
});
$('in').onclick = () => { map.zoom(1.7, map.w / 2, map.h / 2); redraw(); };
$('out').onclick = () => { map.zoom(1 / 1.7, map.w / 2, map.h / 2); redraw(); };
$('sizes').innerHTML = SIZES.map(([v, t]) => `<label><input type="radio" name="size" id="s-${v}" value="${v}"><span>${t}</span></label>`).join('');
$('sizes').onchange = e => { st.size = +e.target.value; frame(); check(); keep(); redraw(); };
$('hanok').onchange = e => { st.hanok = e.target.checked; keep(); };
// 네모가 화면에 알맞게 보이도록, 아래 창에 가리지 않는 곳에 둔다.
function frame() {
  const c = $('map'), w = c.clientWidth || 400, h = c.clientHeight || 700, wide = w >= 760, sheet = $('order').offsetHeight || 300;
  const room = wide ? Math.min(w - 480, h) : Math.min(w, h - sheet - 80);
  const k = Math.max(90, room * .55) / (st.size * map.meters(st.lat));
  map.w = w; map.h = h; map.see(st.lon, st.lat, k);
  if (wide) map.x -= 220 / map.k; else map.y += (sheet - 70) / 2 / map.k;
}
const KIND = ['역', '공원', '단지·학교', '건물'];
function search() {
  const q = $('q').value.trim(), ul = $('hits'); ul.replaceChildren(); ul.hidden = !q; if (!q) return;
  const li = (a, b, f) => { const l = document.createElement('li'), x = document.createElement('button'), s = document.createElement('span'); x.append(a); s.textContent = b; x.append(s); x.onclick = f; l.append(x); ul.append(l); };
  const pickIt = n => { ul.hidden = true; $('q').value = ''; $('q').blur(); choose(n.lon, n.lat, n.t); frame(); redraw(); };
  const r = map.find(q);
  r.forEach(n => li(n.t, KIND[n.k], () => pickIt(n)));
  if (live) li(`"${q}" 주소로 찾기`, '전국', async () => {
    try { const j = await (await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=kr&accept-language=ko&q=' + encodeURIComponent(q))).json(); if (!j[0]) throw 0; pickIt({ lon: +j[0].lon, lat: +j[0].lat, t: q }); } catch { ul.replaceChildren(); const p = document.createElement('p'); p.textContent = '찾지 못했어요. 다른 이름으로 찾아 보세요.'; ul.append(p); }
  });
  else if (!r.length) { const p = document.createElement('p'); p.textContent = '서울 안에서 찾지 못했어요. 역 이름으로 찾아 보세요.'; ul.append(p); }
}
$('q').oninput = search; $('q').onfocus = search;
$('q').onkeydown = e => { if (e.key === 'Enter') $('hits').querySelector('button')?.click(); if (e.key === 'Escape') { $('q').value = ''; search(); } };

// ---------------------------------------------------------------- 만들기
let spoke = false, inline = false;
const setup = () => ({ t: 'init', base: new URL('.', document.baseURI).href, step: map.d.step, bbox: map.d.bbox, live });
// 일꾼을 따로 띄울 수 없는 화면에서는 같은 엔진을 이 화면에서 바로 돌린다.
async function here(m) {
  if (typeof Engine === 'undefined') await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'worker.js?v=4'; s.onload = ok; s.onerror = () => no(new Error('엔진을 불러오지 못했어요.')); document.head.append(s); });
  Engine.init(setup());
  if (m.t === 'zip') return { z: Engine.zip(m.name, m.kind) };
  return Engine.make(m.order, (s, p) => { $('ws').textContent = s; $('lane').firstChild.style.width = Math.round(p * 100) + '%'; });
}
function talk() {
  worker = new Worker('worker.js?v=4');
  worker.onmessage = ({ data: m }) => {
    spoke = true;
    if (m.t === 'say') { $('ws').textContent = m.s; $('lane').firstChild.style.width = Math.round(m.p * 100) + '%'; }
    else if (m.t === 'err') { const f = waiting.no; waiting = {}; f?.(new Error(m.s)); }
    else { const f = waiting.ok; waiting = {}; f?.(m); }
  };
  worker.onerror = e => { const f = waiting.no; waiting = {}; worker = null; if (!spoke) inline = true; f?.(new Error(e.message || '만드는 중에 멈췄어요. 크기를 줄여서 다시 해 보세요.')); };
  worker.postMessage(setup());
}
async function ask(m) {
  if (!inline) try {
    return await new Promise((ok, no) => { waiting = { ok, no }; if (!worker) talk(); worker.postMessage(m); });
  } catch (e) { if (spoke) throw e; inline = true; }
  return here(m);
}
$('make').onclick = async () => {
  if (busy) return; busy = true;
  $('wt').textContent = `${st.name || '이 동네'} 짓는 중`; $('ws').textContent = '준비하는 중'; $('lane').firstChild.style.width = '3%'; $('wait').hidden = false;
  try {
    const r = await ask({ t: 'make', order: { lat: st.lat, lon: st.lon, size: st.size, hanok: st.hanok } });
    $('ws').textContent = '화면에 올리는 중'; $('lane').firstChild.style.width = '96%';
    await new Promise(f => setTimeout(f, 30));
    show(r);
  } catch (e) { $('hint').textContent = e.message; $('make').disabled = false; }
  $('wait').hidden = true; busy = false;
};

// ---------------------------------------------------------------- 둘러보기
function show(r) {
  $('pick').hidden = true; $('see').hidden = false;
  made = r.info;
  $('where').children[0].textContent = st.name || '우리 동네';
  $('where').children[1].textContent = `건물 ${made.buildings}채, 간판 ${made.signs}개`;
  const guess = made.invented > 0 && made.filled || [];
  $('est').hidden = !guess.length; $('see').classList.toggle('est', guess.length > 0); $('est').open = false;
  $('est').children[0].textContent = `이 중 ${made.invented}채는 지도에 없어 추정`;
  $('est').children[1].lastElementChild.replaceChildren(...guess.map(f => Object.assign(document.createElement('li'), { textContent: `${f.name} ${f.count}채` })));
  $('name').value = st.name || '우리 동네';
  if (!viewer) {
    const gl = $('gl').getContext('webgl', { antialias: true, powerPreference: 'high-performance' });
    const phone = matchMedia('(pointer:coarse)').matches;
    const font = '"IBM Plex Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
    try {
      if (!gl) throw 0;
      viewer = new Viewer(gl, (t, m) => atlas(t, m, (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }), font), { far: phone ? 90 : 150, shadow: phone ? 2048 : 4096 });
    } catch { viewer = null; }
    $('night').hidden = $('walk').hidden = !viewer; $('stick').hidden = true;
    // 3D를 못 그리는 브라우저에서도 월드는 받을 수 있다.
    if (!viewer) { clearTimeout(tipT); $('tip').textContent = '월드는 다 만들었어요. 이 브라우저에서는 3D로 볼 수 없으니 바로 받아 주세요.'; $('tip').hidden = false; return; }
    if (!heard) { heard = true; $('gl').addEventListener('webglcontextlost', e => { e.preventDefault(); viewer = null; $('night').hidden = $('walk').hidden = $('stick').hidden = true; tip('화면 메모리가 모자라 3D를 껐어요. 월드는 그대로 받을 수 있어요.'); }); }
  }
  viewer.tall = $('gl').clientWidth < $('gl').clientHeight;
  viewer.load(r); mode(false); setNight(viewer.night > .5);
  dirty = 2; loop();
}
let tipT, heard = false; function tip(s) { $('tip').textContent = s; $('tip').hidden = false; clearTimeout(tipT); tipT = setTimeout(() => $('tip').hidden = true, 5000); }
const keys = new Set(); let stick = [0, 0], last = 0, running = false;
function loop(now) {
  if ($('see').hidden || !viewer) { running = false; return; }
  if (now === undefined) { if (running) return; running = true; last = 0; return requestAnimationFrame(loop); }
  const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
  if (viewer.cam.mode === 'walk') {
    const k = (a, b) => keys.has(a) || keys.has(b) ? 1 : 0, x = stick[0] + k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), z = -stick[1] + k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), run = keys.has('ShiftLeft') ? 2.4 : 1;
    if (x || z) { viewer.step(x * 6 * run * dt, z * 6 * run * dt); dirty = 2; }
  }
  if (dirty > 0) { const [w, h, r] = fit($('gl')); viewer.draw(Math.round(w * r), Math.round(h * r)); dirty--; }
  requestAnimationFrame(loop);
}
function slide(dx, dy) { const c = viewer.cam, s = c.dist * .0016, sn = Math.sin(c.yaw), cs = Math.cos(c.yaw), a = dx * s, b = dy * s * 1.4; c.at[0] = Math.min(made.w, Math.max(0, c.at[0] + cs * a - sn * b)); c.at[2] = Math.min(made.d, Math.max(0, c.at[2] + sn * a + cs * b)); }
gestures($('gl'), {
  drag(x, y, pan) { if (!viewer) return; const c = viewer.cam; if (c.mode === 'walk') { c.yaw += x * .005; c.pitch = Math.max(-1.4, Math.min(1.4, c.pitch + y * -.005)); } else if (pan) slide(x, y); else { c.yaw += x * .006; c.pitch = Math.max(.06, Math.min(1.5, c.pitch + y * .005)); } dirty = 2; },
  pinch(f, x, y, dx, dy) { if (!viewer || viewer.cam.mode === 'walk') return; slide(dx, dy); viewer.cam.dist = Math.max(25, Math.min(made.w * 2.2, viewer.cam.dist / f)); dirty = 2; },
  tap(x, y) { if (!viewer || viewer.cam.mode === 'walk') return; const c = $('gl'), p = viewer.pick(x / c.clientWidth * 2 - 1, 1 - y / c.clientHeight * 2); if (p) { viewer.walk(p[0], p[2]); mode(true); } },
});
function mode(walk) {
  if (walk && viewer.cam.mode !== 'walk') viewer.walk();
  if (!walk) viewer.home();
  $('walk').textContent = walk ? '하늘에서' : '걷기'; $('stick').hidden = !walk || !matchMedia('(pointer:coarse)').matches;
  tip(walk ? (matchMedia('(pointer:coarse)').matches ? '왼쪽 동그라미로 걷고, 화면을 밀어 둘러보세요.' : 'W A S D로 걷고, 끌어서 둘러보세요. Shift는 달리기예요.') : '밀어서 돌려 보고, 땅을 톡 치면 그 자리로 내려가요.');
  dirty = 2;
}
$('walk').onclick = () => mode(viewer.cam.mode !== 'walk');
function setNight(n) { viewer.night = n ? 1 : 0; $('night').textContent = n ? '낮' : '밤'; dirty = 2; }
$('night').onclick = () => setNight(viewer.night < .5);
$('back').onclick = () => { $('see').hidden = true; $('pick').hidden = false; redraw(); };
{ const s = $('stick'), k = s.firstElementChild; let id = null;
  const mv = e => { if (e.pointerId !== id) return; const r = s.getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / 46, y = (e.clientY - r.top - r.height / 2) / 46; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } stick = [x, y]; k.style.transform = `translate(${x * 40}px,${y * 40}px)`; };
  s.onpointerdown = e => { id = e.pointerId; s.setPointerCapture?.(id); mv(e); }; s.onpointermove = mv;
  s.onpointerup = s.onpointercancel = e => { if (e.pointerId === id) { id = null; stick = [0, 0]; k.style.transform = ''; } }; }
addEventListener('keydown', e => { if (/INPUT/.test(e.target.tagName)) return; keys.add(e.code); if (e.code === 'Escape') close(); }); addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
addEventListener('resize', () => { dirty = 2; redraw(); });
new MutationObserver(redraw).observe(D, { attributes: true, attributeFilter: ['data-theme'] }); matchMedia('(prefers-color-scheme:dark)').addEventListener?.('change', redraw);

// ---------------------------------------------------------------- 받기
let saver = null;
if (window.claude?.use) claude.use('downloads').then(d => { saver = d; how(); }).catch(() => {});
const framed = !!window.claude?.use;
const kind = () => $('k-bedrock').checked ? 2 : $('k-ferrite').checked ? 1 : 0;
function how() {
  $('how').textContent = [
    '자바판 1.21.4 이상에서 열려요. PC에서 압축을 풀어 나온 폴더를 .minecraft/saves에 넣으면 싱글플레이 목록에 보여요. 간판과 소품이 가장 세밀해요.',
    '압축을 풀어 ferrite-server convert anvil-to-fworld로 바꿔 쓰세요. 간판과 난간은 서버가 아직 읽지 못해 블록만 보일 수 있어요.',
    '폰, 태블릿, 윈도우의 마인크래프트(1.21.60 이상)용이에요. 받은 파일을 누르면 마인크래프트가 열리면서 월드가 들어가요. 얇은 소품은 블록과 표지판으로 바꿔 담았어요.',
  ][kind()];
}
if (matchMedia('(pointer:coarse)').matches) $('k-bedrock').checked = true;
$('kinds').onchange = how;
function close() { $('take').hidden = $('cover').hidden = true; }
$('get').onclick = () => { $('take').hidden = $('cover').hidden = false; $('note').textContent = ''; how(); };
$('shut').onclick = close; $('cover').onclick = close;
$('save').onclick = async () => {
  if (busy) return; busy = true; const k = kind(), b = $('save'), n = $('name').value.trim() || '우리 동네'; b.disabled = true; b.textContent = '묶는 중'; $('note').textContent = '';
  try {
    const { z } = await ask({ t: 'zip', name: n, kind: k });
    const data = new Blob([z], { type: k === 2 ? 'application/octet-stream' : 'application/zip' }), filename = n.replace(/[\\/:*?"<>|]/g, '-') + (k === 2 ? '.mcworld' : '.zip');
    if (saver) await saver.save({ filename, data });
    else if (framed) throw new Error('이 화면에서는 파일을 받을 수 없어요. 브라우저에서 이 페이지를 열어 받아 주세요.');
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
    close();
  } catch (e) { $('note').textContent = /[가-힣]/.test(e?.message || '') ? e.message : '받기를 마치지 못했어요. 다시 눌러 주세요.'; }
  b.disabled = false; b.textContent = '마크 월드 받기'; busy = false;
};

// ---------------------------------------------------------------- 시작
async function start(saved) {
  if (saved && saved.lat) Object.assign(st, saved);
  if (!SIZES.some(s => s[0] === st.size)) st.size = 512;
  $('s-' + st.size).checked = true; $('hanok').checked = st.hanok;
  try { map = new PickMap(await (await fetch('map.json')).json(), Path2D, { redraw }); }
  catch { $('spot').textContent = '지도를 불러오지 못했어요'; $('hint').textContent = '새로고침해 주세요.'; $('make').disabled = true; return; }
  frame(); choose(st.lon, st.lat, st.name || '석촌호수'); paint();
  document.fonts?.ready.then(redraw);
  // 원본 지도에 바로 연결되면 전국 어디든 만들 수 있다.
  try { const r = await fetch(LIVE), t = await r.text(), ix = await fetch('index.json', { method: 'HEAD' }); if (r.ok && ix.ok && t.includes(map.d.release)) { live = map.opt.live = true; worker?.terminate(); worker = null; $('q').placeholder = '장소나 주소 찾기'; $('map').setAttribute('aria-label', '지도. 만들고 싶은 곳을 누르세요.'); check(); redraw(); } } catch {}
}
window.claude?.hot?.ready ? claude.hot.ready(start) : start(window.claude?.hot?.data);
}
