// 위성 사진 여러 장의 그림자와 옥상에 맞춰, 대장에 적힌 동들의 자리를 찾는다.
// placer <이름> <시험할 단지: real|empty|이름조각> [돌릴 횟수]
use serde_json::{Value, json};
type P = (f64, f64);
const F: f64 = 2.5; // 고운 칸
const K: usize = 4; // 10m 한 점 = 고운 칸 4x4
static IOU: std::sync::Mutex<Vec<f64>> = std::sync::Mutex::new(vec![]);
struct Rng(u64);
impl Rng {
    fn n(&mut self) -> u64 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; self.0 }
    fn f(&mut self) -> f64 { (self.n() >> 11) as f64 / (1u64 << 53) as f64 }
    fn k(&mut self, n: usize) -> usize { (self.n() % n as u64) as usize }
}
fn hull(mut p: Vec<P>) -> Vec<P> {
    p.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
    let c = |o: P, a: P, b: P| (a.0 - o.0) * (b.1 - o.1) - (a.1 - o.1) * (b.0 - o.0);
    let mut h: Vec<P> = vec![];
    for pass in 0..2 {
        let base = h.len();
        let it: Box<dyn Iterator<Item = &P>> = if pass == 0 { Box::new(p.iter()) } else { Box::new(p.iter().rev()) };
        for &q in it { while h.len() >= base + 2 && c(h[h.len() - 2], h[h.len() - 1], q) <= 0.0 { h.pop(); } h.push(q); }
        h.pop();
    }
    h
}
/// 다각형 안의 고운 칸마다 부른다 (가로줄 채우기)
fn fill(r: &[P], mut f: impl FnMut(i32, i32)) {
    let (lo, hi) = r.iter().fold((f64::MAX, f64::MIN), |a, p| (a.0.min(p.1), a.1.max(p.1)));
    for y in (lo / F - 0.5).ceil() as i32..=(hi / F - 0.5).floor() as i32 {
        let c = (y as f64 + 0.5) * F;
        let mut x: Vec<f64> = r.iter().zip(r.iter().cycle().skip(1)).filter(|(a, b)| (a.1 > c) != (b.1 > c)).map(|(a, b)| a.0 + (c - a.1) / (b.1 - a.1) * (b.0 - a.0)).collect();
        x.sort_by(f64::total_cmp);
        for p in x.chunks(2).filter(|p| p.len() == 2) { for i in (p[0] / F - 0.5).ceil() as i32..=(p[1] / F - 0.5).floor() as i32 { f(i, y); } }
    }
}
fn within(p: P, r: &[P]) -> bool { r.iter().zip(r.iter().cycle().skip(1)).filter(|(a, b)| (a.1 > p.1) != (b.1 > p.1) && p.0 < (b.0 - a.0) * (p.1 - a.1) / (b.1 - a.1) + a.0).count() % 2 == 1 }
fn segd(p: P, a: P, b: P) -> f64 { let (dx, dy) = (b.0 - a.0, b.1 - a.1); let t = (((p.0 - a.0) * dx + (p.1 - a.1) * dy) / (dx * dx + dy * dy).max(1e-9)).clamp(0.0, 1.0); (p.0 - a.0 - t * dx).hypot(p.1 - a.1 - t * dy) }
const SHAPES: usize = 6;
/// 모양: 볼록한 조각들 (가운데가 원점)
fn shape(k: usize, area: f64) -> Vec<Vec<P>> {
    let rect = |cx: f64, cy: f64, l: f64, w: f64, a: f64| -> Vec<P> { let (c, s) = (a.cos(), a.sin()); [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)].iter().map(|q| { let (x, y) = (q.0 * l / 2.0, q.1 * w / 2.0); (cx + x * c - y * s, cy + x * s + y * c) }).collect() };
    let w = 12.5;
    let mut v = match k {
        0 => { let l = (area / 13.0).clamp(14.0, 62.0); vec![rect(0.0, 0.0, l, area / l, 0.0)] }
        1 | 2 => {
            // 두 날개. 1은 직각, 2는 120도쯤으로 벌어짐
            let half = if k == 1 { 45f64 } else { 62f64 }.to_radians();
            let l = ((area + w * w * 0.6) / 2.0 / w).max(w * 1.05);
            [-1.0, 1.0].iter().map(|s| { let a = std::f64::consts::FRAC_PI_2 + s * half; let m = l / 2.0 - w * 0.35; rect(a.cos() * m, a.sin() * m, l, w, a) }).collect()
        }
        3 => { let l = (area * 1.35).sqrt(); vec![rect(0.0, 0.0, l, area / l, 0.0)] }
        _ => {
            // 긴 날개와 짧은 날개
            let sum = area / w + w; let (l, m) = (sum * 0.62, sum * 0.38 + 2.0); let s = if k == 4 { 1.0 } else { -1.0 };
            vec![rect(0.0, 0.0, l, w, 0.0), rect(s * (l / 2.0 - w / 2.0), m / 2.0 - w / 2.0, w, m, 0.0)]
        }
    };
    let n: f64 = v.iter().map(|r| r.len() as f64).sum();
    let c = v.iter().flatten().fold((0.0, 0.0), |a, p| (a.0 + p.0 / n, a.1 + p.1 / n));
    v.iter_mut().flatten().for_each(|p| *p = (p.0 - c.0, p.1 - c.1));
    v
}
#[derive(Clone, Copy, Debug)]
struct Put { x: f64, y: f64, a: f64, k: usize }
fn pieces(d: Put, area: f64) -> Vec<Vec<P>> { let (c, s) = (d.a.cos(), d.a.sin()); shape(d.k, area).into_iter().map(|r| r.into_iter().map(|p| (d.x + p.0 * c - p.1 * s, d.y + p.0 * s + p.1 * c)).collect()).collect() }
struct Scene { d: P, len: f64 }
#[derive(Clone)]
struct Mask { roof: Vec<u32>, shade: Vec<Vec<u32>> }
struct Site<'a> {
    i0: i32, j0: i32, w: usize, h: usize, // 10m 점 단위
    ring: Vec<P>, use_: Vec<bool>, obs: Vec<Vec<f32>>, var: Vec<f64>, sc: &'a [Scene], lean: P,
    cr: Vec<u8>, cs: Vec<Vec<u8>>, fr: Vec<f32>, fs: Vec<Vec<f32>>, co: Vec<[f64; 3]>, nuse: f64,
}
impl Site<'_> {
    fn cell(&self, i: i32, j: i32) -> Option<u32> { let (x, y) = (i - self.i0 * K as i32, j - self.j0 * K as i32); (x >= 0 && y >= 0 && x < (self.w * K) as i32 && y < (self.h * K) as i32).then(|| y as u32 * (self.w * K) as u32 + x as u32) }
    fn mask(&self, p: &[Vec<P>], h: f64) -> Mask {
        let set = |polys: &[Vec<P>]| { let mut v = vec![]; for r in polys { fill(r, |i, j| if let Some(c) = self.cell(i, j) { v.push(c) }); } v.sort_unstable(); v.dedup(); v };
        let up = (self.lean.0 * h, self.lean.1 * h);
        let roof = set(&p.iter().map(|r| r.iter().map(|q| (q.0 + up.0, q.1 + up.1)).collect()).collect::<Vec<_>>());
        let shade = self.sc.iter().map(|s| { let l = s.len * h; set(&p.iter().map(|r| if r.len() == 4 || convex(r) { hull(r.iter().flat_map(|q| [*q, (q.0 + s.d.0 * l, q.1 + s.d.1 * l)]).collect()) } else { vec![] }).filter(|r: &Vec<P>| !r.is_empty()).collect::<Vec<_>>()) }).collect();
        Mask { roof, shade }
    }
    fn add(&mut self, m: &Mask, up: bool) {
        let w = self.w * K; let one = 1.0 / (K * K) as f32;
        let co = |c: u32| (c as usize / w / K) * (w / K) + c as usize % w / K;
        for &c in &m.roof {
            let u = c as usize; let was = self.cr[u] > 0; if up { self.cr[u] += 1 } else { self.cr[u] -= 1 } let now = self.cr[u] > 0;
            if was != now { let s = if now { one } else { -one }; self.fr[co(c)] += s; for t in 0..self.cs.len() { if self.cs[t][u] > 0 { self.fs[t][co(c)] -= s; } } }
        }
        for t in 0..self.cs.len() { for &c in &m.shade[t] {
            let u = c as usize; let q = &mut self.cs[t][u]; let was = *q > 0; if up { *q += 1 } else { *q -= 1 } let now = *q > 0;
            if was != now && self.cr[u] == 0 { self.fs[t][co(c)] += if now { one } else { -one }; }
        } }
    }
    fn blur(&self, a: &[f32], o: &mut [f32]) {
        let (w, h) = (self.w, self.h); const B: f32 = 0.13; let g = 1.0 - 2.0 * B;
        let mut t = vec![0f32; w * h];
        for y in 0..h { for x in 0..w { let i = y * w + x; t[i] = a[i] * g + (a[if x > 0 { i - 1 } else { i }] + a[if x + 1 < w { i + 1 } else { i }]) * B; } }
        for y in 0..h { for x in 0..w { let i = y * w + x; o[i] = t[i] * g + (t[if y > 0 { i - w } else { i }] + t[if y + 1 < h { i + w } else { i }]) * B; } }
    }
    /// 계수까지 맞추면 fit = true. 값이 작을수록 사진과 잘 맞는다(1 = 아무것도 설명 못 함).
    fn score(&mut self, fit: bool) -> f64 {
        let n = self.w * self.h; let (mut r, mut s) = (vec![0f32; n], vec![0f32; n]);
        self.blur(&self.fr, &mut r);
        let mut sum = 0.0;
        for t in 0..self.sc.len() {
            self.blur(&self.fs[t], &mut s);
            if fit {
                let (mut m, mut v) = ([[0f64; 3]; 3], [0f64; 3]);
                for i in 0..n { if self.use_[i] { let q = [1.0, s[i] as f64, r[i] as f64]; for a in 0..3 { for b in 0..3 { m[a][b] += q[a] * q[b]; } v[a] += q[a] * self.obs[t][i] as f64; } } }
                m[1][1] += 1.0; m[2][2] += 1.0;
                self.co[t] = solve(m, v);
                // 그림자는 어두워야 한다.
                if self.co[t][1] > 0.0 { self.co[t][1] = 0.0; }
            }
            let c = self.co[t].map(|c| c as f32); let o = &self.obs[t];
            let mut e = 0f32; for i in 0..n { if self.use_[i] { let d = o[i] - c[0] - c[1] * s[i] - c[2] * r[i]; e += d * d; } }
            sum += e as f64 / self.nuse / self.var[t];
        }
        sum / self.sc.len() as f64
    }
}
fn convex(r: &[P]) -> bool { r.len() < 4 || { let mut s = 0i32; let n = r.len(); (0..n).all(|i| { let (a, b, c) = (r[i], r[(i + 1) % n], r[(i + 2) % n]); let k = (b.0 - a.0) * (c.1 - b.1) - (b.1 - a.1) * (c.0 - b.0); let q = if k > 1e-9 { 1 } else if k < -1e-9 { -1 } else { 0 }; if q == 0 { true } else if s == 0 { s = q; true } else { s == q } }) } }
fn solve(mut m: [[f64; 3]; 3], mut v: [f64; 3]) -> [f64; 3] {
    for i in 0..3 { let p = m[i][i].abs().max(1e-9) * m[i][i].signum(); for j in i + 1..3 { let k = m[j][i] / p; for c in 0..3 { m[j][c] -= k * m[i][c]; } v[j] -= k * v[i]; } }
    let mut x = [0.0; 3]; for i in (0..3).rev() { let s: f64 = (i + 1..3).map(|j| m[i][j] * x[j]).sum(); x[i] = (v[i] - s) / m[i][i]; } x
}
/// 오목한 실제 모양은 세모로 쪼갠다(부채꼴 대신 귀 자르기).
fn tri(r: &[P]) -> Vec<Vec<P>> {
    let mut r: Vec<P> = r.to_vec(); if r.first() == r.last() { r.pop(); }
    let ar: f64 = r.iter().zip(r.iter().cycle().skip(1)).map(|(a, b)| a.0 * b.1 - b.0 * a.1).sum(); if ar < 0.0 { r.reverse(); }
    let mut o = vec![]; let mut guard = 0;
    while r.len() > 3 && guard < 5000 { guard += 1; let n = r.len(); let mut cut = false;
        for i in 0..n { let (a, b, c) = (r[(i + n - 1) % n], r[i], r[(i + 1) % n]); let k = (b.0 - a.0) * (c.1 - a.1) - (b.1 - a.1) * (c.0 - a.0); if k <= 1e-9 { if k.abs() < 1e-9 { r.remove(i); cut = true; break; } continue; }
            let t = [a, b, c]; if r.iter().enumerate().any(|(j, p)| j != i && j != (i + 1) % n && j != (i + n - 1) % n && within(*p, &t)) { continue; } o.push(t.to_vec()); r.remove(i); cut = true; break; }
        if !cut { break; } }
    if r.len() >= 3 { o.push(r); } o
}
struct Real { ring: Vec<P>, area: f64, h: f64, c: P }
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let dir = "/root/est/"; let j: Value = serde_json::from_slice(&std::fs::read(format!("{dir}{}.in.json", a[0])).unwrap()).unwrap();
    let (gw, gh) = (j["W"].as_u64().unwrap() as usize, j["H"].as_u64().unwrap() as usize);
    let raw: Vec<f32> = std::fs::read(format!("{dir}{}.f32", a[0])).unwrap().chunks(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect();
    let env = |k: &str, d: f64| std::env::var(k).ok().and_then(|v| v.parse().ok()).unwrap_or(d);
    let shift = (env("OX", 0.0), env("OY", 0.0)); let lean = (env("LX", 0.0), env("LY", 0.0));
    let rounds = a.get(2).and_then(|v| v.parse().ok()).unwrap_or(20000usize);
    let sc: Vec<Scene> = j["scenes"].as_array().unwrap().iter().map(|s| { let (z, e) = (s["az"].as_f64().unwrap().to_radians(), s["el"].as_f64().unwrap().to_radians()); Scene { d: (-z.sin(), z.cos()), len: 1.0 / e.tan() } }).collect();
    let pt = |v: &Value| (v[0].as_f64().unwrap() + shift.0, v[1].as_f64().unwrap() + shift.1);
    let real: Vec<Real> = j["buildings"].as_array().unwrap().iter().map(|b| Real { ring: b["r"].as_array().unwrap().iter().map(pt).collect(), area: b["area"].as_f64().unwrap(), h: b["h"].as_f64().unwrap(), c: pt(&b["c"]) }).collect();
    let sites: Vec<&Value> = j["sites"].as_array().unwrap().iter().filter(|s| s["school"] == false && s["reg"].is_object()).collect();
    let next = std::sync::atomic::AtomicUsize::new(0); let out = std::sync::Mutex::new(vec![]);
    std::thread::scope(|th| for _ in 0..4 { th.spawn(|| loop {
        let k = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed); let Some(s) = sites.get(k) else { break };
        let name = s["name"].as_str().unwrap();
        let dongs: Vec<(String, f64, f64)> = s["reg"]["dongs"].as_array().unwrap().iter().map(|d| (d[0].as_str().unwrap().to_string(), d[1].as_f64().unwrap(), if d[3].as_f64().unwrap() > 2.0 { d[3].as_f64().unwrap() } else { d[2].as_f64().unwrap() * 2.85 + 1.5 })).filter(|d| d.2 > 12.0 && d.1 > 60.0 && d.1 < 2500.0).collect();
        let big: Vec<usize> = s["inside"].as_array().unwrap().iter().map(|i| i.as_u64().unwrap() as usize).filter(|&i| real[i].area > 200.0 && real[i].h > 20.0).collect();
        let full = big.len() >= dongs.len() && dongs.len() >= 3 && big.len() <= dongs.len() + 1;
        match a[1].as_str() { "real" => if !full { continue }, "empty" => if big.len() * 2 >= dongs.len().max(1) { continue }, t => if !name.contains(t) { continue } }
        if dongs.len() < 2 { continue }
        let ring: Vec<P> = s["ring"].as_array().unwrap().iter().map(pt).collect();
        let e = ring.iter().fold([f64::MAX, f64::MIN, f64::MAX, f64::MIN], |e, p| [e[0].min(p.0), e[1].max(p.0), e[2].min(p.1), e[3].max(p.1)]);
        let (i0, j0) = ((e[0] / 10.0).floor() as i32 - 2, (e[2] / 10.0).floor() as i32 - 2);
        let (w, h) = (((e[1] / 10.0).ceil() as i32 + 2 - i0) as usize, ((e[3] / 10.0).ceil() as i32 + 2 - j0) as usize);
        if i0 < 0 || j0 < 0 || i0 as usize + w > gw || j0 as usize + h > gh { continue }
        let use_: Vec<bool> = (0..w * h).map(|i| { let p = ((i0 + (i % w) as i32) as f64 * 10.0 + 5.0, (j0 + (i / w) as i32) as f64 * 10.0 + 5.0); within(p, &ring) || ring.windows(2).any(|q| segd(p, q[0], q[1]) < 4.0) }).collect();
        let nuse = use_.iter().filter(|u| **u).count() as f64;
        let obs: Vec<Vec<f32>> = (0..sc.len()).map(|t| (0..w * h).map(|i| raw[t * gw * gh + (j0 as usize + i / w) * gw + i0 as usize + i % w]).collect()).collect();
        let var = obs.iter().map(|o| { let v: Vec<f64> = o.iter().zip(&use_).filter(|q| *q.1).map(|q| *q.0 as f64).collect(); let m = v.iter().sum::<f64>() / nuse; v.iter().map(|x| (x - m).powi(2)).sum::<f64>() / nuse }).collect();
        let n = w * h;
        let mut site = Site { i0, j0, w, h, ring: ring.clone(), use_, obs, var, sc: &sc, lean, cr: vec![0; n * K * K], cs: vec![vec![0; n * K * K]; sc.len()], fr: vec![0.0; n], fs: vec![vec![0.0; n]; sc.len()], co: vec![[0.0; 3]; sc.len()], nuse };
        // 이웃의 높은 건물이 드리우는 그림자
        for r in real.iter().enumerate().filter(|(i, r)| !big.contains(i) && r.h > 12.0 && r.c.0 > e[0] - 180.0 && r.c.0 < e[1] + 180.0 && r.c.1 > e[2] - 60.0 && r.c.1 < e[3] + 260.0 && !within(r.c, &ring)).map(|r| r.1) { let m = site.mask(&tri(&r.ring), r.h); site.add(&m, true); }
        let bare = site.score(true);
        // 실제 모양이 있으면 그것으로 잰 값
        let mut truth = f64::NAN;
        if full { let ms: Vec<Mask> = big.iter().map(|&i| site.mask(&tri(&real[i].ring), real[i].h)).collect(); ms.iter().for_each(|m| site.add(m, true)); truth = site.score(true); ms.iter().for_each(|m| site.add(m, false)); site.score(true); }
        if rounds == 0 { println!("{name} 빈 {bare:.3} 실제 {truth:.3}"); out.lock().unwrap().push((bare, truth, vec![])); continue }
        // 터의 긴 변 방향
        let mut ax = [0.0f64; 36]; for q in ring.windows(2) { let d = (q[1].0 - q[0].0, q[1].1 - q[0].1); let b = d.1.atan2(d.0).to_degrees().rem_euclid(90.0); ax[(b / 2.5) as usize % 36] += d.0.hypot(d.1); }
        let axis = ((0..36).max_by(|a, b| ax[*a].total_cmp(&ax[*b])).unwrap() as f64 * 2.5 + 1.25).to_radians();
        let ok = |me: usize, d: Put, put: &[Option<Put>]| -> bool {
            let p = pieces(d, dongs[me].1);
            if p.iter().flatten().any(|q| !within(*q, &site_ring(&ring)) || ring.windows(2).any(|e| segd(*q, e[0], e[1]) < 3.0)) { return false; }
            put.iter().enumerate().filter(|(i, _)| *i != me).filter_map(|(i, q)| q.map(|q| (i, q))).all(|(i, q)| {
                if (q.x - d.x).hypot(q.y - d.y) > 75.0 { return true }
                let o = pieces(q, dongs[i].1);
                let near = |a: &Vec<Vec<P>>, b: &Vec<Vec<P>>| a.iter().flatten().any(|p| b.iter().any(|r| within(*p, r) || r.iter().zip(r.iter().cycle().skip(1)).any(|e| segd(*p, *e.0, *e.1) < 7.0)));
                !near(&p, &o) && !near(&o, &p)
            })
        };
        let lam = env("LAM", 0.002);
        let same = |put: &[Option<Put>]| -> f64 { let mut v: Vec<(i64, usize, i64)> = put.iter().enumerate().filter_map(|(i, p)| p.map(|p| { let turn = if p.k == 0 || p.k == 3 { 180.0 } else { 360.0 }; ((dongs[i].1 / 60.0) as i64, p.k, (p.a.to_degrees().rem_euclid(turn) / 15.0).round() as i64 % (turn / 15.0) as i64) })).collect(); v.sort_unstable(); v.dedup(); lam * v.len() as f64 };
        let mut order: Vec<usize> = (0..dongs.len()).collect(); order.sort_by(|a, b| (dongs[*b].1 * dongs[*b].2).total_cmp(&(dongs[*a].1 * dongs[*a].2)));
        let mut best: (f64, Vec<Option<Put>>) = (f64::MAX, vec![]);
        for start in 0..env("STARTS", 2.0) as u64 {
            let mut rng = Rng(0x9E37_79B9 + k as u64 * 7919 + start * 104729 + 1);
            let mut put: Vec<Option<Put>> = vec![None; dongs.len()]; let mut ms: Vec<Option<Mask>> = vec![None; dongs.len()];
            // 처음 계수: 그림자는 어두운 쪽 끝, 땅은 밝은 쪽
            for t in 0..sc.len() { let mut v: Vec<f32> = site.obs[t].iter().zip(&site.use_).filter(|q| *q.1).map(|q| *q.0).collect(); v.sort_by(f32::total_cmp); let q = |f: f64| v[(f * (v.len() - 1) as f64) as usize] as f64; site.co[t] = [q(0.7), q(0.04) - q(0.7), (q(0.9) - q(0.7)) * 1.0]; }
            for &m in &order {
                let mut top: (f64, Option<Put>) = (f64::MAX, None);
                for _ in 0..500 { let d = Put { x: e[0] + rng.f() * (e[1] - e[0]), y: e[2] + rng.f() * (e[3] - e[2]), a: axis + rng.k(8) as f64 * std::f64::consts::FRAC_PI_4, k: rng.k(SHAPES) }; if !ok(m, d, &put) { continue } let q = site.mask(&pieces(d, dongs[m].1), dongs[m].2); site.add(&q, true); let v = site.score(false); site.add(&q, false); if v < top.0 { top = (v, Some(d)); } }
                if let Some(d) = top.1 { let q = site.mask(&pieces(d, dongs[m].1), dongs[m].2); site.add(&q, true); put[m] = Some(d); ms[m] = Some(q); }
            }
            let mut now = site.score(true) + same(&put);
            for r in 0..rounds {
                if r % 250 == 0 { now = site.score(true) + same(&put); if now < best.0 && put.iter().flatten().count() >= best.1.iter().flatten().count() { best = (now, put.clone()); } }
                let heat = 0.006 * (1.0 - r as f64 / rounds as f64).powi(2) + 1e-5;
                let m = rng.k(dongs.len()); let mv = rng.k(20);
                let (mut change, old): (Vec<(usize, Put)>, _) = (vec![], put.clone());
                match (put[m], mv) {
                    (Some(d), 0..=8) => { let s = [2.5, 5.0, 12.0][rng.k(3)]; change.push((m, Put { x: d.x + (rng.f() * 2.0 - 1.0) * s, y: d.y + (rng.f() * 2.0 - 1.0) * s, ..d })) }
                    (Some(d), 9..=10) => change.push((m, Put { a: axis + rng.k(8) as f64 * std::f64::consts::FRAC_PI_4, ..d })),
                    (Some(d), 11) => change.push((m, Put { a: axis + rng.k(24) as f64 * std::f64::consts::PI / 12.0, ..d })),
                    (Some(d), 12..=13) => change.push((m, Put { k: rng.k(SHAPES), a: axis + rng.k(8) as f64 * std::f64::consts::FRAC_PI_4, ..d })),
                    (Some(d), 14..=16) => { let o = rng.k(dongs.len()); if o == m || (dongs[o].1 - dongs[m].1).abs() < 1.0 && (dongs[o].2 - dongs[m].2).abs() < 0.5 { continue } let Some(q) = put[o] else { continue }; change.push((m, q)); change.push((o, d)) }
                    _ => change.push((m, Put { x: e[0] + rng.f() * (e[1] - e[0]), y: e[2] + rng.f() * (e[3] - e[2]), a: axis + rng.k(8) as f64 * std::f64::consts::FRAC_PI_4, k: rng.k(SHAPES) })),
                }
                for c in &change { put[c.0] = Some(c.1); }
                if !change.iter().all(|c| ok(c.0, c.1, &put)) { put = old; continue }
                let fresh: Vec<Mask> = change.iter().map(|c| site.mask(&pieces(c.1, dongs[c.0].1), dongs[c.0].2)).collect();
                for c in &change { if let Some(q) = &ms[c.0] { site.add(q, false); } } for q in &fresh { site.add(q, true); }
                let v = site.score(false) + same(&put);
                if v < now || rng.f() < ((now - v) / heat).exp() || old[m].is_none() { now = v; for (c, q) in change.iter().zip(fresh) { ms[c.0] = Some(q); } }
                else { for q in &fresh { site.add(q, false); } for c in &change { if let Some(q) = &ms[c.0] { site.add(q, true); } } put = old; }
            }
            now = site.score(true) + same(&put); if now < best.0 && put.iter().flatten().count() >= best.1.iter().flatten().count() { best = (now, put.clone()); }
            for q in ms.iter().flatten() { site.add(q, false); }
        }
        let got: Vec<(usize, Put)> = best.1.iter().enumerate().filter_map(|(i, p)| p.map(|p| (i, p))).collect();
        // 실제와 견준다: 가까운 것끼리 짝지어 가운데 거리
        let mut dist = vec![]; if full { let mut pr: Vec<(f64, usize, usize)> = got.iter().enumerate().flat_map(|(a, g)| big.iter().enumerate().map(move |(b, &i)| (g.1, a, b, i))).map(|(g, a, b, i)| ((g.x - real[i].c.0).hypot(g.y - real[i].c.1), a, b)).collect(); pr.sort_by(|a, b| a.0.total_cmp(&b.0)); let (mut ua, mut ub) = (vec![false; got.len()], vec![false; big.len()]); for q in pr { if !ua[q.1] && !ub[q.2] { ua[q.1] = true; ub[q.2] = true; dist.push(q.0); } } }
        dist.sort_by(f64::total_cmp);
        let ras = |ps: Vec<Vec<P>>| { let mut v = vec![]; for r in &ps { fill(r, |i, j| v.push((i, j))); } v.sort_unstable(); v.dedup(); v };
        let iou = if full { let (a, b) = (ras(got.iter().flat_map(|g| pieces(g.1, dongs[g.0].1)).collect()), ras(big.iter().flat_map(|&i| tri(&real[i].ring)).collect())); let n = a.iter().filter(|c| b.binary_search(c).is_ok()).count(); n as f64 / (a.len() + b.len() - n) as f64 } else { 0.0 };
        println!("{name} 동 {}/{} 빈 {bare:.3} 실제 {truth:.3} 찾음 {:.3} 겹침 {iou:.2} | 거리 {}", got.len(), dongs.len(), best.0, dist.iter().map(|d| format!("{d:.0}")).collect::<Vec<_>>().join(" "));
        out.lock().unwrap().push((best.0, truth, dist.clone())); IOU.lock().unwrap().push(iou);
        let v = json!({"id": s["id"], "name": name, "score": best.0, "bare": bare, "truth": if truth.is_nan() { Value::Null } else { truth.into() }, "dist": dist, "dongs": got.iter().map(|(i, p)| json!({"name": dongs[*i].0, "area": dongs[*i].1, "h": dongs[*i].2, "k": p.k, "p": pieces(*p, dongs[*i].1).iter().map(|r| r.iter().map(|q| json!([q.0 - shift.0, q.1 - shift.1])).collect::<Vec<_>>()).collect::<Vec<_>>()})).collect::<Vec<_>>()});
        std::fs::create_dir_all(format!("{dir}out")).unwrap(); std::fs::write(format!("{dir}out/{}_{k}.json", a[0]), v.to_string()).unwrap();
    }); });
    let o = out.into_inner().unwrap(); let mut d: Vec<f64> = o.iter().flat_map(|o| o.2.clone()).collect(); d.sort_by(f64::total_cmp);
    let (b, t): (f64, f64) = o.iter().fold((0.0, 0.0), |s, o| (s.0 + o.0, s.1 + if o.1.is_nan() { 0.0 } else { o.1 }));
    println!("단지 {} 평균 {:.4} 실제 {:.4}", o.len(), b / o.len() as f64, t / o.len() as f64);
    let q = IOU.lock().unwrap(); println!("겹침 평균 {:.3}", q.iter().sum::<f64>() / q.len().max(1) as f64);
    if !d.is_empty() { println!("동 {} 가운데값 {:.1}m, 10m 안 {:.0}%, 15m 안 {:.0}%, 25m 안 {:.0}%", d.len(), d[d.len() / 2], pct(&d, 10.0), pct(&d, 15.0), pct(&d, 25.0)); }
}
fn site_ring(r: &[P]) -> Vec<P> { r.to_vec() }
fn pct(d: &[f64], m: f64) -> f64 { d.iter().filter(|v| **v <= m).count() as f64 * 100.0 / d.len() as f64 }
