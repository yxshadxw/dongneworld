// 3D 화면: WebGL 1. 게임 텍스처는 쓰지 않고 블록 색과 결을 직접 그린다.
(() => {
const COMMON = `
precision highp float;
uniform vec3 uEye, uSun; uniform float uNight, uFogD; uniform mat4 uSVP; uniform sampler2D uShadow; uniform vec2 uSTex;
varying vec3 vP; varying vec3 vN; varying vec4 vC;
float hash(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
vec3 sky(vec3 d){
  float k=pow(clamp(d.y,0.,1.),.5);
  vec3 day=mix(vec3(.80,.88,.95),vec3(.24,.48,.82),k), night=mix(vec3(.13,.15,.27),vec3(.02,.03,.09),k);
  vec3 c=mix(day,night,uNight);
  float s=max(dot(d,uSun),0.);
  c+=(1.-uNight)*(vec3(1.,.9,.7)*pow(s,700.)*1.5+vec3(.25,.2,.12)*pow(s,12.));
  return c;
}
float unpack(vec4 c){ return dot(c,vec4(1.,1./255.,1./65025.,1./16581375.)); }
float lit(vec3 p, vec3 n){
  vec4 q=uSVP*vec4(p+n*.35,1.); vec3 s=q.xyz*.5+.5;
  if(s.x<0.||s.x>1.||s.y<0.||s.y>1.) return 1.;
  float r=0.;
  for(int i=0;i<4;i++){ vec2 o=vec2(mod(float(i),2.)-.5,floor(float(i)/2.)-.5); r+=step(s.z-.0012,unpack(texture2D(uShadow,s.xy+o*uSTex))); }
  return r*.25;
}
vec3 light(vec3 p, vec3 n, vec3 base, float ao, float glow){
  float d=max(dot(n,uSun),0.);
  float sun=d>0.?d*lit(p,n):0.;
  vec3 day=vec3(1.18,1.08,.92)*sun*1.25+mix(vec3(.40,.42,.46),vec3(.58,.66,.80),n.y*.5+.5);
  vec3 night=vec3(.22,.28,.48)*(sun*.55)+vec3(.10,.12,.22);
  vec3 c=base*mix(day,night,uNight)*ao;
  return mix(c,base*mix(1.12,1.5,uNight),glow);
}
vec3 fog(vec3 c, vec3 p){
  vec3 v=p-uEye; float l=length(v);
  return mix(c,sky(vec3(v.x,max(v.y,0.),v.z)/l),1.-exp(-pow(l/uFogD,2.)));
}
vec3 lin(vec3 c){ return c*c; }
vec4 done(vec3 c){ c=c/(1.+max(c-.75,0.)*.55); return vec4(sqrt(clamp(c,0.,1.)),1.); }
`;
const VS = {
  city: `attribute vec3 aP; attribute float aI; attribute vec4 aC; uniform mat4 uVP; varying float vA;
varying vec3 vP,vN; varying vec4 vC;
void main(){ vP=aP; float n=floor(aI/4.); vA=aI-n*4.; float s=mod(n,2.)<.5?1.:-1.;
  vN=n<2.?vec3(s,0,0):n<4.?vec3(0,s,0):vec3(0,0,s); vC=aC; gl_Position=uVP*vec4(aP,1.); }`,
  box: `attribute vec3 aQ,aM; attribute vec3 iC,iH; attribute vec2 iY; attribute vec4 iK; uniform mat4 uVP; uniform vec3 uCam; uniform float uFar;
varying vec3 vP,vN; varying vec4 vC; varying float vA;
void main(){ float s=sin(iY.x),c=cos(iY.x); vec3 q=aQ*iH; vP=iC+vec3(c*q.x+s*q.z,q.y,-s*q.x+c*q.z); vN=vec3(c*aM.x+s*aM.z,aM.y,-s*aM.x+c*aM.z);
  vC=iK; vA=0.; gl_Position=distance(uCam,iC)>iY.y*uFar?vec4(2.,2.,2.,1.):uVP*vec4(vP,1.); }`,
  text: `attribute vec3 aP; attribute vec2 aU; attribute vec4 aC; attribute vec2 aR; uniform mat4 uVP; uniform vec3 uCam; uniform float uFar; varying vec2 vU; varying vec3 vP,vN; varying vec4 vC;
void main(){ vP=aP; vU=aU; vC=aC; vN=vec3(0,1,0); gl_Position=distance(uCam,aP)>aR.x*uFar*1.5?vec4(2.,2.,2.,1.):uVP*vec4(aP,1.); gl_Position.z-=.00002*gl_Position.w; }`,
  sky: `attribute vec3 aP; varying vec3 vP,vN; varying vec4 vC; uniform vec3 uR,uU,uF; void main(){ vP=uF+uR*aP.x+uU*aP.y; vN=vP; vC=vec4(0); gl_Position=vec4(aP.xy,.99999,1.); }`,
};
const FS = {
  city: COMMON + `varying float vA;
void main(){
  float m=floor(vC.a*255.+.5); vec3 n=vN, cell=floor(vP-n*.5+.001); float l=distance(vP,uEye);
  vec3 base=lin(vC.rgb); float ao=1.-vA*.17, glow=0.;
  float near=1.-smoothstep(30.,140.,l);
  // 블록 한 칸을 16칸으로 나눈 결.
  if(near>0.){ float t=hash(floor(vP*16.-n*.5+.01)); base*=1.+near*(m==2.?(t-.5)*.75:(t-.5)*.12); }
  base*=1.+(hash(cell)-.5)*(m==2.?.22:.05);
  if(m==4.) glow=1.;
  vec3 c=light(vP,n,base,ao,glow), d=normalize(vP-uEye);
  if(m==1.){
    vec3 r=reflect(d,n); float f=pow(1.-abs(dot(d,n)),3.);
    c=mix(c*.72,sky(vec3(r.x,abs(r.y),r.z)),.22+.55*f);
    // 밤에는 집집이 불이 켜진다.
    float on=step(.52,hash(vec3(floor((cell.x+cell.z)/3.),floor(cell.y/3.),floor((cell.x-cell.z)/3.))));
    vec3 warm=mix(vec3(1.,.72,.36),vec3(.86,.92,1.),step(.7,hash(cell.yxz*.37)));
    c=mix(c,c*.6+warm*.85,on*uNight*step(abs(n.y),.5));
  }
  if(m==3.){
    vec3 w=normalize(vec3(sin(vP.x*1.3+vP.z*.7)*.035+sin(vP.z*2.9)*.02,1.,cos(vP.z*1.1-vP.x*.6)*.035)); vec3 r=reflect(d,w);
    float f=.18+.75*pow(1.-max(-d.y,0.),4.); c=mix(base*mix(.75,.16,uNight),sky(vec3(r.x,abs(r.y),r.z)),f);
  }
  gl_FragColor=done(fog(c,vP));
}`,
  box: COMMON + `varying float vA;
void main(){ float m=floor(vC.a*255.+.5); if(m==1.&&mod(floor(gl_FragCoord.x)+floor(gl_FragCoord.y),2.)<.5) discard; vec3 n=normalize(vN),d=normalize(vP-uEye); vec3 c=light(vP,n,lin(vC.rgb),1.,m==4.?1.:0.);
  if(m==1.) c=mix(c,sky(reflect(d,n)*vec3(1.,sign(reflect(d,n).y),1.)),.3);
  gl_FragColor=done(fog(c,vP)); }`,
  text: COMMON + `uniform sampler2D uAtlas; varying vec2 vU;
void main(){ if(texture2D(uAtlas,vU).a<.5) discard; vec3 b=lin(vC.rgb); vec3 c=b*mix(mix(1.05,.35,uNight),1.35,vC.a); gl_FragColor=done(fog(c,vP)); }`,
  sky: COMMON + `void main(){ vec3 d=normalize(vP); vec3 c=sky(d); if(uNight>.5&&d.y>.05){ vec3 g=floor(d*170.); c+=step(.9975,hash(g+7.))*vec3(.8)*smoothstep(.05,.3,d.y); } gl_FragColor=done(c); }`,
  depth: `precision highp float; varying vec3 vP,vN; varying vec4 vC;
void main(){ vec4 e=fract(gl_FragCoord.z*vec4(1.,255.,65025.,16581375.)); e-=e.yzww*vec4(1./255.,1./255.,1./255.,0.); gl_FragColor=e; }`,
};

const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
const view = (e, f, r, u) => new Float32Array([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, e), -dot(u, e), dot(f, e), 1]);
const persp = (fy, a, n, f) => { const t = 1 / Math.tan(fy / 2); return new Float32Array([t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); };
const ortho = (w, h, n, f) => new Float32Array([1 / w, 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]);

class Viewer {
  // atlas(texts, 최대 크기) -> { image 또는 pixels, w, h, uv: [[u0,v0,u1,v1], …] }
  constructor(gl, atlas, opt = {}) {
    this.gl = gl; this.atlas = atlas; this.night = 0; this.far = opt.far || 110; this.shadowSize = opt.shadow || 2048;
    this.inst = gl.getExtension('ANGLE_instanced_arrays'); this.uint = gl.getExtension('OES_element_index_uint');
    if (!this.inst || !this.uint) throw new Error('이 브라우저에서는 3D를 볼 수 없어요.');
    this.prog = {};
    for (const [k, v, f] of [['city', 'city', 'city'], ['box', 'box', 'box'], ['text', 'text', 'text'], ['sky', 'sky', 'sky'], ['cityD', 'city', 'depth'], ['boxD', 'box', 'depth']]) this.prog[k] = this.link('precision highp float;\n' + VS[v], FS[f]);
    this.cam = { mode: 'fly', at: [0, 0, 0], yaw: 0.7, pitch: 0.6, dist: 400 };
    this.sun = unit([-0.55, 0.72, 0.42]);
  }
  link(vs, fs) {
    const g = this.gl, p = g.createProgram();
    for (const [t, s] of [[g.VERTEX_SHADER, vs], [g.FRAGMENT_SHADER, fs]]) {
      const o = g.createShader(t); g.shaderSource(o, s); g.compileShader(o);
      if (!g.getShaderParameter(o, g.COMPILE_STATUS)) throw new Error('셰이더: ' + g.getShaderInfoLog(o));
      g.attachShader(p, o);
    }
    g.linkProgram(p);
    if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error('셰이더: ' + g.getProgramInfoLog(p));
    const r = { p, a: {}, u: {} };
    for (let i = g.getProgramParameter(p, g.ACTIVE_ATTRIBUTES) - 1; i >= 0; i--) { const n = g.getActiveAttrib(p, i).name; r.a[n] = g.getAttribLocation(p, n); }
    for (let i = g.getProgramParameter(p, g.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const n = g.getActiveUniform(p, i).name; r.u[n] = g.getUniformLocation(p, n); }
    return r;
  }
  buf(data, kind) { const g = this.gl, b = g.createBuffer(); g.bindBuffer(kind || g.ARRAY_BUFFER, b); g.bufferData(kind || g.ARRAY_BUFFER, data, g.STATIC_DRAW); this.made.push(['deleteBuffer', b]); return b; }
  load({ info, verts, index, boxes, floor }) {
    const g = this.gl;
    for (const [f, o] of this.made || []) g[f](o);
    this.made = [];
    this.info = info; this.floor = new Int16Array(floor);
    this.vb = this.buf(verts); this.ib = this.buf(new Uint32Array(index), g.ELEMENT_ARRAY_BUFFER);
    this.nb = boxes.byteLength / 36; this.bb = this.buf(boxes);
    const cube = [];
    for (let ax = 0; ax < 3; ax++) for (const s of [1, -1]) {
      const n = [0, 0, 0]; n[ax] = s; const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const p = [0, 0, 0]; p[ax] = s; p[(ax + 1) % 3] = s > 0 ? a : b; p[(ax + 2) % 3] = s > 0 ? b : a; return p; });
      for (const i of [0, 1, 2, 0, 2, 3]) cube.push(...q[i], ...n);
    }
    this.cb = this.buf(new Float32Array(cube));
    this.tri = this.buf(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]));
    this.texts(info.texts);
    this.shadow();
    let top = 0; for (const p of info.parts) top = Math.max(top, p.hi[1]);
    this.top = top;
    this.home();
  }
  home() {
    const i = this.info;
    this.cam = { mode: 'fly', at: [i.w / 2, i.spawn[1] + 10, i.d / 2], yaw: 2.4, pitch: 0.62, dist: i.w * (this.tall ? 2 : 1.05) };
  }
  texts(list) {
    const g = this.gl; this.nt = 0;
    if (!list.length) return;
    const at = this.atlas(list, Math.min(4096, g.getParameter(g.MAX_TEXTURE_SIZE)));
    const v = new Float32Array(list.length * 6 * 9), k = new Uint8Array(v.buffer); let o = 0;
    list.forEach((t, i) => {
      const uv = at.uv[i]; if (!uv) return;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
        for (let j = 0; j < 3; j++) v[o + j] = t.pos[j] + t.right[j] * a * t.w / 2 + t.up[j] * b * t.h / 2;
        v[o + 3] = a < 0 ? uv[0] : uv[2]; v[o + 4] = b < 0 ? uv[3] : uv[1];
        k.set([t.color >> 16 & 255, t.color >> 8 & 255, t.color & 255, t.glow ? 255 : 0], (o + 5) * 4);
        v[o + 6] = t.range; o += 9; this.nt += 1;
      }
    });
    this.tb = this.buf(v);
    const x = this.at = g.createTexture(); this.made.push(['deleteTexture', x]);
    g.bindTexture(g.TEXTURE_2D, x);
    if (at.image) g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, at.image);
    else g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, at.w, at.h, 0, g.RGBA, g.UNSIGNED_BYTE, at.pixels);
    g.generateMipmap(g.TEXTURE_2D);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
  }
  // 해는 움직이지 않으니 그림자는 한 번만 그린다.
  shadow() {
    const g = this.gl, i = this.info, n = this.shadowSize, x = this.st = g.createTexture(), f = g.createFramebuffer(), d = g.createRenderbuffer();
    g.bindTexture(g.TEXTURE_2D, x); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, n, n, 0, g.RGBA, g.UNSIGNED_BYTE, null);
    for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.NEAREST], [g.TEXTURE_MAG_FILTER, g.NEAREST], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v);
    g.bindFramebuffer(g.FRAMEBUFFER, f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, x, 0);
    g.bindRenderbuffer(g.RENDERBUFFER, d); g.renderbufferStorage(g.RENDERBUFFER, g.DEPTH_COMPONENT16, n, n); g.framebufferRenderbuffer(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, g.RENDERBUFFER, d);
    const s = this.sun, r = unit(cross([0, 1, 0], s)), u = cross(s, r), c = [i.w / 2, 150, i.d / 2], fw = s.map(v => -v), rad = i.w * .75 + 60;
    const e = c.map((v, k) => v + s[k] * 900);
    this.svp = mul(ortho(rad, rad, 1, 1900), view(e, fw, r, u));
    g.viewport(0, 0, n, n); g.clearColor(1, 1, 1, 1); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT); g.enable(g.DEPTH_TEST); g.disable(g.CULL_FACE); g.disable(g.BLEND);
    this.city('cityD', this.svp, null); this.boxes('boxD', this.svp, [0, 0, 0], 1e9);
    g.bindFramebuffer(g.FRAMEBUFFER, null); g.deleteFramebuffer(f); g.deleteRenderbuffer(d); this.made.push(['deleteTexture', x]);
  }
  use(name, vp) {
    const g = this.gl, p = this.prog[name], u = p.u; g.useProgram(p.p);
    for (let i = 0; i < 8; i++) { g.disableVertexAttribArray(i); this.inst.vertexAttribDivisorANGLE(i, 0); }
    if (u.uVP) g.uniformMatrix4fv(u.uVP, false, vp);
    if (u.uEye) g.uniform3fv(u.uEye, this.eye); if (u.uSun) g.uniform3fv(u.uSun, this.sun); if (u.uNight) g.uniform1f(u.uNight, this.night); if (u.uFogD) g.uniform1f(u.uFogD, this.cam.mode === 'walk' ? 900 : Math.max(2600, this.cam.dist * 4));
    if (u.uSVP) g.uniformMatrix4fv(u.uSVP, false, this.svp);
    if (u.uShadow) { g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, this.st); g.uniform1i(u.uShadow, 0); g.uniform2f(u.uSTex, 1 / this.shadowSize, 1 / this.shadowSize); }
    return p;
  }
  attr(p, n, size, type, norm, stride, off, div) { const g = this.gl, l = p.a[n]; if (l === undefined || l < 0) return; g.enableVertexAttribArray(l); g.vertexAttribPointer(l, size, type, norm, stride, off); if (div) this.inst.vertexAttribDivisorANGLE(l, 1); }
  city(name, vp, cull) {
    const g = this.gl, p = this.use(name, vp);
    g.bindBuffer(g.ARRAY_BUFFER, this.vb); g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, this.ib);
    this.attr(p, 'aP', 3, g.SHORT, false, 12, 0); this.attr(p, 'aI', 1, g.UNSIGNED_SHORT, false, 12, 6); this.attr(p, 'aC', 4, g.UNSIGNED_BYTE, true, 12, 8);
    // 이어진 덩어리는 한 번에 그린다.
    let a = -1, n = 0;
    const go = () => { if (n) g.drawElements(g.TRIANGLES, n, g.UNSIGNED_INT, a * 4); };
    for (const q of this.info.parts) {
      if (cull && !this.inView(vp, q.lo, q.hi)) continue;
      if (a + n === q.first) n += q.count; else { go(); a = q.first; n = q.count; }
    }
    go();
  }
  inView(m, lo, hi) {
    let l = 0, r = 0, b = 0, t = 0, w0 = 0;
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? hi[0] : lo[0], y = i & 2 ? hi[1] : lo[1], z = i & 4 ? hi[2] : lo[2];
      const X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], W = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (X < -W) l++; if (X > W) r++; if (Y < -W) b++; if (Y > W) t++; if (W <= 0) w0++;
    }
    return l < 8 && r < 8 && b < 8 && t < 8 && w0 < 8;
  }
  boxes(name, vp, cam, far) {
    if (!this.nb) return;
    const g = this.gl, p = this.use(name, vp);
    g.uniform3fv(p.u.uCam, cam); g.uniform1f(p.u.uFar, far);
    g.bindBuffer(g.ARRAY_BUFFER, this.cb); this.attr(p, 'aQ', 3, g.FLOAT, false, 24, 0); this.attr(p, 'aM', 3, g.FLOAT, false, 24, 12);
    g.bindBuffer(g.ARRAY_BUFFER, this.bb);
    this.attr(p, 'iC', 3, g.FLOAT, false, 36, 0, 1); this.attr(p, 'iH', 3, g.FLOAT, false, 36, 12, 1);
    this.attr(p, 'iY', 2, g.FLOAT, false, 36, 24, 1); this.attr(p, 'iK', 4, g.UNSIGNED_BYTE, true, 36, 32, 1);
    this.inst.drawArraysInstancedANGLE(g.TRIANGLES, 0, 36, this.nb);
  }
  pose() {
    const c = this.cam, cp = Math.cos(c.pitch), f = [-Math.sin(c.yaw) * cp, -Math.sin(c.pitch), Math.cos(c.yaw) * cp];
    this.eye = c.mode === 'walk' ? c.at.slice() : c.at.map((v, k) => v - f[k] * c.dist);
    const r = unit(cross(f, [0, 1, 0]));
    return { f, r, u: cross(r, f) };
  }
  draw(w, h) {
    const g = this.gl, { f, r, u } = this.pose(), walk = this.cam.mode === 'walk';
    const a = w / h; this.tall = a < 1; const fy = (walk ? 68 : 45) * Math.PI / 180 * (a < 1 ? 1.12 : 1), t = Math.tan(fy / 2);
    const near = walk ? .1 : Math.max(1, this.cam.dist * .02);
    const vp = this.vp = mul(persp(fy, a, near, near * 1e4 > 4000 ? near * 1e4 : 4000), view(this.eye, f, r, u));
    this.ray = { f, r: r.map(v => v * t * a), u: u.map(v => v * t) };
    g.viewport(0, 0, w, h); g.clearColor(0, 0, 0, 1); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
    g.enable(g.DEPTH_TEST); g.depthFunc(g.LEQUAL); g.enable(g.CULL_FACE); g.disable(g.BLEND);
    this.city('city', vp, true);
    this.boxes('box', vp, this.eye, walk ? this.far * .8 : this.far * 1.6);
    if (this.nt) {
      const p = this.use('text', vp); g.uniform3fv(p.u.uCam, this.eye); g.uniform1f(p.u.uFar, walk ? this.far * .8 : this.far * 1.6);
      g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D, this.at); g.uniform1i(p.u.uAtlas, 1);
      g.bindBuffer(g.ARRAY_BUFFER, this.tb); this.attr(p, 'aP', 3, g.FLOAT, false, 36, 0); this.attr(p, 'aU', 2, g.FLOAT, false, 36, 12); this.attr(p, 'aC', 4, g.UNSIGNED_BYTE, true, 36, 20); this.attr(p, 'aR', 2, g.FLOAT, false, 36, 24);
      g.drawArrays(g.TRIANGLES, 0, this.nt);
    }
    const s = this.use('sky', vp); g.uniform3fv(s.u.uF, f); g.uniform3fv(s.u.uR, this.ray.r); g.uniform3fv(s.u.uU, this.ray.u);
    g.bindBuffer(g.ARRAY_BUFFER, this.tri); this.attr(s, 'aP', 3, g.FLOAT, false, 12, 0); g.disable(g.CULL_FACE); g.drawArrays(g.TRIANGLES, 0, 3);
  }
  // ---- 걷기
  ground(x, z) { const i = this.info; x = Math.floor(x); z = Math.floor(z); return x < 0 || z < 0 || x >= i.w || z >= i.d ? -1 : this.floor[z * i.w + x]; }
  walk(x, z) {
    const i = this.info;
    if (x === undefined) { x = i.spawn[0] + .5; z = i.spawn[2] + .5; }
    // 가장 가까운 설 수 있는 곳.
    for (let r = 0; r < 60; r++) for (let a = 0; a < 16; a++) {
      const p = x + r * Math.cos(a / 8 * Math.PI), q = z + r * Math.sin(a / 8 * Math.PI), y = this.ground(p, q);
      if (y > 0 && y < i.spawn[1] + 40) { this.cam = { mode: 'walk', at: [p, y + 1.7, q], yaw: this.cam.yaw, pitch: 0, dist: 0 }; return; }
    }
  }
  step(dx, dz) { // dx 오른쪽, dz 앞 (블록)
    const c = this.cam, s = Math.sin(c.yaw), k = Math.cos(c.yaw), now = c.at[1] - 1.7;
    const mv = [-s * dz - k * dx, k * dz - s * dx];
    const ok = (x, z) => { const y = this.ground(x, z); return y > 0 && Math.abs(y - now) < 2.6 ? y : 0; };
    for (const [x, z] of [[c.at[0] + mv[0], c.at[2] + mv[1]], [c.at[0] + mv[0], c.at[2]], [c.at[0], c.at[2] + mv[1]]]) {
      const y = ok(x + Math.sign(mv[0]) * .3, z + Math.sign(mv[1]) * .3) && ok(x, z);
      if (y) { c.at = [x, c.at[1] + (y + 1.7 - c.at[1]) * .35, z]; return; }
    }
  }
  // 화면 점(-1..1)에서 땅과 만나는 곳.
  pick(x, y) {
    const { f, r, u } = this.ray, d = unit(f.map((v, k) => v + r[k] * x + u[k] * y));
    for (let t = 1; t < 3000; t += 1) { const p = this.eye.map((v, k) => v + d[k] * t), g = this.ground(p[0], p[2]); if (g > 0 && p[1] <= g) return p; if (p[1] < 0) break; }
    return null;
  }
}
(typeof module !== 'undefined' ? module.exports : self).Viewer = Viewer;
})();
