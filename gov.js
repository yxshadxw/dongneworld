// 국토교통부 GIS건물통합정보: 받은 zip을 이 기기 안에서만 읽어 작은 조각으로 바꿔 둔다. 어디에도 올리지 않는다.
const Gov = (() => {
  const BOX = 'dongne-gov-1', mem = new Map();
  let site = null;
  const url = k => new URL('gov-mine/' + k, self.location?.href?.startsWith('http') ? self.location.href : 'https://x.invalid/').href;
  const box = () => { try { return typeof caches === 'undefined' ? null : caches.open(BOX).catch(() => null); } catch { return null; } };
  async function keep(k, b) { const c = await box(); if (c) try { await c.put(url(k), new Response(b)); return; } catch {} mem.set(k, b); }
  async function read(k) { if (mem.has(k)) return mem.get(k); const c = await box(), r = c && await c.match(url(k)); return r ? new Uint8Array(await r.arrayBuffer()) : null; }
  async function note() { const b = await read('note'); return b ? JSON.parse(new TextDecoder().decode(b)) : { sets: [] }; }
  const save = n => keep('note', new TextEncoder().encode(JSON.stringify(n)));

  // ---- zip: 끝에 있는 목차를 읽고 필요한 파일만 풀면서 흘려보낸다.
  async function entries(f) {
    const bytes = async (a, b) => new Uint8Array(await f.slice(a, b).arrayBuffer());
    const tail = await bytes(Math.max(0, f.size - 66000), f.size), tv = new DataView(tail.buffer);
    let e = tail.length - 22; while (e >= 0 && tv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('zip 파일이 아니거나 덜 받아진 파일이에요.');
    let n = tv.getUint16(e + 10, true), len = tv.getUint32(e + 12, true), at = tv.getUint32(e + 16, true);
    const big = (v, o) => Number(v.getBigUint64(o, true));
    if (at === 0xffffffff || n === 0xffff || len === 0xffffffff) {
      const q = big(tv, e - 20 + 8), v = new DataView((await bytes(q, q + 56)).buffer); n = big(v, 32); len = big(v, 40); at = big(v, 48);
    }
    const d = await bytes(at, at + len), v = new DataView(d.buffer), out = [];
    for (let i = 0, p = 0; i < n && p + 46 <= d.length; i++) {
      const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
      const it = { name: new TextDecoder('euc-kr').decode(d.subarray(p + 46, p + 46 + nl)), how: v.getUint16(p + 10, true), locked: v.getUint16(p + 8, true) & 1, crc: v.getUint32(p + 16, true), size: v.getUint32(p + 20, true), full: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) };
      for (let x = p + 46 + nl, end = x + xl; x + 4 <= end;) {
        const id = v.getUint16(x, true), l = v.getUint16(x + 2, true); let y = x + 4;
        if (id === 1) { if (it.full === 0xffffffff) { it.full = big(v, y); y += 8; } if (it.size === 0xffffffff) { it.size = big(v, y); y += 8; } if (it.at === 0xffffffff) it.at = big(v, y); }
        x += 4 + l;
      }
      out.push(it); p += 46 + nl + xl + cl;
    }
    return out;
  }
  async function open(f, it) {
    if (it.locked) throw new Error('비밀번호가 걸린 zip은 읽을 수 없어요.');
    const h = new DataView(await f.slice(it.at, it.at + 30).arrayBuffer()), a = it.at + 30 + h.getUint16(26, true) + h.getUint16(28, true), b = f.slice(a, a + it.size);
    if (it.how === 0) return b.stream();
    if (it.how !== 8) throw new Error('이 압축 방식은 읽을 수 없어요. 다시 압축해 주세요.');
    return b.stream().pipeThrough(new DecompressionStream('deflate-raw'));
  }
  async function each(stream, f) { const r = stream.getReader(); for (;;) { const { done, value } = await r.read(); if (done) return; await f(value); } }

  // zip 하나 또는 풀어 둔 shp, dbf, prj 세 파일을 받는다.
  async function sets(files) {
    const out = new Map(), put = (name, get, size, crc) => { const m = /^(.*)\.(shp|dbf|prj)$/i.exec(name); if (!m) return; const s = out.get(m[1]) || out.set(m[1], { name: m[1].split('/').pop() }).get(m[1]); s[m[2].toLowerCase()] = { get, size, crc }; };
    for (const f of files) {
      if (!/\.zip$/i.test(f.name)) { put(f.name, async () => f.stream(), f.size); continue; }
      for (const it of await entries(f)) {
        if (/\.zip$/i.test(it.name)) {
          const inner = await new Response(await open(f, it)).blob();
          for (const q of await entries(inner)) put(it.name + '/' + q.name, () => open(inner, q), q.full, q.crc);
        } else put(it.name, () => open(f, it), it.full, it.crc);
      }
    }
    return [...out.values()].filter(s => s.shp && s.dbf);
  }

  // 시·도 하나가 100만 채를 넘으면 zip 안에 (2), (3)을 붙인 여러 벌로 나뉘어 있다. 벌마다 따로 담는다.
  const tagOf = n => { const m = /AL_D010_(\d+)_\d+(?:\s*\((\d+)\))?/i.exec(n); return m ? m[1] + (m[2] > 1 ? 'p' + m[2] : '') : n.replace(/[^\w가-힣-]/g, ''); };
  // 원본 한 벌을 읽어 조각으로 바꾼다. 조각은 하나씩 put(이름, 바이트)으로 내보낸다.
  async function turn(s, call, say, put, crc32) {
    if (!s.prj) throw new Error('좌표계 파일(.prj)이 없어요. 받은 zip을 그대로 써 주세요.');
    const total = s.shp.size + s.dbf.size || 1; let done = 0;
    call('gov_begin', s.name + '.shp\n' + await new Response(await s.prj.get()).text());
    for (const [k, part, label] of [[0, s.shp, '건물 모양'], [1, s.dbf, '층수와 이름']]) {
      let got = 0, sum = 0;
      await each(await part.get(), b => { call('gov_feed', b, k); got += b.length; if (crc32) sum = crc32(b, sum); done += b.length; say(`${label} 읽는 중 ${Math.round(done / total * 100)}%`, done / total * .9); });
      if (part.size && got !== part.size) throw new Error(`${label} 파일이 끊겼어요 (${got} / ${part.size}). 다시 받아 주세요.`);
      if (crc32 && part.crc !== undefined && sum >>> 0 !== part.crc) throw new Error(`${label} 파일의 내용이 상했어요. 다시 받아 주세요.`);
    }
    say('동네별로 나누는 중', .92);
    const raw = call('gov_raw'); let words;
    try { words = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { words = new TextDecoder('euc-kr').decode(raw); }
    const r = JSON.parse(new TextDecoder().decode(call('gov_finish', words))), tag = tagOf(s.name);
    r.broken = (words.match(/\ufffd/g) || []).length; r.words = raw.length;
    if (!r.cells.length) throw new Error('건물 위치를 읽지 못했어요. 좌표계가 다른 파일인 것 같아요.');
    let i = 0;
    for (const [x, y] of r.cells) { await put(`${x}_${y}.${tag}`, call('gov_take', undefined, x, y)); if (!(++i % 20)) say(`담는 중 ${i}/${r.cells.length}`, .93 + i / r.cells.length * .07); }
    return { tag, r, cells: r.cells };
  }

  async function take(files, call, say) {
    files = [...files];
    // 전에 내보낸 작은 파일
    const small = files.filter(f => /\.dongne$/i.test(f.name));
    const n = await note(); let count = 0, date = '';
    for (const f of small) {
      const tag = f.name.replace(/\.dongne$/i, '').replace(/[^\w가-힣-]/g, '');
      const keys = JSON.parse(new TextDecoder().decode(call('gov_split', new Uint8Array(await f.arrayBuffer()))));
      for (const [x, y] of keys) await keep(`${x}_${y}.${tag}`, call('gov_take', undefined, x, y));
      n.sets = n.sets.filter(s => s.tag !== tag).concat({ tag, name: f.name, n: 0, date: '', cells: keys }); count += keys.length;
    }
    if (small.length && small.length === files.length) { await save(n); return n; }
    if (typeof DecompressionStream === 'undefined') throw new Error('이 브라우저는 큰 압축 파일을 읽지 못해요. 크롬이나 사파리 최신판에서 해 주세요.');
    const list = await sets(files.filter(f => !small.includes(f)));
    if (!list.length) throw new Error('파일 안에 건물 자료(.shp, .dbf)가 없어요. 받은 zip을 풀지 말고 그대로 골라 주세요.');
    for (const s of list) {
      const { tag, r, cells } = await turn(s, call, say, (k, b) => keep(k, b));
      n.sets = n.sets.filter(q => q.tag !== tag).concat({ tag, name: s.name, n: r.n, date: r.date, cells });
    }
    await save(n); return n;
  }
  // 작게 바꾼 조각을 한 파일로. 30MB를 넘지 않게 나눈다.
  async function pack(call, say) {
    const n = await note(), out = [], MAX = 24e6;
    for (const s of n.sets) {
      let v = [], size = 0; const cut = () => { if (v.length) out.push({ name: `건물-${s.tag}-${s.date || '모름'}${out.some(o => o.tag === s.tag) || size > MAX ? '-' + (out.filter(o => o.tag === s.tag).length + 1) : ''}.dongne`, tag: s.tag, data: new Blob([new TextEncoder().encode('DNGOVS1'), ...v]) }); v = []; size = 0; };
      let i = 0;
      for (const [x, y] of s.cells) {
        const b = await read(`${x}_${y}.${s.tag}`); if (!b) continue;
        const p = call('gov_piece', b, x, y); if (size + p.length > MAX) cut(); v.push(p); size += p.length;
        if (!(++i % 20)) say(`묶는 중 ${i}/${s.cells.length}`, i / s.cells.length);
      }
      cut();
    }
    return out;
  }
  async function drop() { mem.clear(); try { await caches.delete(BOX); } catch {} }
  // 한 구역에 필요한 조각들. 이 기기에 넣은 것과 사이트에 있는 것을 함께 쓴다.
  async function near(cells, get) {
    if (!site) try { site = JSON.parse(new TextDecoder().decode(await get('gov/index.json'))); } catch { site = {}; }
    const n = await note(), out = [];
    for (const [x, y] of cells) {
      const k = `${x}_${y}`;
      for (const s of n.sets) if (s.cells.some(c => c[0] === x && c[1] === y)) { const b = await read(`${k}.${s.tag}`); if (b) out.push(b); }
      // 사이트에 미리 담아 둔 조각. 이 구역에 필요한 것만 받는다.
      for (const t of site.cells?.[k] || []) if (!n.sets.some(s => s.tag === t)) out.push(await get(`gov/${k}.${t}.bin?d=${site.sets?.[t]?.date || ''}`));
    }
    return out;
  }
  return { take, pack, drop, near, note, sets, turn, tagOf, entries, open };
})();
if (typeof module !== 'undefined') module.exports = Gov;
