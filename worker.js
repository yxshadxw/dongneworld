// 엔진 일꾼: 지도 조각을 받아 Rust(WASM)로 월드를 짓는다. 화면은 건드리지 않는다.
if (typeof importScripts === 'function') importScripts('where.js?v=21', 'packs.js?v=21', 'gov.js?v=21');
else if (typeof require === 'function') { globalThis.Where = require('./where.js'); globalThis.pack = require('./packs.js').pack; globalThis.Gov = require('./gov.js'); }
const Engine = (() => {
  let ex, isLive, step, box, base = '', canLive = false;
  const enc = new TextEncoder(), dec = new TextDecoder();

  async function boot(live) {
    if (ex && isLive === live) return;
    const r = await get(live ? 'dongne-live.wasm?v=29' : 'dongne.wasm?v=29');
    ex = (await WebAssembly.instantiate(r, {})).instance.exports;
    isLive = live;
    if (live) call('index', await get('index.json'));
  }
  async function get(path) {
    const near = await Where.get(base, path);
    if (near) return near;
    const r = await fetch(/^https:/.test(path) ? path : base + path);
    if (!r.ok) throw new Error(`${path} 을(를) 받지 못했어요 (${r.status})`);
    return new Uint8Array(await r.arrayBuffer());
  }
  function call(name, input, ...args) {
    if (input !== undefined) {
      const b = typeof input === 'string' ? enc.encode(input) : input;
      const p = ex.input(b.length);
      new Uint8Array(ex.memory.buffer, p, b.length).set(b);
    }
    const bad = ex[name](...args);
    const out = new Uint8Array(ex.memory.buffer, ex.out_ptr(), ex.out_len()).slice();
    if (bad) throw new Error(dec.decode(out));
    return out;
  }
  const json = b => JSON.parse(dec.decode(b));

  // 여러 개를 한꺼번에 받되 동시에 여덟 개까지만.
  async function pool(list, job) {
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(8, list.length) }, async () => {
      while (i < list.length) { const k = i++; await job(list[k], k); }
    }));
  }
  // 위성으로 잰 나무 조각. 없거나 못 받으면 나무만 어림해 심으면 되므로 멈추지 않는다.
  // 국가기본도의 길과 시설 조각(base)도 똑같이 받는다.
  const lists = {};
  // 이름이 big으로 끝나는 폴더는 너무 커서 GitHub에는 올리지 않고 PC에서 열 때만 있다. 없으면 원래 조각만으로 만든다.
  let pc;
  const large = () => pc ||= /\.github\.io$/.test(globalThis.location?.hostname || '') ? Promise.resolve(false)
    : fetch(base + 'alive', { signal: AbortSignal.timeout(4000) }).then(async r => r.ok && (await r.text()).trim() === 'dongne').catch(() => false);
  async function near(dir, cells) {
    const g = await (lists[dir] ||= get(dir + '/index.json').then(json, () => ({}))), out = [];
    await pool(cells.map(c => c.join('_')).filter(k => g.cells?.includes(k)), async k => { try { out.push(await get(`${dir}/${k}.bin?d=${g.date}`)); } catch {} });
    return out;
  }
  const inside = b => b[0] >= box[0] && b[1] >= box[1] && b[2] <= box[2] && b[3] <= box[3];

  async function make(order, say) {
    const o = JSON.stringify(order);
    await boot(false);
    const b = json(call('area', o));
    if (inside(b)) {
      call('reset');
      const list = [];
      for (let y = Math.floor(b[1] / step[1]); y <= Math.floor(b[3] / step[1]); y++)
        for (let x = Math.floor(b[0] / step[0]); x <= Math.floor(b[2] / step[0]); x++) list.push([x, y]);
      let done = 0;
      const got = [];
      await pool(list, async (p, k) => { got[k] = await pack(base, ...p); say(`지도 받는 중 ${++done}/${list.length}`, done / list.length * .4); });
      got.forEach(t => call('tile', t));
    } else {
      if (!canLive) throw new Error('이 화면에서는 서울 안쪽만 만들 수 있어요.');
      say('원본 지도에 연결하는 중', .02);
      await boot(true);
      call('reset');
      call('live', o);
      for (let round = 1; ; round++) {
        const list = json(call('live_next'));
        if (!list.length) break;
        let done = 0;
        await pool(list, async (q, k) => {
          const r = await fetch(q.url, q.to ? { headers: { Range: `bytes=${q.from}-${q.to - 1}` } } : {});
          if (!r.ok) throw new Error(`원본 지도를 받지 못했어요 (${r.status})`);
          call('live_feed', new Uint8Array(await r.arrayBuffer()), k);
          say(`원본 지도 받는 중 ${round}단계 ${++done}/${list.length}`, (round - 1) * .2 + done / list.length * .2);
        });
      }
    }
    const cells = json(call('gov_cells', o));
    if (typeof Gov !== 'undefined') for (const t of await Gov.near(cells, get)) call('gov_tile', t);
    for (const d of ['tree', 'base', 'reg', 'sky', 'spot', 'dem', 'season', 'mark', 'place', ...await large() ? ['woodbig'] : []]) for (const t of await near(d, cells)) call('gov_tile', t);
    say('건물 세우고 간판 다는 중', .5);
    const info = json(call('build', o));
    const buf = [0, 1, 2, 3, 4, 5].map(k => call('buffer', undefined, k).buffer);
    return { info, verts: buf[0], index: buf[1], boxes: buf[2], floor: buf[3], who: buf[4], items: buf[5] };
  }
  return {
    init(c) { base = c.base; step = c.step; box = c.bbox; canLive = c.live; },
    make,
    gov: async (m, say) => {
      await boot(false);
      if (m.a === 'take') return Gov.take(m.files, call, say);
      if (m.a === 'pack') return Gov.pack(call, say);
      if (m.a === 'drop') await Gov.drop();
      return Gov.note();
    },
    zip: (name, kind) => call('pack', name, kind || 0),
  };
})();

if (typeof importScripts === 'function') {
  onmessage = async ({ data: m }) => {
    try {
      if (m.t === 'init') Engine.init(m);
      if (m.t === 'make') {
        const r = await Engine.make(m.order, (s, p) => postMessage({ t: 'say', s, p }));
        postMessage({ t: 'made', ...r }, [r.verts, r.index, r.boxes, r.floor, r.who, r.items]);
      }
      if (m.t === 'gov') postMessage({ t: 'gov', r: await Engine.gov(m, (s, p) => postMessage({ t: 'say', s, p })) });
      if (m.t === 'zip') {
        const z = Engine.zip(m.name, m.kind);
        postMessage({ t: 'zip', z }, [z.buffer]);
      }
    } catch (e) {
      postMessage({ t: 'err', s: e instanceof WebAssembly.RuntimeError || e instanceof RangeError ? '이 기기 메모리로는 너무 커요. 크기를 줄여 주세요.' : e.message });
    }
  };
} else if (typeof module !== 'undefined') module.exports = Engine;
