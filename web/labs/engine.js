/* VEDA Design: Engine Lab plugin (combustion engines and electric motors). Physics: forge/forge-core.js.
   This file adds the holograms, lab tools and offline vocabulary, and registers the lab. */
(function (root) {
  'use strict';
  const need = (n, p) => root[n] || (typeof require === 'function' ? require(p) : null);
  const F = need('Forge', '../forge/forge-core.js');
  if (!root.VEDA || !root.VEDA.Labs) require('../shared/lab-api.js');
  if (!root.VEDA.Holo) require('../shared/holo.js');
  const { Labs, Holo: Hl } = root.VEDA;
  const base = F.LABS.engine;

  function drawIce(ctx, d, R, t, view) {
    const { W, H } = view, fmt = Hl.fmt, glow = (p, c, w, b) => Hl.glow(ctx, p, c, w, b);
    const n = d.cyl, rpmVis = 1.2 + d.redline / 4000, ang = t / 1000 * rpmVis * Math.PI * 2;
    const layout = d.layout === 'v' && n >= 2 ? 'v' : d.layout === 'boxer' && n >= 2 ? 'boxer' : 'inline';
    const perBank = layout === 'inline' ? n : Math.ceil(n / 2);
    const show = Math.min(perBank, 8);
    const scale = Math.min(W * 0.75 / (show * d.bore * 1.25), H * 0.32 / (d.stroke * 2.6));
    const bw = d.bore * scale, st = d.stroke * scale, crankY = H * 0.6, crankR = st / 2;
    const span = show * bw * 1.25;
    const banks = layout === 'inline' ? [0] : layout === 'v' ? [-0.75, 0.75] : [-Math.PI / 2, Math.PI / 2];
    ctx.save();
    glow([[W / 2 - span / 2 - 20, crankY], [W / 2 + span / 2 + 20, crankY]], 'rgba(90,215,255,.8)', 4, 12);   // crankshaft
    banks.forEach((bankA, bi) => {
      for (let i = 0; i < show; i++) {
        const cx = W / 2 - span / 2 + (i + 0.5) * span / show + (layout !== 'inline' ? bi * bw * 0.3 : 0);
        const phase = ang + i * (4 * Math.PI / n) + bi * (2 * Math.PI / n);
        const pinX = cx + crankR * Math.sin(phase), pinY = crankY - crankR * Math.cos(phase);
        const rod = st * 1.6;
        const dirX = Math.sin(bankA), dirY = -Math.cos(bankA);
        const along = crankR * Math.cos(phase - bankA) + Math.sqrt(Math.max(0, rod * rod - (crankR * Math.sin(phase - bankA)) ** 2));
        const px = cx + dirX * along, py = crankY + dirY * along;
        const top = rod + crankR + st * 0.25 + bw * 0.4;
        ctx.save(); ctx.translate(cx, crankY); ctx.rotate(bankA);
        const cyc = ((phase % (4 * Math.PI)) + 4 * Math.PI) % (4 * Math.PI);
        const firing = cyc < 0.9;
        ctx.strokeStyle = 'rgba(90,215,255,.6)'; ctx.lineWidth = 2; ctx.strokeRect(-bw / 2, -top - st * 0.1, bw, top - rod * 0.55);
        if (firing) { const g = ctx.createRadialGradient(0, -top + st * 0.05, 2, 0, -top + st * 0.05, bw * 0.7); g.addColorStop(0, 'rgba(255,220,120,.95)'); g.addColorStop(1, 'rgba(255,90,40,0)'); ctx.fillStyle = g; ctx.fillRect(-bw / 2, -top - st * 0.1, bw, (top - along) * 0.9 + st * 0.1); }
        ctx.restore();
        glow([[pinX, pinY], [px, py]], 'rgba(231,243,255,.85)', 3, 6);
        ctx.save(); ctx.translate(px, py); ctx.rotate(bankA); ctx.fillStyle = firing ? 'rgba(255,179,71,.9)' : 'rgba(90,215,255,.85)'; ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 12; ctx.fillRect(-bw * 0.46, -bw * 0.32, bw * 0.92, bw * 0.4); ctx.restore();
        ctx.beginPath(); ctx.arc(pinX, pinY, 4, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
      }
    });
    if (d.aspiration !== 'na') { // turbo snail
      const tx = W / 2 + span / 2 + 60, ty = crankY - st * 3.2, rr = 26;
      ctx.strokeStyle = 'rgba(255,179,71,.8)'; ctx.lineWidth = 2; ctx.beginPath(); for (let a = 0; a < 12; a += 0.1) { const rad = rr * (0.4 + a / 18); ctx.lineTo(tx + rad * Math.cos(a + t / 60), ty + rad * Math.sin(a + t / 60)); } ctx.stroke();
      ctx.fillStyle = '#ffd9a6'; ctx.font = '700 10px Orbitron, Rajdhani, sans-serif'; ctx.fillText(d.aspiration === 'twin' ? 'TWIN TURBO' : 'TURBO', tx - 28, ty + rr + 18); ctx.fillText(`${d.boost} BAR`, tx - 18, ty + rr + 32);
    }
    if (perBank > show) { ctx.fillStyle = '#8aa3bf'; ctx.font = '11px Inter'; ctx.fillText(`showing ${show} of ${perBank} per bank`, 20, H - 70); }
    ctx.restore();
    ctx.fillStyle = '#bfe9ff'; ctx.font = '700 12px Orbitron, Rajdhani, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${fmt(R.peakKw, 0)} kW @ ${R.peakRpm} RPM   ${fmt(R.peakTq, 0)} Nm   ${fmt(R.L, 2)} L`, W / 2, crankY + crankR + 46); ctx.textAlign = 'left';
    Hl.banner(ctx, W, view.tests);
  }

  function drawMotor(ctx, d, R, t, view) {
    const { W, H } = view, fmt = Hl.fmt, glow = (p, c, w, b) => Hl.glow(ctx, p, c, w, b);
    const cx = W / 2, cy = H * 0.52, rs = Math.min(W, H) * 0.3 * Math.min(1, 0.55 + d.od / 600);
    const heatT = view.tests ? Math.max(...view.tests.filter(x => x.temp != null).map(x => x.temp), 40) : 40;
    const rot = t / 1000 * (d.maxRpm / 3000);
    ctx.lineWidth = 2;
    const slots = 48;
    for (let i = 0; i < slots; i++) { const a = i / slots * Math.PI * 2; ctx.strokeStyle = Hl.heatCol(heatT); ctx.globalAlpha = 0.65; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * rs * 0.72, cy + Math.sin(a) * rs * 0.72); ctx.lineTo(cx + Math.cos(a) * rs * 0.95, cy + Math.sin(a) * rs * 0.95); ctx.stroke(); }
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(cx, cy, rs, 0, 7); ctx.strokeStyle = 'rgba(90,215,255,.8)'; ctx.shadowColor = '#5ad7ff'; ctx.shadowBlur = 14; ctx.stroke(); ctx.shadowBlur = 0;
    const rr = rs * 0.65, poles = d.mtype === 'induction' ? 0 : 8;
    ctx.beginPath(); ctx.arc(cx, cy, rr, 0, 7); ctx.fillStyle = 'rgba(90,215,255,.08)'; ctx.fill(); ctx.strokeStyle = d.sleeve ? '#e7f3ff' : 'rgba(90,215,255,.6)'; ctx.lineWidth = d.sleeve ? 4 : 2; ctx.stroke();
    if (poles) for (let i = 0; i < poles; i++) { const a = rot + i / poles * Math.PI * 2; ctx.fillStyle = i % 2 ? '#ff5ad7' : '#5ad7ff'; ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 12; ctx.save(); ctx.translate(cx + Math.cos(a) * rr * 0.8, cy + Math.sin(a) * rr * 0.8); ctx.rotate(a); ctx.fillRect(-rr * 0.08, -rr * 0.25, rr * 0.16, rr * 0.5); ctx.restore(); ctx.shadowBlur = 0; }
    else for (let i = 0; i < 28; i++) { const a = rot + i / 28 * Math.PI * 2; glow([[cx + Math.cos(a) * rr * 0.5, cy + Math.sin(a) * rr * 0.5], [cx + Math.cos(a) * rr * 0.95, cy + Math.sin(a) * rr * 0.95]], 'rgba(255,179,71,.7)', 2, 6); }
    for (let k = 0; k < 3; k++) { const a = rot * 1.02 + k * 2.09; ctx.beginPath(); ctx.arc(cx, cy, rs * 0.84, a, a + 0.6); ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 3; ctx.stroke(); }   // rotating field
    ctx.beginPath(); ctx.arc(cx, cy, rr * 0.18, 0, 7); ctx.fillStyle = '#e7f3ff'; ctx.fill();
    if (d.mcool === 'oil') for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + t / 900, rad = rs * (1.05 + ((t / 400 + i * 0.37) % 1) * 0.15); ctx.fillStyle = 'rgba(255,179,71,.7)'; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, 2.5, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#bfe9ff'; ctx.font = '700 12px Orbitron, Rajdhani, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${fmt(R.peakKw, 0)} kW   ${fmt(R.peakTq, 0)} Nm   ${d.maxRpm} RPM   TIP ${fmt(R.tip, 0)} M/S`, cx, cy + rs + 34); ctx.textAlign = 'left';
    Hl.banner(ctx, W, view.tests);
  }

  const draw = (ctx, d, R, t, view) => d.type === 'motor' ? drawMotor(ctx, d, R, t, view) : drawIce(ctx, d, R, t, view);
  const fmt = Hl.fmt;

  /* Torque and power at a given speed, interpolated from the lab's curve. Pure. */
  function atRpm(R, rpm) {
    const c = R.curve || []; if (!c.length) return null;
    if (rpm <= c[0].rpm) return { rpm, tq: c[0].tq, kw: c[0].kw };
    for (let i = 1; i < c.length; i++) if (rpm <= c[i].rpm) { const a = c[i - 1], b = c[i], f = (rpm - a.rpm) / (b.rpm - a.rpm); return { rpm, tq: a.tq + (b.tq - a.tq) * f, kw: a.kw + (b.kw - a.kw) * f }; }
    return null;   // above the curve: beyond redline / max speed
  }

  const plugin = Object.assign({}, base, {
    id: 'engine',
    page: 'forge/index.html',
    draw,
    hud: (d, R) => d.type === 'motor'
      ? `${R.mt.name} · ${R.cool.name} · ${R.mt === F.MOTOR.induction ? 'no magnets' : R.mag.name}`
      : `${d.cyl}-cyl ${d.layout === 'v' ? 'V' : d.layout === 'boxer' ? 'boxer' : 'inline'} · ${fmt(R.L, 2)} L · ${R.fuel.name} · ${d.aspiration === 'na' ? 'NA' : d.aspiration === 'twin' ? 'twin-turbo' : 'turbo'}`,
    tools: [
      {
        name: 'torque_at_rpm',
        description: 'Engine Lab: read torque (Nm) and power (kW) of the current engine or motor at a given speed in rpm.',
        parameters: { type: 'object', properties: { rpm: { type: 'number' } }, required: ['rpm'] },
        run: ({ rpm }, app) => { const v = atRpm(app.result('engine'), +rpm); return v ? { rpm: +rpm, torque_Nm: Math.round(v.tq), power_kW: Math.round(v.kw) } : { note: 'That speed is beyond the redline or maximum speed of this design.' }; },
      },
    ],
    atRpm,
    offline: {
      keywords: [[/bore/, 'bore'], [/stroke/, 'stroke'], [/compression/, 'cr'], [/boost/, 'boost'], [/redline|rev limit/, 'redline'], [/cylinders?/, 'cyl'],
        [/stator|diameter/, 'od'], [/stack|length of motor/, 'stack'], [/max (rpm|speed)|motor speed/, 'maxRpm'], [/voltage|bus/, 'bus']],
      words: { diesel: ['fuel', 'diesel'], hydrogen: ['fuel', 'h2'], e85: ['fuel', 'e85'], ethanol: ['fuel', 'e85'], cng: ['fuel', 'cng'], petrol: ['fuel', 'petrol'],
        'twin turbo': ['aspiration', 'twin'], 'twin-turbo': ['aspiration', 'twin'], turbo: ['aspiration', 'turbo'], 'naturally aspirated': ['aspiration', 'na'],
        boxer: ['layout', 'boxer'], 'v engine': ['layout', 'v'], 'v layout': ['layout', 'v'], inline: ['layout', 'inline'],
        axial: ['mtype', 'axial'], induction: ['mtype', 'induction'], ferrite: ['magnet', 'ferrite'], 'oil spray': ['mcool', 'oil'], 'oil cool': ['mcool', 'oil'], water: ['mcool', 'water'] },
    },
  });
  Labs.register(plugin);
  if (typeof module !== 'undefined' && module.exports) module.exports = plugin;
})(typeof globalThis !== 'undefined' ? globalThis : this);
