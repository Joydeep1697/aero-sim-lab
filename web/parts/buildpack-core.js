/* VEDA Design: build pack (Phase 4). Pure functions, no DOM.
   Turns a design, its results and its real parts (parts-core pick) into the files you need to build it:
   spec sheet (HTML, print to PDF), bill of materials (CSV), wiring diagram (SVG), test plan (text),
   CAD script (Python + CadQuery, writes a STEP file) and the design as JSON for the Phase 5 solvers.
   zip(files) packs them into one download with no library (stored, not compressed).
   Works in node (module.exports) and the browser (window.VEDA.BuildPack). */
(function (root) {
  'use strict';
  const r = (x, d = 1) => { const p = 10 ** d; return Math.round(x * p) / p; };
  const Verify = (root.VEDA && root.VEDA.Verify) || (typeof require !== 'undefined' ? require('../shared/verify-core.js') : null);
  const As = (root.VEDA && root.VEDA.Assurance) || (typeof require !== 'undefined' ? require('../shared/assurance-core.js') : null);
  const Unc = (root.VEDA && root.VEDA.Uncertainty) || (typeof require !== 'undefined' ? require('../shared/uncertainty-core.js') : null);
  const Ver = (root.VEDA && root.VEDA.Version) || (typeof require !== 'undefined' ? require('../shared/version.js') : null);
  const VTAG = Ver ? `VEDA Design ${Ver.VERSION}` : 'VEDA Design';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const slug = (s) => String(s || 'design').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'design';
  const money = (x) => '$' + Math.round(x).toLocaleString('en-US');
  const rupees = (x) => '₹' + Math.round(x).toLocaleString('en-IN');
  const STATUS = { ok: 'pass', warn: 'warning', fail: 'FAIL' };
  const SAFETY = 'High-voltage battery packs, motors, engines and spinning propellers can cause fire, burns, electrocution and deep cuts. Build and test real hardware only with proper protection, a fire-safe area, insulated tools and someone experienced supervising. Lithium cells that are crushed, punctured, over-charged or short-circuited can burn violently and cannot be put out with water alone.';
  const CONCEPT = 'Concept estimate from VEDA\'s simplified physics. It becomes a verified design only after high-fidelity analysis and the tests in the test plan.';

  /* ---------------------------------------------------------------- BOM (CSV) */
  function bomCsv(ctx) {
    const q = (v) => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const fx = ctx.pick.fx;
    const rows = [['Role', 'Manufacturer', 'Part number', 'Description', 'Qty', 'Unit', 'Unit USD', 'Total USD', 'Total INR', 'Fit', 'Confidence', 'Source', 'Notes']];
    for (const i of ctx.pick.items) rows.push([i.role, i.mfr, i.pn, i.name + (i.spec ? ' (' + i.spec + ')' : ''), i.qty, i.unit, i.unitUsd, i.totalUsd, Math.round(i.totalUsd * fx), STATUS[i.fit], i.conf, i.source, i.why]);
    rows.push(['TOTAL', '', '', 'Approximate; check current prices', '', '', '', ctx.pick.totalUsd, ctx.pick.totalInr, STATUS[ctx.pick.verdict], '', `INR at ${fx} per USD`, '']);
    return '﻿' + rows.map(rw => rw.map(q).join(',')).join('\r\n') + '\r\n';
  }

  /* ---------------------------------------------------------------- wiring diagram (SVG) */
  function svgDoc(w, h, body, title) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Arial, Helvetica, sans-serif" font-size="12">
<title>${esc(title)}</title>
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#333"/></marker></defs>
<rect width="${w}" height="${h}" fill="#fff"/>
${body}
</svg>`;
  }
  const box = (x, y, w, h, label, sub, fill = '#eef5fb', stroke = '#2a5d8a') =>
    `<g><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>` +
    `<text x="${x + w / 2}" y="${y + h / 2 - (sub ? 4 : -4)}" text-anchor="middle" font-weight="bold">${esc(label)}</text>` +
    (sub ? `<text x="${x + w / 2}" y="${y + h / 2 + 12}" text-anchor="middle" font-size="10.5" fill="#444">${esc(sub)}</text>` : '') + '</g>';
  const wire = (pts, color = '#c0392b', label = '', dash = '', arrow = false) => {
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0] + ',' + p[1]).join(' ');
    const mid = pts[Math.floor((pts.length - 1) / 2)], nxt = pts[Math.floor((pts.length - 1) / 2) + 1] || mid;
    return `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.2"${dash ? ` stroke-dasharray="${dash}"` : ''}${arrow ? ' marker-end="url(#ar)"' : ''}/>` +
      (label ? `<text x="${(mid[0] + nxt[0]) / 2}" y="${(mid[1] + nxt[1]) / 2 - 6}" text-anchor="middle" font-size="10" fill="#555">${esc(label)}</text>` : '');
  };
  const find = (pick, role) => pick.items.find(i => i.role === role || i.role.endsWith(': ' + role));

  function packGroupsSvg(x, y, s, p, cellLabel) {
    const show = s <= 8 ? [...Array(s).keys()].map(i => i + 1) : [1, 2, 3, null, s - 1, s];
    const w = 46, gap = 14; let out = '', cx = x;
    show.forEach((g, i) => {
      if (g == null) { out += `<text x="${cx + w / 2}" y="${y + 32}" text-anchor="middle" font-size="18">…</text>`; cx += w + gap; return; }
      out += `<rect x="${cx}" y="${y}" width="${w}" height="56" rx="4" fill="#fff6e5" stroke="#b9770e"/>` +
        `<text x="${cx + w / 2}" y="${y + 24}" text-anchor="middle" font-size="11" font-weight="bold">${g}</text><text x="${cx + w / 2}" y="${y + 40}" text-anchor="middle" font-size="9.5">${p}P</text>`;
      if (i < show.length - 1 && show[i + 1] != null) out += wire([[cx + w, y + 28], [cx + w + gap, y + 28]], '#333');
      cx += w + gap;
    });
    out += `<text x="${x}" y="${y - 8}" font-size="11" fill="#333">${esc(`${s} series groups of ${p} parallel ${cellLabel} cells`)}</text>`;
    return { svg: out, x1: cx - gap, mid: y + 28 };
  }

  function wiringBattery(ctx, load) {
    const pk = ctx.pick, real = pk.real || {}, s = real.s || (ctx.d && ctx.d.s) || 1, p = real.p || (ctx.d && ctx.d.p) || 1;
    const cell = real.cellPart ? `${real.cellPart.formatName}` : '';
    const g = packGroupsSvg(40, 84, s, p, cell);
    let body = g.svg;
    const y = 214, bms = find(pk, 'BMS'), fuse = find(pk, 'Main fuse'), kon = find(pk, 'Main contactors'), pre = find(pk, 'Pre-charge'), con = find(pk, 'Main connector'), lead = find(pk, 'Main leads'), chg = find(pk, 'Charger');
    const lowSide = !!bms && !/orion/i.test(bms.pn);   // small BMS boards switch the negative; an automotive BMS drives contactors instead
    const cy = y + 25, yNeg = y + 82;
    // BMS and its sense wires
    body += box(40, y, 150, 50, 'BMS', bms ? bms.pn : 'not chosen', '#eefaf0', '#1e8449');
    body += wire([[115, y], [115, g.mid + 28]], '#1e8449', '', '4 3');
    body += `<text x="122" y="${y - 12}" font-size="10" fill="#1e8449">balance leads, one per group</text>`;
    // positive path: last group → fuse → switch → connector
    const fx = 240;
    body += box(fx, y, 130, 50, 'Main fuse', fuse ? fuse.pn.replace(/^DC fuse |^EV fuse /, '') : '—', '#fdecea', '#c0392b');
    body += wire([[g.x1, g.mid], [g.x1 + 18, g.mid], [g.x1 + 18, y - 26], [fx + 65, y - 26], [fx + 65, y]], '#c0392b');
    body += `<text x="${g.x1 + 24}" y="${g.mid - 8}" font-size="10" fill="#c0392b">pack +</text>`;
    let px = fx + 130;
    if (kon || pre) {
      body += box(px + 40, y, 160, 50, kon ? 'Main contactors' : 'Main switch', kon ? `${kon.pn} ×2${pre ? ' + pre-charge' : ''}` : 'key switch + pre-charge', '#fdf2e9', '#ca6f1e');
      body += wire([[px, cy], [px + 40, cy]], '#c0392b'); px += 200;
    }
    const cx = px + 40;
    body += box(cx, y, 150, 50, 'Connector', `${con ? con.pn : '—'}${lead ? ' · ' + lead.pn.replace(/^Silicone wire |^Welding cable |^Shielded HV cable /, '') : ''}`);
    body += wire([[px, cy], [cx, cy]], '#c0392b');
    // load and charger
    const lx = cx + 190;
    body += box(lx, y - 40, 180, 50, load.name, load.sub, '#f4f6f7', '#566573');
    body += wire([[cx + 150, cy], [cx + 170, cy], [cx + 170, y - 15], [lx, y - 15]], '#c0392b');
    if (chg) { body += box(lx, y + 40, 180, 46, 'Charger', chg.pn.replace(/^CC\/CV charger /, '')); body += wire([[cx + 170, cy], [cx + 170, y + 63], [lx, y + 63]], '#c0392b'); }
    // negative path
    body += wire([[40, g.mid], [22, g.mid], [22, cy], [40, cy]], '#1b2631');
    body += `<text x="26" y="${g.mid + 44}" font-size="10" fill="#1b2631" transform="rotate(-90 26 ${g.mid + 44})">pack −</text>`;
    if (lowSide) body += wire([[115, y + 50], [115, yNeg], [cx + 75, yNeg], [cx + 75, y + 50]], '#1b2631');
    else body += wire([[22, cy], [22, yNeg], [cx + 75, yNeg], [cx + 75, y + 50]], '#1b2631');
    body += `<text x="${lowSide ? 125 : 32}" y="${yNeg - 6}" font-size="10" fill="#1b2631">${lowSide ? 'P− : load negative, switched by the BMS' : 'pack − through the second contactor'}</text>`;
    const H = yNeg + 74, W = Math.max(lx + 200, g.x1 + 80);
    body += `<text x="40" y="${H - 34}" font-size="11" fill="#c0392b">Red: positive path, fused at the pack. Black: negative. Green dashed: BMS sense wires.</text>`;
    body += `<text x="40" y="${H - 16}" font-size="10.5" fill="#7b241c">Fire, burn and shock hazard: insulate every live part and switch the pack off before working on it.</text>`;
    body += `<text x="40" y="30" font-size="15" font-weight="bold">${esc(ctx.title)}: wiring</text><text x="40" y="48" font-size="11" fill="#555">${esc(CONCEPT)}</text>`;
    return svgDoc(W, H, body, ctx.title + ' wiring');
  }

  function wiringDrone(ctx) {
    const pk = ctx.pick, d = ctx.d, n = ctx.R.nMot || 4;
    const bat = find(pk, 'Flight battery') || find(pk, 'Cells'), escI = find(pk, 'ESCs') || find(pk, 'Flight stack'), mot = find(pk, 'Motors'), fc = find(pk, 'Flight controller') || find(pk, 'Flight stack'), gps = find(pk, 'GPS'), rx = find(pk, 'Radio receiver');
    const W = 900, rows = Math.min(n, 9), H = 140 + rows * 42 + 70;
    let body = `<text x="30" y="30" font-size="15" font-weight="bold">${esc(ctx.title)}: wiring</text><text x="30" y="48" font-size="11" fill="#555">${esc(CONCEPT)}</text>`;
    body += box(30, 90, 170, 56, 'Flight battery', bat ? `${d.cells}S · ${bat.pn}`.slice(0, 34) : `${d.cells}S`, '#fff6e5', '#b9770e');
    body += box(250, 90, 150, 56, 'Power module', 'current + voltage sense');
    body += wire([[200, 118], [250, 118]], '#c0392b', 'XT/Anderson');
    body += box(450, 90, 120, 56, 'Power board', 'distribution');
    body += wire([[400, 118], [450, 118]], '#c0392b');
    body += box(250, 175, 150, 56, 'Flight controller', fc ? fc.pn : '', '#eefaf0', '#1e8449');
    body += wire([[325, 146], [325, 175]], '#1e8449', '', '4 3');
    if (gps) { body += box(30, 175, 120, 44, 'GPS', gps.pn, '#eefaf0', '#1e8449'); body += wire([[150, 197], [250, 197]], '#1e8449', '', '4 3'); }
    if (rx) { body += box(30, 235, 120, 44, 'Receiver', 'ELRS', '#eefaf0', '#1e8449'); body += wire([[150, 257], [250, 220]], '#1e8449', '', '4 3'); }
    for (let i = 0; i < rows; i++) {
      const y = 110 + i * 42, label = i === rows - 1 && n > rows ? `… ${n - rows + 1} more` : `ESC ${i + 1}`;
      body += box(640, y, 100, 32, label, '', '#fdf2e9', '#ca6f1e');
      body += box(780, y, 90, 32, `Motor ${i + 1}`, '', '#f4f6f7', '#566573');
      body += wire([[570, 118], [600, 118], [600, y + 16], [640, y + 16]], '#c0392b');
      body += wire([[740, y + 16], [780, y + 16]], '#7d3c98', i === 0 ? '3 phases' : '');
      body += wire([[400, 210], [610, 210], [610, y + 26], [640, y + 26]], '#1e8449', '', '2 3');
    }
    body += `<text x="30" y="${H - 52}" font-size="11">ESC: ${esc(escI ? escI.pn : '—')} · Motors: ${esc(mot ? mot.pn : '—')}</text>`;
    body += `<text x="30" y="${H - 34}" font-size="11" fill="#c0392b">Red: battery power. Purple: motor phases (swap two to reverse). Green dashed: signal wires.</text>`;
    body += `<text x="30" y="${H - 16}" font-size="10.5" fill="#7b241c">Remove the propellers for every bench test. Arm only in a tether or an open, clear area.</text>`;
    return svgDoc(W, H, body, ctx.title + ' wiring');
  }

  function wiringSvg(ctx) {
    const pk = ctx.pick;
    if (ctx.lab === 'drone') return wiringDrone(ctx);
    if (ctx.lab === 'battery') return wiringBattery(ctx, { name: 'Vehicle', sub: 'controller and motor' });
    const mot = find(pk, 'Motor'), ctl = find(pk, 'Motor controller');
    if (ctx.lab === 'vehicle' && ctx.d.pt === 'ev') return wiringBattery(ctx, { name: 'Controller → motor', sub: `${ctl ? ctl.pn : (mot && mot.pn) || ''}`.slice(0, 30) });
    if (ctx.lab === 'engine' && ctx.d.type === 'motor') {
      const H = 300; let body = `<text x="30" y="30" font-size="15" font-weight="bold">${esc(ctx.title)}: wiring</text><text x="30" y="48" font-size="11" fill="#555">${esc(CONCEPT)}</text>`;
      body += box(30, 110, 160, 56, 'Battery pack', `${ctx.d.bus} V with BMS`, '#fff6e5', '#b9770e');
      body += box(240, 110, 120, 56, 'Main fuse', (find(pk, 'Main fuse') || {}).pn || '', '#fdecea', '#c0392b');
      body += box(410, 110, 170, 56, 'Controller', ctl ? ctl.pn : (mot && mot.pn ? 'built into motor' : '—'), '#fdf2e9', '#ca6f1e');
      body += box(630, 110, 170, 56, 'Motor', mot ? mot.pn : '—', '#f4f6f7', '#566573');
      body += wire([[190, 138], [240, 138]], '#c0392b'); body += wire([[360, 138], [410, 138]], '#c0392b');
      body += wire([[580, 138], [630, 138]], '#7d3c98', 'U V W + hall sensors');
      body += box(410, 200, 170, 44, 'Throttle, brakes, key', '', '#eefaf0', '#1e8449');
      body += wire([[495, 200], [495, 166]], '#1e8449', '', '4 3');
      body += `<text x="30" y="${H - 16}" font-size="10.5" fill="#7b241c">Fuse at the pack. Pre-charge the controller capacitors before closing the main switch above 60 V.</text>`;
      return svgDoc(840, H, body, ctx.title + ' wiring');
    }
    return null;
  }

  /* ---------------------------------------------------------------- test plan (text) */
  function testPlan(ctx) {
    const d = ctx.d, R = ctx.R, pk = ctx.pick, real = pk.real || {}, L = [];
    const hot = ctx.env && ctx.env.hot;
    L.push(`VEDA TEST PLAN: ${ctx.title}`, `Generated ${ctx.date} · ${ctx.labName}`, '', CONCEPT, '');
    L.push('SAFETY FIRST', SAFETY, 'Keep a fire blanket, a sand bucket and a Class D or large water extinguisher within reach. Never leave a charging pack alone.', '');
    L.push('LOGGING', 'Log every powered test as CSV with these columns: time_s, temp_C, voltage_V, current_A. VEDA imports this format to compare prediction and measurement (Phase 6).', '');
    const steps = [];
    const add = (title, how, expect) => steps.push({ title, how, expect });
    if (ctx.lab === 'battery' || (ctx.lab === 'vehicle' && d.pt === 'ev')) {
      const c = real.cellPart;
      if (c) {
        add('Incoming cell check (every cell)', `Measure open-circuit voltage and AC internal resistance; weigh a sample. Reject cells more than 0.05 V or 20% resistance from the median.`, `${c.mfr} ${c.pn}: about ${c.g} g, ${c.v} V nominal.`);
        add('Build matched parallel groups', `Sort cells by capacity and resistance; spread them so every ${real.p}P group is within 1% of the others.`, `${real.s} groups of ${real.p} cells.`);
      }
      add('Insulation and polarity', `Check each group voltage in order before joining the BMS. Measure insulation resistance from both poles to the enclosure with a 500 V tester.`, real.vfull > 60 ? `At least ${Math.round(real.vfull * 500 / 1e3)} kΩ (500 Ω per volt); aim for over 1 MΩ.` : 'Over 1 MΩ.');
      if (c) add('BMS function', `Bring one group up and down with a bench supply and load.`, `Charging stops at ${c.vmax} V per cell, discharge stops at ${c.vmin} V per cell, over-current and 60 °C cut-offs trip.`);
      if (real.kwh) add('Capacity at 25 °C', `Charge to full, rest 1 h, discharge at about 0.2C to the cut-off. Log it.`, `About ${r(real.kwh, 2)} kWh (${r(real.ah, 1)} Ah). Pass at 95% or more.`);
    }
    if (ctx.lab === 'battery') {
      add('Fast charge heat', `Charge 10→80% at ${d.chargeC}C${hot ? ` in ${hot} °C air (climate chamber or a hot day in the shade)` : ''}, with a thermocouple on the hottest cell (centre of the pack).`, 'See the stress-test predictions below; stop above 60 °C.');
    }
    if (ctx.lab === 'vehicle') {
      add('Frame inspection', 'Check every weld for full penetration and cracks; check the frame is straight on a flat table.', `${d.rail} × ${d.wall} mm ${R.matl ? R.matl.name.toLowerCase() : ''} rails, ${d.wb} m wheelbase.`);
      add('Static frame load', `Load the frame at the seat/pack area with ${Math.round((R.mass || 0) * 2)} kg (about 2 g) and measure sag at mid-span.`, 'No permanent bend after unloading.');
      if (d.pt === 'ev') add('Wheel-off-ground spin', 'With the drive wheel lifted, check throttle response, brake cut-offs and that the motor turns the right way.', 'Smooth from zero; cuts out when either brake lever is pulled.');
      add('Range loop', `Ride or drive a flat loop at about ${R.body ? R.body.vr : 40} km/h with ${R.body ? R.body.payload : 90} kg aboard until the BMS cuts out.`, `About ${r(R.range || 0, 0)} km predicted. Log speed, voltage and current.`);
      add('Brakes', 'Stop from top speed five times in a row.', 'Straight stops; no fade.');
    }
    if (ctx.lab === 'engine' && d.type === 'motor') {
      add('No-load spin', 'Spin up with no load at a low current limit; check direction, noise and phase currents.', 'Even, quiet rotation; no hot spots.');
      add('Torque and power', 'On a dyno, or by towing a known load, measure torque at low speed and power near base speed.', `About ${r(R.peakTq, 0)} Nm and ${r(R.peakKw, 1)} kW predicted.`);
      add('Temperature rise', `Run at the continuous rating (${r(R.contKw, 1)} kW) for 10 minutes with a thermocouple on the windings.`, 'Windings stay under 120 °C (class F insulation is 155 °C).');
    }
    if (ctx.lab === 'drone') {
      const n = R.nMot || 4;
      add('Thrust stand (props on, motor bolted down)', 'Measure thrust, current and rpm at 50%, 75% and 100% throttle for one motor + prop.', `Up to about ${r((R.thrustKg || 0) / n, 2)} kg per rotor; hover needs ${r((R.mass || 0) / n, 2)} kg each.`);
      add('Bench check (props OFF)', 'Calibrate the ESCs, check every motor spins the right way, check failsafe on radio loss.', 'Motors stop on failsafe.');
      add('Arm stiffness', `Hang ${r(3 * (R.mass || 0) / n, 2)} kg (3 g) from each arm tip and measure the deflection.`, 'No cracking; tip deflection under 2% of the arm length.');
      add('Tethered hover', 'Hover 1 m up on a tether for 60 s; log current.', `About ${r(R.hoverW || 0, 0)} W, ${r((R.hoverW || 0) / (R.vnom || 1), 1)} A at ${r(R.vnom || 0, 1)} V.`);
      add('Endurance', 'Hover until the pack reaches the landing voltage (3.5 V per cell for LiPo).', `About ${r(R.enduranceMin || 0, 1)} min predicted.`);
      if ((R.n || n) >= 6) add('Motor-out (tethered)', 'Cut one motor in the flight controller while hovering in a tether.', 'Holds attitude and lands under control.');
    }
    L.push('TESTS');
    steps.forEach((s, i) => { L.push(`${i + 1}. ${s.title}`, `   How: ${s.how}`, `   Expect: ${s.expect}`); });
    if (ctx.tests && ctx.tests.length) {
      L.push('', `STRESS-TEST PREDICTIONS TO CHECK${hot ? ` (heat tests at ${hot} °C)` : ''}`);
      for (const t of ctx.tests) L.push(`- ${t.name}: ${t.headline} [${STATUS[t.status] || t.status}]`);
      L.push('A difference over 15% between prediction and measurement means the model needs a correction factor (Phase 6).');
    } else L.push('', 'Run VEDA\'s stress tests before building; their predictions belong in this plan.');
    L.push('', 'Record the result of every step. Do not move to the next step after a failure.');
    return L.join('\n') + '\n';
  }

  /* ---------------------------------------------------------------- assembly guide (cylindrical-cell packs) */
  function assemblyGuide(ctx) {
    const pk = ctx.pick || {}, real = pk.real || {}, c = real.cellPart, d = ctx.d;
    if (ctx.lab !== 'battery' || !c || !/^c\d/.test(c.format || d.format)) return null;
    const role = (re) => (pk.items || []).find(i => re.test(i.role) && i.id);
    const bms = role(/^BMS/), fuse = role(/fuse/i), strip = role(/interconnect/i), lead = role(/leads/i), conn = role(/connector/i), chg = role(/charger/i);
    const S = real.s, Pp = real.p, n = S * Pp, L = [], step = [];
    const add = (title, ...lines) => step.push([title, lines]);
    L.push(`VEDA ASSEMBLY GUIDE: ${ctx.title}`, `${S}S${Pp}P ${c.mfr} ${c.pn} · ${r(real.vnom, 1)} V nominal, ${r(real.vfull, 1)} V full · ${r(real.ah, 1)} Ah · ${r(real.kwh, 2)} kWh · ${n} cells`, `Generated ${ctx.date} by VEDA Design. ${CONCEPT}`, '');
    L.push('READ THIS FIRST', SAFETY,
      'Work on a non-flammable bench (metal or ceramic tile), outdoors or in a ventilated room with the door clear. Keep a metal bucket of dry sand and a fire blanket within reach.',
      'Wear safety glasses and cotton clothes. Take off rings, watches and bracelets: a ring across two cell groups welds itself to your finger.',
      'Wrap the metal of every tool in insulating tape. Cover the cells you are not working on with a sheet of fish paper or cardboard.',
      `A ${S}S pack is ${r(real.vfull, 0)} V at full charge: ${real.vfull > 60 ? 'above 60 V DC, a shock hazard. Treat every bare part as live.' : 'below the 60 V DC touch-safe limit, but a short still releases hundreds of amps, melts tools and starts fires.'}`,
      'If a cell gets hot, hisses, swells or smokes: step away, cover it with sand from a distance, and let it burn out outdoors. Do not breathe the smoke.', '');
    L.push('TOOLS',
      '- Capacitor or battery spot welder for nickel strip (never solder directly onto cells: the heat damages them).',
      '- Multimeter, and an internal-resistance meter (AC 1 kHz type) for the incoming check.',
      '- A cell charger/analyser that measures capacity, or a current-limited bench power supply and an electronic load.',
      '- Insulated tools, Kapton tape, fish-paper insulator rings and sheets, heat-shrink, hot glue or silicone, a crimper for the main connector.',
      '- At least one thermocouple logger (or the BMS app) that saves time, temperature, voltage and current as CSV.', '');
    L.push('PARTS (from the build pack BOM)', `- ${n} × ${c.mfr} ${c.pn} (buy about 10% spare: ${Math.ceil(n * 1.1)}).`,
      ...(pk.items || []).filter(i => i.id && !/^Cells$/.test(i.role)).map(i => `- ${i.role}: ${i.mfr} ${i.pn}${i.spec ? ` (${i.spec})` : ''}, ${i.qty} ${i.unit}.`), '');
    add('Buy genuine cells', `Buy from the maker's authorised distributor or a seller who shows the maker's test documents. Fakes and re-wrapped used cells are common.`,
      `Check every cell: ${c.g} g (±2 g), the maker's printed code and an undamaged wrap and top insulator. Reject anything lighter, re-wrapped or dented.`);
    add('Incoming check (every cell)', 'Write a number on each cell. Measure and log its open-circuit voltage and internal resistance.',
      'Reject any cell more than 0.05 V or 20% resistance from the median. Charge them all to the same storage voltage (about 3.6 V) before building.',
      'Optional but best: measure the capacity of each cell, then build groups with equal total capacity.');
    add(`Lay out ${S} groups of ${Pp}`, `Snap the cells into the spacers: ${Pp} cells side by side form one parallel group (all positive ends up), and the next group is flipped (positive ends down).`,
      'Sort the cells so every group has the same total capacity within 1%. Number the groups 1 to ' + S + ' from the pack negative (B−) to the pack positive (B+).',
      d.barrier ? 'Put fire-barrier sheets (mica or ceramic paper) between groups as VEDA designed it: the runaway test assumes them.' : 'No fire barriers in this design: VEDA\'s runaway test shows how far heat spreads. Add mica sheets between groups if you can.');
    add('Insulate before welding', 'Stick a fish-paper ring on every positive end (it stops the strip touching the negative can rim, which is the most common pack short).',
      'Lay fish-paper or Kapton under every strip that crosses a cell edge.');
    add('Spot-weld the strip', `Use ${strip ? `${strip.pn} (${strip.spec})` : 'pure nickel strip, not nickel-plated steel (a magnet test: pure nickel is only weakly magnetic)'}.`,
      'First weld a few test strips onto a spare cell and pull them off: a good weld tears the strip, not the weld. Adjust the welder until it does.',
      'Weld the parallel links first (each group), then the series links between groups. Two or three welds per cell end. Never weld with the BMS connected.',
      `After every series link, measure from B− to the new link: it should rise by about ${r(c.v, 1)} V each time. Stop if a reading is wrong.`);
    add('Main fuse and leads', `Put the main fuse ${fuse ? `(${fuse.pn})` : ''} on the B+ side, as close to the cells as you can: it is what stops a crushed lead from becoming a fire.`,
      `Main leads: ${lead ? lead.pn : 'silicone wire sized for the current'}; connector: ${conn ? conn.pn : 'a rated DC connector'}. Crimp, then heat-shrink every joint. Solder only to the strip tabs, never to a cell.`);
    add('Temperature sensors', 'Put the BMS temperature sensor on a cell in the middle of the pack (the hottest place in VEDA\'s heat tests). Add a thermocouple next to it for logging.',
      'For AIS-156 type approval, practitioners read the standard as at least four temperature sensors spread over the pack; check the official text.');
    add('Balance leads, then the BMS (last)', `Leave the BMS ${bms ? `(${bms.pn})` : ''} unplugged. Solder its balance wires to the strip of each group: B− first, then the top of group 1, group 2 … group ${S}.`,
      `With the plug still out, measure every pin of the balance plug against B−: the readings must rise by about ${r(c.v, 1)} V per pin, in order. A wrong order destroys the BMS and can short a group.`,
      'Connect the BMS main wires as its manual says (usually B− to the pack negative, P− to the load and charger), then plug in the balance lead last.');
    add('Wrap and enclose', 'Insulating board on top and bottom, foam padding so the cells cannot move, then a heat-shrink sleeve over the whole pack.',
      `Mount it in the enclosure (${ctx.R && ctx.R.ip ? ctx.R.ip.name : 'sealed'} seals as designed), with strain relief on every wire where it leaves the box.`);
    add('First power-up', `Measure the pack voltage at the connector: about ${r(S * 3.6, 1)} V at storage charge. Check that P− and B− behave as the BMS manual says.`,
      'Measure insulation from each pole to the enclosure. Any reading other than open circuit means a wire or strip is touching metal: open the pack and fix it.');
    add('First charge (stay with it)', `Charge on a concrete floor, away from anything that burns. Use a current-limited supply set to ${r(real.vfull, 1)} V and about 1 A, or the ${chg ? chg.pn : 'matching CC/CV charger'}.`,
      'Watch group voltages in the BMS app: they should stay within 0.05 V of each other. Feel for warm spots every 10 minutes. Stop if any group runs ahead.');
    add('Capacity and heat test, logged', `Discharge at about 0.2C (${r(real.ah * 0.2, 1)} A) to the cut-off while logging time_s, cell_temp_C, pack_voltage_V, pack_current_A and ambient_C as CSV (the column names the sim-to-real panel reads).`,
      `Pass: about ${r(real.ah, 1)} Ah (${r(real.kwh, 2)} kWh) or more than 95% of it. Then repeat the hill-climb and charge tests from the test plan.`);
    add('Close the loop with VEDA', 'Open this design in VEDA, go to "Measured data (sim-to-real)" and import the CSV. VEDA compares its prediction with your thermometer and fits its correction factors.',
      'Keep the CSV: it is the first entry of the model\'s use history.');
    add('Before you ride, sell or ship', 'For your own bicycle: check local rules (in India, an e-bike with a motor up to 250 W and a top speed up to 25 km/h is usually exempt from registration; check the current rules).',
      'To ship by air, sea, road or rail it needs a UN 38.3 test report. To sell as an Indian L-category vehicle pack it needs AIS-156 type approval from a test agency such as ARAI or ICAT. VEDA\'s standards pre-check lists what to fix first.');
    step.forEach(([t, lines], i) => { L.push(`${i + 1}. ${t}`); for (const x of lines) L.push('   ' + x); L.push(''); });
    L.push('Do not move to the next step after a wrong reading. A pack that has been dropped hard, crushed, soaked or over-heated is scrap: keep it outdoors on sand, away from buildings, and take it to a lithium-battery recycler. Never put cells in household waste.');
    return L.join('\n') + '\n';
  }

  /* ---------------------------------------------------------------- CAD (Python + CadQuery) */
  const PY_HEAD = (ctx, what) => `"""VEDA Design CAD: ${ctx.title.replace(/"/g, "'")}
${what}
Concept geometry for layout, enclosure and frame sizing. Not a manufacturing drawing.

Run:   pip install cadquery
       python ${slug(ctx.title)}-cad.py
Output: ${slug(ctx.title)}.step (open it in FreeCAD, Fusion 360, Onshape or any CAD tool).
"""
import cadquery as cq

NAME = "${slug(ctx.title)}"
`;
  /* items per row for a roughly 2:1 layout, with rows filled evenly */
  const perRow = (n, guess) => { const rows = Math.ceil(n / Math.max(1, Math.ceil(guess))); return Math.ceil(n / rows); };
  function cadPack(ctx) {
    const real = ctx.pick.real || {}, c = real.cellPart;
    if (!c || !real.s) return null;
    const head = PY_HEAD(ctx, `Battery pack: ${real.s}S${real.p}P of ${c.mfr} ${c.pn}, in an aluminium enclosure.`);
    if (c.box) {
      return head + `
S, P = ${real.s}, ${real.p}                  # cells in series, in parallel
CELL = (${c.box[1]}, ${c.box[0]}, ${c.box[2]})   # mm: thickness, width, height (${c.pn})
GAP = 1.0                     # mm insulation sheet between cells
WALL, CLEAR = 3.0, 15.0       # mm enclosure wall, space for busbars, BMS and wiring
PER_ROW = ${perRow(real.s * real.p, Math.sqrt(2 * real.s * real.p * c.box[0] / c.box[1]))}                  # cells per row: about twice as wide as deep

n = S * P
rows = (n + PER_ROW - 1) // PER_ROW
per = min(n, PER_ROW)
cells = cq.Workplane("XY")
for k in range(n):
    i, j = k % per, k // per
    cells = cells.add(cq.Workplane("XY").box(*CELL, centered=False).translate((i * (CELL[0] + GAP), j * (CELL[1] + GAP), 0)).val())
X, Y, Z = per * (CELL[0] + GAP), rows * (CELL[1] + GAP), CELL[2]
outer = cq.Workplane("XY").box(X + 2 * (WALL + CLEAR), Y + 2 * (WALL + CLEAR), Z + 2 * (WALL + CLEAR)).translate((X / 2, Y / 2, Z / 2))
inner = cq.Workplane("XY").box(X + 2 * CLEAR, Y + 2 * CLEAR, Z + 2 * CLEAR).translate((X / 2, Y / 2, Z / 2))
enclosure = outer.cut(inner)

assy = cq.Assembly(name=NAME)
assy.add(cells, name="cells", color=cq.Color(0.15, 0.45, 0.85))
assy.add(enclosure, name="enclosure", color=cq.Color(0.75, 0.75, 0.78, 0.35))
assy.save(NAME + ".step")
print("wrote", NAME + ".step", "| enclosure outside (mm):", round(X + 2 * (WALL + CLEAR)), "x", round(Y + 2 * (WALL + CLEAR)), "x", round(Z + 2 * (WALL + CLEAR)))
`;
    }
    return head + `
S, P = ${real.s}, ${real.p}                  # cells in series, in parallel
CELL_D, CELL_L = ${c.dia}, ${c.len}       # mm (${c.pn})
GAP = 1.0                     # mm between cells (plastic spacers)
WALL, CLEAR = 2.5, 10.0       # mm enclosure wall, space for strips, BMS and wiring
GROUPS_PER_ROW = ${perRow(real.s, Math.sqrt(2 * real.s * real.p))}           # series groups side by side, folding into rows: about twice as wide as deep

rows = (S + GROUPS_PER_ROW - 1) // GROUPS_PER_ROW
per = min(S, GROUPS_PER_ROW)
pitch = CELL_D + GAP
pts = []
for g in range(S):
    gx, gy = g % per, g // per
    for k in range(P):
        pts.append(((gx + 0.5) * pitch, (gy * P + k + 0.5) * pitch))
cells = cq.Workplane("XY").pushPoints(pts).circle(CELL_D / 2).extrude(CELL_L)
X, Y, Z = per * pitch, rows * P * pitch, CELL_L
SPACERS = S * P <= 600         # drilling thousands of holes is slow; big packs get the cells and enclosure only
if SPACERS:
    spacer = (cq.Workplane("XY").box(X, Y, 6, centered=False)
              .faces(">Z").workplane(centerOption="ProjectedOrigin").pushPoints(pts).hole(CELL_D))
    spacers = spacer.translate((0, 0, 4)).add(spacer.translate((0, 0, CELL_L - 10)).val())
outer = cq.Workplane("XY").box(X + 2 * (WALL + CLEAR), Y + 2 * (WALL + CLEAR), Z + 2 * (WALL + CLEAR)).translate((X / 2, Y / 2, Z / 2))
inner = cq.Workplane("XY").box(X + 2 * CLEAR, Y + 2 * CLEAR, Z + 2 * CLEAR).translate((X / 2, Y / 2, Z / 2))
enclosure = outer.cut(inner)

assy = cq.Assembly(name=NAME)
assy.add(cells, name="cells", color=cq.Color(0.15, 0.45, 0.85))
if SPACERS:
    assy.add(spacers, name="spacers", color=cq.Color(0.2, 0.2, 0.2))
assy.add(enclosure, name="enclosure", color=cq.Color(0.75, 0.75, 0.78, 0.35))
assy.save(NAME + ".step")
print("wrote", NAME + ".step", "| enclosure outside (mm):", round(X + 2 * (WALL + CLEAR)), "x", round(Y + 2 * (WALL + CLEAR)), "x", round(Z + 2 * (WALL + CLEAR)))
`;
  }

  function cadDrone(ctx) {
    const d = ctx.d, R = ctx.R, n = R.n || 4, vtol = d.config === 'vtol';
    const m = (ctx.pick.real || {}).motorPart, mW = m ? m.maxW : d.motorW;
    const motorD = r(Math.max(18, 28 * Math.pow(mW / 250, 0.35)), 0);
    return PY_HEAD(ctx, `${R.cfg ? R.cfg.name : 'Multirotor'} frame: ${n} arms, ${d.frame} m motor to motor, ${d.propD} in props.`) + `
N = ${n}                       # arms (lift rotors)
FRAME = ${r(d.frame * 1000, 0)}            # mm motor-to-motor diameter
ARM_D, ARM_WALL = ${d.armD}, ${d.armWall}   # mm arm tube (${d.armMat})
PROP_D = ${r(d.propD * 25.4, 0)}            # mm propeller diameter
MOTOR_D, MOTOR_H = ${motorD}, ${r(motorD * 0.6, 0)}    # mm motor envelope (estimate)
PLATE_R = max(40.0, FRAME * 0.14)     # mm centre plate radius
PLATE_T = 3.0
VTOL = ${vtol ? 'True' : 'False'}
SPAN = ${r((d.span || 0) * 1000, 0)}             # mm wing span (VTOL only)
DISC_D = ${r((R.discD || 0) * 1000, 0)}           # mm disc shell diameter (disc VTOL only)
DISC_T = ${r((R.discT || 0) * 1000, 0)}           # mm disc shell thickness

R = FRAME / 2
assy = cq.Assembly(name=NAME)
plate = cq.Workplane("XY").polygon(max(N, 6), 2 * PLATE_R).extrude(PLATE_T)
assy.add(plate, name="top_plate", color=cq.Color(0.1, 0.1, 0.1))
assy.add(plate.translate((0, 0, -ARM_D - PLATE_T)), name="bottom_plate", color=cq.Color(0.1, 0.1, 0.1))
for k in range(N):
    a = (360.0 / N) * k + (45.0 if VTOL else 0.0)
    L = R - PLATE_R * 0.6
    tube = (cq.Workplane("YZ").circle(ARM_D / 2).circle(ARM_D / 2 - ARM_WALL).extrude(L)
            .translate((PLATE_R * 0.6, 0, -ARM_D / 2)).rotate((0, 0, 0), (0, 0, 1), a))
    assy.add(tube, name=f"arm_{k + 1}", color=cq.Color(0.2, 0.2, 0.22))
    motor = cq.Workplane("XY").circle(MOTOR_D / 2).extrude(MOTOR_H).translate((R, 0, 0)).rotate((0, 0, 0), (0, 0, 1), a)
    assy.add(motor, name=f"motor_{k + 1}", color=cq.Color(0.8, 0.45, 0.1))
    disc = cq.Workplane("XY").circle(PROP_D / 2).extrude(1.0).translate((R, 0, MOTOR_H + 8)).rotate((0, 0, 0), (0, 0, 1), a)
    assy.add(disc, name=f"prop_disc_{k + 1}", color=cq.Color(0.6, 0.8, 1.0, 0.25))
battery = cq.Workplane("XY").box(PLATE_R * 1.2, PLATE_R * 0.7, 45).translate((0, 0, -ARM_D - PLATE_T - 25))
assy.add(battery, name="battery", color=cq.Color(0.9, 0.7, 0.1))
if VTOL and SPAN > 0:
    chord = SPAN / 9.0
    wing = cq.Workplane("XY").box(chord, SPAN, chord * 0.12).translate((0, 0, PLATE_T + 20))
    assy.add(wing, name="wing", color=cq.Color(0.85, 0.85, 0.9))
if DISC_D > 0:
    shell = cq.Workplane("XY").circle(DISC_D / 2).extrude(DISC_T).translate((0, 0, -DISC_T / 2))
    for k in range(N):
        a = __import__("math").radians((360.0 / N) * k)
        hole = cq.Workplane("XY").circle(PROP_D / 2 * 1.05).extrude(DISC_T * 3).translate((R * __import__("math").cos(a), R * __import__("math").sin(a), -DISC_T * 1.5))
        shell = shell.cut(hole)
    assy.add(shell, name="disc_shell", color=cq.Color(0.75, 0.8, 0.85, 0.6))
assy.save(NAME + ".step")
gap = 2 * R * __import__("math").sin(__import__("math").pi / N) - PROP_D
print("wrote", NAME + ".step", "| gap between neighbouring prop tips (mm):", round(gap))
`;
  }

  function cadFrame(ctx) {
    const d = ctx.d, R = ctx.R, b = R.body || {};
    const bike = !!b.bike, track = bike ? 0.22 : (b.track || 1.5) * 0.6;
    return PY_HEAD(ctx, `${b.name || 'Vehicle'} ladder frame: two ${d.rail} × ${d.wall} mm rails, ${d.wb} m wheelbase.`) + `
RAIL, WALL = ${d.rail}, ${d.wall}            # mm square tube
WHEELBASE = ${r(d.wb * 1000, 0)}           # mm
RAIL_GAP = ${r(track * 1000, 0)}            # mm between rail centre lines
OVERHANG = ${bike ? 150 : 650}             # mm past each axle
CROSS = ${bike ? 4 : 5}                  # cross members
WHEEL_D = ${bike ? 300 : 650}             # mm, reference only
PACK = (${r(Math.min(d.wb * 600, 1800), 0)}, ${r(Math.max(150, track * 1000 - d.rail - 20), 0)}, ${bike ? 120 : 110})   # mm battery box between the rails (estimate)
EV = ${d.pt === 'ev' ? 'True' : 'False'}

def tube(length):
    return cq.Workplane("YZ").rect(RAIL, RAIL).rect(RAIL - 2 * WALL, RAIL - 2 * WALL).extrude(length)

L = WHEELBASE + 2 * OVERHANG
assy = cq.Assembly(name=NAME)
for side in (-1, 1):
    assy.add(tube(L).translate((-OVERHANG, side * RAIL_GAP / 2, 0)), name=f"rail_{'left' if side < 0 else 'right'}", color=cq.Color(0.55, 0.57, 0.6))
for k in range(CROSS):
    x = -OVERHANG + RAIL / 2 + k * (L - RAIL) / (CROSS - 1)
    span = RAIL_GAP - RAIL
    cross = cq.Workplane("XY").box(RAIL, span, RAIL).cut(cq.Workplane("XY").box(RAIL - 2 * WALL, span + 2, RAIL - 2 * WALL)).translate((x, 0, 0))
    assy.add(cross, name=f"cross_{k + 1}", color=cq.Color(0.45, 0.47, 0.5))
for i, x in enumerate((0, WHEELBASE)):
    wheel = cq.Workplane("XZ").circle(WHEEL_D / 2).extrude(60).translate((x, -RAIL_GAP / 2 - 80, WHEEL_D / 2 - RAIL))
    assy.add(wheel, name=f"wheel_ref_{i + 1}", color=cq.Color(0.1, 0.1, 0.1, 0.4))
if EV:
    pack = cq.Workplane("XY").box(*PACK).translate((WHEELBASE / 2, 0, -PACK[2] / 2 - RAIL / 2))
    assy.add(pack, name="battery_box", color=cq.Color(0.15, 0.45, 0.85, 0.6))
assy.save(NAME + ".step")
print("wrote", NAME + ".step", "| rail length (mm):", L, "x 2")
`;
  }

  function cadMotor(ctx) {
    const d = ctx.d;
    return PY_HEAD(ctx, `Electric motor envelope: ${d.od} mm stator, ${d.stack} mm stack.`) + `
STATOR_D, STACK = ${d.od}, ${d.stack}     # mm
HOUSING = 12.0                    # mm wall around the stator, cooling included (estimate)
SHAFT_D = max(12.0, STATOR_D * 0.12)

housing = cq.Workplane("XY").circle(STATOR_D / 2 + HOUSING).extrude(STACK + 2 * HOUSING)
stator = cq.Workplane("XY").circle(STATOR_D / 2).circle(STATOR_D * 0.33).extrude(STACK).translate((0, 0, HOUSING))
shaft = cq.Workplane("XY").circle(SHAFT_D / 2).extrude(STACK + 2 * HOUSING + 60).translate((0, 0, -30))
flange = cq.Workplane("XY").rect(STATOR_D + 2 * HOUSING + 30, STATOR_D + 2 * HOUSING + 30).extrude(8).translate((0, 0, -8))
assy = cq.Assembly(name=NAME)
assy.add(housing.cut(stator), name="housing", color=cq.Color(0.6, 0.62, 0.66, 0.5))
assy.add(stator, name="stator", color=cq.Color(0.72, 0.45, 0.2))
assy.add(shaft, name="shaft", color=cq.Color(0.3, 0.3, 0.3))
assy.add(flange, name="flange", color=cq.Color(0.5, 0.5, 0.5))
assy.save(NAME + ".step")
print("wrote", NAME + ".step")
`;
  }

  function cadScript(ctx) {
    if (ctx.lab === 'battery') return cadPack(ctx);
    if (ctx.lab === 'drone') return cadDrone(ctx);
    if (ctx.lab === 'vehicle') return cadFrame(ctx);
    if (ctx.lab === 'engine' && ctx.d.type === 'motor') return cadMotor(ctx);
    return null;
  }

  /* ---------------------------------------------------------------- design JSON (Phase 5 input) */
  function designJson(ctx) {
    return {
      schema: 'veda-design/1', generator: VTAG, vedaVersion: Ver ? Ver.VERSION : null, created: ctx.date, fidelity: 'concept estimate', title: ctx.title, lab: ctx.lab, goal: ctx.goal || null,
      climate: ctx.env && ctx.env.hot ? { ambientC: ctx.env.hot } : null, design: ctx.d,
      results: Object.fromEntries((ctx.metrics || []).map(m => [m.key, m.value])),
      checks: ctx.checks || [], stressTests: ctx.tests || [],
      basis: (root.Forge && root.Forge.basis) ? root.Forge.basis(ctx.lab) : null,
      parts: ctx.pick ? { totalUsd: ctx.pick.totalUsd, totalInr: ctx.pick.totalInr, verdict: ctx.pick.verdict, real: Object.fromEntries(Object.entries(ctx.pick.real || {}).filter(([k]) => !/Part$/.test(k))), items: ctx.pick.items } : null,
      // what the Phase 5 solvers will check (verify/run.py reads this block); key matches web/verified/<key>.json
      verification: Verify ? { status: 'not verified', key: Verify.key(ctx.lab, ctx.d, ctx.env), cases: Verify.cases(ctx.lab, ctx.d, ctx.R, ctx.env) }
        : { status: 'not verified', key: null, cases: [] },
    };
  }

  /* assumptions and sources behind the numbers (Forge.basis), so the printed sheet says what it rests on */
  function basisHtml(ctx) {
    const F = (root.Forge && root.Forge.basis) ? root.Forge : (typeof require !== 'undefined' ? (() => { try { return require('../forge/forge-core.js'); } catch (e) { return null; } })() : null);
    if (!F || !F.basis) return '';
    const bs = F.basis(ctx.lab);
    if (!bs.assumptions.length && !bs.sources.length) return '';
    return `<h2>Model assumptions and sources</h2>
${bs.assumptions.length ? `<table><tr><th>Assumption</th><th>Value</th><th>Why</th></tr>${bs.assumptions.map(a => `<tr><td>${esc(a.label)}</td><td>${esc(a.value)}${a.unit ? ' ' + esc(a.unit) : ''}</td><td>${esc(a.why)}</td></tr>`).join('')}</table>` : ''}
<table><tr><th>Data</th><th>Confidence</th><th>Where it comes from</th></tr>${bs.sources.map(s => `<tr><td>${esc(s.table)}</td><td>${esc(s.conf)}</td><td>${esc(s.basis)}</td></tr>`).join('')}</table>`;
  }

  /* ---------------------------------------------------------------- spec sheet (HTML, print to PDF) */
  function specSheet(ctx, files = {}) {
    const pk = ctx.pick, dot = (s) => `<span class="st ${s}">${STATUS[s] || s}</span>`;
    const rows = (list, f) => list.map(f).join('');
    const svg = files.svg || wiringSvg(ctx);
    const plan = files.plan || testPlan(ctx);
    return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(ctx.title)}: spec sheet</title>
<style>
html{background:#fff;color-scheme:light}
body{font:13px/1.45 Arial,Helvetica,sans-serif;color:#1b2631;background:#fff;margin:0 auto;padding:18px;max-width:960px}
h1{font-size:22px;margin:0 0 2px}h2{font-size:15px;margin:22px 0 8px;border-bottom:2px solid #2a5d8a;padding-bottom:3px;color:#2a5d8a}
.sub{color:#566573;margin:0 0 10px}.badge{display:inline-block;border:1.5px solid #b9770e;color:#b9770e;border-radius:5px;padding:2px 8px;font-weight:bold;font-size:11px;letter-spacing:.06em}
table{border-collapse:collapse;width:100%;margin:4px 0}td,th{border:1px solid #d5dbdb;padding:5px 7px;text-align:left;vertical-align:top}th{background:#eaf2f8}
.num{text-align:right;white-space:nowrap}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px}
.k{border:1px solid #d5dbdb;border-radius:6px;padding:6px 8px}.k span{display:block;color:#566573;font-size:11px}.k b{font-size:16px}
.st{font-weight:bold;font-size:11px;padding:1px 6px;border-radius:4px;white-space:nowrap}.st.ok{background:#d5f5e3;color:#1e8449}.st.warn{background:#fdebd0;color:#9c640c}.st.fail{background:#fadbd8;color:#c0392b}.st.idle{background:#eaecee;color:#566573}
.safety{border:2px solid #c0392b;background:#fdedec;padding:10px 12px;border-radius:8px;margin:14px 0}
pre{white-space:pre-wrap;font:12px/1.45 Consolas,Menlo,monospace;background:#f8f9f9;border:1px solid #d5dbdb;padding:10px;border-radius:6px}
.svg{overflow-x:auto;border:1px solid #d5dbdb;border-radius:6px}.svg svg{max-width:100%;height:auto}
.small{font-size:11px;color:#566573}
@media print{body{padding:0}h2{break-after:avoid}table,.svg{break-inside:avoid}.noprint{display:none}}
</style></head><body>
<p class="noprint small">Use your browser's Print command and choose "Save as PDF" to keep this as a PDF.</p>
<h1>${esc(ctx.title)}</h1>
<p class="sub">${esc(ctx.labName)} · generated ${esc(ctx.date)} by VEDA Design · <span class="badge">CONCEPT ESTIMATE</span></p>
${ctx.goal ? `<p><b>Mission:</b> ${esc(ctx.goal)}</p>` : ''}
<p class="small">${esc(CONCEPT)}</p>
<div class="safety"><b>⚠ Safety.</b> ${esc(SAFETY)}</div>
<h2>Key numbers</h2>
<div class="grid">${rows(ctx.metrics || [], m => `<div class="k"><span>${esc(m.label)}</span><b>${esc(m.text)}</b></div>`)}</div>
<h2>Design</h2>
<table><tbody>${rows(ctx.params || [], p => `<tr><td>${esc(p.label)}</td><td>${esc(p.text)}</td></tr>`)}</tbody></table>
<h2>Design checks</h2>
<table><tbody>${rows(ctx.checks || [], c => `<tr><td>${dot(c.status)}</td><td><b>${esc(c.name)}</b><br>${esc(c.detail)}</td></tr>`)}</tbody></table>
<h2>Stress tests${ctx.env && ctx.env.hot ? ` (heat tests at ${ctx.env.hot} °C)` : ''}</h2>
${ctx.tests && ctx.tests.length ? `<table><tbody>${rows(ctx.tests, t => `<tr><td>${dot(t.status)}</td><td><b>${esc(t.name)}</b>: ${esc(t.headline)}<br><span class="small">${esc(t.detail || '')}</span></td></tr>`)}</tbody></table>` : '<p>Not run yet. Run the stress tests in VEDA before building.</p>'}
${basisHtml(ctx)}
<h2>Real parts and cost</h2>
${pk && pk.items.length ? `<table><thead><tr><th>Part</th><th>Qty</th><th class="num">USD</th><th class="num">INR</th><th>Fit</th><th>Source</th></tr></thead><tbody>
${rows(pk.items, i => `<tr><td><b>${esc(i.role)}</b><br>${esc(i.mfr)} ${esc(i.pn)}${i.spec ? `<br><span class="small">${esc(i.spec)}</span>` : ''}${i.why ? `<br><span class="small">${esc(i.why)}</span>` : ''}</td><td class="num">${esc(i.qty)} ${esc(i.unit)}</td><td class="num">${money(i.totalUsd)}</td><td class="num">${rupees(i.totalUsd * pk.fx)}</td><td>${dot(i.fit)}</td><td class="small">${esc(i.conf)}: ${esc(i.source)}</td></tr>`)}
<tr><th>Total (approximate)</th><th></th><th class="num">${money(pk.totalUsd)}</th><th class="num">${rupees(pk.totalInr)}</th><th>${dot(pk.verdict)}</th><th class="small">INR at ${pk.fx} per USD</th></tr></tbody></table>
<h2>Real-parts checks</h2>
<table><tbody>${rows(pk.checks, c => `<tr><td>${dot(c.status)}</td><td><b>${esc(c.name)}</b><br>${esc(c.detail)}</td></tr>`)}</tbody></table>
<p class="small">Prices are approximate retail for small quantities. Check every datasheet and a current price before buying.</p>` : '<p>No parts mapping for this design.</p>'}
${svg ? `<h2>Wiring diagram</h2><div class="svg">${svg.replace(/^<svg[^>]*?width="\d+" height="\d+"/, (m) => m.replace(/ width="\d+" height="\d+"/, ''))}</div>` : ''}
${assuranceHtml(ctx)}
<h2>Test plan</h2>
<pre>${esc(plan)}</pre>
<p class="small">${esc(VTAG)} · ${esc(ctx.title)} · ${esc(ctx.date)}</p>
</body></html>
`;
  }

  /* ---------------------------------------------------------------- standards, DFMEA and model credibility */
  const PRE = { likely: 'ok', risk: 'warn', fail: 'fail', missing: 'fail', lab: 'idle', supplier: 'idle' };
  function assuranceHtml(ctx) {
    if (!As || !ctx.tests || !ctx.tests.length) return '';
    const rows = (list, f) => list.map(f).join('');
    const mc = ctx.mc, f1 = (x, dp) => (x == null || !isFinite(x) ? '—' : (+x).toFixed(dp));
    const uncHtml = mc && mc.ok ? `<h2>Uncertainty bands</h2><p class="small">Monte Carlo, ${mc.n} runs${mc.calibrated ? ', narrowed by a measured calibration' : ''}. ${esc(mc.source)}</p>
<table><thead><tr><th>Result</th><th class="num">Concept</th><th class="num">90% band</th></tr></thead><tbody>
${rows(mc.metrics, m => `<tr><td>${esc(m.label)}</td><td class="num">${f1(m.nominal, m.dp)} ${esc(m.unit)}</td><td class="num">${f1(m.p5, m.dp)}–${f1(m.p95, m.dp)} ${esc(m.unit)}</td></tr>`)}
${rows(mc.tests.filter(t => t.temp), t => `<tr><td>${esc(t.name)} (temperature)</td><td class="num">${f1(t.temp.nominal, 0)} °C</td><td class="num">${f1(t.temp.p5, 0)}–${f1(t.temp.p95, 0)} °C</td></tr>`)}
</tbody></table>
<p class="small">Stress tests that could go either way: ${esc(mc.tests.filter(t => t.pOk >= 0.05 && t.pOk < 0.95).map(t => `${t.name} (passes in ${Math.round(t.pOk * 100)}% of runs)`).join('; ') || 'none')}.</p>` : '';
    const p = As.precheck(ctx), f = As.dfmea(ctx), c = As.credibility(ctx);
    const badge = (st) => `<span class="st ${PRE[st] || ''}">${esc(As.STATUS[st])}</span>`;
    return `${uncHtml}<h2>Standards pre-check</h2><p class="small">${esc(p.disclaimer)}</p>
<table><thead><tr><th>Standard</th><th>Requirement</th><th>VEDA screen</th><th>How it was judged</th></tr></thead><tbody>
${rows(p.rows, x => `<tr><td><b>${esc(As.STANDARDS[x.std].name)}</b></td><td>${esc(x.item)}</td><td>${badge(x.status)}</td><td class="small">${esc(x.how)}</td></tr>`)}</tbody></table>
<p class="small">Sources: ${p.standards.map(s => `${esc(s.name)}: ${esc(s.src)} (${esc(s.url)})`).join('; ')}.</p>
<h2>Design FMEA</h2><p class="small">${esc(f.note)}</p>
<table><thead><tr><th>Failure mode</th><th>Effect</th><th class="num">S</th><th class="num">O</th><th class="num">D</th><th>AP</th><th>Recommended action</th></tr></thead><tbody>
${rows(f.rows, x => `<tr><td><b>${esc(x.mode)}</b><br><span class="small">${esc(x.cause)}</span></td><td>${esc(x.effect)}</td><td class="num">${x.S}</td><td class="num">${x.O}</td><td class="num">${x.D}</td><td><b>${x.AP}</b></td><td class="small">${esc(x.action)}</td></tr>`)}</tbody></table>
<h2>Model credibility</h2><p class="small">${esc(c.note)}</p>
<table><thead><tr><th>Factor</th><th>Level (0–4)</th><th>Evidence</th></tr></thead><tbody>
${rows(c.factors, x => `<tr><td><b>${esc(x.factor)}</b></td><td>${x.level} · ${esc(x.levelName)}</td><td class="small">${esc(x.evidence)}</td></tr>`)}</tbody></table>`;
  }

  /* ---------------------------------------------------------------- everything as files */
  function files(ctx) {
    const base = slug(ctx.title), out = [];
    if (Unc && ctx.Forge && !ctx.mc && ctx.tests && ctx.tests.length) ctx.mc = Unc.monteCarlo(ctx.Forge, ctx.lab, ctx.d, ctx.env || {}, { n: 300 });
    const svg = wiringSvg(ctx), plan = testPlan(ctx), cad = cadScript(ctx);
    out.push({ name: `${base}-spec-sheet.html`, mime: 'text/html', text: specSheet(ctx, { svg, plan }), label: 'Spec sheet (open, then print to PDF)' });
    if (ctx.pick && ctx.pick.items.length) out.push({ name: `${base}-bom.csv`, mime: 'text/csv', text: bomCsv(ctx), label: 'Bill of materials (CSV)' });
    if (svg) out.push({ name: `${base}-wiring.svg`, mime: 'image/svg+xml', text: svg, label: 'Wiring diagram (SVG)' });
    out.push({ name: `${base}-test-plan.txt`, mime: 'text/plain', text: plan, label: 'Test plan' });
    const guide = assemblyGuide(ctx);
    if (guide) out.push({ name: `${base}-assembly-guide.txt`, mime: 'text/plain', text: guide, label: 'Assembly guide (step by step)' });
    if (cad) out.push({ name: `${base}-cad.py`, mime: 'text/x-python', text: cad, label: 'CAD script (Python, makes STEP)' });
    if (As && ctx.tests && ctx.tests.length) {
      out.push({ name: `${base}-standards-precheck.csv`, mime: 'text/csv', text: '﻿' + As.precheckCsv(ctx), label: 'Standards pre-check (CSV)' });
      out.push({ name: `${base}-dfmea.csv`, mime: 'text/csv', text: '﻿' + As.dfmeaCsv(ctx), label: 'Design FMEA (CSV)' });
      out.push({ name: `${base}-traceability.csv`, mime: 'text/csv', text: '\ufeff' + As.traceCsv(ctx), label: 'Requirements traceability (CSV)' });
      out.push({ name: `${base}-credibility.txt`, mime: 'text/plain', text: As.credibilityText(ctx), label: 'Model credibility report' });
    }
    out.push({ name: `${base}-design.json`, mime: 'application/json', text: JSON.stringify(designJson(ctx), null, 2), label: 'Design data (JSON, for verification)' });
    return out;
  }

  /* ---------------------------------------------------------------- zip (stored, no compression) */
  let CRC = null;
  function crc32(bytes) {
    if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
    let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function zip(list, date = new Date(2026, 0, 1)) {
    const enc = new TextEncoder(), parts = [], central = []; let off = 0;
    const dosT = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1), dosD = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    for (const f of list) {
      const name = enc.encode(f.name), data = typeof f.text === 'string' ? enc.encode(f.text) : f.text, crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, dosT, true); h.setUint16(12, dosD, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
      h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, dosT, true); c.setUint16(14, dosD, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, list.length, true); e.setUint16(10, list.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    const all = parts.concat(central, [new Uint8Array(e.buffer)]), out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
    let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
    return out;
  }

  const BuildPack = { bomCsv, wiringSvg, testPlan, assemblyGuide, cadScript, designJson, specSheet, files, zip, crc32, slug, SAFETY };
  if (typeof module !== 'undefined' && module.exports) module.exports = BuildPack;
  else { root.VEDA = root.VEDA || {}; root.VEDA.BuildPack = BuildPack; }
})(typeof window !== 'undefined' ? window : globalThis);
