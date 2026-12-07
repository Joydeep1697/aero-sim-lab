/* VEDA Design: Drone Lab physics. Multirotors (quad, hexa, octo) and VTOL quad-planes.
   Pure functions, no DOM. Adds LABS.drone to Forge so the explorer and optimizer work on drones too.
   - Rotor thrust and power: blade element momentum theory (BEMT), a port of aerolab/rotor.py
     (Prandtl tip loss, no swirl, simple section polar). In hover BEMT with a Reynolds-free polar scales exactly
     with rpm and air density, so each prop is solved once for CT and CP and then reused.
   - Battery: the same chemistry data as the Battery Lab (forge-core CHEM), plus drone LiPo/LiHV pouch packs.
   - Motor: power, Kv and mass at about 4.5 kW/kg, the same power density as the Engine Lab's EV motor.
   - Masses: the body/avionics/landing-gear term (2.0 * frame^1.55 kg) is calibrated on two real drones
     (Phantom 4 class and Matrice 600 Pro class); everything else is built up from parts.
   Concept estimates only: lumped models, not certified analysis. Works in node (module.exports) and the browser. */
(function (root) {
  'use strict';
  const F = root.Forge || (typeof require === 'function' ? require('./forge-core.js') : null);
  if (!F) throw new Error('drone-core.js needs forge-core.js first');
  if (F.LABS.drone) { if (typeof module !== 'undefined' && module.exports) module.exports = F; return; }
  const { CHEM } = F;
  const G = 9.81, RHO0 = 1.225, IN = 0.0254, SOUND = 340;
  const ETA_M = 0.80, ETA_ESC = 0.95, ETA_PUSH = 0.70, USABLE = 0.85, MOTOR_NMKG = 6, MOTOR_WKG = 12000;
  const BODY_K = 2.0, BODY_EXP = 1.55;   // body, avionics, landing gear: calibrated on the two reference drones (see tests)
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r = (x, d = 1) => { const p = 10 ** d; return Math.round(x * p) / p; };
  const status = (val, warnAt, failAt, higherIsBad = true) =>
    higherIsBad ? (val >= failAt ? 'fail' : val >= warnAt ? 'warn' : 'ok') : (val <= failAt ? 'fail' : val <= warnAt ? 'warn' : 'ok');
  const rhoAt = (tempC, altM = 0) => 101325 * Math.pow(1 - 2.25577e-5 * altM, 5.25588) / (287.05 * (tempC + 273.15));

  /* ================================================================ BEMT (port of aerolab/rotor.py) */
  const POLAR = { a0: 5.7, alpha0: -2 * Math.PI / 180, clMax: 1.2, clMin: -0.8, cd0: 0.012, k: 0.012, clCdMin: 0.3 };   // aerolab/rotor.py defaults
  // Small drone props: wider blades and low-Reynolds drag. Calibrated so a 10x4.7 prop gives the measured static CT 0.11, CP 0.044 (UIUC propeller database).
  const PROP_POLAR = Object.assign({}, POLAR, { cd0: 0.025, k: 0.025 }), PROP_CHORD = 0.28;
  function polar(alpha, P = POLAR) {
    const lin = P.a0 * (alpha - P.alpha0), cl = clamp(lin, P.clMin, P.clMax);
    let cd = P.cd0 + P.k * (cl - P.clCdMin) ** 2;
    if (cl !== lin) cd += 1.8 * Math.sin(Math.abs(alpha)) ** 2;   // post-stall drag growth
    return [cl, cd];
  }
  /* Generic propeller from its "D x P" rating: constant geometric pitch, linear chord taper. Metres. */
  function propRotor(diameterM, pitchM, blades = 2, chordFrac = 0.10, taper = 0.6, hubFrac = 0.15, pol = POLAR) {
    const R = diameterM / 2, cRoot = chordFrac * R;
    return {
      R, B: blades, hub: hubFrac * R, polar: pol,
      chord: (x) => cRoot * (1 - (1 - taper) * (x - hubFrac * R) / (R * (1 - hubFrac))),
      theta: (x) => Math.atan(pitchM / (2 * Math.PI * x)),
    };
  }
  /* Thrust, torque and power of a rotor at rpm and axial speed V. */
  function bemtSolve(rot, rpm, V = 0, rho = RHO0, nElem = 40) {
    const { R, B } = rot, omega = rpm * 2 * Math.PI / 60;
    const a = rot.hub > 0 ? rot.hub : 0.05 * R, b = 0.999 * R, dr = (b - a) / nElem;
    let T = 0, Q = 0;
    for (let i = 0; i < nElem; i++) {
      const x = a + (i + 0.5) * dr, c = rot.chord(x), th = rot.theta(x), Ut = omega * x;
      const parts = (v) => {
        const Up = V + v, phi = Math.atan2(Up, Ut), [cl, cd] = polar(th - phi, rot.polar || POLAR), W2 = Up * Up + Ut * Ut;
        const q = 0.5 * rho * W2 * B * c, dTb = q * (cl * Math.cos(phi) - cd * Math.sin(phi)), dQb = q * (cl * Math.sin(phi) + cd * Math.cos(phi)) * x;
        const f = B / 2 * (R - x) / (x * Math.max(Math.sin(phi), 1e-6)), Fl = 2 / Math.PI * Math.acos(clamp(Math.exp(-f), 0, 1));
        return [dTb, 4 * Math.PI * rho * x * Fl * Up * v, dQb];
      };
      const g = (v) => { const p = parts(v); return p[0] - p[1]; };
      let v = 0;
      if (g(0) > 0) {   // bisection: blade-element thrust = momentum thrust
        let lo = 0, hi = Math.max(Ut, Math.abs(V)) + 1;
        for (let k = 0; k < 60; k++) { const m = 0.5 * (lo + hi); if (g(m) > 0) lo = m; else hi = m; }
        v = 0.5 * (lo + hi);
      }
      const p = parts(v); T += p[0] * dr; Q += p[2] * dr;
    }
    const P = Q * omega, A = Math.PI * R * R, tip = omega * R;
    return {
      rpm, V, thrust: T, torque: Q, power: P,
      CT: omega > 0 ? T / (rho * A * tip * tip) : 0, CP: omega > 0 ? P / (rho * A * tip ** 3) : 0,
      FM: P > 0 && T > 0 && V === 0 ? (T ** 1.5 / Math.sqrt(2 * rho * A)) / P : 0,
      eta: P > 0 && V > 0 ? T * V / P : 0,
    };
  }
  /* Hover CT and CP for a prop (inches), cached. */
  const COEF = new Map();
  function hoverCoeffs(dIn, pIn, blades) {
    const key = `${dIn}|${pIn}|${blades}`; let c = COEF.get(key);
    if (!c) {
      // Reynolds effect: bigger blades see higher Reynolds numbers and less section drag (cd0 ~ size^-0.4)
      const cd0 = clamp(PROP_POLAR.cd0 * Math.pow(dIn / 10, -0.4), 0.010, 0.035), pol = Object.assign({}, PROP_POLAR, { cd0 });
      const rot = propRotor(dIn * IN, pIn * IN, blades, PROP_CHORD, 0.6, 0.15, pol), rpm = 150 / rot.R * 60 / (2 * Math.PI);   // 150 m/s tip
      const s = bemtSolve(rot, rpm, 0, RHO0, 40); c = { CT: s.CT, CP: s.CP };
      if (COEF.size > 5000) COEF.clear();
      COEF.set(key, c);
    }
    return c;
  }

  /* ================================================================ PARTS */
  const CELLS = {
    lipo: { short: 'LiPo', name: 'LiPo pouch', v: 3.7, vmax: 4.2, vEnd: 3.55, vCut: 3.3, whkg: 170, cont: 25, burst: 50, rs: 17, usd: 0.6, tmax: 60, note: '' },
    lihv: { short: 'LiHV', name: 'LiHV pouch (4.35 V)', v: 3.8, vmax: 4.35, vEnd: 3.6, vCut: 3.3, whkg: 190, cont: 15, burst: 30, rs: 18, usd: 0.8, tmax: 60, note: '' },
    liion: { short: 'Li-ion', name: 'Li-ion 21700 (NMC)', v: CHEM.nmc.v, vmax: CHEM.nmc.vmax, vEnd: 3.35, vCut: 3.0, whkg: CHEM.nmc.whkg * 0.78, cont: 8, burst: 12, rs: CHEM.nmc.rs * 0.7, usd: CHEM.nmc.cost * 2.5 / 1000, tmax: 60, note: '' },
    lfp: { short: 'LFP', name: 'LFP', v: CHEM.lfp.v, vmax: CHEM.lfp.vmax, vEnd: 3.1, vCut: 2.8, whkg: CHEM.lfp.whkg * 0.8, cont: 5, burst: 10, rs: CHEM.lfp.rs, usd: CHEM.lfp.cost * 2.5 / 1000, tmax: 60, note: '' },
    ssb: { short: 'solid-state', name: 'Solid-state (concept)', v: CHEM.ssb.v, vmax: CHEM.ssb.vmax, vEnd: 3.6, vCut: 3.2, whkg: CHEM.ssb.whkg * 0.8, cont: 3, burst: 6, rs: CHEM.ssb.rs, usd: CHEM.ssb.cost * 2.5 / 1000, tmax: 80, note: CHEM.ssb.note },
  };
  const ARM = {
    carbon: { name: 'Carbon fibre tube', rho: 1550, sig: 500e6, E: 70e9, usd: 90, tmin: 0.5 },   // tmin: thinnest wall you can buy or make, mm
    alu: { name: 'Aluminium 6061-T6', rho: 2700, sig: 240e6, E: 69e9, usd: 20, tmin: 0.7 },
    glass: { name: 'Glass fibre tube', rho: 1900, sig: 300e6, E: 25e9, usd: 35, tmin: 0.8 },
    nylon: { name: '3D-printed nylon', rho: 1150, sig: 45e6, E: 1.8e9, usd: 15, tmin: 1.2 },
  };
  const CONFIG = {
    quad: { name: 'Quadcopter', n: 4 }, hexa: { name: 'Hexacopter', n: 6 }, octo: { name: 'Octocopter', n: 8 },
    vtol: { name: 'VTOL quad-plane', n: 4 },
    saucer: { name: 'Disc VTOL (saucer, 8 ducted fans)', n: 8, duct: true },
  };
  /* Disc VTOL ("UFO-style"): an octocopter whose 8 fans sit in ducts inside a flat composite disc. Plain physics, no exotic lift:
     a duct adds thrust for the same power (momentum theory gives up to 1.26x for an ideal duct; 1.2x after lip and tip losses),
     but it weighs more and pitches the craft up in sideways airflow. Values are engineering estimates (SOURCES.DUCT). */
  const DUCT_GAIN = 1.2, DUCT_DEPTH = 0.35, DUCT_KGM2 = 1.2, SHELL_KGM2 = 1.0, DISC_CD = 0.4;
  /* Motor winding temperature in steady hover: copper loss grows with current squared; 80 K rise at half the rated power, worse in thin air. */
  const motorTemp = (ambient, elW, ratedW, rho) => ambient + 80 * (elW / (0.5 * ratedW)) ** 2 * Math.sqrt(RHO0 / rho);
  const AR = 9, E_OSW = 0.8, CD0_WING = 0.02, CL_MAX = 1.3;
  const s45 = (frame) => frame / 2 / Math.SQRT2;   // VTOL lift rotors sit on a square: x and y offset of each rotor

  /* ================================================================ CALC */
  function droneCalc(d) {
    const cfg = CONFIG[d.config], cell = CELLS[d.chem], arm = ARM[d.armMat], vtol = d.config === 'vtol';
    const uPow = d.unc && d.unc.power > 0 ? d.unc.power : 1;   // Monte Carlo rotor-power multiplier (uncertainty-core.js)
    const n = cfg.n, nMot = n + (vtol ? 1 : 0), B = +d.blades;
    const R = d.propD * IN / 2, A = Math.PI * R * R, co = hoverCoeffs(d.propD, d.propP, B);

    // battery
    const Ah = d.mah / 1000, vnom = d.cells * cell.v, wh = vnom * Ah, packKg = wh / cell.whkg;
    const Rpack = d.cells * cell.rs / Ah / 1000;   // ohm
    // masses
    // motor mass follows its torque (outrunners about 6 Nm/kg), with a power-density floor
    const motorNm = d.motorW * ETA_M / Math.max(1, d.kv * vnom * 0.85 * 2 * Math.PI / 60);
    const motorKg = 0.012 + Math.max(motorNm / MOTOR_NMKG, d.motorW / MOTOR_WKG);
    const escKg = 0.003 + d.motorW / 40000, propKg = 0.012 * (d.propD / 10) ** 2.1 * B / 2;
    const armL = d.frame / 2, Do = d.armD / 1000, tw = Math.min(d.armWall / 1000, Do / 2 * 0.95), Di = Do - 2 * tw;
    const armKg = arm.rho * Math.PI / 4 * (Do * Do - Di * Di) * armL * n;
    const bodyKg = Math.max(0.05, BODY_K * d.frame ** BODY_EXP);
    const S = vtol ? d.span * d.span / AR : 0, wingKg = vtol ? S * (1.0 + 0.12 * d.span) : 0;
    // disc VTOL: a duct ring round each fan, and a disc skin (top and bottom, with the fan holes cut out) round the whole frame
    const duct = !!cfg.duct, gain = duct ? DUCT_GAIN : 1;
    const ductKg = duct ? n * Math.PI * 2 * R * (DUCT_DEPTH * 2 * R) * DUCT_KGM2 : 0;
    const discD = duct ? d.frame + 2 * R * 1.25 : 0, discT = duct ? DUCT_DEPTH * 2 * R * 1.3 : 0;
    const shellKg = duct ? Math.max(0, 2 * (Math.PI * discD * discD / 4 - n * A)) * SHELL_KGM2 + Math.PI * discD * discT * SHELL_KGM2 : 0;
    const partsKg = (motorKg + escKg + propKg) * nMot + armKg + bodyKg + wingKg + ductKg + shellKg;
    const emptyKg = partsKg * 1.04 + packKg;   // +4 % wiring and fasteners
    const mass = emptyKg + d.payload, W = mass * G;

    /* rotor performance at air density rho, pack open-circuit voltage vOC and weight Wt */
    function perf(rho, vOC, Wt) {
      const Pshaft = d.motorW * ETA_M;
      const iEst = n * d.motorW / Math.max(vOC, 1);
      const vLoad = Math.max(0.5 * vOC, vOC - iEst * Rpack);
      const wV = d.kv * vLoad * 0.9 * 2 * Math.PI / 60;
      const wP = Math.cbrt(Pshaft / (co.CP * rho * A * R ** 3));
      const wMax = Math.min(wV, wP), T1 = co.CT * rho * A * (wMax * R) ** 2 * gain, Pmax1 = co.CP * rho * A * (wMax * R) ** 3;
      // a ducted fan carries part of its thrust on the duct lip, so the fan itself only makes Th1 / gain
      const Th1 = Wt / n, wH = Math.sqrt(Th1 / gain / (co.CT * rho * A * R * R)), Ph1 = co.CP * rho * A * (wH * R) ** 3;
      const avionics = 5 + 0.5 * Wt / G;
      const pHover = n * Ph1 * uPow / (ETA_M * ETA_ESC) + avionics;
      return { wMax, wH, T1, Tmax: n * T1, Pmax1, Th1, Ph1, pHover, canHover: wH <= wMax, limitedBy: wV < wP ? 'voltage' : 'power', vLoad };
    }
    const P0 = perf(RHO0, vnom, W);
    const usableWh = wh * USABLE;
    const hoverMin = P0.canHover ? usableWh / P0.pHover * 60 : 0;
    const fm = P0.Ph1 > 0 ? ((P0.Th1 / gain) ** 1.5 / Math.sqrt(2 * RHO0 * A)) / P0.Ph1 : 0;   // of the fan alone (ducts excluded)
    const iHover = P0.pHover / vnom, iMax = (n * P0.Pmax1 / (ETA_M * ETA_ESC)) / vnom;
    const twr = P0.Tmax / W;
    const twNeed = vtol ? 1.6 : 2;
    const maxPayload = Math.max(0, P0.Tmax / (twNeed * G) - emptyKg);

    // arms (cantilever tubes, load at the motor)
    const I = Math.PI / 64 * (Do ** 4 - Di ** 4);
    const armStress = (gs) => gs * (W / n) * armL * (Do / 2) / I;
    // a thin-walled tube crumples (local buckling) before the material yields: about 0.3 E t / r with a knock-down for imperfections
    const armStrength = Math.min(arm.sig, 0.3 * arm.E * tw / (Do / 2)), buckles = armStrength < arm.sig;
    const defl = (W / n) * armL ** 3 / (3 * arm.E * I) / armL;
    // prop clearance (rotors on a circle; VTOL lift rotors on a square)
    const spacing = vtol ? d.frame / Math.SQRT2 : d.frame * Math.sin(Math.PI / n);
    const chord = vtol ? d.span / AR : 0;
    const wingClear = vtol ? Math.min(s45(d.frame) - R - chord / 2, d.span / 2 - s45(d.frame)) : Infinity;   // lift props must clear the wing, booms must sit under it
    const clear = Math.min(spacing - 2 * R * (duct ? 1.1 : 1), wingClear);   // ducts need a wall between neighbouring fans

    // forward flight
    let vmax, vCruise, rangeKm, enduranceMin = hoverMin, ld = null, vStall = null, pCruise, pusherOk = true;
    const CdA = duct ? DISC_CD * discD * discT + 0.012 * Math.pow(d.payload, 2 / 3) : 0.022 * (d.frame / 0.35) ** 2 + 0.012 * Math.pow(d.payload, 2 / 3);   // a disc flies edge-on
    if (!vtol) {
      const tiltMax = duct ? 30 : 50;   // a disc tilts less: its ducts pitch it up in forward flight
      const Tav = 0.85 * P0.Tmax, horiz = Tav > W ? Math.min(Math.sqrt(Tav * Tav - W * W), W * Math.tan(tiltMax * Math.PI / 180)) : 0;
      // ducted fans also swallow the oncoming air and stop it: ram drag = mass flow x speed, mass flow = rho A v_induced per fan
      const kRam = duct ? n * RHO0 * A * Math.sqrt(P0.Th1 / gain / (2 * RHO0 * A)) : 0;
      vmax = duct ? (-kRam + Math.sqrt(kRam * kRam + 2 * RHO0 * CdA * horiz)) / (RHO0 * CdA) : Math.sqrt(2 * horiz / (RHO0 * CdA));
      vCruise = Math.min(0.55 * vmax, 15);
      pCruise = P0.pHover * 0.9 + 0.5 * RHO0 * vCruise ** 3 * CdA / (ETA_PUSH * ETA_M * ETA_ESC);
      rangeKm = P0.canHover && vCruise > 0 ? vCruise * 3.6 * usableWh / pCruise : 0;
    } else {
      // wing profile drag plus a fixed drag area for fuselage, booms and the stopped lift props (does not shrink with the wing)
      const CD0_VTOL = CD0_WING + (0.012 * (d.frame / 1.1) ** 2 + 0.006 + 0.004 * Math.pow(d.payload, 2 / 3)) / S;
      const k = 1 / (Math.PI * E_OSW * AR), CL = Math.min(0.7, Math.sqrt(CD0_VTOL / k));
      vCruise = Math.sqrt(2 * W / (RHO0 * S * CL)); ld = CL / (CD0_VTOL + k * CL * CL);
      vStall = Math.sqrt(2 * W / (RHO0 * S * CL_MAX));
      const pShaftCruise = W * vCruise / ld / ETA_PUSH, pShaftMax = d.motorW * ETA_M;
      pusherOk = pShaftCruise <= pShaftMax;
      pCruise = pShaftCruise / (ETA_M * ETA_ESC) + 5 + 0.5 * mass;
      const eCruise = usableWh - P0.pHover * 2 / 60;   // 2 min of hover for take-off, transitions and landing
      enduranceMin = P0.canHover && pusherOk ? 2 + Math.max(0, eCruise) / pCruise * 60 : 0;
      rangeKm = P0.canHover && pusherOk ? vCruise * 3.6 * Math.max(0, eCruise) / pCruise : 0;
      vmax = 0;
      for (let V = vStall; V < 150; V += 0.5) { const q = 0.5 * RHO0 * V * V, D = q * S * CD0_VTOL + k * W * W / (q * S); if (D * V <= ETA_PUSH * pShaftMax) vmax = V; else break; }
    }
    const cost = nMot * (0.08 * d.motorW + 15 + 0.04 * d.motorW + 10 + (2 + 0.25 * d.propD ** 1.5) * B / 2)
      + wh * cell.usd + armKg * arm.usd + 150 + 120 + 250 * d.frame ** 2 + S * 300 + (duct ? n * (30 + 60 * (2 * R) ** 2) + 180 * discD * discD : 0);

    const res = {
      kind: d.config, cfg, cell, arm, n, nMot, mass, emptyKg, packKg, bodyKg, armKg, wingKg, motorKg, W, duct, gain, ductKg, shellKg, discD, discT,
      wh, vnom, Ah, Rpack, usableWh, hoverMin, enduranceMin, hoverW: P0.pHover, tw: twr, maxPayload, fm,
      rpmHover: P0.wH * 60 / (2 * Math.PI), rpmMax: P0.wMax * 60 / (2 * Math.PI), tipMach: P0.wMax * R / SOUND,
      thrustKg: P0.Tmax / G, diskLoad: P0.Th1 / A, cHover: iHover / Ah, cMax: iMax / Ah, iHover, iMax,
      armSF3: armStrength / armStress(3), armSF2: armStrength / armStress(2), armStrength, buckles, armStress, defl, spacing, clear, wingClear, CdA,
      pCruise, vmax: vmax * 3.6, cruiseKmh: vCruise * 3.6, rangeKm, ld, vStall, S, pusherOk, cost, limitedBy: P0.limitedBy,
      co, R, A, perf, concept: cell.note ? 1 : 0, motorT25: motorTemp(25, P0.Ph1 / (ETA_M * ETA_ESC), d.motorW, RHO0),
    };

    const lift = !P0.canHover
      ? { name: 'Lift', status: 'fail', detail: `Cannot lift itself: it weighs ${r(mass, 2)} kg, the rotors give ${r(P0.Tmax / G, 2)} kg of thrust at most (limited by ${P0.limitedBy === 'voltage' ? 'battery voltage × motor Kv' : 'motor power'}).` }
      : { name: 'Thrust to weight', status: status(twr, vtol ? 1.6 : 2, vtol ? 1.3 : 1.5, false), detail: `${r(twr, 2)} : 1 (${r(P0.Tmax / G, 2)} kg thrust for ${r(mass, 2)} kg). ${vtol ? 'Quad-plane lift needs about 1.6.' : 'Multirotors need about 2 for control and gusts.'} Max rpm is limited by ${P0.limitedBy === 'voltage' ? 'battery voltage × Kv' : 'motor power'}.` };
    res.checks = [
      lift,
      { name: vtol ? 'Flight time' : 'Hover time', status: enduranceMin <= 0 ? 'fail' : enduranceMin < 8 ? 'warn' : 'ok', detail: enduranceMin <= 0 ? 'No usable flight time.' : `${r(enduranceMin, 1)} min using ${Math.round(USABLE * 100)}% of ${r(wh, 0)} Wh${vtol ? ` (2 min hover + cruise at ${r(vCruise * 3.6, 0)} km/h)` : ` at ${r(P0.pHover, 0)} W hover power`}.` },
      { name: 'Prop tip speed', status: status(res.tipMach, 0.6, 0.75), detail: `Mach ${r(res.tipMach, 2)} at full throttle (${r(res.rpmMax, 0)} rpm). ${res.tipMach >= 0.6 ? 'Loud and inefficient; use a bigger prop at lower rpm.' : ''}` },
      { name: 'Motor heat in hover', status: status(res.motorT25, 100, 120), detail: `Windings settle near ${r(res.motorT25, 0)} °C hovering in 25 °C air (${r(P0.Ph1 / (ETA_M * ETA_ESC), 0)} W of the ${d.motorW} W rating). ${res.motorT25 >= 100 ? 'Too close to the limit: bigger motors or bigger props.' : ''}` },
      { name: 'Battery current', status: res.cMax > cell.burst ? 'fail' : res.cMax > cell.cont ? 'warn' : 'ok', detail: `${r(iMax, 0)} A at full throttle = ${r(res.cMax, 1)}C; ${cell.name} handles about ${cell.cont}C continuous, ${cell.burst}C burst.` },
      { name: 'Prop clearance', status: clear < 0 ? 'fail' : clear < 0.1 * 2 * R ? 'warn' : 'ok', detail: clear < 0 ? (wingClear === clear ? `Lift props hit the wing or stick out past it by ${r(-clear * 1000, 0)} mm. Longer booms, a wider wing or smaller props.` : `Props overlap by ${r(-clear * 1000, 0)} mm: they would hit each other. Bigger frame or smaller props.`) : `${r(clear * 1000, 0)} mm between neighbouring prop tips.` },
      { name: 'Arm tube', status: d.armWall < arm.tmin || res.armSF2 < 1 ? 'fail' : res.armSF2 < 1.5 ? 'warn' : 'ok', detail: d.armWall < arm.tmin ? `A ${d.armWall} mm wall is thinner than ${arm.name.toLowerCase()} can be made (about ${arm.tmin} mm minimum).` : `Safety factor ${r(res.armSF2, 2)} in a 2 g manoeuvre${buckles ? '; the thin wall would buckle before the material yields, so a thicker wall helps more than a stronger material' : ''}.` },
      { name: 'Arm stiffness', status: status(defl, 0.02, 0.04), detail: `Arm tip bends ${defl * 100 < 0.1 ? "under 0.1" : r(defl * 100, 1)}% of its length in hover (${arm.name}, ${d.armD} × ${d.armWall} mm). ${defl >= 0.02 ? 'Floppy arms shake the flight controller; use a stiffer tube.' : ''}` },
      { name: 'Voltage class', status: vnom > 800 ? 'warn' : 'ok', detail: vnom > 60 ? `${r(vnom, 0)} V nominal: high voltage. Needs insulation, a pre-charge circuit and a safe arming procedure.` : `${r(vnom, 1)} V nominal (${d.cells}S): touch-safe low voltage.` },
    ];
    if (vtol) {
      res.checks.push({ name: 'Cruise motor', status: pusherOk ? 'ok' : 'fail', detail: pusherOk ? `Pusher needs ${r(W * vCruise / ld / ETA_PUSH, 0)} W of its ${r(d.motorW * ETA_M, 0)} W to cruise at ${r(vCruise * 3.6, 0)} km/h (L/D ${r(ld, 1)}).` : `Pusher cannot hold cruise: needs ${r(W * vCruise / ld / ETA_PUSH, 0)} W, has ${r(d.motorW * ETA_M, 0)} W. Bigger wing or stronger motor.` });
      res.checks.push({ name: 'Stall speed', status: status(vStall, 15, 22), detail: `Stalls at ${r(vStall * 3.6, 0)} km/h (wing ${r(S, 2)} m², ${r(d.span, 1)} m span). ${vStall >= 15 ? 'Fast, risky transitions from hover to wing flight; small drones stall near 12–15 m/s. Use a bigger wing.' : ''}` });
    }
    if (duct) {
      res.checks.push({ name: 'Ducted fans', status: 'ok', detail: `The ducts add about ${Math.round((DUCT_GAIN - 1) * 100)}% thrust for the same power (concept estimate) and shield people from the blades, but ducts and disc skin add ${r(ductKg + shellKg, 1)} kg. Disc ${r(discD, 2)} m across, ${r(discT * 100, 0)} cm thick.` });
      res.checks.push({ name: 'Disc in sideways air', status: 'warn', detail: 'Ducted fans pitch the craft up when air flows across them (momentum drag), and a flat disc has little natural stability. The 1959 Avrocar saucer never flew stably above ground effect. This design relies on a fast flight controller tilting the fans: prove it with a tethered flight test before free flight.' });
    }
    if (cell.note) res.checks.push({ name: 'Technology readiness', status: 'warn', detail: cell.note });
    return res;
  }

  /* ================================================================ STRESS TESTS */
  function heatUp(R, ambient, secs, amps) {   // lumped pack temperature, cooled by prop wash
    const vol = R.packKg / 2200, area = 6 * Math.pow(vol, 2 / 3), hA = 20 * area, q = amps * amps * R.Rpack, tau = R.packKg * 1000 / hA;
    return ambient + q / hA * (1 - Math.exp(-secs / tau));
  }
  const DRONE_TESTS = [
    { id: 'heat', name: 'Hot-day flight', desc: 'Full flight in 50 °C air (11% thinner than standard), or the mission heat if hotter',
      run(d, R, env) {
        const hot = Math.max(50, (env && env.hot) || 0), rho = rhoAt(hot), P = R.perf(rho, R.vnom, R.W), tw = P.Tmax / R.W;
        const vtol = d.config === 'vtol', pAvg = vtol ? R.pCruise * Math.sqrt(RHO0 / rho) : P.pHover;   // a quad-plane spends most of the flight in cruise
        const tFlight = P.canHover ? R.usableWh / pAvg * 3600 : 0;
        const Tpack = heatUp(R, hot, tFlight, pAvg / R.vnom);
        const Tmot = motorTemp(hot, P.Ph1 / (ETA_M * ETA_ESC), d.motorW, rho);
        const st = [status(tw, d.config === 'vtol' ? 1.4 : 1.7, d.config === 'vtol' ? 1.15 : 1.3, false), status(Tpack, R.cell.tmax - 5, R.cell.tmax), status(Tmot, 100, 120)];
        const worst = st.includes('fail') ? 'fail' : st.includes('warn') ? 'warn' : 'ok';
        return { status: worst, headline: P.canHover ? `In ${hot} °C air: pack ${r(Tpack, 0)} °C, motors ${r(Tmot, 0)} °C, thrust/weight ${r(tw, 2)}` : `Cannot take off in ${hot} °C air`, temp: Tpack, motorTemp: Tmot,
          detail: `Hover power rises to ${r(P.pHover, 0)} W. ${Tpack >= R.cell.tmax ? `The pack passes its ${R.cell.tmax} °C limit: shade it, add airflow or land earlier.` : Tpack >= R.cell.tmax - 5 ? 'The pack runs close to its limit; keep it out of the sun before flight.' : 'The pack stays inside its limit.'} ${Tmot >= 120 ? 'Motor windings overheat: bigger motors.' : Tmot >= 100 ? 'Motors run hot.' : ''}`.trim() };
      } },
    { id: 'gust', name: 'Gust', desc: 'Side gust of 15 m/s (54 km/h) while hovering, or the mission gusts if stronger',
      run(d, R, env) {
        const g = Math.max(15, (env && env.gust) || 0), area = d.config === 'vtol' ? R.CdA * 1.3 + 0.12 * R.S : R.CdA * 1.3;
        const Fg = 0.5 * RHO0 * g * g * area, need = Math.sqrt(R.W ** 2 + Fg ** 2) * 1.15, ratio = R.perf(RHO0, R.vnom, R.W).Tmax / need, tilt = Math.atan(Fg / R.W) * 180 / Math.PI;
        return { status: status(ratio, 1.3, 1.0, false), headline: `${r(g * 3.6, 0)} km/h gust: ${r(Fg, 0)} N, tilt ${r(tilt, 0)}°, thrust margin ${r(ratio, 2)}×`, gust: Fg, gustMs: g, tilt,
          detail: ratio < 1 ? 'Not enough spare thrust: the gust pushes it away or down. More thrust or a smaller side area.' : ratio < 1.3 ? 'Holds position, but with little reserve.' : 'Holds position.' };
      } },
    { id: 'wind', name: 'Strong headwind', desc: 'A delivery flight out into the mission\'s steady wind and back', when: (env) => env.wind > 0,
      run(d, R, env) {
        const w = env.wind, va = R.vmax / 3.6, vc = R.cruiseKmh / 3.6, ratio = va / w;
        // out and back at airspeed v in a wind w: the reachable radius shrinks by 1 - (w/v)^2 (same energy, slower over the ground)
        const v = Math.min(va, Math.max(vc, w * 1.3)), keep = v > w ? 1 - (w / v) ** 2 : 0, fast = v > vc + 0.1;
        return { status: status(ratio, 1.5, 1.1, false), headline: ratio < 1.1 ? `Cannot make headway: top speed ${r(R.vmax, 0)} km/h vs ${r(w * 3.6, 0)} km/h wind` : `Top speed ${r(R.vmax, 0)} km/h vs ${r(w * 3.6, 0)} km/h wind; round-trip reach ${r(keep * 100, 0)}% of calm air`, wind: w, keep,
          detail: `${fast ? `It must fly at ${r(v * 3.6, 0)} km/h instead of its ${r(vc * 3.6, 0)} km/h cruise to make progress (VEDA flies at 1.3× the wind speed or faster), which costs extra power that is not counted here. ` : ''}${ratio < 1.1 ? 'Stay grounded in a Shamal: more motor power or a sleeker body.' : ratio < 1.5 ? 'Flies, but slowly over the ground: plan shorter routes on windy days.' : 'Keeps a working ground speed.'}` };
      } },
    { id: 'altitude', name: 'High-altitude take-off', desc: 'Hover at the mission altitude on its hot day: thin air means less thrust per watt', when: (env) => env.alt >= 1000,
      run(d, R, env) {
        const T = env.hot != null ? env.hot : 15 - 0.0065 * env.alt, rho = rhoAt(T, env.alt), P = R.perf(rho, R.vnom, R.W), tw = P.Tmax / R.W;
        const vtol = d.config === 'vtol', st = status(tw, vtol ? 1.4 : 1.7, vtol ? 1.15 : 1.3, false);
        return { status: P.canHover ? st : 'fail', headline: P.canHover ? `At ${env.alt} m and ${r(T, 0)} °C: thrust/weight ${r(tw, 2)}, hover ${r(P.pHover, 0)} W` : `Cannot take off at ${env.alt} m`,
          detail: `The air is ${r((1 - rho / RHO0) * 100, 0)}% thinner than at sea level. ${st === 'ok' ? 'Enough spare thrust.' : 'Bigger props or motors, or a lighter payload, for this altitude.'}` };
      } },
    { id: 'motorfail', name: 'One motor fails', desc: 'A motor stops in hover',
      run(d, R) {
        const T1 = R.perf(RHO0, R.vnom, R.W).T1;
        if (d.config === 'quad') return { status: 'fail', headline: 'Spins and falls', failIdx: 0, detail: 'A quad has no spare motor: losing one leaves no way to balance roll, pitch and yaw at once. Use a hexa or octo (or a parachute) over people.' };
        if (d.config === 'vtol') return { status: 'fail', headline: 'Crashes if it happens in hover', failIdx: 0, detail: 'With 4 lift rotors a failure during take-off or landing is not survivable. In cruise the wing keeps it flying and it can glide to a safe area.' };
        const usable = (R.n - 2) * T1, ratio = usable / R.W;   // the opposite motor throttles back to keep balance
        return { status: status(ratio, 1.2, 1.0, false), headline: ratio >= 1 ? `Survives: ${r(ratio, 2)}× the weight still available` : 'Sinks to the ground', failIdx: 0,
          detail: `${R.n - 2} motors' worth of thrust remain usable (the opposite motor slows down to keep balance). ${ratio < 1 ? 'Not enough to hover; it lands hard.' : ratio < 1.2 ? 'It can land, with little reserve.' : 'It can fly home.'}` };
      } },
    { id: 'arm', name: 'Arm bending at 3 g', desc: 'Hard manoeuvre or rough landing: 3 × weight through the arms',
      run(d, R) {
        const sf = R.armSF3;
        return { status: status(sf, 1.5, 1.0, false), headline: `Safety factor ${r(sf, 2)}`, stress: 1 / sf,
          detail: `Peak bending stress ${r(R.armStress(3) / 1e6, 0)} MPa in ${R.arm.name.toLowerCase()} that holds about ${r(R.armStrength / 1e6, 0)} MPa${R.buckles ? ' before its thin wall buckles' : ''}. ${sf < 1 ? 'The arm snaps: thicker or stiffer tube.' : sf < 1.5 ? 'Thin margin.' : 'Strong enough.'}` };
      } },
    { id: 'sag', name: 'Battery sag at the end', desc: 'Full throttle with 15% charge left',
      run(d, R) {
        const vOC = d.cells * R.cell.vEnd, P = R.perf(RHO0, vOC, R.W), tw = P.Tmax / R.W;
        const cellV = (vOC - P.pHover / vOC * R.Rpack) / d.cells;
        const twSt = status(tw, d.config === 'vtol' ? 1.3 : 1.6, d.config === 'vtol' ? 1.1 : 1.3, false), vSt = cellV < R.cell.vCut ? 'fail' : cellV < R.cell.vCut + 0.1 ? 'warn' : 'ok';
        const worst = [twSt, vSt].includes('fail') ? 'fail' : [twSt, vSt].includes('warn') ? 'warn' : 'ok';
        return { status: worst, headline: `Thrust/weight drops to ${r(tw, 2)}; cells at ${r(cellV, 2)} V in hover`,
          detail: `Pack ${r(vOC, 1)} V resting at 15%. ${cellV < R.cell.vCut ? `Cells fall below ${R.cell.vCut} V cut-off: the controller forces a landing.` : ''} ${tw < 1.3 ? 'Too little thrust left to climb or fight wind; land with more reserve.' : 'Enough thrust left to land safely.'}`.trim() };
      } },
  ];

  /* ================================================================ CROSS-LAB: build a drone from the Battery Lab pack and Engine Lab motor */
  const CHEM_MAP = { nmc: 'liion', nca: 'liion', lfp: 'lfp', ssb: 'ssb', lto: 'liion', na: 'liion' };
  /* Pure. B/E = evaluated Battery and Engine results, bd/ed = their designs. Returns { changes, notes }. */
  function droneFromParts(d, bd, B, ed, E) {
    const P = LAB.params, lim = (k, v) => { const p = P.find(x => x.k === k); return clamp(Math.round(v / p.step) * p.step, p.min, p.max); };
    const chem = CHEM_MAP[bd.chem] || 'liion', notes = [];
    if (chem === 'liion' && !['nmc', 'nca'].includes(bd.chem)) notes.push(`${B.chem.name} cells are not in the drone library, so I used Li-ion 21700 data.`);
    const changes = { chem, cells: lim('cells', bd.s), mah: lim('mah', B.ah * 1000) };
    if (changes.cells !== bd.s) notes.push(`The drone takes at most ${changes.cells} cells in series, so the pack was trimmed.`);
    if (ed.type === 'motor') {
      changes.motorW = lim('motorW', E.peakKw * 1000);
      changes.kv = lim('kv', ed.maxRpm / ed.bus);
      if (changes.motorW !== Math.round(E.peakKw * 1000)) notes.push(`The motor's ${r(E.peakKw, 1)} kW is outside the drone range, so it was clamped to ${changes.motorW} W.`);
    } else notes.push('The Engine Lab holds a combustion engine, so I kept the drone motors. Switch it to an electric motor to use it here.');
    return { changes, notes };
  }

  /* Mission search (pure, deterministic for a seed): the explorer searches near its start design, so a 5 kg delivery
     job never grows out of a 1 kg camera quad. Start from every preset instead (type and payload set by the mission)
     and keep the best design that meets the constraints and passes every check. */
  function designMission(mission, objective, constraints, nPer = 1200, seed = 7) {
    if (!mission.allowConcept) constraints = [...constraints, { key: 'concept', op: '<=', value: 0 }];   // production cells only unless asked
    const dir = LAB.objectives[objective] || 1; let best = null, tried = 0, passing = 0, i = 0;
    const keep = mission.span ? ['span'] : [];   // a wing span the user asked for is held fixed
    for (const p of Object.values(LAB.presets)) {
      const base = Object.assign({}, p.d, { payload: mission.payload != null ? mission.payload : p.d.payload });
      if (mission.config) base.config = mission.config;
      else if (base.config === 'vtol' && !mission.allowVtol) continue;
      else if (base.config === 'saucer') continue;   // the disc only when asked for (mission.config)
      if (mission.span) base.span = mission.span;
      const o = F.optimize('drone', base, objective, constraints, nPer, seed + 101 * i++, keep);
      tried += o.tried; passing += o.passing;
      if (o.best && (!best || dir * (o.best.x - best.x) > 0)) best = o.best;
    }
    if (!best) return { best, tried, passing };
    // refine by hill-climbing: nudge one or two settings at a time, keep a change only if it still passes and scores better
    let s = (seed * 2654435761) >>> 0 || 1; const rand = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    const meets = (R) => R.verdict !== 'fail' && constraints.every(c => { const v = R[c.key]; return v != null && (c.op === '<' ? v < c.value : c.op === '>' ? v > c.value : c.op === '<=' ? v <= c.value : v >= c.value); });
    const free = LAB.params.filter(p => !p.fixed && !keep.includes(p.k));
    let cur = { d: best.d, x: best.x };
    for (let k = 0; k < nPer * 2; k++) {
      const d = Object.assign({}, cur.d);
      for (let j = rand() < 0.5 ? 1 : 2; j > 0; j--) {
        const p = free[Math.floor(rand() * free.length)];
        if (p.type === 'select') d[p.k] = p.options[Math.floor(rand() * p.options.length)][0];
        else d[p.k] = +clamp(Math.round(d[p.k] * (0.8 + 0.4 * rand()) / p.step) * p.step, p.min, p.max).toFixed(3);
      }
      let R; try { R = F.evaluate('drone', d); } catch (e) { continue; }
      tried++;
      if (meets(R)) { passing++; if (dir * (R[objective] - cur.x) > 0) cur = { d, x: R[objective] }; }
    }
    best = Object.assign({}, best, cur, { y: cur.x, ok: true });
    return { best, tried, passing };
  }

  /* ================================================================ LAB DEFINITION */
  const opts = (o) => Object.entries(o).map(([k, v]) => [k, v.name]);
  const LAB = {
    name: 'Drone Lab', icon: '✣', calc: droneCalc, tests: DRONE_TESTS,
    params: [
      { k: 'config', label: 'Type', type: 'select', options: opts(CONFIG), group: 'Concept', fixed: true },
      { k: 'payload', label: 'Payload', type: 'range', min: 0, max: 500, step: 0.1, unit: 'kg', group: 'Concept', fixed: true },
      { k: 'frame', label: 'Frame size (motor to motor)', type: 'range', min: 0.1, max: 12, step: 0.01, unit: 'm', group: 'Frame' },
      { k: 'armMat', label: 'Arm material', type: 'select', options: opts(ARM), group: 'Frame' },
      { k: 'armD', label: 'Arm tube diameter', type: 'range', min: 6, max: 250, step: 1, unit: 'mm', group: 'Frame' },
      { k: 'armWall', label: 'Arm wall thickness', type: 'range', min: 0.3, max: 12, step: 0.1, unit: 'mm', group: 'Frame' },
      { k: 'span', label: 'Wing span', type: 'range', min: 0.5, max: 20, step: 0.1, unit: 'm', group: 'Wing', when: 'vtol' },
      { k: 'propD', label: 'Prop diameter', type: 'range', min: 2, max: 120, step: 0.1, unit: 'in', group: 'Propulsion' },
      { k: 'propP', label: 'Prop pitch', type: 'range', min: 1, max: 60, step: 0.1, unit: 'in', group: 'Propulsion' },
      { k: 'blades', label: 'Blades per prop', type: 'select', options: [[2, '2 blades'], [3, '3 blades']], group: 'Propulsion' },
      { k: 'kv', label: 'Motor Kv', type: 'range', min: 5, max: 3500, step: 5, unit: 'rpm/V', group: 'Propulsion' },
      { k: 'motorW', label: 'Motor max power (each)', type: 'range', min: 30, max: 60000, step: 10, unit: 'W', group: 'Propulsion' },
      { k: 'chem', label: 'Cell type', type: 'select', options: opts(CELLS), group: 'Battery' },
      { k: 'cells', label: 'Cells in series', type: 'range', min: 1, max: 200, step: 1, unit: 'S', group: 'Battery' },
      { k: 'mah', label: 'Capacity', type: 'range', min: 300, max: 300000, step: 100, unit: 'mAh', group: 'Battery' },
    ],
    presets: {
      camera: { name: 'Camera quad (Phantom class)', d: { config: 'quad', payload: 0.2, frame: 0.35, armMat: 'carbon', armD: 16, armWall: 1, span: 2, propD: 9.4, propP: 5, blades: 2, kv: 920, motorW: 200, chem: 'lihv', cells: 4, mah: 5870 } },
      heavy: { name: 'Heavy-lift hexa (M600 class)', d: { config: 'hexa', payload: 0, frame: 1.13, armMat: 'carbon', armD: 25, armWall: 1.5, span: 2, propD: 21, propP: 7, blades: 2, kv: 210, motorW: 1200, chem: 'lipo', cells: 6, mah: 27000 } },
      fpv: { name: '5-inch FPV racer', d: { config: 'quad', payload: 0.12, frame: 0.22, armMat: 'carbon', armD: 12, armWall: 2, span: 2, propD: 5.1, propP: 4.3, blades: 3, kv: 1950, motorW: 750, chem: 'lipo', cells: 6, mah: 1300 } },
      dubai: { name: 'Dubai delivery octo', d: { config: 'octo', payload: 5, frame: 1.6, armMat: 'carbon', armD: 30, armWall: 2, span: 2, propD: 24, propP: 8, blades: 2, kv: 150, motorW: 3000, chem: 'liion', cells: 12, mah: 28000 } },
      mapper: { name: 'VTOL mapping quad-plane', d: { config: 'vtol', payload: 1, frame: 1.1, armMat: 'carbon', armD: 20, armWall: 1.5, span: 2.6, propD: 15, propP: 5, blades: 2, kv: 500, motorW: 1600, chem: 'liion', cells: 6, mah: 20000 } },
      ufo: { name: 'UFO-style disc VTOL (concept)', d: { config: 'saucer', payload: 3, frame: 1.4, armMat: 'carbon', armD: 28, armWall: 2, span: 2, propD: 16, propP: 6, blades: 3, kv: 200, motorW: 2500, chem: 'lihv', cells: 12, mah: 30000 } },
      taxi: { name: 'Passenger multicopter (concept)', d: { config: 'octo', payload: 100, frame: 5.6, armMat: 'carbon', armD: 160, armWall: 4, span: 2, propD: 62, propP: 20, blades: 2, kv: 12, motorW: 26000, chem: 'liion', cells: 110, mah: 110000 } },
    },
    hero: ['enduranceMin', 'min flight'],
    objectives: { enduranceMin: 1, rangeKm: 1, maxPayload: 1, tw: 1, mass: -1, cost: -1, vmax: 1 },
  };
  LAB.metricsFor = (d) => d.config === 'vtol'
    ? [['enduranceMin', 'Flight time', 'min', 1], ['rangeKm', 'Range', 'km', 0], ['cruiseKmh', 'Cruise speed', 'km/h', 0], ['vmax', 'Top speed', 'km/h', 0], ['ld', 'Lift / drag', '', 1], ['tw', 'Hover thrust / weight', '', 2], ['mass', 'Take-off mass', 'kg', 2], ['maxPayload', 'Max payload', 'kg', 1], ['hoverW', 'Hover power', 'W', 0], ['wh', 'Battery', 'Wh', 0], ['vnom', 'Voltage', 'V', 1], ['cost', 'Cost', 'USD', 0]]
    : [['enduranceMin', 'Hover time', 'min', 1], ['tw', 'Thrust / weight', '', 2], ['mass', 'Take-off mass', 'kg', 2], ['maxPayload', 'Max payload', 'kg', 2], ['vmax', 'Top speed', 'km/h', 0], ['rangeKm', 'Range', 'km', 1], ['hoverW', 'Hover power', 'W', 0], ['wh', 'Battery', 'Wh', 0], ['vnom', 'Voltage', 'V', 1], ['rpmHover', 'Hover speed', 'rpm', 0], ['fm', 'Rotor figure of merit', '', 2], ['cost', 'Cost', 'USD', 0]];

  F.LABS.drone = LAB;
  F.SOURCES.CELLS = { conf: 'typical', basis: 'LiPo and LiHV pouch packs: energy, C-ratings and resistance from hobby-pack datasheets; Li-ion and LFP drone packs derived from the battery lab cells.' };
  F.SOURCES.ARM = { conf: 'typical', basis: 'Tube strength and stiffness from material data (6061-T6, pultruded carbon and glass fibre, printed nylon); thinnest walls from suppliers.' };
  F.SOURCES.DUCT = { conf: 'estimate', basis: 'Duct thrust gain 1.2x at equal power: momentum theory gives 1.26x for an ideal duct with no wake contraction; real ducted fans lose some to lip and tip gaps. Duct and disc skin areal masses (1.2 and 1.0 kg/m²) for thin carbon and foam-core composite are engineering estimates; weigh real parts before building.' };
  F.SOURCES.POLAR = { conf: 'typical', basis: 'Blade aerofoil polar from aerolab/rotor.py; small props calibrated to the UIUC propeller database (10×4.7: CT 0.11, CP 0.044).' };
  F.ASSUMPTIONS.drone = [
    ['Motor efficiency', ETA_M, '', 'Small brushless motors at hover load.'],
    ['ESC efficiency', ETA_ESC, '', 'Typical for modern ESCs.'],
    ['Usable battery', USABLE * 100, '%', 'Land with about 15% left to protect the pack.'],
    ['Avionics power', '5 + 0.5 per kg', 'W', 'Flight controller, GPS, radio and camera.'],
    ['Motor heating', '80 K at half power', '', 'Winding rise grows with current squared.'],
    ['Arm load case', 3, 'g', 'Arm bending stress test.'],
  ];
  Object.assign(F, { Drone: { bemtSolve, propRotor, hoverCoeffs, polar, rhoAt, droneFromParts, designMission, CELLS, ARM, CONFIG } });
  if (typeof module !== 'undefined' && module.exports) module.exports = F;
})(typeof window !== 'undefined' ? window : globalThis);
