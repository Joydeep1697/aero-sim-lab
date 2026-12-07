/* VEDA Forge — physics core for the battery, engine/motor and vehicle design labs.
   Pure functions, no DOM. Early-concept engineering estimates (lumped models), not certified analysis.
   Works in the browser (window.Forge) and in node (module.exports) so it can be tested headless. */
(function (root) {
  'use strict';
  const G = 9.81, RHO_AIR = 1.2;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r = (x, d = 1) => { const p = 10 ** d; return Math.round(x * p) / p; };
  const status = (val, warnAt, failAt, higherIsBad = true) =>
    higherIsBad ? (val >= failAt ? 'fail' : val >= warnAt ? 'warn' : 'ok') : (val <= failAt ? 'fail' : val <= warnAt ? 'warn' : 'ok');

  /* ================================================================ BATTERY */
  const CHEM = {
    nmc: { name: 'NMC 811', v: 3.65, vmax: 4.2, whkg: 250, whl: 650, cost: 110, cycles: 1500, dC: 3, cC: 2.5, rs: 75, onset: 170, sev: 2.5, cold: 0.75, coldR: 3, note: '' },
    lfp: { name: 'LFP', v: 3.2, vmax: 3.65, whkg: 165, whl: 380, cost: 80, cycles: 4000, dC: 3, cC: 2, rs: 45, onset: 260, sev: 1.2, cold: 0.6, coldR: 4, note: '' },
    nca: { name: 'NCA', v: 3.6, vmax: 4.2, whkg: 260, whl: 680, cost: 120, cycles: 1000, dC: 3, cC: 2, rs: 70, onset: 150, sev: 3.0, cold: 0.75, coldR: 3, note: '' },
    lto: { name: 'LTO', v: 2.3, vmax: 2.8, whkg: 80, whl: 180, cost: 350, cycles: 15000, dC: 10, cC: 6, rs: 20, onset: 300, sev: 0.6, cold: 0.9, coldR: 1.8, note: '' },
    na: { name: 'Sodium-ion', v: 3.1, vmax: 4.0, whkg: 150, whl: 330, cost: 70, cycles: 3000, dC: 4, cC: 3, rs: 70, onset: 220, sev: 1.0, cold: 0.9, coldR: 1.8, note: '' },
    ssb: { name: 'Solid-state (concept)', v: 3.8, vmax: 4.4, whkg: 380, whl: 900, cost: 250, cycles: 1000, dC: 3, cC: 4, rs: 90, onset: 250, sev: 1.0, cold: 0.7, coldR: 3.5, note: 'Solid-state cells are not in mass production yet; figures are projected.' },
  };
  const FORMAT = {
    c18650: { name: '18650 cylindrical', g: 47, ml: 16.5, rf: 1.2, faces: 6 },
    c21700: { name: '21700 cylindrical', g: 70, ml: 24.2, rf: 1.0, faces: 6 },
    c4680: { name: '4680 cylindrical', g: 355, ml: 120, rf: 0.6, faces: 6 },
    pouch: { name: 'Large pouch', g: 900, ml: 400, rf: 0.8, faces: 2 },
    prism: { name: 'Prismatic / blade', g: 2000, ml: 900, rf: 0.9, faces: 2 },
  };
  const COOL = {
    air: { name: 'Forced air', h: 25, frac: 0.72, cost: 15, couple: 0.35 },
    liquid: { name: 'Liquid cold plate', h: 150, frac: 0.66, cost: 30, couple: 0.2 },
    immersion: { name: 'Immersion (dielectric)', h: 400, frac: 0.6, cost: 45, couple: 0.1 },
  };
  const ENCL = { steel: { name: 'Steel', m: 0.16, s: 6 }, aluminium: { name: 'Aluminium', m: 0.11, s: 7 }, composite: { name: 'Carbon composite', m: 0.07, s: 9 } };
  const TARGET = {
    ebike: { name: 'E-bike', whkm: 15, kw: 1 }, scooter: { name: 'Scooter', whkm: 35, kw: 6 }, bike: { name: 'Motorbike', whkm: 60, kw: 20 }, car: { name: 'Car', whkm: 150, kw: 150 },
    suv: { name: 'SUV', whkm: 200, kw: 250 }, bus: { name: 'City bus', whkm: 1100, kw: 300 }, truck: { name: 'Heavy truck', whkm: 1300, kw: 600 },
  };

  /* Every modelling assumption that is a bare number lives here, with why. VEDA lists them ("what do you assume?"). */
  const A = {
    cellCp: 1000,          // J/kg K, lumped cell heat capacity
    coolArea: 0.8,         // fraction of a cell's surface that touches the coolant or air
    interconnect: 1.1,     // pack resistance = cells x 1.1 for busbars, welds and fuses
    chargeWindow: 0.7,     // a "fast charge" is 10 -> 80 % state of charge
    chargeTaper: 1.15,     // the last part of a fast charge slows down (constant-voltage taper)
    usable: 0.9 * 0.95,    // usable energy: 90 % depth of discharge x 95 % drivetrain-side efficiency
    contFrac: { air: 0.35, liquid: 0.55, immersion: 0.7 },   // continuous power as a share of peak, by cooling
    airCycleLife: 0.85,    // air-cooled packs run hotter and age faster
    packFixedUsd: 150,     // BMS, enclosure hardware and assembly per pack
    perCellUsd: 0.05,      // welding and holders per cell
    frameLoadArm: 4,       // frame bending: whole load at mid-wheelbase (W L / 4), the worst simple case
    bikeLoadArm: 8,        // a bike's twin-spar frame carries most load along its tubes
    dustFlow: 0.5,         // sandstorm: dust-clogged filters pass about half the cooling air (estimate)
    flowExp: 0.6,          // forced-convection heat transfer grows with airflow^0.6 (Nu ~ Re^0.6 for flow across cylinders)
    chargerEff: 0.9,       // wall to battery, for fleet energy bills
    sealUsd: { ip54: 0, ip65: 15, ip67: 30 },   // extra gaskets, potting and a pressure vent for a sealed pack (estimate)
  };
  const CELL_CP = A.cellCp;
  const ASSUMPTIONS = {
    battery: [
      ['Cell heat capacity', A.cellCp, 'J/kg·K', 'Li-ion cells measure about 900–1100 J/kg·K.'],
      ['Cooled share of cell surface', A.coolArea, '', 'Cells touch neighbours and holders on part of their surface.'],
      ['Pack resistance factor', A.interconnect, '×', 'Busbars, welds and fuses add about 10% to the cells’ resistance.'],
      ['Fast-charge window', '10 → 80', '%', 'The usual fast-charge figure quoted for EVs.'],
      ['Charge taper', A.chargeTaper, '×', 'The charge slows near full (constant-voltage phase).'],
      ['Usable energy', +(A.usable * 100).toFixed(1), '%', '90% depth of discharge × 95% efficiency.'],
      ['Continuous / peak power', 'air 35, liquid 55, immersion 70', '%', 'Better cooling holds more power for longer.'],
      ['Air-cooled cycle life', A.airCycleLife, '×', 'Hotter packs age faster.'],
      ['Sandstorm airflow', A.dustFlow, '×', 'Dust-clogged filters pass about half the air (estimate; measure the pressure drop of the real filter).'],
      ['Cooling vs airflow', A.flowExp, 'power', 'Heat transfer from cells grows with airflow to the power 0.6 (Nu ~ Re^0.6 across cylinders).'],
      ['Extra cost to seal a pack', 'IP65 15, IP67 30', 'USD', 'Gaskets, potting and a pressure vent (estimate).'],
      ['Seal when set to auto', 'air IP54, liquid IP67', '', 'An air-cooled pack needs vents; a liquid-cooled pack can be closed (IEC 60529 codes).'],
      ['Fixed cost per pack', A.packFixedUsd, 'USD', 'BMS, enclosure hardware and assembly; approximate.'],
      ['Assembly cost per cell', A.perCellUsd, 'USD', 'Welding and holders; approximate.'],
    ],
    vehicle: [
      ['Frame load case', 'W·L/' + A.frameLoadArm, '', 'Whole test mass at mid-wheelbase: the worst simple case (the CalculiX check spreads it out).'],
      ['Bike frame load case', 'W·L/' + A.bikeLoadArm, '', 'A twin-spar bike frame carries most load along its tubes.'],
      ['Pothole', 3, 'g', 'Frame stress test.'],
      ['Charger efficiency', A.chargerEff, '', 'Wall socket to battery, for fleet electricity bills.'],
    ],
  };
  /* the calibration in d.cal, if it was measured on this same chemistry, format and cooling */
  function calibrationFor(d) {
    const c = d && d.cal;
    if (!c || !(c.kHeat > 0) || !(c.kCool > 0)) return null;
    return c.chem === d.chem && c.format === d.format && c.cooling === d.cooling ? c : null;
  }
  /* enclosure seal as an IEC 60529 IP code; "auto": an air-cooled pack has vents (IP54), a liquid-cooled one is closed (IP67) */
  const SEAL = { ip54: { name: 'IP54', dust: 5, water: 4 }, ip65: { name: 'IP65', dust: 6, water: 5 }, ip67: { name: 'IP67', dust: 6, water: 7 } };
  const sealOf = (d) => SEAL[d.seal] ? d.seal : d.cooling === 'air' ? 'ip54' : 'ip67';
  function batteryCalc(d) {
    const c = CHEM[d.chem], f = FORMAT[d.format], k = COOL[d.cooling], e = ENCL[d.enclosure], t = TARGET[d.target];
    // d.unc (optional): multipliers drawn by the Monte Carlo uncertainty run (web/shared/uncertainty-core.js); 1 = the plain model
    const u = d.unc || {}, uf = (k) => (u[k] > 0 ? u[k] : 1);
    const cellKg = f.g / 1000, cellWh = cellKg * c.whkg * uf('cap'), cellAh = cellWh / c.v;
    const cellR = c.rs * f.rf / cellAh / 1000 * uf('res');   // ohm
    const n = d.s * d.p, cellsKg = n * cellKg;
    const fracAdj = k.frac + (d.ctp ? 0.08 : 0) - (d.barrier ? 0.02 : 0);
    const packKg = cellsKg / fracAdj, enclKg = cellsKg * e.m;
    const vnom = d.s * c.v, vmax = d.s * c.vmax, ah = d.p * cellAh, kwh = vnom * ah / 1000;
    const packR = d.s * cellR / d.p * A.interconnect;
    const iMax = c.dC * ah, peakKw = Math.min(vnom * iMax, vnom * vnom / (4 * packR)) / 1000 * (iMax * packR < vnom * 0.5 ? 1 : 0.8);
    const volL = n * f.ml / 1000 / (fracAdj * 0.85);
    const area = 6 * Math.pow(f.ml * 1e-6, 2 / 3) * A.coolArea;  // m² per cell (cube of the same volume)
    // Phase 6: correction factors fitted to a real test (d.cal). They only apply to the same cell chemistry, format and
    // cooling they were measured with; change any of those and the plain concept model is back.
    const cal = calibrationFor(d), kHeat = cal ? cal.kHeat : 1, kCool = cal ? cal.kCool : 1;
    const hEff = k.h * kCool * uf('cool');
    const tau = cellKg * CELL_CP / (hEff * area);        // s, cell thermal time constant
    // hMul (optional) scales the cooling, e.g. a sandstorm that clogs the air filters
    const heatAt = (amps, secs, amb, hMul = 1) => { const h = hEff * hMul, tu = tau / hMul, q = amps / d.p * (amps / d.p) * cellR * kHeat; const dss = q / (h * area); return { t: amb + dss * (1 - Math.exp(-secs / tu)), q, dss }; };
    const usable = kwh * A.usable;
    const range = usable * 1000 / (t.whkm * uf('use'));
    const chargeC = Math.min(c.cC, d.chargeC);
    const chargeMin = A.chargeWindow / chargeC * 60 * A.chargeTaper;
    const ch = heatAt(chargeC * ah, chargeMin * 60, 25);
    const cycles = c.cycles * (d.chargeC > c.cC ? 0.6 : d.chargeC > 0.7 * c.cC ? 0.85 : 1) * (d.cooling === 'air' ? A.airCycleLife : 1);
    const seal = sealOf(d), cost = (kwh * (c.cost + k.cost + (d.barrier ? 6 : 0)) + A.packFixedUsd + n * A.perCellUsd + A.sealUsd[seal]) * uf('cost');
    const res = {
      vnom, vmax, ah, kwh, packKg, volL, whkg: kwh * 1000 / packKg, whl: kwh * 1000 / volL, peakKw, contKw: peakKw * A.contFrac[d.cooling],
      range, chargeMin, chargeTemp: ch.t, cycles, concept: c.note ? 1 : 0, lifeKm: cycles * range * 0.9, cost, cells: n, cellWh, cellAh, cellR, packR, tau, enclKg, cellKg, area, hEff, kHeat, cal, seal, ip: SEAL[seal], chem: c, fmt: f, cool: k, encl: e, tgt: t, heatAt,
    };
    res.checks = [
      { name: 'Voltage class', status: vmax > 1000 ? 'fail' : vmax > 60 ? 'ok' : 'ok', detail: vmax > 1000 ? `${r(vmax, 0)} V max is above common EV systems (1000 V).` : vmax > 60 ? `${r(vnom, 0)} V nominal: high-voltage pack, needs HV safety and isolation monitoring.` : `${r(vnom, 0)} V nominal: low-voltage pack, touch-safe.` },
      { name: 'Power for the vehicle', status: status(peakKw / t.kw, 1, 0.75, false), detail: `${r(peakKw, 0)} kW peak vs about ${t.kw} kW a ${t.name.toLowerCase()} needs.` },
      { name: 'Range', status: status(range, 0, 0, false) === 'fail' ? 'fail' : 'ok', detail: `About ${r(range, 0)} km on a ${t.name.toLowerCase()} at ${t.whkm} Wh/km.` },
      { name: 'Fast-charge heat', status: status(ch.t, 50, 60), detail: `Cells reach about ${r(ch.t, 0)} °C charging 10→80% in ${r(chargeMin, 0)} min at 25 °C.` },
      { name: 'Cell count', status: status(n, 6000, 12000), detail: `${n.toLocaleString()} cells (${d.s}s${d.p}p). ${n > 6000 ? 'Large counts raise assembly cost and failure points.' : 'Manageable assembly.'}` },
      { name: 'Charge rate vs chemistry', status: d.chargeC > c.cC ? 'fail' : d.chargeC > 0.8 * c.cC ? 'warn' : 'ok', detail: `${d.chargeC}C requested; ${c.name} handles about ${c.cC}C.` },
    ];
    if (c.note) res.checks.push({ name: 'Technology readiness', status: 'warn', detail: c.note });
    return res;
  }

  const BATTERY_TESTS = [
    { id: 'desert', name: 'Hot fast charge', desc: '45 °C air (or the mission heat), fastest allowed charge 10→80%',
      run(d, R, env) { const amb = Math.max(45, (env && env.hot) || 0), T = R.heatAt(Math.min(d.chargeC, R.chem.cC) * R.ah, R.chargeMin * 60, amb); return { status: status(T.t, 55, 62), headline: `Peak cell temperature ${r(T.t, 0)} °C in ${amb} °C air`, detail: T.t >= 62 ? 'Too hot: the BMS would cut charging power, and cells age fast above 60 °C. Better cooling or a lower charge rate.' : T.t >= 55 ? 'Hot: charging will be throttled near the end.' : 'Stays in the safe window.', temp: T.t }; } },
    { id: 'cold', name: 'Cold start', desc: '−20 °C (or the mission cold if colder), full power demand',
      run(d, R, env) { const T = Math.min(-20, env && env.cold != null ? env.cold : -20), x = (20 - T) / 40;   // the cell table holds −20 °C values; colder scales on
        const cap = Math.max(0.05, 1 - (1 - R.chem.cold) * x), pk = R.peakKw / Math.pow(R.chem.coldR, x) * 1.4; return { status: status(pk / R.tgt.kw, 0.8, 0.5, false), headline: `${r(cap * 100, 0)}% capacity, ${r(pk, 0)} kW peak`, detail: `At ${T} °C range drops to about ${r(R.range * cap, 0)} km. ${pk / R.tgt.kw < 0.8 ? 'Not enough power until the pack warms; add a heater.' : 'Power stays usable.'}`, temp: T }; } },
    { id: 'climb', name: 'Hill climb', desc: 'Peak power for 2 minutes at 35 °C (or the mission heat)',
      run(d, R, env) { const I = R.peakKw * 1000 / R.vnom; const T = R.heatAt(I, 120, Math.max(35, (env && env.hot) || 0)); return { status: status(T.t, 55, 65), headline: `Cells reach ${r(T.t, 0)} °C after 2 min`, detail: T.t >= 65 ? 'Overheats: power would be derated halfway up the climb.' : T.t >= 55 ? 'Warm: some derating near the top.' : 'Holds full power.', temp: T.t }; } },
    { id: 'sand', name: 'Sandstorm', desc: 'Dust-clogged air filters and continuous power for 30 minutes in the mission heat', when: (env) => !!env.sand,
      run(d, R, env) { const amb = Math.max(45, env.hot || 0), I = R.contKw * 1000 / R.vnom;
        if (d.cooling !== 'air') { const T = R.heatAt(I, 1800, amb); return { status: status(T.t, 55, 65), headline: `Sealed coolant loop: cells reach ${r(T.t, 0)} °C`, detail: 'Dust never reaches the cells. Clean the radiator fins after each storm.', temp: T.t }; }
        const k = Math.pow(A.dustFlow, A.flowExp), T = R.heatAt(I, 1800, amb, k), T0 = R.heatAt(I, 1800, amb);
        return { status: status(T.t, 55, 65), headline: `Cells reach ${r(T.t, 0)} °C with clogged filters`, temp: T.t,
          detail: `${r(A.dustFlow * 100, 0)}% airflow leaves ${r(k * 100, 0)}% of the cooling (${r(T0.t, 0)} °C with clean filters). ${T.t >= 65 ? 'Overheats: liquid cooling (sealed), or cut power in storms.' : T.t >= 55 ? 'Hot: power is cut until the filters are cleaned.' : 'Holds its continuous power.'} An air-cooled pack pulls air through itself. ${R.ip.dust >= 6 ? `The cells are dust-tight (${R.ip.name}).` : `Dust can reach the cells (${R.ip.name}): filter the inlet, or seal the cells to IP6X.`}` }; } },
    { id: 'flood', name: 'Flooded street', desc: 'Monsoon rain and a flooded underpass: the pack goes under water (IEC 60529 water digit)', when: (env) => !!env.rain,
      run(d, R) { const w = R.ip.water;
        return { status: w >= 7 ? 'ok' : w >= 5 ? 'warn' : 'fail', headline: `${R.ip.name}: ${w >= 7 ? 'survives 1 m of water for 30 min' : w >= 5 ? 'handles jets and heavy rain, not immersion' : 'only stops splashes'}`,
          detail: w >= 7 ? 'IPX7 is the usual target for packs under a scooter floor. Confirm with an immersion test.' : `Water in the pack shorts cells and corrodes the BMS. Seal it to IP67${d.cooling === 'air' ? ': that means sealed cells and a different way to cool them' : ''}.` }; } },
    { id: 'crash', name: 'Crash pulse 30 g', desc: 'Pack mounts and enclosure under a 30 g deceleration',
      run(d, R) { const load = R.packKg * 30 * G / 1000, cap = R.enclKg * R.encl.s * (d.ctp ? 1.3 : 1); const sf = cap / load; return { status: status(sf, 1.5, 1.0, false), headline: `Safety factor ${r(sf, 2)}`, detail: `${r(load, 0)} kN load vs ${r(cap, 0)} kN enclosure capacity (${R.encl.name}${d.ctp ? ', cell-to-pack structural' : ''}).` }; } },
    { id: 'runaway', name: 'Single-cell thermal runaway', desc: 'One cell fails; does the fire spread?',
      run(d, R) { const E = R.cellWh * 3600 * R.chem.sev * R.cool.couple * (d.barrier ? 0.3 : 1) / R.fmt.faces; const Tn = 25 + E / (R.fmt.g); const margin = R.chem.onset - Tn;
        return { status: margin < 0 ? 'fail' : margin < 40 ? 'warn' : 'ok', headline: margin < 0 ? 'Fire spreads cell to cell' : `Contained; neighbours reach ${r(Tn, 0)} °C`, detail: `Runaway starts near ${R.chem.onset} °C for ${R.chem.name}. ${margin < 0 ? 'Add fire barriers between cells, a safer chemistry or smaller cells.' : margin < 40 ? 'Close to the limit.' : 'Good margin.'}`, temp: Tn, runaway: margin < 0 }; } },
  ];

  /* ================================================================ ENGINE / MOTOR */
  const FUEL = {
    petrol: { name: 'Petrol (95 octane)', lhv: 43, kgL: 0.745, bmep: 13, knock: 14, eff: 0.68, si: true },
    diesel: { name: 'Diesel', lhv: 42.8, kgL: 0.832, bmep: 9, knock: 99, eff: 0.72, si: false },
    e85: { name: 'Ethanol E85', lhv: 29.2, kgL: 0.785, bmep: 13, knock: 17, eff: 0.70, si: true },
    cng: { name: 'CNG', lhv: 47, kgL: 0.18, bmep: 10.5, knock: 16, eff: 0.68, si: true },
    h2: { name: 'Hydrogen', lhv: 120, kgL: 0.071, bmep: 9, knock: 13, eff: 0.70, si: true },
  };
  const BLOCK = { aluminium: { name: 'Aluminium', pmax: 150, base: 45, perL: 45 }, iron: { name: 'Cast iron', pmax: 220, base: 60, perL: 62 }, cgi: { name: 'Compacted graphite iron', pmax: 250, base: 55, perL: 55 } };
  const COOLM = { air: { name: 'Air cooled', shear: 20, cont: 0.4, h: 15 }, water: { name: 'Water jacket', shear: 45, cont: 0.55, h: 120 }, oil: { name: 'Direct oil spray', shear: 70, cont: 0.65, h: 250 } };
  const MAG = { n42: { name: 'NdFeB N42', k: 0.95, tmax: 80, cost: 60 }, n52: { name: 'NdFeB N52', k: 1.1, tmax: 60, cost: 75 }, n48sh: { name: 'NdFeB N48SH (high temp)', k: 1.0, tmax: 150, cost: 95 }, ferrite: { name: 'Ferrite (rare-earth free)', k: 0.6, tmax: 250, cost: 6 } };
  const MOTOR = { pmsm: { name: 'Radial PMSM', tq: 1, mass: 1, eff: 0.96, burst: 180 }, axial: { name: 'Axial flux PM', tq: 1.5, mass: 0.7, eff: 0.965, burst: 170 }, induction: { name: 'Induction', tq: 0.8, mass: 1.1, eff: 0.93, burst: 220 } };

  function iceCurve(d, bmepMax, V) {
    const pts = [];
    for (let rpm = 1000; rpm <= d.redline; rpm += Math.max(100, Math.round(d.redline / 40 / 50) * 50)) {
      const x = rpm / d.redline;
      const peakX = d.aspiration === 'na' ? 0.62 : d.fuel === 'diesel' ? 0.38 : 0.4;
      let shape = d.aspiration === 'na' ? 1 - 1.6 * (x - peakX) ** 2 : (x < peakX ? 0.55 + 0.45 * (x / peakX) ** 1.5 : 1 - 0.9 * (x - peakX) ** 2);
      shape = clamp(shape, 0.3, 1);
      const tq = bmepMax * 1e5 * V / (4 * Math.PI) * shape;
      pts.push({ rpm, tq, kw: tq * rpm * 2 * Math.PI / 60 / 1000 });
    }
    return pts;
  }

  function engineCalc(d) {
    if (d.type === 'motor') return motorCalc(d);
    const f = FUEL[d.fuel], b = BLOCK[d.block];
    // d.unc (optional): Monte Carlo multipliers (web/shared/uncertainty-core.js) on achievable BMEP and efficiency; 1 = the plain model
    const u = d.unc || {}, uf = (k) => (u[k] > 0 ? u[k] : 1);
    const V = d.cyl * Math.PI / 4 * (d.bore / 1000) ** 2 * (d.stroke / 1000);  // m³
    const L = V * 1000;
    const etaV = d.valves === 4 ? 0.9 : 0.82;
    const boost = d.aspiration === 'na' ? 0 : d.boost;
    const bmep = f.bmep * etaV / 0.9 * (d.aspiration === 'na' ? 1 : (1 + boost) * (d.aspiration === 'twin' ? 0.9 : 0.85)) * uf('bmep');
    const curve = iceCurve(d, bmep, V);
    const peak = curve.reduce((a, p) => p.kw > a.kw ? p : a, curve[0]);
    const tqPeak = curve.reduce((a, p) => p.tq > a.tq ? p : a, curve[0]);
    const cm = 2 * d.stroke / 1000 * d.redline / 60;
    const etaOtto = 1 - 1 / d.cr ** 0.3, eta = clamp(etaOtto * f.eff * uf('eff'), 0.15, 0.5);
    const bsfc = 3.6e6 / (eta * f.lhv * 1000);
    const knockIdx = d.cr * Math.sqrt(1 + boost);
    const pmax = bmep * (f.si ? 6.5 : 8);
    const pistonA = Math.PI / 4 * (d.bore / 10) ** 2;      // cm²
    const thermal = peak.kw / (d.cyl * pistonA);
    const mass = (b.base + b.perL * L) * (d.layout === 'v' ? 0.95 : d.layout === 'boxer' ? 0.97 : 1) * (d.cyl > 6 ? 1.08 : 1) + (d.aspiration === 'na' ? 0 : d.aspiration === 'twin' ? 20 : 12);
    const mRecip = 0.6 * (d.bore / 10) ** 3 / 1000 + 0.15 * (d.bore / 86) ** 2;
    const omega = d.redline * 2 * Math.PI / 60, inertiaKN = mRecip * omega ** 2 * (d.stroke / 2000) * 1.3 / 1000;
    const gasKN = pmax * 1e5 * pistonA * 1e-4 / 1000;
    const cost = 900 + 1100 * L + (d.aspiration === 'na' ? 0 : 700) + d.cyl * 120 + (d.block === 'cgi' ? 400 : 0);
    const res = { kind: 'ice', L, bmep, curve, peakKw: peak.kw, peakRpm: peak.rpm, peakTq: tqPeak.tq, tqRpm: tqPeak.rpm, cm, eta, bsfc, knockIdx, pmax, thermal, mass, kwkg: peak.kw / mass, inertiaKN, gasKN, cost, fuel: f, blk: b, bs: d.bore / d.stroke };
    res.checks = [
      { name: 'Mean piston speed', status: status(cm, 21, 25), detail: `${r(cm, 1)} m/s at ${d.redline} rpm (race engines top out near 25 m/s).` },
      { name: 'Peak cylinder pressure', status: status(pmax / b.pmax, 0.9, 1.0), detail: `About ${r(pmax, 0)} bar vs ${b.pmax} bar for a ${b.name.toLowerCase()} block.` },
      f.si ? { name: 'Knock margin', status: status(knockIdx / f.knock, 0.93, 1.0), detail: `Knock index ${r(knockIdx, 1)} vs ${f.knock} limit for ${f.name}. ${knockIdx > f.knock ? (d.fuel === 'e85' ? 'Lower compression or boost.' : 'Lower compression or boost, or switch to E85.') : ''}` }
        : { name: 'Compression ignition', status: d.cr < 14 ? 'fail' : d.cr > 23 ? 'warn' : 'ok', detail: d.cr < 14 ? `Diesel needs about 14:1 or more to self-ignite; ${d.cr}:1 won't start cold.` : `${d.cr}:1 ignites reliably.` },
      { name: 'Piston thermal load', status: status(thermal, 1.0, 1.4), detail: `${r(thermal, 2)} kW per cm² of piston. ${thermal > 1 ? 'Needs forged pistons and oil-jet cooling.' : ''}` },
      { name: 'Combustion speed', status: !f.si && d.redline > 5500 ? 'fail' : !f.si && d.redline > 4800 ? 'warn' : d.redline > 12000 ? 'warn' : 'ok', detail: !f.si ? `Diesel combustion is slow; ${d.redline} rpm ${d.redline > 5500 ? 'is beyond what it can burn in time' : 'is fine'}.` : `${d.redline} rpm redline.` },
    ];
    if (d.fuel === 'h2') res.checks.push({ name: 'Hydrogen notes', status: 'warn', detail: 'Zero CO₂, but needs lean burn or after-treatment for NOx, and backfire protection.' });
    return res;
  }

  function motorCalc(d) {
    const m = MOTOR[d.mtype], c = COOLM[d.mcool], g = MAG[d.magnet];
    // d.unc (optional): Monte Carlo multipliers on air-gap shear stress (torque) and cooling strength; 1 = the plain model
    const u = d.unc || {}, uf = (k) => (u[k] > 0 ? u[k] : 1), hCool = c.h * uf('cool');
    const Ds = d.od / 1000, Ls = d.stack / 1000, Dr = Ds * 0.65;
    const magK = d.mtype === 'induction' ? 0.8 : g.k;
    const shear = c.shear * magK * uf('shear');
    const tq = shear * 1000 * Math.PI * Dr * Dr * Ls / 2 * m.tq;
    const baseRpm = d.maxRpm * 0.3;
    const peakKw = tq * baseRpm * 2 * Math.PI / 60 / 1000;
    const contKw = peakKw * c.cont;
    const mass = 7800 * Math.PI / 4 * Ds * Ds * Ls * 0.75 * 1.25 * m.mass;
    const tip = d.maxRpm * 2 * Math.PI / 60 * Dr / 2;
    const burst = m.burst + (d.sleeve ? 70 : 0);
    const amps = peakKw * 1000 / (d.bus * 0.95);
    const eff = m.eff - (d.magnet === 'ferrite' && d.mtype !== 'induction' ? 0.02 : 0);
    const surface = Math.PI * Ds * Ls + Math.PI / 2 * Ds * Ds;
    const tau = mass * 500 / (hCool * surface);
    const heat = (kw, secs, amb) => { const q = kw * 1000 * (1 - eff) / eff * 0.6; const dss = q / (hCool * surface); return amb + dss * (1 - Math.exp(-secs / tau)); };
    const curve = [];
    for (let rpm = 0; rpm <= d.maxRpm; rpm += d.maxRpm / 40) { const t = rpm <= baseRpm ? tq : tq * baseRpm / rpm; curve.push({ rpm: Math.round(rpm), tq: t, kw: t * rpm * 2 * Math.PI / 60 / 1000 }); }
    const magKg = d.mtype === 'induction' ? 0 : mass * 0.04;
    const cost = mass * 12 + magKg * g.cost + 250;
    const res = { kind: 'motor', peakTq: tq, peakKw, contKw, mass, kwkg: peakKw / mass, tip, burst, amps, eff, curve, heat, tau, cost, magKg, cool: c, mag: g, mt: m, baseRpm };
    const tWind = heat(contKw, 3600, 40);
    res.checks = [
      { name: 'Rotor burst', status: status(tip / burst, 0.85, 1.0), detail: `Rotor surface at ${r(tip, 0)} m/s vs about ${burst} m/s limit${d.sleeve ? ' with a carbon sleeve' : ''}.` },
      { name: 'Inverter current', status: status(amps, 650, 1000), detail: `${r(amps, 0)} A at ${d.bus} V for peak power.` },
      { name: 'Continuous winding temp', status: status(tWind, 155, 180), detail: `About ${r(tWind, 0)} °C at ${r(contKw, 0)} kW continuous (class H insulation: 180 °C).` },
      d.mtype === 'induction' ? { name: 'Magnets', status: 'ok', detail: 'No magnets: no demagnetisation risk and no rare earths.' }
        : { name: 'Magnet temperature', status: status((40 + (tWind - 40) * 0.6) / g.tmax, 0.9, 1.0), detail: `Magnets near ${r(40 + (tWind - 40) * 0.6, 0)} °C vs ${g.tmax} °C rating for ${g.name}.` },
      // production EV motors reach about 4-6 kW/kg peak; the best demonstrated aerospace motors about 10-13 kW/kg
      { name: 'Power density', status: status(peakKw / mass, 8, 14), detail: `${r(peakKw / mass, 1)} kW/kg peak.${peakKw / mass > 8 ? ' Beyond production EV motors (about 4–6 kW/kg); only the best aerospace motors come close.' : ''}` },
    ];
    return res;
  }

  const ENGINE_TESTS = [
    { id: 'redline', name: 'Redline abuse', desc: 'Held at redline, full load, 10 min',
      run(d, R) { if (R.kind === 'motor') { const T = R.heat(R.peakKw, 600, 40); return { status: status(T, 170, 190), headline: `Windings reach ${r(T, 0)} °C`, detail: T > 180 ? 'Insulation would fail: the controller must derate.' : 'Holds.', temp: T }; }
        const sf = (R.gasKN * 1.8) / (R.inertiaKN + 1e-9); return { status: status(sf, 2.5, 1.5, false), headline: `Rod inertia load ${r(R.inertiaKN, 1)} kN`, detail: `Rod is sized for gas load (${r(R.gasKN, 0)} kN); inertia margin ${r(sf, 1)}×. ${sf < 2.5 ? 'Lighter pistons or a lower redline.' : ''}` }; } },
    { id: 'desert', name: 'Desert tow', desc: 'Continuous high load in 48 °C air (or the mission heat)',
      run(d, R, env) { const amb = Math.max(48, (env && env.hot) || 0);
        if (R.kind === 'motor') { const T = R.heat(R.contKw, 3600, amb); return { status: status(T, 165, 180), headline: `Windings at ${r(T, 0)} °C in ${amb} °C air`, detail: `One hour at continuous rating with ${amb} °C coolant/air.`, temp: T }; }
        // a radiator rejects heat in proportion to (coolant 105 °C - air): the typical size below is for 48 °C air; d.unc.cool = Monte Carlo radiator multiplier
        const load = R.peakKw * 0.7 * (1 - R.eta) / R.eta * 0.3; const rad = (R.L * 40 + (d.fuel === 'diesel' ? 15 : 0)) * (105 - amb) / (105 - 48) * (d.unc && d.unc.cool > 0 ? d.unc.cool : 1); const ratio = load / rad; return { status: status(ratio, 0.9, 1.1), headline: `Cooling demand ${r(ratio * 100, 0)}% of a typical radiator in ${amb} °C air`, detail: ratio > 1.1 ? 'Overheats: needs a bigger radiator or derating.' : 'Coolant stays in range.' }; } },
    { id: 'cold', name: '−30 °C cold start', desc: 'Siberian morning',
      run(d, R) { if (R.kind === 'motor') return { status: d.magnet === 'ferrite' && d.mtype !== 'induction' ? 'warn' : 'ok', headline: d.magnet === 'ferrite' ? 'Ferrite magnets lose coercivity in deep cold' : 'Starts instantly', detail: d.magnet === 'ferrite' ? 'Limit current until warm to avoid cold demagnetisation.' : 'Electric motors do not care about cold starts.' };
        const ok = R.fuel.si ? true : d.cr >= 16; return { status: d.fuel === 'e85' ? 'warn' : ok ? 'ok' : 'fail', headline: d.fuel === 'e85' ? 'E85 struggles below −15 °C' : ok ? 'Starts' : 'Will not start without glow plugs/heater', detail: !R.fuel.si ? `Diesel at ${d.cr}:1 ${ok ? 'self-ignites with glow plugs.' : 'needs ~16:1 for reliable cold starts.'}` : 'Spark ignition with cold-start enrichment.' }; } },
    { id: 'durability', name: '300,000 km durability', desc: 'Wear estimate',
      run(d, R) { if (R.kind === 'motor') return { status: 'ok', headline: 'Bearings are the only wear part', detail: 'Expect bearing service around 500,000 km.' };
        const idx = R.cm / 18 * R.bmep / 18 * (d.block === 'aluminium' ? 1.05 : 0.95); return { status: status(idx, 1.1, 1.5), headline: `Wear index ${r(idx, 2)}`, detail: idx > 1.1 ? 'High stress engine: expect rebuild before 300,000 km.' : 'Should reach 300,000 km with normal service.' }; } },
  ];

  /* ================================================================ VEHICLE */
  const BODY = {
    scooter: { name: 'Electric scooter', glider: 75, cda: 0.6, crr: 0.012, wb: 1.3, track: 0, cgh: 0.6, crush: 0, bike: true, payload: 90, drive: 'rear', railMult: 0.35, vr: 35, vcap: 90 },
    bike: { name: 'Motorbike', glider: 140, cda: 0.5, crr: 0.012, wb: 1.45, track: 0, cgh: 0.62, crush: 0, bike: true, payload: 90, drive: 'rear', railMult: 0.4, vr: 55, vcap: 190 },
    hatch: { name: 'Hatchback', glider: 900, cda: 0.65, crr: 0.010, wb: 2.5, track: 1.5, cgh: 0.55, crush: 600, bike: false, payload: 150, drive: 'front', railMult: 1, vr: 70, vcap: 200 },
    sedan: { name: 'Sedan', glider: 1150, cda: 0.55, crr: 0.009, wb: 2.85, track: 1.58, cgh: 0.5, crush: 700, bike: false, payload: 150, drive: 'rear', railMult: 1, vr: 70, vcap: 250 },
    suv: { name: 'SUV', glider: 1500, cda: 0.85, crr: 0.011, wb: 2.9, track: 1.62, cgh: 0.68, crush: 750, bike: false, payload: 250, drive: 'awd', railMult: 1.15, vr: 70, vcap: 230 },
    super: { name: 'Supercar', glider: 900, cda: 0.6, crr: 0.010, wb: 2.65, track: 1.65, cgh: 0.42, crush: 600, bike: false, payload: 100, drive: 'awd', railMult: 0.9, vr: 70, vcap: 420, mu: 1.35 },
    truck: { name: 'Pickup truck', glider: 1700, cda: 1.05, crr: 0.012, wb: 3.3, track: 1.7, cgh: 0.75, crush: 800, bike: false, payload: 600, drive: 'awd', railMult: 1.3, vr: 70, vcap: 210 },
  };
  const MAT = {
    mild: { name: 'Mild steel', sy: 250, rho: 7850, fat: 0.5, cost: 1 },
    hss: { name: 'High-strength steel', sy: 550, rho: 7850, fat: 0.5, cost: 1.6 },
    al: { name: 'Aluminium 6061-T6', sy: 240, rho: 2700, fat: 0.35, cost: 3 },
    cf: { name: 'Carbon fibre', sy: 600, rho: 1600, fat: 0.6, cost: 12 },
    ti: { name: 'Titanium Ti-6Al-4V', sy: 880, rho: 4430, fat: 0.5, cost: 18 },
  };
  const DRIVE_FRAC = { front: 0.6, rear: 0.55, awd: 1.0 };

  function vehicleCalc(d) {
    const b = BODY[d.body], m = MAT[d.mat];
    const a = d.rail, t = d.wall, uUse = d.unc && d.unc.use > 0 ? d.unc.use : 1;   // Monte Carlo energy-use multiplier
    const railArea = (a * a - (a - 2 * t) ** 2) * 1e-6;     // m²
    const frameLen = d.wb * 1.5 * 2 * b.railMult * (b.bike ? 1.2 : 1);
    const frameKg = railArea * frameLen * m.rho * 1.15;
    let ptKg, wheelKw, energyKwh, ev = d.pt === 'ev';
    if (ev) { ptKg = d.kwh * 1000 / d.packWhkg + d.motorKw / 4.5 + 15; wheelKw = d.motorKw * 0.9; energyKwh = d.kwh; }
    else { ptKg = d.engKw / 0.9 * 1.0 + 60 + d.tank * 0.75 + (b.bike ? -40 : 0); ptKg = Math.max(ptKg, 25); wheelKw = d.engKw * 0.85; energyKwh = d.tank * 8.9; }
    const mass = b.glider + frameKg + ptKg;
    const testMass = mass + b.payload;
    const cda = b.cda * d.aero;
    // consumption per km
    const roll = b.crr * testMass * G, drag = 0.5 * RHO_AIR * cda * (b.vr / 3.6) ** 2;
    const accKJ = testMass * 0.04 * 3.6 * (ev ? 0.4 : 1);
    const wheelKJ = roll + drag + accKJ;   // kJ/km (N·km)
    let whkm, range, lper100 = null;
    if (ev) { whkm = (wheelKJ / 3.6 / 0.88 + (b.bike ? 2 : 10)) * uUse; range = d.kwh * 0.9 * 1000 / whkm; }
    else { const mj = wheelKJ / (b.bike ? 0.19 : 0.24) / 1000 * uUse; lper100 = mj * 100 / 32; whkm = mj / 3.6 * 1000; range = d.tank / lper100 * 100; }
    // acceleration
    const mu = b.mu || 1.0;
    const tractionN = b.bike ? testMass * G * Math.min(mu, (d.wb * 0.5) / b.cgh) : mu * testMass * G * DRIVE_FRAC[d.drive || b.drive];
    let v = 0, tt = 0, t60 = null; const accel = [];
    while (v < 100 / 3.6 && tt < 40) {
      const pw = wheelKw * 1000 * (ev ? 1 : 0.85);
      const F = Math.min(tractionN, pw / Math.max(v, ev ? 2 : 4)) - (b.crr * testMass * G + 0.5 * RHO_AIR * cda * v * v);
      if (F <= 0) break;
      v += F / (testMass * 1.05) * 0.05; tt += 0.05;
      if (!t60 && v >= 60 / 3.6) t60 = tt;
      if (Math.round(tt * 20) % 4 === 0) accel.push([tt, v * 3.6]);
    }
    const t100 = v >= 100 / 3.6 ? tt + (ev ? 0 : 0.6) : null;
    let vt = 10; for (let i = 0; i < 200; i++) { const need = (b.crr * testMass * G + 0.5 * RHO_AIR * cda * vt * vt) * vt; vt += (wheelKw * 1000 - need) / (testMass * vt + 1) * 2; vt = clamp(vt, 1, 150); }
    const vmaxPower = vt * 3.6, vmax = Math.min(vmaxPower, b.vcap);
    // chassis stress
    const Z = (a ** 4 - (a - 2 * t) ** 4) / (6 * a);   // mm³ per rail
    const rails = 2, arm = b.bike ? A.bikeLoadArm : A.frameLoadArm;
    const bend = (gLoad) => (testMass * gLoad * G * d.wb / arm) * 1000 / (rails * Z);   // MPa
    const cost = (ev ? d.kwh * 130 + d.motorKw * 18 : d.engKw * 30 + 800) + frameKg * m.cost * 6 + b.glider * 9;
    const res = { vmaxPower, mass, testMass, frameKg, ptKg, cda, wheelKJ, whkm, range, lper100, t100, t60, vmax, accel, bend, Z, cost, ev, energyKwh, body: b, matl: m, ssf: b.bike ? null : b.track / (2 * b.cgh), tractionN };
    res.checks = [
      vmax < 110 ? { name: '0–60 km/h', status: t60 == null ? 'fail' : 'ok', detail: t60 == null ? 'Cannot reach 60 km/h.' : `${r(t60, 1)} s (city vehicle, top speed ${r(vmax, 0)} km/h).` }
        : { name: '0–100 km/h', status: t100 == null ? 'fail' : 'ok', detail: t100 == null ? 'Cannot reach 100 km/h.' : `${r(t100, 1)} s.` },
      { name: 'Top speed', status: 'ok', detail: vmaxPower > b.vcap ? `${r(vmax, 0)} km/h, limited by gearing/electronics (power alone would allow ${r(vmaxPower, 0)}).` : `${r(vmax, 0)} km/h, limited by power and drag.` },
      { name: 'Range', status: status(range, b.bike ? 60 : 250, b.bike ? 30 : 120, false), detail: ev ? `${r(range, 0)} km at ${r(whkm, 0)} Wh/km.` : `${r(range, 0)} km at ${r(lper100, 1)} L/100 km.` },
      { name: 'Frame on a 3 g pothole', status: status(bend(3) / m.sy, 0.8, 1.0), detail: `Rail stress ${r(bend(3), 0)} MPa vs ${m.sy} MPa yield (${m.name}).` },
      b.bike ? { name: 'Wheelie limit', status: 'ok', detail: `Launch limited to ${r(tractionN / testMass / G, 2)} g before the front lifts.` }
        : { name: 'Rollover resistance', status: status(res.ssf, 1.15, 1.0, false), detail: `Static stability factor ${r(res.ssf, 2)} (tyres grip ~1.0 g; below that it tips before sliding).` },
      { name: 'Mass', status: 'ok', detail: `${r(mass, 0)} kg kerb (frame ${r(frameKg, 0)} kg, powertrain ${r(ptKg, 0)} kg).` },
    ];
    /* realism: geometry has to fit the body, and figures beyond today's production vehicles are marked as concepts */
    const wbLo = b.bike ? 1.15 : b.wb * 0.8, wbHi = b.bike ? 1.8 : b.wb * 1.2;
    res.checks.push({ name: 'Wheelbase fits the body', status: d.wb < wbLo || d.wb > wbHi ? 'fail' : 'ok', detail: `${r(d.wb, 2)} m (a ${b.name.toLowerCase()} is ${r(wbLo, 2)}–${r(wbHi, 2)} m).` });
    if (!b.bike) res.checks.push({ name: 'Crumple zone fits the nose', status: status(d.crush / b.crush, 1.3, 1.5), detail: `${d.crush} mm (typical ${b.crush} mm for a ${b.name.toLowerCase()}; much longer needs a longer front end).` });
    const lowDrag = d.aero < 0.78, densePack = ev && d.packWhkg > 220;
    res.concept = lowDrag || densePack ? 1 : 0;
    if (res.concept) res.checks.push({ name: 'Beyond production vehicles', status: 'warn', detail: [lowDrag ? `drag area ${r(cda, 2)} m² is below the slipperiest production cars (about 0.78 × a typical ${b.name.toLowerCase()})` : '', densePack ? `${d.packWhkg} Wh/kg is above today's best production packs (about 220 Wh/kg)` : ''].filter(Boolean).join('; ') + '. Concept figures.' });
    return res;
  }

  const VEHICLE_TESTS = [
    { id: 'pothole', name: 'Pothole slam', desc: '3 g vertical hit at full load',
      run(d, R) { const s = R.bend(3), sf = R.matl.sy / s; return { status: status(sf, 1.25, 1.0, false), headline: `Safety factor ${r(sf, 2)}`, detail: `Frame stress ${r(s, 0)} MPa in ${R.matl.name}. ${sf < 1 ? 'The frame bends permanently: bigger rails or thicker walls.' : ''}`, stress: s / R.matl.sy }; } },
    { id: 'fatigue', name: 'Rough-road fatigue', desc: '200,000 km of broken roads (1.5 g cycles)',
      run(d, R) { const s = R.bend(1.5), lim = R.matl.sy * R.matl.fat; return { status: status(s / lim, 0.85, 1.0), headline: `${r(s, 0)} MPa vs ${r(lim, 0)} MPa fatigue limit`, detail: s > lim ? 'Cracks would start at the welds.' : 'Survives with margin.', stress: s / lim }; } },
    { id: 'crash', name: 'Frontal crash 50 km/h', desc: 'Average deceleration through the crumple zone',
      run(d, R) { if (R.body.bike) return { status: 'warn', headline: 'Riders are not protected by structure', detail: 'Two-wheelers rely on gear and airbag vests.' };
        const crush = d.crush / 1000, gAvg = (50 / 3.6) ** 2 / (2 * crush) / G; return { status: status(gAvg, 20, 30), headline: `${r(gAvg, 1)} g average`, detail: `${d.crush} mm crumple zone. ${gAvg > 20 ? 'Lengthen the crumple zone.' : 'Within survivable limits.'}` }; } },
    { id: 'ghat', name: 'Hill climb', desc: '8% grade at 60 km/h (scooters 40 km/h), full load, 15 min',
      run(d, R) { const kmh = d.body === 'scooter' ? 40 : 60, v = kmh / 3.6, need = (R.testMass * G * (0.08 + R.body.crr) + 0.5 * RHO_AIR * R.cda * v * v) * v / 1000; const avail = R.ev ? d.motorKw * 0.55 : d.engKw * 0.8;
        return { status: status(need / avail, 0.85, 1.0), headline: `Needs ${r(need, 1)} kW of ${r(avail, 1)} kW continuous at ${kmh} km/h`, detail: need > avail ? 'Slows down on the climb.' : 'Climbs at speed.', need, avail }; } },
    { id: 'heat', name: 'Summer heat with AC', desc: 'Range with full AC in 46 °C air, or the mission heat',
      run(d, R, env) { const amb = Math.max(46, (env && env.hot) || 0), x = amb - 46;   // each degree above 46 °C adds AC and cooling load
        const k = R.ev ? (R.body.bike ? 0.95 - 0.004 * x : 0.8 - 0.01 * x) : 0.9 - 0.005 * x; return { status: status(R.range * k, R.body.bike ? 50 : 200, R.body.bike ? 25 : 100, false), headline: `Range ${r(R.range * k, 0)} km in ${amb} °C`, detail: R.ev ? 'AC and battery cooling cost energy.' : `AC load raises fuel use about ${r((1 / k - 1) * 100, 0)}%.`, temp: amb }; } },
    { id: 'wind', name: 'Strong headwind', desc: 'Every kilometre into the mission\'s steady wind at cruise speed (the worst case; a round trip loses less)', when: (env) => env.wind > 0,
      run(d, R, env) { const w = env.wind, v = R.body.vr / 3.6, extra = 0.5 * RHO_AIR * R.cda * ((v + w) ** 2 - v * v);   // N = kJ/km of extra drag
        const range = R.ev ? R.range * R.whkm / (R.whkm + extra / 3.6 / 0.88) : R.range * R.wheelKJ / (R.wheelKJ + extra);
        return { status: status(range, R.body.bike ? 50 : 200, R.body.bike ? 25 : 100, false), headline: `Range ${r(range, 0)} km into a ${r(w * 3.6, 0)} km/h ${env.windName || ''} wind`.replace('  ', ' '), range, wind: w,
          detail: `Drag at ${R.body.vr} km/h grows ${r(((v + w) / v) ** 2, 1)}×, cutting range ${r((1 - range / R.range) * 100, 0)}%. ${range < (R.body.bike ? 50 : 200) ? 'Plan a battery swap on windy days, or a bigger battery.' : 'Enough for a full day.'}` }; } },
    { id: 'altitude', name: 'High altitude', desc: 'Thin air at the mission altitude: engines lose power, electric motors do not', when: (env) => env.alt >= 1000,
      run(d, R, env) { const p = Math.pow(1 - 2.25577e-5 * env.alt, 5.25588), T = env.hot != null ? Math.min(env.hot, 35) : 15 - 0.0065 * env.alt, rho = p * 288.15 / (T + 273.15);
        const kmh = d.body === 'scooter' ? 40 : 60, v = kmh / 3.6, need = (R.testMass * G * (0.08 + R.body.crr) + 0.5 * RHO_AIR * rho * R.cda * v * v) * v / 1000;
        if (R.ev) return { status: status(need / (d.motorKw * 0.55), 0.85, 1.0), headline: `At ${env.alt} m: no power loss; climb needs ${r(need, 1)} of ${r(d.motorKw * 0.55, 1)} kW`, detail: 'Motors keep their power in thin air, but air cooling is about ' + r((1 - Math.pow(rho, 0.6)) * 100, 0) + '% weaker.' };
        const keep = rho, avail = d.engKw * 0.8 * keep;   // a non-turbo engine loses power with air density
        return { status: status(need / avail, 0.85, 1.0), headline: `At ${env.alt} m the engine makes ${r(keep * 100, 0)}% power: climb needs ${r(need, 1)} of ${r(avail, 1)} kW`, detail: need > avail ? 'Too weak on hills up here: a bigger or turbocharged engine.' : 'Enough power.', need, avail }; } },
    { id: 'corner', name: 'Emergency swerve', desc: 'Moose test at 70 km/h',
      run(d, R) { if (R.body.bike) return { status: 'ok', headline: 'Lean limited by tyre grip', detail: 'Bikes lean instead of rolling over.' };
        return { status: status(R.ssf, 1.15, 1.0, false), headline: R.ssf < 1 ? 'Tips over before the tyres slide' : 'Slides before it tips', detail: `Stability factor ${r(R.ssf, 2)}. ${R.ssf < 1.15 ? 'Lower the centre of gravity (battery in the floor helps).' : ''}` }; } },
  ];

  /* ================================================================ LAB DEFINITIONS */
  const opts = (o) => Object.entries(o).map(([k, v]) => [k, v.name]);
  const LABS = {
    battery: {
      name: 'Battery Lab', icon: '▮', calc: batteryCalc, tests: BATTERY_TESTS,
      params: [
        { k: 'target', label: 'Vehicle it powers', type: 'select', options: opts(TARGET), group: 'Mission' },
        { k: 'chem', label: 'Cell chemistry', type: 'select', options: opts(CHEM), group: 'Cells' },
        { k: 'format', label: 'Cell format', type: 'select', options: opts(FORMAT), group: 'Cells' },
        { k: 's', label: 'Cells in series', type: 'range', min: 4, max: 280, step: 1, unit: 's', group: 'Pack layout' },
        { k: 'p', label: 'Cells in parallel', type: 'range', min: 1, max: 60, step: 1, unit: 'p', group: 'Pack layout' },
        { k: 'cooling', label: 'Cooling', type: 'select', options: opts(COOL), group: 'Thermal & safety' },
        { k: 'barrier', label: 'Fire barriers between cells', type: 'bool', group: 'Thermal & safety' },
        { k: 'enclosure', label: 'Enclosure', type: 'select', options: opts(ENCL), group: 'Thermal & safety' },
        { k: 'ctp', label: 'Cell-to-pack (structural)', type: 'bool', group: 'Thermal & safety' },
        { k: 'seal', label: 'Enclosure seal (IEC 60529)', type: 'select', options: [['auto', 'Auto (by cooling)'], ['ip54', 'IP54: vented, splash-proof'], ['ip65', 'IP65: dust-tight, water jets'], ['ip67', 'IP67: dust-tight, 1 m under water']], group: 'Thermal & safety' },
        { k: 'chargeC', label: 'Fast-charge rate', type: 'range', min: 0.3, max: 6, step: 0.1, unit: 'C', group: 'Charging' },
      ],
      presets: {
        model3: { name: 'Long-range EV car', d: { target: 'car', chem: 'nca', format: 'c21700', s: 96, p: 46, cooling: 'liquid', barrier: false, enclosure: 'aluminium', ctp: false, chargeC: 1.5 } },
        blade: { name: 'LFP blade pack', d: { target: 'car', chem: 'lfp', format: 'prism', s: 172, p: 1, cooling: 'liquid', barrier: true, enclosure: 'aluminium', ctp: true, chargeC: 1.5 } },
        scooter: { name: 'Scooter pack', d: { target: 'scooter', chem: 'nmc', format: 'c18650', s: 14, p: 16, cooling: 'air', barrier: false, enclosure: 'aluminium', ctp: false, chargeC: 1 } },
        bus: { name: 'Sodium-ion bus', d: { target: 'bus', chem: 'na', format: 'prism', s: 200, p: 4, cooling: 'liquid', barrier: true, enclosure: 'steel', ctp: false, chargeC: 1.5 } },
        first48: { name: 'First build: 48 V e-bike', d: { target: 'ebike', chem: 'nmc', format: 'c21700', s: 13, p: 4, cooling: 'air', barrier: true, enclosure: 'aluminium', ctp: false, chargeC: 0.2, seal: 'ip65' } },
        dubai: { name: 'Dubai delivery pack', d: { target: 'scooter', chem: 'lfp', format: 'c21700', s: 20, p: 20, cooling: 'air', barrier: true, enclosure: 'aluminium', ctp: false, chargeC: 1 } },
        hyper: { name: 'Solid-state hypercar', d: { target: 'car', chem: 'ssb', format: 'pouch', s: 220, p: 2, cooling: 'immersion', barrier: true, enclosure: 'composite', ctp: true, chargeC: 3 } },
      },
      metrics: [['kwh', 'Energy', 'kWh', 1], ['range', 'Range', 'km', 0], ['vnom', 'Voltage', 'V', 0], ['peakKw', 'Peak power', 'kW', 0], ['packKg', 'Pack mass', 'kg', 0], ['whkg', 'Pack density', 'Wh/kg', 0], ['volL', 'Volume', 'L', 0], ['chargeMin', 'Fast charge 10–80%', 'min', 0], ['cycles', 'Cycle life', 'cycles', 0], ['lifeKm', 'Lifetime distance', 'km', 0], ['cost', 'Cost', 'USD', 0]],
      hero: ['kwh', 'kWh'],
      objectives: { range: 1, kwh: 1, peakKw: 1, packKg: -1, cost: -1, chargeMin: -1, cycles: 1, whkg: 1 },
    },
    engine: {
      name: 'Engine Lab', icon: '⚙', calc: engineCalc, tests: ENGINE_TESTS,
      params: [
        { k: 'type', label: 'Power unit', type: 'select', options: [['ice', 'Combustion engine'], ['motor', 'Electric motor']], group: 'Type' },
        { k: 'cyl', label: 'Cylinders', type: 'range', min: 1, max: 16, step: 1, group: 'Combustion: geometry', when: 'ice' },
        { k: 'layout', label: 'Layout', type: 'select', options: [['inline', 'Inline'], ['v', 'V'], ['boxer', 'Boxer (flat)']], group: 'Combustion: geometry', when: 'ice' },
        { k: 'bore', label: 'Bore', type: 'range', min: 40, max: 140, step: 1, unit: 'mm', group: 'Combustion: geometry', when: 'ice' },
        { k: 'stroke', label: 'Stroke', type: 'range', min: 40, max: 160, step: 1, unit: 'mm', group: 'Combustion: geometry', when: 'ice' },
        { k: 'cr', label: 'Compression ratio', type: 'range', min: 7, max: 25, step: 0.1, unit: ':1', group: 'Combustion: breathing', when: 'ice' },
        { k: 'valves', label: 'Valves per cylinder', type: 'select', options: [[2, '2 valves'], [4, '4 valves']], group: 'Combustion: breathing', when: 'ice' },
        { k: 'aspiration', label: 'Aspiration', type: 'select', options: [['na', 'Naturally aspirated'], ['turbo', 'Turbocharged'], ['twin', 'Twin-turbo']], group: 'Combustion: breathing', when: 'ice' },
        { k: 'boost', label: 'Boost', type: 'range', min: 0.2, max: 3, step: 0.1, unit: 'bar', group: 'Combustion: breathing', when: 'ice' },
        { k: 'redline', label: 'Redline', type: 'range', min: 2500, max: 15000, step: 100, unit: 'rpm', group: 'Combustion: breathing', when: 'ice' },
        { k: 'fuel', label: 'Fuel', type: 'select', options: opts(FUEL), group: 'Combustion: materials', when: 'ice' },
        { k: 'block', label: 'Block material', type: 'select', options: opts(BLOCK), group: 'Combustion: materials', when: 'ice' },
        { k: 'mtype', label: 'Motor type', type: 'select', options: opts(MOTOR), group: 'Motor', when: 'motor' },
        { k: 'od', label: 'Stator diameter', type: 'range', min: 80, max: 450, step: 5, unit: 'mm', group: 'Motor', when: 'motor' },
        { k: 'stack', label: 'Stack length', type: 'range', min: 30, max: 300, step: 5, unit: 'mm', group: 'Motor', when: 'motor' },
        { k: 'maxRpm', label: 'Max speed', type: 'range', min: 3000, max: 30000, step: 500, unit: 'rpm', group: 'Motor', when: 'motor' },
        { k: 'magnet', label: 'Magnets', type: 'select', options: opts(MAG), group: 'Motor', when: 'motor' },
        { k: 'mcool', label: 'Cooling', type: 'select', options: opts(COOLM), group: 'Motor', when: 'motor' },
        { k: 'sleeve', label: 'Carbon rotor sleeve', type: 'bool', group: 'Motor', when: 'motor' },
        { k: 'bus', label: 'Battery voltage', type: 'range', min: 48, max: 900, step: 4, unit: 'V', group: 'Motor', when: 'motor' },
      ],
      presets: {
        k20: { name: 'High-rev 2.0 NA', d: { type: 'ice', cyl: 4, layout: 'inline', bore: 86, stroke: 86, cr: 11.5, valves: 4, aspiration: 'na', boost: 1, redline: 8000, fuel: 'petrol', block: 'aluminium' } },
        turbo: { name: '2.0 turbo petrol', d: { type: 'ice', cyl: 4, layout: 'inline', bore: 82.5, stroke: 92.8, cr: 9.6, valves: 4, aspiration: 'turbo', boost: 1, redline: 6500, fuel: 'petrol', block: 'iron' } },
        diesel: { name: '2.2 turbo diesel', d: { type: 'ice', cyl: 4, layout: 'inline', bore: 85, stroke: 96, cr: 16.5, valves: 4, aspiration: 'turbo', boost: 1.8, redline: 4500, fuel: 'diesel', block: 'cgi' } },
        v12: { name: 'Hydrogen V12', d: { type: 'ice', cyl: 12, layout: 'v', bore: 94, stroke: 78, cr: 12, valves: 4, aspiration: 'na', boost: 1, redline: 9000, fuel: 'h2', block: 'aluminium' } },
        single: { name: '350 cc single', d: { type: 'ice', cyl: 1, layout: 'inline', bore: 72, stroke: 85.8, cr: 9.5, valves: 2, aspiration: 'na', boost: 1, redline: 6100, fuel: 'petrol', block: 'aluminium' } },
        ev: { name: 'EV drive motor', d: { type: 'motor', mtype: 'pmsm', od: 225, stack: 170, maxRpm: 18000, magnet: 'n48sh', mcool: 'oil', sleeve: true, bus: 400 } },
        axial: { name: 'Axial-flux hypercar', d: { type: 'motor', mtype: 'axial', od: 350, stack: 90, maxRpm: 10000, magnet: 'n48sh', mcool: 'oil', sleeve: true, bus: 800 } },
        hub: { name: 'Scooter motor', d: { type: 'motor', mtype: 'pmsm', od: 200, stack: 40, maxRpm: 7000, magnet: 'n42', mcool: 'air', sleeve: false, bus: 60 } },
      },
      metrics: null,
      hero: ['peakKw', 'kW'],
      objectives: { peakKw: 1, peakTq: 1, mass: -1, kwkg: 1, eta: 1, cost: -1 },
    },
    vehicle: {
      name: 'Vehicle Lab', icon: '◢', calc: vehicleCalc, tests: VEHICLE_TESTS,
      params: [
        { k: 'body', label: 'Body', type: 'select', options: opts(BODY), group: 'Concept' },
        { k: 'pt', label: 'Powertrain', type: 'select', options: [['ev', 'Electric'], ['ice', 'Combustion']], group: 'Concept' },
        { k: 'drive', label: 'Driven wheels', type: 'select', options: [['front', 'Front'], ['rear', 'Rear'], ['awd', 'All-wheel']], group: 'Concept' },
        { k: 'kwh', label: 'Battery', type: 'range', min: 1, max: 200, step: 0.5, unit: 'kWh', group: 'Electric', when: 'ev' },
        { k: 'packWhkg', label: 'Pack density', type: 'range', min: 80, max: 300, step: 5, unit: 'Wh/kg', group: 'Electric', when: 'ev' },
        { k: 'motorKw', label: 'Motor power', type: 'range', min: 2, max: 1500, step: 1, unit: 'kW', group: 'Electric', when: 'ev' },
        { k: 'engKw', label: 'Engine power', type: 'range', min: 5, max: 900, step: 1, unit: 'kW', group: 'Combustion', when: 'ice' },
        { k: 'tank', label: 'Fuel tank', type: 'range', min: 5, max: 120, step: 1, unit: 'L', group: 'Combustion', when: 'ice' },
        { k: 'mat', label: 'Frame material', type: 'select', options: opts(MAT), group: 'Chassis' },
        { k: 'rail', label: 'Frame rail size', type: 'range', min: 20, max: 160, step: 1, unit: 'mm', group: 'Chassis' },
        { k: 'wall', label: 'Rail wall thickness', type: 'range', min: 0.8, max: 8, step: 0.1, unit: 'mm', group: 'Chassis' },
        { k: 'wb', label: 'Wheelbase', type: 'range', min: 1.1, max: 3.8, step: 0.01, unit: 'm', group: 'Chassis' },
        { k: 'crush', label: 'Crumple zone', type: 'range', min: 200, max: 1100, step: 10, unit: 'mm', group: 'Safety' },
        { k: 'aero', label: 'Aero drag factor', type: 'range', min: 0.6, max: 1.4, step: 0.01, unit: '×', group: 'Safety' },
      ],
      presets: {
        evsedan: { name: 'EV sedan', d: { body: 'sedan', pt: 'ev', drive: 'awd', kwh: 75, packWhkg: 160, motorKw: 324, engKw: 150, tank: 50, mat: 'hss', rail: 120, wall: 4, wb: 2.88, crush: 700, aero: 0.95 } },
        scooter: { name: 'City e-scooter', d: { body: 'scooter', pt: 'ev', drive: 'rear', kwh: 3, packWhkg: 140, motorKw: 6, engKw: 10, tank: 6, mat: 'al', rail: 40, wall: 2.5, wb: 1.3, crush: 300, aero: 1 } },
        dubai: { name: 'Dubai delivery scooter', d: { body: 'scooter', pt: 'ev', drive: 'rear', kwh: 4.6, packWhkg: 115, motorKw: 6, engKw: 6, tank: 6, mat: 'al', rail: 40, wall: 2.5, wb: 1.3, crush: 300, aero: 1 } },
        bullet: { name: '350 cc motorbike', d: { body: 'bike', pt: 'ice', drive: 'rear', kwh: 4, packWhkg: 140, motorKw: 15, engKw: 15, tank: 13, mat: 'mild', rail: 38, wall: 2.5, wb: 1.39, crush: 300, aero: 1 } },
        hatch: { name: 'Petrol hatchback', d: { body: 'hatch', pt: 'ice', drive: 'front', kwh: 30, packWhkg: 150, motorKw: 60, engKw: 66, tank: 37, mat: 'hss', rail: 95, wall: 3, wb: 2.45, crush: 550, aero: 1 } },
        hyper: { name: 'Electric hypercar', d: { body: 'super', pt: 'ev', drive: 'awd', kwh: 120, packWhkg: 210, motorKw: 1400, engKw: 500, tank: 60, mat: 'cf', rail: 110, wall: 5, wb: 2.75, crush: 650, aero: 0.85 } },
        truck: { name: 'Electric pickup', d: { body: 'truck', pt: 'ev', drive: 'awd', kwh: 130, packWhkg: 150, motorKw: 430, engKw: 300, tank: 90, mat: 'hss', rail: 150, wall: 5, wb: 3.7, crush: 800, aero: 1 } },
      },
      metrics: null,
      hero: ['t100', 's 0–100'],
      objectives: { range: 1, t100: -1, vmax: 1, mass: -1, cost: -1, whkm: -1 },
    },
  };
  LABS.engine.metricsFor = (d) => d.type === 'motor'
    ? [['peakKw', 'Peak power', 'kW', 0], ['contKw', 'Continuous', 'kW', 0], ['peakTq', 'Peak torque', 'Nm', 0], ['baseRpm', 'Base speed', 'rpm', 0], ['mass', 'Mass', 'kg', 1], ['kwkg', 'Power density', 'kW/kg', 1], ['eff', 'Peak efficiency', '', 3], ['tip', 'Rotor tip speed', 'm/s', 0], ['amps', 'Peak current', 'A', 0], ['cost', 'Cost', 'USD', 0]]
    : [['peakKw', 'Peak power', 'kW', 0], ['peakRpm', 'at', 'rpm', 0], ['peakTq', 'Peak torque', 'Nm', 0], ['tqRpm', 'at', 'rpm', 0], ['L', 'Displacement', 'L', 2], ['bmep', 'BMEP', 'bar', 1], ['eta', 'Peak efficiency', '', 3], ['bsfc', 'BSFC', 'g/kWh', 0], ['mass', 'Mass', 'kg', 0], ['kwkg', 'Power density', 'kW/kg', 2], ['cm', 'Piston speed', 'm/s', 1], ['cost', 'Cost', 'USD', 0]];
  LABS.vehicle.metricsFor = (d) => [['t100', '0–100 km/h', 's', 1], ['t60', '0–60 km/h', 's', 1], ['vmax', 'Top speed', 'km/h', 0], ['range', 'Range', 'km', 0], d.pt === 'ev' ? ['whkm', 'Consumption', 'Wh/km', 0] : ['lper100', 'Fuel use', 'L/100 km', 1], ['mass', 'Kerb mass', 'kg', 0], ['frameKg', 'Frame mass', 'kg', 1], ['cda', 'Drag area CdA', 'm²', 2], ['cost', 'Build cost', 'USD', 0]];
  LABS.battery.metricsFor = () => LABS.battery.metrics;

  /* ---- evaluate: calc + score ---- */
  function evaluate(lab, d) {
    const L = LABS[lab], R = L.calc(d);
    const worst = R.checks.reduce((a, c) => c.status === 'fail' ? 'fail' : a === 'fail' ? a : c.status === 'warn' ? 'warn' : a, 'ok');
    return Object.assign(R, { verdict: worst });
  }
  /* env (optional): mission conditions, e.g. { hot: 50 } for a 50 °C summer; tests that depend on heat use the hotter of their own case and env.hot. */
  function runTests(lab, d, R, env) { env = env || {}; return LABS[lab].tests.filter(t => !t.when || t.when(env)).map(t => Object.assign({ id: t.id, name: t.name, desc: t.desc }, t.run(d, R, env || {}))); }

  /* ---- combination explorer: random sweep + Pareto front ---- */
  function rng(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
  function sample(lab, base, rand, lockType, keep) {
    const d = Object.assign({}, base);
    for (const p of LABS[lab].params) {
      if (p.k === 'type' && lockType) continue;
      if (p.fixed || (keep && keep.includes(p.k)) || p.k === 'body' || p.k === 'target' || p.k === 'pt') continue;   // keep the mission fixed
      if (p.type === 'select') d[p.k] = p.options[Math.floor(rand() * p.options.length)][0];
      else if (p.type === 'bool') d[p.k] = rand() < 0.5;
      else {
        const b0 = base[p.k];   // 70%: search near the current design, 30%: anywhere in range
        const v = (b0 != null && rand() < 0.7) ? clamp(b0 * (0.4 + 1.2 * rand()), p.min, p.max) : p.min + (p.max - p.min) * rand();
        d[p.k] = +(Math.round(v / p.step) * p.step).toFixed(3);
      }
    }
    if (lab === 'engine' && d.type === 'ice' && d.aspiration === 'na') d.boost = base.boost;
    return d;
  }
  function explore(lab, base, n, xKey, yKey, opt = {}) {
    const rand = rng(opt.seed || 12345), L = LABS[lab], out = [];
    for (let i = 0; i < n; i++) {
      const d = sample(lab, base, rand, true, opt.keep);
      let R; try { R = evaluate(lab, d); } catch (e) { continue; }
      const x = R[xKey], y = R[yKey];
      if (x == null || y == null || !isFinite(x) || !isFinite(y)) continue;
      let ok = R.verdict !== 'fail';
      if (opt.constraints) for (const c of opt.constraints) { const v = R[c.key]; if (v == null || !(c.op === '<' ? v < c.value : c.op === '>' ? v > c.value : c.op === '<=' ? v <= c.value : v >= c.value)) ok = false; }
      out.push({ d, x, y, verdict: R.verdict, ok });
    }
    const dx = L.objectives[xKey] || 1, dy = L.objectives[yKey] || 1;
    const good = out.filter(p => p.ok).sort((a, b) => dx * (b.x - a.x));
    let best = -Infinity; const front = [];
    for (const p of good) if (dy * p.y > best) { best = dy * p.y; front.push(p); }
    front.forEach(p => p.pareto = true);
    return { points: out, front, passing: good.length };
  }
  function optimize(lab, base, objective, constraints, n = 3000, seed = 7, keep) {   // keep: parameter keys the search must not change
    const dir = LABS[lab].objectives[objective] || 1;
    const ex = explore(lab, base, n, objective, objective, { constraints, seed, keep });
    const ok = ex.points.filter(p => p.ok).sort((a, b) => dir * (b.x - a.x));
    return { best: ok[0] || null, tried: ex.points.length, passing: ok.length };
  }

  /* ---- where each table's numbers come from. conf: datasheet (one named product), typical (the usual range
     across products, from manufacturer data and textbooks), estimate (engineering judgement, check before building) */
  const SOURCES = {
    CHEM: { conf: 'typical', basis: 'Cell-level values from manufacturer datasheets: NMC 811 like LG INR21700-M50, NCA like Panasonic NCR18650B, LFP prismatic cells, Toshiba SCiB for LTO, first-generation sodium-ion. Costs follow 2024 industry cell-price surveys. Thermal-runaway onsets are typical accelerating-rate calorimetry results. Solid-state numbers are projections, not products.' },
    FORMAT: { conf: 'typical', basis: 'Cell masses and volumes of common 18650, 21700 and 4680 cells; pouch and blade sizes are representative.' },
    COOL: { conf: 'typical', basis: 'Heat transfer coefficients from textbook ranges (forced air 10–50, cold plate 100–300, immersion 200–1000 W/m²K). The air value is checked with OpenFOAM in the verify workflow.' },
    ENCL: { conf: 'estimate', basis: 'Enclosure mass as a share of cell mass, from published pack teardowns; approximate.' },
    TARGET: { conf: 'typical', basis: 'Energy per km from published vehicle and fleet figures (scooter 30–40 Wh/km, car about 150, city bus about 1.1 kWh/km).' },
    FUEL: { conf: 'typical', basis: 'Lower heating values and densities from fuel property tables; achievable BMEP and knock limits from engine textbooks.' },
    BLOCK: { conf: 'estimate', basis: 'Peak cylinder pressure limits and block masses by material, from engine design references; approximate.' },
    COOLM: { conf: 'estimate', basis: 'Motor cooling: allowed shear stress and continuous share from published EV motor reviews; approximate.' },
    MAG: { conf: 'typical', basis: 'Magnet grades: maximum working temperatures from NdFeB grade tables (N42 80 °C, N52 60 °C, SH grades 150 °C).' },
    MOTOR: { conf: 'typical', basis: 'Relative torque, mass and efficiency of radial, axial-flux and induction machines from published reviews. Reference: an EV drive motor near 226 kW, 400 Nm, 49 kg.' },
    BODY: { conf: 'typical', basis: 'Drag area, rolling resistance and wheelbase of typical vehicles in each class.' },
    MAT: { conf: 'typical', basis: 'Yield strengths and densities from material data (S275-type mild steel, 6061-T6 aluminium, Ti-6Al-4V); carbon fibre is a design allowable, not a peak value.' },
    CLIMATES: { conf: 'typical', basis: 'Climate library: design hot-day and cold-morning air temperatures near each place\'s recorded extremes, altitude, and whether it sees sandstorms, monsoon flooding, salt air or strong seasonal wind (weather-service records and geography).' },
    SHAMAL: { conf: 'typical', basis: 'Shamal: the north-westerly Gulf wind that carries sand and dust, often for 3–5 days. News and weather-service reports give sustained 30–65 km/h with gusts to about 60–70 km/h; VEDA uses 13 m/s (47 km/h) steady and 17 m/s (61 km/h) gusts.' },
    DUST: { conf: 'estimate', basis: 'A dust-clogged air filter passing half its airflow is an engineering estimate; measure the real filter\'s pressure drop before building.' },
    PRICES: { conf: 'typical', basis: 'Fleet energy prices by region, each with its date and source (Dubai: DEWA and UAE fuel committee; Delhi: DERC EV tariff and published petrol price). They change often: edit them.' },
  };

  /* ---- climate library: one table for the climate picker, typed commands and the design agent ----
     hot  = design hot-day air °C, near recorded summer highs      cold = design cold-morning air °C
     alt  = altitude in m      sand = dust and sandstorms      wind / gust = steady and gust wind in m/s (windName says which)
     rain = monsoon or flood-level rain      salt = coastal salt air      humid = hot and humid most of the year
     Typical values from national weather-service records and well-known geography (SOURCES.CLIMATES); a typed temperature always wins. */
  const SHAMAL = { sand: true, wind: 13, gust: 17, windName: 'Shamal' };
  const PLACES = {
    dubai: Object.assign({ where: 'Dubai', hot: 50, cold: 10, alt: 5, salt: true, humid: true }, SHAMAL),
    'abu dhabi': Object.assign({ where: 'Abu Dhabi', hot: 50, cold: 10, alt: 5, salt: true, humid: true }, SHAMAL),
    doha: Object.assign({ where: 'Doha', hot: 50, cold: 10, alt: 10, salt: true, humid: true }, SHAMAL),
    kuwait: Object.assign({ where: 'Kuwait', hot: 52, cold: 5, alt: 10, salt: true }, SHAMAL),
    riyadh: Object.assign({ where: 'Riyadh', hot: 50, cold: 5, alt: 610 }, SHAMAL),
    muscat: { where: 'Muscat', hot: 49, cold: 15, alt: 10, salt: true, humid: true },
    cairo: { where: 'Cairo', hot: 46, cold: 6, alt: 75, sand: true },
    phoenix: { where: 'Phoenix', hot: 48, cold: 0, alt: 340, sand: true },
    delhi: { where: 'Delhi', hot: 48, cold: 2, alt: 215, sand: true, rain: true },
    jaisalmer: { where: 'Jaisalmer', hot: 50, cold: 0, alt: 225, sand: true },
    mumbai: { where: 'Mumbai', hot: 38, cold: 15, alt: 10, rain: true, salt: true, humid: true },
    chennai: { where: 'Chennai', hot: 44, cold: 18, alt: 10, rain: true, salt: true, humid: true },
    kolkata: { where: 'Kolkata', hot: 42, cold: 10, alt: 10, rain: true, humid: true },
    bengaluru: { where: 'Bengaluru', hot: 38, cold: 12, alt: 920 },
    leh: { where: 'Leh', hot: 32, cold: -25, alt: 3500 },
    singapore: { where: 'Singapore', hot: 35, cold: 22, alt: 15, rain: true, salt: true, humid: true },
    lagos: { where: 'Lagos', hot: 38, cold: 20, alt: 40, rain: true, salt: true, humid: true },
    nairobi: { where: 'Nairobi', hot: 32, cold: 8, alt: 1795 },
    'la paz': { where: 'La Paz', hot: 25, cold: -5, alt: 3640 },
    denver: { where: 'Denver', hot: 38, cold: -20, alt: 1610 },
    london: { where: 'London', hot: 35, cold: -5, alt: 20, rain: true },
    oslo: { where: 'Oslo', hot: 30, cold: -20, alt: 20 },
    toronto: { where: 'Toronto', hot: 35, cold: -25, alt: 80 },
    moscow: { where: 'Moscow', hot: 35, cold: -30, alt: 150 },
  };
  /* other words for the same places */
  const ALIASES = { uae: 'dubai', sharjah: 'dubai', gulf: 'dubai', qatar: 'doha', saudi: 'riyadh', oman: 'muscat', rajasthan: 'jaisalmer', ladakh: 'leh', himalaya: 'leh', himalayan: 'leh',
    'new delhi': 'delhi', bangalore: 'bengaluru', bombay: 'mumbai', madras: 'chennai', calcutta: 'kolkata', norway: 'oslo', arizona: 'phoenix', egypt: 'cairo' };
  const CLIMATES = Object.assign({}, PLACES, Object.fromEntries(Object.entries(ALIASES).map(([a, k]) => [a, PLACES[k]])), { desert: { where: 'the desert', hot: 50, cold: 0, sand: true } });
  const place = (k) => Object.assign({ key: k }, PLACES[k] || CLIMATES[k] || {});
  /* what a mission climate adds, in words: "50 °C, sandstorm, 47 km/h Shamal wind, salt air" */
  const envText = (env) => [env.hot ? `${env.hot} °C` : '', env.cold != null && env.cold < 0 ? `${env.cold} °C nights` : '', env.alt >= 1000 ? `${env.alt} m altitude` : '', env.sand ? 'sandstorm' : '',
    env.wind ? `${r(env.wind * 3.6, 0)} km/h ${env.windName ? env.windName + ' ' : ''}wind` : '', env.rain ? 'monsoon flooding' : '', env.salt ? 'salt air' : '', env.humid ? 'humidity' : ''].filter(Boolean).join(', ');
  const CLIMATE_SOURCE = 'Design temperatures near recorded highs and lows, altitude, sand, wind and rain from weather-service records (typical, not measured for this design).';
  const PLACE_RX = new RegExp('\\b(' + Object.keys(CLIMATES).sort((a, b) => b.length - a.length).join('|') + ')\\b');
  /* "stress test in Mumbai" → { where: 'Mumbai', hot: 38, rain: true, ... }; "at 47 °C" → { hot: 47 }; nothing → {} */
  function climateOf(text) {
    const s = String(text || '').toLowerCase(), out = {}; let m;
    if ((m = s.match(PLACE_RX))) Object.assign(out, CLIMATES[m[1]]);
    if ((m = s.match(/(\d{2})\s*(?:°|º|deg(?:rees?)?)\s*c?\b/) || s.match(/\b(\d{2})\s*c\b/))) { const T = +m[1]; if (T >= 30 && T <= 70) out.hot = T; }
    return out;
  }

  /* energy prices for the fleet panel, by region (SOURCES.PRICES); the user edits them */
  const PRICES = {
    dubai: { where: 'Dubai', cur: 'AED', kwh: 0.29, fuel: 3.16, asOf: '2026-12', src: 'DEWA commercial slab 0.23 AED/kWh plus about 0.06 fuel surcharge (2026), before VAT; UAE Special 95 for December 2026.' },
    delhi: { where: 'Delhi', cur: 'INR', kwh: 4.5, fuel: 102.12, asOf: '2026-11', src: 'Delhi EV charging energy charge about ₹4–4.5/kWh (DERC EV tariff, last confirmed for 2019-20: check the current order); petrol ₹102.12/L (November 2026).' },
  };
  /* Delivery fleet: an electric vehicle design against the same vehicle with a petrol engine of the same power.
     inp: { riders, kmDay, days, kwh (price per kWh), fuel (price per litre), cur }; env (optional): its wind gives a windy-day range. */
  function fleet(d, inp, env) {
    if (!d || d.pt !== 'ev') return { ok: false, why: 'Fleet costs compare an electric design with its petrol twin: switch the powertrain to electric.' };
    const p = Object.assign({ riders: 100, kmDay: 150, days: 312 }, PRICES.dubai, inp || {});
    const ev = vehicleCalc(d), ice = vehicleCalc(Object.assign({}, d, { pt: 'ice', engKw: d.motorKw }));
    const kwhDay = p.kmDay * ev.whkm / 1000 / A.chargerEff, litresDay = p.kmDay * ice.lper100 / 100;
    const evDay = kwhDay * p.kwh, iceDay = litresDay * p.fuel, n = p.riders * p.days;
    const windy = env && env.wind ? VEHICLE_TESTS.find(t => t.id === 'wind').run(d, ev, env) : null;
    return { ok: true, inp: p, whkm: ev.whkm, lper100: ice.lper100, range: ev.range, windRange: windy ? windy.range : null, windName: env && env.windName,
      kwhDay, litresDay, evDay, iceDay, evYear: evDay * n, iceYear: iceDay * n, saveYear: (iceDay - evDay) * n,
      fullsDay: p.kmDay / ev.range, fullsWindy: windy ? p.kmDay / windy.range : null, mwhYear: kwhDay * n / 1000, litresYear: litresDay * n };
  }

  const LAB_TABLES = { battery: ['CHEM', 'FORMAT', 'COOL', 'ENCL', 'TARGET', 'CLIMATES', 'DUST'], engine: ['FUEL', 'BLOCK', 'COOLM', 'MAG', 'MOTOR'], vehicle: ['BODY', 'MAT', 'CLIMATES', 'SHAMAL', 'PRICES'], drone: ['CELLS', 'ARM', 'POLAR', 'DUCT', 'SHAMAL'] };
  /* what a lab's numbers rest on: { assumptions: [{label, value, unit, why}], sources: [{table, conf, basis}] } */
  function basis(lab) {
    return {
      assumptions: (ASSUMPTIONS[lab] || []).map(([label, value, unit, why]) => ({ label, value, unit, why })),
      sources: (LAB_TABLES[lab] || []).filter(t => SOURCES[t]).map(t => Object.assign({ table: t }, SOURCES[t])),
    };
  }
  function basisText(lab) {
    const b = basis(lab);
    if (!b.assumptions.length && !b.sources.length) return 'No assumptions are listed for this lab yet.';
    return (b.assumptions.length ? 'Assumptions: ' + b.assumptions.map(a => `${a.label} ${a.value}${a.unit ? ' ' + a.unit : ''} (${a.why.replace(/\.$/, '')})`).join('; ') + '. ' : '')
      + 'Where the numbers come from: ' + b.sources.map(s => `${s.basis} [${s.conf}]`).join(' ');
  }

  const Forge = { LABS, evaluate, calibrationFor, CELL_CP, ASSUMPTIONS, SOURCES, basis, basisText, runTests, explore, optimize, CLIMATES, PLACES, place, CLIMATE_SOURCE, climateOf, PRICES, envText, fleet, A, SEAL, sealOf, CHEM, FORMAT, COOL, FUEL, MOTOR, MAG, BODY, MAT, round: r };
  if (typeof module !== 'undefined' && module.exports) module.exports = Forge; else root.Forge = Forge;
})(typeof window !== 'undefined' ? window : globalThis);
