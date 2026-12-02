/* Aero Design Studio: CFD Lab, a live 2D flow solver on the GPU.
 *
 * Method: lattice Boltzmann, D2Q9 velocity set, BGK collision with a Smagorinsky
 * subgrid model (large-eddy simulation) so the flow stays stable at Reynolds numbers
 * in the tens of thousands. Streaming is done in "pull" form, solid walls use
 * half-way bounce-back, the inlet and the top/bottom far field are held at the
 * free-stream equilibrium and the outlet has a sponge layer plus zero-gradient
 * extrapolation.
 *
 * Forces come from momentum exchange on the wall links (F = sum 2 c_i f_i over links
 * from fluid into solid), so lift and drag are measured from the flow itself, not
 * from a formula. Surface pressure Cp is read from the density next to the wall
 * (p = rho / 3 in lattice units).
 *
 * Limits: incompressible (lattice Mach about 0.17), two-dimensional, and the wall
 * boundary layer is only a few cells thick, so the flow behaves like a low Reynolds
 * number (1e3 to 2e4); real wings fly at 1e6 to 1e8 and keep more lift. Use it to see separation,
 * stall, vortex shedding and pressure distributions; use the OpenFOAM pipeline for
 * numbers you would publish.
 */
(function (root) {
'use strict';

const VS = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;

const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D T0, T1, T2, S;
uniform ivec2 N;
const ivec2 C[9] = ivec2[9](ivec2(0,0), ivec2(1,0), ivec2(0,1), ivec2(-1,0), ivec2(0,-1), ivec2(1,1), ivec2(-1,1), ivec2(-1,-1), ivec2(1,-1));
const float W[9] = float[9](4./9., 1./9., 1./9., 1./9., 1./9., 1./36., 1./36., 1./36., 1./36.);
const int OPP[9] = int[9](0, 3, 4, 1, 2, 7, 8, 5, 6);
float F(ivec2 q, int i) {
  if (i < 4) return texelFetch(T0, q, 0)[i];
  if (i < 8) return texelFetch(T1, q, 0)[i - 4];
  return texelFetch(T2, q, 0).x;
}
bool solid(ivec2 q) { return texelFetch(S, q, 0).r > 0.5; }
float feq(int i, float rho, vec2 u) {
  float cu = dot(vec2(C[i]), u);
  return W[i] * rho * (1. + 3. * cu + 4.5 * cu * cu - 1.5 * dot(u, u));
}
`;

// storage layout T0=(f0,f1,f2,f3) T1=(f4,f5,f6,f7) T2=(f8):
// mx = f1 - f3 + f5 - f6 - f7 + f8, my = f2 - f4 + f5 + f6 - f7 - f8
const MACRO = `
vec3 macro2(ivec2 q) {
  vec4 a = texelFetch(T0, q, 0), b = texelFetch(T1, q, 0); float e = texelFetch(T2, q, 0).x;
  float rho = a.x + a.y + a.z + a.w + b.x + b.y + b.z + b.w + e;
  float mx = a.y - a.w + b.y - b.z - b.w + e;
  float my = a.z - b.x + b.y + b.z - b.w - e;
  return vec3(rho, vec2(mx, my) / max(rho, 1e-6));
}`;

const STEP = COMMON + MACRO + `
uniform vec2 U; uniform float tau0, cs2, sponge;
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float f[9];
  if (solid(p)) { for (int i = 0; i < 9; i++) f[i] = W[i]; o0 = vec4(f[0], f[1], f[2], f[3]); o1 = vec4(f[4], f[5], f[6], f[7]); o2 = vec4(f[8], 0., 0., 0.); return; }
  for (int i = 0; i < 9; i++) {
    ivec2 q = p - C[i];
    if (q.x < 0) f[i] = feq(i, 1., U);                                          // inlet: free stream
    else if (q.x >= N.x || q.y < 0 || q.y >= N.y) f[i] = F(clamp(q, ivec2(0), N - 1), i);   // outlet and far-field sides: zero gradient
    else if (solid(q)) f[i] = F(p, OPP[i]);                                    // half-way bounce-back
    else f[i] = F(q, i);
  }
  float rho = 0.; vec2 m = vec2(0.);
  for (int i = 0; i < 9; i++) { rho += f[i]; m += f[i] * vec2(C[i]); }
  vec2 u = m / rho;
  float sp = length(u); if (sp > 0.35) u *= 0.35 / sp;                         // velocity limiter (start-up transients)
  // Smagorinsky: effective relaxation time from the non-equilibrium momentum flux
  float pxx = 0., pyy = 0., pxy = 0.;
  for (int i = 0; i < 9; i++) { float d = f[i] - feq(i, rho, u); vec2 c = vec2(C[i]); pxx += c.x * c.x * d; pyy += c.y * c.y * d; pxy += c.x * c.y * d; }
  float Q = sqrt(pxx * pxx + pyy * pyy + 2. * pxy * pxy);
  float t0 = tau0 + sponge * smoothstep(float(N.x) * 0.86, float(N.x), float(p.x));
  float tau = 0.5 * (t0 + sqrt(t0 * t0 + 18. * 1.41421356 * cs2 * Q / rho));
  for (int i = 0; i < 9; i++) f[i] -= (f[i] - feq(i, rho, u)) / tau;
  o0 = vec4(f[0], f[1], f[2], f[3]); o1 = vec4(f[4], f[5], f[6], f[7]); o2 = vec4(f[8], 0., 0., 0.);
}`;

const DYE = COMMON + MACRO + `
uniform sampler2D D; uniform float t, lanes;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 m = macro2(p);
  vec2 src = (gl_FragCoord.xy - m.yz * 1.0) / vec2(N);
  float d = texture(D, src).r * 0.99995;
  if (p.x < 3) { float y = float(p.y) / float(N.y) * lanes; d = step(abs(fract(y) - 0.5), 0.09); }
  if (solid(p)) d = 0.;
  o = vec4(d, 0., 0., 1.);
}`;

const VIEW = COMMON + MACRO + `
uniform sampler2D D; uniform int mode; uniform vec2 U; uniform float scale;
out vec4 o;
vec3 rainbow(float t) {   // blue - cyan - green - yellow - red, the CFD-poster palette
  t = clamp(t, 0., 1.);
  return clamp(vec3(1.5 - abs(4. * t - 3.), 1.5 - abs(4. * t - 2.), 1.5 - abs(4. * t - 1.)), 0., 1.);
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy / scale);
  if (p.x >= N.x || p.y >= N.y) { o = vec4(0.02, 0.04, 0.07, 1.); return; }
  if (solid(p)) { o = vec4(0.86, 0.9, 0.95, 1.); return; }
  float u0 = length(U);
  vec3 m = macro2(p), col;
  if (mode == 0) col = rainbow(length(m.yz) / u0 / 1.8);
  else if (mode == 1) {
    ivec2 xp = min(p + ivec2(1, 0), N - 1), xm = max(p - ivec2(1, 0), ivec2(0)), yp = min(p + ivec2(0, 1), N - 1), ym = max(p - ivec2(0, 1), ivec2(0));
    float w = (macro2(xp).z - macro2(xm).z - macro2(yp).y + macro2(ym).y) * 0.5;
    float v = clamp(w / u0 * 6., -1., 1.);
    col = v > 0. ? mix(vec3(0.04, 0.07, 0.12), vec3(1., 0.25, 0.2), v) : mix(vec3(0.04, 0.07, 0.12), vec3(0.2, 0.55, 1.), -v);
  }
  else if (mode == 2) { float cp = (m.x - 1.) / 3. / (0.5 * u0 * u0); col = rainbow(0.5 + cp / 3.); }
  else { float d = texture(D, (vec2(p) + 0.5) / vec2(N)).r; col = mix(vec3(0.02, 0.04, 0.08) + 0.12 * rainbow(length(m.yz) / u0 / 1.8), vec3(0.8, 0.96, 1.), d); }
  o = vec4(col, 1.);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
function program(gl, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VS)); gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
  return { p, u };
}

// NACA 4-digit: thickness tc, max camber m at 40 % chord
function naca(tc, m) {
  const yt = x => 5 * tc * (0.2969 * Math.sqrt(Math.max(x, 0)) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4);
  const yc = x => m ? (x < 0.4 ? m / 0.16 * (0.8 * x - x * x) : m / 0.36 * (0.2 + 0.8 * x - x * x)) : 0;
  return { yt, yc };
}

class FlowLab {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2 is not available on this device');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('This GPU cannot render to float textures');
    this.gl = gl; this.canvas = canvas;
    this.progStep = program(gl, STEP); this.progDye = program(gl, DYE); this.progView = program(gl, VIEW);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.p = { alpha: 4, re: 20000, tc: 0.12, camber: 0.02, mode: 0, steps: 6 };
    this.force = { cl: 0, cd: 0, n: 0 }; this.cp = []; this.iter = 0; this.running = true;
  }
  size(nx, ny) {
    const gl = this.gl; this.N = [nx, ny];
    const tex = (fmt, ifmt, type, filt, data) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, nx, ny, 0, fmt, type, data || null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
    this.sets = [0, 1].map(() => [0, 1, 2].map(() => tex(gl.RGBA, gl.RGBA32F, gl.FLOAT, gl.NEAREST)));
    this.fbos = this.sets.map(set => { const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      set.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]); return fb; });
    this.readFb = this.sets.map(set => set.map(t => { const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return fb; }));
    this.dye = [0, 1].map(() => tex(gl.RGBA, gl.RGBA16F, gl.HALF_FLOAT, gl.LINEAR));
    this.dyeFb = this.dye.map(t => { const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return fb; });
    this.solidTex = tex(gl.RED, gl.R8, gl.UNSIGNED_BYTE, gl.NEAREST);
    this.cur = 0; this.geometry(); this.reset();
  }
  geometry() {
    const [nx, ny] = this.N, gl = this.gl, P = this.p;
    const c = Math.round(nx * (this.cfrac || 0.16)), x0 = Math.round(nx * (this.xfrac || 0.27)), y0 = ny / 2, a = P.alpha * Math.PI / 180;
    const { yt, yc } = naca(P.tc, P.camber);
    const mask = new Uint8Array(nx * ny), ca = Math.cos(a), sa = Math.sin(a);
    // airfoil rotated nose-up about the quarter chord: transform each cell centre into the airfoil frame
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const dx = i + 0.5 - (x0 + 0.25 * c), dy = j + 0.5 - y0;
      const xa = (dx * ca - dy * sa) / c + 0.25, ya = (dx * sa + dy * ca) / c;
      if (xa >= 0 && xa <= 1 && Math.abs(ya - yc(xa)) <= yt(xa)) mask[j * nx + i] = 255;
    }
    this.mask = mask; this.chord = c;
    let bx0 = nx, bx1 = 0, by0 = ny, by1 = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (mask[j * nx + i]) { bx0 = Math.min(bx0, i); bx1 = Math.max(bx1, i); by0 = Math.min(by0, j); by1 = Math.max(by1, j); }
    this.box = [Math.max(bx0 - 2, 0), Math.max(by0 - 2, 0), Math.min(bx1 + 3, nx) - Math.max(bx0 - 2, 0), Math.min(by1 + 3, ny) - Math.max(by0 - 2, 0)];
    this.geomFrame = { x0, y0, c, ca, sa };
    gl.bindTexture(gl.TEXTURE_2D, this.solidTex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, nx, ny, 0, gl.RED, gl.UNSIGNED_BYTE, mask);
  }
  reset() {
    const gl = this.gl, [nx, ny] = this.N, u = this.u0();
    const w = [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36], cx = [0, 1, 0, -1, 0, 1, -1, -1, 1];
    const fe = w.map((wi, i) => wi * (1 + 3 * cx[i] * u + 4.5 * (cx[i] * u) ** 2 - 1.5 * u * u));
    const mk = arr => { const d = new Float32Array(nx * ny * 4); for (let k = 0; k < nx * ny; k++) d.set(arr, k * 4); return d; };
    const init = [mk(fe.slice(0, 4)), mk(fe.slice(4, 8)), mk([fe[8], 0, 0, 0])];
    for (const set of this.sets) set.forEach((t, i) => { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, nx, ny, 0, gl.RGBA, gl.FLOAT, init[i]); });
    for (const fb of this.dyeFb) { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    this.iter = 0; this.force = { cl: 0, cd: 0, n: 0 }; this.hist = [];
  }
  u0() { return 0.1; }
  set(k, v) {
    const geo = ['alpha', 'tc', 'camber'].includes(k) && this.p[k] !== v;
    this.p[k] = v;
    if (geo) { this.geometry(); this.force.n = 0; this.hist = []; }
    if (k === 're') { this.force.n = 0; this.hist = []; }
  }
  stepOnce() {
    const gl = this.gl, P = this.p, [nx, ny] = this.N, u = this.u0();
    const nu = u * this.chord / P.re, tau0 = Math.max(3 * nu + 0.5, 0.5005);
    const S = this.progStep; gl.useProgram(S.p);
    const src = this.sets[this.cur];
    for (let i = 0; i < 3; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, src[i]); }
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.solidTex);
    gl.uniform1i(S.u.T0, 0); gl.uniform1i(S.u.T1, 1); gl.uniform1i(S.u.T2, 2); gl.uniform1i(S.u.S, 3);
    gl.uniform2i(S.u.N, nx, ny); gl.uniform2f(S.u.U, u, 0); gl.uniform1f(S.u.tau0, tau0); gl.uniform1f(S.u.cs2, (this.p.cs ?? 0.16) ** 2); gl.uniform1f(S.u.sponge, 0.6);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos[1 - this.cur]); gl.viewport(0, 0, nx, ny);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.cur = 1 - this.cur; this.iter++;
    // dye advection
    const Dp = this.progDye; gl.useProgram(Dp.p);
    const s2 = this.sets[this.cur];
    for (let i = 0; i < 3; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, s2[i]); }
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.solidTex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.dye[this.dcur || 0]);
    gl.uniform1i(Dp.u.T0, 0); gl.uniform1i(Dp.u.T1, 1); gl.uniform1i(Dp.u.T2, 2); gl.uniform1i(Dp.u.S, 3); gl.uniform1i(Dp.u.D, 4);
    gl.uniform2i(Dp.u.N, nx, ny); gl.uniform1f(Dp.u.lanes, 28.0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.dyeFb[1 - (this.dcur || 0)]); gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.dcur = 1 - (this.dcur || 0);
  }
  measure() {
    // momentum exchange on wall links + wall pressure; reads only the box around the airfoil
    const gl = this.gl, [nx] = this.N, [bx, by, bw, bh] = this.box, set = this.cur;
    const buf = [0, 1, 2].map(i => { const a = new Float32Array(bw * bh * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, this.readFb[set][i]); gl.readPixels(bx, by, bw, bh, gl.RGBA, gl.FLOAT, a); return a; });
    const cx = [0, 1, 0, -1, 0, 1, -1, -1, 1], cy = [0, 0, 1, 0, -1, 1, 1, -1, -1];
    const fAt = (i, j, k) => { const o = (j * bw + i) * 4; return k < 4 ? buf[0][o + k] : k < 8 ? buf[1][o + k - 4] : buf[2][o]; };
    const isS = (i, j) => this.mask[(by + j) * nx + (bx + i)] > 0;
    let Fx = 0, Fy = 0; const cp = [], u = this.u0(), q = 0.5 * u * u, G = this.geomFrame;
    for (let j = 1; j < bh - 1; j++) for (let i = 1; i < bw - 1; i++) {
      if (isS(i, j)) continue;
      let wall = false;
      for (let k = 1; k < 9; k++) if (isS(i + cx[k], j + cy[k])) { const f = fAt(i, j, k); Fx += 2 * cx[k] * f; Fy += 2 * cy[k] * f; wall = true; }
      if (wall) {
        let rho = 0; for (let k = 0; k < 9; k++) rho += fAt(i, j, k);
        const dx = bx + i + 0.5 - (G.x0 + 0.25 * G.c), dy = by + j + 0.5 - G.y0;
        const xa = (dx * G.ca - dy * G.sa) / G.c + 0.25, ya = (dx * G.sa + dy * G.ca) / G.c;
        cp.push([xa, (rho - 1) / 3 / q, ya > naca(this.p.tc, this.p.camber).yc(Math.min(Math.max(xa, 0), 1)) ? 1 : -1]);
      }
    }
    const qc = q * this.chord;
    this.hist.push([Fy / qc, Fx / qc]); if (this.hist.length > 60) this.hist.shift();
    const n = this.hist.length; this.force = { cl: this.hist.reduce((s, h) => s + h[0], 0) / n, cd: this.hist.reduce((s, h) => s + h[1], 0) / n, n: this.iter };
    this.cp = cp;
  }
  render(mode) {
    const gl = this.gl, V = this.progView, [nx, ny] = this.N, cv = this.canvas;
    gl.useProgram(V.p);
    const s = this.sets[this.cur];
    for (let i = 0; i < 3; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, s[i]); }
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.solidTex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.dye[this.dcur || 0]);
    gl.uniform1i(V.u.T0, 0); gl.uniform1i(V.u.T1, 1); gl.uniform1i(V.u.T2, 2); gl.uniform1i(V.u.S, 3); gl.uniform1i(V.u.D, 4);
    gl.uniform2i(V.u.N, nx, ny); gl.uniform1i(V.u.mode, mode); gl.uniform2f(V.u.U, this.u0(), 0); gl.uniform1f(V.u.scale, cv.width / nx);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cv.width, cv.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // thin-airfoil theory for comparison (per radian 2 pi, zero-lift angle from the NACA mean line)
  thinCl() { const alpha0 = -1.83 * this.p.camber; return 2 * Math.PI * (this.p.alpha * Math.PI / 180 - alpha0); }   // NACA xx12-family zero-lift angle ~ -1.83 m rad
}
root.FlowLab = FlowLab;
})(typeof window !== 'undefined' ? window : globalThis);
