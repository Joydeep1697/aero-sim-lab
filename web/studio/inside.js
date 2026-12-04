/* Aero Design Studio: internal design (structure, cabin, fuel, landing gear, engine core)
 * and weather stress tests. Extends window.AeroCore. Conceptual-design level methods:
 *   wing box    - bending moment from the vortex-lattice span loading at ultimate load
 *                 (limit load factor x 1.5), skin + spar-cap area A = M / (sigma h)
 *   fuselage    - hoop-stress skin thickness from cabin pressure differential
 *   cabin       - seats abreast from cabin width, rows x pitch + lavatories, galleys, exits
 *                 (CS-25.807 exit capacities), underfloor cargo volume
 *   fuel        - usable volume between the spars (wing + centre tank)
 *   gear        - tip-back angle, nose-wheel load share, tail-strike angle, engine clearance
 *   gusts       - Pratt-Walker gust load formula (CS-25.341 style derived gust velocities)
 */
(function (root) {
'use strict';
const A = root.AeroCore || require('./core.js');
const G = 9.80665, D2R = Math.PI / 180;

const MATERIALS = {
  al2024: { label: 'Aluminium 2024-T3', rho: 2780, sig: 290e6, hoop: 100e6, E: 73e9, Tmax: 420 },
  al7075: { label: 'Aluminium 7075-T6', rho: 2810, sig: 360e6, hoop: 110e6, E: 72e9, Tmax: 400 },
  alli:   { label: 'Aluminium-lithium 2099', rho: 2630, sig: 380e6, hoop: 120e6, E: 78e9, Tmax: 410 },
  cfrp:   { label: 'Carbon fibre (CFRP)', rho: 1580, sig: 520e6, hoop: 170e6, E: 70e9, Tmax: 450 },
  ti:     { label: 'Titanium Ti-6Al-4V', rho: 4430, sig: 650e6, hoop: 230e6, E: 114e9, Tmax: 800 },
  inconel:{ label: 'Nickel superalloy (Inconel 718)', rho: 8190, sig: 900e6, hoop: 300e6, E: 200e9, Tmax: 1250 },
  cmc:    { label: 'Ceramic composite (C/SiC)', rho: 2100, sig: 300e6, hoop: 100e6, E: 90e9, Tmax: 1900 },
};
const NLIMIT = { transport: 2.5, bwb: 2.5, bizjet: 2.5, turboprop: 2.5, light: 3.8, fighter: 7.0, hypersonic: 3.0 };

function defaults(d) {
  const c = d.cls, comp = d.composite;
  return {
    mat_wing: comp ? 'cfrp' : (c === 'light' ? 'al2024' : 'al7075'), mat_fus: comp ? 'cfrp' : 'al2024',
    spar_f: 0.15, spar_r: c === 'light' ? 0.6 : 0.65, rib_pitch: c === 'light' ? 0.45 : c === 'fighter' ? 0.5 : 0.62,
    frame_pitch: c === 'light' ? 0.4 : 0.53, stringer_pitch: 0.19,
    seat_pitch: c === 'bizjet' ? 1.3 : c === 'turboprop' ? 0.76 : c === 'light' ? 0.95 : 0.74, premium_rows: c === 'transport' && d.pax > 250 ? 6 : c === 'bizjet' ? 0 : 0,
    tank_span: c === 'fighter' ? 0.7 : c === 'bizjet' ? 0.93 : 0.85, centre_tank: c !== 'light' && c !== 'bwb', aux_tank: c === 'bizjet' ? 8 : 0,
    gear_h: c === 'transport' ? (d.pax > 250 ? 3.2 : 1.85) : ({ bwb: 2.2, bizjet: 1.1, turboprop: 1.2, light: 0.4, fighter: 1.15, hypersonic: 1.7 }[c] ?? 1.5),
    fuel: 'jet',
    tipback: 15,
    bpr: d.eng.type === 'turbofan' ? (c === 'bizjet' ? 5.5 : 10) : null, opr: d.eng.type === 'turbofan' ? (c === 'bizjet' ? 40 : 50) : null,
  };
}
function ensure(d) {
  const def = defaults(d);
  if (!d.int) d.int = {};
  for (const k in def) if (d.int[k] === undefined) d.int[k] = def[k];
  if (d.eng.type !== 'turbofan') { d.int.bpr = null; d.int.opr = null; }
  else if (d.int.bpr == null) { d.int.bpr = def.bpr; d.int.opr = def.opr; }
  return d;
}
const INT_LIMITS = {
  'int.spar_f': [0.1, 0.3, 0.01], 'int.spar_r': [0.5, 0.75, 0.01], 'int.rib_pitch': [0.3, 1.2, 0.01], 'int.frame_pitch': [0.3, 0.8, 0.01], 'int.stringer_pitch': [0.12, 0.3, 0.01],
  'int.seat_pitch': [0.68, 1.6, 0.01], 'int.premium_rows': [0, 20, 1], 'int.tank_span': [0.3, 0.95, 0.01], 'int.aux_tank': [0, 60, 0.5], 'int.gear_h': [0.3, 3, 0.05], 'int.tipback': [10, 20, 0.5],
  'int.bpr': [0.3, 15, 0.1], 'int.opr': [10, 60, 1],
};
Object.assign(A.LIMITS, INT_LIMITS);

// fuselage outer profile, same as the 3D model: radius and centreline height at x
function fusProfile(d, x) {
  const f = d.fus, L = f.L, Rr = f.D / 2, up = d.cls === 'fighter' ? 0 : 0.55 * Rr;
  const tN = x / (f.nose * L), tT = (x - (1 - f.tail) * L) / (f.tail * L);
  let r = Rr, zc = 0;
  if (tN < 1) { r = Rr * Math.sqrt(Math.max(0, 1 - (1 - tN) ** 2)); zc = d.cls === 'fighter' ? 0 : -0.12 * Rr * (1 - tN); }
  if (tT > 0) { r = Rr * (1 - 0.82 * Math.pow(tT, 1.4)); zc = up * Math.pow(tT, 1.6); }
  return { r: Math.max(r, 0.02), zc };
}

function internals(d, R) {
  ensure(d);
  const I = d.int, f = d.fus, w = d.wing, C = R.cls, out = { checks: [] };
  const chk = (ok, warn, label, val, sys) => out.checks.push({ state: ok ? 'ok' : warn ? 'warn' : 'fail', label, val, sys });
  const wst = R.wst, b2 = w.span / 2, mw = MATERIALS[I.mat_wing], mf = MATERIALS[I.mat_fus];
  const ysob = f.on ? f.D / 2 : 0;                     // side of body
  const tcAt = y => w.tc * (1 + 0.25 * (1 - y / b2)) * (d.cls === 'bwb' && y < w.eta_k * b2 ? 1.4 : 1);

  /* ---------- wing structure ---------- */
  const nLim = NLIMIT[d.cls] || 2.5, nUlt = 1.5 * nLim;
  const load = R.load.filter(p => p.y > 0).sort((a, b) => a.y - b.y);
  // integrate the VLM loading shape into lift per unit span carrying n_ult * W / 2 per side
  let area = 0; for (let i = 0; i < load.length; i++) { const y0 = i ? (load[i - 1].y + load[i].y) / 2 : 0, y1 = i < load.length - 1 ? (load[i].y + load[i + 1].y) / 2 : b2; load[i].dy = y1 - y0; area += load[i].gamma * load[i].dy; }
  const Lside = nUlt * R.W0 * G / 2;
  load.forEach(p => p.l = p.gamma / area * Lside);
  const stations = [];
  for (let i = 0; i <= 40; i++) {
    const y = ysob + (b2 - ysob) * i / 40, st = A.interp(wst, y);
    let M = 0, V = 0; for (const p of load) if (p.y > y) { M += p.l * p.dy * (p.y - y); V += p.l * p.dy; }
    const h = 0.88 * tcAt(y) * st.c * (1 - 0.15), wbox = (I.spar_r - I.spar_f) * st.c;  // effective box depth between spars
    const Acap = M / (mw.sig * Math.max(h, 0.02));           // each cover (upper and lower)
    const tSkin = Math.max(Acap / Math.max(wbox, 0.05), d.cls === 'light' ? 0.0008 : 0.0016);
    stations.push({ y, c: st.c, M, V, h, wbox, t: tSkin });
  }
  let mBend = 0; for (let i = 1; i < stations.length; i++) { const a = stations[i - 1], b = stations[i]; mBend += (a.t * a.wbox + b.t * b.wbox) / 2 * (b.y - a.y) * 2 * mw.rho; }
  mBend *= 2;                                                 // both wings
  const ribs = Math.round((b2 - ysob) / I.rib_pitch) * 2;
  const wingStruct = mBend * 1.75;                            // + spar webs, ribs, fasteners, joints
  const tipDefl = (() => { // cantilever beam, loading proportional to VLM, EI from covers, at 1 g
    let defl = 0, slope = 0; const n = stations.length;
    for (let i = 0; i < n - 1; i++) { const s = stations[i], I2 = 2 * s.t * s.wbox * (s.h / 2) ** 2, Mg = s.M / nUlt, k = Mg / (mw.E * Math.max(I2, 1e-6)), dy = stations[i + 1].y - s.y; slope += k * dy; defl += slope * dy; }
    return defl;
  })();
  out.struct = { nLim, nUlt, rootM: stations[0].M, rootV: stations[0].V, tRoot: stations[0].t, tTip: stations[stations.length - 1].t, ribs, spars: d.cls === 'bwb' ? 3 : 2, stations,
    wingStruct, wingStat: R.groups.find(g => g.name === 'Wing').m, mat: mw.label, tipDefl };
  chk(stations[0].h > 0.1, stations[0].h > 0.06, 'Wing box deep enough at the root', `${(stations[0].h * 1000).toFixed(0)} mm`, 'structure');
  chk(stations[0].t < 0.03, stations[0].t < 0.045, 'Root skin thickness ≤ 30 mm', `${(stations[0].t * 1000).toFixed(1)} mm`, 'structure');
  chk(tipDefl / w.span < 0.06, tipDefl / w.span < 0.09, 'Wing-tip deflection at 1 g ≤ 6 % span', `${tipDefl.toFixed(2)} m`, 'structure');

  /* ---------- fuselage structure ---------- */
  const press = d.cls !== 'light' && d.cls !== 'fighter';
  const pCab = A.isa(2438).p, dp = press ? Math.max(pCab - A.isa(d.alt).p, 0) : 0;
  const Rf = f.on ? f.D / 2 : 0;
  const tHoop = press ? dp * Rf / mf.hoop : 0, tFus = Math.max(tHoop, d.cls === 'light' ? 0.0006 : 0.0012);
  const frames = f.on ? Math.round(f.L / I.frame_pitch) : 0, stringers = f.on ? Math.round(Math.PI * f.D / I.stringer_pitch) : 0;
  out.fus = { press, dp, tHoop, tFus, frames, stringers, mat: mf.label, floorZ: f.on ? -0.25 * f.D : 0 };
  if (press && f.on) chk(tHoop < 0.004, tHoop < 0.006, 'Pressure skin (hoop stress) ≤ 4 mm', `${(tHoop * 1000).toFixed(2)} mm`, 'structure');

  /* ---------- cabin ---------- */
  const cab = { ok: true };
  if (d.cls === 'fighter' || (d.cls === 'hypersonic' && d.pax <= 8)) { cab.kind = 'cockpit'; cab.abreast = 1; cab.rows = 1; cab.seats = []; }
  else if (d.cls === 'bwb') {
    const yIn = w.eta_k * b2 * 0.82, x0 = wst[0].x + 0.12 * wst[0].c, x1 = wst[0].x + 0.62 * wst[0].c;
    const area = 2 * yIn * (x1 - x0) * 0.62, need = d.pax * (I.seat_pitch * 0.5 + 0.18) + 0.25 * d.pax;
    cab.kind = 'bwb'; cab.area = area; cab.need = need; cab.abreast = Math.max(2, Math.floor(2 * yIn / 0.55)); cab.rows = Math.ceil(d.pax / cab.abreast);
    cab.seats = []; const pitch = I.seat_pitch;
    let k = 0;
    for (let r = 0; r < 80 && k < d.pax; r++) for (let j = 0; j < cab.abreast && k < d.pax; j++) {
      const y = -yIn + (j + 0.5) * (2 * yIn / cab.abreast); const x = x0 + 1 + r * pitch * 1.0; const st = A.interp(wst, Math.abs(y));
      if (x > Math.min(st.x + 0.62 * st.c, x1) || x < st.x + 0.12 * st.c) continue; if ((j + 1) % 7 === 0) continue; cab.seats.push({ x, y, prem: false }); k++;
    }
    cab.placed = cab.seats.length; cab.fits = cab.placed >= d.pax;
    chk(cab.fits, cab.placed >= 0.92 * d.pax, 'All passengers fit in the centre-body cabin', `${cab.placed}/${d.pax} seats`, 'cabin');
  } else if (f.on) {
    const wCab = 0.93 * f.D;
    let ab = 1; for (let n = 10; n >= 1; n--) { const aisles = n > 6 ? 2 : n >= 3 ? 1 : 0; if (n * 0.47 + aisles * 0.5 + 0.15 <= wCab) { ab = n; break; } }
    if (d.cls === 'light') ab = 2;
    const aisles = ab > 6 ? 2 : ab >= 3 ? 1 : 0;
    const premAb = Math.max(2, ab - 2), premRows = Math.min(I.premium_rows, Math.floor(d.pax / premAb));
    const econ = Math.max(0, d.pax - premRows * premAb), econRows = Math.ceil(econ / ab);
    const lavs = d.cls === 'light' ? 0 : Math.ceil(d.pax / 60), galleys = d.cls === 'light' ? 0 : Math.ceil(d.pax / 150);
    const exitPairs = d.cls === 'light' ? 1 : d.pax > 110 ? Math.ceil(d.pax / 110) : d.pax > 44 ? 2 : 1;  // Type A = 110 pax, Type I = 45 pax per pair
    const need = premRows * 0.97 + econRows * I.seat_pitch + Math.ceil(lavs / 2) * 0.9 + galleys * 1.2 + exitPairs * 0.4 + 0.5;
    const cockpit = d.cls === 'light' ? 0.6 : 2.2;
    const x0 = Math.max(f.nose * f.L * 0.85, cockpit + 0.5), avail = f.L * (1 - f.nose - 0.5 * f.tail) - 0.5 + (f.nose * f.L - x0);
    // seat positions (premium first, then economy), skipping galley/lav/exit zones
    const seats = []; let x = x0 + (galleys ? 1.2 : 0.3), k = 0;
    const aisleYs = aisles === 2 ? [-1, 1] : aisles === 1 ? [0] : [];
    const seatY = (n) => { const ys = [], blocks = aisles === 2 ? [Math.floor((n - 3) / 2) || 2, 3, 0] : null; const tot = n * 0.47 + aisles * 0.5; let yy = -tot / 2;
      const groups = aisles === 2 ? [Math.round((n - (n >= 9 ? 3 : n - 4)) / 2), n >= 9 ? 3 : n - 4, 0] : aisles === 1 ? [Math.ceil(n / 2), Math.floor(n / 2)] : [n];
      if (aisles === 2) groups[2] = n - groups[0] - groups[1];
      groups.forEach((g, gi) => { for (let i = 0; i < g; i++) { ys.push(yy + 0.235); yy += 0.47; } if (gi < groups.length - 1) yy += 0.5; }); return ys; };
    const exitEvery = Math.max(1, Math.round((premRows + econRows) / Math.max(exitPairs - 1, 1)));
    const exits = [x0 - 0.2];
    for (let r = 0; r < premRows; r++) { for (const y of seatY(premAb).map(v => v * 1.25)) if (k < d.pax) { seats.push({ x, y, prem: true }); k++; } x += 0.97; }
    for (let r = 0; r < econRows; r++) {
      if (r > 0 && exitPairs > 2 && r % exitEvery === 0 && exits.length < exitPairs - 1) { exits.push(x); x += 0.4; }
      for (const y of seatY(ab)) if (k < d.pax) { seats.push({ x, y, prem: false }); k++; }
      x += I.seat_pitch;
    }
    if (lavs) x += Math.ceil(lavs / 2) * 0.9;
    if (galleys > 1) x += 1.2;
    exits.push(x);
    Object.assign(cab, { kind: 'tube', abreast: ab, aisles, premAb, premRows, econRows, rows: premRows + econRows, lavs, galleys, exitPairs, need, avail, x0, xEnd: x, seats, exits, fits: need <= avail });
    chk(cab.fits, need <= avail * 1.04, `Cabin length fits ${d.pax} seats`, `${need.toFixed(1)} of ${avail.toFixed(1)} m`, 'cabin');
    if (d.cls !== 'light') {
      const Rr = f.D / 2, hgt = Rr - 0.25 * f.D, th = 2 * Math.acos(Math.max(-1, Math.min(1, (Rr - hgt) / Rr))), seg = Rr * Rr / 2 * (th - Math.sin(th));
      const cargoLen = Math.max(0, avail - 0.55 * w.cr - 3);
      cab.cargo = Math.max(0, seg * 0.7 * cargoLen - (I.aux_tank || 0)); cab.bagNeed = d.pax * 0.16;
      if (d.cls !== 'hypersonic') chk(cab.cargo >= cab.bagNeed, cab.cargo >= 0.8 * cab.bagNeed, 'Underfloor cargo holds bags', `${cab.cargo.toFixed(0)} m³ for ${cab.bagNeed.toFixed(0)} m³`, 'cabin');
    }
  }
  out.cabin = cab;

  /* ---------- fuel system ---------- */
  let Vw = 0; const yT0 = d.cls === 'bwb' ? w.eta_k * b2 : ysob;
  for (let i = 0; i < 30; i++) {
    const y0 = yT0 + (I.tank_span * b2 - yT0) * i / 30, y1 = yT0 + (I.tank_span * b2 - yT0) * (i + 1) / 30, st = A.interp(wst, (y0 + y1) / 2);
    Vw += (I.spar_r - I.spar_f) * st.c * 0.88 * tcAt((y0 + y1) / 2) * st.c * 0.85 * (y1 - y0);
  }
  Vw *= 2;
  const Vc = I.centre_tank ? (I.spar_r - I.spar_f) * w.cr * 0.88 * tcAt(0) * w.cr * 0.85 * (f.on ? f.D : 0.1 * w.span) : 0;
  // slender hypersonic bodies carry most fuel in integral fuselage tanks (aft of the cockpit, around the engine bay)
  let Vfus = 0;
  if (d.cls === 'hypersonic' && f.on) { for (let i = 0; i < 60; i++) { const x = f.L * (0.18 + 0.72 * (i + 0.5) / 60), r = fusProfile(d, x).r; Vfus += Math.PI * r * r * f.L * 0.72 / 60; } Vfus *= 0.6; }
  const rhoF = I.fuel === 'h2' ? 71 : 800;
  const Vaux = I.aux_tank || 0, cap = (Vw + Vc + Vaux + Vfus) * rhoF, needF = R.Wf;
  out.fuel = { Vw, Vc, Vaux, Vfus, cap, need: needF, y0: yT0, rho: rhoF, kind: I.fuel === 'h2' ? 'Liquid hydrogen' : 'Kerosene / JP-7' };
  chk(cap >= needF, cap >= 0.92 * needF, 'Tanks hold the mission fuel', `${(cap / 1000).toFixed(1)} t for ${(needF / 1000).toFixed(1)} t`, 'fuel');

  /* ---------- landing gear ---------- */
  const zBot = f.on ? -f.D / 2 : wst[0].z - 0.5 * tcAt(0) * wst[0].c;
  const zg = zBot - I.gear_h;
  const zcg = f.on ? 0 : wst[0].z;
  const xcgAft = R.xcg + 0.08 * R.cbar;
  const xm = xcgAft + (zcg - zg) * Math.tan(I.tipback * D2R);
  const xn = f.on ? Math.max(0.09 * f.L, 1.0) : wst[0].x + 0.1 * wst[0].c;
  const noseShare = (xm - R.xcg) / (xm - xn);
  let strike = 90;
  if (f.on) for (let x = xm + 1; x <= f.L; x += 0.25) { const p = fusProfile(d, x), zb = p.zc - p.r; strike = Math.min(strike, Math.atan2(zb - zg, x - xm) / D2R); }
  else { const xt = wst[0].x + wst[0].c; strike = Math.atan2(zBot - zg, xt - xm) / D2R; }
  const perWheel = d.cls === 'light' ? 700 : d.cls === 'fighter' ? 10000 : 20500;
  let wheels = Math.max(2, Math.ceil(0.92 * R.W0 / perWheel)); if (wheels % 2) wheels++;
  const struts = wheels <= 4 ? 2 : wheels <= 8 ? 2 : 4;
  const ym = f.on ? Math.max(0.65 * f.D, 0.11 * w.span) : 0.12 * w.span;
  let engClear = null;
  if (d.eng.mount === 'wing' && R.nacelle && d.eng.n > 0) {
    const ye = (d.eng.n >= 4 ? 0.3 : 0.34) * b2, st = A.interp(wst, ye), dn = R.nacelle.dn;
    const zLow = d.eng.type === 'turbofan' ? st.z - 0.55 * dn - dn / 2 : st.z - dn;
    engClear = zLow - zg;
    if (d.eng.type === 'turboprop') engClear -= 0.5 * dn * 3.4 * 0.5 - dn / 2;   // propeller tip below nacelle
  }
  out.gear = { zg, xm, xn, ym, noseShare, strike, wheels, struts, engClear, h: I.gear_h, zBot };
  chk(noseShare >= 0.06 && noseShare <= 0.2, noseShare >= 0.04 && noseShare <= 0.25, 'Nose-wheel load 6–20 %', `${(noseShare * 100).toFixed(0)} %`, 'gear');
  if (d.cls !== 'fighter') chk(strike >= 10, strike >= 8.5, 'Tail-strike angle at rotation ≥ 10°', `${strike.toFixed(1)}°`, 'gear');
  if (engClear != null) chk(engClear >= 0.45, engClear >= 0.3, 'Engine / propeller ground clearance ≥ 0.45 m', `${engClear.toFixed(2)} m`, 'gear');

  /* ---------- engine core ---------- */
  if (d.eng.type === 'turbofan') {
    const bpr = I.bpr, opr = I.opr;
    out.engine = { bpr, opr, sfc: R.sfc, fanD: R.nacelle ? R.nacelle.dn * 0.86 : 0, thrust: R.Teng_kN, stages: { lpc: opr > 30 ? 3 : 2, hpc: Math.round(Math.max(5, Math.min(11, opr / 4.5))), hpt: opr > 30 ? 2 : 1, lpt: Math.round(Math.max(1, Math.min(7, bpr * 0.6))) } };
  } else out.engine = { type: d.eng.type, label: R.engine ? R.engine.label : d.eng.type, sfc: R.sfc, isp: R.isp, mode: R.mode, fuel: I.fuel };

  /* ---------- heating ---------- */
  out.heat = { Trec: R.Trec, Tstag: R.Tstag, wingMax: mw.Tmax, fusMax: mf.Tmax };
  if (d.mach >= 1.5) {
    chk(R.Tstag <= mw.Tmax, R.Tstag <= mw.Tmax * 1.08, `Leading edges survive heating (${mw.label})`, `${Math.round(R.Tstag - 273)} °C vs ${Math.round(mw.Tmax - 273)} °C limit`, 'structure');
    chk(R.Trec <= mf.Tmax, R.Trec <= mf.Tmax * 1.08, `Fuselage skin survives heating (${mf.label})`, `${Math.round(R.Trec - 273)} °C vs ${Math.round(mf.Tmax - 273)} °C limit`, 'structure');
  }

  return out;
}

/* ---------------- weather stress tests ---------------- */
const WEATHER = {
  standard: { name: 'Standard day', elev: 0, dT: 0, wind: 0, xwind: 0, gust: 15.2, runway: 'dry', icing: false, rain: 0, snow: 0, lightning: false, rwy: 3000 },
  monsoon:  { name: 'Monsoon storm', elev: 10, dT: 12, wind: -5, xwind: 13, gust: 20.1, runway: 'wet', icing: false, rain: 1, snow: 0, lightning: true, rwy: 2800 },
  hothigh:  { name: 'Hot & high airport', elev: 3256, dT: 25, wind: 0, xwind: 6, gust: 15.2, runway: 'dry', icing: false, rain: 0, snow: 0, lightning: false, rwy: 3300 },
  icing:    { name: 'Winter icing', elev: 200, dT: -30, wind: 0, xwind: 10, gust: 15.2, runway: 'snow', icing: true, rain: 0, snow: 1, lightning: false, rwy: 2800 },
  jetstream:{ name: 'Jet-stream headwind', elev: 0, dT: 0, wind: -60, xwind: 0, gust: 17, runway: 'dry', icing: false, rain: 0, snow: 0, lightning: false, rwy: 3000 },
};
function weather(d, R, I, wx) {
  const res = [], chk = (ok, warn, label, val) => res.push({ state: ok ? 'ok' : warn ? 'warn' : 'fail', label, val });
  const C = R.cls, nLim = I.struct.nLim;
  // airport density with temperature deviation; thrust lapses with density above flat-rating
  const ap = A.isa(wx.elev), Tday = ap.T + wx.dT, rho = ap.p / (287.05287 * Tday), sigma = rho / 1.225;
  const flat = Math.max(0, wx.dT - 15);                       // engines flat-rated to ISA+15
  const thrustK = C.jet ? Math.pow(sigma / (ap.rho / 1.225), 0.0) * Math.pow(ap.rho / 1.225, 0.75) * (1 - 0.012 * flat) : Math.pow(sigma, 0.9);
  const clmax = d.clmax * (wx.icing ? 0.78 : 1), cd0K = wx.icing ? 1.12 : 1;
  const WS = R.W0 / R.S, CLto = 0.8 * clmax, mu = wx.runway === 'snow' ? 0.05 : 0.03;
  let Tavg = 0.85 * d.tw * thrustK;
  if (!C.jet) { const Vlof = 1.1 * Math.sqrt(2 * WS * G / (rho * CLto)); Tavg = 0.75 * (d.tw * 745.7 * 2.20462) * thrustK / (0.7 * Vlof) / G; }
  const Vlof = 1.1 * Math.sqrt(2 * WS * G / (rho * CLto)), headTO = Math.max(0, -Math.min(0, -wx.wind)) ; // wind <0 is headwind
  const vw = -wx.wind;                                        // headwind positive
  const sg = 1.21 * WS / (rho * CLto * Math.max(Tavg - mu, 0.02)) * Math.pow(Math.max(Vlof - Math.max(Math.min(vw, 15), -5), 1) / Vlof, 2);
  const fix = C.jet ? 150 : 60, k = C.jet ? 1.66 : 1.35;   // field length = ground run x k + fixed air segment (m)
  const tofl = sg * k + fix;
  const wAllow = tofl <= wx.rwy ? R.W0 : R.W0 * Math.sqrt(Math.max(wx.rwy - fix, 10) / Math.max(tofl - fix, 10));
  // no static thrust: it can only leave the ground on a booster, so without one this is a failure, not a pass
  if (R.selfTO === false) res.push({ state: d.eng.boost ? 'ok' : 'fail', label: 'Take-off', val: d.eng.boost ? 'air-launched with a rocket booster (see the launch check)' : 'no static thrust and no booster: it cannot take off' });
  else chk(tofl <= wx.rwy, tofl <= wx.rwy * 1.1, `Take-off on a ${wx.rwy} m runway`, tofl <= wx.rwy ? `${Math.round(tofl)} m needed` : `${Math.round(tofl)} m: limit weight ${(wAllow / 1000).toFixed(1)} t`);
  // landing
  const Vs = Math.sqrt(2 * R.Wland * G / (rho * R.S * clmax)), Vapp = 1.23 * Vs;
  const wsl = R.Wland / R.S * 2.20462 / (3.28084 ** 2);
  const base = (80 * wsl / (sigma * clmax) + (C.jet ? 1000 : 450)) * 1.667 / 3.28084;
  const lfl = base * (wx.runway === 'wet' ? 1.15 : wx.runway === 'snow' ? 1.45 : 1);
  chk(lfl <= wx.rwy, lfl <= wx.rwy * 1.1, `Landing on a ${wx.runway} runway`, `${Math.round(lfl)} m needed`);
  chk(Vapp <= C.vapp * (wx.icing ? 1.1 : 1), Vapp <= C.vapp * 1.15, wx.icing ? 'Approach speed with ice (true airspeed)' : 'Approach speed (true airspeed)', `${Vapp.toFixed(0)} m/s`);
  // crosswind: rudder/fin authority -> max sideslip ~13 deg at VV = 0.08
  const beta = (d.cls === 'bwb' ? 13 : Math.min(22, 15 * Math.sqrt(Math.max(R.VV, 0.005) / 0.07))) * D2R, xlim = Vapp * Math.tan(beta);
  if (wx.xwind > 0) chk(wx.xwind <= xlim, wx.xwind <= xlim * 1.15, 'Crosswind within fin / rudder authority', `${(wx.xwind * 1.944).toFixed(0)} kt vs ${(xlim * 1.944).toFixed(0)} kt limit`);
  // gusts at cruise (Pratt-Walker), derived gust velocity Ude (m/s EAS)
  const atm = A.isa(d.alt), Ve = R.V * Math.sqrt(atm.sigma) * (wx.gust > 16 ? 0.85 : 1),   // storms: slow to turbulence-penetration speed
   _u = 0, mug = 2 * (R.W0 / R.S) / (atm.rho * R.cbar * R.CLa), Kg = 0.88 * mug / (5.3 + mug);
  const dn = 1.225 * wx.gust * Ve * R.CLa * Kg / (2 * (R.W0 / R.S) * G), nGust = 1 + dn;
  chk(nGust <= nLim, nGust <= 1.5 * nLim, 'Gust load within the wing design limit', `${nGust.toFixed(2)} g vs ${nLim} g`);
  const margin = 1.5 * nLim / nGust - 1;
  // range in wind
  const rangeW = (R.feasible ? d.range_km : R.maxRange) * (R.V + (wx.wind)) / R.V;
  chk(rangeW >= d.range_km * 0.98, rangeW >= d.range_km * 0.9, 'Range with this wind', `${Math.round(rangeW).toLocaleString()} km`);
  // icing: drag and stall
  if (wx.icing) chk(false, true, 'Ice protection needed on wing leading edges', 'CLmax −22 %, drag +12 %');
  if (wx.lightning) chk(d.composite ? false : true, true, 'Lightning strike protection', d.composite ? 'composite skin needs embedded copper mesh' : 'aluminium skin conducts the strike');
  return { res, tofl, lfl, Vapp, nGust, margin, rangeW, xlim, sigma, Tday, flex: nGust, wAllow };
}

Object.assign(A, { internals, weather, WEATHER, MATERIALS, ensureInt: ensure, intDefaults: defaults, fusProfile });
if (typeof module !== 'undefined') module.exports = A;
})(typeof window !== 'undefined' ? window : globalThis);
