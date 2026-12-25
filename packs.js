// 지도 조각 3×3개가 한 파일에 들어 있다: 개수, (x, y, 자리, 길이) 목록, 내용.
(() => {
const got = new Map();
async function pack(base, x, y) {
  const key = `${Math.floor(x / 3)}_${Math.floor(y / 3)}`;
  if (!got.has(key)) {
    const p = (async () => { const r = await fetch(`${base}tiles/${key}.bin`); if (!r.ok) throw new Error('지도 조각을 받지 못했어요'); return r.arrayBuffer(); })();
    got.set(key, p); p.catch(() => got.delete(key));
    if (got.size > 6) got.delete(got.keys().next().value);
  }
  const b = await got.get(key), v = new DataView(b);
  for (let i = 0, n = v.getUint32(0, true); i < n; i++) { const o = 4 + i * 16; if (v.getInt32(o, true) === x && v.getInt32(o + 4, true) === y) return new Uint8Array(b, v.getUint32(o + 8, true), v.getUint32(o + 12, true)); }
  throw new Error('이 자리의 지도가 없어요');
}
(typeof module !== 'undefined' ? module.exports : self).pack = pack;
})();
