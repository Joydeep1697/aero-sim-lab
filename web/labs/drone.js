/* VEDA Design: Drone Lab plugin (quad, hexa, octo, VTOL quad-plane, disc VTOL). Physics: forge/drone-core.js (BEMT rotors + parts).
   This file adds the hologram (spinning props, arm stress colours, thrust vectors), the flight-time curve,
   lab tools and the offline vocabulary, and registers the lab with VEDA.Labs. */
(function (root) {
  'use strict';
  const need = (n, p) => root[n] || (typeof require === 'function' ? require(p) : null);
  let F = need('Forge', '../forge/forge-core.js');
  if (!F.LABS.drone) F = require('../forge/drone-core.js');
  if (!root.VEDA || !root.VEDA.Labs) require('../shared/lab-api.js');
  if (!root.VEDA.Holo) require('../shared/holo.js');
  const { Labs, Holo: Hl } = root.VEDA;
  const base = F.LABS.drone;

  /* view: { W, H, tests, testAt, now } */
  function draw(ctx, d, R, t, view) {
    const { W, H } = view, fmt = Hl.fmt, tests = view.tests || [], since = (view.now - view.testAt) / 1000;
    const find = (id) => tests.find(x => x.id === id);
    const heat = find('heat'), gust = find('gust'), mf = find('motorfail'), armT = find('arm');
    const vtol = d.config === 'vtol', n = R.n, Rp = R.R;
    const half = d.frame / 2, s = half / Math.SQRT2;
    const extent = vtol ? Math.max(d.span / 2, s + Rp) : R.duct ? R.discD / 2 : half + Rp;
    // fit the drone, its thrust arrows (up to ~0.8 x extent above) and three text lines between the title block and the buttons
    const narrow = W < 600, top = narrow ? 150 : 110, bottom = H - (narrow ? 150 : 84) - 56;
    const sc = Math.max(10, Math.min(W * (narrow ? 0.44 : 0.36), (bottom - top) / 1.8) / extent), cx = W / 2, cy = top + 1.3 * extent * sc;
    const below = cy + extent * sc * 0.5;
    const bob = Math.sin(t / 650) * 6, lean = gust ? Math.min(1, since / 1.2) * Math.min(28, gust.tilt) : 0;
    const P = (x, y, z = 0) => [cx + x * sc + lean * 0.6, cy + y * sc * 0.5 - z * sc - bob];
    // heat shimmer
    if (heat) { const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(W, H) * 0.7); g.addColorStop(0, 'rgba(255,120,40,.10)'); g.addColorStop(1, 'rgba(255,60,40,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
    // gust streaks
    if (gust) for (let i = 0; i < 18; i++) { const y = cy - H * 0.35 + (i * 53 % (H * 0.7)), x = ((t / 2 + i * 173) % (W + 200)) - 100; ctx.strokeStyle = 'rgba(180,230,255,.22)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 70, y); ctx.stroke(); }
    // ground shadow
    ctx.fillStyle = 'rgba(90,215,255,.06)'; ctx.beginPath(); ctx.ellipse(cx, cy + extent * sc * 0.5 + 40, extent * sc * 0.9, extent * sc * 0.18, 0, 0, 7); ctx.fill();

    // rotor positions (metres, x right, y toward the viewer)
    const rotors = [];
    if (vtol) { for (const [x, y] of [[-s, -s], [s, -s], [s, s], [-s, s]]) rotors.push({ x, y }); }
    else for (let i = 0; i < n; i++) { const a = (i + 0.5) * 2 * Math.PI / n - Math.PI / 2; rotors.push({ x: half * Math.cos(a), y: half * Math.sin(a) }); }
    const failed = mf ? (mf.failIdx || 0) : -1;
    const T1max = R.perf ? R.perf(1.225, R.vnom, R.W).T1 : R.W / n;
    const share = R.W / n, thrustOf = (i) => i === failed ? 0 : mf && mf.status !== 'fail' ? R.W / (n - 2) * (i === (failed + n / 2) % n ? 0.3 : 1) : share;

    // wing and fuselage (VTOL)
    if (vtol) {
      const c = R.S / d.span;
      ctx.fillStyle = 'rgba(90,215,255,.08)'; ctx.strokeStyle = 'rgba(90,215,255,.6)'; ctx.lineWidth = 1.5; ctx.beginPath();
      [[-d.span / 2, -c / 2], [d.span / 2, -c / 2], [d.span / 2, c / 2], [-d.span / 2, c / 2]].forEach(([x, y], i) => { const [px, py] = P(x, y); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
      ctx.closePath(); ctx.fill(); ctx.stroke();
      Hl.glow(ctx, [P(0, -s * 1.1), P(0, s * 1.5)], 'rgba(231,243,255,.7)', Math.max(3, 0.08 * sc), 6);   // fuselage
      Hl.glow(ctx, [P(-0.35 * c * 2, s * 1.45), P(0.35 * c * 2, s * 1.45)], 'rgba(90,215,255,.6)', 2, 6);   // tail
    }
    // disc VTOL: the saucer shell under the fans (rim, a soft glow, and its thickness as a second, lower rim)
    if (R.duct) {
      const [dx, dy] = P(0, 0), rx = R.discD / 2 * sc, th = Math.max(4, R.discT * sc * 0.6);
      ctx.save(); ctx.fillStyle = 'rgba(12,30,48,.92)'; ctx.strokeStyle = 'rgba(90,215,255,.35)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(dx, dy + th, rx, rx * 0.5, 0, 0, 7); ctx.fill(); ctx.stroke();
      const g = ctx.createRadialGradient(dx, dy, rx * 0.1, dx, dy, rx); g.addColorStop(0, 'rgba(90,215,255,.22)'); g.addColorStop(1, 'rgba(90,215,255,.05)');
      ctx.fillStyle = g; ctx.strokeStyle = 'rgba(90,215,255,.85)'; ctx.lineWidth = 2; ctx.shadowColor = '#5ad7ff'; ctx.shadowBlur = 16;
      ctx.beginPath(); ctx.ellipse(dx, dy, rx, rx * 0.5, 0, 0, 7); ctx.fill(); ctx.stroke(); ctx.restore();
    }
    // arms / booms coloured by bending stress (1 g, or the 3 g test)
    const ratio = armT ? Math.min(1.2, armT.stress) * Math.min(1, since / 1.2) : 1 / (3 * R.armSF3);   // 1 g hover stress / strength
    const armCol = Hl.heatCol(-20 + 110 * Math.min(1, ratio));
    if (vtol) for (const x of [-s, s]) Hl.glow(ctx, [P(x, -s - 0.15 * extent), P(x, s + 0.1 * extent)], armCol, Math.max(3, d.armD / 1000 * sc * 1.2), 10);
    else for (const r of rotors) Hl.glow(ctx, [P(0, 0), P(r.x, r.y)], armCol, Math.max(3, d.armD / 1000 * sc * 1.2), 10);
    if (vtol) rotors.push({ x: 0, y: s * 1.5 + Rp * 0.2, pusher: true });

    // body + battery (battery glows with its temperature)
    const bw = Math.max(0.12 * extent, 0.06), [bx, by] = P(0, 0);
    ctx.save(); ctx.translate(bx, by); ctx.scale(1, 0.5);
    ctx.fillStyle = 'rgba(10,25,40,.9)'; ctx.strokeStyle = 'rgba(90,215,255,.8)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-bw * sc, -bw * sc, bw * 2 * sc, bw * 2 * sc, 10) : ctx.rect(-bw * sc, -bw * sc, bw * 2 * sc, bw * 2 * sc); ctx.fill(); ctx.stroke();
    const packT = heat ? 50 + (heat.temp - 50) * Math.min(1, since / 2) : 25, pc = Hl.heatCol(packT);
    ctx.fillStyle = pc; ctx.shadowColor = pc; ctx.shadowBlur = 14; ctx.globalAlpha = 0.85; ctx.fillRect(-bw * sc * 0.6, -bw * sc * 0.35, bw * sc * 1.2, bw * sc * 0.7); ctx.globalAlpha = 1; ctx.shadowBlur = 0;
    ctx.restore();
    if (R.duct) {   // canopy dome over the battery bay
      const [dx, dy] = P(0, 0, 0.04 * extent), rw = bw * sc * 1.25;
      ctx.save(); ctx.fillStyle = 'rgba(90,215,255,.16)'; ctx.strokeStyle = 'rgba(191,233,255,.8)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(dx, dy, rw, rw * 0.75, 0, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    }

    // rotors: disc, spinning blades, thrust vector
    rotors.forEach((r, i) => {
      const dead = i === failed && !r.pusher, [px, py] = P(r.x, r.y, 0.02 * extent), rad = Rp * sc * (r.pusher ? 0.8 : 1);
      ctx.strokeStyle = dead ? 'rgba(255,93,115,.7)' : 'rgba(90,215,255,.35)'; ctx.fillStyle = dead ? 'rgba(255,93,115,.05)' : 'rgba(90,215,255,.06)'; ctx.lineWidth = 1;
      ctx.beginPath(); if (r.pusher) ctx.ellipse(px, py, rad, rad * 0.25, 0, 0, 7); else ctx.ellipse(px, py, rad, rad * 0.5, 0, 0, 7); ctx.fill(); ctx.stroke();
      if (R.duct) { ctx.save(); ctx.strokeStyle = dead ? 'rgba(255,93,115,.8)' : 'rgba(191,233,255,.75)'; ctx.lineWidth = Math.max(2, rad * 0.09); ctx.beginPath(); ctx.ellipse(px, py, rad * 1.06, rad * 0.53, 0, 0, 7); ctx.stroke(); ctx.restore(); }   // duct ring
      const spin = dead ? 0.6 : t / (r.pusher ? 40 : 55) * (i % 2 ? 1 : -1);
      for (let b = 0; b < +d.blades; b++) {
        const a = spin + b * 2 * Math.PI / d.blades, ex = Math.cos(a) * rad, ey = Math.sin(a) * rad * (r.pusher ? 0.25 : 0.5);
        Hl.glow(ctx, [[px - ex * 0.08, py - ey * 0.08], [px + ex, py + ey]], dead ? '#ff5d73' : 'rgba(231,243,255,.9)', 2.5, dead ? 0 : 8);
      }
      ctx.beginPath(); ctx.arc(px, py, Math.max(3, rad * 0.12), 0, 7); ctx.fillStyle = dead ? '#ff5d73' : '#5ad7ff'; ctx.fill();
      if (!r.pusher && !dead) {   // thrust vector, length = this rotor's share of the weight vs its maximum
        const L = Math.min(1.4, thrustOf(i) / Math.max(T1max, 1e-6)) * extent * 0.55 * sc;
        const col = thrustOf(i) > T1max ? '#ff5d73' : '#ffb347';
        Hl.glow(ctx, [[px, py], [px, py - L]], col, 2.5, 10);
        ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(px, py - L - 8); ctx.lineTo(px - 5, py - L + 2); ctx.lineTo(px + 5, py - L + 2); ctx.fill();
      }
    });
    ctx.fillStyle = '#bfe9ff'; ctx.font = '700 12px Orbitron, Rajdhani, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${fmt(R.mass, R.mass < 10 ? 2 : 1)} KG   ${fmt(R.enduranceMin, 1)} MIN   THRUST/WEIGHT ${fmt(R.tw, 2)}`, W / 2, below + 40, W - 24);
    ctx.fillStyle = '#8aa3bf'; ctx.font = '11px Inter';
    ctx.fillText(narrow ? 'arrows: thrust needed vs max · colour: arm stress' : 'arrows: thrust each rotor needs vs its maximum · arm colour: bending stress', W / 2, below + 56, W - 24);
    ctx.textAlign = 'left';
    Hl.banner(ctx, W, view.tests, below + 22);   // under the drone, clear of the title block
  }

  /* Flight time against payload (pure): the curve beside the hologram. */
  function curve(d, R) {
    const top = Math.max(1, R.maxPayload * 1.3, d.payload * 1.5), pts = [];
    for (let i = 0; i <= 14; i++) { const p = top * i / 14, Rp = base.calc(Object.assign({}, d, { payload: p })); pts.push([p, Rp.enduranceMin]); }
    return { h: 'Flight time vs payload', xl: 'kg payload', series: [{ pts, col: '#5ad7ff', lab: 'min' }] };
  }

  /* Smallest battery capacity that reaches a flight-time target, keeping everything else. Pure. */
  function mahForMinutes(d, minutes) {
    const pp = base.params.find(x => x.k === 'mah');
    let best = null;
    for (let mah = pp.min; mah <= pp.max; mah = Math.ceil(mah * 1.04 / pp.step) * pp.step) {
      const R = base.calc(Object.assign({}, d, { mah }));
      if (!best || R.enduranceMin > best.R.enduranceMin) best = { mah, R };
      if (R.enduranceMin >= minutes) return { found: true, mah, R };
    }
    return { found: false, mah: best.mah, R: best.R };
  }

  const plugin = Object.assign({}, base, {
    id: 'drone',
    page: 'forge/index.html',
    draw, curve,
    hud: (d, R) => `${R.cfg.name} · ${d.propD}×${d.propP} in props · ${d.cells}S ${R.cell.short} ${(d.mah / 1000).toFixed(1)} Ah · ${d.kv} Kv`,
    tools: [
      {
        name: 'size_battery_for_flight_time',
        description: 'Drone Lab: set the battery capacity (mAh) to the smallest value that reaches a flight-time target in minutes, keeping cells, motors and props. A bigger battery is also heavier, so some targets cannot be reached.',
        parameters: { type: 'object', properties: { minutes: { type: 'number', description: 'Flight-time target in minutes' } }, required: ['minutes'] },
        run: ({ minutes }, app) => {
          const r = mahForMinutes(app.design('drone'), +minutes);
          app.setParams('drone', { mah: r.mah });
          return r.found ? { found: true, mah: r.mah, minutes: +r.R.enduranceMin.toFixed(1), massKg: +r.R.mass.toFixed(2) }
            : { found: false, mah: r.mah, best_minutes: +r.R.enduranceMin.toFixed(1), note: `Battery weight wins: the most this drone reaches is about ${r.R.enduranceMin.toFixed(1)} min. Bigger, slower props or lighter cells help.` };
        },
      },
      {
        name: 'drone_use_my_battery_and_motor',
        description: 'Drone Lab: build the drone with the Battery Lab pack (chemistry, series cells, capacity) and the Engine Lab electric motor (power and Kv), then report flight time and thrust.',
        parameters: { type: 'object', properties: {} },
        run: (args, app) => ({ note: app.combine('drone') }),
      },
    ],
    mahForMinutes,
    offline: {
      keywords: [[/prop(?:eller)? pitch|\bpitch\b/, 'propP'], [/\bkv\b/, 'kv'], [/motor power|watts?\b|\d\s*w\b/, 'motorW'], [/mah|capacity/, 'mah'],
        [/cells|series|\d\s*s\b/, 'cells'], [/payload|carr(?:y|ies)|cargo|parcel/, 'payload'], [/wing ?span|\bspan\b/, 'span'], [/arm wall|wall/, 'armWall'],
        [/arm (?:tube|diameter|size)|tube/, 'armD'], [/frame|diagonal|size/, 'frame'], [/prop(?:eller)?s?|inch/, 'propD']],
      words: { 'quad-plane': ['config', 'vtol'], quadplane: ['config', 'vtol'], vtol: ['config', 'vtol'], quadcopter: ['config', 'quad'], 'make it a quad': ['config', 'quad'],
        hexacopter: ['config', 'hexa'], hexa: ['config', 'hexa'], octocopter: ['config', 'octo'], octo: ['config', 'octo'], ufo: ['config', 'saucer'], saucer: ['config', 'saucer'], 'flying disc': ['config', 'saucer'],
        carbon: ['armMat', 'carbon'], aluminium: ['armMat', 'alu'], aluminum: ['armMat', 'alu'], 'glass fib': ['armMat', 'glass'], nylon: ['armMat', 'nylon'], '3d print': ['armMat', 'nylon'],
        lihv: ['chem', 'lihv'], lipo: ['chem', 'lipo'], 'li-ion': ['chem', 'liion'], 'lithium ion': ['chem', 'liion'], '21700': ['chem', 'liion'], '18650': ['chem', 'liion'], lfp: ['chem', 'lfp'], 'solid state': ['chem', 'ssb'], 'solid-state': ['chem', 'ssb'],
        '3 blade': ['blades', 3], 'three blade': ['blades', 3], 'tri-blade': ['blades', 3], '2 blade': ['blades', 2], 'two blade': ['blades', 2] },
    },
  });
  Labs.register(plugin);
  if (typeof module !== 'undefined' && module.exports) module.exports = plugin;
})(typeof globalThis !== 'undefined' ? globalThis : this);
