/* VEDA high-fidelity verification: what each solver checks, with the concept estimate it is checked against.
   Pure functions (browser and node). The Python side (verify/*.py) runs the real solvers on these cases
   and writes web/verified/<key>.json; the labs show those numbers next to the concept estimate.

   One case = { id, solver, title, inputs: {...}, concept: { key: value }, units: { key: 'unit' }, labels: { key: 'text' } }.
   Every input a solver needs travels in the case, so the Python side never re-derives the design. */
(function (root) {
  'use strict';
  const G = 9.81;
  const r = (x, dp = 4) => (x == null || !isFinite(x) ? null : +(+x).toFixed(dp));

  /* PyBaMM parameter sets exist for these cell chemistries only; others are reported as unsupported, not guessed. */
  const PYBAMM_SETS = { nmc: 'Chen2020', nca: 'Chen2020', lfp: 'Prada2013' };
  /* Cell geometry for the lumped thermal model (outer size in mm); 'pouch'/'prism' are skipped by the cylinder CFD. */
  const CELL_GEOM = { c18650: { dMm: 18, hMm: 65 }, c21700: { dMm: 21, hMm: 70 }, c4680: { dMm: 46, hMm: 80 } };
  /* Forced-air duct speed assumed for "air" cooling (m/s). The CFD reports h at this speed, and says so. */
  const AIR_SPEED = 3;

  function batteryCases(d, R, env) {
    const out = [], hot = (env && env.hot) || 0, geom = CELL_GEOM[d.format];
    const cell = {
      chem: d.chem, chemName: R.chem.name, format: d.format, cellAh: r(R.cellAh), cellR: r(R.cellR, 6), cellKg: r(R.fmt.g / 1000),
      areaM2: r(6 * Math.pow(R.fmt.ml * 1e-6, 2 / 3) * 0.8, 6), hW: R.cool.h, vMax: R.chem.vmax, vNom: R.chem.v,
      paramSet: PYBAMM_SETS[d.chem] || null, geom: geom || null,
    };
    // 1. two minutes at peak power, as in the "Peak power" stress test
    {
      const amb = Math.max(35, hot), I = R.peakKw * 1000 / R.vnom, T = R.heatAt(I, 120, amb);
      out.push({
        id: 'cell-heat-peak', solver: 'pybamm', title: 'Cell heat: 2 min at peak power',
        inputs: Object.assign({}, cell, { mode: 'discharge', cellA: r(I / d.p, 3), seconds: 120, ambientC: amb, startSoc: 1 }),
        concept: { tEndC: r(T.t, 1) }, units: { tEndC: '°C', tMaxC: '°C', vMinV: 'V' }, labels: { tEndC: 'Cell temperature at the end', tMaxC: 'Hottest moment', vMinV: 'Lowest cell voltage' },
      });
    }
    // 2. fast charge 10 -> 80 % in the heat, as in the "Desert fast charge" stress test
    {
      const amb = Math.max(45, hot), c = Math.min(d.chargeC, R.chem.cC), T = R.heatAt(c * R.ah, R.chargeMin * 60, amb);
      out.push({
        id: 'cell-heat-charge', solver: 'pybamm', title: `Cell heat: ${r(c, 2)}C fast charge in ${amb} °C air`,
        inputs: Object.assign({}, cell, { mode: 'charge', cellA: r(c * R.cellAh, 3), seconds: r(R.chargeMin * 60, 0), ambientC: amb, startSoc: 0.1, endSoc: 0.8 }),
        concept: { tEndC: r(T.t, 1) }, units: { tEndC: '°C', tMaxC: '°C', vMaxV: 'V' }, labels: { tEndC: 'Cell temperature at the end', tMaxC: 'Hottest moment', vMaxV: 'Highest cell voltage' },
      });
    }
    // 3. the cooling coefficient the lumped model assumes, checked with CFD (cylindrical cells in forced air only)
    if (d.cooling === 'air' && geom) {
      out.push({
        id: 'air-cooling-h', solver: 'openfoam', title: `Air cooling: heat transfer around one ${geom.dMm} mm cell at ${AIR_SPEED} m/s`,
        inputs: { dMm: geom.dMm, airSpeed: AIR_SPEED, ambientC: Math.max(35, hot), wallC: Math.max(35, hot) + 15 },
        concept: { hW: R.cool.h }, units: { hW: 'W/m²K' }, labels: { hW: 'Heat transfer coefficient' },
      });
    }
    return out;
  }

  function vehicleCases(d, R) {
    if (R.body.bike) return [];   // the twin-spar bike frame is not a ladder: no FE model for it yet
    return [{
      id: 'frame-3g', solver: 'calculix', title: 'Ladder frame on a 3 g pothole',
      inputs: {
        railMm: d.rail, wallMm: d.wall, wheelbaseM: d.wb, railGapM: r(R.body.track * 0.6, 3), testMassKg: r(R.testMass, 1), gLoad: 3,
        material: d.mat, eGpa: { mild: 205, hss: 205, al: 69, cf: 70 }[d.mat] || 205, yieldMpa: R.matl.sy,
        loadCase: 'Whole test mass spread evenly along both rails, rails resting on the axles',
      },
      concept: { stressMpa: r(R.bend(3), 1) }, units: { stressMpa: 'MPa', deflMm: 'mm' }, labels: { stressMpa: 'Peak rail stress', deflMm: 'Mid-wheelbase sag' },
    }];
  }

  function droneCases(d, R) {
    if (!R.n || !(d.armD > 0)) return [];
    const arm = R.arm || (root.Forge && root.Forge.Drone && root.Forge.Drone.ARM[d.armMat]);
    const L = d.frame / 2, Do = d.armD / 1000, tw = Math.min(d.armWall / 1000, Do / 2 * 0.95), Di = Do - 2 * tw;
    const I = Math.PI / 64 * (Do ** 4 - Di ** 4), P = 3 * R.W / R.n;
    return [{
      id: 'arm-3g', solver: 'calculix', title: 'Arm bending at 3 g',
      inputs: { lengthM: r(L, 4), odMm: d.armD, wallMm: r(tw * 1000, 3), tipLoadN: r(P, 3), material: d.armMat, eGpa: arm ? arm.E / 1e9 : null, strengthMpa: arm ? arm.sig / 1e6 : null },
      concept: { stressMpa: r(R.armStress(3) / 1e6, 2), tipMm: arm ? r(P * L ** 3 / (3 * arm.E * I) * 1000, 3) : null },
      units: { stressMpa: 'MPa', tipMm: 'mm' }, labels: { stressMpa: 'Peak arm stress', tipMm: 'Tip deflection' },
    }];
  }

  const BUILDERS = { battery: batteryCases, vehicle: vehicleCases, drone: droneCases };
  function cases(lab, d, R, env) { const f = BUILDERS[lab]; return f ? f(d, R, env || {}) : []; }

  /* Stable key for a design: lab + FNV-1a of the design with sorted keys. The Python side copies it, never recomputes it. */
  function canon(x) {
    if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
    if (x && typeof x === 'object') return '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + canon(x[k])).join(',') + '}';
    return JSON.stringify(x);
  }
  function key(lab, d, env) {
    const dd = Object.assign({}, d); delete dd.cal;   // a fitted calibration does not change the design
    const s = canon({ lab, d: dd, hot: (env && env.hot) || 0 });
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return lab + '-' + h.toString(16).padStart(8, '0');
  }

  /* concept vs verified, per number: { key, label, unit, concept, verified, diffPct } */
  function compare(c, v) {
    const keys = Object.keys(Object.assign({}, c.concept, (v && v.verified) || {}));
    return keys.map(k => {
      const a = c.concept[k], b = v && v.verified ? v.verified[k] : null;
      return { key: k, label: (c.labels || {})[k] || k, unit: (c.units || {})[k] || '', concept: a == null ? null : a, verified: b == null ? null : b,
        diff: a != null && b != null ? r(b - a, 3) : null,
        // a percentage of a Celsius reading means nothing: temperatures compare in degrees
        diffPct: a != null && b != null && a !== 0 && (c.units || {})[k] !== '°C' ? r((b - a) / Math.abs(a) * 100, 1) : null };
    });
  }

  const Verify = { cases, key, canon, compare, PYBAMM_SETS, CELL_GEOM, AIR_SPEED, G };
  if (typeof module !== 'undefined' && module.exports) module.exports = Verify;
  root.VEDA = root.VEDA || {}; root.VEDA.Verify = Verify;
})(typeof window !== 'undefined' ? window : globalThis);
