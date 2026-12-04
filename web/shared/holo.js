/* VEDA Design: hologram drawing helpers shared by every canvas lab (pure functions of a 2D context). */
(function (root) {
  'use strict';
  const VEDA = root.VEDA = root.VEDA || {};
  if (VEDA.Holo) { if (typeof module !== 'undefined' && module.exports) module.exports = VEDA.Holo; return; }

  /* °C -> colour: cold blue, cyan, green, amber, red */
  function heatCol(t) {
    const x = Math.max(0, Math.min(1, (t + 20) / 110));
    const stops = [[0, [60, 110, 255]], [0.3, [90, 215, 255]], [0.5, [61, 220, 151]], [0.7, [255, 192, 77]], [1, [255, 60, 80]]];
    for (let i = 1; i < stops.length; i++) if (x <= stops[i][0]) { const [a, ca] = stops[i - 1], [b, cb] = stops[i], f = (x - a) / (b - a); return `rgb(${ca.map((v, j) => Math.round(v + (cb[j] - v) * f)).join(',')})`; }
    return 'rgb(255,60,80)';
  }
  function glow(ctx, pts, col, w = 2, blur = 10) {
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.shadowColor = col; ctx.shadowBlur = blur; ctx.beginPath();
    pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); ctx.shadowBlur = 0;
  }
  /* perspective floor grid */
  function grid(ctx, W, H, t) {
    ctx.strokeStyle = 'rgba(90,215,255,.07)'; ctx.lineWidth = 1;
    const cy = H * 0.72, off = (t / 40) % 40;
    for (let i = -20; i <= 20; i++) { ctx.beginPath(); ctx.moveTo(W / 2 + i * 40, cy); ctx.lineTo(W / 2 + i * 160, H + 40); ctx.stroke(); }
    for (let j = 0; j < 8; j++) { const y = cy + (j * 40 + off) ** 1.15 * 0.5; if (y > H) break; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  }
  const fmt = (v, dp) => v == null || !isFinite(v) ? '—' : (Math.abs(v) >= 10000 && dp === 0 ? Math.round(v).toLocaleString('en-US') : (+v).toFixed(dp));
  /* worst stress-test result across the top of the view; never hides a failure */
  function banner(ctx, W, tests, y) {
    if (!tests) return;
    const worst = tests.find(x => x.status === 'fail') || tests.find(x => x.status === 'warn');
    ctx.textAlign = 'center'; ctx.font = '700 13px Orbitron, Rajdhani, sans-serif';
    ctx.fillStyle = worst ? (worst.status === 'fail' ? '#ff5d73' : '#ffc04d') : '#3ddc97';
    ctx.fillText(worst ? `${worst.name.toUpperCase()}: ${worst.headline.toUpperCase()}` : 'SURVIVED EVERY STRESS TEST', W / 2, y || (W < 600 ? 122 : 96), W - 24);   // squeezed to fit narrow screens
    ctx.textAlign = 'left';
  }

  VEDA.Holo = { heatCol, glow, grid, fmt, banner };
  if (typeof module !== 'undefined' && module.exports) module.exports = VEDA.Holo;
})(typeof globalThis !== 'undefined' ? globalThis : this);
