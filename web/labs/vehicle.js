/* VEDA Design: Vehicle Lab plugin (cars, bikes, scooters, trucks). Physics: forge/forge-core.js.
   This file adds the hologram, the "use my battery + motor" tool and the offline vocabulary, and registers the lab. */
(function (root) {
  'use strict';
  const need = (n, p) => root[n] || (typeof require === 'function' ? require(p) : null);
  const F = need('Forge', '../forge/forge-core.js');
  if (!root.VEDA || !root.VEDA.Labs) require('../shared/lab-api.js');
  if (!root.VEDA.Holo) require('../shared/holo.js');
  const { Labs, Holo: Hl } = root.VEDA;
  const base = F.LABS.vehicle;

  function draw(ctx, d, R, t, view) {
    const { W, H } = view, fmt = Hl.fmt, glow = (p, c, w, bl) => Hl.glow(ctx, p, c, w, bl);
    const b = R.body, bike = b.bike;
    const pot = view.tests && view.tests.find(x => x.id === 'pothole');
    const stressR = pot ? pot.stress : 0.3;
    const wbPx = Math.min(W * 0.5, H * 0.95) * (bike ? 0.7 : 1) * Math.min(1.25, d.wb / 2.8 + 0.2);
    const ground = H * 0.72, cx = W / 2, wr = bike ? wbPx * 0.22 : wbPx * 0.13;
    const xr = cx - wbPx / 2, xf = cx + wbPx / 2, bump = pot ? Math.max(0, Math.sin(Math.min(1, (view.now - view.testAt) / 900) * Math.PI)) * 14 : 0;
    for (let i = 0; i < 14; i++) { const y = ground - 20 - (i * 37 % (H * 0.5)); const x = W - ((t / 3 + i * 211) % (W + 200)); ctx.strokeStyle = 'rgba(90,215,255,.12)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 80, y); ctx.stroke(); }   // speed lines
    ctx.save(); ctx.translate(0, -bump);
    const fcol = Hl.heatCol(25 + stressR * 80);
    if (bike) {
      const seatY = ground - wr * 2.6, headX = xf - wbPx * 0.12, headY = ground - wr * 3.2;
      glow([[xr, ground - wr], [cx - wbPx * 0.05, ground - wr * 1.15], [headX, headY], [xr + wbPx * 0.25, seatY], [xr, ground - wr]], fcol, 4, 12);
      glow([[headX, headY], [xf, ground - wr]], 'rgba(231,243,255,.9)', 3, 8);
      glow([[xr + wbPx * 0.2, seatY], [cx + wbPx * 0.12, seatY - 6]], 'rgba(90,215,255,.8)', 6, 8);
      ctx.fillStyle = d.pt === 'ev' ? 'rgba(90,215,255,.35)' : 'rgba(255,179,71,.35)'; ctx.fillRect(cx - wbPx * 0.14, ground - wr * 1.9, wbPx * 0.3, wr * 0.75);
      if (d.body === 'bike') { ctx.beginPath(); ctx.arc(cx + wbPx * 0.02, seatY - wr * 1.15, wr * 0.32, 0, 7); ctx.strokeStyle = 'rgba(231,243,255,.6)'; ctx.lineWidth = 2; ctx.stroke(); glow([[cx + wbPx * 0.0, seatY - wr * 0.85], [cx - wbPx * 0.05, seatY], [cx + wbPx * 0.15, ground - wr * 1.4]], 'rgba(231,243,255,.5)', 2, 4); }
    } else {
      const h = b.cgh * wbPx * 0.62 + wr, ov = wbPx * 0.26, roofF = d.body === 'super' ? 0.55 : d.body === 'truck' ? 1.05 : d.body === 'suv' ? 1.0 : 0.85;
      const body = [[xr - ov, ground - wr * 0.7], [xr - ov, ground - h * 0.75], [xr - ov * 0.4, ground - h * 0.9], [xr + wbPx * 0.12, ground - h * (0.95 + 0.6 * roofF)], [xf - wbPx * 0.25, ground - h * (0.95 + 0.6 * roofF)], [xf - wbPx * 0.02, ground - h], [xf + ov, ground - h * 0.8], [xf + ov * 1.05, ground - wr * 0.7], [xr - ov, ground - wr * 0.7]];
      if (d.body === 'truck') body.splice(3, 2, [xr + wbPx * 0.05, ground - h * 1.05], [cx + wbPx * 0.05, ground - h * 1.05], [cx + wbPx * 0.12, ground - h * 1.6], [xf - wbPx * 0.12, ground - h * 1.6]);
      ctx.fillStyle = 'rgba(90,215,255,.06)'; ctx.beginPath(); body.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.fill();
      glow(body, 'rgba(90,215,255,.85)', 2, 12);
      glow([[xr - ov * 0.7, ground - wr * 0.9], [xf + ov * 0.7, ground - wr * 0.9]], fcol, Math.max(3, d.rail / 18), 14);   // frame rails coloured by stress
      if (d.pt === 'ev') { ctx.fillStyle = 'rgba(90,215,255,.35)'; ctx.fillRect(xr + wbPx * 0.12, ground - wr * 1.25, wbPx * 0.76, wr * 0.28); ctx.fillStyle = '#bfe9ff'; ctx.font = '700 10px Orbitron, Rajdhani, sans-serif'; ctx.fillText(`${d.kwh} KWH`, cx - 22, ground - wr * 1.4); }
      else { ctx.fillStyle = 'rgba(255,179,71,.4)'; ctx.fillRect(xf - wbPx * 0.05, ground - h * 0.85, wbPx * 0.24, h * 0.45); }
      ctx.strokeStyle = 'rgba(255,192,77,.5)'; ctx.setLineDash([4, 4]); ctx.strokeRect(xf + ov - d.crush / 1000 * wbPx / d.wb, ground - h * 0.8, d.crush / 1000 * wbPx / d.wb, h * 0.5); ctx.setLineDash([]);   // crumple zone
    }
    const cgx = cx + (d.pt === 'ice' && !bike ? wbPx * 0.06 : 0), cgy = ground - b.cgh * wbPx * (bike ? 0.55 : 0.62);
    ctx.beginPath(); ctx.arc(cgx, cgy, 7, 0, 7); ctx.fillStyle = '#ffe066'; ctx.fill(); ctx.fillStyle = '#060d18'; ctx.fillRect(cgx - 7, cgy - 1, 14, 2); ctx.fillRect(cgx - 1, cgy - 7, 2, 14);
    ctx.restore();
    for (const x of [xr, xf]) {
      ctx.beginPath(); ctx.arc(x, ground - wr, wr, 0, 7); ctx.strokeStyle = '#e7f3ff'; ctx.lineWidth = 3; ctx.shadowColor = '#5ad7ff'; ctx.shadowBlur = 12; ctx.stroke(); ctx.shadowBlur = 0;
      const a = t / 120; for (let k = 0; k < 5; k++) { const aa = a + k * 1.256; glow([[x, ground - wr], [x + Math.cos(aa) * wr * 0.85, ground - wr + Math.sin(aa) * wr * 0.85]], 'rgba(90,215,255,.6)', 1.5, 4); }
    }
    glow([[0, ground], [W, ground]], 'rgba(90,215,255,.35)', 1, 4);
    ctx.fillStyle = '#bfe9ff'; ctx.font = '700 12px Orbitron, Rajdhani, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${fmt(R.mass, 0)} KG   ${fmt(R.vmax, 0)} KM/H   ${fmt(R.range, 0)} KM RANGE`, cx, ground + 34); ctx.textAlign = 'left';
    Hl.banner(ctx, W, view.tests);
  }

  const plugin = Object.assign({}, base, {
    id: 'vehicle',
    page: 'forge/index.html',
    draw,
    hud: (d, R) => `${R.body.name} · ${d.pt === 'ev' ? 'electric' : 'combustion'} · ${R.matl.name}`,
    tools: [
      {
        name: 'use_my_battery_and_motor',
        description: 'Vehicle Lab: fit the current Battery Lab pack and Engine Lab motor (or combustion engine) into the vehicle design, then report acceleration and range.',
        parameters: { type: 'object', properties: {} },
        run: (args, app) => ({ note: app.combine() }),
      },
    ],
    offline: {
      keywords: [[/battery size|kwh|battery capacity/, 'kwh'], [/motor power|motor kw/, 'motorKw'], [/engine power/, 'engKw'], [/tank/, 'tank'], [/rail size|frame rail|rail/, 'rail'],
        [/wall/, 'wall'], [/wheelbase/, 'wb'], [/crumple/, 'crush'], [/aero|drag factor/, 'aero']],
      words: { carbon: ['mat', 'cf'], titanium: ['mat', 'ti'], aluminium: ['mat', 'al'], aluminum: ['mat', 'al'], 'mild steel': ['mat', 'mild'], 'high strength': ['mat', 'hss'],
        awd: ['drive', 'awd'], 'all wheel': ['drive', 'awd'], 'front wheel': ['drive', 'front'], 'rear wheel': ['drive', 'rear'] },
    },
  });
  Labs.register(plugin);
  if (typeof module !== 'undefined' && module.exports) module.exports = plugin;
})(typeof globalThis !== 'undefined' ? globalThis : this);
