/* VEDA Forge — interface, holograms, stress tests, combination explorer and the VEDA console. */
(() => {
  'use strict';
  const F = window.Forge, $ = (id) => document.getElementById(id), R1 = F.round;
  const store = { get(k) { try { return JSON.parse(localStorage.getItem('forge.' + k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem('forge.' + k, JSON.stringify(v)); } catch (e) { } } };
  const firstPreset = (lab) => Object.keys(F.LABS[lab].presets)[0];
  const S = {
    lab: store.get('lab') || 'battery',
    d: {}, preset: {}, R: null, tests: null, testAt: 0,
  };
  for (const lab of ['battery', 'engine', 'vehicle']) {
    const saved = store.get('d.' + lab);
    S.d[lab] = Object.assign({}, F.LABS[lab].presets[firstPreset(lab)].d, saved || {});
    S.preset[lab] = saved ? null : firstPreset(lab);
  }
  const L = () => F.LABS[S.lab], D = () => S.d[S.lab];
  const fmt = (v, dp) => v == null || !isFinite(v) ? '—' : (Math.abs(v) >= 10000 && dp === 0 ? Math.round(v).toLocaleString('en-US') : (+v).toFixed(dp));

  /* ---------------- parameters panel ---------------- */
  function visible(p) { const d = D(); if (!p.when) return true; return d.type === p.when || d.pt === p.when; }
  function buildParams() {
    const box = $('params'); box.innerHTML = ''; let group = null;
    for (const p of L().params) {
      if (!visible(p)) continue;
      if (p.k === 'boost' && D().aspiration === 'na') continue;
      if (p.group !== group) { group = p.group; const h = document.createElement('h2'); h.textContent = group; box.appendChild(h); }
      const f = document.createElement('div'); f.className = 'field';
      const id = 'p_' + p.k;
      if (p.type === 'bool') {
        f.innerHTML = `<label class="tog"><input type="checkbox" id="${id}"> ${p.label}</label>`;
        box.appendChild(f); const el = $(id); el.checked = !!D()[p.k];
        el.onchange = () => setParam(p.k, el.checked);
      } else if (p.type === 'select') {
        f.innerHTML = `<label for="${id}">${p.label}</label><select id="${id}">${p.options.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>`;
        box.appendChild(f); const el = $(id); el.value = D()[p.k];
        el.onchange = () => setParam(p.k, typeof p.options[0][0] === 'number' ? +el.value : el.value);
      } else {
        f.innerHTML = `<label for="${id}">${p.label} <b id="${id}_v"></b></label><input type="range" id="${id}" min="${p.min}" max="${p.max}" step="${p.step}">`;
        box.appendChild(f); const el = $(id); el.value = D()[p.k]; $(id + '_v').textContent = D()[p.k] + ' ' + (p.unit || '');
        el.oninput = () => { $(id + '_v').textContent = el.value + ' ' + (p.unit || ''); setParam(p.k, +el.value, true); };
      }
    }
  }
  function setParam(k, v, live) {
    const before = D()[k]; D()[k] = v; S.preset[S.lab] = null;
    if (['type', 'pt', 'aspiration'].includes(k) && before !== v) buildParams();
    S.tests = null; recalc(); if (!live) markPresets();
  }
  function syncParams() { for (const p of L().params) { const el = $('p_' + p.k); if (!el) continue; if (p.type === 'bool') el.checked = !!D()[p.k]; else el.value = D()[p.k]; const vv = $('p_' + p.k + '_v'); if (vv) vv.textContent = D()[p.k] + ' ' + (p.unit || ''); } }

  /* ---------------- presets & tabs ---------------- */
  function buildPresets() {
    const box = $('presets'); box.innerHTML = '';
    for (const [k, p] of Object.entries(L().presets)) {
      const b = document.createElement('button'); b.className = 'chip'; b.textContent = p.name; b.dataset.k = k;
      b.onclick = () => loadPreset(k); box.appendChild(b);
    }
    markPresets();
  }
  function markPresets() { for (const b of $('presets').children) b.setAttribute('aria-pressed', b.dataset.k === S.preset[S.lab]); }
  function loadPreset(k) { S.d[S.lab] = Object.assign({}, L().presets[k].d); S.preset[S.lab] = k; S.tests = null; buildParams(); markPresets(); recalc(); }
  function switchLab(lab) {
    if (!F.LABS[lab]) return;
    S.lab = lab; store.set('lab', lab); S.tests = null; closeExplorer();
    for (const t of document.querySelectorAll('.tab[data-lab]')) t.setAttribute('aria-selected', t.dataset.lab === lab);
    $('btnCombine').hidden = lab !== 'vehicle'; $('btnSend').hidden = lab === 'vehicle';
    buildPresets(); buildParams(); recalc(); fillExplorerAxes();
  }

  /* ---------------- results ---------------- */
  function recalc() {
    S.R = F.evaluate(S.lab, D());
    store.set('d.' + S.lab, D());
    const ms = L().metricsFor(D());
    $('metrics').innerHTML = ms.map(([k, l, u, dp]) => `<div class="m"><span>${l}</span><b>${fmt(S.R[k], dp)}<small>${u}</small></b></div>`).join('');
    $('checks').innerHTML = S.R.checks.map(c => `<div class="check"><i class="dot d-${c.status}"></i><div><b>${c.name}</b><span>${c.detail}</span></div></div>`).join('');
    renderTests();
    const d = D(), R = S.R;
    $('hName').textContent = S.preset[S.lab] ? L().presets[S.preset[S.lab]].name : 'Custom ' + L().name.replace(' Lab', '').toLowerCase();
    $('hSub').textContent = S.lab === 'battery' ? `${R.chem.name} · ${R.fmt.name} · ${d.s}s${d.p}p · ${R.cool.name}`
      : S.lab === 'engine' ? (d.type === 'motor' ? `${R.mt.name} · ${R.cool.name} · ${R.mt === F.MOTOR.induction ? 'no magnets' : R.mag.name}` : `${d.cyl}-cyl ${d.layout === 'v' ? 'V' : d.layout === 'boxer' ? 'boxer' : 'inline'} · ${fmt(R.L, 2)} L · ${R.fuel.name} · ${d.aspiration === 'na' ? 'NA' : d.aspiration === 'twin' ? 'twin-turbo' : 'turbo'}`)
      : `${R.body.name} · ${d.pt === 'ev' ? 'electric' : 'combustion'} · ${R.matl.name}`;
    const v = $('hVerdict'); v.className = 'verdict v-' + R.verdict; v.textContent = R.verdict === 'ok' ? 'ALL CHECKS PASS' : R.verdict === 'warn' ? 'PASSES WITH WARNINGS' : 'FAILS A CHECK';
    if (S.lab === 'vehicle' && R.t100 == null) { $('hBig').textContent = fmt(R.t60, 1); $('hBigU').textContent = 's 0–60 km/h'; }
    else { const [hk, hu] = L().hero; $('hBig').textContent = fmt(R[hk], hk === 't100' ? 1 : hk === 'kwh' ? 1 : 0); $('hBigU').textContent = hu; }
    drawCurve();
  }
  function renderTests() {
    if (!S.tests) { $('tests').innerHTML = '<p class="note">Tap “Stress test” to torture this design.</p>'; return; }
    $('tests').innerHTML = S.tests.map(t => `<div class="check"><i class="dot d-${t.status}"></i><div><b>${t.name}: ${t.headline}</b><span>${t.desc}. ${t.detail}</span></div></div>`).join('');
  }
  function stress() {
    S.tests = F.runTests(S.lab, D(), S.R); S.testAt = performance.now(); renderTests();
    if (innerWidth <= 980) $('tests').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const bad = S.tests.filter(t => t.status === 'fail'), warn = S.tests.filter(t => t.status === 'warn');
    return bad.length ? `Failed ${bad.length} of ${S.tests.length}: ${bad.map(t => t.name.toLowerCase() + ' (' + t.headline.toLowerCase() + ')').join('; ')}.` : warn.length ? `Survived all ${S.tests.length}, with warnings on ${warn.map(t => t.name.toLowerCase()).join(', ')}.` : `Survived all ${S.tests.length} stress tests.`;
  }

  /* ---------------- curve chart (right panel) ---------------- */
  function drawCurve() {
    const c = $('curve'), W = c.clientWidth, H = c.clientHeight, dpr = devicePixelRatio || 1;
    c.width = W * dpr; c.height = H * dpr; const g = c.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
    const R = S.R; if (!R) return; let series = [], xl = '', h = '';
    if (S.lab === 'engine') { h = 'Torque & power'; xl = 'rpm'; series = [{ pts: R.curve.map(p => [p.rpm, p.tq]), col: '#5ad7ff', lab: 'Nm' }, { pts: R.curve.map(p => [p.rpm, p.kw]), col: '#ffb347', lab: 'kW' }]; }
    else if (S.lab === 'vehicle') { h = 'Acceleration'; xl = 's'; series = [{ pts: R.accel, col: '#5ad7ff', lab: 'km/h' }]; }
    else { h = 'Range vs temperature'; xl = '°C'; const pts = []; for (let T = -30; T <= 50; T += 5) { const cap = T < 20 ? 1 - (1 - R.chem.cold) * Math.min(1, (20 - T) / 40) : T > 35 ? 0.92 : 1; pts.push([T, R.range * cap]); } series = [{ pts, col: '#5ad7ff', lab: 'km' }]; }
    $('curveH').textContent = h;
    if (!series[0].pts.length) return;
    const xs = series[0].pts.map(p => p[0]), x0 = Math.min(...xs), x1 = Math.max(...xs) || 1;
    const pad = { l: 8, r: 8, t: 16, b: 16 };
    series.forEach((s, i) => {
      const ys = s.pts.map(p => p[1]), y1 = Math.max(...ys) * 1.1 || 1;
      g.strokeStyle = s.col; g.lineWidth = 2; g.shadowColor = s.col; g.shadowBlur = 8; g.beginPath();
      s.pts.forEach(([x, y], j) => { const px = pad.l + (x - x0) / (x1 - x0 || 1) * (W - pad.l - pad.r), py = H - pad.b - y / y1 * (H - pad.t - pad.b); j ? g.lineTo(px, py) : g.moveTo(px, py); });
      g.stroke(); g.shadowBlur = 0;
      g.fillStyle = s.col; g.font = '600 11px Inter'; g.fillText(`${s.lab} (max ${fmt(Math.max(...ys), 0)})`, pad.l + i * 120, 12);
    });
    g.fillStyle = '#8aa3bf'; g.font = '11px Inter'; g.textAlign = 'right'; g.fillText(`${fmt(x0, 0)} → ${fmt(x1, 0)} ${xl}`, W - 6, H - 4); g.textAlign = 'left';
  }

  /* ---------------- hologram canvas ---------------- */
  const cv = $('cv'), ctx = cv.getContext('2d');
  let W = 0, H = 0;
  function resize() { const r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1; W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawCurve(); if (!$('explorer').hidden) drawExplorer(); }
  addEventListener('resize', resize);
  const heatCol = (t) => { // °C → colour (cold blue → cyan → green → amber → red)
    const x = Math.max(0, Math.min(1, (t + 20) / 110));
    const stops = [[0, [60, 110, 255]], [0.3, [90, 215, 255]], [0.5, [61, 220, 151]], [0.7, [255, 192, 77]], [1, [255, 60, 80]]];
    for (let i = 1; i < stops.length; i++) if (x <= stops[i][0]) { const [a, ca] = stops[i - 1], [b, cb] = stops[i], f = (x - a) / (b - a); return `rgb(${ca.map((v, j) => Math.round(v + (cb[j] - v) * f)).join(',')})`; }
    return 'rgb(255,60,80)';
  };
  function glowLine(pts, col, w = 2, blur = 10) { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.shadowColor = col; ctx.shadowBlur = blur; ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); ctx.shadowBlur = 0; }
  function grid(t) {
    ctx.strokeStyle = 'rgba(90,215,255,.07)'; ctx.lineWidth = 1;
    const cy = H * 0.72, off = (t / 40) % 40;
    for (let i = -20; i <= 20; i++) { ctx.beginPath(); ctx.moveTo(W / 2 + i * 40, cy); ctx.lineTo(W / 2 + i * 160, H + 40); ctx.stroke(); }
    for (let j = 0; j < 8; j++) { const y = cy + (j * 40 + off) ** 1.15 * 0.5; if (y > H) break; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  }

  function drawBattery(t) {
    const d = D(), R = S.R, cyl = d.format.startsWith('c');
    const test = S.tests && (S.tests.find(x => x.id === 'runaway' && x.runaway) || S.tests.reduce((a, x) => x.temp != null && (!a || x.temp > a.temp) ? x : a, null));
    const since = (performance.now() - S.testAt) / 1000;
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
      const col = heatCol(T), pulse = T > 200 ? 0.6 + 0.4 * Math.sin(t / 90 + i + j) : 1;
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
    // labels
    ctx.fillStyle = '#bfe9ff'; ctx.font = '700 12px Orbitron, Rajdhani, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${fmt(R.vnom, 0)} V   ${fmt(R.kwh, 1)} kWh   ${R.cells.toLocaleString()} CELLS`, W / 2, H * 0.52 + boxH * 0.31 + 52);
    if (groupS > 1 || groupP > 1) { ctx.fillStyle = '#8aa3bf'; ctx.font = '11px Inter'; ctx.fillText(`each dot = ${groupS * groupP} cells`, W / 2, H * 0.52 + boxH * 0.31 + 70); }
    if (test) { ctx.fillStyle = test.status === 'fail' ? '#ff5d73' : test.status === 'warn' ? '#ffc04d' : '#3ddc97'; ctx.font = '700 13px Orbitron, Rajdhani, sans-serif'; ctx.fillText(`${test.name.toUpperCase()}: ${test.headline.toUpperCase()}`, W / 2, H * 0.52 - boxH * 0.31 - 40); }
    ctx.textAlign = 'left';
  }

  function drawEngine(t) {
    const d = D(), R = S.R;
    if (d.type === 'motor') return drawMotor(t);
    const n = d.cyl, rpmVis = 1.2 + d.redline / 4000, ang = t / 1000 * rpmVis * Math.PI * 2;
    const layout = d.layout === 'v' && n >= 2 ? 'v' : d.layout === 'boxer' && n >= 2 ? 'boxer' : 'inline';
    const perBank = layout === 'inline' ? n : Math.ceil(n / 2);
    const show = Math.min(perBank, 8);
    const scale = Math.min(W * 0.75 / (show * d.bore * 1.25), H * 0.32 / (d.stroke * 2.6));
    const bw = d.bore * scale, st = d.stroke * scale, crankY = H * 0.6, crankR = st / 2;
    const span = show * bw * 1.25;
    const banks = layout === 'inline' ? [0] : layout === 'v' ? [-0.75, 0.75] : [-Math.PI / 2, Math.PI / 2];
    ctx.save();
    // crankshaft
    glowLine([[W / 2 - span / 2 - 20, crankY], [W / 2 + span / 2 + 20, crankY]], 'rgba(90,215,255,.8)', 4, 12);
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
        glowLine([[pinX, pinY], [px, py]], 'rgba(231,243,255,.85)', 3, 6);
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
    testBanner();
  }
  function drawMotor(t) {
    const d = D(), R = S.R, cx = W / 2, cy = H * 0.52, rs = Math.min(W, H) * 0.3 * Math.min(1, 0.55 + d.od / 600);
    const heatT = S.tests ? Math.max(...S.tests.filter(x => x.temp != null).map(x => x.temp), 40) : 40;
    const rot = t / 1000 * (d.maxRpm / 3000);
    // stator
    ctx.lineWidth = 2;
    const slots = 48;
    for (let i = 0; i < slots; i++) { const a = i / slots * Math.PI * 2; const col = heatCol(heatT); ctx.strokeStyle = col; ctx.globalAlpha = 0.65; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * rs * 0.72, cy + Math.sin(a) * rs * 0.72); ctx.lineTo(cx + Math.cos(a) * rs * 0.95, cy + Math.sin(a) * rs * 0.95); ctx.stroke(); }
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(cx, cy, rs, 0, 7); ctx.strokeStyle = 'rgba(90,215,255,.8)'; ctx.shadowColor = '#5ad7ff'; ctx.shadowBlur = 14; ctx.stroke(); ctx.shadowBlur = 0;
    // rotor
    const rr = rs * 0.65, poles = d.mtype === 'induction' ? 0 : 8;
    ctx.beginPath(); ctx.arc(cx, cy, rr, 0, 7); ctx.fillStyle = 'rgba(90,215,255,.08)'; ctx.fill(); ctx.strokeStyle = d.sleeve ? '#e7f3ff' : 'rgba(90,215,255,.6)'; ctx.lineWidth = d.sleeve ? 4 : 2; ctx.stroke();
    if (poles) for (let i = 0; i < poles; i++) { const a = rot + i / poles * Math.PI * 2; ctx.fillStyle = i % 2 ? '#ff5ad7' : '#5ad7ff'; ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 12; ctx.save(); ctx.translate(cx + Math.cos(a) * rr * 0.8, cy + Math.sin(a) * rr * 0.8); ctx.rotate(a); ctx.fillRect(-rr * 0.08, -rr * 0.25, rr * 0.16, rr * 0.5); ctx.restore(); ctx.shadowBlur = 0; }
    else for (let i = 0; i < 28; i++) { const a = rot + i / 28 * Math.PI * 2; glowLine([[cx + Math.cos(a) * rr * 0.5, cy + Math.sin(a) * rr * 0.5], [cx + Math.cos(a) * rr * 0.95, cy + Math.sin(a) * rr * 0.95]], 'rgba(255,179,71,.7)', 2, 6); }
    // rotating field
    for (let k = 0; k < 3; k++) { const a = rot * 1.02 + k * 2.09; ctx.beginPath(); ctx.arc(cx, cy, rs * 0.84, a, a + 0.6); ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 3; ctx.stroke(); }
    ctx.beginPath(); ctx.arc(cx, cy, rr * 0.18, 0, 7); ctx.fillStyle = '#e7f3ff'; ctx.fill();
    if (d.mcool === 'oil') for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + t / 900, rad = rs * (1.05 + ((t / 400 + i * 0.37) % 1) * 0.15); ctx.fillStyle = 'rgba(255,179,71,.7)'; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, 2.5, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#bfe9ff'; ctx.font = '700 12px Orbitron, Rajdhani, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${fmt(R.peakKw, 0)} kW   ${fmt(R.peakTq, 0)} Nm   ${d.maxRpm} RPM   TIP ${fmt(R.tip, 0)} M/S`, cx, cy + rs + 34); ctx.textAlign = 'left';
    testBanner();
  }
  function testBanner() {
    if (!S.tests) return; const worst = S.tests.find(x => x.status === 'fail') || S.tests.find(x => x.status === 'warn');
    ctx.textAlign = 'center'; ctx.font = '700 13px Orbitron, Rajdhani, sans-serif';
    ctx.fillStyle = worst ? (worst.status === 'fail' ? '#ff5d73' : '#ffc04d') : '#3ddc97';
    ctx.fillText(worst ? `${worst.name.toUpperCase()}: ${worst.headline.toUpperCase()}` : 'SURVIVED EVERY STRESS TEST', W / 2, W < 600 ? 122 : 96); ctx.textAlign = 'left';
  }

  function drawVehicle(t) {
    const d = D(), R = S.R, b = R.body, bike = b.bike;
    const pot = S.tests && S.tests.find(x => x.id === 'pothole');
    const stressR = pot ? pot.stress : 0.3;
    const wbPx = Math.min(W * 0.5, H * 0.95) * (bike ? 0.7 : 1) * Math.min(1.25, d.wb / 2.8 + 0.2);
    const ground = H * 0.72, cx = W / 2, wr = bike ? wbPx * 0.22 : wbPx * 0.13;
    const xr = cx - wbPx / 2, xf = cx + wbPx / 2, bump = pot ? Math.max(0, Math.sin(Math.min(1, (performance.now() - S.testAt) / 900) * Math.PI)) * 14 : 0;
    // speed lines
    for (let i = 0; i < 14; i++) { const y = ground - 20 - (i * 37 % (H * 0.5)); const x = W - ((t / 3 + i * 211) % (W + 200)); ctx.strokeStyle = 'rgba(90,215,255,.12)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 80, y); ctx.stroke(); }
    ctx.save(); ctx.translate(0, -bump);
    const fcol = heatCol(25 + stressR * 80);
    if (bike) {
      const seatY = ground - wr * 2.6, headX = xf - wbPx * 0.12, headY = ground - wr * 3.2;
      glowLine([[xr, ground - wr], [cx - wbPx * 0.05, ground - wr * 1.15], [headX, headY], [xr + wbPx * 0.25, seatY], [xr, ground - wr]], fcol, 4, 12);
      glowLine([[headX, headY], [xf, ground - wr]], 'rgba(231,243,255,.9)', 3, 8);
      glowLine([[xr + wbPx * 0.2, seatY], [cx + wbPx * 0.12, seatY - 6]], 'rgba(90,215,255,.8)', 6, 8);
      ctx.fillStyle = d.pt === 'ev' ? 'rgba(90,215,255,.35)' : 'rgba(255,179,71,.35)'; ctx.fillRect(cx - wbPx * 0.14, ground - wr * 1.9, wbPx * 0.3, wr * 0.75);
      if (d.body === 'bike') { ctx.beginPath(); ctx.arc(cx + wbPx * 0.02, seatY - wr * 1.15, wr * 0.32, 0, 7); ctx.strokeStyle = 'rgba(231,243,255,.6)'; ctx.lineWidth = 2; ctx.stroke(); glowLine([[cx + wbPx * 0.0, seatY - wr * 0.85], [cx - wbPx * 0.05, seatY], [cx + wbPx * 0.15, ground - wr * 1.4]], 'rgba(231,243,255,.5)', 2, 4); }
    } else {
      const h = b.cgh * wbPx * 0.62 + wr, ov = wbPx * 0.26, roofF = d.body === 'super' ? 0.55 : d.body === 'truck' ? 1.05 : d.body === 'suv' ? 1.0 : 0.85;
      const body = [[xr - ov, ground - wr * 0.7], [xr - ov, ground - h * 0.75], [xr - ov * 0.4, ground - h * 0.9], [xr + wbPx * 0.12, ground - h * (0.95 + 0.6 * roofF)], [xf - wbPx * 0.25, ground - h * (0.95 + 0.6 * roofF)], [xf - wbPx * 0.02, ground - h], [xf + ov, ground - h * 0.8], [xf + ov * 1.05, ground - wr * 0.7], [xr - ov, ground - wr * 0.7]];
      if (d.body === 'truck') { body.splice(3, 2, [xr + wbPx * 0.05, ground - h * 1.05], [cx + wbPx * 0.05, ground - h * 1.05], [cx + wbPx * 0.12, ground - h * 1.6], [xf - wbPx * 0.12, ground - h * 1.6]); }
      ctx.fillStyle = 'rgba(90,215,255,.06)'; ctx.beginPath(); body.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.fill();
      glowLine(body, 'rgba(90,215,255,.85)', 2, 12);
      // frame rails coloured by stress
      glowLine([[xr - ov * 0.7, ground - wr * 0.9], [xf + ov * 0.7, ground - wr * 0.9]], fcol, Math.max(3, d.rail / 18), 14);
      // powertrain
      if (d.pt === 'ev') { ctx.fillStyle = 'rgba(90,215,255,.35)'; ctx.fillRect(xr + wbPx * 0.12, ground - wr * 1.25, wbPx * 0.76, wr * 0.28); ctx.fillStyle = '#bfe9ff'; ctx.font = '700 10px Orbitron, Rajdhani, sans-serif'; ctx.fillText(`${d.kwh} KWH`, cx - 22, ground - wr * 1.4); }
      else { ctx.fillStyle = 'rgba(255,179,71,.4)'; ctx.fillRect(xf - wbPx * 0.05, ground - h * 0.85, wbPx * 0.24, h * 0.45); }
      // crumple zone
      ctx.strokeStyle = 'rgba(255,192,77,.5)'; ctx.setLineDash([4, 4]); ctx.strokeRect(xf + ov - d.crush / 1000 * wbPx / d.wb, ground - h * 0.8, d.crush / 1000 * wbPx / d.wb, h * 0.5); ctx.setLineDash([]);
    }
    // CG
    const cgx = cx + (d.pt === 'ice' && !bike ? wbPx * 0.06 : 0), cgy = ground - b.cgh * wbPx * (bike ? 0.55 : 0.62);
    ctx.beginPath(); ctx.arc(cgx, cgy, 7, 0, 7); ctx.fillStyle = '#ffe066'; ctx.fill(); ctx.fillStyle = '#060d18'; ctx.fillRect(cgx - 7, cgy - 1, 14, 2); ctx.fillRect(cgx - 1, cgy - 7, 2, 14);
    ctx.restore();
    // wheels
    for (const x of [xr, xf]) {
      ctx.beginPath(); ctx.arc(x, ground - wr, wr, 0, 7); ctx.strokeStyle = '#e7f3ff'; ctx.lineWidth = 3; ctx.shadowColor = '#5ad7ff'; ctx.shadowBlur = 12; ctx.stroke(); ctx.shadowBlur = 0;
      const a = t / 120; for (let k = 0; k < 5; k++) { const aa = a + k * 1.256; glowLine([[x, ground - wr], [x + Math.cos(aa) * wr * 0.85, ground - wr + Math.sin(aa) * wr * 0.85]], 'rgba(90,215,255,.6)', 1.5, 4); }
    }
    glowLine([[0, ground], [W, ground]], 'rgba(90,215,255,.35)', 1, 4);
    ctx.fillStyle = '#bfe9ff'; ctx.font = '700 12px Orbitron, Rajdhani, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${fmt(R.mass, 0)} KG   ${fmt(R.vmax, 0)} KM/H   ${fmt(R.range, 0)} KM RANGE`, cx, ground + 34); ctx.textAlign = 'left';
    testBanner();
  }

  function frameLoop(t) {
    ctx.clearRect(0, 0, W, H); grid(t);
    try { if (S.lab === 'battery') drawBattery(t); else if (S.lab === 'engine') drawEngine(t); else drawVehicle(t); } catch (e) { console.error(e); }
    requestAnimationFrame(frameLoop);
  }

  /* ---------------- combination explorer ---------------- */
  let EX = null;
  const objLabel = (k) => { const m = [...(L().metricsFor(D()) || [])].find(x => x[0] === k); return m ? `${m[1]} (${m[2]})` : k; };
  function fillExplorerAxes() {
    const keys = Object.keys(L().objectives).filter(k => S.R && S.R[k] != null);
    for (const [id, def] of [['exX', 'cost'], ['exY', keys.find(k => k !== 'cost') || keys[0]]]) {
      const el = $(id); el.innerHTML = keys.map(k => `<option value="${k}">${objLabel(k)}</option>`).join('');
      el.value = keys.includes(def) ? def : keys[0];
    }
    if (S.lab === 'vehicle') { $('exX').value = 'cost'; $('exY').value = 'range'; }
    if (S.lab === 'engine') { $('exX').value = 'mass'; $('exY').value = 'peakKw'; }
  }
  function openExplorer() { $('explorer').hidden = false; fillExplorerAxes(); runExplorer(); }
  function closeExplorer() { $('explorer').hidden = true; EX = null; }
  function runExplorer(n) {
    const x = $('exX').value, y = $('exY').value; n = n || +$('exN').value;
    EX = Object.assign(F.explore(S.lab, D(), n, x, y, { seed: (Date.now() & 0xffff) + 1 }), { x, y });
    drawExplorer();
    const dir = (k) => (L().objectives[k] || 1) > 0 ? 'higher' : 'lower';
    $('exInfo').textContent = `Tried ${EX.points.length.toLocaleString()} designs; ${EX.passing.toLocaleString()} pass every check. ${EX.front.length} sit on the best trade-off line (${dir(x)} ${objLabel(x).toLowerCase()}, ${dir(y)} ${objLabel(y).toLowerCase()}). Tap a glowing dot to load it.`;
    return EX;
  }
  function exScale() {
    const c = $('exCv'), w = c.clientWidth, h = c.clientHeight, P = EX.points;
    const xs = P.map(p => p.x), ys = P.map(p => p.y);
    const q = (arr, f) => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(f * (s.length - 1))]; };
    const fx = EX.front.map(p => p.x), fy = EX.front.map(p => p.y);
    const x0 = Math.min(q(xs, 0.01), ...fx), x1 = Math.max(q(xs, 0.99), ...fx), y0 = Math.min(q(ys, 0.01), 0), y1 = Math.max(q(ys, 0.99), ...fy) * 1.04;
    return { w, h, sx: (v) => 40 + (v - x0) / (x1 - x0 || 1) * (w - 56), sy: (v) => h - 26 - (v - y0) / (y1 - y0 || 1) * (h - 40), x0, x1, y0, y1 };
  }
  function drawExplorer() {
    if (!EX) return; const c = $('exCv'), dpr = devicePixelRatio || 1; c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr;
    const g = c.getContext('2d'); g.scale(dpr, dpr); const s = exScale();
    g.strokeStyle = 'rgba(90,215,255,.15)'; g.beginPath(); g.moveTo(40, 8); g.lineTo(40, s.h - 26); g.lineTo(s.w - 8, s.h - 26); g.stroke();
    for (const p of EX.points) { if (p.pareto) continue; g.fillStyle = p.ok ? 'rgba(90,215,255,.45)' : 'rgba(255,93,115,.25)'; g.fillRect(s.sx(p.x) - 1.5, s.sy(p.y) - 1.5, 3, 3); }
    g.strokeStyle = '#ffb347'; g.lineWidth = 2; g.shadowColor = '#ffb347'; g.shadowBlur = 10; g.beginPath(); EX.front.forEach((p, i) => i ? g.lineTo(s.sx(p.x), s.sy(p.y)) : g.moveTo(s.sx(p.x), s.sy(p.y))); g.stroke();
    for (const p of EX.front) { g.fillStyle = '#ffe2b8'; g.beginPath(); g.arc(s.sx(p.x), s.sy(p.y), 4.5, 0, 7); g.fill(); }
    g.shadowBlur = 0;
    const cur = { x: S.R[EX.x], y: S.R[EX.y] }; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(s.sx(cur.x), s.sy(cur.y), 8, 0, 7); g.stroke();
    g.fillStyle = '#fff'; g.font = '600 11px Inter'; g.fillText('you', s.sx(cur.x) + 10, s.sy(cur.y) - 8);
    g.fillStyle = '#8aa3bf'; g.fillText(objLabel(EX.x) + ' →', s.w - 160, s.h - 8); g.save(); g.translate(14, 120); g.rotate(-Math.PI / 2); g.fillText(objLabel(EX.y) + ' →', 0, 0); g.restore();
    g.fillText(fmt(s.x0, 0), 40, s.h - 8); g.fillText(fmt(s.y1, 0), 4, 16);
    g.fillStyle = 'rgba(255,93,115,.8)'; g.fillText('■ fails a check', s.w - 260, 16); g.fillStyle = '#5ad7ff'; g.fillText('■ passes', s.w - 160, 16); g.fillStyle = '#ffb347'; g.fillText('● best trade-off', s.w - 100, 16);
  }
  $('exCv').addEventListener('click', (e) => {
    if (!EX) return; const r = e.target.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, s = exScale();
    let best = null, bd = 1e9; for (const p of EX.points) { const dd = Math.hypot(s.sx(p.x) - mx, s.sy(p.y) - my) - (p.pareto ? 8 : 0); if (dd < bd) { bd = dd; best = p; } }
    if (best && bd < 24) { S.d[S.lab] = Object.assign({}, best.d); S.preset[S.lab] = null; S.tests = null; buildParams(); markPresets(); recalc(); drawExplorer(); say(`Loaded that design: ${objLabel(EX.x).toLowerCase()} ${fmt(best.x, 0)}, ${objLabel(EX.y).toLowerCase()} ${fmt(best.y, 0)}${best.ok ? '' : '. It fails a check, so look at the red lights'}.`); }
  });

  /* ---------------- combining labs ---------------- */
  function combine() {
    const B = F.evaluate('battery', S.d.battery), E = F.evaluate('engine', S.d.engine), v = S.d.vehicle;
    const ev = S.d.engine.type === 'motor';
    v.pt = ev ? 'ev' : 'ice';
    if (ev) { v.kwh = +B.kwh.toFixed(1); v.packWhkg = Math.round(B.whkg); v.motorKw = Math.round(Math.min(E.peakKw, B.peakKw)); }
    else { v.engKw = Math.round(E.peakKw); }
    S.preset.vehicle = null; if (S.lab !== 'vehicle') switchLab('vehicle'); else { buildParams(); recalc(); }
    markPresets();
    return ev ? `Fitted your ${fmt(B.kwh, 1)} kWh ${B.chem.name} pack and ${fmt(E.peakKw, 0)} kW ${E.mt.name.toLowerCase()}${B.peakKw < E.peakKw ? ` (the pack can only deliver ${fmt(B.peakKw, 0)} kW, so that's the limit)` : ''}. 0–100 in ${fmt(S.R.t100, 1)} s, ${fmt(S.R.range, 0)} km range.`
      : `Fitted your ${fmt(E.peakKw, 0)} kW engine. 0–100 in ${fmt(S.R.t100, 1)} s, ${fmt(S.R.range, 0)} km range. (Your engine lab has a combustion engine; switch it to an electric motor to use your battery.)`;
  }

  /* ---------------- VEDA console ---------------- */
  const log = $('log');
  function say(text, cls = 'jv') { const p = document.createElement('p'); p.className = cls; p.textContent = text; log.appendChild(p); log.scrollTop = 1e9; if (cls === 'jv' && speakOn && 'speechSynthesis' in window) { try { speechSynthesis.cancel(); speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text.slice(0, 600)), { rate: 1.05 })); } catch (e) { } } return p; }
  let speakOn = false;
  $('spk').onclick = () => { speakOn = !speakOn; $('spk').setAttribute('aria-pressed', speakOn); $('spk').textContent = speakOn ? '🔊' : '🔈'; };
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) { $('mic').onclick = () => { const r = new SR(); r.lang = 'en-IN'; r.onresult = (e) => { $('q').value = e.results[0][0].transcript; send(); }; r.start(); }; } else $('mic').hidden = true;

  function summary() {
    const ms = L().metricsFor(D());
    return { lab: S.lab, design: D(), results: Object.fromEntries(ms.map(([k, l, u, dp]) => [k, S.R[k] == null ? null : +(+S.R[k]).toFixed(dp + 1)])), checks: S.R.checks.map(c => `${c.status}: ${c.name} - ${c.detail}`), stress: S.tests ? S.tests.map(t => `${t.status}: ${t.name} - ${t.headline}`) : 'not run' };
  }
  const paramSpec = () => Object.fromEntries(Object.entries(F.LABS).map(([lab, Lb]) => [lab, Lb.params.map(p => p.type === 'select' ? `${p.k} (${p.options.map(o => o[0]).join('|')})` : p.type === 'bool' ? `${p.k} (true|false)` : `${p.k} ${p.min}-${p.max}${p.unit ? ' ' + p.unit : ''}`).join(', ')]));
  const TOOLS = [
    { name: 'switch_lab', description: 'Open a lab: battery, engine (combustion engines and electric motors) or vehicle (cars, bikes, scooters, trucks).', parameters: { type: 'object', properties: { lab: { type: 'string', enum: ['battery', 'engine', 'vehicle'] } }, required: ['lab'] }, run: ({ lab }) => { switchLab(lab); return summary(); } },
    { name: 'set_params', description: 'Change design parameters in the current lab. Keys and ranges: ' + JSON.stringify(paramSpec()), parameters: { type: 'object', properties: { params: { type: 'object' } }, required: ['params'] }, run: ({ params }) => { for (const [k, v] of Object.entries(params || {})) { const p = L().params.find(x => x.k === k); if (!p) continue; let val = v; if (p.type === 'range') val = Math.max(p.min, Math.min(p.max, +v)); if (p.type === 'select' && typeof p.options[0][0] === 'number') val = +v; D()[k] = val; } S.preset[S.lab] = null; S.tests = null; buildParams(); markPresets(); recalc(); return summary(); } },
    { name: 'load_preset', description: 'Load a starting design. Presets per lab: ' + JSON.stringify(Object.fromEntries(Object.entries(F.LABS).map(([k, v]) => [k, Object.keys(v.presets)]))), parameters: { type: 'object', properties: { lab: { type: 'string' }, preset: { type: 'string' } }, required: ['preset'] }, run: ({ lab, preset }) => { if (lab && lab !== S.lab) switchLab(lab); if (L().presets[preset]) loadPreset(preset); return summary(); } },
    { name: 'stress_test', description: 'Run every stress test on the current design.', parameters: { type: 'object', properties: {} }, run: () => { stress(); return summary(); } },
    { name: 'explore', description: 'Try thousands of random combinations around the current design and plot two results against each other, showing the best trade-offs. Result keys per lab: ' + JSON.stringify(Object.fromEntries(Object.entries(F.LABS).map(([k, v]) => [k, Object.keys(v.objectives)]))), parameters: { type: 'object', properties: { x: { type: 'string' }, y: { type: 'string' }, n: { type: 'integer' } }, required: ['x', 'y'] }, run: ({ x, y, n }) => { $('explorer').hidden = false; fillExplorerAxes(); $('exX').value = x; $('exY').value = y; const e = runExplorer(Math.min(n || 3000, 20000)); return { tried: e.points.length, passing: e.passing, front: e.front.slice(0, 8).map(p => ({ [x]: +p.x.toFixed(1), [y]: +p.y.toFixed(1) })) }; } },
    { name: 'optimize', description: 'Search thousands of designs in the current lab for the best value of one result key, subject to constraints, and load the winner. Constraint ops: >=, <=, >, <.', parameters: { type: 'object', properties: { objective: { type: 'string' }, constraints: { type: 'array', items: { type: 'object', properties: { key: { type: 'string' }, op: { type: 'string' }, value: { type: 'number' } } } }, n: { type: 'integer' } }, required: ['objective'] }, run: ({ objective, constraints, n }) => optimizeNow(objective, constraints || [], n) },
    { name: 'combine_into_vehicle', description: 'Put the current Battery Lab pack and Engine Lab motor/engine into the Vehicle Lab design.', parameters: { type: 'object', properties: {} }, run: () => ({ note: combine(), ...summary() }) },
    { name: 'get_state', description: 'Current lab, design, results, checks and stress test results.', parameters: { type: 'object', properties: {} }, run: () => summary() },
  ];
  function optimizeNow(objective, constraints, n) {
    const o = F.optimize(S.lab, D(), objective, constraints, Math.min(n || 4000, 20000), (Date.now() & 0xffff) + 3);
    if (!o.best) return { found: false, tried: o.tried, note: 'No design met every constraint and check. Relax a constraint or change the mission.' };
    S.d[S.lab] = Object.assign({}, o.best.d); S.preset[S.lab] = null; S.tests = null; buildParams(); markPresets(); recalc();
    return { found: true, tried: o.tried, passing: o.passing, ...summary() };
  }

  /* offline understanding (works with no connection) */
  const NUM = /(-?\d+(?:\.\d+)?)/;
  const KEYWORDS = [
    [/series|\bs\b cells/, 's'], [/parallel/, 'p'], [/charge rate|fast.?charge|c.?rate/, 'chargeC'],
    [/bore/, 'bore'], [/stroke/, 'stroke'], [/compression/, 'cr'], [/boost/, 'boost'], [/redline|rev limit/, 'redline'], [/cylinders?/, 'cyl'],
    [/stator|diameter/, 'od'], [/stack|length of motor/, 'stack'], [/max (rpm|speed)|motor speed/, 'maxRpm'], [/voltage|bus/, 'bus'],
    [/battery size|kwh|battery capacity/, 'kwh'], [/motor power|motor kw/, 'motorKw'], [/engine power/, 'engKw'], [/tank/, 'tank'], [/rail size|frame rail|rail/, 'rail'], [/wall/, 'wall'], [/wheelbase/, 'wb'], [/crumple/, 'crush'], [/aero|drag factor/, 'aero'],
  ];
  const WORDSEL = { lfp: ['chem', 'lfp'], nmc: ['chem', 'nmc'], nca: ['chem', 'nca'], lto: ['chem', 'lto'], 'sodium': ['chem', 'na'], 'solid': ['chem', 'ssb'], '18650': ['format', 'c18650'], '21700': ['format', 'c21700'], '4680': ['format', 'c4680'], pouch: ['format', 'pouch'], prismatic: ['format', 'prism'], blade: ['format', 'prism'], immersion: ['cooling', 'immersion'], 'air cool': ['cooling', 'air'], 'liquid': ['cooling', 'liquid'],
    diesel: ['fuel', 'diesel'], hydrogen: ['fuel', 'h2'], e85: ['fuel', 'e85'], ethanol: ['fuel', 'e85'], cng: ['fuel', 'cng'], petrol: ['fuel', 'petrol'], 'twin turbo': ['aspiration', 'twin'], 'twin-turbo': ['aspiration', 'twin'], turbo: ['aspiration', 'turbo'], 'naturally aspirated': ['aspiration', 'na'], boxer: ['layout', 'boxer'], 'v engine': ['layout', 'v'], 'v layout': ['layout', 'v'], inline: ['layout', 'inline'],
    'axial': ['mtype', 'axial'], induction: ['mtype', 'induction'], ferrite: ['magnet', 'ferrite'], 'oil spray': ['mcool', 'oil'], 'oil cool': ['mcool', 'oil'], 'water': ['mcool', 'water'],
    carbon: ['mat', 'cf'], titanium: ['mat', 'ti'], aluminium: ['mat', 'al'], aluminum: ['mat', 'al'], 'mild steel': ['mat', 'mild'], 'high strength': ['mat', 'hss'], awd: ['drive', 'awd'], 'all wheel': ['drive', 'awd'], 'front wheel': ['drive', 'front'], 'rear wheel': ['drive', 'rear'] };
  const LABWORD = [[/battery|\bpack\b|\bcells?\b/, 'battery'], [/\bengine|\bmotor\b|cylinder|piston|turbine/, 'engine'], [/vehicle|\bcar\b|bike|motorcycle|scooter|truck|chassis|sedan|suv|hatch|pickup|supercar|hypercar/, 'vehicle']];
  function local(q) {
    const s = q.toLowerCase();
    if (/^(open|go to|switch to|show)\b/.test(s)) { for (const [re, lab] of LABWORD) if (re.test(s)) { if (/aircraft|plane|aero/.test(s)) break; switchLab(lab); return `Opened the ${F.LABS[lab].name}.`; } if (/aircraft|plane|aero/.test(s)) { location.href = '../studio/index.html'; return 'Opening the aircraft studio.'; } }
    if (/stress|torture|test it|break it/.test(s)) return stress();
    if (/combine|put .* (in|into) (a |the )?vehicle|use my battery/.test(s)) return combine();
    const m = s.match(/(?:design|build|make|create|i need|i want|give me)\b.*?(battery|pack|engine|\bmotor\b|\bcar\b|bike|scooter|vehicle|truck|suv|sedan)/);
    if (m || /optimi[sz]e|maximi[sz]e|minimi[sz]e|cheapest|lightest|most powerful|longest range|best/.test(s)) return autoDesign(s);
    if (/explore|combinations|sweep|trade.?off/.test(s)) { openExplorer(); const keys = Object.keys(L().objectives); const named = keys.filter(k => s.includes(k.toLowerCase()) || s.includes(objLabel(k).toLowerCase().split(' (')[0])); if (named.length >= 2) { $('exX').value = named[0]; $('exY').value = named[1]; runExplorer(); } return $('exInfo').textContent; }
    for (const [k, p] of Object.entries(L().presets)) if (s.includes(p.name.toLowerCase()) || s === k) { loadPreset(k); return `Loaded the ${p.name}.`; }
    let changed = [];
    for (const [w, [k, v]] of Object.entries(WORDSEL)) if (s.includes(w) && L().params.some(p => p.k === k)) { D()[k] = v; changed.push(k); }
    if (/electric motor|to a motor|make it electric/.test(s) && S.lab === 'engine') { D().type = 'motor'; changed.push('type'); }
    if (/electric|\bev\b/.test(s) && S.lab === 'vehicle') { D().pt = 'ev'; changed.push('pt'); }
    if (/combustion|petrol engine|ice\b/.test(s) && S.lab === 'vehicle') { D().pt = 'ice'; changed.push('pt'); }
    const num = s.match(NUM);
    if (num) for (const [re, k] of KEYWORDS) if (re.test(s) && L().params.some(p => p.k === k)) { const p = L().params.find(x => x.k === k); D()[k] = Math.max(p.min, Math.min(p.max, +num[1])); changed.push(k); break; }
    if (changed.length) { S.preset[S.lab] = null; S.tests = null; buildParams(); markPresets(); recalc(); return `Changed ${changed.join(', ')}. ${S.R.checks.filter(c => c.status !== 'ok').map(c => c.name + ': ' + c.detail).join(' ') || 'Every check passes.'}`; }
    return null;
  }
  function autoDesign(s) {
    let lab = S.lab; for (const [re, l] of LABWORD) if (re.test(s)) { lab = l; break; }
    if (lab !== S.lab) switchLab(lab);
    const tgt = s.match(/scooter|motor ?bike|bike|bus|truck|suv|car|sedan|hatch|supercar|hypercar/);
    if (tgt) { const t = tgt[0]; if (lab === 'battery') D().target = t === 'scooter' ? 'scooter' : /bike/.test(t) ? 'bike' : t === 'bus' ? 'bus' : t === 'truck' ? 'truck' : t === 'suv' ? 'suv' : 'car';
      if (lab === 'vehicle') D().body = t === 'scooter' ? 'scooter' : /bike/.test(t) ? 'bike' : t === 'truck' ? 'truck' : t === 'suv' ? 'suv' : /super|hyper/.test(t) ? 'super' : t === 'hatch' ? 'hatch' : 'sedan'; }
    if (lab === 'vehicle' && /electric|\bev\b|battery/.test(s)) D().pt = 'ev';
    const cons = []; let m;
    if ((m = s.match(/(\d+(?:\.\d+)?)\s*km(?! ?\/)/)) && !/km\/h/.test(m[0])) cons.push({ key: 'range', op: '>=', value: +m[1] });
    if ((m = s.match(/(?:under|below|less than|within|budget)\s*\$?\s*(\d+(?:,\d{3})*)/))) cons.push({ key: 'cost', op: '<=', value: +m[1].replace(/,/g, '') });
    if ((m = s.match(/(\d+(?:\.\d+)?)\s*kw\b/))) cons.push({ key: 'peakKw', op: '>=', value: +m[1] });
    if ((m = s.match(/(\d+(?:\.\d+)?)\s*(?:s|sec|seconds)\b.*100|0.?100.*?(\d+(?:\.\d+)?)\s*s/))) cons.push({ key: 't100', op: '<=', value: +(m[1] || m[2]) });
    if ((m = s.match(/under\s*(\d+)\s*kg|(?:lighter|less) than\s*(\d+)\s*kg/))) cons.push({ key: lab === 'battery' ? 'packKg' : 'mass', op: '<=', value: +(m[1] || m[2]) });
    let obj = /cheap|cost|budget/.test(s) && !cons.some(c => c.key === 'cost') ? 'cost' : /light/.test(s) ? (lab === 'battery' ? 'packKg' : 'mass') : /power|fast|quick/.test(s) ? (lab === 'vehicle' ? 't100' : 'peakKw') : /range|far/.test(s) && !cons.some(c => c.key === 'range') ? 'range' : 'cost';
    if (!(obj in L().objectives)) obj = Object.keys(L().objectives)[0];
    const r = optimizeNow(obj, cons.filter(c => S.R[c.key] !== undefined || c.key in L().objectives));
    if (!r.found) return `I tried ${r.tried.toLocaleString()} designs and none met ${cons.map(c => `${c.key} ${c.op} ${c.value}`).join(', ') || 'every check'}. Try relaxing a target.`;
    return `Tried ${r.tried.toLocaleString()} designs, ${r.passing.toLocaleString()} met your targets. Loaded the ${(L().objectives[obj] > 0 ? 'highest ' : 'lowest ') + objLabel(obj).toLowerCase()} one: ${L().metricsFor(D()).slice(0, 4).map(([k, l, u, dp]) => `${l.toLowerCase()} ${fmt(S.R[k], dp)} ${u}`).join(', ')}. Run a stress test next?`;
  }

  /* online reasoning through the same VEDA relay as the aircraft studio */
  const RELAY_DEFAULT = 'https://veda-relay.joydeep-das-1611.workers.dev';
  const relay = (() => { try { const u = new URLSearchParams(location.search).get('relay'); if (u) localStorage.setItem('veda.relay', u); return u || localStorage.getItem('veda.relay') || RELAY_DEFAULT; } catch (e) { return RELAY_DEFAULT; } })().replace(/\/+$/, '');
  let online = false; const hist = [];
  const SYSTEM = 'You are VEDA, the engineering design assistant inside VEDA Forge, a set of design labs for batteries, combustion engines, electric motors and vehicles (cars, bikes, scooters, trucks). The user is an aeronautical engineer who designs by talking to you. Use the tools to change designs, run stress tests, explore combinations and optimize; never invent numbers, read them from tool results. When asked to design something to targets, use optimize with constraints, then stress_test, then explain the result and what to change. Be concise and concrete: 2 to 5 short sentences, plain text, no markdown. Results are early-concept estimates from simplified physics; say so if the user is about to rely on them for real hardware.';
  async function relayCall(messages) {
    const r = await fetch(relay + '/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, tools: TOOLS.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })), max_tokens: 2500 }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.message || j.error || 'relay ' + r.status); return j;
  }
  async function askOnline(q) {
    hist.push({ role: 'user', content: q }); while (hist.length > 12) hist.shift(); if (hist[0].role !== 'user') hist.shift();
    const turn = [{ role: 'system', content: SYSTEM + '\n\nCurrent state: ' + JSON.stringify(summary()) }, ...hist];
    const p = say('thinking…');
    for (let round = 0; round < 7; round++) {
      const j = await relayCall(turn); const m = (j.choices && j.choices[0] && j.choices[0].message) || {};
      let content = (m.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#+\s*/gm, '').trim();
      const calls = m.tool_calls || [];
      if (!calls.length) { p.textContent = content || 'Done.'; hist.push({ role: 'assistant', content: p.textContent }); if (speakOn && 'speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(p.textContent.slice(0, 600))); log.scrollTop = 1e9; return; }
      turn.push({ role: 'assistant', content: content || null, tool_calls: calls });
      for (const c of calls) {
        const tool = TOOLS.find(t => t.name === (c.function && c.function.name)); let out;
        try { const args = c.function.arguments ? (typeof c.function.arguments === 'string' ? JSON.parse(c.function.arguments) : c.function.arguments) : {}; out = tool ? tool.run(args) : { error: 'unknown tool' }; } catch (e) { out = { error: String(e.message || e) }; }
        p.textContent = 'working: ' + (c.function.name || '').replace(/_/g, ' ') + '…';
        turn.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(out).slice(0, 6000) });
      }
    }
    p.textContent = 'That took too many steps; the changes so far are applied.';
  }
  async function send() {
    const q = $('q').value.trim(); if (!q) return; $('q').value = ''; say(q, 'me');
    const quick = /^(stress|explore|open|go to|switch|combine|undo)/i.test(q) || q.split(/\s+/).length <= 4;
    if (online && !quick) { try { await askOnline(q); return; } catch (e) { $('jstatus').textContent = 'VEDA online brain is busy; answering offline.'; } }
    let a; try { a = local(q); } catch (e) { a = null; console.error(e); }
    say(a || 'I can change any slider by name (“bore to 90”, “24 cells in parallel”), switch chemistry or fuel (“make it LFP”, “hydrogen”), run “stress test”, “explore cost vs range”, “combine”, or design to targets: “design a scooter battery with 150 km range under $900”.');
  }
  $('send').onclick = send;
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  (async () => {
    try { const r = await fetch(relay + '/health'); const j = await r.json(); online = !!(j.ok && j.key); } catch (e) { }
    $('jstatus').textContent = online ? 'VEDA online. Ask anything, or design to targets.' : 'VEDA offline command mode: sliders, presets, “stress test”, “explore”, “design … with 150 km range under $900”.';
  })();

  /* ---------------- wire up ---------------- */
  for (const t of document.querySelectorAll('.tab[data-lab]')) t.onclick = () => switchLab(t.dataset.lab);
  $('btnStress').onclick = () => say(stress());
  $('btnExplore').onclick = openExplorer;
  $('exRun').onclick = () => runExplorer();
  $('exClose').onclick = closeExplorer;
  $('exX').onchange = $('exY').onchange = () => runExplorer();
  $('btnCombine').onclick = () => say(combine());
  $('btnSend').onclick = () => say(combine());
  window.VEDAForge = { S, switchLab, setParam, stress, combine, local, optimizeNow, runExplorer, TOOLS };

  resize(); switchLab(S.lab); requestAnimationFrame(frameLoop);
  say('VEDA Forge online. Pick a lab and a preset, drag the sliders, or tell me what to build: “design an electric scooter with 120 km range under $1500”.');
  const ps = document.querySelectorAll('#boot p'); ps.forEach((p, i) => setTimeout(() => p.classList.add('on'), 150 + i * 220));
  setTimeout(() => { $('boot').style.opacity = 0; setTimeout(() => $('boot').remove(), 600); }, 1300);
})();
