/* VEDA Design: real parts (Phase 4). Pure functions, no DOM.
   Maps a concept design from any lab to real, buyable parts from web/parts/parts.json:
   cells, BMS, fuses, wire, connectors and chargers for packs; hub and mid-drive motors with controllers;
   drone motors, props, ESCs, packs and arm tubes; frame tubes for vehicles.
   pick(lab, d, R, lib) returns the parts list with prices (USD and INR), fit checks against the design,
   and `snap`: the parameter changes that make the concept use exactly those parts ("Use these parts").
   Prices are approximate; every item carries its source and confidence ('datasheet', 'typical', 'estimate').
   Works in node (module.exports) and the browser (window.VEDA.Parts). */
(function (root) {
  'use strict';
  const r = (x, d = 1) => { const p = 10 ** d; return Math.round(x * p) / p; };
  const WORST = { ok: 0, warn: 1, fail: 2 };
  const worst = (list) => list.reduce((a, s) => (WORST[s] > WORST[a] ? s : a), 'ok');
  const fill = (pn, o) => pn.replace(/\{(\w)\}/g, (_, k) => (o[k] == null ? '' : o[k]));
  const smallestAtLeast = (opts, need) => { const s = opts.filter(x => x >= need).sort((a, b) => a - b); return s.length ? s[0] : null; };
  const CYL = { c18650: 18650, c21700: 21700, c26650: 26650, c32700: 32700, c4680: 4680 };
  const LIION = ['nmc', 'nca'];
  const fmtName = (f) => CYL[f] ? String(CYL[f]) : f === 'prism' ? 'prismatic' : f === 'pouch' ? 'pouch' : f;

  function index(lib) {
    if (!lib || !Array.isArray(lib.parts)) throw new Error('parts library is missing or malformed');
    const by = {};
    for (const p of lib.parts) (by[p.cat] = by[p.cat] || []).push(p);
    if (!(lib.fx && lib.fx.inrPerUsd > 0)) throw new Error('parts library has no fx.inrPerUsd exchange rate');
    return { lib, by, fx: lib.fx.inrPerUsd };
  }

  /* one bill-of-materials line */
  function item(role, p, qty, unitUsd, o = {}) {
    return {
      role, id: p ? p.id : null, mfr: p ? p.mfr : (o.mfr || 'Custom'), pn: o.pn || (p ? p.pn : '—'), name: o.name || (p ? p.name : role),
      qty: r(qty, 2), unit: o.unit || 'pcs', unitUsd: r(unitUsd, 2), totalUsd: r(qty * unitUsd, 2),
      conf: p ? p.conf : 'estimate', source: o.source || (p ? p.source : 'VEDA estimate'), spec: o.spec || '', fit: o.fit || 'ok', why: o.why || '',
    };
  }
  const missing = (role, why) => ({ role, id: null, mfr: '—', pn: 'not in library', name: role, qty: 0, unit: 'pcs', unitUsd: 0, totalUsd: 0, conf: 'estimate', source: '', spec: '', fit: 'fail', why });

  /* ---------------------------------------------------------------- electrical helpers */
  function bmsFor(ix, chem, s, amps) {
    let best = null;
    for (const b of ix.by.bms || []) {
      if (s < b.sMin || s > b.sMax || !b.chems.includes(chem)) continue;
      const a = smallestAtLeast(b.ampOptions, amps); if (a == null) continue;
      const usd = b.usdBase + b.usdPerA * a + b.usdPerS * s;
      if (!best || usd < best.usd) best = { p: b, a, usd };
    }
    return best;
  }
  function fuseFor(ix, vfull, amps) {
    let best = null;
    for (const f of ix.by.fuse || []) {
      if (f.vMax < vfull) continue;
      const a = smallestAtLeast(f.ampOptions, amps * 1.25); if (a == null) continue;
      if (!best || f.usd < best.p.usd) best = { p: f, a };
    }
    return best;
  }
  const wireFor = (ix, amps) => (ix.by.wire || []).filter(w => w.amps >= amps).sort((a, b) => a.amps - b.amps)[0] || null;
  const connFor = (ix, amps, vfull) => (ix.by.connector || []).filter(c => c.amps >= amps && c.vMax >= vfull).sort((a, b) => a.usd - b.usd)[0] || null;
  function chargerFor(ix, vfull, ah) {
    const c = (ix.by.charger || []).find(x => x.vMax >= vfull); if (!c) return null;
    const want = Math.max(2, Math.min(0.2 * ah, 10));            // about 0.2C: gentle on the cells, about 5 hours to full
    const a = c.ampOptions.filter(x => x <= want).pop() || c.ampOptions[0];
    return { p: c, a, usd: c.usdBase + c.usdPerW * vfull * a };
  }
  function stripFor(ix, format, amps) {
    let best = null;
    for (const s of ix.by.strip || []) {
      if (!s.forFormats.includes(format)) continue;
      const layers = Math.ceil(amps / s.amps); if (layers > 4) continue;
      const score = layers * s.usdPerM;
      if (!best || score < best.score) best = { p: s, layers, score };
    }
    return best;
  }

  /* ---------------------------------------------------------------- cells and packs */
  /* Best real cell for a pack: meets the current with the energy-matched parallel count, or raises it. */
  function cellOptions(ix, spec) {
    const group = LIION.includes(spec.chem) ? LIION : [spec.chem];
    const out = [];
    for (const c of ix.by.cell || []) {
      if (!group.includes(c.chem)) continue;
      // keep the design's own counts when the real cell lands within 10% of its voltage and capacity (stable snapping)
      const s = spec.sNow && Math.abs(spec.sNow * c.v / spec.vnom - 1) <= 0.1 ? spec.sNow : Math.max(1, Math.round(spec.vnom / c.v));
      const pEnergy = spec.pNow && Math.abs(spec.pNow * c.ah / spec.ah - 1) <= 0.1 ? spec.pNow : Math.max(1, Math.round(spec.ah / c.ah));
      const I = spec.needKw * 1000 / (s * c.v);
      const pCurrent = Math.ceil(I / c.peakA);   // peak power is a burst (acceleration, climb): it must stay inside the burst rating
      const p = Math.max(pEnergy, pCurrent);
      const n = s * p, cellsUsd = n * c.usd;
      const sameFmt = c.format === spec.format, sameChem = c.chem === spec.chem;
      const score = cellsUsd * (sameFmt ? 1 : 1.15) * (sameChem ? 1 : 1.05);
      out.push({ c, s, p, pEnergy, pCurrent, n, I, perCell: I / p, kwh: n * c.v * c.ah / 1000, kg: n * c.g / 1000, cellsUsd, sameFmt, sameChem, score, vfull: s * c.vmax, vnom: s * c.v, ah: p * c.ah });
    }
    const fmtAvail = out.some(o => o.sameFmt);
    for (const o of out) o.fmtAvail = fmtAvail;
    return out.sort((a, b) => a.score - b.score);
  }

  /* All parts of a pack around a chosen cell option. kind: 'vehicle' (BMS, fuse, contactors...) or 'drone' (balance-charged, no BMS) */
  function packParts(ix, o, kind = 'vehicle', ip = null) {
    const items = [], checks = [], c = o.c, hv = o.vfull > 60, hvBig = o.vfull > 120;
    const cyl = CYL[c.format] != null;
    items.push(item('Cells', c, o.n, c.usd, { spec: `${o.s}S${o.p}P · ${r(o.vnom, 1)} V · ${r(o.ah, 1)} Ah · ${r(o.kwh, 2)} kWh` }));
    if (cyl) {
      const h = (ix.by.holder || []).find(x => x.format === c.format);
      if (h) items.push(item('Cell spacers', h, 2 * o.n, h.usd, { spec: 'two per cell' }));
      const st = stripFor(ix, c.format, o.perCell);   // each cell-to-cell link carries one cell's share of the current
      const len = (o.s + 1) * o.p * (c.dia + 1) / 1000 * 1.25;
      if (st) items.push(item('Cell interconnect', st.p, r(len * st.layers, 1), st.p.usdPerM, { unit: 'm', spec: `${st.layers} layer${st.layers > 1 ? 's' : ''} per link for ${r(o.perCell, 1)} A per cell`, fit: st.layers > 2 ? 'warn' : 'ok', why: st.layers > 2 ? 'Many stacked layers: consider copper busbars.' : '' }));
      else items.push(missing('Cell interconnect', `${r(o.perCell, 0)} A per cell is too much for spot-welded strip: use laser-welded copper busbars.`));
    } else {
      const h = (ix.by.holder || []).find(x => x.format === 'prism');
      if (h) items.push(item('Cell compression', h, Math.ceil(o.n / 16), h.usd, { spec: 'one fixture per 16 cells' }));
      const bb = (ix.by.strip || []).find(x => x.forFormats.includes('prism'));
      if (bb) items.push(item('Busbars', bb, r(Math.max(1, o.s - 1) * 0.09 * Math.ceil(o.I / bb.amps), 1), bb.usdPerM, { unit: 'm' }));
    }
    if (kind === 'vehicle') {
      const chem = c.chem;
      const bms = bmsFor(ix, chem, o.s, o.I);
      if (bms) items.push(item('BMS', bms.p, 1, bms.usd, { pn: fill(bms.p.pn, { s: o.s, a: bms.a }), spec: `${o.s}S, ${bms.a} A${bms.p.needs ? '; needs ' + bms.p.needs : ''}` }));
      else items.push(missing('BMS', `No BMS in the library for ${o.s}S at ${r(o.I, 0)} A.`));
      checks.push({ name: 'Battery management', status: bms ? 'ok' : 'fail', detail: bms ? `${fill(bms.p.pn, { s: o.s, a: bms.a })} protects every cell group (over-charge, over-discharge, over-current, temperature).` : `No BMS found for ${o.s}S at ${r(o.I, 0)} A. Never run a lithium pack without one.` });
      const fu = fuseFor(ix, o.vfull, o.I);
      if (fu) items.push(item('Main fuse', fu.p, 1, fu.p.usd, { pn: fill(fu.p.pn, { a: fu.a }), spec: `${fu.a} A, rated ≥ ${r(o.vfull, 0)} V DC` }));
      else items.push(missing('Main fuse', `No fuse in the library for ${r(o.I * 1.25, 0)} A at ${r(o.vfull, 0)} V DC.`));
      if (hvBig) {
        const k = (ix.by.contactor || []).find(x => x.vMax >= o.vfull && x.contA >= o.I);
        if (k) items.push(item('Main contactors', k, 2, k.usd, { spec: 'one on each pole' }));
        else items.push(missing('Main contactors', `None in the library for ${r(o.I, 0)} A at ${r(o.vfull, 0)} V.`));
      }
      if (hv) {
        const pc = (ix.by.precharge || [])[0]; if (pc) items.push(item('Pre-charge', pc, 1, pc.usd, { spec: 'limits the inrush into the controller capacitors' }));
        checks.push({ name: 'Voltage class', status: 'warn', detail: `${r(o.vfull, 0)} V at full charge is above 60 V DC: not touch-safe. Insulate every live part, fuse the pack and switch it off before working on it.` });
      }
      const ch = o.vfull <= 120 ? chargerFor(ix, o.vfull, o.ah) : null;
      if (ch) items.push(item('Charger', ch.p, 1, ch.usd, { pn: fill(ch.p.pn, { v: r(o.vfull, 1), a: ch.a }), spec: `${r(o.vfull, 1)} V full charge, ${ch.a} A (${r(o.ah / ch.a, 1)} h from empty)` }));
      checks.push(ch ? { name: 'Charger', status: 'ok', detail: `Charge to exactly ${r(o.vfull, 1)} V (${r(c.vmax, 2)} V per cell) at ${ch.a} A.` }
        : { name: 'Charger', status: 'warn', detail: `${r(o.vfull, 0)} V needs an on-board or DC fast charger; none is in the library yet.` });
      const vol = o.n * (cyl ? Math.PI / 4 * c.dia ** 2 * c.len : c.box[0] * c.box[1] * c.box[2]) / 1e6 / 0.55;   // litres, cells fill about 55% of a box
      const seal = ip ? ip.name : 'IP65';
      items.push(item('Enclosure', null, 1, 25 + 1.6 * vol + (ip && ip.water >= 7 ? 12 : 0), { name: `Aluminium enclosure, about ${r(vol, 1)} L, ${seal}`, source: `VEDA estimate: bent and riveted aluminium sheet, ${seal} gaskets${ip && ip.water >= 7 ? ' (continuous gasket, screwed lid)' : ''}, about 55% cell fill` }));
      if (ip && ip.water >= 7) {   // a sealed box needs to breathe without letting water in, and sealed cable exits
        const v = (ix.by.vent || [])[0], g = (ix.by.gland || [])[0];
        if (v) items.push(item('Pressure vent', v, 1, v.usd, { spec: `keeps the ${seal} seal while the air inside heats and cools` }));
        if (g) items.push(item('Cable glands', g, 2, g.usd, { spec: 'main leads and charge port' }));
      }
      // AIS-156 practice (as practitioners read it): several temperature sensors and a warning a rider sees and hears
      const ntc = (ix.by.sensor || [])[0], al = (ix.by.alarm || [])[0];
      if (ntc) items.push(item('Temperature sensors', ntc, 4, ntc.usd, { spec: 'centre, both ends and near the fuse; the hottest place comes from the heat tests' }));
      if (al) items.push(item('Thermal warning', al, 1, al.usd, { spec: 'buzzer and lamp on the BMS alarm output' }));
    }
    const w = wireFor(ix, o.I);
    if (w) items.push(item('Main leads', w, o.vfull > 120 ? 4 : 1, w.usdPerM, { unit: 'm', spec: `${w.amps} A rating vs ${r(o.I, 0)} A` }));
    else items.push(missing('Main leads', `${r(o.I, 0)} A needs busbars, not cable.`));
    const cn = connFor(ix, o.I, o.vfull);
    if (cn) items.push(item('Main connector', cn, 1, cn.usd, { spec: `${cn.amps} A, ${cn.vMax} V` }));
    else items.push(missing('Main connector', `None in the library for ${r(o.I, 0)} A at ${r(o.vfull, 0)} V.`));
    return { items, checks, hv };
  }

  function cellChecks(o, spec, R) {
    const c = o.c, checks = [];
    const pcStatus = o.perCell <= c.contA ? 'ok' : o.perCell <= c.peakA ? 'warn' : 'fail';
    const burst = o.perCell > c.contA && o.perCell <= c.peakA;
    checks.push({ name: 'Real cell', status: o.sameFmt && o.sameChem ? 'ok' : 'warn', detail: `${c.mfr} ${c.pn}: ${c.ah} Ah, ${c.contA} A continuous, ${c.g} g.${o.sameFmt ? '' : o.fmtAvail ? ` ${c.formatName} cells make the same pack for less than ${fmtName(spec.format)} cells.` : ` No suitable ${fmtName(spec.format)} cell in the library, so a ${c.formatName} cell is used.`}${o.sameChem ? '' : ` Uses ${c.chem.toUpperCase()} chemistry, very close to the design's.`}` });
    checks.push({ name: 'Cell current', status: pcStatus, detail: `${r(o.perCell, 1)} A per cell at ${r(spec.needKw, 1)} kW vs ${c.contA} A continuous${burst ? ` and ${c.peakA} A burst: fine for short bursts, but long climbs at full power will heat the cells` : ''}.${o.pCurrent > o.pEnergy ? ` Parallel count raised from ${o.pEnergy} to ${o.p} so the cells can deliver the power.` : ''}` });
    if (R && R.kwh) {
      const dE = o.kwh / R.kwh - 1;
      checks.push({ name: 'Energy vs concept', status: Math.abs(dE) <= 0.1 ? 'ok' : 'warn', detail: `${r(o.kwh, 2)} kWh with real cells vs ${r(R.kwh, 2)} kWh in the concept (${dE >= 0 ? '+' : ''}${r(dE * 100, 0)}%).` });
    }
    return checks;
  }

  /* ---------------------------------------------------------------- motors */
  function motorFor(ix, needW, bus) {
    const ms = (ix.by.motor || []).filter(m => bus >= m.vMin * 0.95 && bus <= m.vMax * 1.05);
    if (!ms.length) return null;
    const ok = ms.filter(m => m.peakW >= 0.85 * needW).sort((a, b) => a.peakW - b.peakW);
    if (ok.length) return { m: ok[0], fit: ok[0].peakW >= needW ? 'ok' : 'warn' };
    const big = ms.sort((a, b) => b.peakW - a.peakW)[0];
    return needW > 1.6 * big.peakW ? null : { m: big, fit: 'fail' };
  }
  function controllerFor(ix, battA, bus) {
    return (ix.by.controller || []).filter(c => bus >= c.vMin && bus <= c.vMax && c.peakA >= battA).sort((a, b) => a.usd - b.usd)[0] || null;
  }
  function drivetrainParts(ix, needW, bus) {
    const items = [], checks = [];
    const mf = motorFor(ix, needW, bus);
    if (!mf) {
      items.push(missing('Motor', `No ${r(needW / 1000, 1)} kW motor for ${r(bus, 0)} V in the library. Hub and mid-drive motors there go up to about 8 kW; car-sized traction motors are sold to carmakers, not as parts.`));
      checks.push({ name: 'Motor', status: 'fail', detail: `No off-the-shelf motor in the library for ${r(needW / 1000, 1)} kW at ${r(bus, 0)} V.` });
      return { items, checks, motor: null };
    }
    const m = mf.m;
    items.push(item('Motor', m, 1, m.usd, { spec: `${m.kind}, ${r(m.ratedW / 1000, 2)} kW rated, ${r(m.peakW / 1000, 2)} kW peak, ${m.nm} Nm, ${m.kg} kg`, fit: mf.fit }));
    checks.push({ name: 'Motor power', status: mf.fit, detail: `${m.pn}: ${r(m.peakW / 1000, 2)} kW peak vs ${r(needW / 1000, 2)} kW in the design (${m.vMin}-${m.vMax} V).` });
    const battA = Math.min(needW, m.peakW) / bus / 0.92;
    if (!m.controller) {
      const c = controllerFor(ix, battA, bus);
      if (c) items.push(item('Motor controller', c, 1, c.usd, { spec: `${c.vMin}-${c.vMax} V, ${c.peakA} A peak` }));
      else items.push(missing('Motor controller', `None in the library for ${r(battA, 0)} A at ${r(bus, 0)} V.`));
      checks.push({ name: 'Controller', status: c ? 'ok' : 'fail', detail: c ? `${c.mfr} ${c.pn}: ${c.peakA} A peak vs ${r(battA, 0)} A needed.` : `No controller found for ${r(battA, 0)} A at ${r(bus, 0)} V.` });
    } else checks.push({ name: 'Controller', status: 'ok', detail: `Controller is ${m.controller}.` });
    items.push(item('Throttle and cut-offs', null, 1, 25, { name: 'Twist throttle, brake cut-off switches, key switch', source: 'VEDA estimate: generic parts' }));
    return { items, checks, motor: m, battA };
  }

  /* ---------------------------------------------------------------- tubes */
  function tubeFor(ix, mat, shape, od, wall) {
    const ts = (ix.by.tube || []).filter(t => t.mat === mat && t.shape === shape);
    if (!ts.length) return null;
    const score = (t) => Math.abs(Math.log(t.od / od)) + 0.5 * Math.abs(Math.log(t.wall / wall)) + (t.od < 0.9 * od ? 1 : 0) + (t.wall < 0.85 * wall ? 0.6 : 0);
    const t = ts.slice().sort((a, b) => score(a) - score(b))[0];
    const fit = t.od >= 0.9 * od && t.wall >= 0.85 * wall ? (Math.abs(t.od / od - 1) <= 0.25 ? 'ok' : 'warn') : 'warn';
    return { t, fit };
  }

  /* ================================================================ per lab */
  function batteryPick(ix, d, R) {
    const spec = { chem: d.chem, format: d.format, vnom: R.vnom, ah: R.ah, needKw: Math.min(R.tgt.kw, R.peakKw), sNow: d.s, pNow: d.p };
    const opts = cellOptions(ix, spec);
    if (!opts.length) {
      return { items: [missing('Cells', `No ${R.chem.name} cells in the library: they are not sold as parts yet.`)], checks: [{ name: 'Real cell', status: 'fail', detail: `No buyable ${R.chem.name} cells in the library. Try NMC or LFP for hardware.` }], snap: null, real: null };
    }
    const o = opts[0];
    const pp = packParts(ix, o, 'vehicle', R.ip);
    const checks = cellChecks(o, spec, R).concat(pp.checks);
    const conceptCellsKg = R.cells * R.fmt.g / 1000;
    checks.push({ name: 'Cell mass vs concept', status: Math.abs(o.kg / conceptCellsKg - 1) <= 0.15 ? 'ok' : 'warn', detail: `${r(o.kg, 1)} kg of real cells vs ${r(conceptCellsKg, 1)} kg in the concept.` });
    const snap = { s: o.s, p: o.p };
    if (o.c.chem !== d.chem) snap.chem = o.c.chem;
    if (o.c.format !== d.format && FORMATS().includes(o.c.format)) snap.format = o.c.format;
    return { items: pp.items, checks, snap, hv: pp.hv, real: { cell: o.c.pn, cellPart: o.c, s: o.s, p: o.p, kwh: o.kwh, cellsKg: o.kg, vnom: o.vnom, vfull: o.vfull, ah: o.ah, amps: o.I }, alts: opts.slice(1, 3).map(a => ({ cell: `${a.c.mfr} ${a.c.pn}`, s: a.s, p: a.p, kwh: r(a.kwh, 2), usd: r(a.cellsUsd, 0) })) };
  }
  const FORMATS = () => { const F = root.Forge || null; return F && F.FORMAT ? Object.keys(F.FORMAT) : ['c18650', 'c21700', 'c4680', 'pouch', 'prism']; };

  function motorPick(ix, d, R) {
    if (d.type !== 'motor') {
      return { items: [], checks: [{ name: 'Combustion engines', status: 'warn', detail: 'No real-engine parts in the library yet. Hardware mode covers battery packs, electric motors, scooters, bikes and drones.' }], snap: null, real: null };
    }
    const dt = drivetrainParts(ix, R.peakKw * 1000, d.bus);
    const fu = fuseFor(ix, d.bus * 1.17, dt.battA || R.peakKw * 1000 / d.bus);
    if (fu && dt.motor) dt.items.push(item('Main fuse', fu.p, 1, fu.p.usd, { pn: fill(fu.p.pn, { a: fu.a }), spec: `${fu.a} A` }));
    return { items: dt.items, checks: dt.checks, snap: null, real: dt.motor ? { motor: dt.motor.pn, motorPart: dt.motor, amps: dt.battA } : null };
  }

  function vehiclePick(ix, d, R) {
    const items = [], checks = [], b = R.body, snap = {};
    let real = {};
    if (d.pt === 'ev') {
      const V = b.bike ? (d.motorKw <= 1.2 ? 48 : d.motorKw <= 8 ? 72 : 96) : (d.motorKw <= 250 ? 360 : 648);   // 648 V = 180 cells, the most an automotive BMS in the library manages
      const chem = d.packWhkg <= 145 ? 'lfp' : 'nmc';
      const format = b.bike ? 'c21700' : chem === 'lfp' ? 'prism' : 'c21700';
      const spec = { chem, format, vnom: V, ah: d.kwh * 1000 / V, needKw: d.motorKw };
      const o = cellOptions(ix, spec)[0];
      if (o) {
        const pp = packParts(ix, o, 'vehicle');
        items.push(...pp.items.map(x => Object.assign(x, { role: 'Battery: ' + x.role })));
        checks.push(...cellChecks(o, spec, { kwh: d.kwh }), ...pp.checks);
        snap.kwh = Math.round(o.kwh * 2) / 2;
        real = { cell: o.c.pn, cellPart: o.c, s: o.s, p: o.p, kwh: o.kwh, vnom: o.vnom, vfull: o.vfull, amps: o.I };
        const dt = drivetrainParts(ix, d.motorKw * 1000, o.vnom);
        items.push(...dt.items.map(x => Object.assign(x, { role: 'Drive: ' + x.role })));
        checks.push(...dt.checks);
        if (dt.motor) { real.motor = dt.motor.pn; real.motorPart = dt.motor; }
      }
    } else {
      checks.push({ name: 'Engine', status: 'warn', detail: 'No real-engine parts in the library yet; the BOM lists the frame only.' });
    }
    // frame: two rails plus cross members
    const tf = tubeFor(ix, d.mat, 'square', d.rail, d.wall);
    const railM = b.bike ? 2 * d.wb * 1.15 + 4 * 0.25 : 2 * (d.wb + 1.3) + 5 * (b.track * 0.75);
    if (tf) {
      items.push(item('Frame tube', tf.t, r(railM * 1.1, 1), tf.t.usdPerM, { unit: 'm', spec: `${tf.t.od} × ${tf.t.od} × ${tf.t.wall} mm, two rails + cross members, 10% offcut`, fit: tf.fit }));
      checks.push({ name: 'Frame tube', status: tf.fit, detail: `${tf.t.name} vs ${d.rail} × ${d.wall} mm in the design.` });
      if (tf.fit === 'ok') { snap.rail = tf.t.od; snap.wall = tf.t.wall; }
    } else {
      items.push(missing('Frame tube', `No ${R.matl.name.toLowerCase()} square tube in the library.`));
      checks.push({ name: 'Frame tube', status: 'warn', detail: `No ${R.matl.name.toLowerCase()} tube in the library; frames in that material are custom-made.` });
    }
    if (!b.bike) checks.push({ name: 'Scale', status: 'warn', detail: 'A full car needs suspension, steering, brakes and crash certification that are outside this build pack. Treat it as a pack-and-frame starting point.' });
    return { items, checks, snap: Object.keys(snap).length ? snap : null, hv: real.vfull > 60, real };
  }

  function dronePick(ix, d, R) {
    const items = [], checks = [], snap = {};
    const n = R.nMot, cellV = R.cell.v, vnom = d.cells * cellV;
    // motors
    const ms = (ix.by.dmotor || []).filter(m => d.cells >= m.sMin && d.cells <= m.sMax);
    const mscore = (m) => 3 * Math.abs(Math.log(m.kv / d.kv)) + 4 * Math.max(0, (d.motorW - m.maxW) / d.motorW) + 0.3 * Math.max(0, (m.maxW - 1.5 * d.motorW) / d.motorW);
    const m = ms.slice().sort((a, b) => mscore(a) - mscore(b))[0];
    if (m) {
      const kvErr = Math.abs(m.kv / d.kv - 1), pw = m.maxW / d.motorW;
      const fit = kvErr <= 0.15 && pw >= 0.9 ? 'ok' : kvErr <= 0.35 && pw >= 0.7 ? 'warn' : 'fail';
      items.push(item('Motors', m, n, m.usd, { spec: `${m.kv} Kv, about ${m.maxW} W max, ${m.g} g, ${m.sMin}-${m.sMax}S`, fit }));
      checks.push({ name: 'Real motor', status: fit, detail: `${m.mfr} ${m.pn}: ${m.kv} Kv and ${m.maxW} W vs ${d.kv} Kv and ${d.motorW} W in the design.` });
      if (fit !== 'fail') { snap.kv = m.kv; snap.motorW = m.maxW; }
    } else {
      items.push(missing('Motors', `No drone motor in the library for ${d.cells}S.`));
      checks.push({ name: 'Real motor', status: 'fail', detail: `No drone motor in the library runs on ${d.cells}S.` });
    }
    // props
    const ps = ix.by.prop || [];
    const pscore = (p) => 3 * Math.abs(p.d / d.propD - 1) + Math.abs(p.p / d.propP - 1) + (p.blades === d.blades ? 0 : 0.1);
    const p = ps.slice().sort((a, b) => pscore(a) - pscore(b))[0];
    if (p) {
      const dErr = Math.abs(p.d / d.propD - 1), fit = dErr <= 0.08 ? 'ok' : dErr <= 0.2 ? 'warn' : 'fail';
      items.push(item('Propellers', p, Math.ceil(n / 2) + 1, p.usdPair, { unit: 'pairs', spec: `${p.d} × ${p.p} in, ${p.blades} blades; one spare pair`, fit }));
      checks.push({ name: 'Real propeller', status: fit, detail: `${p.d} × ${p.p} in vs ${d.propD} × ${d.propP} in in the design.` });
      if (fit !== 'fail') { snap.propD = p.d; snap.propP = p.p; snap.blades = p.blades; }
    }
    // ESCs
    const motorA = (m ? m.maxW : d.motorW) / vnom / 0.95;
    const fpv = d.propD <= 7 && n === 4 && d.cells <= 6;
    const fcs = ix.by.fc || [];
    const stack = fpv ? fcs.find(f => f.fpv) : null;
    if (stack && motorA <= 55) {
      items.push(item('Flight stack', stack, 1, stack.usd, { spec: 'flight controller + 4-in-1 ESC' }));
      checks.push({ name: 'ESC', status: 'ok', detail: `The ${stack.pn} has a 4-in-1 ESC for about ${r(motorA, 0)} A per motor.` });
    } else {
      const es = (ix.by.esc || []).filter(e => d.cells >= e.sMin && d.cells <= e.sMax && e.contA >= 1.15 * motorA && (e.perUnit === 1 || n % e.perUnit === 0))
        .sort((a, b) => a.usd / a.perUnit - b.usd / b.perUnit);
      const e = es[0];
      if (e) items.push(item('ESCs', e, Math.ceil(n / e.perUnit), e.usd, { spec: `${e.contA} A per motor vs ${r(motorA, 0)} A, ${e.sMin}-${e.sMax}S` }));
      else items.push(missing('ESCs', `No ESC in the library for ${r(motorA, 0)} A at ${d.cells}S.`));
      checks.push({ name: 'ESC', status: e ? 'ok' : 'fail', detail: e ? `${e.mfr} ${e.pn}: ${e.contA} A vs ${r(motorA, 0)} A per motor.` : `No ESC found for ${r(motorA, 0)} A at ${d.cells}S.` });
      const fc = fcs.find(f => !f.fpv), gps = (ix.by.gps || [])[0];
      if (fc) items.push(item('Flight controller', fc, 1, fc.usd));
      if (gps) items.push(item('GPS', gps, 1, gps.usd));
    }
    const rx = (ix.by.rx || [])[0]; if (rx) items.push(item('Radio receiver', rx, 1, rx.usd));
    items.push(item('Balance charger', null, 1, d.cells <= 6 ? 60 : 250, { name: `Hobby balance charger, ${d.cells}S`, source: 'VEDA estimate: charges and balances each cell through the balance lead' }));
    // battery
    let packKg = null, liion = null, dpack = null;
    if (d.chem === 'lipo' || d.chem === 'lihv') {
      const cands = (ix.by.dpack || []).filter(x => x.s === d.cells).map(x => {
        const nPar = Math.max(1, Math.round(d.mah / x.mah));
        return { x, nPar, err: Math.abs(nPar * x.mah / d.mah - 1), usd: nPar * x.usd };
      }).filter(c => c.nPar <= 4).sort((a, b) => (a.err + 0.05 * a.nPar) - (b.err + 0.05 * b.nPar) || (a.usd - b.usd));   // a few big packs, not a pile of small ones
      const c = cands[0];
      if (c) {
        const contA = c.x.contC * c.nPar * c.x.mah / 1000, fit = contA >= R.iMax ? 'ok' : contA >= 0.8 * R.iMax ? 'warn' : 'fail';
        items.push(item('Flight battery', c.x, c.nPar, c.x.usd, { spec: `${c.x.s}S ${c.x.mah} mAh${c.nPar > 1 ? `, ${c.nPar} in parallel` : ''}, ${r(contA, 0)} A continuous`, fit }));
        checks.push({ name: 'Real flight battery', status: c.err <= 0.15 ? fit : 'warn', detail: `${c.nPar} × ${c.x.mfr} ${c.x.pn} = ${c.nPar * c.x.mah} mAh vs ${d.mah} mAh in the design; ${r(contA, 0)} A continuous vs ${r(R.iMax, 0)} A at full throttle.${c.x.id === 'dji-p4-battery' ? ' This battery only fits DJI airframes.' : ''}` });
        dpack = c; if (c.err <= 0.25) snap.mah = c.nPar * c.x.mah;
        packKg = c.nPar * c.x.g / 1000;
      } else {
        items.push(missing('Flight battery', `No ${d.cells}S pouch pack in the library.`));
        checks.push({ name: 'Real flight battery', status: 'warn', detail: `No ready-made ${d.cells}S pack in the library; build one from 21700 cells instead (set the cell type to Li-ion).` });
      }
    } else {
      const chem = d.chem === 'liion' ? 'nmc' : d.chem;
      const spec = { chem, format: 'c21700', vnom, ah: d.mah / 1000, needKw: R.iMax * vnom / 1000 };
      const o = cellOptions(ix, spec)[0];
      if (o) {
        const pp = packParts(ix, o, 'drone');
        items.push(...pp.items.map(x => Object.assign(x, { role: 'Battery: ' + x.role })));
        checks.push(...cellChecks(o, spec, null));
        if (o.s === d.cells) snap.mah = Math.round(o.ah * 1000 / 100) * 100;
        packKg = o.kg * 1.12; liion = o;
      } else checks.push({ name: 'Real flight battery', status: 'fail', detail: `No buyable ${R.cell.name} cells in the library.` });
    }
    // arms
    const matMap = { carbon: 'carbon', alu: 'alu', glass: 'glass' };
    const armLen = Math.max(0.05, d.frame / 2 * 0.85 + 0.03);
    if (matMap[d.armMat]) {
      const tf = tubeFor(ix, matMap[d.armMat], 'round', d.armD, d.armWall);
      if (tf) {
        items.push(item('Arm tubes', tf.t, r(n * armLen * 1.1, 2), tf.t.usdPerM, { unit: 'm', spec: `${n} arms × ${r(armLen * 1000, 0)} mm, 10% offcut`, fit: tf.fit }));
        checks.push({ name: 'Real arm tube', status: tf.fit, detail: `${tf.t.name} vs ${d.armD} × ${d.armWall} mm in the design.` });
        if (tf.fit === 'ok') { snap.armD = tf.t.od; snap.armWall = tf.t.wall; }
      }
    } else items.push(item('Arms', null, n, 4 + 30 * armLen, { name: '3D-printed nylon arm', source: 'VEDA estimate: printed PA12 or PA-CF' }));
    items.push(item('Centre plates and mounts', null, 1, 20 + 80 * d.frame, { name: 'Carbon centre plates, motor mounts, landing gear', source: 'VEDA estimate: CNC-cut carbon plate' }));
    items.push(item('Power wiring', null, 1, 10 + 2 * n, { name: 'Power distribution, wire, connectors, heat-shrink', source: 'VEDA estimate' }));
    if (d.config === 'vtol') items.push(item('Wing', null, 1, 60 + 120 * d.span, { name: `Foam-core carbon wing, ${d.span} m span`, source: 'VEDA estimate' }));
    if (R.duct) {
      items.push(item('Fan ducts', null, n, Math.round(30 + 60 * (d.propD * 0.0254) ** 2), { name: `Carbon duct ring for a ${d.propD} in fan, with stator vanes`, source: 'VEDA estimate: laid-up carbon or printed PA-CF' }));
      items.push(item('Disc shell', null, 1, Math.round(180 * R.discD * R.discD), { name: `Foam-core composite disc, ${r(R.discD, 2)} m across, top and bottom skins`, source: 'VEDA estimate' }));
    }
    // mass check
    if (m && packKg != null) {
      const realKg = n * m.g / 1000 + packKg, conceptKg = R.motorKg + R.packKg;
      checks.push({ name: 'Motor + battery mass vs concept', status: Math.abs(realKg / conceptKg - 1) <= 0.2 ? 'ok' : 'warn', detail: `${r(realKg, 2)} kg with real parts vs ${r(conceptKg, 2)} kg in the concept.` });
    }
    return { items, checks, snap: Object.keys(snap).length ? snap : null, hv: vnom > 60, real: { motor: m && m.pn, motorPart: m || null, prop: p && p.pn, propPart: p || null, cellPart: liion ? liion.c : null, s: liion ? liion.s : d.cells, p: liion ? liion.p : null, pack: dpack ? { pn: dpack.x.pn, n: dpack.nPar, g: dpack.x.g } : null } };
  }

  const LAB_PICK = { battery: batteryPick, engine: motorPick, vehicle: vehiclePick, drone: dronePick };
  function pick(lab, d, R, lib) {
    const ix = lib && lib.by ? lib : index(lib);
    const f = LAB_PICK[lab];
    if (!f) return { lab, items: [], checks: [{ name: 'Hardware mode', status: 'warn', detail: 'No parts mapping for this lab yet.' }], snap: null, totalUsd: 0, totalInr: 0, fx: ix.fx, verdict: 'warn', supported: false };
    const out = f(ix, d, R);
    const totalUsd = r(out.items.reduce((a, x) => a + x.totalUsd, 0), 0);
    const statuses = out.checks.map(c => c.status).concat(out.items.map(x => x.fit));
    return Object.assign({ lab, fx: ix.fx, supported: true }, out, {
      totalUsd, totalInr: Math.round(totalUsd * ix.fx / 100) * 100, verdict: worst(statuses),
      estimateShare: totalUsd ? r(out.items.filter(x => x.conf === 'estimate').reduce((a, x) => a + x.totalUsd, 0) / totalUsd, 2) : 0,
    });
  }
  const inr = (usd, fx) => Math.round(usd * fx);
  /* does applying snap change anything? */
  const snapChanges = (d, snap) => snap ? Object.fromEntries(Object.entries(snap).filter(([k, v]) => d[k] !== v)) : {};

  const Parts = { index, pick, inr, snapChanges, cellOptions, motorFor, bmsFor, fuseFor, wireFor, connFor, tubeFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = Parts;
  else { root.VEDA = root.VEDA || {}; root.VEDA.Parts = Parts; }
})(typeof window !== 'undefined' ? window : globalThis);
