// 간판 글자를 한 장에 모아 그린다. 글꼴은 기기에 있는 것을 쓴다.
(() => {
function atlas(texts, max, make, font, raw) {
  const S = texts.length > 900 ? 26 : 36, w = Math.min(2048, max), seen = new Map(), row = S + 6;
  let x = 0, y = 0;
  const c0 = make(8, 8).getContext('2d'), f = `700 ${S * .82}px ${font}`; c0.font = f;
  for (const { t } of texts) {
    if (seen.has(t)) continue;
    const m = Math.min(w - 4, Math.ceil(c0.measureText(t).width) + 6);
    if (x + m > w) { x = 0; y += row; }
    seen.set(t, [x, y, m]); x += m + 2;
  }
  let h = 64; while (h < y + row) h *= 2;
  h = Math.min(h, max);
  const c = make(w, h), g = c.getContext('2d', { willReadFrequently: !!raw });
  g.font = f; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillStyle = '#fff';
  for (const [t, [a, b, m]] of seen) if (b + row <= h) g.fillText(t, a + m / 2, b + row / 2 + 1, m - 4);
  const uv = texts.map(({ t }) => { const [a, b, m] = seen.get(t); return b + row > h ? null : [(a + 1) / w, (b + 2) / h, (a + m - 1) / w, (b + row - 2) / h]; });
  return raw ? { pixels: new Uint8Array(g.getImageData(0, 0, w, h).data.buffer), w, h, uv } : { image: c, w, h, uv };
}
(typeof module !== 'undefined' ? module.exports : self).atlas = atlas;
})();
