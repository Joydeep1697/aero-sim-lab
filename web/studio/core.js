/* Aero Design Studio: design engine.
 *
 * Coordinates: x aft from the nose, y to the right wing tip, z up. SI units.
 * Methods (conceptual design level, the same family Boeing/Airbus advanced
 * design groups start from):
 *   - Weight sizing: Raymer, "Aircraft Design: A Conceptual Approach",
 *     statistical empty-weight fraction (Table 6.1) + mission fuel fractions
 *     with the Breguet range equation, iterated to convergence.
 *   - Drag: component build-up (flat-plate skin friction, form factors,
 *     interference factors, wetted areas), Oswald efficiency (Raymer 12.48/49),
 *     Korn equation for drag-divergence Mach, Lock's 4th-power wave drag.
 *   - Lift & stability: vortex-lattice method on wing + horizontal tail
 *     (horseshoe vortices, Biot-Savart), fuselage Munk moment (Raymer 16.25),
 *     component-buildup centre of gravity, static margin.
 *   - Field performance: take-off ground roll from thrust/weight and CLmax,
 *     approach speed 1.23 Vs, landing field length (Raymer 5.11).
 * Accuracy: roughly +/-10-15 % on weights and field lengths for conventional
 * classes. It is a sizing tool, not a certification tool.
 */
(function (root) {
'use strict';
const G = 9.80665, D2R = Math.PI / 180, LB = 2.20462, FT = 3.28084;
const CARRIER_T = { b52: 25, max: 250 };   // air-launch carriers: B-52 underwing (Pegasus/X-43A) and Stratolaunch, tonnes

/* ---------------- atmosphere ---------------- */
function isa(h) {
  h = Math.max(0, Math.min(h, 47000));
  const Rg = 287.05287;
  let T = 288.15, p = 101325;
  if (h <= 11000) { T = 288.15 - 0.0065 * h; p = 101325 * Math.pow(T / 288.15, 5.2559); }
  else if (h <= 20000) { T = 216.65; p = 22632.06 * Math.exp(-G * (h - 11000) / (Rg * T)); }
  else if (h <= 32000) { T = 216.65 + 0.001 * (h - 20000); p = 5474.89 * Math.pow(T / 216.65, -G / (Rg * 0.001)); }
  else { T = 228.65 + 0.0028 * (h - 32000); p = 868.02 * Math.pow(T / 228.65, -G / (Rg * 0.0028)); }
  const rho = p / (287.05287 * T), mu = 1.716e-5 * Math.pow(T / 273.15, 1.5) * (273.15 + 110.4) / (T + 110.4);
  return { T, p, rho, a: Math.sqrt(1.4 * 287.05287 * T), nu: mu / rho, sigma: rho / 1.225 };
}

/* ---------------- class data ---------------- */
// Raymer Table 6.1: We/W0 = a + b W0^C1 AR^C2 (T/W or hp/W)^C3 (W/S)^C4 (Vmax or M)^C5 (lb, ft, kt)
const CLASS = {
  transport: { label: 'Jet airliner',     ew: [0.32, 0.66, -0.13, 0.30, 0.06, -0.05, 0.05], jet: true,  sfc: 0.50, span: 65, tofl: 2600, vapp: 76, sm: [0.05, 0.25], eng: 0.075 },
  bwb:       { label: 'Blended wing body', ew: [0.32, 0.66, -0.13, 0.30, 0.06, -0.05, 0.05], jet: true,  sfc: 0.50, span: 65, tofl: 2800, vapp: 76, sm: [0.00, 0.15], eng: 0.075 },
  bizjet:    { label: 'Business jet',     ew: [0.32, 0.66, -0.13, 0.30, 0.06, -0.05, 0.05], jet: true,  sfc: 0.60, span: 32, tofl: 1900, vapp: 66, sm: [0.05, 0.25], eng: 0.09 },
  fighter:   { label: 'Fighter',          ew: [-0.02, 2.16, -0.10, 0.20, 0.04, -0.10, 0.08], jet: true, sfc: 0.85, span: 13, tofl: 1200, vapp: 80, sm: [-0.10, 0.10], eng: 0.16 },
  turboprop: { label: 'Turboprop',        ew: [0.37, 0.09, -0.06, 0.08, 0.08, -0.05, 0.30], jet: false, cbhp: 0.50, span: 36, tofl: 1500, vapp: 60, sm: [0.05, 0.25], eng: 0.10 },
  hypersonic:{ label: 'Hypersonic',       ew: [-0.08, 2.0, -0.10, 0.20, 0.04, -0.10, 0.08], jet: true, sfc: 1.2, span: 40, tofl: 3200, vapp: 100, sm: [-0.05, 0.15], eng: 0.11 },
  light:     { label: 'Light aircraft',   ew: [-0.25, 1.14, -0.20, 0.08, 0.05, -0.05, 0.27], jet: false, cbhp: 0.45, span: 15, tofl: 600,  vapp: 36, sm: [0.05, 0.30], eng: 0.14 },
};

/* ---------------- presets (generic classes, not any manufacturer's design) ---------------- */
const PRESETS = {
  narrowbody: { name: 'Narrowbody airliner', cls: 'transport', pax: 180, crew: 6, range_km: 5000, mach: 0.78, alt: 11000, tw: 0.30, clmax: 2.6, composite: false,
    fus: { on: true, L: 37.5, D: 3.95, nose: 0.13, tail: 0.24 },
    wing: { span: 34.1, cr: 7.0, eta_k: 0.35, ck: 4.0, ct: 1.5, sweep_in: 30, sweep_out: 27, dihedral: 5.5, x_le: 11.4, z: -1, tc: 0.12 },
    ht: { on: true, span: 12.5, cr: 3.9, ct: 1.3, sweep: 31, x_le: 31.6, z: 0.6, ttail: false },
    vt: { n: 1, height: 6.3, cr: 5.7, ct: 1.7, sweep: 37, x_le: 29.4, y: 0 },
    eng: { n: 2, type: 'turbofan', mount: 'wing' } },
  widebody: { name: 'Long-range widebody', cls: 'transport', pax: 300, crew: 12, range_km: 13500, mach: 0.85, alt: 11800, tw: 0.29, clmax: 2.5, composite: true,
    fus: { on: true, L: 60, D: 5.9, nose: 0.11, tail: 0.24 },
    wing: { span: 60, cr: 13, eta_k: 0.32, ck: 6.8, ct: 1.9, sweep_in: 34, sweep_out: 33.5, dihedral: 6, x_le: 15.5, z: -1, tc: 0.11 },
    ht: { on: true, span: 19.5, cr: 6.2, ct: 2.0, sweep: 35, x_le: 50.5, z: 1.0, ttail: false },
    vt: { n: 1, height: 9.5, cr: 9.0, ct: 2.8, sweep: 40, x_le: 47, y: 0 },
    eng: { n: 2, type: 'turbofan', mount: 'wing' } },
  bwb: { name: 'Blended wing body', cls: 'bwb', pax: 250, crew: 10, range_km: 9000, mach: 0.80, alt: 11500, tw: 0.27, clmax: 1.7, composite: true,
    fus: { on: false, L: 30, D: 3.0, nose: 0.15, tail: 0.25 },
    wing: { span: 52, cr: 30, eta_k: 0.28, ck: 9.5, ct: 2.2, sweep_in: 58, sweep_out: 33, dihedral: 3, x_le: 0, z: 0, tc: 0.12 },
    ht: { on: false, span: 10, cr: 3, ct: 1, sweep: 30, x_le: 25, z: 1, ttail: false },
    vt: { n: 2, height: 5.2, cr: 5.4, ct: 1.8, sweep: 42, x_le: 23.5, y: 4.2 },
    eng: { n: 2, type: 'turbofan', mount: 'top' } },
  bizjet: { name: 'Long-range business jet', cls: 'bizjet', pax: 12, crew: 3, range_km: 11000, mach: 0.85, alt: 13000, tw: 0.38, clmax: 2.15, composite: false,
    fus: { on: true, L: 29, D: 2.6, nose: 0.14, tail: 0.30 },
    wing: { span: 30, cr: 6.6, eta_k: 0.30, ck: 4.1, ct: 1.3, sweep_in: 33, sweep_out: 32, dihedral: 4, x_le: 8.4, z: -1, tc: 0.11 },
    ht: { on: true, span: 10, cr: 2.9, ct: 1.1, sweep: 35, x_le: 26.9, z: 4.9, ttail: true },
    vt: { n: 1, height: 4.9, cr: 4.8, ct: 2.8, sweep: 45, x_le: 23.6, y: 0 },
    eng: { n: 2, type: 'turbofan', mount: 'aft' } },
  fighter: { name: 'Delta-wing fighter', cls: 'fighter', pax: 1, crew: 0, range_km: 2800, mach: 0.85, alt: 10000, tw: 1.05, clmax: 1.3, composite: true,
    fus: { on: true, L: 15.5, D: 1.6, nose: 0.25, tail: 0.10 },
    wing: { span: 10.8, cr: 8.6, eta_k: 0.5, ck: 4.5, ct: 0.7, sweep_in: 52, sweep_out: 52, dihedral: -2, x_le: 4.0, z: 0, tc: 0.045 },
    ht: { on: false, span: 6, cr: 2.5, ct: 0.8, sweep: 45, x_le: 13, z: 0, ttail: false },
    vt: { n: 1, height: 3.3, cr: 3.9, ct: 1.0, sweep: 50, x_le: 10.6, y: 0 },
    eng: { n: 2, type: 'internal', mount: 'internal' } },
  hypersonic: { name: 'Hypersonic cruiser (Mach 6)', cls: 'hypersonic', pax: 24, crew: 3, range_km: 4000, mach: 6, alt: 30000, tw: 0.75, clmax: 1.1, composite: true,
    fus: { on: true, L: 34, D: 2.4, nose: 0.38, tail: 0.10 },
    wing: { span: 15, cr: 21, eta_k: 0.45, ck: 9, ct: 1.0, sweep_in: 74, sweep_out: 62, dihedral: 0, x_le: 8, z: 0, tc: 0.03 },
    ht: { on: false, span: 6, cr: 2.5, ct: 0.8, sweep: 45, x_le: 28, z: 0, ttail: false },
    vt: { n: 2, height: 3.2, cr: 4.5, ct: 1.2, sweep: 58, x_le: 27, y: 2.2 },
    eng: { n: 2, type: 'tbcc', mount: 'belly', boost: false },
    int: { fuel: 'jet', mat_wing: 'cmc', mat_fus: 'cmc' } },
  turboprop: { name: 'Regional turboprop', cls: 'turboprop', pax: 70, crew: 4, range_km: 1500, mach: 0.44, alt: 7000, tw: 0.11, clmax: 2.6, composite: false,
    fus: { on: true, L: 27, D: 2.85, nose: 0.12, tail: 0.27 },
    wing: { span: 27, cr: 2.6, eta_k: 0.40, ck: 2.6, ct: 1.4, sweep_in: 3, sweep_out: 3, dihedral: 2.5, x_le: 11.2, z: 1, tc: 0.15 },
    ht: { on: true, span: 7.3, cr: 2.0, ct: 1.2, sweep: 12, x_le: 24.6, z: 4.7, ttail: true },
    vt: { n: 1, height: 4.5, cr: 3.9, ct: 2.4, sweep: 34, x_le: 21.6, y: 0 },
    eng: { n: 2, type: 'turboprop', mount: 'wing' } },
  light: { name: 'Four-seat light aircraft', cls: 'light', pax: 4, crew: 0, range_km: 1100, mach: 0.17, alt: 2500, tw: 0.064, clmax: 2.0, composite: false,
    fus: { on: true, L: 8.3, D: 1.2, nose: 0.15, tail: 0.45 },
    wing: { span: 11.0, cr: 1.63, eta_k: 0.45, ck: 1.63, ct: 1.13, sweep_in: 0, sweep_out: 2, dihedral: 1.7, x_le: 2.1, z: 1, tc: 0.13 },
    ht: { on: true, span: 3.4, cr: 1.2, ct: 0.8, sweep: 8, x_le: 7.0, z: 0.1, ttail: false },
    vt: { n: 1, height: 1.5, cr: 1.4, ct: 0.6, sweep: 35, x_le: 6.8, y: 0 },
    eng: { n: 1, type: 'piston', mount: 'nose' } },
};

// slider limits used by the UI, the optimiser and VEDA
const LIMITS = {
  pax: [1, 900, 1], crew: [0, 30, 1], range_km: [300, 20000, 100], mach: [0.1, 12, 0.01], alt: [1000, 40000, 100], tw: [0.05, 1.6, 0.01], clmax: [1.2, 3.2, 0.05],
  'fus.L': [5, 85, 0.1], 'fus.D': [0.8, 8, 0.05], 'fus.nose': [0.06, 0.3, 0.01], 'fus.tail': [0.08, 0.5, 0.01],
  'wing.span': [5, 90, 0.1], 'wing.cr': [0.8, 40, 0.05], 'wing.eta_k': [0.1, 0.7, 0.01], 'wing.ck': [0.5, 20, 0.05], 'wing.ct': [0.3, 8, 0.05],
  'wing.sweep_in': [-5, 70, 0.5], 'wing.sweep_out': [-5, 65, 0.5], 'wing.dihedral': [-10, 12, 0.5], 'wing.x_le': [0, 60, 0.1], 'wing.z': [-1, 1, 1], 'wing.tc': [0.03, 0.2, 0.005],
  'ht.span': [1, 30, 0.1], 'ht.cr': [0.4, 10, 0.05], 'ht.ct': [0.2, 5, 0.05], 'ht.sweep': [0, 60, 0.5], 'ht.x_le': [2, 80, 0.1], 'ht.z': [-1, 12, 0.1],
  'vt.n': [0, 2, 1], 'vt.height': [0.5, 15, 0.1], 'vt.cr': [0.5, 14, 0.05], 'vt.ct': [0.2, 6, 0.05], 'vt.sweep': [0, 65, 0.5], 'vt.x_le': [2, 80, 0.1], 'vt.y': [0, 15, 0.1],
  'eng.n': [0, 4, 1],
};

/* ---------------- engines: operating Mach range and specific impulse ----------------
 * Isp (s) curves are smoothed from published engine-cycle studies (Heiser & Pratt,
 * "Hypersonic Airbreathing Propulsion"; Fry 2004; NASA X-43/X-51 data):
 *   turbojet with afterburner falls from ~3600 s (hydrocarbon) to ~1500 s at Mach 3.3;
 *   ramjet peaks ~1750 s near Mach 3.5; scramjet ~1450 s (hydrocarbon) or ~3700 s
 *   (hydrogen) at Mach 5, falling with Mach. Hydrogen multiplies ram/turbine Isp by ~2.5.
 * A dual-mode engine runs as a ramjet (subsonic combustion) below ~Mach 5 and as a
 * scramjet (supersonic combustion) above; TBCC adds a turbine stage for take-off. */
const ENGINES = {
  turbofan: { label: 'Turbofan', lo: 0, hi: 0.95, static: true },
  turboprop: { label: 'Turboprop', lo: 0, hi: 0.7, static: true },
  piston: { label: 'Piston + propeller', lo: 0, hi: 0.5, static: true },
  internal: { label: 'Buried jets with afterburner', lo: 0, hi: 2.5, static: true },
  ramjet: { label: 'Ramjet', lo: 2, hi: 6, static: false, start: 2 },
  scramjet: { label: 'Scramjet', lo: 4.5, hi: 12, static: false, start: 4.5 },
  ramscram: { label: 'Dual-mode ramjet + scramjet', lo: 2.5, hi: 10, static: false, start: 2.5 },
  tbcc: { label: 'Combined cycle: turbine + ramjet + scramjet', lo: 0, hi: 10, static: true },
};
const AIRBREATHING_HS = ['ramjet', 'scramjet', 'ramscram', 'tbcc'];
function isp(type, M, fuel) {
  const h2 = fuel === 'h2';
  const tj = M <= 3.4 ? (h2 ? 2.5 : 1) * Math.max(1500, 3600 - 640 * M) : 0;
  const ram = M >= 1.5 && M <= 7 ? (h2 ? 2.5 : 1) * 1750 * Math.exp(-(((M - 3.5) / 1.9) ** 2)) : 0;
  const scr = M >= 4.5 ? (h2 ? 3700 * Math.exp(-0.1 * (M - 5)) : 1450 * Math.exp(-0.13 * (M - 5))) * Math.min(1, (M - 4) / 1) : 0;
  if (type === 'ramjet') return ram;
  if (type === 'scramjet') return scr;
  if (type === 'ramscram') return M >= 2.5 ? Math.max(ram, scr) : 0;
  if (type === 'tbcc') return Math.max(tj, M >= 2 ? ram : 0, scr);
  return 0;
}
function ispMode(type, M, fuel) {
  if (!AIRBREATHING_HS.includes(type)) return '';
  const h2 = fuel === 'h2', tj = M <= 3.4 ? (h2 ? 2.5 : 1) * Math.max(1500, 3600 - 640 * M) : 0;
  const ram = M >= 1.5 && M <= 7 ? (h2 ? 2.5 : 1) * 1750 * Math.exp(-(((M - 3.5) / 1.9) ** 2)) : 0;
  const scr = isp('scramjet', M, fuel);
  if (type === 'tbcc' && tj >= ram && tj >= scr) return 'turbine';
  return scr >= ram ? 'scramjet' : 'ramjet';
}

function clone(o) { return JSON.parse(JSON.stringify(o)); }
function get(d, path) { return path.split('.').reduce((o, k) => o == null ? o : o[k], d); }
function set(d, path, v) {
  const ks = path.split('.'), last = ks.pop(), o = ks.reduce((a, k) => a[k], d);
  if (typeof v === 'number' && LIMITS[path]) { const [lo, hi] = LIMITS[path]; v = Math.min(hi, Math.max(lo, v)); }
  o[last] = v;
}

/* ---------------- geometry ---------------- */
// half-span stations {y, x (LE), z, c}
function wingStations(w, D) {
  const b2 = w.span / 2, yk = w.eta_k * b2, td = Math.tan(w.dihedral * D2R);
  const zr = w.z * (D ? D * 0.38 : 0);
  const xk = w.x_le + yk * Math.tan(w.sweep_in * D2R);
  const xt = xk + (b2 - yk) * Math.tan(w.sweep_out * D2R);
  return [{ y: 0, x: w.x_le, z: zr, c: w.cr }, { y: yk, x: xk, z: zr + yk * td, c: w.ck }, { y: b2, x: xt, z: zr + b2 * td, c: w.ct }];
}
function tailStations(t, zbase) {
  const b2 = t.span / 2;
  return [{ y: 0, x: t.x_le, z: zbase, c: t.cr }, { y: b2, x: t.x_le + b2 * Math.tan(t.sweep * D2R), z: zbase, c: t.ct }];
}
function interp(st, y) {
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i], b = st[i + 1];
    if (y <= b.y + 1e-9 || i === st.length - 2) {
      const t = b.y > a.y ? (y - a.y) / (b.y - a.y) : 0;
      return { y, x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z), c: a.c + t * (b.c - a.c) };
    }
  }
}
// planform integrals (full span): area, MAC, x of MAC LE, y of MAC
function planform(st) {
  let S = 0, I2 = 0, Ix = 0, Iy = 0;
  const n = 400, b2 = st[st.length - 1].y;
  for (let i = 0; i < n; i++) {
    const y0 = b2 * i / n, y1 = b2 * (i + 1) / n, p = interp(st, (y0 + y1) / 2), dy = y1 - y0;
    S += p.c * dy; I2 += p.c * p.c * dy; Ix += p.c * p.x * dy; Iy += p.c * p.y * dy;
  }
  return { S: 2 * S, mac: I2 / S, xmac: Ix / S, ymac: Iy / S, span: 2 * b2 };
}
function sweepAt(st, frac) { // outboard-panel sweep at a chord fraction
  const a = st[st.length - 2], b = st[st.length - 1];
  return Math.atan(((b.x + frac * b.c) - (a.x + frac * a.c)) / Math.max(b.y - a.y, 1e-6));
}

/* ---------------- vortex lattice ---------------- */
function surfacePanels(st, ns, nc, tag) {
  const b2 = st[st.length - 1].y, P = [];
  const eta = i => b2 * (1 - Math.cos(Math.PI * i / (2 * ns)));   // cosine spacing towards the tip
  const strips = [];
  for (let s = -1; s <= 1; s += 2) {
    for (let i = 0; i < ns; i++) {
      const ya = eta(i), yb = eta(i + 1), pa = interp(st, ya), pb = interp(st, yb), pm = interp(st, (ya + yb) / 2);
      const strip = { tag, side: s, y: s * (ya + yb) / 2, c: pm.c, dy: yb - ya, panels: [] };
      for (let k = 0; k < nc; k++) {
        const f0 = k / nc, f1 = (k + 1) / nc, fq = f0 + 0.25 * (f1 - f0), f3 = f0 + 0.75 * (f1 - f0);
        let A = [pa.x + fq * pa.c, s * ya, pa.z], B = [pb.x + fq * pb.c, s * yb, pb.z];
        if (s < 0) { const t = A; A = B; B = t; }                       // keep A->B in +y direction
        const C = [pm.x + f3 * pm.c, s * (ya + yb) / 2, pm.z];
        // normal from panel diagonals
        const p1 = [pa.x + f0 * pa.c, s * ya, pa.z], p2 = [pb.x + f1 * pb.c, s * yb, pb.z];
        const p3 = [pb.x + f0 * pb.c, s * yb, pb.z], p4 = [pa.x + f1 * pa.c, s * ya, pa.z];
        let n = cross(sub(p2, p1), sub(p3, p4)); if (n[2] < 0) n = n.map(v => -v);
        const L = Math.hypot(...n); n = n.map(v => v / L);
        const panel = { A, B, C, n, tag, strip };
        strip.panels.push(panel); P.push(panel);
      }
      strips.push(strip);
    }
  }
  return { P, strips };
}
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function segV(P, A, B, out) { // induced velocity of a unit vortex segment A->B at P, accumulated into out
  const r1 = sub(P, A), r2 = sub(P, B), r0 = sub(B, A), c = cross(r1, r2), c2 = dot(c, c);
  const l1 = Math.hypot(...r1), l2 = Math.hypot(...r2);
  if (c2 < 1e-10 * dot(r0, r0) || l1 < 1e-9 || l2 < 1e-9) return;
  const k = dot(r0, [r1[0] / l1 - r2[0] / l2, r1[1] / l1 - r2[1] / l2, r1[2] / l1 - r2[2] / l2]) / (4 * Math.PI * c2);
  out[0] += k * c[0]; out[1] += k * c[1]; out[2] += k * c[2];
}
function horseshoeV(P, pan, far, out) {
  const Ainf = [pan.A[0] + far, pan.A[1], pan.A[2]], Binf = [pan.B[0] + far, pan.B[1], pan.B[2]];
  segV(P, Ainf, pan.A, out); segV(P, pan.A, pan.B, out); segV(P, pan.B, Binf, out);
}
function solveLinear(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    const Ai = A[i], piv = Ai[i];
    for (let r = i + 1; r < n; r++) { const Ar = A[r], f = Ar[i] / piv; if (f === 0) continue; for (let c = i; c < n; c++) Ar[c] -= f * Ai[c]; b[r] -= f * b[i]; }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
  return x;
}
/* VLM at angle of attack alpha (deg) with unit freestream. Returns CL, Cm about xref,
   spanwise loading of the wing, and the lift slope / neutral point via two angles. */
function vlm(surfaces, Sref, cref, xref, ns = 14, nc = 4) {
  const all = [], wingStrips = [];
  let span = 0;
  for (const s of surfaces) {
    const { P, strips } = surfacePanels(s.st, s.tag === 'wing' ? ns : Math.max(6, ns >> 1), s.tag === 'wing' ? nc : 3, s.tag);
    all.push(...P); if (s.tag === 'wing') { wingStrips.push(...strips); span = 2 * s.st[s.st.length - 1].y; }
  }
  const N = all.length, far = 200 * Math.max(span, 10), M = [];
  for (let i = 0; i < N; i++) {
    const row = new Array(N), C = all[i].C, n = all[i].n;
    for (let j = 0; j < N; j++) { const v = [0, 0, 0]; horseshoeV(C, all[j], far, v); row[j] = dot(v, n); }
    M.push(row);
  }
  // LU-free: solve twice (alpha = 0 and 4 deg) by copying
  const res = [0, 4].map(aDeg => {
    const a = aDeg * D2R, V = [Math.cos(a), 0, Math.sin(a)];
    const g = solveLinear(M.map(r => r.slice()), all.map(p => -dot(V, p.n)));
    let Fz = 0, Fx = 0, My = 0;
    all.forEach((p, i) => {
      const l = sub(p.B, p.A), F = cross(V, l).map(v => v * g[i]);   // rho = 1
      const m = [(p.A[0] + p.B[0]) / 2 - xref, (p.A[1] + p.B[1]) / 2, (p.A[2] + p.B[2]) / 2];
      Fz += F[2]; Fx += F[0]; My += cross(m, F)[1];
      p.g = g[i];
    });
    const L = Fz * Math.cos(a) - Fx * Math.sin(a), q = 0.5;
    const load = wingStrips.map(s => ({ y: s.y, c: s.c, gamma: s.panels.reduce((t, p) => t + p.g, 0) }));
    return { CL: L / (q * Sref), Cm: My / (q * Sref * cref), load };
  });
  const dCL = res[1].CL - res[0].CL, dCm = res[1].Cm - res[0].Cm;
  const CLa = dCL / (4 * D2R);
  return { CLa, xnp: xref - cref * dCm / dCL, CL0: res[0].CL, load: res[1].load.map((s, i) => ({ y: s.y, c: s.c, gamma: s.gamma - res[0].load[i].gamma })), panels: N };
}

/* ---------------- analysis ---------------- */
function analyse(d) {
  const C = CLASS[d.cls], w = d.wing, f = d.fus;
  const D = f.on ? f.D : 0;
  const wst = wingStations(w, D), wp = planform(wst);
  const S = wp.S, b = w.span, AR = b * b / S, cbar = wp.mac;
  const lamLE = sweepAt(wst, 0), lamQ = sweepAt(wst, 0.25), lamM = sweepAt(wst, 0.4);
  const atm = isa(d.alt), V = d.mach * atm.a, q = 0.5 * atm.rho * V * V;
  const Lref = f.on ? f.L : wst[0].c * 1.0;

  // tails
  const htZ = f.on ? (d.ht.ttail ? d.vt.height + D * 0.3 : d.ht.z) : d.ht.z;
  const hst = d.ht.on ? tailStations(d.ht, htZ) : null, hp = hst ? planform(hst) : null;
  const vtS = d.vt.n * 0.5 * d.vt.height * (d.vt.cr + d.vt.ct);
  const vtMac = (2 / 3) * (d.vt.cr + d.vt.ct - d.vt.cr * d.vt.ct / (d.vt.cr + d.vt.ct));
  const vtX = d.vt.x_le + (d.vt.height * (d.vt.cr + 2 * d.vt.ct) / (3 * (d.vt.cr + d.vt.ct))) * Math.tan(d.vt.sweep * D2R) + 0.25 * vtMac;

  // ---- drag build-up ----
  const cf = Lc => 0.455 / (Math.pow(Math.log10(Math.max(V * Lc / atm.nu, 1e5)), 2.58) * Math.pow(1 + 0.144 * d.mach * d.mach, 0.65));
  const sup = d.mach >= 1;
  const ffWing = tc => sup ? 1 : (1 + 0.6 / 0.3 * tc + 100 * Math.pow(tc, 4)) * (1.34 * Math.pow(d.mach, 0.18) * Math.pow(Math.cos(lamM), 0.28));
  const comps = [];
  const Sexp = Math.max(S - (f.on ? w.cr * D : 0), 0.3 * S);
  const tcEff = d.cls === 'bwb' ? Math.max(w.tc, 0.15) : w.tc;
  comps.push({ name: 'Wing', Swet: 2 * (1 + 0.2 * tcEff) * Sexp, cf: cf(cbar), ff: ffWing(tcEff), Q: 1.0 });
  if (f.on) {
    const fr = f.L / f.D, cyl = 1 - f.nose - f.tail;
    comps.push({ name: 'Fuselage', Swet: Math.PI * f.D * f.L * (cyl + 0.75 * f.nose + 0.62 * f.tail), cf: cf(f.L), ff: sup ? 1 : 1 + 60 / fr ** 3 + fr / 400, Q: 1.0 });
  }
  if (hp) comps.push({ name: 'Horizontal tail', Swet: 2.04 * hp.S, cf: cf(hp.mac), ff: ffWing(0.10), Q: 1.04 });
  if (vtS > 0) comps.push({ name: 'Vertical tail', Swet: 2.04 * vtS, cf: cf(vtMac), ff: ffWing(0.10), Q: 1.04 });

  // Oswald factor, Obert's transport-aircraft fit; highly swept/delta wings lose leading-edge suction
  const oswald = Math.min(0.9, (1 / (1.05 + 0.007 * Math.PI * AR)) * (lamLE / D2R > 40 ? 0.82 : 1));
  const kappa = C.jet ? 0.935 : 0.87;
  const korn = CL => kappa / Math.cos(lamQ) - w.tc / Math.cos(lamQ) ** 2 - CL / (10 * Math.cos(lamQ) ** 3);

  // ---- propulsion ----
  // cruise TSFC: from the engine's bypass and pressure ratio when set (empirical fit to
  // CFM56 / GEnx / LEAP / low-bypass military engines), else the class value
  const eI = d.int || {};
  const E = ENGINES[d.eng.type] || ENGINES.turbofan, hs = AIRBREATHING_HS.includes(d.eng.type), fuel = eI.fuel || 'jet';
  const ispC = hs ? isp(d.eng.type, d.mach, fuel) : 0;
  const sfc = () => {
    if (hs) return 3600 / Math.max(ispC, 150);                                  // engine off-design: near-zero Isp
    if (!C.jet) return C.cbhp * (V * FT) / (550 * 0.82);                       // 1/h
    const base = eI.bpr != null && d.eng.type === 'turbofan' ? 0.47 + 0.47 * Math.exp(-0.22 * eI.bpr) + 0.0015 * (35 - (eI.opr || 35)) : C.sfc;
    return base * (d.mach > 0.9 ? 1 + 0.45 * (d.mach - 0.9) : 1) * (fuel === 'h2' ? 0.4 : 1);   // supersonic: afterburner / ram losses
  };
  // acceleration to cruise for supersonic designs: energy method, average 1/Isp over the climb
  const accelFrac = (() => {
    if (d.mach < 1) return 0.985;
    let inv = 0, n = 0;
    for (let M = 0.4; M <= d.mach; M += 0.1) {
      let I = hs ? isp(d.eng.type, M, fuel) : 3600 / (C.sfc * (M > 0.9 ? 1 + 0.45 * (M - 0.9) : 1));
      if (hs && !E.static && M < E.start) continue;                           // the booster does this part
      inv += 1 / Math.max(I, 300); n++;
    }
    const invIsp = n ? inv / n : 1 / 1500;
    return Math.exp(-1.6 * (V + G * d.alt / V) * invIsp / G);
  })();
  // aerodynamic heating, radiation-equilibrium surfaces (emissivity 0.85):
  //   skin: convective flux h (Trec - Tw), Reynolds analogy St = 0.001, recovery factor 0.89
  //   leading edge: Sutton-Graves stagnation flux 1.83e-4 sqrt(rho / rn) V^3, rn = 5 cm, capped at stagnation temperature
  const epsSig = 0.85 * 5.670e-8, Tr0 = atm.T * (1 + 0.2 * 0.89 * d.mach * d.mach), T00 = atm.T * (1 + 0.2 * d.mach * d.mach);
  const hConv = 0.001 * atm.rho * V * 1005;
  let Trec = Tr0; for (let i = 0, lo = atm.T, hi = Tr0; i < 60; i++) { Trec = 0.5 * (lo + hi); if (hConv * (Tr0 - Trec) > epsSig * Trec ** 4) lo = Trec; else hi = Trec; }
  const Tstag = Math.min(T00, Math.pow(1.83e-4 * Math.sqrt(atm.rho / 0.05) * V ** 3 / epsSig, 0.25));
  // supersonic wave drag (Raymer 12.51, Sears-Haack body scaled by E_WD)
  const Ltot = Math.max(f.on ? f.L : 0, wst[wst.length - 1].x + wst[wst.length - 1].c, w.x_le + w.cr);
  const Amax = (f.on ? Math.PI * f.D * f.D / 4 : 0) + 0.7 * w.tc * S * cbar / Math.max(w.cr, 0.1);
  const EWD = d.cls === 'hypersonic' ? 1.4 : d.cls === 'fighter' ? 1.8 : 2.2;
  const Me = Math.max(d.mach, 1.2);
  const waveFac = Math.max(0.3, 1 - 0.386 * Math.pow(Me - 1.2, 0.57) * (1 - Math.PI * Math.pow(lamLE / D2R, 0.77) / 100));
  const CDwave = sup ? EWD * waveFac * 4.5 * Math.PI * Amax * Amax / (Ltot * Ltot) / S : 0;   // Sears-Haack D/q = 9 pi Amax^2 / (2 l^2)

  // ---- sizing: find W0 such that W0 = Wpay / (1 - We/W0 - Wf/W0) ----
  const Wpay = d.pax * 95 + d.crew * 90 + (d.cls === 'fighter' ? 2000 : 0);  // fighter: pilot + weapons
  let rangeKm = d.range_km;
  function sizeAt(W0) {
    const WS = W0 / S;
    const Tn = C.jet ? d.tw * W0 * G : 0;
    const nEng = Math.max(d.eng.n, d.eng.type === 'internal' ? 1 : 0);
    const Teng_kN = nEng ? Tn / nEng / 1000 : 0;
    const Peng_MW = !C.jet && nEng ? d.tw * W0 * LB * 0.7457 / nEng / 1000 : 0;
    const bprK = eI.bpr != null ? Math.sqrt((1 + eI.bpr) / 10) : 1;   // fan diameter grows with bypass ratio (BPR 9 reference)
    const nacelle = d.eng.type === 'turbofan' ? { dn: Math.min(4.8, 0.19 * Math.sqrt(Math.max(Teng_kN, 5)) * bprK), ln: 0 }
      : d.eng.type === 'turboprop' ? { dn: 0.95 * Math.pow(Math.max(Peng_MW, 0.2), 0.3), ln: 0 } : null;
    if (nacelle) nacelle.ln = (d.eng.type === 'turbofan' ? 1.7 : 3.2) * nacelle.dn;
    const cs = comps.slice();
    if (nacelle && d.eng.mount !== 'internal' && d.eng.mount !== 'nose' && d.eng.n > 0)
      cs.push({ name: 'Nacelles', Swet: d.eng.n * Math.PI * nacelle.dn * nacelle.ln * 0.9, cf: cf(nacelle.ln), ff: 1 + 0.35 / (nacelle.ln / nacelle.dn), Q: d.eng.mount === 'wing' ? 1.3 : 1.2 });
    let CD0 = cs.reduce((s, c) => s + c.cf * c.ff * c.Q * c.Swet, 0) / S * 1.06;    // +6 % misc (upsweep, leakage, protuberances)
    if (!C.jet) CD0 += 0.0025;                                                       // propeller slipstream, cooling
    if (hs) CD0 += 0.0015;                                                           // inlet spillage, ramp and nozzle base drag
    const Wmid = W0 * 0.86, CLc = Wmid * G / (q * S);
    const Mdd = korn(CLc), Mcrit = Mdd - Math.cbrt(0.1 / 80);
    let CDw = d.mach > Mcrit ? 20 * (d.mach - Mcrit) ** 4 : 0;
    let k = 1 / (Math.PI * AR * oswald);
    if (sup) { CDw = CDwave; k = Math.max(k, 0.6 * Math.sqrt(Me * Me - 1) / 4); }   // supersonic drag due to lift (no leading-edge suction)
    const CD = CD0 + CDw + k * CLc * CLc;
    let LD = CLc / CD, LDmax = 0.5 / Math.sqrt((CD0 + CDw) * k);
    if (sup) { const kuch = 4 * (d.mach + 3) / d.mach; LD = Math.min(LD, kuch); LDmax = Math.min(LDmax, kuch); }   // Küchemann L/D barrier
    const c = sfc() / 3600, R = rangeKm * 1000;
    const cruise = Math.exp(-R * c / (V * LD));
    const reserve = sup ? 0.97 : Math.exp(-1800 * c * 0.9 / LDmax);                  // 30 min hold (supersonic: 3 % fuel)
    const div = C.jet && d.cls !== 'fighter' && !sup ? Math.exp(-370e3 * c / (V * 0.85 * LD)) : 1; // 200 nm alternate
    const mf = 0.97 * accelFrac * cruise * 0.995 * reserve * div * 0.995;
    const Wf = 1.06 * (1 - mf);
    const [a, bb, c1, c2, c3, c4, c5] = C.ew;                                       // Raymer Table 6.1
    const W0lb = W0 * LB, WSpsf = WS * LB / (FT * FT), Vkt = V * 1.94384;
    let We = a + bb * Math.pow(W0lb, c1) * Math.pow(AR, c2) * Math.pow(d.tw, c3) * Math.pow(WSpsf, c4) * Math.pow(C.jet ? Math.max(d.mach, 0.3) : Vkt * 1.15, c5);
    if (d.composite) We *= 0.92;                                                     // Raymer: composites 0.85-0.95
    if (Trec > 450) We += Math.min(0.12, 0.035 * (Trec - 450) / 300);                // thermal protection, hot structure
    if (fuel === 'h2') We += 0.3 * Wf;                                               // insulated cryogenic tanks
    // geometry sensitivity the statistical fit lacks: wing weight ~ (t/c)^-0.4 / cos(sweep) (Raymer 15.25)
    const tcRef = d.cls === 'hypersonic' ? 0.035 : C.jet ? 0.12 : 0.15, swRef = d.cls === 'hypersonic' ? 65 : C.jet ? 25 : 2;
    We += 0.10 * (Math.pow(w.tc / tcRef, -0.4) * Math.cos(swRef * D2R) / Math.cos(lamQ) - 1);
    return { W0, Wreq: Wpay / Math.max(1 - We - Wf, 1e-3), We, Wf, CD0, CLc, LD, LDmax, Mdd, CDw, k, cs, nacelle, Teng_kN, Peng_MW, feasible: 1 - We - Wf > 0.03 };
  }
  // scan upward for the first closure point, then bisect
  function close() {
    for (let W = Wpay * 1.05; W < Wpay * 400 && W < 3e6; W *= 1.15) {
      const r = sizeAt(W);
      if (r.feasible && r.Wreq <= W) {
        let a = W / 1.15, b = W;
        for (let i = 0; i < 50; i++) { const m = 0.5 * (a + b), rm = sizeAt(m); if (rm.feasible && rm.Wreq <= m) b = m; else a = m; }
        return sizeAt(b);
      }
    }
    return null;
  }
  let out = close(), maxRange = null;
  if (!out) {
    // the mission is impossible for this airframe: find the longest range it can fly,
    // and report the aircraft sized for that range so every number stays physical
    let lo = 0, hi = d.range_km;
    rangeKm = 200; const ok = close();
    if (ok) {
      for (let i = 0; i < 22; i++) { rangeKm = 0.5 * (lo + hi); if (close()) lo = rangeKm; else hi = rangeKm; }
      maxRange = Math.floor(lo / 50) * 50; rangeKm = Math.max(maxRange, 200); out = close();
    } else { maxRange = 0; rangeKm = 200; out = sizeAt(Wpay * 3); }
  }
  out.feasible = maxRange === null;
  let W0 = out.W0;
  const WS = W0 / S;

  // ---- field performance ----
  const sl = isa(0);
  const CLto = 0.8 * d.clmax;
  // average thrust/weight during the ground roll: jets lose ~15 % with speed;
  // propellers: T = eta P / V evaluated at 0.7 V_LOF (power loading tw in hp/lb)
  let Tavg_W = 0.85 * d.tw;
  if (!C.jet) { const Vlof = 1.1 * Math.sqrt(2 * WS * G / (sl.rho * CLto)); Tavg_W = 0.75 * (d.tw * 745.7 * LB) / (0.7 * Vlof) / G; }
  const mu_r = 0.03;
  const sg = 1.21 * WS / (sl.rho * CLto * Math.max(Tavg_W - mu_r, 0.02));
  let tofl = sg * (C.jet ? 1.66 : 1.35) + (C.jet ? 150 : 60);
  const selfTO = E.static !== false;
  if (!selfTO) tofl = Infinity;
  const Wland = W0 * (d.cls === 'fighter' ? 0.75 : d.cls === 'light' ? 0.97 : 0.84);
  const Vs = Math.sqrt(2 * Wland * G / (sl.rho * S * d.clmax)), Vapp = 1.23 * Vs;
  const WSl = Wland / S * LB / (FT * FT);
  const lfl = (80 * WSl / d.clmax + (C.jet ? 1000 : 450)) * 1.667 / FT;
  // cruise thrust check (jets: lapse ~ sigma^0.75)
  let thrustOK = true, cruiseT = 0, cruiseD = 0;
  if (C.jet) {
    const inRange = d.mach >= E.lo && d.mach <= E.hi;
    let lapse;
    if (hs && (d.mach >= 2 || !E.static)) lapse = inRange ? 1 : 0;                   // ram/scram: tw is the installed T/W at the design point
    else if (d.eng.type === 'internal' || d.eng.type === 'tbcc') lapse = Math.pow(atm.sigma, 0.75) * (d.mach <= 0.8 ? 1 - 0.3 * d.mach : 0.76 * (1 + 0.5 * (Math.min(d.mach, 2.5) - 0.8)));
    else lapse = Math.pow(atm.sigma, 0.75) * Math.max(0, 1 - 0.3 * d.mach);
    cruiseT = d.tw * W0 * G * lapse; cruiseD = W0 * 0.95 * G / out.LD; thrustOK = cruiseT >= cruiseD;
  }
  // rocket booster / carrier drop for engines with no static thrust: rocket Isp 265 s, gravity losses 25 %
  let boostM = 0;
  if (!selfTO && d.eng.boost) { const dV = Math.max(0, E.start * atm.a * 1.05 - 230) * 1.25; boostM = W0 * (Math.exp(dV / (265 * G)) - 1) / 0.88; }

  // ---- weight & balance ----
  const fx = f.on ? f.L : wst[0].c;
  const xmacLE = wp.xmac, xw = xmacLE + 0.4 * cbar;
  const groups = [];
  const WeKg = out.We * W0;
  const add = (name, m, x) => groups.push({ name, m, x });
  const wingM = 0.10 * W0 * (d.cls === 'bwb' ? 1.6 : 1) * (d.cls === 'light' ? 0.9 : 1);
  add('Wing', wingM, xw);
  if (hp) add('Horizontal tail', 0.012 * W0, hp.xmac + 0.4 * hp.mac);
  if (vtS > 0) add('Vertical tail', 0.010 * W0, vtX);
  let engX = xw;
  if (d.eng.mount === 'aft') engX = (f.on ? f.L * 0.72 : xw + cbar);
  else if (d.eng.mount === 'top') engX = wst[0].x + 0.78 * wst[0].c;
  else if (d.eng.mount === 'nose') engX = 0.06 * fx;
  else if (d.eng.mount === 'internal') engX = 0.72 * fx;
  else if (d.eng.mount === 'wing') { const st = interp(wst, 0.34 * b / 2); engX = st.x - 0.25 * (out.nacelle ? out.nacelle.ln : 2) + 0.1 * st.c; }
  add('Engines', C.eng * W0 * (eI.bpr != null && d.eng.type === 'turbofan' ? 1 + 0.03 * (eI.bpr - 9) : 1), engX);
  add('Landing gear', 0.04 * W0, xw + 0.05 * cbar);
  const fixed = WeKg - groups.reduce((s, g) => s + g.m, 0);
  const sysX = f.on ? (d.cls === 'light' ? 0.32 : 0.45) * f.L : wst[0].x + 0.45 * wst[0].c;
  add('Fuselage & systems', Math.max(fixed, 0.05 * W0), sysX);
  const payX = f.on ? (d.cls === 'light' ? 0.38 : d.cls === 'fighter' ? 0.25 : 0.5) * f.L : wst[0].x + 0.42 * wst[0].c;
  add('Payload', Wpay, payX);
  add('Fuel', out.Wf * W0, xmacLE + 0.38 * cbar);
  const xcg = groups.reduce((s, g) => s + g.m * g.x, 0) / groups.reduce((s, g) => s + g.m, 0);

  // ---- VLM: lift slope and neutral point ----
  const surf = [{ tag: 'wing', st: wst }];
  if (hst) surf.push({ tag: 'ht', st: hst });
  const v = vlm(surf, S, cbar, xcg);
  // compressibility (Prandtl-Glauert on lift slope, approximate)
  const beta = Math.sqrt(Math.max(1 - Math.min(d.mach, 0.9) ** 2, 0.2));
  const CLa = d.mach >= 1.2 ? Math.min(v.CLa / beta, 4 / Math.sqrt(d.mach * d.mach - 1)) : v.CLa / beta;
  // fuselage Munk moment (Raymer 16.25): Cm_alpha_fus = Kf Wf^2 Lf / (c S) per deg
  let xnp = v.xnp;
  if (f.on) {
    const pos = (wst[0].x + 0.25 * wst[0].c) / f.L * 100;
    const Kf = pos <= 10 ? 0.005 : pos >= 60 ? 0.034 : [[10, .005], [20, .006], [30, .009], [40, .013], [50, .020], [60, .034]].reduce((acc, p, i, arr) => (i && pos <= p[0] && pos > arr[i - 1][0]) ? arr[i - 1][1] + (pos - arr[i - 1][0]) / (p[0] - arr[i - 1][0]) * (p[1] - arr[i - 1][1]) : acc, 0.01);
    const CmaF = Kf * f.D * f.D * f.L / (cbar * S) / D2R;          // per rad
    xnp -= cbar * CmaF / v.CLa;
  }
  const SM = (xnp - xcg) / cbar;                                                     // low-speed margin (sizes handling)
  const SMsup = d.mach > 1 ? SM + 0.2 * Math.min(1, (d.mach - 1) / 0.5) : SM;        // supersonic aft shift of the aerodynamic centre

  // tail volumes
  const VH = hp ? hp.S * ((hp.xmac + 0.25 * hp.mac) - (wp.xmac + 0.25 * cbar)) / (S * cbar) : 0;
  const VV = vtS ? vtS * (vtX - (wp.xmac + 0.25 * cbar)) / (S * b) : 0;

  // economics-ish
  const fuelTrip = W0 * (1 - 0.97 * 0.985 * Math.exp(-rangeKm * 1000 * (sfc() / 3600) / (V * out.LD)));
  const perSeat = d.pax > 0 ? fuelTrip / 0.8 / (d.pax * rangeKm / 100) : 0;  // litres per seat per 100 km

  // ---- checks ----
  const checks = [];
  const chk = (ok, warn, label, val) => checks.push({ state: ok ? 'ok' : warn ? 'warn' : 'fail', label, val });
  chk(out.feasible, false, out.feasible ? 'Design closes (weights converge)' : `Mission range not reachable: max ${maxRange.toLocaleString()} km with this airframe`, out.feasible ? 'yes' : `${d.range_km.toLocaleString()} km asked`);
  const spanLim = d.cls === 'transport' ? (d.pax <= 230 ? 36 : 65) : C.span, code = spanLim === 36 ? ' (airport gate code C)' : spanLim === 65 ? ' (gate code E)' : '';
  chk(b <= spanLim, b <= spanLim * 1.03, `Span ≤ ${spanLim} m${code}`, `${b.toFixed(1)} m`);
  chk(SM >= C.sm[0] && SM <= C.sm[1], SM > C.sm[0] - 0.05 && SM < C.sm[1] + 0.08, `Static margin ${Math.round(C.sm[0] * 100)}–${Math.round(C.sm[1] * 100)} % MAC`, `${(SM * 100).toFixed(1)} %`);
  if (selfTO) chk(tofl <= C.tofl, tofl <= C.tofl * 1.15, `Take-off field ≤ ${C.tofl} m`, `${Math.round(tofl)} m`);
  chk(Vapp <= C.vapp, Vapp <= C.vapp * 1.06, `Approach speed ≤ ${C.vapp} m/s`, `${Vapp.toFixed(1)} m/s`);
  if (C.jet && d.mach < 1) chk(d.mach <= out.Mdd + 0.005, d.mach <= out.Mdd + 0.03, 'Cruise below drag-divergence Mach', `Mdd ${out.Mdd.toFixed(3)}`);
  if (C.jet) chk(d.mach >= E.lo && d.mach <= E.hi, d.mach <= E.hi * 1.05 && d.mach >= E.lo * 0.95, `${E.label} works at Mach ${E.lo}–${E.hi}`, `cruise Mach ${d.mach.toFixed(2)}` + (hs ? `, ${ispMode(d.eng.type, d.mach, fuel)} mode, Isp ${Math.round(ispC)} s` : ''));
  if (hs) chk(q >= 20e3 && q <= 95e3, q >= 12e3 && q <= 120e3, 'Dynamic pressure in the air-breathing corridor 20–95 kPa', `${(q / 1000).toFixed(0)} kPa`);
  // drop mass (vehicle + booster) against real carrier aircraft: B-52 class about 25 t (X-43A + Pegasus), Stratolaunch about 250 t
  if (!selfTO) checks.push(d.eng.boost ? { state: (W0 + boostM) <= CARRIER_T.b52 * 1000 ? 'ok' : (W0 + boostM) <= CARRIER_T.max * 1000 ? 'warn' : 'fail', label: `Launch: carrier drop + rocket booster to Mach ${E.start}`, val: `drop mass ≈ ${((W0 + boostM) / 1000).toFixed(1)} t (booster ${(boostM / 1000).toFixed(1)} t)${(W0 + boostM) > CARRIER_T.max * 1000 ? `; no aircraft can carry more than about ${CARRIER_T.max} t` : (W0 + boostM) > CARRIER_T.b52 * 1000 ? '; needs a Stratolaunch-class carrier' : ''}` }
    : { state: 'fail', label: `${E.label} gives no thrust standing still`, val: 'add a turbine stage (combined cycle) or a rocket booster' });
  if (sup) chk(out.LD >= 0.55 * 4 * (d.mach + 3) / d.mach, out.LD >= 0.35 * 4 * (d.mach + 3) / d.mach, 'Cruise L/D near the Küchemann limit 4(M+3)/M', `${out.LD.toFixed(1)} of ${(4 * (d.mach + 3) / d.mach).toFixed(1)}`);
  if (C.jet) chk(thrustOK, cruiseT > 0.9 * cruiseD, 'Enough thrust at cruise altitude', `${Math.round(cruiseT / 1000)} vs ${Math.round(cruiseD / 1000)} kN`);
  if (hp) chk(VH >= 0.45 && VH <= 1.3, VH > 0.3, 'Horizontal tail volume 0.5–1.2', VH.toFixed(2));
  if (vtS) { const vr = d.cls === 'bwb' ? [0.015, 0.06] : [0.035, 0.11]; chk(VV >= vr[0] && VV <= vr[1], VV > vr[0] * 0.7, `Vertical tail volume ${vr[0]}–${vr[1]}`, VV.toFixed(3)); }
  if (!vtS && d.cls !== 'bwb') checks.push({ state: 'warn', label: 'No vertical tail', val: 'needs active yaw control' });

  return {
    W0, We: out.We * W0, Wf: out.Wf * W0, Wpay, WS, TW: d.tw, Tn: d.tw * W0 * G, Teng_kN: out.Teng_kN,
    S, AR, b, cbar, xmacLE, lamLE: lamLE / D2R, lamQ: lamQ / D2R, e: oswald, CD0: out.CD0, CLc: out.CLc, LD: out.LD, LDmax: out.LDmax, Mdd: out.Mdd, CDw: out.CDw, k: out.k,
    V, q, atm, CLa, xnp, xcg, SM, SMsup, VH, VV, tofl, lfl, Vs, Vapp, groups, comps: out.cs, nacelle: out.nacelle, load: v.load, vlmPanels: v.panels,
    sfc: sfc(), Wland, isp: hs ? ispC : 3600 / sfc(), mode: ispMode(d.eng.type, d.mach, fuel), Trec, Tstag, selfTO, boostM, engine: E, accelFrac, CDwave,
    perSeat, fuelTrip, checks, wst, hst, vtX, feasible: out.feasible, maxRange, rangeUsed: rangeKm, cls: C,
  };
}

/* ---------------- optimiser: pattern search on wing geometry ---------------- */
const OPT_VARS = ['wing.span', 'wing.cr', 'wing.sweep_out', 'wing.tc', 'wing.x_le'];
function penalty(d, a) {
  let p = 0;
  for (const c of a.checks) if (c.state === 'fail') p += 1; else if (c.state === 'warn') p += 0.15;
  return p;
}
function objective(d, goal) {
  const a = analyse(d);
  const base = goal === 'mtow' ? a.W0 / 1000 : goal === 'ld' ? -a.LD * 5 : a.Wf / 1000;
  return { J: base * (1 + penalty(d, a)) + penalty(d, a) * 20, a };
}
function optimise(d0, goal = 'fuel', iters = 160) {
  let d = clone(d0);
  const ratioK = d.wing.ck / d.wing.cr, ratioT = d.wing.ct / d.wing.cr;
  let best = objective(d, goal), step = OPT_VARS.map(p => 0.06 * Math.abs(get(d, p) || 1) + (p === 'wing.sweep_out' ? 2 : 0));
  let evals = 0;
  while (evals < iters && step.some((s, i) => s > 1e-3 * Math.abs(get(d, OPT_VARS[i]) || 1))) {
    let improved = false;
    for (let i = 0; i < OPT_VARS.length; i++) for (const sgn of [1, -1]) {
      const t = clone(d), p = OPT_VARS[i];
      set(t, p, get(t, p) + sgn * step[i]);
      if (p === 'wing.cr') { t.wing.ck = t.wing.cr * ratioK; t.wing.ct = t.wing.cr * ratioT; }
      if (p === 'wing.tc') t.wing.tc = Math.min(0.17, Math.max(d.cls === 'fighter' ? 0.035 : 0.08, t.wing.tc));
      if (d.cls === 'bwb' && p === 'wing.x_le') continue;
      const r = objective(t, goal); evals++;
      if (r.J < best.J - 1e-9) { d = t; best = r; improved = true; }
    }
    if (!improved) step = step.map(s => s * 0.5);
  }
  return { design: d, analysis: best.a, evals };
}

const API = { isa, CLASS, PRESETS, LIMITS, ENGINES, isp, clone, get, set, analyse, optimise, wingStations, tailStations, interp, planform, vlm };
if (typeof module !== 'undefined') module.exports = API; else root.AeroCore = API;
})(typeof window !== 'undefined' ? window : globalThis);
