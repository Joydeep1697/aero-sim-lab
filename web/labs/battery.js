/* VEDA Design: Battery Lab plugin. Physics: forge/forge-core.js (batteryCalc + tests). This file adds the hologram,
   lab tools and the offline vocabulary, and registers the lab with VEDA.Labs. */
(function (root) {
  'use strict';
  const need = (n, p) => root[n] || (typeof require === 'function' ? require(p) : null);
  const F = need('Forge', '../forge/forge-core.js');
  if (!root.VEDA || !root.VEDA.Labs) require('../shared/lab-api.js');
  if (!root.VEDA.Holo) require('../shared/holo.js');
  const { Labs, Holo: Hl } = root.VEDA;
  const base = F.LABS.battery;

  /* view: { W, H, tests, testAt, now } */
  function draw(ctx, d, R, t, view) {
    const { W, H } = view, tests = view.tests, fmt = Hl.fmt, cyl = d.format.startsWith('c');
    const test = tests && (tests.find(x => x.id === 'runaway' && x.runaway) || tests.reduce((a, x) => x.temp != null && (!a || x.temp > a.temp) ? x : a, null));
    const since = (view.now - view.testAt) / 1000;
    const cols = Math.min(d.s, cyl ? 26 : 18), rows = Math.min(d.p, cyl ? 12 : 6);
    const groupS = Math.ceil(d.s / cols), groupP = Math.ceil(d.p / rows);
    const boxW = Math.min(W * 0.78, 760), cell = boxW / cols, boxH = cell * rows * (cyl ? 1 : 2.2);
    ctx.save(); ctx.translate(W / 2, H * 0.52); ctx.transform(1, 0, -0.35, 0.62, 0, 0);
    // enclosure + cooling
    ctx.fillStyle = d.cooling === 'immersion' ? 'rgba(90,140,255,.10)' : 'rgba(90,215,255,.04)';
    ctx.fillRect(-boxW / 2 - 14, -boxH / 2 - 14, boxW + 28, boxH + 28);
    ctx.strokeStyle = 'rgba(90,215,255,.55)'; ctx.lineWidth = 2; ctx.strokeRect(-boxW / 2 - 14, -boxH / 2 - 14, boxW + 28, boxH + 28);
    if (d.cooling === 'liquid') for (let i = 0; i <= rows; i++) { const y = -boxH / 2 + i * boxH / rows; ctx.strokeStyle = 'rgba(90,215,255,.35)'; ctx.lineWidth = 3; ctx.setLineDash([10, 8]); ctx.lineDashOffset = -t / 20; ctx.beginPath(); ctx.moveTo(-boxW / 2 - 10, y); ctx.lineTo(boxW / 2 + 10, y); ctx.stroke(); ctx.setLineDash([]); }
    const runIdx = test && test.runaway ? [Math.floor(cols / 2), Math.floor(rows / 2)] : null;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const x = -boxW / 2 + (i + 0.5) * cell, y = -boxH / 2 + (j + 0.5) * boxH / rows;
      const centre = 1 - Math.hypot((i - cols / 2) / cols, (j - rows / 2) / rows) * 1.6;
      let T = 25;
      if (test && test.temp != null) T = test.id === 'runaway' ? 25 : 25 + (test.temp - 25) * Math.max(0.35, centre) * Math.min(1, since / 1.5);
      if (test && test.id === 'cold') T = -20;
      if (runIdx) { const dist = Math.hypot(i - runIdx[0], j - runIdx[1]); const front = since * 2.2; if (dist <= front) T = 400; else if (dist < front + 1.5) T = 120; }
      else if (test && test.id === 'runaway') { const dist = Math.hypot(i - cols / 2, j - rows / 2); if (dist < 0.8) T = 400; else if (dist < 1.8) T = test.temp; }
      const col = Hl.heatCol(T), pulse = T > 200 ? 0.6 + 0.4 * Math.sin(t / 90 + i + j) : 1;
      ctx.fillStyle = col; ctx.globalAlpha = 0.85 * pulse; ctx.shadowColor = col; ctx.shadowBlur = T > 60 ? 16 : 6;
      if (cyl) { ctx.beginPath(); ctx.arc(x, y, cell * 0.4, 0, 7); ctx.fill(); }
      else ctx.fillRect(x - cell * 0.42, y - boxH / rows * 0.44, cell * 0.84, boxH / rows * 0.88);
      ctx.globalAlpha = 1; ctx.shadowBlur = 0;
      if (d.barrier && !cyl && i > 0) { ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(x - cell * 0.5 - 1, y - boxH / rows * 0.45, 2, boxH / rows * 0.9); }
    }
    // busbars between series groups
    ctx.strokeStyle = 'rgba(255,179,71,.6)'; ctx.lineWidth = 2;
    for (let i = 0; i < cols - 1; i++) { const x = -boxW / 2 + (i + 1) * cell, y = (i % 2 ? 1 : -1) * (boxH / 2 + 6); ctx.beginPath(); ctx.moveTo(x - cell * 0.4, y); ctx.lineTo(x + cell * 0.4, y); ctx.stroke(); }
    ctx.restore();
    ctx.fillStyle = '#bfe9ff'; ctx.font = '700 12px Orbitron, Rajdhani, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${fmt(R.vnom, 0)} V   ${fmt(R.kwh, 1)} kWh   ${R.cells.toLocaleString()} CELLS`, W / 2, H * 0.52 + boxH * 0.31 + 52);
    if (groupS > 1 || groupP > 1) { ctx.fillStyle = '#8aa3bf'; ctx.font = '11px Inter'; ctx.fillText(`each dot = ${groupS * groupP} cells`, W / 2, H * 0.52 + boxH * 0.31 + 70); }
    if (test) { ctx.fillStyle = test.status === 'fail' ? '#ff5d73' : test.status === 'warn' ? '#ffc04d' : '#3ddc97'; ctx.font = '700 13px Orbitron, Rajdhani, sans-serif'; ctx.fillText(`${test.name.toUpperCase()}: ${test.headline.toUpperCase()}`, W / 2, H * 0.52 - boxH * 0.31 - 40); }
    ctx.textAlign = 'left';
  }

  /* Smallest number of parallel groups that reaches a range target, keeping everything else. Pure. */
  function pForRange(d, km) {
    const pp = base.params.find(x => x.k === 'p');
    for (let p = pp.min; p <= pp.max; p += pp.step) { const R = base.calc(Object.assign({}, d, { p })); if (R.range >= km) return { p, R }; }
    return null;
  }

  const plugin = Object.assign({}, base, {
    id: 'battery',
    page: 'forge/index.html',
    draw,
    hud: (d, R) => `${R.chem.name} · ${R.fmt.name} · ${d.s}s${d.p}p · ${R.cool.name}`,
    tools: [
      {
        name: 'size_pack_for_range',
        description: 'Battery Lab: set the number of parallel cell groups (p) to the smallest value that reaches a range target in km, keeping chemistry, cell and series count.',
        parameters: { type: 'object', properties: { km: { type: 'number', description: 'Range target in km' } }, required: ['km'] },
        run: ({ km }, app) => {
          const r = pForRange(app.design('battery'), +km);
          if (!r) return { found: false, note: `No parallel count up to the limit reaches ${km} km. Use more series cells, a denser chemistry or a lighter target vehicle.` };
          app.setParams('battery', { p: r.p });
          return { found: true, p: r.p, range_km: Math.round(r.R.range), kwh: +r.R.kwh.toFixed(1), packKg: +r.R.packKg.toFixed(1) };
        },
      },
    ],
    pForRange,
    offline: {
      keywords: [[/series|\bs\b cells/, 's'], [/parallel/, 'p'], [/charge rate|fast.?charge|c.?rate/, 'chargeC']],
      words: { lfp: ['chem', 'lfp'], nmc: ['chem', 'nmc'], nca: ['chem', 'nca'], lto: ['chem', 'lto'], sodium: ['chem', 'na'], solid: ['chem', 'ssb'],
        '18650': ['format', 'c18650'], '21700': ['format', 'c21700'], '4680': ['format', 'c4680'], pouch: ['format', 'pouch'], prismatic: ['format', 'prism'], blade: ['format', 'prism'],
        immersion: ['cooling', 'immersion'], 'air cool': ['cooling', 'air'], liquid: ['cooling', 'liquid'] },
    },
  });
  Labs.register(plugin);
  if (typeof module !== 'undefined' && module.exports) module.exports = plugin;
})(typeof globalThis !== 'undefined' ? globalThis : this);
