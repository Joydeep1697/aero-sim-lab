/* VEDA Forge page: battery, engine/motor, vehicle and drone labs on the shared VEDA Design platform.
   Labs come from VEDA.Labs (web/labs/*.js); the console, tabs, relay, offline parser and project store are shared (web/shared/). */
(() => {
  'use strict';
  const { Labs, Project, Relay, Offline, Shell, Holo } = window.VEDA;
  const F = window.Forge, $ = (id) => document.getElementById(id), fmt = Holo.fmt;
  const PAGE = 'forge/index.html', LAB_IDS = ['battery', 'engine', 'vehicle', 'drone'];
  const firstPreset = (lab) => Object.keys(Labs.get(lab).presets)[0];

  /* ---------------- state, restored from the shared project ---------------- */
  const project0 = Project.load();
  const S = { lab: null, d: {}, preset: {}, R: null, tests: null, testAt: 0 };
  let CAL = null;  // measured data panel (web/shared/calib-ui.js)
  let VER = null;  // high-fidelity check panel (web/shared/verify-ui.js)
  let HW = null;   // hardware mode and build pack (web/parts/parts-ui.js), created once the console exists
  for (const lab of LAB_IDS) {
    const saved = Project.getDesign(project0, lab);
    S.d[lab] = Object.assign({}, Labs.get(lab).presets[firstPreset(lab)].d, saved || {});
    S.preset[lab] = saved ? Project.getPreset(project0, lab) : firstPreset(lab);
  }
  S.lab = Shell.hashLab() && LAB_IDS.includes(Shell.hashLab()) ? Shell.hashLab() : LAB_IDS.includes(project0.active) ? project0.active : 'battery';
  const L = () => Labs.get(S.lab), D = () => S.d[S.lab];
  const persist = () => Project.saveLab(S.lab, D(), S.preset[S.lab]);

  /* ---------------- parameters panel ---------------- */
  function visible(p) { const d = D(); if (!p.when) return true; return d.type === p.when || d.pt === p.when || d.config === p.when; }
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
    if (['type', 'pt', 'aspiration', 'config'].includes(k) && before !== v) buildParams();
    S.tests = null; recalc(); if (!live) markPresets();
  }
  /* Apply several changes through the plugin's own coercion (clamps ranges, checks options). */
  function setParams(lab, changes) {
    if (lab !== S.lab) switchLab(lab);
    const r = Labs.applyParams(L(), D(), changes);
    S.d[S.lab] = r.d; S.preset[S.lab] = null; S.tests = null; buildParams(); markPresets(); recalc();
    return r;
  }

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
  let nowLbl = null;
  function switchLab(lab) {
    if (!LAB_IDS.includes(lab)) return Shell.go(lab, PAGE);
    S.lab = lab; S.tests = null; closeExplorer();
    if (nowLbl) nowLbl.set(lab);
    try { history.replaceState(null, '', '#' + lab); } catch (e) { }
    $('btnCombine').hidden = lab !== 'vehicle' && lab !== 'drone'; $('btnSend').hidden = lab === 'vehicle' || lab === 'drone';
    $('btnCombine').textContent = lab === 'drone' ? '⇄ Use my battery + motor' : '⇄ Use my battery + engine';
    buildPresets(); buildParams(); recalc(); fillExplorerAxes();
  }

  /* ---------------- results ---------------- */
  const fidLabel = (R) => R.fidelity === 'verified' ? R.fidelity : R.cal ? `${R.fidelity} · calibrated to a ${R.cal.simulated ? 'simulated' : 'measured'} test` : R.fidelity;
  function recalc() {
    S.R = Labs.evaluate(L(), D());
    persist();
    const ms = L().metricsFor(D());
    $('metrics').innerHTML = ms.map(([k, l, u, dp]) => `<div class="m"><span>${l}</span><b>${fmt(S.R[k], dp)}<small>${u}</small></b></div>`).join('');
    $('checks').innerHTML = S.R.checks.map(c => `<div class="check"><i class="dot d-${c.status}"></i><div><b>${c.name}</b><span>${c.detail}</span></div></div>`).join('');
    renderTests();
    const R = S.R;
    $('hName').textContent = S.preset[S.lab] ? L().presets[S.preset[S.lab]].name : 'Custom ' + L().name.replace(' Lab', '').toLowerCase();
    $('hSub').textContent = L().hud(D(), R);
    const v = $('hVerdict'); v.className = 'verdict v-' + R.verdict; v.textContent = R.verdict === 'ok' ? 'ALL CHECKS PASS' : R.verdict === 'warn' ? 'PASSES WITH WARNINGS' : 'FAILS A CHECK';
    $('hFid').textContent = R.fidelity; $('hFid').classList.toggle('verified', R.fidelity === 'verified'); $('hFid').classList.remove('partly'); $('hFid').classList.toggle('calibrated', !!R.cal);
    $('hFid').textContent = fidLabel(R);
    if (S.lab === 'vehicle' && R.t100 == null) { $('hBig').textContent = fmt(R.t60, 1); $('hBigU').textContent = 's 0–60 km/h (cannot reach 100)'; }
    else { const [hk, hu] = L().hero; $('hBig').textContent = fmt(R[hk], ['t100', 'kwh', 'enduranceMin'].includes(hk) ? 1 : 0); $('hBigU').textContent = hu; }
    drawCurve();
    if (HW) HW.render();
    if (CAL) CAL.render();
    renderFleet();
  }
  function renderTests() {
    if (VER) VER.render();   // the mission climate of the tests is part of which verified result applies
    if (!S.tests) { $('tests').innerHTML = '<p class="note">Tap “Stress test” to torture this design.</p>'; return; }
    $('tests').innerHTML = S.tests.map(t => `<div class="check"><i class="dot d-${t.status}"></i><div><b>${t.name}: ${t.headline}</b><span>${t.desc}. ${t.detail}</span></div></div>`).join('');
    renderStandards(); renderUncertainty();
  }
  /* uncertainty bands (web/shared/uncertainty-core.js): the same tests, run 300 times with the model's uncertain inputs spread */
  function uncNow() { const U = window.VEDA.Uncertainty; return U && S.tests ? U.monteCarlo(F, S.lab, D(), S.testEnv || {}, { n: 300 }) : null; }
  function renderUncertainty() {
    const box = $('uncBox'); if (!box) return;
    const mc = S.tests ? uncNow() : null; box.hidden = !(mc && mc.ok); if (box.hidden) return;
    const f = (x, dp) => fmt(x, dp), row = (label, nom, lo, hi, dp, unit) => { const span = Math.max(Math.abs(hi - lo), 1e-9), a = lo - span * 0.25, w = span * 1.5;
      return `<tr><td>${label}</td><td class="n">${f(nom, dp)} ${unit}</td><td class="n">${f(lo, dp)}–${f(hi, dp)}</td><td><div class="bar"><i style="left:${(lo - a) / w * 100}%;width:${(hi - lo) / w * 100}%"></i><b style="left:${Math.min(99, Math.max(0, (nom - a) / w * 100))}%"></b></div></td></tr>`; };
    const unsure = mc.tests.filter(t => t.pOk >= 0.05 && t.pOk < 0.95);
    $('uncBody').innerHTML = `<p class="note">The concept number and its 90% band over ${mc.n} runs${mc.calibrated ? ', narrowed by your measured test' : ''}. Spread inputs: ${mc.inputs.map(i => `${i.label} ±${Math.round(i.sigma * 100)}%`).join(', ')}.</p>` +
      `<table class="unc"><tbody>${mc.metrics.map(m => row(m.label, m.nominal, m.p5, m.p95, m.dp, m.unit)).join('')}${mc.tests.filter(t => t.temp).map(t => row(t.name, t.temp.nominal, t.temp.p5, t.temp.p95, 0, '°C')).join('')}</tbody></table>` +
      (unsure.length ? unsure.map(t => `<div class="check"><i class="dot d-warn"></i><div><b>${t.name}: could go either way</b><span>Passes in ${Math.round(t.pOk * 100)}% of runs. Measure it on the prototype, or add margin.</span></div></div>`).join('') : `<p class="note">Every stress-test result holds in at least 95% of runs (or fails in nearly all: a design problem, not model doubt).</p>`) +
      `<p class="note">${mc.source}</p>`;
  }
  function uncertaintyText() { if (!S.tests) stress(pickedEnv()); const mc = uncNow(); if ($('uncBox') && innerWidth <= 980) $('uncBox').scrollIntoView({ behavior: 'smooth', block: 'start' }); return mc ? window.VEDA.Uncertainty.text(mc) : 'Uncertainty bands are not available here.'; }
  /* standards pre-check (web/shared/assurance-core.js): needs the stress tests; real parts tell it whether a BMS and fuse are there */
  const PRE_DOT = { likely: 'ok', risk: 'warn', fail: 'fail', missing: 'fail', lab: 'idle', supplier: 'idle' };
  function standardsNow() {
    const As = window.VEDA.Assurance; if (!As || !S.tests || !HW) return null;
    return As.precheck(HW.context());
  }
  function renderStandards() {
    const box = $('stdBox'); if (!box) return;
    const p = S.tests ? standardsNow() : null; box.hidden = !p; if (!p) return;
    const As = window.VEDA.Assurance, c = p.count, worst = (rows) => rows.some(x => PRE_DOT[x.status] === 'fail') ? 'fail' : rows.some(x => x.status === 'risk') ? 'warn' : rows.some(x => x.status === 'likely') ? 'ok' : 'idle';
    $('stdBody').innerHTML = `<p class="note">${(c.likely || 0)} likely, ${(c.risk || 0)} at risk, ${(c.fail || 0) + (c.missing || 0)} failing or missing, ${(c.lab || 0) + (c.supplier || 0)} need a lab or the part maker. ${As.DISCLAIMER}</p>` +
      p.standards.map(s => { const rows = p.rows.filter(x => x.std === s.id);
        return `<details class="std"><summary><i class="dot d-${worst(rows)}"></i><b>${s.name}</b><span>${s.title}</span></summary>` +
          rows.map(x => `<div class="check"><i class="dot d-${PRE_DOT[x.status]}"></i><div><b>${x.item}</b><span>${As.STATUS[x.status]}. ${x.how}</span></div></div>`).join('') +
          `<p class="note">Source: <a href="${s.url}" target="_blank" rel="noopener">${s.src}</a></p></details>`; }).join('');
  }
  function standardsText() {
    if (!S.tests) stress(pickedEnv());
    const p = standardsNow(); if (!p) return 'The standards pre-check is not available here.';
    const As = window.VEDA.Assurance, bad = p.rows.filter(x => x.status === 'fail' || x.status === 'missing'), risk = p.rows.filter(x => x.status === 'risk');
    if ($('stdBox') && innerWidth <= 980) $('stdBox').scrollIntoView({ behavior: 'smooth', block: 'start' });
    return `Standards pre-check against ${p.standards.map(s => s.name).join(', ')}: ${p.count.likely || 0} likely to pass, ${risk.length} at risk, ${bad.length} failing or missing, ${(p.count.lab || 0) + (p.count.supplier || 0)} need a lab test or the part maker's report. ` +
      (bad.length ? 'Fix first: ' + bad.map(x => `${As.STANDARDS[x.std].name} ${lcName(x.item)} (${x.how.replace(/\.$/, '')})`).join('; ') + '. ' : '') +
      (risk.length ? 'At risk: ' + risk.map(x => `${lcName(x.item)}`).join('; ') + '. ' : '') + 'This is a screen, not certification: only an accredited lab certifies.';
  }
  /* env (optional): mission climate, e.g. { hot: 50 }; heat tests then run at the hotter of their own case and env.hot */
  const lcName = (x) => /^(NdFeB|LFP|NMC|NCA|LTO|IP\d)/.test(x) ? x : x.charAt(0).toLowerCase() + x.slice(1);
  /* the climate picker: '' = standard test conditions, else a place from the climate library */
  const climateKey = () => ($('climate') && $('climate').value) || '';
  const pickedEnv = () => climateKey() ? F.Agent.missionEnv(F.place(climateKey())) : {};
  function setClimate(k) { if ($('climate')) { $('climate').value = F.PLACES[k] ? k : ''; try { localStorage.setItem('veda.climate', $('climate').value); } catch (e) { } } }
  function stress(env) {
    env = F.Agent.missionEnv(env);
    S.tests = Labs.runTests(L(), D(), S.R, env); S.testEnv = env; S.testAt = performance.now(); renderTests();
    if (innerWidth <= 980) $('tests').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const bad = S.tests.filter(t => t.status === 'fail'), warn = S.tests.filter(t => t.status === 'warn'), at = Object.keys(env).length ? ` (${F.envText(env)})` : '';
    return bad.length ? `Failed ${bad.length} of ${S.tests.length}${at}: ${bad.map(t => lcName(t.name) + ' (' + lcName(t.headline) + ')').join('; ')}.` : warn.length ? `Survived all ${S.tests.length}${at}, with warnings on ${warn.map(t => lcName(t.name)).join(', ')}.` : `Survived all ${S.tests.length} stress tests${at}.`;
  }
  /* a climate named in a typed command: "stress test at 50 °C", "stress test in Dubai" */
  const climateOf = (s) => { const c = F.climateOf(s); if (c.key || c.where) { const k = Object.keys(F.PLACES).find(p => F.PLACES[p].where === c.where); if (k) setClimate(k); } return Object.keys(c).length ? F.Agent.missionEnv(c) : pickedEnv(); };

  /* ---------------- curve chart (right panel) ---------------- */
  function drawCurve() {
    const c = $('curve'), W = c.clientWidth, H = c.clientHeight, dpr = devicePixelRatio || 1;
    c.width = W * dpr; c.height = H * dpr; const g = c.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
    const R = S.R; if (!R) return; let series = [], xl = '', h = '';
    if (L().curve) ({ h, xl, series } = L().curve(D(), R));
    else if (S.lab === 'engine') { h = 'Torque & power'; xl = 'rpm'; series = [{ pts: R.curve.map(p => [p.rpm, p.tq]), col: '#5ad7ff', lab: 'Nm' }, { pts: R.curve.map(p => [p.rpm, p.kw]), col: '#ffb347', lab: 'kW' }]; }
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

  /* ---------------- hologram canvas: each lab plugin draws itself ---------------- */
  const cv = $('cv'), ctx = cv.getContext('2d');
  let W = 0, H = 0;
  function resize() { const r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1; W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawCurve(); if (!$('explorer').hidden) drawExplorer(); }
  addEventListener('resize', resize);
  function frameLoop(t) {
    ctx.clearRect(0, 0, W, H); Holo.grid(ctx, W, H, t);
    try { L().draw(ctx, D(), S.R, t, { W, H, tests: S.tests, testAt: S.testAt, now: performance.now() }); } catch (e) { console.error(e); }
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
    if (best && bd < 24) { S.d[S.lab] = Object.assign({}, best.d); S.preset[S.lab] = null; S.tests = null; buildParams(); markPresets(); recalc(); drawExplorer(); con.say(`Loaded that design: ${objLabel(EX.x).toLowerCase()} ${fmt(best.x, 0)}, ${objLabel(EX.y).toLowerCase()} ${fmt(best.y, 0)}${best.ok ? '' : '. It fails a check, so look at the red lights'}.`); }
  });

  /* ---------------- cross-lab links: vehicle <- battery + engine/motor, drone <- battery + motor ---------------- */
  function combineDrone() {
    const B = Labs.evaluate(Labs.get('battery'), S.d.battery), E = Labs.evaluate(Labs.get('engine'), S.d.engine);
    const link = F.Drone.droneFromParts(S.d.drone, S.d.battery, B, S.d.engine, E);
    S.d.drone = Labs.applyParams(Labs.get('drone'), S.d.drone, link.changes).d;
    S.preset.drone = null; S.tests = null; if (S.lab !== 'drone') switchLab('drone'); else { buildParams(); recalc(); }
    markPresets();
    const R = S.R, fails = R.checks.filter(c => c.status === 'fail');
    return `Fitted your ${D().cells}S ${R.cell.name} pack (${fmt(D().mah / 1000, 1)} Ah)${S.d.engine.type === 'motor' ? ` and ${fmt(D().motorW / 1000, 1)} kW motors at ${D().kv} Kv` : ''}. ${link.notes.join(' ')} ${R.enduranceMin > 0 ? `Flight time ${fmt(R.enduranceMin, 1)} min, thrust/weight ${fmt(R.tw, 2)}` : 'It cannot take off'}${fails.length ? `; fails: ${fails.map(c => c.name.toLowerCase()).join(', ')}` : ''}.`.replace(/\s+/g, ' ');
  }
  function combine(target) {
    if (target === 'drone') return combineDrone();
    const B = Labs.evaluate(Labs.get('battery'), S.d.battery), E = Labs.evaluate(Labs.get('engine'), S.d.engine);
    const link = Project.links.powertrainForVehicle(B, E, S.d.engine);
    Object.assign(S.d.vehicle, link.changes);
    S.preset.vehicle = null; if (S.lab !== 'vehicle') switchLab('vehicle'); else { buildParams(); recalc(); }
    markPresets();
    const acc = S.R.t100 != null ? `0–100 in ${fmt(S.R.t100, 1)} s` : S.R.t60 != null ? `cannot reach 100 km/h (0–60 in ${fmt(S.R.t60, 1)} s)` : `cannot even reach 60 km/h (top speed ${fmt(S.R.vmax, 0)} km/h)`;
    return link.ev ? `Fitted your ${fmt(B.kwh, 1)} kWh ${B.chem.name} pack and ${fmt(E.peakKw, 0)} kW ${E.mt.name.toLowerCase()}${link.limitedBy === 'battery' ? ` (the pack can only deliver ${fmt(B.peakKw, 0)} kW, so that's the limit)` : ''}. ${acc[0].toUpperCase() + acc.slice(1)}, ${fmt(S.R.range, 0)} km range.`
      : `Fitted your ${fmt(E.peakKw, 0)} kW engine. ${acc[0].toUpperCase() + acc.slice(1)}, ${fmt(S.R.range, 0)} km range. (Your Engine Lab has a combustion engine; switch it to an electric motor to use your battery.)`;
  }

  /* ---------------- tools: shared by the online model and the offline planner ---------------- */
  const app = { design: (lab) => S.d[lab], result: (lab) => lab === S.lab ? S.R : Labs.evaluate(Labs.get(lab), S.d[lab]), setParams, combine, switchLab };
  const DRONE_WORDS = Offline.LAB_ALIASES.drone;
  function summary() {
    const ms = L().metricsFor(D());
    return { lab: S.lab, fidelity: S.R.fidelity, design: D(), results: Object.fromEntries(ms.map(([k, , , dp]) => [k, S.R[k] == null ? null : +(+S.R[k]).toFixed(dp + 1)])), checks: S.R.checks.map(c => `${c.status}: ${c.name} - ${c.detail}`), stress: S.tests ? S.tests.map(t => `${t.status}: ${t.name} - ${t.headline}`) : 'not run', stressClimate: S.tests ? (S.testEnv && S.testEnv.hot ? `heat tests at ${S.testEnv.hot} °C` : 'standard conditions') : undefined };
  }
  const labsHere = LAB_IDS.map(id => Labs.get(id));
  const TOOLS = [
    { name: 'switch_lab', description: 'Open a lab: battery, engine (combustion engines and electric motors), vehicle (cars, bikes, scooters, trucks), drone (quad, hexa and octo multirotors, VTOL quad-planes) or aircraft (opens the aircraft studio page).', parameters: { type: 'object', properties: { lab: { type: 'string', enum: [...LAB_IDS, 'aircraft'] } }, required: ['lab'] }, run: ({ lab }) => { if (lab === 'aircraft') { setTimeout(() => Shell.go('aircraft', PAGE), 1200); return { note: 'Opening the aircraft studio.' }; } switchLab(lab); return summary(); } },
    { name: 'set_params', description: 'Change design parameters in the current lab. Use these exact keys. ' + labsHere.map(p => `${p.id}: ${Labs.paramSpec(p)}`).join('. '), short: () => 'Change design parameters in the current lab (' + S.lab + '). Keys: ' + Labs.paramSpec(L()), parameters: { type: 'object', properties: { params: { type: 'object', description: 'key: value pairs, keys exactly as listed' } }, required: ['params'] }, run: ({ params }) => { const r = setParams(S.lab, params); return Object.assign(summary(), r.ignored.length ? { ignored: r.ignored, note: 'Those keys or values are not valid in this lab.' } : {}); } },
    { name: 'load_preset', description: 'Load a starting design. Presets per lab: ' + JSON.stringify(Object.fromEntries(labsHere.map(p => [p.id, Object.keys(p.presets)]))), parameters: { type: 'object', properties: { lab: { type: 'string', enum: LAB_IDS }, preset: { type: 'string' } }, required: ['preset'] }, run: ({ lab, preset }) => { if (lab && lab !== S.lab) switchLab(lab); if (L().presets[preset]) loadPreset(preset); return summary(); } },
    { name: 'stress_test', description: 'Run every stress test on the current design. Give place for a climate (heat, cold, altitude, sand, wind, monsoon) or ambientC for a temperature; heat tests then run at the hotter of their own case and the mission. Leave it out for the standard conditions.', parameters: { type: 'object', properties: { ambientC: { type: 'number', description: 'mission air temperature in °C, 30 to 70' }, place: { type: 'string', description: 'a place from the climate library (' + Object.values(F.PLACES).map(p => p.where).join(', ') + '): sets its heat, cold, altitude, sand, wind and rain tests' } } }, run: ({ ambientC, place } = {}) => { const env = place ? climateOf(place) : pickedEnv(); if (ambientC >= 30 && ambientC <= 70) env.hot = +ambientC; return { verdict: stress(env), ...summary() }; } },
    { name: 'fleet_costs', description: 'Delivery fleet running costs for the current electric vehicle design against the same vehicle on petrol: yearly electricity and petrol bills, energy saving, battery swaps per day, and range on a windy day in the picked climate. region: ' + Object.keys(F.PRICES).join(' or ') + ' (sets currency and prices). Optional inputs override (riders, kmDay, days, kwh price, fuel price per litre, lper100). Energy cost only: no purchase price, battery wear or maintenance.', parameters: { type: 'object', properties: { region: { type: 'string' }, riders: { type: 'number' }, kmDay: { type: 'number' }, days: { type: 'number' }, kwh: { type: 'number' }, fuel: { type: 'number' }, lper100: { type: 'number' } } },
      run: (inp = {}) => { if (S.lab !== 'vehicle') switchLab('vehicle'); renderFleet(); if (inp.region && F.PRICES[inp.region]) { $('fleetRegion').value = inp.region; $('fleetRegion').onchange(); } for (const [k] of FLEET_IN) if (inp[k] > 0) { fleetIn[k] = +inp[k]; const el = $('fl_' + k); if (el) el.value = inp[k]; } renderFleet(); const f = fleetNow(); return f.ok ? { text: fleetText(f), ...f } : f; } },
    { name: 'explore', description: 'Try thousands of random combinations around the current design and plot two results against each other, showing the best trade-offs. Result keys per lab: ' + JSON.stringify(Object.fromEntries(labsHere.map(p => [p.id, Object.keys(p.objectives)]))), parameters: { type: 'object', properties: { x: { type: 'string' }, y: { type: 'string' }, n: { type: 'integer' } }, required: ['x', 'y'] }, run: ({ x, y, n }) => { $('explorer').hidden = false; fillExplorerAxes(); $('exX').value = x; $('exY').value = y; const e = runExplorer(Math.min(n || 3000, 20000)); return { tried: e.points.length, passing: e.passing, front: e.front.slice(0, 8).map(p => ({ [x]: +p.x.toFixed(1), [y]: +p.y.toFixed(1) })) }; } },
    { name: 'optimize', description: 'Search thousands of designs in the current lab for the best value of one result key, subject to constraints, and load the winner. Constraint ops: >=, <=, >, <.', parameters: { type: 'object', properties: { objective: { type: 'string' }, constraints: { type: 'array', items: { type: 'object', properties: { key: { type: 'string' }, op: { type: 'string' }, value: { type: 'number' } } } }, n: { type: 'integer' } }, required: ['objective'] }, run: ({ objective, constraints, n }) => optimizeNow(objective, constraints || [], n) },
    { name: 'get_state', description: 'Current lab, design, results, checks and stress test results.', parameters: { type: 'object', properties: {} }, run: () => summary() },
    { name: 'real_parts', description: 'Hardware mode: real, buyable parts for the current design (cells, BMS, fuses, wire, motors, controllers, drone motors, props, ESCs, packs, tubes) with part numbers, quantities, approximate prices in USD and INR, the source of each value and fit checks against the design. apply=true changes the design to use exactly those parts and recalculates. Prices are approximate; say so.', parameters: { type: 'object', properties: { apply: { type: 'boolean' } } }, run: ({ apply } = {}) => { HW.toggle(true); const msg = apply ? HW.snap() : HW.summary(); const p = HW.current(); return p ? { message: msg, totalUsd: p.totalUsd, totalInr: p.totalInr, verdict: p.verdict, items: p.items.map(i => `${i.fit}: ${i.role}: ${i.mfr} ${i.pn} x${i.qty} ${i.unit} $${i.totalUsd} (${i.conf})`), checks: p.checks.map(c => `${c.status}: ${c.name} - ${c.detail}`), results: summary().results } : { message: msg }; } },
    { name: 'model_basis', description: 'The assumptions (named numbers with reasons) and the sources of the model tables behind the current lab, each source marked datasheet, typical or estimate. Use it when the user asks what VEDA assumes or where a number comes from.', parameters: { type: 'object', properties: {} }, run: () => F.basisText(S.lab) },
    { name: 'measured_data', description: 'Sim-to-real for the battery lab: compare VEDA\'s prediction with an imported test (CSV of time, cell temperature, current) and the fitted heat and cooling correction factors. action: "status" (default), "example" (load the simulated example ride), "apply" (use the fitted factors) or "clear" (remove the calibration). The user imports real files with the Import CSV button.', parameters: { type: 'object', properties: { action: { type: 'string', enum: ['status', 'example', 'apply', 'clear'] } } }, run: async (a) => !CAL ? 'Not available.' : a && a.action === 'example' ? await CAL.example() : a && a.action === 'apply' ? CAL.applyFit() : a && a.action === 'clear' ? CAL.clear() : CAL.summary() },
    { name: 'uncertainty', description: 'How sure VEDA is: Monte Carlo over the uncertain model inputs (cell capacity, resistance, cooling, energy use, prices, rotor power). Returns the 90% band of each key number and stress-test temperature, and which tests could go either way. Use it when the user asks how accurate, how sure or how confident a result is.', parameters: { type: 'object', properties: {} }, run: () => uncertaintyText() },
    { name: 'standards', description: 'Pre-compliance screen of the current design against real standards (UN 38.3 transport tests, AIS-156 India, UL 2271 / EN 50604-1 light EV packs, UN R100 / GB 38031 car packs, IEC 60529 IP code, MIL-STD-810H climate methods, IEC 60034 motors, drone rules and ASTM F3322). Each requirement gets: likely to pass, at risk, will fail, missing from the design, needs a lab test, or ask the part maker. Never call it certification.', parameters: { type: 'object', properties: {} }, run: () => standardsText() },
    { name: 'verification', description: 'High-fidelity check of the current design: for each solver case (PyBaMM cell heat, CalculiX frame or arm stress, OpenFOAM air cooling) the concept estimate and, if the verify workflow has run on exactly this design, the verified number and the difference. Use it whenever the user asks whether a result is verified, accurate or checked.', parameters: { type: 'object', properties: {} }, run: async () => VER ? await VER.summary() : 'Verification is not available here.' },
    { name: 'build_pack', description: 'Open the build pack for the current design: spec sheet (print to PDF), bill of materials with prices, wiring diagram, test plan with the predicted values to check, CAD script that makes a STEP file, and the design JSON for verification. The user downloads the files from the window that opens.', parameters: { type: 'object', properties: {} }, run: () => ({ message: HW.openPack() }) },
    { name: 'design_to_mission', description: 'The autonomous design agent. Give it the user\'s design goal as one sentence (machine, targets, budget, climate). It plans, searches thousands of designs, stress-tests the best 5 in the mission climate, diagnoses each failure, applies engineering fixes, retests, verifies the winner and returns a report; the user watches each step on a timeline. Use it for any request to design something to targets.', parameters: { type: 'object', properties: { goal: { type: 'string', description: 'the design goal in one sentence, in the user\'s words' } }, required: ['goal'] }, run: async ({ goal }) => { await runAgent(goal); return agentBrief(AG.result) || { error: 'no result' }; } },
    // lab-specific tools from each plugin, bound to this page
    ...labsHere.flatMap(p => p.tools.map(t => ({ name: t.name, description: t.description, parameters: t.parameters, run: (args) => t.run(args || {}, app) }))),
  ];
  function optimizeNow(objective, constraints, n) {
    const o = F.optimize(S.lab, D(), objective, constraints, Math.min(n || 4000, 20000), (Date.now() & 0xffff) + 3);
    if (!o.best) return { found: false, tried: o.tried, note: 'No design met every constraint and check. Relax a constraint or change the mission.' };
    S.d[S.lab] = Object.assign({}, o.best.d); S.preset[S.lab] = null; S.tests = null; buildParams(); markPresets(); recalc();
    return { found: true, tried: o.tried, passing: o.passing, ...summary() };
  }

  /* ---------------- offline understanding (works with no connection) ---------------- */
  const LABWORD = LAB_IDS.map(id => [Offline.LAB_ALIASES[id], id]);
  function autoDesign(s) {
    let lab = S.lab; for (const [re, l] of LABWORD) if (re.test(s)) { lab = l; break; }
    if (lab !== S.lab) switchLab(lab);
    const tgt = s.match(/scooter|e-?bike|motor ?bike|bike|bus|truck|suv|car|sedan|hatch|supercar|hypercar/);
    if (tgt) { const t = tgt[0]; if (lab === 'battery') D().target = t === 'scooter' ? 'scooter' : /^e-?bike/.test(t) ? 'ebike' : /bike/.test(t) ? 'bike' : t === 'bus' ? 'bus' : t === 'truck' ? 'truck' : t === 'suv' ? 'suv' : 'car';
      if (lab === 'vehicle') D().body = t === 'scooter' ? 'scooter' : /bike/.test(t) ? 'bike' : t === 'truck' ? 'truck' : t === 'suv' ? 'suv' : /super|hyper/.test(t) ? 'super' : t === 'hatch' ? 'hatch' : 'sedan'; }
    if (lab === 'vehicle' && /electric|\bev\b|battery/.test(s)) D().pt = 'ev';
    if (lab === 'drone') return autoDrone(s);
    S.R = Labs.evaluate(L(), D());
    const cons = []; let m;
    if ((m = s.match(/(\d+(?:\.\d+)?)\s*km(?! ?\/)/)) && !/km\/h/.test(m[0])) cons.push({ key: 'range', op: '>=', value: +m[1] });
    if ((m = s.match(/(?:under|below|less than|within|budget)\s*\$?\s*(\d+(?:,\d{3})*)/))) cons.push({ key: 'cost', op: '<=', value: +m[1].replace(/,/g, '') });
    if ((m = s.match(/(\d+(?:\.\d+)?)\s*kw\b/))) cons.push({ key: 'peakKw', op: '>=', value: +m[1] });
    if ((m = s.match(/(\d+(?:\.\d+)?)\s*(?:s|sec|seconds)\b.*100|0.?100.*?(\d+(?:\.\d+)?)\s*s/))) cons.push({ key: 't100', op: '<=', value: +(m[1] || m[2]) });
    if ((m = s.match(/under\s*(\d+)\s*kg|(?:lighter|less) than\s*(\d+)\s*kg/))) cons.push({ key: lab === 'battery' ? 'packKg' : 'mass', op: '<=', value: +(m[1] || m[2]) });
    let obj = /cheap|cost|budget/.test(s) && !cons.some(c => c.key === 'cost') ? 'cost' : /\blight(?:er|est)?\b/.test(s) ? (lab === 'battery' ? 'packKg' : 'mass') : /power|fast|quick/.test(s) ? (lab === 'vehicle' ? 't100' : 'peakKw') : /range|far/.test(s) && !cons.some(c => c.key === 'range') ? 'range' : 'cost';
    if (!(obj in L().objectives)) obj = Object.keys(L().objectives)[0];
    const r = optimizeNow(obj, cons.filter(c => S.R[c.key] !== undefined || c.key in L().objectives));
    if (!r.found) return `I tried ${r.tried.toLocaleString()} designs and none met ${cons.map(c => `${c.key} ${c.op} ${c.value}`).join(', ') || 'every check'}. Try relaxing a target.`;
    return `Tried ${r.tried.toLocaleString()} designs, ${r.passing.toLocaleString()} met your targets. Loaded the ${(L().objectives[obj] > 0 ? 'highest ' : 'lowest ') + objLabel(obj).toLowerCase()} one: ${L().metricsFor(D()).slice(0, 4).map(([k, l, u, dp]) => `${l.toLowerCase()} ${fmt(S.R[k], dp)} ${u}`).join(', ')}. Run a stress test next?`;
  }
  /* Drone missions: "a delivery drone that carries 5 kg for 25 minutes under $3000", "hexacopter with 40 min hover". */
  function autoDrone(s) {
    const d = D(); let m;
    const cfg = /\bufo\b|saucer|flying dis[ck]/.test(s) ? 'saucer' : /vtol|quad-?plane|fixed.?wing/.test(s) ? 'vtol' : /octo/.test(s) ? 'octo' : /hexa/.test(s) ? 'hexa' : /\bquad/.test(s) ? 'quad' : null;
    if (cfg) d.config = cfg;
    if ((m = s.match(/(?:carr(?:y|ies|ying)|payload(?: of)?|lift(?:s|ing)?|deliver(?:s|ing)?|with)\D{0,14}?(\d+(?:\.\d+)?)\s*kg/) || s.match(/(\d+(?:\.\d+)?)\s*kg\s*(?:payload|parcel|package|camera|load|cargo)/))) d.payload = Math.min(500, +m[1]);
    if (/passenger|person|people|air taxi/.test(s) && !m) d.payload = Math.max(d.payload, 100);
    S.R = Labs.evaluate(L(), d);
    const cons = [];
    if ((m = s.match(/(\d+(?:\.\d+)?)\s*(?:min|minute)/))) cons.push({ key: 'enduranceMin', op: '>=', value: +m[1] });
    if ((m = s.match(/(\d+(?:\.\d+)?)\s*km(?! ?\/)/))) cons.push({ key: 'rangeKm', op: '>=', value: +m[1] });
    if ((m = s.match(/(?:under|below|less than|within|budget)\s*\$?\s*(\d+(?:,\d{3})*)(?!\s*(?:kg|min|km|\d))/))) cons.push({ key: 'cost', op: '<=', value: +m[1].replace(/,/g, '') });
    if ((m = s.match(/(?:under|lighter than|less than)\s*(\d+(?:\.\d+)?)\s*kg/))) cons.push({ key: 'mass', op: '<=', value: +m[1] });
    let span = null;
    if ((m = s.match(/(\d+(?:\.\d+)?)\s*m(?:etre|eter)?s?\s*(?:wing|span)|(?:wing ?span|span)\D{0,8}(\d+(?:\.\d+)?)\s*m\b/))) { span = +(m[1] || m[2]); if (!cfg) { d.config = 'vtol'; } }
    const obj = /cheap|cost/.test(s) && !cons.some(c => c.key === 'cost') ? 'cost' : /\blight(?:er|est)?\b/.test(s) ? 'mass' : /fast|speed/.test(s) ? 'vmax' : /far|range/.test(s) && !cons.some(c => c.key === 'rangeKm') ? 'rangeKm'
      : /longest|maxim|most/.test(s) || !cons.length ? 'enduranceMin' : 'cost';
    // maximising with nothing to stop it grows giant drones: keep it a small drone unless the user set a mass or budget
    let capped = '';
    if (L().objectives[obj] > 0 && !cons.some(c => c.key === 'mass' || c.key === 'cost')) { const cap = Math.max(25, d.payload * 3); cons.push({ key: 'mass', op: '<=', value: cap }); capped = ` I kept it under ${fmt(cap, 0)} kg take-off mass${cap === 25 ? ' (the usual small-drone limit)' : ''}; give a weight or budget to change that.`; }
    const what = `${cfg ? CFG_NAMES[cfg] : 'drone'}${d.payload ? ` carrying ${fmt(d.payload, d.payload < 10 ? 1 : 0)} kg` : ''}`;
    const r = F.Drone.designMission({ config: cfg || (span ? 'vtol' : null), payload: d.payload, span, allowVtol: /far|range|km|long|map|survey/.test(s) }, obj, cons, 1200, (Date.now() & 0xffff) + 5);
    if (!r.best) return `I tried ${r.tried.toLocaleString()} ${what} designs and none met ${cons.map(c => `${c.key} ${c.op} ${c.value}`).join(', ') || 'every check'} while passing every check. Try a lighter payload, a shorter flight or a bigger budget.`;
    S.d.drone = Object.assign({}, r.best.d); S.preset.drone = null; S.tests = null; buildParams(); markPresets(); recalc();
    return `Tried ${r.tried.toLocaleString()} ${what} designs from ${Object.keys(L().presets).length} starting points, ${r.passing.toLocaleString()} passed. Loaded the ${(L().objectives[obj] > 0 ? 'highest ' : 'lowest ') + objLabel(obj).toLowerCase()} one, a ${CFG_NAMES[D().config]}${D().config === 'vtol' ? ` with a ${fmt(D().span, 1)} m wing` : ''}: ${L().metricsFor(D()).slice(0, 5).map(([k, l, u, dp]) => `${l.toLowerCase()} ${fmt(S.R[k], dp)} ${u}`.trim()).join(', ')}, about $${fmt(S.R.cost, 0)}.${capped} Run a stress test next?`;
  }
  const CFG_NAMES = { quad: 'quadcopter', hexa: 'hexacopter', octo: 'octocopter', vtol: 'VTOL quad-plane', saucer: 'disc VTOL (saucer)' };
  /* No tabs: aircraft messages go to the studio page (with the message), everything else to the right lab here. */
  const droneUnderstands = (s) => S.lab === 'drone' && Object.keys(Offline.matchParams(Labs.get('drone'), s).changes).length > 0;
  const forAircraft = (s) => Offline.LAB_ALIASES.aircraft.test(s) && !Offline.GROUND.test(s) && !DRONE_WORDS.test(s) && !droneUnderstands(s);
  const toAircraft = (q) => { setTimeout(() => Shell.handoff('aircraft', q), 700); return 'That is an aircraft job. Taking it to the aircraft studio…'; };
  const parser = Offline.create()
    .add({ id: 'aircraft', run: (s, q) => forAircraft(s) ? toAircraft(q) : null })
    .add({ id: 'snap', run: (s) => /\buse (these|those|the|real) (real )?parts|snap (it )?to (the )?real parts|match (the )?real parts/.test(s) ? HW.snap() : null })
    .add({ id: 'pack', run: (s) => /build ?pack|bill of materials|\bbom\b|spec ?sheet|wiring( diagram)?|\bcad\b|step file|test plan|parts list|shopping list/.test(s) ? HW.openPack() : null })
    .add({ id: 'basis', run: (s) => /assum|where do (the|your) (numbers|values|data) come from|\bsources?\b|how do you know|what is (this|it) based on/.test(s) ? F.basisText(S.lab) : null })
    .add({ id: 'calib', run: (s) => { if (!CAL) return null;
      if (/try the example|example (test|data|ride)/.test(s)) return CAL.example();
      if (/use (these|the) factors|apply (the )?(fit|calibration|factors)/.test(s)) return CAL.applyFit();
      if (/remove (the )?calibration|uncalibrate|reset calibration/.test(s)) return CAL.clear();
      if (/measured|import (a |my |the )?(test|csv|data|measurement)|upload|\bcsv\b|test data|sim.?to.?real|calibrat|thermometer|prototype data/.test(s)) { if (S.lab !== 'battery') switchLab('battery'); setTimeout(() => $('calBox').scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50); return CAL.summary(); }
      return null; } })
    .add({ id: 'uncertainty', run: (s) => /uncertain|how sure|confiden|error bar|\bband\b|monte carlo|worst case|margin of error/.test(s) ? uncertaintyText() : null })
    .add({ id: 'standards', run: (s) => /\bstandards?\b|complian|certif|homologat|un ?38\.?3|ais.?156|ul ?2271|en ?50604|r ?100\b|gb ?38031|mil.?std|ip ?rating|type approval/.test(s) ? standardsText() : null })
    .add({ id: 'verify', run: (s) => /\bverif|high.?fidelity|pybamm|calculix|openfoam|is (it|this|that) (accurate|right|real|checked)|how accurate/.test(s) ? (VER ? VER.summary() : null) : null })
    .add({ id: 'hardware', run: (s) => /hardware mode|real parts|buyable|part numbers?|what parts|which parts|cost to build/.test(s) ? (/\b(off|disable|stop)\b|concept mode/.test(s) ? HW.toggle(false) : HW.toggle(true)) : null })
    .add({ id: 'route', run: (s) => { const lab = Offline.pickLab(s, S.lab, labsHere); if (lab !== S.lab) switchLab(lab); return null; } })
    .add({ id: 'open', run: (s) => Offline.openCommand(s, LAB_IDS) ? `Here is the ${L().name}.` : null })
    .add({ id: 'fleet', run: (s) => /\bfleet|running cost|fuel (cost|bill)|electricity (cost|bill)|petrol (cost|bill)|how much (do|does|will) .*(save|cost)/.test(s) ? (S.lab !== 'vehicle' ? (switchLab('vehicle'), '') : '') + fleetText(fleetNow()) : null })
    .add({ id: 'climate', run: (s) => { const m = s.match(/^(?:climate|set (?:the )?climate(?: to)?|use (?:the )?climate(?: of)?)\s+(.+)/); if (!m) return null; const c = F.climateOf(m[1]); const k = Object.keys(F.PLACES).find(p => F.PLACES[p].where === c.where);
      if (!k) return 'I do not know that place yet. Places: ' + Object.values(F.PLACES).map(p => p.where).join(', ') + '.'; setClimate(k); return `Climate set to ${c.where}: ${F.envText(F.place(k))}. Stress tests now run there.`; } })
    .add({ id: 'stress', run: (s) => /stress|torture|test it|break it/.test(s) ? stress(climateOf(s)) : null })
    .add({ id: 'combine', run: (s) => /combine|put .* (in|into) (a |the )?(vehicle|drone)|use my battery/.test(s) ? combine(S.lab === 'drone' || DRONE_WORDS.test(s) ? 'drone' : 'vehicle') : null })
    .add({ id: 'design', run: (s) => ((/(?:design|build|make|create|i need|i want|give me)\b.*?(battery|pack|engine|\bmotor\b|\bcar\b|bike|scooter|vehicle|truck|suv|sedan|drone|copter|multirotor|vtol|quad-?plane|air taxi)/.test(s) && /\d|range|under|budget|cheap|light|power|fast|quick|far|passenger/.test(s)) || /optimi[sz]e|maximi[sz]e|minimi[sz]e|cheapest|lightest|most powerful|longest range|best/.test(s)) ? autoDesign(s) : null })
    .add({ id: 'explore', run: (s) => { if (!/explore|combinations|sweep|trade.?off/.test(s)) return null; openExplorer(); const keys = Object.keys(L().objectives); const named = keys.filter(k => s.includes(k.toLowerCase()) || s.includes(objLabel(k).toLowerCase().split(' (')[0])); if (named.length >= 2) { $('exX').value = named[0]; $('exY').value = named[1]; runExplorer(); } return $('exInfo').textContent; } })
    .add({ id: 'preset', run: (s) => { for (const lab of [S.lab, ...LAB_IDS.filter(x => x !== S.lab)]) for (const [k, p] of Object.entries(Labs.get(lab).presets)) if (s.includes(p.name.toLowerCase()) || s === k) { if (lab !== S.lab) switchLab(lab); loadPreset(k); return `Loaded the ${p.name}.`; } return null; } })
    .add({ id: 'params', run: (s) => {
      const { changes } = Offline.matchParams(L(), s);
      if (/electric motor|to a motor|make it electric/.test(s) && S.lab === 'engine') changes.type = 'motor';
      if (/electric|\bev\b/.test(s) && S.lab === 'vehicle') changes.pt = 'ev';
      if (/combustion|petrol engine|ice\b/.test(s) && S.lab === 'vehicle') changes.pt = 'ice';
      if (!Object.keys(changes).length) return null;
      const r = setParams(S.lab, changes);
      return `Changed ${r.changed.join(', ')}. ${S.R.checks.filter(c => c.status !== 'ok').map(c => c.name + ': ' + c.detail).join(' ') || 'Every check passes.'}`;
    } });
  const HELP = 'Just type what you want; I move to the right part by myself. I can change anything by name (“bore to 90”, “24 cells in parallel”, “18 inch props”), switch chemistry or fuel (“make it LFP”, “hydrogen”, “make it a hexacopter”), run “stress test”, “explore cost vs range”, “combine”, or design to targets: “design a scooter battery with 150 km range under $900”, “design a delivery drone that carries 5 kg for 25 minutes”. A design goal in one sentence starts the design agent: it plans, searches thousands of designs, stress-tests the best 5, fixes what breaks, verifies and reports. Or tap “Design for me”. For real hardware: “hardware mode” lists buyable parts with prices, “use these parts” matches the design to them, and “build pack” gives the spec sheet, parts list, wiring diagram, test plan and CAD.';

  /* ---------------- autonomous design agent: one sentence in, a visible step timeline, a verified-by-retest design out ----------------
     The loop itself is pure (forge/agent-core.js); this part animates it and shows every candidate it tests in the hologram. */
  const AG = { running: false, result: null, lab: null, env: {}, cands: {} };
  const EXAMPLES = {
    battery: 'Design a battery pack for Dubai delivery scooters: 50 °C summers, 150 km a day, under $800.',
    drone: 'Design a delivery drone that carries 5 kg for 25 minutes in Dubai.',
    vehicle: 'Design an electric car with 400 km range and 0-100 in 5 s under $45000.',
    engine: 'Design a 150 kW electric motor under 40 kg.',
  };
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const esc = (t) => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const paint = (t) => esc(t).replace(/[●✓]/g, '<i class="g">$&</i>').replace(/◐/g, '<i class="y">$&</i>').replace(/✕/g, '<i class="r">$&</i>');
  function agOpen(goal) {
    $('agent').hidden = false; $('app').classList.add('agentOn'); $('agEnd').hidden = true; $('agGoal').textContent = '“' + goal + '”';
    $('agSteps').innerHTML = F.Agent.STEPS.map(st => `<li class="ag s-wait" id="ag_${st.id}"><i class="agi"></i><details><summary><b>${st.name}</b><span class="ags">waiting</span></summary><div class="agl"></div></details></li>`).join('');
    requestAnimationFrame(resize);
    if (innerWidth <= 980) $('agent').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function agClose() { $('agent').hidden = true; $('app').classList.remove('agentOn'); requestAnimationFrame(resize); }
  function showDesign(lab, d, tests) {
    if (lab !== S.lab) switchLab(lab);
    S.d[lab] = Object.assign({}, d); S.preset[lab] = null; buildParams(); markPresets(); S.tests = null; recalc();
    S.tests = tests || null; S.testEnv = tests ? AG.env : {}; S.testAt = performance.now(); renderTests();
  }
  const testsFor = (lab, d) => Labs.runTests(Labs.get(lab), d, Labs.evaluate(Labs.get(lab), d), AG.env);
  function stepBody(e) {
    const list = e.step === 'stress' ? e.data.cands : e.step === 'retest' ? e.data : null;
    if (list) { AG.cands[e.step] = list; return e.lines.map((l, k) => `<button class="agc" data-step="${e.step}" data-k="${k}" title="Load this design">${paint(l)}</button>`).join(''); }
    return e.lines.map(l => `<p>${paint(l)}</p>`).join('');
  }
  $('agSteps').addEventListener('click', (ev) => {
    const b = ev.target.closest('.agc'); if (!b || AG.running) return;
    const c = AG.cands[b.dataset.step][+b.dataset.k];
    showDesign(AG.lab, c.d, testsFor(AG.lab, c.d));
    con.say(`Loaded design #${c.i} (${b.dataset.step === 'stress' ? 'before' : 'after'} fixes): ${c.name}.`);
  });
  async function runAgent(goal) {
    if (AG.running) return 'Still working on the last design; watch the timeline.';
    AG.running = true; AG.result = null; AG.cands = {}; closeExplorer(); agOpen(goal);
    const s = goal.toLowerCase(); let guess = S.lab; for (const [re, l] of LABWORD) if (re.test(s)) { guess = l; break; }
    const it = F.Agent.run(goal, { lab: guess, current: S.d[guess], seed: 7 });
    let prev = null;
    try {
      for (;;) {
        const { value: e, done } = it.next(); if (done) break;
        const li = $('ag_' + e.step), sum = li.querySelector('.ags');
        if (e.state === 'run') { li.className = 'ag s-run'; sum.textContent = 'working…'; if (innerWidth > 980) li.scrollIntoView({ block: 'nearest' }); await sleep(260); continue; }
        if (e.state === 'progress') { sum.textContent = e.summary; if (e.d) showDesign(AG.lab, e.d, e.tests); await sleep(e.d ? 520 : 140); continue; }
        if (e.step === 'plan') { AG.lab = e.data.lab; AG.env = F.Agent.missionEnv(e.data.env); if (AG.lab !== S.lab) switchLab(AG.lab); }
        if (e.step === 'report') AG.result = e.data;
        li.className = 'ag s-' + e.status; sum.textContent = e.summary; li.querySelector('.agl').innerHTML = stepBody(e);
        if (prev) prev.open = false;
        prev = li.querySelector('details'); prev.open = true;
        await sleep(e.step === 'report' ? 0 : 460);
      }
    } catch (err) { console.error(err); AG.running = false; return 'The design agent hit an error: ' + (err && err.message || err); }
    AG.running = false;
    const r = AG.result; if (!r) return 'Nothing to report.';
    if (r.winner) showDesign(r.lab, r.winner.d, testsFor(r.lab, r.winner.d));
    $('ag_verify').querySelector('details').open = true;
    $('agEnd').hidden = false;
    return r.text;
  }
  /* compact result for VEDA's reasoning service: it writes the explanation, the numbers come from here */
  const agentBrief = (r) => r && ({ ok: r.ok, fidelity: r.fidelity, lab: r.lab, targets: r.req.constraints.filter(c => c.key !== 'concept'), objective: r.objective, climateC: r.req.env.hot || null,
    assumptions: r.req.assumptions, notes: r.req.notes, tried: r.tried, passing: r.passing, report: r.text,
    winner: r.winner && { design: r.winner.name, params: r.winner.d, metrics: r.winner.metrics, designChecksNotOk: r.winner.checks.filter(c => c.status !== 'ok').map(c => `${c.status}: ${c.name}`), stress: r.winner.tests.map(t => `${t.status}: ${t.name} - ${t.headline}`), fixesKept: r.winner.fixes.map(f => `${f.rule} for ${f.test}: ${f.change} (${f.before} -> ${f.after})`), fixesRejected: r.winner.rejected.map(f => `${f.rule}: ${f.why}`), stillOpen: r.winner.open.map(f => `${f.test}: ${f.why}`) },
    candidates: r.candidates, tightMargins: r.tight,
    with5CMoreHeat: (r.hotStatus || []).map(h => `${h.name} would become ${h.status === 'fail' ? 'a FAIL' : 'a warning'}: ${h.headline}`) });
  $('agClose').onclick = agClose;
  $('agStress').onclick = () => con.say(stress(AG.lab === S.lab ? AG.env : {}));   // same climate as the mission
  $('agSave').onclick = () => {
    if (!AG.result) return;
    const blob = new Blob([JSON.stringify({ generator: 'VEDA Design agent', fidelity: 'concept estimate', goal: AG.result.req.text, ...agentBrief(AG.result) }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'veda-agent-report.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    con.say('Downloaded the agent report as JSON.');
  };

  /* ---------------- VEDA console (shared shell) + online reasoning through the relay ---------------- */
  /* the number check under an online reply (web/shared/factcheck-core.js) */
  const checkMark = (r) => r && r.ok && r.checked ? `✓ ${r.checked} number${r.checked === 1 ? '' : 's'} checked against VEDA's results${r.repaired ? ' after one self-correction' : ''}` : '';
  /* questions read; they do not change anything */
  const READ_ONLY = ['get_state', 'stress_test', 'model_basis', 'uncertainty', 'standards', 'verification'];
  const isQuestion = Relay.isQuestion;
  const snapshot = () => JSON.stringify({ lab: S.lab, d: S.d, preset: S.preset });
  function restore(snap) {
    if (snapshot() === snap) return false;
    const o = JSON.parse(snap);
    S.d = o.d; S.preset = o.preset; S.tests = null;
    for (const lab of LAB_IDS) Project.saveLab(lab, S.d[lab], S.preset[lab]);
    switchLab(o.lab);
    return true;
  }
  const SYSTEM = 'You are VEDA, the engineering design assistant inside VEDA Design, a platform of labs for batteries, combustion engines, electric motors, vehicles (cars, bikes, scooters, trucks), drones (multirotors and VTOL quad-planes) and aircraft. The user is an aeronautical engineer who designs by typing to you. There are no tabs: you decide which lab a request belongs to and open it with switch_lab before changing anything. Use the tools to change designs, run stress tests, explore combinations and optimize; never invent numbers, read them from tool results, and use parameter keys exactly as the tools list them. When asked to design something to targets (a mission in one sentence), call design_to_mission with the sentence of the user, then explain its report in plain words: what it chose and why, what failed in the stress tests and how it fixed it, what it rejected, and what is still open or tight. For small targeted changes use set_params or optimize. Change the design only when the user asks for a change; for a question (why, how much, what would you change), read the results and answer, and suggest changes without applying them. Never hide or soften a failing check. Be concise and concrete: 2 to 5 short sentences, plain text. Results are concept estimates from simplified physics; say so if the user is about to rely on them for real hardware, and warn that high-voltage packs and engines can cause fire, burns and electrocution.';
  const relay = Relay.create({ url: Relay.resolveUrl(location, (() => { try { return localStorage; } catch (e) { return null; } })()) });
  const con = Shell.console({
    log: $('log'), input: $('q'), sendBtn: $('send'), mic: $('mic'), speakBtn: $('spk'), status: $('jstatus'),
    onSend: async (q) => {
      if (forAircraft(q.toLowerCase())) return toAircraft(q);
      const mission = F.Agent.isMission(q);
      const quick = /^(stress|explore|open|go to|switch|combine|undo)/i.test(q) || q.split(/\s+/).length <= 4;
      if (mission) {
        // A mission always runs the agent itself: it is deterministic, tests at the mission climate and never skips a step.
        // Online, VEDA's reasoning service then only explains the result, reading every number from the agent's report.
        const report = await runAgent(q);
        if (!relay.online || !AG.result) return report;
        const p = con.pending('explaining…');
        const brief = JSON.stringify(agentBrief(AG.result));
        const ask = `The design agent has finished the mission "${q}". Its result (JSON): ${brief}\nExplain it to the user in plain words: what it chose and why, what failed in the stress tests and how it was fixed, what was rejected, and what is still open or tight. Use only numbers from this result and do not change the design. Each stress test runs at the conditions in its own line (the mission climate applies to the heat tests, not to cold-start or crash tests). Say "warning" for warnings and "fail" only for failures.`;
        try { let chk = null; const text = await relay.ask(ask, { system: SYSTEM, state: summary, tools: TOOLS.filter(t => t.name === 'get_state'), onProgress: p.update, onThinking: con.thinking, onCheck: (r) => { chk = r; } }); p.done(text); p.mark(checkMark(chk)); return; }
        catch (e) { p.remove(); con.status('VEDA online reasoning is busy; here is the agent report.'); return report; }
      }
      if (relay.online && !quick) {
        const p = con.pending('thinking…'), before = AG.result, snap = snapshot();
        // a question gets only the tools that read results, so it can never change the design (and each request is much smaller)
        const tools = isQuestion(q) ? TOOLS.filter(t => READ_ONLY.includes(t.name)) : TOOLS;
        try { let chk = null; const text = await relay.ask(q, { system: SYSTEM, state: summary, tools, onProgress: p.update, onThinking: con.thinking, onCheck: (r) => { chk = r; } }); p.done(text); p.mark(checkMark(chk)); return; }
        catch (e) {
          p.remove();
          if (AG.result && AG.result !== before) { con.status('VEDA online reasoning is busy; here is the agent report.'); return AG.result.text; }   // the agent already ran this turn: give its own report
          const undone = restore(snap);   // a half-finished online turn must not leave a changed design behind without an answer
          con.status('VEDA online reasoning is busy; answering offline.' + (undone ? ' The design is back as it was.' : ''));
        }
      }
      return parser.parse(q) || HELP;
    },
  });
  (async () => {
    await relay.health();
    con.status(relay.online ? 'VEDA online. Ask anything, or design to targets.' : 'VEDA offline command mode: type anything, e.g. “bore to 90”, “stress test”, “design a scooter battery with 150 km range under $900”.');
    const pend = Shell.takePending(PAGE);   // a message typed on the aircraft page that belongs here
    let link = null; try { link = new URLSearchParams(location.search).get('agent'); } catch (e) { }   // shareable demo: ?agent=<goal> (or ?agent=1 for this lab's example)
    if (pend) { $('q').value = pend.q; con.send(); }
    else if (link) { $('q').value = link === '1' ? (EXAMPLES[S.lab] || EXAMPLES.battery) : link; setTimeout(() => con.send(), 1500); }
  })();

  /* ---------------- hardware mode + build pack ---------------- */
  const agentDesignShown = () => AG.result && AG.result.winner && AG.lab === S.lab && JSON.stringify(AG.result.winner.d) === JSON.stringify(D());
  const packEnv = () => S.tests && S.testEnv && S.testEnv.hot ? S.testEnv : AG.lab === S.lab && AG.env.hot ? AG.env : {};
  /* ---------------- Dubai delivery fleet (vehicle lab) ---------------- */
  const FLEET_IN = [['riders', 'Riders', 1, ''], ['kmDay', 'km per rider per day', 1, 'km'], ['days', 'Working days a year', 1, ''],
    ['kwh', 'Electricity', 0.01, 'per kWh'], ['fuel', 'Petrol', 0.01, 'per litre'], ['lper100', 'Petrol use (blank = model)', 0.1, 'L/100']];
  const fleetIn = {};
  const region = () => ($('fleetRegion') && $('fleetRegion').value) || 'dubai';
  function fleetNow() { const inp = Object.assign({}, F.PRICES[region()] || {}, fleetIn); const lp = inp.lper100; delete inp.lper100; const f = F.fleet(D(), inp, pickedEnv()); if (f.ok && lp > 0) { f.lper100 = lp; f.litresDay = f.inp.kmDay * lp / 100; f.iceDay = f.litresDay * f.inp.fuel; const n = f.inp.riders * f.inp.days; f.iceYear = f.iceDay * n; f.saveYear = (f.iceDay - f.evDay) * n; f.litresYear = f.litresDay * n; f.lpUser = true; } return f; }
  let CUR = 'AED';
  const aed = (x) => CUR + ' ' + Math.round(x).toLocaleString();
  function fleetText(f) {
    if (!f.ok) return f.why;
    CUR = f.inp.cur || '';
    const p = f.inp, swaps = (x) => x <= 1 ? 'one battery lasts the day' : `${Math.ceil(x) - 1} swap${Math.ceil(x) - 1 > 1 ? 's' : ''} or top-up${Math.ceil(x) - 1 > 1 ? 's' : ''} a day`;
    return `${p.riders} riders × ${p.kmDay} km × ${p.days} days. Electric: ${fmt(f.whkm, 0)} Wh/km, ${aed(f.evYear)} a year in electricity. Same scooter on petrol: ${fmt(f.lper100, 1)} L/100 km${f.lpUser ? ' (your figure)' : ' (model: on the low side for stop-and-go riding, so the saving is cautious; enter the real figure for your bikes)'}, ${aed(f.iceYear)} a year. Energy saving ${aed(f.saveYear)} a year (energy only: no purchase, battery wear or maintenance). Range ${fmt(f.range, 0)} km: ${swaps(f.fullsDay)}${f.windRange ? `; on a ${f.windName || 'windy'} day (${fmt(f.windRange, 0)} km into the wind) ${swaps(f.fullsWindy)}` : ''}. Prices: ${p.src || 'yours'}`;
  }
  function renderFleet() {
    const box = $('fleetBox'); if (!box) return;
    box.hidden = S.lab !== 'vehicle'; if (box.hidden) return;
    if (!$('fleetIn').childElementCount) {
      $('fleetIn').innerHTML = FLEET_IN.map(([k, l, st, u]) => `<div class="field"><label for="fl_${k}">${l}${u ? ` <i>${u}</i>` : ''}</label><input type="number" inputmode="decimal" min="0" step="${st}" id="fl_${k}"></div>`).join('');
      const def = { riders: 100, kmDay: 150, days: 312 };
      $('fleetRegion').innerHTML = Object.entries(F.PRICES).map(([k, p]) => `<option value="${k}">${p.where} (${p.cur})</option>`).join('');
      $('fleetRegion').onchange = () => { delete fleetIn.kwh; delete fleetIn.fuel; const p = F.PRICES[region()]; $('fl_kwh').value = p.kwh; $('fl_fuel').value = p.fuel; renderFleet(); };
      for (const [k] of FLEET_IN) { const el = $('fl_' + k); if (def[k] != null) el.value = def[k]; else if (k !== 'lper100') el.value = F.PRICES[region()][k]; el.oninput = () => { const v = parseFloat(el.value); if (v > 0) fleetIn[k] = v; else delete fleetIn[k]; renderFleet(); }; }
    }
    const f = fleetNow();
    $('fleetOut').innerHTML = f.ok ? `<div class="metrics">${[['Electricity / year', aed(f.evYear)], ['Petrol / year', aed(f.iceYear)], ['Energy saving / year', aed(f.saveYear)], ['Electricity', fmt(f.mwhYear, 0) + ' MWh/yr'], ['Petrol avoided', Math.round(f.litresYear).toLocaleString() + ' L/yr'], [f.windRange ? `Range (${f.windName || 'windy'} day)` : 'Range', f.windRange ? `${fmt(f.range, 0)} (${fmt(f.windRange, 0)}) km` : `${fmt(f.range, 0)} km`]].map(([l, v]) => `<div class="m"><span>${l}</span><b>${v}</b></div>`).join('')}</div><p class="note">${fleetText(f)}</p>`
      : `<p class="note">${f.why}</p>`;
  }
  HW = window.VEDA.PartsUI.create({
    // same ?v= cache stamp as this script, so one stamp in index.html refreshes the library too
    libUrl: '../parts/parts.json' + (document.querySelector('script[src*="forge.js"]')?.getAttribute('src') || '').replace(/^[^?]*/, ''),
    lab: () => S.lab, labName: () => L().name, design: () => D(), result: () => S.R, title: () => $('hName').textContent,
    goal: () => agentDesignShown() ? AG.result.req.text : null,
    env: packEnv,
    tests: () => { if (S.tests) return { list: S.tests, ran: false }; const env = packEnv(); S.tests = Labs.runTests(L(), D(), S.R, env); S.testEnv = env; renderTests(); return { list: S.tests, ran: true }; },
    metrics: () => L().metricsFor(D()).map(([k, l, u, dp]) => ({ key: k, label: l, value: S.R[k] == null ? null : +(+S.R[k]).toFixed(dp + 1), text: `${fmt(S.R[k], dp)} ${u}`.trim() })),
    params: () => L().params.filter(visible).map(p => ({ label: p.label, text: p.type === 'select' ? ((p.options.find(o => String(o[0]) === String(D()[p.k])) || [0, D()[p.k]])[1]) : p.type === 'bool' ? (D()[p.k] ? 'yes' : 'no') : `${D()[p.k]} ${p.unit || ''}`.trim() })),
    apply: (changes) => setParams(S.lab, changes),
    say: (t) => con.say(t),
    fixes: () => F.Agent.FIXES[S.lab], forge: () => F, verified: () => VER ? VER.verifiedNow() : null,
  });
  VER = window.VEDA.VerifyUI.create({
    base: '../verified/', stamp: (document.querySelector('script[src*="forge.js"]')?.getAttribute('src') || '').replace(/^[^?]*/, ''),
    lab: () => S.lab, design: () => D(), result: () => S.R, env: packEnv, box: 'verBox', body: 'verBody', badge: 'hFid', baseLabel: () => fidLabel(S.R),
  });
  CAL = window.VEDA.CalibUI.create({
    lab: () => S.lab, design: () => D(), result: () => S.R, presets: () => L().presets, loadPreset: (k) => { if (S.lab !== 'battery') switchLab('battery'); loadPreset(k); },
    // a calibration is a property of the cells and cooling, not a new design: the preset name and verification key stay
    apply: (cal) => { const d = Object.assign({}, D()); if (cal) d.cal = cal; else delete d.cal; S.d[S.lab] = d; S.tests = null; recalc(); },
    say: (t) => con.say(t), exampleUrl: '../verified/examples/scooter-ride-pybamm.csv', box: 'calBox', body: 'calBody',
  });
  $('btnPack').onclick = () => con.say(HW.openPack());
  $('agPack').onclick = () => con.say(HW.openPack());

  /* ---------------- wire up ---------------- */
  nowLbl = Shell.nowLabel($('now'), S.lab);
  Shell.projectMenu({
    el: $('proj'), say: con.say,
    getProject: () => Project.load(),
    onRename: (name) => { Project.update(p => { p.name = name; }); con.say(`Project renamed to “${name}”.`); },
    onImport: (p) => { Project.save(p); location.hash = p.active && LAB_IDS.includes(p.active) ? p.active : S.lab; location.reload(); },
    onNew: () => { Project.save(Project.create()); location.reload(); },
  });
  addEventListener('hashchange', () => { const h = Shell.hashLab(); if (h && LAB_IDS.includes(h) && h !== S.lab) switchLab(h); });
  $('btnStress').onclick = () => con.say(stress(pickedEnv()));
  $('climate').innerHTML = '<option value="">Standard conditions</option>' + Object.entries(F.PLACES).map(([k, p]) => `<option value="${k}">${p.where}</option>`).join('');
  try { setClimate(localStorage.getItem('veda.climate') || ''); } catch (e) { }
  $('climate').onchange = () => { setClimate($('climate').value); con.say(climateKey() ? `Climate: ${F.place(climateKey()).where} (${F.envText(F.place(climateKey()))}). ` + stress(pickedEnv()) : 'Standard test conditions. ' + stress({})); renderFleet(); };
  $('btnAgent').onclick = () => { if (AG.running) return; if (!$('q').value.trim() || !F.Agent.isMission($('q').value)) $('q').value = EXAMPLES[S.lab] || EXAMPLES.battery; con.send(); };
  $('btnExplore').onclick = openExplorer;
  $('exRun').onclick = () => runExplorer();
  $('exClose').onclick = closeExplorer;
  $('exX').onchange = $('exY').onchange = () => runExplorer();
  $('btnCombine').onclick = () => con.say(combine(S.lab === 'drone' ? 'drone' : 'vehicle'));
  $('btnSend').onclick = () => con.say(combine());
  window.VEDAForge = { S, switchLab, setParam, setParams, stress, combine, parser, optimizeNow, runExplorer, TOOLS, summary, runAgent, AG, HW, isQuestion, READ_ONLY };

  resize(); switchLab(S.lab); requestAnimationFrame(frameLoop);
  if (!Shell.hasPending()) con.say('VEDA ready. Tell me what to build and I bring up the right parts: “design an electric scooter with 120 km range under $1500”, “design a delivery drone that carries 5 kg for 25 minutes”, “bore to 90”, or “make the wing span 40 m”. Give me a whole mission in one sentence and I design it by myself, step by step; or tap “Design for me”.');
  const ps = document.querySelectorAll('#boot p'); ps.forEach((p, i) => setTimeout(() => p.classList.add('on'), 150 + i * 220));
  setTimeout(() => { $('boot').style.opacity = 0; setTimeout(() => $('boot').remove(), 600); }, 1300);
})();
