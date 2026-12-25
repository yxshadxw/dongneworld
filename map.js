// 고르기 지도: 미리 추려 둔 길·물·공원을 캔버스에 직접 그린다.
(() => {
const S = 1 << 28; // 지도 한 바퀴를 이만큼의 칸으로 본다 (서울에서 한 칸이 약 12cm)
const mx = lon => (lon + 180) / 360 * S;
const my = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * S; };
const lonOf = x => x / S * 360 - 180;
const latOf = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / S))) * 180 / Math.PI;

class PickMap {
  constructor(data, P2D, opt = {}) {
    this.d = data; this.P = P2D; this.opt = opt;
    const [w, s, e, n] = data.bbox;
    this.box = [mx(w), my(n), mx(e), my(s)]; this.o = [this.box[0], this.box[1]];
    this.k = .0045; this.x = (this.box[0] + this.box[2]) / 2; this.y = (this.box[1] + this.box[3]) / 2;
    const path = (lists, close) => {
      const p = new P2D();
      for (const l of lists) { let x = w * 1e5 | 0, y = s * 1e5 | 0; for (let i = 0; i < l.length; i += 2) { x += l[i]; y += l[i + 1]; const a = mx(x / 1e5) - this.o[0], b = my(y / 1e5) - this.o[1]; i ? p.lineTo(a, b) : p.moveTo(a, b); } if (close) p.closePath(); }
      return p;
    };
    this.water = path(data.water.flat(), 1); this.green = path(data.green.flat(), 1);
    this.roads = [0, 1, 2, 3].map(r => path(data.roads[r] || []));
    this.names = data.names.map(([t, k, x, y]) => ({ t, k, lon: x / 1e5, lat: y / 1e5, x: mx(x / 1e5), y: my(y / 1e5) }));
    this.tiles = new Map(); this.raster = new Map();
  }
  meters(lat) { return S / 40075017 / Math.cos(lat * Math.PI / 180); } // 1m가 몇 칸인지
  see(lon, lat, k) { this.x = mx(lon); this.y = my(lat); if (k) this.k = k; }
  at(px, py) { return { lon: lonOf(this.x + (px - this.w / 2) / this.k), lat: latOf(this.y + (py - this.h / 2) / this.k) }; }
  pan(dx, dy) { this.x -= dx / this.k; this.y -= dy / this.k; this.hold(); }
  zoom(f, px, py) { const k = Math.min(.5, Math.max(this.opt.live ? .0002 : .0018, this.k * f)); const a = px - this.w / 2, b = py - this.h / 2; this.x += a / this.k - a / k; this.y += b / this.k - b / k; this.k = k; this.hold(); }
  hold() { if (this.opt.live) return; const [a, b, c, d] = this.box; this.x = Math.min(c, Math.max(a, this.x)); this.y = Math.min(d, Math.max(b, this.y)); }
  near(lon, lat) { let best, d = 1e18; const X = mx(lon), Y = my(lat); for (const n of this.names) { if (n.k > 2) continue; const q = ((n.x - X) ** 2 + (n.y - Y) ** 2) * [1, 1.6, 1.2][n.k]; if (q < d) { d = q; best = n; } } return best && Math.sqrt(d) < 900 * this.meters(lat) ? best : null; }
  find(q) { q = q.replace(/\s/g, '').toLowerCase(); if (!q) return []; const r = []; for (const n of this.names) { const t = n.t.replace(/\s/g, '').toLowerCase(), i = t.indexOf(q); if (i >= 0) r.push([i * 3 + n.k * 2 + t.length * .1, n]); } return r.sort((a, b) => a[0] - b[0]).slice(0, 8).map(r => r[1]); }
  inside(lon, lat, size) { const [w, s, e, n] = this.d.bbox, a = (size * .71 + 30) / 111000, b = a / Math.cos(lat * Math.PI / 180); return lon - b > w && lon + b < e && lat - a > s && lat + a < n; }

  // 가까이 보면 건물과 골목까지. add(열쇠, 내용)로 넣는다.
  need() {
    if (this.k < .06) return [];
    const [a, b] = this.d.step, p = this.at(0, this.h), q = this.at(this.w, 0), v = [];
    for (let y = Math.floor(p.lat / b); y <= Math.floor(q.lat / b); y++) for (let x = Math.floor(p.lon / a); x <= Math.floor(q.lon / a); x++) if (this.inBox((x + .5) * a, (y + .5) * b)) v.push(`${x}_${y}`);
    return v.slice(0, 6);
  }
  inBox(lon, lat) { const [w, s, e, n] = this.d.bbox; return lon > w && lon < e && lat > s && lat < n; }
  add(key, layers) {
    const paths = (l, ok, close) => { const p = new this.P(); for (const [q, , g] of l || []) if (ok(q)) for (const r of g) { let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; const a = mx(x / 1e6) - this.o[0], b = my(y / 1e6) - this.o[1]; i ? p.lineTo(a, b) : p.moveTo(a, b); } if (close) p.closePath(); } return p; };
    const small = ['residential', 'unclassified', 'living_street', 'service'];
    this.tiles.set(key, { build: paths(layers.building, () => true, 1), road: paths(layers.road, q => small.includes(q.class)), foot: paths(layers.road, q => ['footway', 'pedestrian', 'cycleway', 'path'].includes(q.class)) });
    if (this.tiles.size > 14) this.tiles.delete(this.tiles.keys().next().value);
  }

  draw(g, w, h, dpr, c, pick, size) {
    this.w = w; this.h = h; const k = this.k, m = this.meters(37.5) * k;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = c.out; g.fillRect(0, 0, w, h);
    if (this.opt.live) this.backdrop(g, w, h);
    const X = (this.o[0] - this.x) * k + w / 2, Y = (this.o[1] - this.y) * k + h / 2;
    g.setTransform(dpr * k, 0, 0, dpr * k, dpr * X, dpr * Y);
    const [bw, bh] = [this.box[2] - this.box[0], this.box[3] - this.box[1]];
    g.save(); g.beginPath(); g.rect(0, 0, bw, bh); g.clip();
    g.fillStyle = c.land; g.fillRect(0, 0, bw, bh);
    g.fillStyle = c.green; g.fill(this.green, 'evenodd'); g.fillStyle = c.water; g.fill(this.water, 'evenodd');
    g.lineJoin = g.lineCap = 'round';
    const near = k > .06, line = (p, col, width) => { g.strokeStyle = col; g.lineWidth = width / k; g.stroke(p); };
    if (near) for (const key of this.need()) { const t = this.tiles.get(key); if (!t) continue; if (m > .5) line(t.foot, c.foot, Math.max(1, m * 1.6)); line(t.road, c.road, Math.max(1.2, m * 5)); g.fillStyle = c.build; g.fill(t.build, 'evenodd'); }
    const wide = [16, 15, 12, 9];
    for (let r = k > .008 ? 3 : 2; r >= 0; r--) { const q = Math.max([2.6, 2.2, 1.5, 1][r], m * wide[r]); if (q > 2.4) line(this.roads[r], c.edge, q + 1.6); line(this.roads[r], r < 2 ? c.main : c.road, q); }
    g.restore();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 이름: 겹치면 덜 중요한 것을 뺀다.
    const used = []; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const kinds = k < .004 ? 0 : k < .03 ? 1 : k < .07 ? 2 : 3;
    for (let q = 0; q <= kinds; q++) for (const n of this.names) {
      if (n.k !== q) continue;
      const x = (n.x - this.x) * k + w / 2, y = (n.y - this.y) * k + h / 2; if (x < -40 || y < -20 || x > w + 40 || y > h + 20) continue;
      g.font = `${q ? 500 : 700} ${q ? 12 : 13}px ${c.font}`; const tw = g.measureText(n.t).width / 2 + 6;
      if (used.some(u => Math.abs(u[0] - x) < u[2] + tw && Math.abs(u[1] - y) < 19)) continue; used.push([x, y, tw]);
      g.strokeStyle = c.halo; g.lineWidth = 3.5; g.strokeText(n.t, x, y); g.fillStyle = q ? c.dim : c.ink; g.fillText(n.t, x, y);
    }
    if (pick) {
      const x = (mx(pick.lon) - this.x) * k + w / 2, y = (my(pick.lat) - this.y) * k + h / 2, r = size * this.meters(pick.lat) * k / 2;
      g.fillStyle = c.pickFill; g.fillRect(x - r, y - r, r * 2, r * 2); g.strokeStyle = '#fff'; g.lineWidth = 5; g.strokeRect(x - r, y - r, r * 2, r * 2); g.strokeStyle = c.pick; g.lineWidth = 3; g.strokeRect(x - r, y - r, r * 2, r * 2);
      if (r < 14) { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fillStyle = c.pick; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.stroke(); }
    }
  }
  // 서울 밖: 오픈스트리트맵 그림 지도 (밖으로 연결할 수 있는 곳에서만).
  backdrop(g, w, h) {
    const z = Math.min(18, Math.max(5, Math.round(Math.log2(this.k * S / 256)))), n = 2 ** z, t = S / n, k = this.k;
    const x0 = Math.floor((this.x - w / 2 / k) / t), x1 = Math.floor((this.x + w / 2 / k) / t), y0 = Math.floor((this.y - h / 2 / k) / t), y1 = Math.floor((this.y + h / 2 / k) / t);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (y < 0 || y >= n) continue; const key = `${z}/${x}/${y}`; let i = this.raster.get(key);
      if (!i) { i = new Image(); i.onload = () => this.opt.redraw(); i.src = `https://tile.openstreetmap.org/${key}.png`; this.raster.set(key, i); if (this.raster.size > 200) this.raster.delete(this.raster.keys().next().value); }
      if (i.complete && i.naturalWidth) g.drawImage(i, (x * t - this.x) * k + w / 2, (y * t - this.y) * k + h / 2, t * k + .5, t * k + .5);
    }
  }
}
(typeof module !== 'undefined' ? module.exports : self).PickMap = PickMap;
})();
