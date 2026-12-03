/* Aero Design Studio: UI, 3D hologram, VEDA. Depends on core.js (window.AeroCore) and Three.js r128. */
{
const A = window.AeroCore, $ = id => document.getElementById(id), D2R = Math.PI / 180;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let D = A.clone(A.PRESETS.narrowbody), R = null, presetKey = 'narrowbody', committed = A.clone(D);
const undoStack = [], view = { holo: true, lift: true, cp: false, flow: true, xray: false, sys: 'all' };
A.ensureInt(D); committed = A.clone(D);
let RI = null, WX = null, CFDRES = null, cpGrid = null;
const stress = { on: false, key: 'monsoon', wx: A.clone(A.WEATHER.monsoon) };
const MATS = Object.entries(A.MATERIALS).map(([k, v]) => [k, v.label]);

/* ================= parameter panel ================= */
const isJet = () => A.CLASS[D.cls].jet;
const HS = ['ramjet', 'scramjet', 'ramscram', 'tbcc'];
const GROUPS = [
  ['Mission', [
    ['cls', 'Aircraft class', 'select', Object.keys(A.CLASS).map(k => [k, A.CLASS[k].label])],
    ['pax', 'Passengers', '', 0], ['range_km', 'Design range', 'km', 0], ['mach', 'Cruise Mach', '', 2], ['alt', 'Cruise altitude', 'm', 0],
    ['tw', () => isJet() ? 'Thrust / weight' : 'Power loading (hp/lb)', '', 3], ['clmax', 'Max lift coefficient, flaps down', '', 2],
    ['composite', 'Composite structure (−8 % empty weight)', 'bool']]],
  ['Fuselage', [['fus.on', 'Fuselage', 'bool'], ['fus.L', 'Length', 'm', 1], ['fus.D', 'Diameter', 'm', 2], ['fus.nose', 'Nose share of length', '', 2], ['fus.tail', 'Tail-cone share of length', '', 2]]],
  ['Wing', [['wing.span', 'Span', 'm', 1], ['wing.cr', 'Root chord', 'm', 2], ['wing.eta_k', 'Kink position (share of semi-span)', '', 2], ['wing.ck', 'Kink chord', 'm', 2], ['wing.ct', 'Tip chord', 'm', 2],
    ['wing.sweep_in', 'Inboard LE sweep', '°', 1], ['wing.sweep_out', 'Outboard LE sweep', '°', 1], ['wing.dihedral', 'Dihedral', '°', 1], ['wing.x_le', 'Root leading edge from nose', 'm', 2],
    ['wing.z', 'Wing position', 'select', [[-1, 'Low'], [0, 'Mid'], [1, 'High']]], ['wing.tc', 'Thickness / chord', '', 3]]],
  ['Tails', [['ht.on', 'Horizontal tail', 'bool'], ['ht.ttail', 'T-tail (on top of the fin)', 'bool'], ['ht.span', 'Tailplane span', 'm', 1], ['ht.cr', 'Tailplane root chord', 'm', 2], ['ht.ct', 'Tailplane tip chord', 'm', 2],
    ['ht.sweep', 'Tailplane sweep', '°', 1], ['ht.x_le', 'Tailplane position', 'm', 1], ['ht.z', 'Tailplane height', 'm', 1],
    ['vt.n', 'Fins', 'select', [[0, 'None'], [1, 'One'], [2, 'Twin']]], ['vt.height', 'Fin height', 'm', 1], ['vt.cr', 'Fin root chord', 'm', 2], ['vt.ct', 'Fin tip chord', 'm', 2], ['vt.sweep', 'Fin sweep', '°', 1], ['vt.x_le', 'Fin position', 'm', 1], ['vt.y', 'Twin-fin spacing', 'm', 1]]],
  ['Engines', [['eng.n', 'Number of engines', 'select', [[0, '0'], [1, '1'], [2, '2'], [3, '3'], [4, '4']]], ['eng.type', 'Engine type', 'select', Object.entries(A.ENGINES).map(([k, e]) => [k, e.label])],
    ['eng.mount', 'Engine position', 'select', [['wing', 'Under / on the wing'], ['aft', 'Rear fuselage'], ['top', 'On top, rear'], ['nose', 'Nose'], ['internal', 'Inside fuselage'], ['belly', 'Under the body (air-breathing inlet)']]],
    ['eng.boost', 'Rocket booster / carrier drop (ramjet, scramjet)', 'bool']]],
  ['Structure', [['int.mat_wing', 'Wing material', 'select', MATS], ['int.mat_fus', 'Fuselage material', 'select', MATS], ['int.spar_f', 'Front spar (share of chord)', '', 2], ['int.spar_r', 'Rear spar (share of chord)', '', 2],
    ['int.rib_pitch', 'Rib spacing', 'm', 2], ['int.frame_pitch', 'Fuselage frame spacing', 'm', 2], ['int.stringer_pitch', 'Stringer spacing', 'm', 2]]],
  ['Cabin', [['int.seat_pitch', 'Economy seat pitch', 'm', 2], ['int.premium_rows', 'Business-class rows', '', 0]]],
  ['Fuel system', [['int.fuel', 'Fuel', 'select', [['jet', 'Kerosene / JP-7'], ['h2', 'Liquid hydrogen']]], ['int.tank_span', 'Wing tanks reach (share of semi-span)', '', 2], ['int.centre_tank', 'Centre wing tank', 'bool'], ['int.aux_tank', 'Auxiliary fuselage tank', 'm³', 1]]],
  ['Landing gear', [['int.gear_h', 'Gear height below the belly', 'm', 2], ['int.tipback', 'Tip-back angle', '°', 1]]],
  ['Engine core', [['int.bpr', 'Bypass ratio (turbofan)', '', 1], ['int.opr', 'Overall pressure ratio', '', 0]]],
];
const LIM = Object.assign({}, A.LIMITS, { tw: [0.03, 1.3, 0.005] });
function buildParams() {
  $('params').innerHTML = GROUPS.map(([g, items], gi) => `<details ${gi < 3 ? 'open' : ''}><summary>${g}</summary><div class="grp">${items.map(([p, label, unit]) => {
    const id = 'p_' + p.replace('.', '_'), lab = typeof label === 'function' ? label() : label;
    if (unit === 'select') return `<div class="row"><label for="${id}">${lab}</label><select id="${id}" data-p="${p}"></select></div>`;
    if (unit === 'bool') return `<div class="row"><label for="${id}">${lab}</label><input type="checkbox" id="${id}" data-p="${p}"></div>`;
    const [lo, hi, st] = LIM[p] || [0, 100, 1];
    return `<div class="row"><label for="${id}" data-lab="${p}">${lab}</label><output id="${id}_o"></output><input type="range" id="${id}" data-p="${p}" min="${lo}" max="${hi}" step="${st}"></div>`;
  }).join('')}</div></details>`).join('');
  for (const [, items] of GROUPS) for (const [p, , unit, opts] of items) if (unit === 'select') $('p_' + p.replace('.', '_')).innerHTML = opts.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');
}
function syncParams() {
  for (const [, items] of GROUPS) for (const [p, label, unit, dec] of items) {
    const el = $('p_' + p.replace('.', '_')), v = A.get(D, p);
    if (unit === 'bool') el.checked = !!v;
    else if (unit === 'select') el.value = String(v);
    else if (v == null) { el.disabled = true; $(el.id + '_o').textContent = 'n/a'; }
    else { el.disabled = false; el.value = v; $(el.id + '_o').textContent = (+v).toFixed(dec) + (unit ? ' ' + unit : ''); }
    if (typeof label === 'function') document.querySelector(`[data-lab="${p}"]`).textContent = label();
  }
}
function onParam(e) {
  const p = e.target.dataset.p; if (!p) return;
  let v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  if (e.target.type === 'range' || /^-?\d+(\.\d+)?$/.test(v)) v = +v;
  A.set(D, p, v);
  if (p === 'cls') { const C = A.CLASS[v]; if (!C.jet && D.tw > 0.3) D.tw = 0.1; if (C.jet && D.tw < 0.2) D.tw = 0.3; }
  if (p === 'eng.type' && v === 'internal') D.eng.mount = 'internal';
  if (p === 'eng.type' && v === 'piston') D.eng.mount = 'nose';
  if (p === 'eng.type' && HS.includes(v)) { D.eng.mount = 'belly'; if (D.mach < A.ENGINES[v].lo) D.mach = Math.min(A.ENGINES[v].hi, Math.max(A.ENGINES[v].lo + 0.5, 5)); }
  if (p === 'eng.type' && !HS.includes(v) && D.eng.mount === 'belly') D.eng.mount = v === 'internal' ? 'internal' : 'wing';
  if (p === 'cls' || p === 'eng.type') A.ensureInt(D);
  if (e.type === 'change') commit();
  schedule();
}
const baseName = () => (D.name || 'Custom design').replace(/ \((modified|optimised)\)/g, '');
function commit() { if (JSON.stringify(committed) !== JSON.stringify(D)) { if (CFDRES) { CFDRES = null; cpGrid = null; syncLegend(); } undoStack.push(committed); if (undoStack.length > 60) undoStack.shift(); committed = A.clone(D); } }
let pending = false;
function schedule() { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; run(); }); }

/* ================= analysis panels ================= */
const t1 = (v, d = 1) => (v / 1000).toFixed(d) + ' t';
function run() {
  A.ensureInt(D); R = A.analyse(D); RI = A.internals(D, R); WX = A.weather(D, R, RI, stress.wx);
  syncParams(); renderAnalysis(); rebuild3D();
}
function renderAnalysis() {
  const C = A.CLASS[D.cls];
  $('hudName').textContent = D.name || 'Custom design';
  $('hudCls').textContent = `${C.label} · ${D.pax} seat${D.pax === 1 ? '' : 's'} · ${(R.feasible ? D.range_km : R.maxRange).toLocaleString()} km at Mach ${D.mach.toFixed(2)}`;
  const ban = $('banner');
  if (!R.feasible) {
    $('hudW0').textContent = R.maxRange ? `${R.maxRange.toLocaleString()} km` : 'no range';
    $('hudW0lab').textContent = 'maximum range of this airframe';
    ban.hidden = false;
    $('banTxt').textContent = R.maxRange
      ? `${D.range_km.toLocaleString()} km is out of reach: fuel plus structure would weigh more than the aircraft itself. This design tops out at ${R.maxRange.toLocaleString()} km, and the numbers shown are for that range (MTOW ${t1(R.W0)}). To go further: fewer seats, a bigger wing or span, composite structure, a lower cruise Mach, or start from the long-range widebody.`
      : 'This airframe cannot carry its payload any useful distance. Reduce payload or enlarge the wing.';
    if (renderAnalysis.lastBad !== D.range_km + ':' + D.pax) { renderAnalysis.lastBad = D.range_km + ':' + D.pax; say(R.maxRange ? `That range is beyond this airframe. Its maximum is ${R.maxRange.toLocaleString()} km; I am showing the aircraft sized for that. Try fewer seats, composite structure or the widebody preset.` : 'This payload cannot be carried with this wing.'); }
  } else { ban.hidden = true; $('hudW0lab').textContent = 'maximum take-off weight'; renderAnalysis.lastBad = null; }
  if (R.feasible) { const from = renderAnalysis.w || R.W0 * 0.6, to = R.W0, t0 = performance.now(); renderAnalysis.w = to;
    const tick = now => { const f = Math.min(1, (now - t0) / 500), e = 1 - (1 - f) ** 3; $('hudW0').textContent = t1(from + (to - from) * e); if (f < 1 && renderAnalysis.w === to) requestAnimationFrame(tick); };
    requestAnimationFrame(tick); }
  const eng = C.jet ? (R.Teng_kN ? `${R.Teng_kN.toFixed(0)} kN` : '—') : `${Math.round(D.tw * R.W0 * 2.20462 * 0.7457 / Math.max(D.eng.n, 1))} kW`;
  const figs = [
    [R.feasible ? 'Fuel for the mission' : `Fuel at max range`, t1(R.Wf)], [R.feasible ? 'Take-off weight' : 'Take-off weight at max range', t1(R.W0)], ['Empty weight', t1(R.We)], ['Cruise L/D', R.LD.toFixed(1)], ['Best L/D', R.LDmax.toFixed(1)],
    ['Wing area', R.S.toFixed(0) + ' m²'], ['Aspect ratio', R.AR.toFixed(1)], ['Zero-lift drag', (R.CD0 * 1e4).toFixed(0) + ' counts'], ...(D.mach >= 1 ? [['Wave drag', (R.CDwave * 1e4).toFixed(0) + ' counts'], ['Skin temperature', Math.round(R.Trec - 273) + ' °C']] : [['Drag-rise Mach', R.Mdd.toFixed(3)]]),
    ['Static margin', (R.SM * 100).toFixed(1) + ' % MAC'], ['Take-off field', isFinite(R.tofl) ? Math.round(R.tofl) + ' m' : (D.eng.boost ? 'air launch' : 'no static thrust')], [`Approach, ${(R.Vapp * 1.944).toFixed(0)} kt`, R.Vapp.toFixed(0) + ' m/s'],
    ['Fuel per seat', D.pax > 1 ? R.perSeat.toFixed(2) + ' L/100 km' : '—'], [C.jet ? 'Thrust per engine' : 'Power per engine', eng], ['Wing loading', (R.WS).toFixed(0) + ' kg/m²'],
  ];
  $('figs').innerHTML = figs.map(([l, v]) => `<div class="fig"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  $('checks').innerHTML = R.checks.concat(RI.checks).map(c => `<li class="${c.state}"><i></i><span>${esc(c.label)}</span><em>${esc(c.val)}</em></li>`).join('');
  // drag bars
  const dragItems = R.comps.map(c => [c.name, c.cf * c.ff * c.Q * c.Swet / R.S * 1.06 * 1e4]).concat([['Induced (lift)', R.k * R.CLc * R.CLc * 1e4], ['Wave (compressibility)', R.CDw * 1e4]]).filter(x => x[1] > 0.5);
  const dmax = Math.max(...dragItems.map(x => x[1]));
  $('dragBars').innerHTML = dragItems.map(([n, v]) => `<div><span>${esc(n)}</span><u style="width:${(v / dmax * 100).toFixed(1)}%"></u><b>${v.toFixed(0)} ct</b></div>`).join('');
  const wmax = Math.max(...R.groups.map(g => g.m));
  $('wtBars').innerHTML = R.groups.map(g => `<div><span>${esc(g.name)}</span><u style="width:${(g.m / wmax * 100).toFixed(1)}%;background:${g.name === 'Fuel' ? '#ffc04d' : g.name === 'Payload' ? '#3ddc97' : 'var(--holo)'}"></u><b>${t1(g.m)}</b></div>`).join('');
  drawSpan(); renderGauges(); renderInside(); renderStress();
  document.querySelectorAll('#presets .chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === presetKey));
}
function drawSpan() {
  const s = $('spanSvg'), W = s.clientWidth, H = s.clientHeight; if (!W) return;
  const pts = R.load.slice().sort((a, b) => a.y - b.y), b2 = R.b / 2, m = { l: 8, r: 8, t: 10, b: 20 };
  const total = pts.reduce((t, p, i) => t + p.gamma * (i ? Math.abs(p.y - pts[i - 1].y) : 0), 0) || 1;
  const g0 = 4 * total / (Math.PI * 2 * b2) * 2 / 2;  // ellipse with equal area
  const gm = Math.max(...pts.map(p => p.gamma), g0) * 1.08;
  const X = y => m.l + (y / b2 + 1) / 2 * (W - m.l - m.r), Y = g => H - m.b - g / gm * (H - m.t - m.b);
  const ell = []; for (let i = 0; i <= 60; i++) { const y = -b2 + 2 * b2 * i / 60; ell.push([X(y), Y(g0 * Math.sqrt(Math.max(0, 1 - (y / b2) ** 2)))]); }
  s.innerHTML = `<line x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}" stroke="rgba(90,215,255,.3)"/>`
    + `<path d="M${ell.map(p => p.join(',')).join('L')}" fill="none" stroke="#8aa3bf" stroke-dasharray="5 4"/>`
    + `<path d="M${X(-b2)},${H - m.b}L${pts.map(p => X(p.y).toFixed(1) + ',' + Y(p.gamma).toFixed(1)).join('L')}L${X(b2)},${H - m.b}" fill="rgba(90,215,255,.18)" stroke="#5ad7ff" stroke-width="2"/>`
    + `<text x="${m.l}" y="${H - 5}">left tip</text><text x="${W - m.r}" y="${H - 5}" text-anchor="end">right tip</text><text x="${W / 2}" y="${H - 5}" text-anchor="middle">span efficiency e = ${R.e.toFixed(2)}</text>`;
}

/* ================= inside + stress panels ================= */
const SUBS = [['all', 'Everything'], ['structure', 'Structure'], ['cabin', 'Cabin'], ['fuel', 'Fuel'], ['gear', 'Landing gear'], ['engine', 'Engine core']];
function setSys(k) { view.sys = k; if (!view.xray) { view.xray = true; $('vXray').setAttribute('aria-pressed', true); } renderInside(); syncXray(); rebuild3D(); focusSys(k); }
function focusSys(k) {
  const f = D.fus, g = RI.gear, L = f.on ? f.L : R.wst[0].c;
  let p = null, dist = sizeRef * 1.1, dir = [-0.9, 0.55, 0.85];
  if (k === 'engine' && anchors.engine) { p = anchors.engine; dist = Math.max(6, (R.nacelle ? R.nacelle.ln : 4) * 2.6); dir = [-0.6, 0.35, 1]; }
  else if (k === 'gear') { p = [g.xm - 1, g.ym * 0.6, g.zg + 1]; dist = Math.max(8, (g.zBot - g.zg) * 6 + 6); dir = [-0.7, 0.18, 1]; }
  else if (k === 'cabin') { p = f.on ? [L * 0.45, 0, 0] : [R.wst[0].x + 0.4 * R.wst[0].c, 0, 0]; dist = L * 0.75; dir = [-0.35, 1, 0.55]; }
  else if (k === 'fuel' || k === 'structure') { p = [R.xmacLE + 0.4 * R.cbar, D.wing.span * 0.2, R.wst[0].z]; dist = D.wing.span * 0.85; dir = [-0.5, 0.9, 0.6]; }
  if (!p) { frame('3q'); return; }
  tmpV.set(...P3(...p)); craft.localToWorld(tmpV);
  const d = new THREE.Vector3(...dir).normalize().multiplyScalar(dist);
  controls.target.copy(tmpV); camera.position.copy(tmpV).add(d); controls.update();
}
function syncXray() {
  $('sysbar').hidden = !view.xray;
  const chips = SUBS.map(([k, l]) => `<button class="chip" data-sys="${k}" aria-pressed="${view.sys === k}">${l}</button>`).join('');
  $('sysbar').innerHTML = chips; $('subTabs').innerHTML = chips;
}
function renderInside() {
  const S = RI.struct, F = RI.fus, C = RI.cabin, Fu = RI.fuel, Gr = RI.gear, E = RI.engine, k = view.sys;
  const mm = v => (v * 1000).toFixed(1) + ' mm', items = [];
  if (k === 'all' || k === 'structure') items.push(['Root bending moment', (S.rootM / 1e6).toFixed(1) + ' MN·m'], ['Root skin + spar caps', mm(S.tRoot)], ['Wing box material', t1(S.wingStruct)], ['Ribs per aircraft', S.ribs],
    ['Tip deflection at 1 g', S.tipDefl.toFixed(2) + ' m'], ['Design load', `${S.nLim} g limit · ${S.nUlt.toFixed(2)} g ultimate`], ...(D.fus.on ? [['Fuselage skin (pressure)', mm(F.tFus)], ['Frames / stringers', `${F.frames} / ${F.stringers}`]] : []));
  if ((k === 'all' || k === 'cabin') && C.kind === 'tube') items.push(['Seats abreast', `${C.abreast} · ${C.aisles} aisle${C.aisles === 1 ? '' : 's'}`], ['Rows', `${C.premRows ? C.premRows + ' business + ' : ''}${C.econRows} economy`],
    ['Cabin length used', `${C.need.toFixed(1)} of ${C.avail.toFixed(1)} m`], ['Exit pairs', C.exitPairs], ...(C.cargo != null ? [['Cargo holds', C.cargo.toFixed(0) + ' m³']] : []), ['Lavatories · galleys', `${C.lavs} · ${C.galleys}`]);
  if ((k === 'all' || k === 'cabin') && C.kind === 'bwb') items.push(['Seats placed in centre-body', `${C.placed} of ${D.pax}`]);
  if (k === 'all' || k === 'fuel') items.push(['Fuel capacity', t1(Fu.cap)], ['Mission fuel', t1(Fu.need)], ['Wing tanks', (Fu.Vw).toFixed(1) + ' m³'], ['Centre + aux tanks', (Fu.Vc + Fu.Vaux).toFixed(1) + ' m³'], ...(Fu.Vfus ? [['Fuselage tanks', Fu.Vfus.toFixed(1) + ' m³']] : []), ['Fuel', Fu.kind]);
  if (k === 'all' || k === 'gear') items.push(['Main wheels', `${Gr.wheels} on ${Gr.struts} legs`], ['Nose-wheel load', (Gr.noseShare * 100).toFixed(0) + ' %'], ['Tail-strike angle', Gr.strike.toFixed(1) + '°'], ...(Gr.engClear != null ? [['Engine ground clearance', Gr.engClear.toFixed(2) + ' m']] : []));
  if ((k === 'all' || k === 'engine') && E.bpr != null) items.push(['Bypass ratio', E.bpr.toFixed(1)], ['Pressure ratio', E.opr.toFixed(0)], ['Cruise fuel burn (TSFC)', E.sfc.toFixed(3) + ' /h'], ['Fan diameter', E.fanD.toFixed(2) + ' m'],
    ['Stages: LPC · HPC · HPT · LPT', `${E.stages.lpc} · ${E.stages.hpc} · ${E.stages.hpt} · ${E.stages.lpt}`]);
  if ((k === 'all' || k === 'engine') && HS.includes(D.eng.type)) items.push(['Engine', E.label], ['Mode at cruise', `${E.mode} · Mach ${D.mach.toFixed(1)}`], ['Specific impulse', Math.round(E.isp) + ' s'], ['Fuel', Fu.kind],
    ['Skin temperature', Math.round(RI.heat.Trec - 273) + ' °C'], ['Leading-edge temperature', Math.round(RI.heat.Tstag - 273) + ' °C'], ...(R.selfTO ? [] : [['Launch', D.eng.boost ? `rocket booster ≈ ${t1(R.boostM)}` : 'needs a booster']]));
  else if ((k === 'engine') && E.bpr == null) items.push(['Engine', E.label || D.eng.type], ['Cruise fuel burn', E.sfc.toFixed(3) + ' /h'], ...(D.mach >= 1.5 ? [['Skin temperature', Math.round(RI.heat.Trec - 273) + ' °C']] : []));
  $('insideFigs').innerHTML = items.map(([l, v]) => `<div class="fig"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  drawSeatMap();
  syncXray();
}
function drawSeatMap() {
  const s = $('seatSvg'), wrap = $('seatWrap'), C = RI.cabin;
  const show = (view.sys === 'all' || view.sys === 'cabin') && C.seats && C.seats.length;
  wrap.style.display = show ? '' : 'none'; if (!show) return;
  const W = s.clientWidth || 300, H = s.clientHeight || 170, seats = C.seats;
  const xs = seats.map(p => p.x), ys = seats.map(p => p.y), x0 = Math.min(...xs) - 1.5, x1 = Math.max(...xs) + 1.5, yh = Math.max(...ys.map(Math.abs)) + 0.6;
  const sx = Math.min((W - 12) / (x1 - x0), (H - 20) / (2 * yh) * 1.0), ox = (W - (x1 - x0) * sx) / 2, oy = H / 2;
  const X = x => ox + (x - x0) * sx, Y = y => oy + y * sx;
  let g = `<rect x="${X(x0)}" y="${Y(-yh)}" width="${(x1 - x0) * sx}" height="${2 * yh * sx}" rx="${yh * sx}" fill="rgba(90,215,255,.06)" stroke="rgba(90,215,255,.45)"/>`;
  g += seats.map(p => `<rect class="${p.prem ? 'p' : 's'}" x="${X(p.x) - 0.2 * sx}" y="${Y(p.y) - 0.2 * sx}" width="${0.4 * sx}" height="${0.4 * sx}" rx="1"/>`).join('');
  if (C.exits) g += C.exits.map(x => `<rect x="${X(x) - 0.5 * sx}" y="${Y(-yh) - 3}" width="${sx}" height="4" fill="#ff7a59"/><rect x="${X(x) - 0.5 * sx}" y="${Y(yh) - 1}" width="${sx}" height="4" fill="#ff7a59"/>`).join('');
  g += `<text x="6" y="${H - 4}">nose ←</text><text x="${W - 6}" y="${H - 4}" text-anchor="end">${seats.length} seats · exits in orange</text>`;
  s.innerHTML = g;
}
const WXCTL = [['elev', 'Airport elevation', 'm', 0, 0, 4500, 10], ['dT', 'Temperature vs standard', '°C', 0, -45, 45, 1], ['wind', 'Cruise wind (− headwind / + tailwind)', 'm/s', 0, -90, 60, 1],
  ['xwind', 'Crosswind at landing', 'm/s', 1, 0, 30, 0.5], ['gust', 'Gust velocity', 'm/s', 1, 0, 26, 0.1], ['rwy', 'Runway length', 'm', 0, 800, 4500, 50]];
function buildStressCtl() {
  $('wxChips').innerHTML = Object.entries(A.WEATHER).map(([k, w]) => `<button class="chip" data-wx="${k}">${esc(w.name)}</button>`).join('') + `<button class="chip primary" id="wxGo">Run test</button>`;
  $('wxCtl').innerHTML = WXCTL.map(([k, l, u, dec, lo, hi, st]) => `<div class="row"><label for="wx_${k}">${l}</label><output id="wx_${k}_o"></output><input type="range" id="wx_${k}" data-wx-k="${k}" min="${lo}" max="${hi}" step="${st}"></div>`).join('')
    + `<div class="row"><label for="wx_runway">Runway surface</label><select id="wx_runway" data-wx-k="runway"><option value="dry">Dry</option><option value="wet">Wet</option><option value="snow">Snow / slush</option></select></div>`
    + `<div class="row"><label for="wx_icing">Ice on the wings</label><input type="checkbox" id="wx_icing" data-wx-k="icing"></div>`;
}
function renderStress() {
  const wx = stress.wx;
  for (const [k, , u, dec] of WXCTL) { const el = $('wx_' + k); if (!el) continue; el.value = wx[k]; let t = (+wx[k]).toFixed(dec) + ' ' + u;
    if (k === 'dT') t = `${(A.isa(wx.elev).T + wx.dT - 273.15).toFixed(0)} °C (ISA${wx.dT >= 0 ? '+' : ''}${wx.dT})`; if (k === 'wind') t = wx.wind < 0 ? `${-wx.wind} m/s head` : wx.wind > 0 ? `${wx.wind} m/s tail` : 'calm'; $('wx_' + k + '_o').textContent = t; }
  $('wx_runway').value = wx.runway; $('wx_icing').checked = !!wx.icing;
  document.querySelectorAll('#wxChips [data-wx]').forEach(b => b.setAttribute('aria-pressed', b.dataset.wx === stress.key));
  $('wxGo').textContent = stress.on ? 'Stop test' : 'Run test';
  $('wxFigs').innerHTML = [['Peak gust load', WX.nGust.toFixed(2) + ' g'], ['Strength margin', (WX.margin * 100).toFixed(0) + ' %'], ['Take-off distance', R.selfTO === false ? 'air launch' : Math.round(WX.tofl) + ' m'], ['Landing distance', Math.round(WX.lfl) + ' m'],
    ['Max take-off weight here', t1(WX.wAllow)], ['Crosswind limit', (WX.xlim * 1.944).toFixed(0) + ' kt']].map(([l, v]) => `<div class="fig"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  $('wxRes').innerHTML = WX.res.map(c => `<li class="${c.state}"><i></i><span>${esc(c.label)}</span><em>${esc(c.val)}</em></li>`).join('');
  $('livegBox').hidden = !stress.on; $('wxName').textContent = stress.on ? `${wx.name || 'Custom weather'} · wing flex true scale` : '';
  $('vStress').setAttribute('aria-pressed', stress.on);
}
function setStress(on, key) {
  if (key && A.WEATHER[key]) { stress.key = key; stress.wx = A.clone(A.WEATHER[key]); }
  if (on != null) stress.on = on;
  WX = A.weather(D, R, RI, stress.wx); renderStress(); buildWeatherFx();
}

/* ================= 3D ================= */
const view3d = $('view');
const U = { time: { value: 0 }, sweep: { value: -1e4 }, sweepW: { value: 1 }, lines: { value: 1 }, flex: { value: 0 }, b2: { value: 10 } };
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0x060d18);
view3d.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x060d18, 120, 420);
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 2000);
const controls = new THREE.OrbitControls(camera, renderer.domElement);
let composer = null, bloom = null;
if (THREE.EffectComposer && THREE.UnrealBloomPass) {
  composer = new THREE.EffectComposer(renderer);
  composer.addPass(new THREE.RenderPass(scene, camera));
  bloom = new THREE.UnrealBloomPass(new THREE.Vector2(800, 600), 1.05, 0.55, 0.12);
  composer.addPass(bloom);
}
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.autoRotate = false;
scene.add(new THREE.HemisphereLight(0xbfe9ff, 0x0a1a2a, 0.9));
const sun = new THREE.DirectionalLight(0xffffff, 0.9); sun.position.set(40, 80, 30); scene.add(sun);
const grid = new THREE.GridHelper(200, 40, 0x1f6f99, 0x0b2a40); grid.material.transparent = true; grid.material.opacity = 0.55; scene.add(grid);
const grid2 = new THREE.GridHelper(200, 200, 0x0a2236, 0x0a2236); grid2.material.transparent = true; grid2.material.opacity = 0.35; scene.add(grid2);
/* ---- holographic projector: pad with rotating rings, light beam, rising dust ---- */
function ringTexture(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'), m = 256;
  g.strokeStyle = 'rgba(90,215,255,1)'; g.fillStyle = 'rgba(90,215,255,1)'; g.translate(m, m);
  if (kind === 0) {
    g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 250, 0, 7); g.stroke();
    g.lineWidth = 1.5; g.beginPath(); g.arc(0, 0, 228, 0, 7); g.stroke();
    for (let i = 0; i < 120; i++) { const a = i / 120 * Math.PI * 2, l = i % 10 === 0 ? 22 : 9; g.save(); g.rotate(a); g.fillRect(232, -1, l, 2); g.restore(); }
    g.lineWidth = 6; for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(0, 0, 205, i * Math.PI / 2 + 0.15, i * Math.PI / 2 + 1.1); g.stroke(); }
  } else {
    g.lineWidth = 2; g.setLineDash([18, 10]); g.beginPath(); g.arc(0, 0, 170, 0, 7); g.stroke(); g.setLineDash([]);
    g.lineWidth = 1; g.beginPath(); g.arc(0, 0, 120, 0, 7); g.stroke();
    for (let i = 0; i < 3; i++) { g.lineWidth = 10; g.beginPath(); g.arc(0, 0, 150, i * 2.09, i * 2.09 + 0.5); g.stroke(); }
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 110); gr.addColorStop(0, 'rgba(90,215,255,.55)'); gr.addColorStop(1, 'rgba(90,215,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 110, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c); return t;
}
const pad = new THREE.Group(); scene.add(pad);
const padMats = [0, 1].map(k => new THREE.MeshBasicMaterial({ map: ringTexture(k), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55 }));
const padA = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), padMats[0]), padB = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), padMats[1]);
[padA, padB].forEach((m, i) => { m.rotation.x = -Math.PI / 2; m.position.y = 0.01 + i * 0.01; pad.add(m); });
const beamMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uTime: U.time },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: 'uniform float uTime; varying vec2 vUv; void main(){ float a = pow(1.0 - vUv.y, 2.2) * 0.16 * (0.85 + 0.15 * sin(vUv.x * 60.0 + uTime * 2.0)); gl_FragColor = vec4(0.35, 0.84, 1.0, a); }' });
const beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.62, 1, 64, 1, true), beamMat); pad.add(beam);
const dustN = 260, dustPos = new Float32Array(dustN * 3), dustSeed = [];
for (let i = 0; i < dustN; i++) dustSeed.push([Math.random() * Math.PI * 2, Math.sqrt(Math.random()), Math.random()]);
const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0x9feeff, size: 0.18, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false })); pad.add(dust);
let craft = new THREE.Group(); scene.add(craft);
const props = [];
let flow = null, flowData = null, sizeRef = 40, centre = new THREE.Vector3();

const HV = `varying vec3 vN; varying vec3 vV; varying vec3 vW; varying vec3 vC; uniform float uFlex; uniform float uB2;
void main(){
  vec3 p = position;
#ifdef FLEX
  float sp = clamp(abs(p.z) / uB2, 0.0, 1.0); p.y += uFlex * sp * sp;
#endif
#ifdef USE_COLOR
  vC = color;
#else
  vC = vec3(1.0);
#endif
  vec4 wp = modelMatrix * vec4(p, 1.0); vW = wp.xyz;
  vec4 mv = viewMatrix * wp; vV = -mv.xyz; vN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv; }`;
const HF = `uniform vec3 uColor; uniform float uTime; uniform float uSweep; uniform float uSweepW; uniform float uLines; uniform float uGain;
varying vec3 vN; varying vec3 vV; varying vec3 vW; varying vec3 vC;
void main(){
  vec3 n = normalize(vN); vec3 v = normalize(vV);
  float fr = pow(1.0 - abs(dot(n, v)), 2.2);
  float scan = 0.6 + 0.4 * step(0.5, fract(vW.y * uLines - uTime * 0.5));
  float band = exp(-pow((vW.x - uSweep) / uSweepW, 2.0));
  vec3 base = uColor * vC;
  vec3 col = base * (0.12 + 0.95 * fr) * scan + vec3(0.65, 0.95, 1.0) * band * 0.6;
  float a = clamp(0.10 + 0.8 * fr + band * 0.45, 0.0, 1.0) * uGain;
  gl_FragColor = vec4(col * 1.5, a); }`;
function holoMat(vcol, color = 0x5ad7ff, gain = 1, flex = false) {
  return new THREE.ShaderMaterial({ uniforms: { uColor: { value: new THREE.Color(color) }, uTime: U.time, uSweep: U.sweep, uSweepW: U.sweepW, uLines: U.lines, uGain: { value: gain }, uFlex: U.flex, uB2: U.b2 },
    defines: flex ? { FLEX: '' } : {}, vertexShader: HV, fragmentShader: HF, vertexColors: vcol, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
}
const M = {
  holo: holoMat(false), holoV: holoMat(true, 0xffffff, 1.1), holoDim: holoMat(false, 0x5ad7ff, 0.6),
  holoF: holoMat(false, 0x5ad7ff, 1, true), holoVF: holoMat(true, 0xffffff, 1.1, true), ghost: holoMat(false, 0x5ad7ff, 0.14), ghostF: holoMat(false, 0x5ad7ff, 0.14, true),
  spar: holoMat(true, 0xffffff, 1.0, true), rib: holoMat(false, 0x9feeff, 0.6, true), tank: holoMat(false, 0xffa62b, 1.1, true), tankC: holoMat(false, 0xffa62b, 1.1),
  floor: holoMat(false, 0x5ad7ff, 0.5), cargo: holoMat(false, 0x3ddc97, 0.8), sys: holoMat(false, 0xffd24d, 1.0), exit: new THREE.MeshBasicMaterial({ color: 0xff7a59, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
  gear: holoMat(false, 0x9feeff, 1.1), gearS: new THREE.MeshStandardMaterial({ color: 0x3a4655, metalness: 0.6, roughness: 0.35 }), tyre: new THREE.MeshStandardMaterial({ color: 0x111418, roughness: 0.9 }),
  tyreH: new THREE.MeshBasicMaterial({ color: 0x0b1724 }),
  fan: new THREE.MeshBasicMaterial({ color: 0x5ad7ff, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  frame: new THREE.LineBasicMaterial({ color: 0x5ad7ff, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }),
  hot: holoMat(false, 0xff6a2b, 1.4), core: holoMat(false, 0xbfe9ff, 1.2), blade: new THREE.MeshBasicMaterial({ color: 0x9feeff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  solid: new THREE.MeshStandardMaterial({ color: 0xe3e9f0, metalness: 0.3, roughness: 0.45, side: THREE.DoubleSide }),
  solidV: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, metalness: 0.2, roughness: 0.5, side: THREE.DoubleSide }),
  dark: new THREE.MeshStandardMaterial({ color: 0x0d1724, metalness: 0.4, roughness: 0.4, side: THREE.DoubleSide }),
  glow: new THREE.MeshBasicMaterial({ color: 0x9feeff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
  edge: new THREE.LineBasicMaterial({ color: 0x9feeff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
  dimLine: new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }),
  cg: new THREE.MeshBasicMaterial({ color: 0xffe066 }), np: new THREE.MeshBasicMaterial({ color: 0xff5ad7 }),
};
const darkOr = () => view.holo ? M.glow : M.dark;
// core (x aft, y right, z up) -> three (x, y up, z)
const P3 = (x, y, z) => [x, z, y];

function loft(sections, colors) { // sections: arrays of [x,y,z] (core coords), equal length, rings closed
  const ns = sections.length, np = sections[0].length, pos = [], col = [], idx = [];
  sections.forEach((s, i) => s.forEach((p, j) => { pos.push(...P3(...p)); if (colors) { const c = Array.isArray(colors[i]) ? colors[i][j] : colors[i]; col.push(c.r, c.g, c.b); } }));
  for (let i = 0; i < ns - 1; i++) for (let j = 0; j < np; j++) {
    const a = i * np + j, b = i * np + (j + 1) % np, c = (i + 1) * np + j, d = (i + 1) * np + (j + 1) % np;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
function airfoil(tc, camber, n = 16) {
  const pts = [], xs = [];
  for (let i = 0; i <= n; i++) xs.push(0.5 * (1 - Math.cos(Math.PI * i / n)));
  const yt = x => 5 * tc * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  const yc = x => camber ? (x < 0.4 ? camber / 0.16 * (0.8 * x - x * x) : camber / 0.36 * (0.2 + 0.8 * x - x * x)) : 0;
  for (let i = n; i >= 0; i--) pts.push([xs[i], yc(xs[i]) + yt(xs[i])]);
  for (let i = 1; i < n; i++) pts.push([xs[i], yc(xs[i]) - yt(xs[i])]);
  return pts;
}
const ramp = [[0, [0.10, 0.23, 0.54]], [0.35, [0.23, 0.63, 1]], [0.6, [0.62, 0.95, 1]], [0.8, [1, 1, 1]], [1, [1, 0.42, 0.85]]];
function rampColor(t) {
  t = Math.max(0, Math.min(1, t));
  for (let i = 1; i < ramp.length; i++) if (t <= ramp[i][0]) { const [a, ca] = ramp[i - 1], [b, cb] = ramp[i], f = (t - a) / (b - a); return new THREE.Color(ca[0] + f * (cb[0] - ca[0]), ca[1] + f * (cb[1] - ca[1]), ca[2] + f * (cb[2] - ca[2])); }
  return new THREE.Color(1, 1, 1);
}
/* ---- surface pressure coefficient Cp on the 3D model ----
 * subsonic: thin-airfoil thickness (source) velocities + flat-plate loading scaled to the
 *   vortex-lattice section lift, simple sweep theory (normal Mach), Prandtl-Glauert;
 *   fuselage from slender-body theory (Ward)
 * supersonic (normal Mach > 1): Ackeret linear theory on local surface slope
 * hypersonic (Mach >= 4): modified Newtonian, Cp = 1.84 sin^2(inclination) on windward faces */
const CP_LO = -1.2, CP_HI = 1.2;
const cpColor = cp => { const t = Math.max(0, Math.min(1, (cp - CP_LO) / (CP_HI - CP_LO))), c = v => Math.max(0, Math.min(1, v)); return new THREE.Color(c(1.5 - Math.abs(4 * t - 3)), c(1.5 - Math.abs(4 * t - 2)), c(1.5 - Math.abs(4 * t - 1))); };
const THK = (() => {   // u/V for unit thickness/chord NACA 00xx, principal value by staggered source points
  const N = 400, slope = x => 5 * (0.2969 * 0.5 / Math.sqrt(Math.max(x, 1e-6)) - 0.126 - 0.7032 * x + 0.8529 * x * x - 0.406 * x ** 3), u = [];
  for (let k = 0; k <= N; k++) { const x = k / N; let s = 0; for (let j = 0; j < N; j++) { const xi = (j + 0.5) / N; s += slope(xi) / N / (x - xi); } u.push(s / Math.PI); }
  return { u: x => { const f = Math.max(0, Math.min(1, x)) * N, k = Math.min(N - 1, Math.floor(f)); return u[k] + (f - k) * (u[k + 1] - u[k]); }, slope };
})();
function cpWing(xc, upper, tc, cl, sweep) {
  const M = D.mach, cosL = Math.cos(sweep), Mn = M * cosL, x = Math.max(xc, 0.004), sgn = upper ? 1 : -1;
  if (M >= 4 || Mn > 1.05) {
    const alpha = M >= 4 ? Math.sqrt(Math.max(cl, 0) / (2 * 1.84)) : cl * Math.sqrt(Mn * Mn - 1) / 4;   // local incidence that gives this section lift
    const th = tc * THK.slope(x) * (x < 0.999 ? 1 : 0) - sgn * alpha;                                      // surface inclination into the flow
    if (M >= 4) return th > 0 ? 1.84 * Math.sin(th) ** 2 : -0.02;
    return Math.max(-1, Math.min(1, 2 * th / Math.sqrt(Mn * Mn - 1)));
  }
  const beta = Math.sqrt(Math.max(1 - Mn * Mn, 0.09));
  const ut = tc * THK.u(x) * cosL, du = cl / cosL / (2 * Math.PI) * Math.sqrt((1 - x) / (x + 0.02));   // leading-edge peak rounded
  let cp = -2 * (ut + sgn * du) / beta;                                                                 // linearised, Prandtl-Glauert
  if (xc < 0.02) cp = cp + (1 - cp) * (1 - xc / 0.02) ** 2;                                               // stagnation at the leading edge
  return Math.max(-3, Math.min(1, cp));
}
function cpBody(f) {   // returns Cp at each of the fuselage stations used by buildFuselage
  const L = f.L, n = 50, xs = [], r = [], out = [];
  for (let i = 0; i <= n; i++) { xs.push(L * i / n); r.push(A.fusProfile(D, L * i / n).r); }
  const M = D.mach;
  for (let i = 0; i <= n; i++) {
    const i0 = Math.max(1, Math.min(n - 1, i)), h = L / n;
    const rp = (r[Math.min(n, i + 1)] - r[Math.max(0, i - 1)]) / ((Math.min(n, i + 1) - Math.max(0, i - 1)) * h);
    if (M >= 4) { const th = Math.atan(rp); out.push(th > 0 ? 1.84 * Math.sin(th) ** 2 : -0.02); continue; }
    if (M > 1.05) { out.push(Math.max(-1, Math.min(1, 2 * Math.atan(rp) / Math.sqrt(M * M - 1) + rp * rp))); continue; }
    const S = k => Math.PI * r[k] ** 2, Spp = (S(i0 + 1) - 2 * S(i0) + S(i0 - 1)) / (h * h);
    const x = Math.max(xs[i], 0.02 * L), lnT = Math.log(Math.max(r[i], 0.01) ** 2 * Math.max(1 - M * M, 0.1) / (4 * x * Math.max(L - x, 0.02 * L)));
    let cp = -2 * Spp * lnT / (4 * Math.PI) - rp * rp;
    if (i === 0) cp = 1;
    out.push(Math.max(-1.2, Math.min(1, cp)));
  }
  return out;
}
function addMesh(geo, mat, edges = true) {
  const m = new THREE.Mesh(geo, mat); craft.add(m);
  if (edges && view.holo && !view.xray) craft.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 28), M.edge));
  return m;
}
const body = () => view.xray ? M.ghost : view.holo ? M.holo : M.solid;

function buildWing(st, tcFn, camber, mapLift, isMain = true) {
  const b2 = st[st.length - 1].y, af = airfoil(1, 0);
  const etas = []; for (let i = 0; i <= 26; i++) etas.push(b2 * (1 - Math.cos(Math.PI / 2 * i / 26)));
  if (st.length > 2) etas.push(st[1].y); etas.sort((a, b) => a - b);
  const clAt = y => { if (!R) return 0.5; let best = R.load[0]; for (const p of R.load) if (Math.abs(p.y - y) < Math.abs(best.y - y)) best = p; return best.gamma / Math.max(best.c, 1e-3); };
  const clMax = R ? Math.max(...R.load.map(p => p.gamma / Math.max(p.c, 1e-3))) : 1;
  // absolute section lift: scale the VLM circulation so the wing carries the cruise CL
  let gInt = 0; if (R) { const ld = R.load.filter(p => p.y > 0).sort((a, b) => a.y - b.y); for (let i = 1; i < ld.length; i++) gInt += 0.5 * (ld[i].gamma + ld[i - 1].gamma) * (ld[i].y - ld[i - 1].y); }
  const kCl = R && gInt > 0 ? R.CLc * R.S / (2 * gInt) : 0;
  const nAf = 16, useCp = view.cp && !view.xray;
  for (const s of [1, -1]) {
    const secs = [], cols = [];
    for (const y of etas) {
      const p = A.interp(st, y), tc = tcFn(y / b2), sec = airfoil(tc, camber);
      secs.push(sec.map(([xc, zc]) => [p.x + xc * p.c, s * y, p.z + zc * p.c]));
      if (useCp) {
        const cl = isMain && R ? kCl * clAt(s * y) : 0, p2 = A.interp(st, Math.min(b2, y + 0.02 * b2)), p1 = A.interp(st, Math.max(0, y - 0.02 * b2));
        const sw = Math.atan2((p2.x + 0.25 * p2.c) - (p1.x + 0.25 * p1.c), Math.max(p2.y - p1.y, 1e-3));
        cols.push(sec.map(([xc, zc], j) => { const c = CFDRES ? cfdCpAt(p.x + xc * p.c, s * y, p.z + zc * p.c) : null; return cpColor(c != null ? c : cpWing(xc, j <= nAf, tc, cl, sw)); }));
      } else cols.push(rampColor(clAt(s * y) / clMax));
    }
    const colored = (mapLift || useCp) && !view.xray;
    addMesh(loft(secs, colored ? cols : null), view.xray ? M.ghostF : colored ? (view.holo ? M.holoVF : M.solidV) : (view.holo ? M.holoF : M.solid));
  }
}
function buildFin(x0, y0, z0, height, cr, ct, sweep, tc = 0.1) {
  const secs = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8, h = t * height, c = cr + t * (ct - cr), x = x0 + h * Math.tan(sweep * D2R);
    secs.push(airfoil(tc, 0).map(([xc, zc]) => [x + xc * c, y0 + zc * c, z0 + h]));
  }
  const useCp = view.cp && !view.xray;
  const cols = useCp ? secs.map(() => airfoil(tc, 0).map(([xc], j) => cpColor(cpWing(xc, j <= 16, tc, 0, sweep * D2R)))) : null;
  addMesh(loft(secs, cols), useCp ? (view.holo ? M.holoVF : M.solidV) : body());
}
function buildFuselage(f) {
  const L = f.L, Rr = f.D / 2, secs = [], n = 28, up = D.cls === 'fighter' ? 0 : 0.55 * Rr;
  const xs = []; for (let i = 0; i <= 50; i++) xs.push(L * i / 50);
  for (const x of xs) {
    const tN = x / (f.nose * L), tT = (x - (1 - f.tail) * L) / (f.tail * L);
    let r = Rr, zc = 0;
    if (tN < 1) r = Rr * Math.pow(Math.max(0, 1 - (1 - tN) ** 2), 0.5) * (D.cls === 'fighter' ? 0.9 : 1), zc = D.cls === 'fighter' ? 0 : -0.12 * Rr * (1 - tN);
    if (tT > 0) { r = Rr * (1 - 0.82 * Math.pow(tT, 1.4)); zc = up * Math.pow(tT, 1.6); }
    r = Math.max(r, 0.02);
    const ring = []; for (let j = 0; j < n; j++) { const a = 2 * Math.PI * j / n; ring.push([x, r * Math.cos(a), zc + r * Math.sin(a) * (D.cls === 'fighter' ? 0.85 : 1)]); }
    secs.push(ring);
  }
  const useCp = view.cp && !view.xray, cpB = useCp ? cpBody(f) : null;
  const fusCols = useCp ? (CFDRES ? secs.map((ring, i) => ring.map(q => { const c = cfdCpAt(...q); return cpColor(c != null ? c : cpB[i]); })) : cpB.map(cpColor)) : null;
  addMesh(loft(secs, fusCols), useCp ? (view.holo ? M.holoVF : M.solidV) : body());
  // cockpit glazing and cabin windows (airliners and business jets)
  const ck = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), view.holo ? M.holoDim : M.dark);
  ck.scale.set(f.nose * L * 0.35, Rr * 0.32, Rr * 0.55);
  ck.position.set(...P3(f.nose * L * 0.72, 0, Rr * (D.cls === 'fighter' ? 0.55 : 0.42)));
  if (D.cls === 'fighter') ck.scale.set(f.nose * L * 0.6, Rr * 0.45, Rr * 0.45);
  craft.add(ck);
  if (['transport', 'bizjet', 'turboprop'].includes(D.cls)) {
    const x0 = f.nose * L * 1.1, x1 = (1 - f.tail) * L, pitch = D.cls === 'bizjet' ? 1.6 : 0.9, n2 = Math.floor((x1 - x0) / pitch);
    const win = new THREE.InstancedMesh(new THREE.BoxGeometry(0.25, D.cls === 'bizjet' ? 0.38 : 0.3, 0.05), darkOr(), n2 * 2);
    const m4 = new THREE.Matrix4(); let k = 0;
    for (const s of [1, -1]) for (let i = 0; i < n2; i++) { m4.makeTranslation(...P3(x0 + i * pitch, s * Rr * 0.985, Rr * 0.22)); win.setMatrixAt(k++, m4); }
    craft.add(win);
  }
}
function nacelle(x, y, z, dn, ln, kind) {
  const secs = [], n = 22, rr = dn / 2;
  for (let i = 0; i <= 12; i++) {
    const t = i / 12, r = kind === 'prop' ? rr * (t < 0.15 ? 0.6 + 2.6 * t : t > 0.7 ? 1 - 1.4 * (t - 0.7) : 1) : rr * (t < 0.08 ? 0.86 + 1.75 * t : t > 0.75 ? 1 - 1.1 * (t - 0.75) : 1);
    const ring = []; for (let j = 0; j < n; j++) { const a = 2 * Math.PI * j / n; ring.push([x + t * ln, y + r * Math.cos(a), z + r * Math.sin(a)]); }
    secs.push(ring);
  }
  addMesh(loft(secs), body());
  anchors.engine = anchors.engine || [x + 0.3 * ln, y, z];
  if (kind === 'fan') { const fan = new THREE.Mesh(new THREE.CircleGeometry(rr * 0.82, 24), view.holo ? M.holoDim : M.dark); fan.position.set(...P3(x + 0.12 * ln, y, z)); fan.rotation.y = Math.PI / 2; craft.add(fan); }
  if (kind === 'prop') propeller(x - 0.08 * ln, y, z, rr * 3.4, D.cls === 'light' ? 2 : 6);
  if (kind === 'fan' && view.xray && (view.sys === 'all' || view.sys === 'engine')) cutaway(x, y, z, dn, ln);
}
// air-breathing hypersonic flowpath under the body: forebody ramp -> cowl lip -> isolator -> combustor -> expansion nozzle
let hotMat = null;
function bellyEngines(f, n) {
  const L = f.L, wEach = Math.min(f.D * 0.42, f.D * 0.9 / n), h = f.D * 0.22, gap = 0.04 * f.D;
  const xs = { ramp: 0.22 * L, lip: 0.42 * L, iso: 0.52 * L, comb: 0.62 * L, noz: 0.8 * L, end: 0.99 * L };
  const zb = x => { const p = A.fusProfile(D, x); return p.zc - p.r * 0.92; };
  const totalW = n * wEach + (n - 1) * gap;
  for (let i = 0; i < n; i++) {
    const yc = -totalW / 2 + wEach / 2 + i * (wEach + gap), y0 = yc - wEach / 2, y1 = yc + wEach / 2;
    const secs = [];
    for (let t = 0; t <= 24; t++) {
      const x = xs.ramp + (xs.end - xs.ramp) * t / 24, top = zb(x);
      const depth = x < xs.lip ? h * (x - xs.ramp) / (xs.lip - xs.ramp) : x > xs.noz ? h * (1 - 0.65 * (x - xs.noz) / (xs.end - xs.noz)) : h;
      const bot = top - Math.max(depth, 0.01);
      secs.push([[x, y0, top], [x, y1, top], [x, y1, bot], [x, y0, bot]]);
    }
    addMesh(loft(secs), body());
    anchors.engine = anchors.engine || [xs.comb, yc, zb(xs.comb) - h];
    if (view.xray && (view.sys === 'all' || view.sys === 'engine')) {
      hotMat = hotMat || new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0.35, depthWrite: false });
      const seg = (xa, xb, mat, k) => { const g = new THREE.Mesh(new THREE.BoxGeometry(xb - xa, h * k, wEach * 0.8), mat); g.position.set(...P3((xa + xb) / 2, yc, zb((xa + xb) / 2) - h * 0.5)); craft.add(g); };
      seg(xs.lip, xs.iso, M.glow, 0.5);                         // isolator (shock train)
      seg(xs.iso, xs.noz, hotMat, 0.6);                         // combustor
      if (R.mode === 'turbine' || D.eng.type === 'tbcc') { const tj = new THREE.Mesh(new THREE.CylinderGeometry(h * 0.32, h * 0.32, xs.noz - xs.lip, 16), M.glow); tj.rotation.z = Math.PI / 2; tj.position.set(...P3((xs.lip + xs.noz) / 2, yc, zb(xs.comb) + h * 0.35)); craft.add(tj); }
    }
  }
}
function propeller(x, y, z, diam, blades) {
  const g = new THREE.Group();
  anchors.engine = anchors.engine || [x, y, z];
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(diam * 0.07, diam * 0.18, 16), view.holo ? M.holo : M.dark);
  spinner.rotation.z = Math.PI / 2; spinner.position.x = -diam * 0.06; g.add(spinner);
  for (let i = 0; i < blades; i++) {
    const bl = new THREE.Mesh(new THREE.BoxGeometry(diam * 0.012, diam * 0.48, diam * 0.07), view.holo ? M.holo : M.dark);
    bl.position.y = diam * 0.25; const p = new THREE.Group(); p.add(bl); p.rotation.x = 2 * Math.PI * i / blades; g.add(p);
  }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(diam / 2, 40), new THREE.MeshBasicMaterial({ color: 0x5ad7ff, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }));
  disc.rotation.y = Math.PI / 2; g.add(disc);
  g.position.set(...P3(x, y, z)); craft.add(g); props.push(g);
}
function pylon(x0, y, z0, z1, len) {
  const h = Math.abs(z1 - z0), g = new THREE.BoxGeometry(len, h, Math.max(0.12, len * 0.05));
  const m = addMesh(g, body(), false); m.position.set(...P3(x0 + len / 2, y, (z0 + z1) / 2));
}

function rebuild3D() {
  scene.remove(craft); craft.traverse(o => { if (o.geometry) o.geometry.dispose(); }); craft = new THREE.Group(); scene.add(craft); props.length = 0;
  for (const k in anchors) delete anchors[k];
  const f = D.fus, w = D.wing, wst = R.wst, b2 = w.span / 2, camber = D.cls === 'fighter' ? 0 : 0.02;
  if (f.on) buildFuselage(f);
  const bwb = D.cls === 'bwb';
  buildWing(wst, e => bwb ? (e < w.eta_k ? 0.17 + (w.tc - 0.17) * (e / w.eta_k) : w.tc) : w.tc * (1 - 0.2 * e), camber, view.lift && !view.cp);
  if (D.ht.on && R.hst) buildWing(R.hst, () => 0.1, 0, false, false);
  const fz = f.on ? f.D * 0.3 : (bwb ? 0.08 * w.cr : 0);
  if (D.vt.n === 1) buildFin(D.vt.x_le, 0, fz, D.vt.height, D.vt.cr, D.vt.ct, D.vt.sweep);
  if (D.vt.n === 2) for (const s of [1, -1]) buildFin(D.vt.x_le, s * D.vt.y, fz, D.vt.height, D.vt.cr, D.vt.ct, D.vt.sweep);
  // engines
  const nac = R.nacelle, n = D.eng.n;
  if (D.eng.mount === 'belly' && f.on && n > 0) {
    bellyEngines(f, n);
  } else if (D.eng.type === 'internal' || D.eng.mount === 'internal') {
    const nz = n >= 2 ? [-0.32, 0.32] : [0];
    for (const yy of nz) { const g = new THREE.Mesh(new THREE.CylinderGeometry(f.D * 0.22, f.D * 0.26, f.L * 0.06, 20, 1, true), darkOr()); anchors.engine = [f.L, yy * f.D, 0]; g.rotation.z = Math.PI / 2; g.position.set(...P3(f.L * 1.01, yy * f.D, 0)); craft.add(g); }
    for (const s of [1, -1]) { const box = new THREE.Mesh(new THREE.BoxGeometry(f.L * 0.16, f.D * 0.35, f.D * 0.28), body()); box.position.set(...P3(f.L * 0.34, s * f.D * 0.55, -0.05 * f.D)); craft.add(box); }
  } else if (D.eng.mount === 'nose' || (D.eng.type === 'piston')) {
    propeller(-0.05, 0, 0, Math.max(1.8, f.D * 1.6), 2);
  } else if (nac && n > 0) {
    const dn = nac.dn, ln = nac.ln, kind = D.eng.type === 'turbofan' ? 'fan' : 'prop';
    if (D.eng.mount === 'wing') {
      const ys = n === 1 ? [0] : n === 2 ? [0.34] : n === 3 ? [0.34] : [0.3, 0.6];
      for (const e of ys) for (const s of (e === 0 ? [1] : [1, -1])) {
        const y = e * b2, p = A.interp(wst, y), zlow = p.z - (kind === 'fan' ? 0.55 * dn : (w.z > 0 ? 0.15 * dn : 0.1 * dn));
        const x = kind === 'fan' ? p.x - 0.55 * ln : p.x - 0.3 * ln;
        nacelle(x, s * y, zlow, dn, ln, kind);
        if (kind === 'fan') pylon(x + 0.35 * ln, s * y, zlow + dn * 0.4, p.z, ln * 0.7);
      }
      if (n === 3 && f.on) nacelle(f.L * 0.78, 0, f.D * 0.62, dn, ln, kind);
    } else if (D.eng.mount === 'aft' && f.on) {
      for (const s of (n === 1 ? [0] : [1, -1])) nacelle(f.L * 0.69, s * (f.D / 2 + 0.75 * dn), f.D * 0.18, dn, ln, kind);
    } else if (D.eng.mount === 'top') {
      const st0 = wst[0], top = st0.z + 0.085 * st0.c;
      const ys = n === 1 ? [0] : n === 2 ? [0.07 * b2, -0.07 * b2] : n === 3 ? [0, 0.1 * b2, -0.1 * b2] : [0.05 * b2, -0.05 * b2, 0.13 * b2, -0.13 * b2];
      for (const y of ys) { const p = A.interp(wst, Math.abs(y)); nacelle(p.x + 0.62 * p.c - 0.5 * ln, y, top + 0.55 * dn, dn, ln, kind); }
    }
  }
  // anchors for callouts (core coordinates) and dimension lines
  const tip = wst[wst.length - 1];
  anchors.wing = [tip.x + 0.4 * tip.c, b2, tip.z];
  const vtTopX = D.vt.x_le + D.vt.height * Math.tan(D.vt.sweep * D2R) + 0.5 * D.vt.ct;
  anchors.tail = D.vt.n ? [vtTopX, D.vt.n === 2 ? D.vt.y : 0, fz + D.vt.height] : [wst[0].x + wst[0].c, 0, wst[0].z];
  anchors.nose = f.on ? [0.02 * f.L, 0, 0] : [wst[0].x, 0, wst[0].z];
  const xd = Math.min(wst[0].x, tip.x) - Math.max(1, 0.06 * w.span), zd = tip.z;
  const lineGeo = pts => new THREE.BufferGeometry().setFromPoints(pts.map(p => new THREE.Vector3(...P3(...p))));
  const tick = Math.max(0.4, 0.015 * w.span);
  craft.add(new THREE.LineSegments(lineGeo([[xd, -b2, zd], [xd, b2, zd], [xd - tick, -b2, zd], [xd + tick, -b2, zd], [xd - tick, b2, zd], [xd + tick, b2, zd]]), M.dimLine));
  anchors.dimSpan = [xd, 0, zd];
  if (f.on) {
    const zl = -f.D * 0.95, tk = Math.max(0.3, 0.02 * f.L);
    craft.add(new THREE.LineSegments(lineGeo([[0, 0, zl], [f.L, 0, zl], [0, 0, zl - tk], [0, 0, zl + tk], [f.L, 0, zl - tk], [f.L, 0, zl + tk]]), M.dimLine));
    anchors.dimLen = [f.L / 2, 0, zl];
  }
  drawGear();
  if (view.xray) drawInternals();
  // CG and neutral point
  const zc = f.on ? 0 : wst[0].z, rr = Math.max(0.25, (f.on ? f.L : wst[0].c) * 0.012);
  const cg = new THREE.Mesh(new THREE.SphereGeometry(rr, 16, 12), M.cg); cg.position.set(...P3(R.xcg, 0, zc + rr * 2)); craft.add(cg);
  const np = new THREE.Mesh(new THREE.SphereGeometry(rr, 16, 12), M.np); np.position.set(...P3(R.xnp, 0, zc + rr * 2)); craft.add(np);
  craft.userData = { cg, np };
  // centre and scale
  const box = new THREE.Box3().setFromObject(craft), size = box.getSize(new THREE.Vector3());
  box.getCenter(centre);
  const s = Math.max(size.x, size.z);
  craft.position.set(-centre.x, -box.min.y, -centre.z);
  if (Math.abs(s - sizeRef) / sizeRef > 0.25 || !rebuild3D.init) { sizeRef = s; frame('3q'); rebuild3D.init = true; }
  grid.scale.setScalar(Math.max(s / 60, 0.2)); grid2.scale.copy(grid.scale);
  const hover = size.y * 1.15;
  pad.scale.set(s * 0.42, 1, s * 0.42); padA.scale.setScalar(1); beam.scale.set(1, hover, 1); beam.position.y = hover / 2; U.b2.value = b2;
  dust.material.size = s * 0.004; pad.userData = { hover };
  U.lines.value = 55 / s; U.sweepW.value = s * 0.02;
  craft.userData.box = new THREE.Box3().setFromObject(craft);
  buildCallouts(s);
  bloom && (bloom.strength = view.xray ? 0.35 : view.holo ? 0.9 : 0.3); if (bloom) bloom.threshold = view.xray ? 0.35 : 0.12;
  scene.fog.near = s * 2.5; scene.fog.far = s * 9;
  buildFlow(s, size);
  if (stress.on && !fx.group.children.length) buildWeatherFx();
}
/* ================= inside the aircraft (X-ray) ================= */
const showSys = k => view.sys === 'all' || view.sys === k;
function afAt(frac, tc, camber) { // normalized airfoil upper/lower z at chord fraction
  const x = frac, yt = 5 * tc * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  const yc = camber ? (x < 0.4 ? camber / 0.16 * (0.8 * x - x * x) : camber / 0.36 * (0.2 + 0.8 * x - x * x)) : 0;
  return { up: yc + yt, lo: yc - yt };
}
const wingTc = y => { const w = D.wing, b2 = w.span / 2; return w.tc * (1 + 0.25 * (1 - y / b2)) * (D.cls === 'bwb' && y < w.eta_k * b2 ? 1.4 : 1); };
function triGeo(pos, col) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g; }
function pushQuad(arr, a, b, c, d) { arr.push(...P3(...a), ...P3(...b), ...P3(...c), ...P3(...b), ...P3(...d), ...P3(...c)); }
function lineGeo(segs) { const a = []; segs.forEach(p => a.push(...P3(...p))); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); return g; }
function box(x0, x1, y0, y1, z0, z1, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(z1 - z0), Math.abs(y1 - y0)), mat);
  m.position.set(...P3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)); craft.add(m); return m;
}
function drawInternals() {
  const I = D.int, w = D.wing, f = D.fus, wst = R.wst, b2 = w.span / 2, cam = D.cls === 'fighter' ? 0 : 0.02, ysob = f.on ? f.D / 2 : 0;
  const S = RI.struct, tMax = Math.max(...S.stations.map(s => s.t));
  /* ---- wing structure: spars coloured by required skin thickness, ribs ---- */
  if (showSys('structure')) {
    const fr = D.cls === 'bwb' ? [I.spar_f, 0.4, I.spar_r] : [I.spar_f, I.spar_r];
    for (const sd of [1, -1]) {
      const pos = [], col = [];
      for (const fx of fr) for (let i = 0; i < 28; i++) {
        const ya = ysob + (b2 - ysob) * i / 28, yb = ysob + (b2 - ysob) * (i + 1) / 28, A0 = A.interp(wst, ya), B0 = A.interp(wst, yb);
        const aa = afAt(fx, wingTc(ya), cam), bb = afAt(fx, wingTc(yb), cam);
        const pa = [A0.x + fx * A0.c, sd * ya], pb = [B0.x + fx * B0.c, sd * yb];
        pushQuad(pos, [...pa, A0.z + aa.up * A0.c], [...pb, B0.z + bb.up * B0.c], [...pa, A0.z + aa.lo * A0.c], [...pb, B0.z + bb.lo * B0.c]);
        const ta = S.stations[Math.min(40, Math.round(i / 28 * 40))].t / tMax, tb = S.stations[Math.min(40, Math.round((i + 1) / 28 * 40))].t / tMax;
        const ca = rampColor(ta), cb = rampColor(tb);
        [ca, cb, ca, cb, cb, ca].forEach(c => col.push(c.r, c.g, c.b));
      }
      craft.add(new THREE.Mesh(triGeo(pos, col), M.spar));
      const rp = [];
      for (let y = ysob + I.rib_pitch, n = 0; y < b2 && n < 90; y += I.rib_pitch, n++) {
        const st = A.interp(wst, y), tc = wingTc(y);
        for (let k = 0; k < 8; k++) {
          const f0 = I.spar_f + (I.spar_r - I.spar_f) * k / 8, f1 = I.spar_f + (I.spar_r - I.spar_f) * (k + 1) / 8, a0 = afAt(f0, tc, cam), a1 = afAt(f1, tc, cam);
          pushQuad(rp, [st.x + f0 * st.c, sd * y, st.z + a0.up * st.c], [st.x + f1 * st.c, sd * y, st.z + a1.up * st.c], [st.x + f0 * st.c, sd * y, st.z + a0.lo * st.c], [st.x + f1 * st.c, sd * y, st.z + a1.lo * st.c]);
        }
      }
      if (rp.length) craft.add(new THREE.Mesh(triGeo(rp), M.rib));
    }
    /* fuselage frames, stringers, floor, pressure bulkheads */
    if (f.on) {
      const segs = [], nr = 26;
      for (let x = I.frame_pitch; x < f.L; x += I.frame_pitch) {
        const p = A.fusProfile(D, x);
        for (let j = 0; j < nr; j++) { const a0 = 2 * Math.PI * j / nr, a1 = 2 * Math.PI * (j + 1) / nr; segs.push([x, p.r * Math.cos(a0) * 0.99, p.zc + p.r * Math.sin(a0) * 0.99], [x, p.r * Math.cos(a1) * 0.99, p.zc + p.r * Math.sin(a1) * 0.99]); }
      }
      const ns = Math.min(RI.fus.stringers, 44);
      for (let j = 0; j < ns; j++) { const a = 2 * Math.PI * j / ns; let prev = null;
        for (let x = 0.3; x <= f.L; x += 0.6) { const p = A.fusProfile(D, x), pt = [x, p.r * Math.cos(a) * 0.995, p.zc + p.r * Math.sin(a) * 0.995]; if (prev) segs.push(prev, pt); prev = pt; } }
      craft.add(new THREE.LineSegments(lineGeo(segs), M.frame));
      const fz = RI.fus.floorZ, c = RI.cabin;
      if (c.kind === 'tube') {
        const half = Math.sqrt(Math.max(0, (f.D / 2) ** 2 - fz * fz)) * 0.97;
        box(c.x0 - 0.3, Math.min(c.xEnd + 0.5, f.L * (1 - 0.5 * f.tail)), -half, half, fz - 0.04, fz, M.floor);
        if (RI.fus.press) for (const xb of [c.x0 - 0.5, Math.min(c.xEnd + 0.8, f.L * (1 - 0.45 * f.tail))]) {
          const p = A.fusProfile(D, xb), d = new THREE.Mesh(new THREE.CircleGeometry(p.r * 0.98, 28), M.rib); d.rotation.y = Math.PI / 2; d.position.set(...P3(xb, 0, p.zc)); craft.add(d);
        }
      }
    }
  }
  /* ---- fuel tanks ---- */
  if (showSys('fuel')) {
    const F = RI.fuel, y0 = Math.max(F.y0, ysob), y1 = I.tank_span * b2;
    for (const sd of [1, -1]) {
      const secs = [];
      for (let i = 0; i <= 12; i++) {
        const y = y0 + (y1 - y0) * i / 12, st = A.interp(wst, y), tc = wingTc(y), ring = [];
        const xs = [0, 1, 2, 3].map(k => I.spar_f + 0.01 + (I.spar_r - I.spar_f - 0.02) * k / 3);
        xs.forEach(fx => { const a = afAt(fx, tc, cam); ring.push([st.x + fx * st.c, sd * y, st.z + a.up * st.c * 0.86]); });
        xs.slice().reverse().forEach(fx => { const a = afAt(fx, tc, cam); ring.push([st.x + fx * st.c, sd * y, st.z + a.lo * st.c * 0.86]); });
        secs.push(ring);
      }
      craft.add(new THREE.Mesh(loft(secs), M.tank));
    }
    if (F.Vc > 0) { const st = wst[0], a = afAt(0.4, wingTc(0), cam); box(st.x + I.spar_f * st.c, st.x + I.spar_r * st.c, -ysob, ysob, st.z + a.lo * st.c * 0.86, st.z + a.up * st.c * 0.86, M.tankC); }
    if (F.Vaux > 0 && f.on) { const r = f.D / 2, len = Math.min(F.Vaux / (0.9 * r * r), f.L * 0.25), x0 = wst[0].x + wst[0].c + 0.6; box(x0, x0 + len, -0.6 * r, 0.6 * r, -0.85 * r, -0.3 * r, M.tankC); }
  }
  /* ---- cabin: seats, exits, cargo, cockpit/avionics/APU ---- */
  if (showSys('cabin') && RI.cabin.seats) {
    const c = RI.cabin, fz = f.on ? RI.fus.floorZ : RI.gear.zBot + 0.9, seats = c.seats.slice(0, 900);
    if (seats.length) {
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45, 0.8, 0.42), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }), seats.length);
      const m4 = new THREE.Matrix4(), cp = new THREE.Color(0xff5ad7), ce = new THREE.Color(0x5ad7ff);
      seats.forEach((st, i) => { m4.makeTranslation(...P3(st.x, st.y, fz + 0.45)); mesh.setMatrixAt(i, m4); mesh.setColorAt(i, st.prem ? cp : ce); });
      craft.add(mesh);
    }
    if (c.kind === 'tube') {
      const r = f.D / 2;
      for (const xe of c.exits) for (const sd of [1, -1]) box(xe - 0.5, xe + 0.5, sd * r * 0.96, sd * r * 1.01, fz + 0.1, fz + 1.9, M.exit);
      if (D.cls !== 'light') {
        const wx0 = wst[0].x - 0.5, wx1 = wst[0].x + wst[0].c + 2.5;
        if (wx0 - (c.x0 + 1) > 1) box(c.x0 + 1, wx0, -0.62 * r, 0.62 * r, -0.82 * r, fz - 0.1, M.cargo);
        if (c.xEnd - 1 - wx1 > 1) box(wx1, c.xEnd - 1, -0.62 * r, 0.62 * r, -0.82 * r, fz - 0.1, M.cargo);
        box(Math.max(0.4, c.x0 - 2.4), c.x0 - 0.6, -0.4 * r, 0.4 * r, -0.7 * r, fz - 0.1, M.sys);               // avionics bay
        box(f.L * 0.93, f.L * 0.97, -0.25 * r, 0.25 * r, 0.25 * r, 0.6 * r, M.sys);                          // APU in tail cone
      }
      box(Math.max(0.3, c.x0 - 2.2), c.x0 - 0.6, -0.55 * r, 0.55 * r, fz, fz + 0.9, M.sys);                      // cockpit seats / panel
    }
  }
}
function cutaway(x, y, z, dn, ln) {
  const E = RI.engine, g = new THREE.Group(), r = dn / 2;
  const hub = new THREE.Mesh(new THREE.ConeGeometry(r * 0.28, r * 0.6, 20), M.core); hub.rotation.z = Math.PI / 2; hub.position.x = -0.02 * ln; g.add(hub);
  const nb = 22, blades = new THREE.InstancedMesh(new THREE.BoxGeometry(0.01 * dn, r * 0.6, r * 0.13), M.fan, nb), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < nb; i++) { const a = 2 * Math.PI * i / nb; e.set(a, 0, 0); q.setFromEuler(e); const pp = new THREE.Vector3(0.12 * ln, Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55); m4.compose(pp, q, new THREE.Vector3(1, 1, 1)); m4.multiply(new THREE.Matrix4().makeRotationY(0.5)); blades.setMatrixAt(i, m4); }
  g.add(blades);
  const disc = (xx, rr, mat, th = 0.015) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rr, rr, th * ln, 24), mat); m.rotation.z = Math.PI / 2; m.position.x = xx; g.add(m); return m; };
  const st = E.stages || { lpc: 3, hpc: 9, hpt: 2, lpt: 6 };
  for (let i = 0; i < st.lpc; i++) disc(0.24 * ln + i * 0.035 * ln, r * 0.34, M.core);
  for (let i = 0; i < st.hpc; i++) disc(0.38 * ln + i * (0.17 * ln / st.hpc), r * (0.28 - 0.1 * i / st.hpc), M.core);
  const comb = new THREE.Mesh(new THREE.TorusGeometry(r * 0.2, r * 0.06, 10, 28), M.hot); comb.rotation.y = Math.PI / 2; comb.position.x = 0.6 * ln; g.add(comb);
  for (let i = 0; i < st.hpt; i++) disc(0.67 * ln + i * 0.03 * ln, r * 0.2, M.hot);
  for (let i = 0; i < st.lpt; i++) disc(0.74 * ln + i * (0.12 * ln / st.lpt), r * (0.24 + 0.08 * i / st.lpt), M.hot);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.05, r * 0.05, 0.85 * ln, 10), M.core); shaft.rotation.z = Math.PI / 2; shaft.position.x = 0.45 * ln; g.add(shaft);
  const noz = new THREE.Mesh(new THREE.ConeGeometry(r * 0.2, 0.18 * ln, 18), M.core); noz.rotation.z = -Math.PI / 2; noz.position.x = 0.96 * ln; g.add(noz);
  g.position.set(...P3(x, y, z)); craft.add(g); props.push(g);
}
/* ---- landing gear (always drawn: the aircraft stands on it) ---- */
function drawGear() {
  const g = RI.gear, f = D.fus, wst = R.wst, perWheel = R.W0 / g.wheels / 1000;
  const rw = Math.max(0.2, Math.min(0.75, 0.2 + 0.09 * Math.sqrt(perWheel)));
  const hl = view.xray && view.sys === 'gear', mat = view.holo ? (hl ? M.exit : M.blade) : M.gearS, tyre = view.holo ? M.tyreH : M.tyre;
  const leg = (x, y, zTop, nW) => {
    const zA = g.zg + rw, h = Math.max(zTop - zA, 0.2);
    const s = new THREE.Mesh(new THREE.CylinderGeometry(rw * 0.16, rw * 0.2, h, 10), mat); s.position.set(...P3(x, y, zA + h / 2)); craft.add(s);
    const pairs = Math.max(1, Math.ceil(nW / 2));
    for (let k = 0; k < pairs; k++) for (const sd of (nW === 1 ? [0] : [1, -1])) {
      const wh = new THREE.Mesh(new THREE.CylinderGeometry(rw, rw, rw * 0.55, 18), tyre); wh.rotation.x = Math.PI / 2;
      wh.position.set(...P3(x + (k - (pairs - 1) / 2) * rw * 2.25, y + sd * rw * 0.45, zA)); craft.add(wh);
      if (view.holo) for (const off of [-0.29, 0.29]) { const rim = new THREE.Mesh(new THREE.TorusGeometry(rw * 0.98, rw * 0.05, 6, 24), hl ? M.exit : M.blade); rim.position.copy(wh.position); rim.position.z += off * rw; craft.add(rim); }
    }
    if (pairs > 1) box(x - (pairs - 1) * rw * 1.15, x + (pairs - 1) * rw * 1.15, y - 0.08, y + 0.08, zA - 0.06, zA + 0.06, mat);
  };
  const perStrut = Math.max(1, Math.round(g.wheels / g.struts));
  const ys = g.struts === 4 ? [g.ym, -g.ym, g.ym * 0.45, -g.ym * 0.45] : [g.ym, -g.ym];
  ys.forEach((y, i) => {
    const wingTop = A.interp(wst, Math.abs(y)), zTop = Math.abs(y) > (f.on ? f.D / 2 : 0) ? wingTop.z : g.zBot;
    leg(g.xm + (i >= 2 ? 1.8 * rw : 0), y, zTop, perStrut);
  });
  leg(g.xn, 0, g.zBot + 0.2, D.cls === 'light' ? 1 : 2);
}
/* ---- weather effects ---- */
const fx = { group: new THREE.Group(), rain: null, snow: null, bolt: null, flash: 0, next: 3 };
scene.add(fx.group);
function buildWeatherFx() {
  fx.group.clear(); fx.rain = fx.snow = fx.bolt = null;
  if (!stress.on) { scene.fog.color.set(0x060d18); return; }
  const s = sizeRef, wx = stress.wx;
  if (wx.rain) { const n = 1400, a = new Float32Array(n * 6), seed = []; for (let i = 0; i < n; i++) seed.push([(Math.random() - 0.5) * s * 2.4, Math.random() * s, (Math.random() - 0.5) * s * 2.4]);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(a, 3));
    fx.rain = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x9fd6ff, transparent: true, opacity: 0.35 })); fx.rain.userData.seed = seed; fx.group.add(fx.rain); }
  if (wx.snow) { const n = 1600, a = new Float32Array(n * 3), seed = []; for (let i = 0; i < n; i++) seed.push([(Math.random() - 0.5) * s * 2.4, Math.random() * s, (Math.random() - 0.5) * s * 2.4, Math.random() * 6.28]);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(a, 3));
    fx.snow = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: s * 0.006, transparent: true, opacity: 0.85 })); fx.snow.userData.seed = seed; fx.group.add(fx.snow); }
  if (wx.lightning) { fx.bolt = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xeaf6ff, transparent: true, opacity: 0 })); fx.group.add(fx.bolt); }
}
function stepWeather(t, dt) {
  if (!stress.on) { U.flex.value = 0; return; }
  const s = sizeRef, wx = stress.wx, windX = -(wx.wind || 0) * 0.02 * s / 10 + 0.15 * s;
  if (fx.rain) { const a = fx.rain.geometry.attributes.position.array; fx.rain.userData.seed.forEach((p, i) => { p[1] -= dt * s * 1.4; p[0] += dt * windX * 0.3; if (p[1] < 0) { p[1] = s; p[0] = (Math.random() - 0.5) * s * 2.4; }
      a.set([p[0], p[1], p[2], p[0] + 0.012 * s, p[1] + 0.05 * s, p[2]], i * 6); }); fx.rain.geometry.attributes.position.needsUpdate = true; }
  if (fx.snow) { const a = fx.snow.geometry.attributes.position.array; fx.snow.userData.seed.forEach((p, i) => { p[1] -= dt * s * 0.08; p[3] += dt; if (p[1] < 0) p[1] = s;
      a.set([p[0] + Math.sin(p[3]) * 0.01 * s, p[1], p[2] + Math.cos(p[3] * 0.7) * 0.01 * s], i * 3); }); fx.snow.geometry.attributes.position.needsUpdate = true; }
  if (fx.bolt) {
    fx.next -= dt;
    if (fx.next <= 0) { fx.next = 2.5 + Math.random() * 5; fx.flash = 0.35;
      const pts = []; let x = (Math.random() - 0.5) * s * 1.6, y = s * 1.1, z = -s * 0.8 - Math.random() * s * 0.3;
      while (y > s * 0.1) { const nx = x + (Math.random() - 0.5) * s * 0.12, ny = y - s * (0.05 + Math.random() * 0.07); pts.push(x, y, z, nx, ny, z); x = nx; y = ny; }
      fx.bolt.geometry.dispose(); fx.bolt.geometry = new THREE.BufferGeometry(); fx.bolt.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); }
    fx.flash = Math.max(0, fx.flash - dt); fx.bolt.material.opacity = fx.flash > 0 ? 1 : 0;
    renderer.setClearColor(fx.flash > 0.2 ? 0x2a3a55 : 0x060d18); if (bloom) bloom.strength = (view.xray ? 0.35 : view.holo ? 0.9 : 0.3) + fx.flash * 3;
  }
  // gust encounter: 1-cosine gust every ~4 s, wing flexes with load factor (true scale)
  const ph = (t / 4000) % 1, pulse = ph < 0.35 ? 0.5 * (1 - Math.cos(2 * Math.PI * ph / 0.35)) : 0;
  const n = 1 + (WX.nGust - 1) * pulse;
  U.flex.value = RI.struct.tipDefl * n; stress.n = n;
  const el = $('liveG'); if (el) el.textContent = n.toFixed(2) + ' g';
}

function frame(kind) {
  const s = sizeRef, target = new THREE.Vector3(0, s * 0.22, 0);
  const pos = kind === 'top' ? [0.001, s * 1.5, 0] : kind === 'side' ? [0, s * 0.25, s * 1.45] : [-s * 0.95, s * 0.62, s * 0.88];
  camera.position.set(...pos); controls.target.copy(target); controls.update();
}

/* ---- HUD callouts with leader lines ---- */
const anchors = {};
let calloutEls = [];
function buildCallouts() {
  const C = A.CLASS[D.cls], eng = C.jet ? `${D.eng.n || 1} × ${R.Teng_kN.toFixed(0)} kN` : `${D.eng.n || 1} × ${Math.round(D.tw * R.W0 * 2.20462 * 0.7457 / Math.max(D.eng.n, 1))} kW`;
  const items = [
    ['wing', 'WING', `${R.S.toFixed(0)} m² · AR ${R.AR.toFixed(1)}`, `sweep ${R.lamQ.toFixed(0)}° · t/c ${D.wing.tc.toFixed(2)}`],
    ['engine', 'PROPULSION', eng, D.eng.type],
    ['tail', 'STABILITY', `SM ${(R.SM * 100).toFixed(1)} %`, R.VH ? `tail volume ${R.VH.toFixed(2)}` : 'tailless'],
    ['nose', 'MISSION', `${D.pax} seat${D.pax === 1 ? '' : 's'} · ${(R.feasible ? D.range_km : R.maxRange).toLocaleString()} km${R.feasible ? '' : ' max'}`, `Mach ${D.mach.toFixed(2)} at ${(D.alt / 1000).toFixed(1)} km`],
  ].filter(it => anchors[it[0]]);
  $('callouts').innerHTML = items.map(([k, t, v, sub]) => `<div class="callout" data-k="${k}"><b>${esc(t)}</b><i>${esc(v)}</i>${esc(sub)}</div>`).join('')
    + `<div class="dim" data-k="dimSpan">SPAN ${R.b.toFixed(1)} m</div>` + (anchors.dimLen ? `<div class="dim" data-k="dimLen">LENGTH ${D.fus.L.toFixed(1)} m</div>` : '');
  calloutEls = [...$('callouts').children];
}
const tmpV = new THREE.Vector3();
function screenOf(p) {
  tmpV.set(...P3(...p)); craft.localToWorld(tmpV); tmpV.project(camera);
  return { x: (tmpV.x + 1) / 2 * view3d.clientWidth, y: (1 - tmpV.y) / 2 * view3d.clientHeight, vis: tmpV.z < 1 };
}
const OFFS = { wing: [1, -1], engine: [1, 1], tail: [1, -1], nose: [-1, 1] };
function placeCallouts() {
  const W = view3d.clientWidth, H = view3d.clientHeight, small = W < 600; let svg = ''; const placed = [];
  for (const el of calloutEls) {
    const k = el.dataset.k, a = anchors[k]; if (!a) continue;
    const p = screenOf(a);
    if (el.classList.contains('dim')) { el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; el.style.display = p.vis ? '' : 'none'; continue; }
    const [sx, sy] = OFFS[k] || [1, -1], ex = p.x + sx * (small ? 34 : 70), ey = p.y + sy * (small ? 26 : 46);
    const w = el.offsetWidth, h = el.offsetHeight;
    let lx = sx > 0 ? ex + 6 : ex - w - 6, ly = ey - h / 2;
    lx = Math.max(8, Math.min(W - w - 8, lx)); const bn = $('banner'), top = bn.hidden ? (small ? 90 : 120) : bn.offsetTop + bn.offsetHeight + 10;
    ly = Math.max(top, Math.min(H - h - 130, ly));
    for (let k2 = 0; k2 < 6; k2++) { const hit = placed.find(r => lx < r.x + r.w + 6 && lx + w + 6 > r.x && ly < r.y + r.h + 6 && ly + h + 6 > r.y); if (!hit) break; ly = hit.y + hit.h + 8; }
    placed.push({ x: lx, y: ly, w, h });
    el.style.left = lx + 'px'; el.style.top = ly + 'px'; el.style.display = p.vis ? '' : 'none';
    const jx = sx > 0 ? lx : lx + w;
    const my = ly + h / 2;
    svg += `<circle cx="${p.x}" cy="${p.y}" r="3.5" fill="#5ad7ff"/><circle cx="${p.x}" cy="${p.y}" r="8" fill="none" stroke="#5ad7ff" stroke-opacity=".5"/><polyline points="${p.x},${p.y} ${ex},${my} ${jx},${my}" fill="none" stroke="#5ad7ff" stroke-width="1.2" stroke-opacity=".85"/>`;
  }
  $('leaders').innerHTML = svg;
}
function gauge(label, val, lo, hi, txt, good) {
  const t = Math.max(0, Math.min(1, (val - lo) / (hi - lo))), a0 = Math.PI * 0.8, a1 = Math.PI * 2.2, r = 32, cx = 43, cy = 38;
  const arc = (f0, f1) => { const s0 = a0 + (a1 - a0) * f0, s1 = a0 + (a1 - a0) * f1; return `M${cx + r * Math.cos(s0)},${cy + r * Math.sin(s0)}A${r},${r} 0 ${(s1 - s0) > Math.PI ? 1 : 0} 1 ${cx + r * Math.cos(s1)},${cy + r * Math.sin(s1)}`; };
  const col = good ? '#5ad7ff' : '#ff5d73';
  let ticks = ''; for (let i = 0; i <= 10; i++) { const s = a0 + (a1 - a0) * i / 10; ticks += `<line x1="${cx + (r + 4) * Math.cos(s)}" y1="${cy + (r + 4) * Math.sin(s)}" x2="${cx + (r + 7) * Math.cos(s)}" y2="${cy + (r + 7) * Math.sin(s)}" stroke="#5ad7ff" stroke-opacity=".5"/>`; }
  return `<div class="gauge"><svg viewBox="0 0 86 64"><path d="${arc(0, 1)}" fill="none" stroke="rgba(90,215,255,.15)" stroke-width="5"/><path d="${arc(0, Math.max(t, 0.001))}" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round" style="filter:drop-shadow(0 0 4px ${col})"/>${ticks}</svg><b>${esc(txt)}</b><span>${esc(label)}</span></div>`;
}
function renderGauges() {
  const C = A.CLASS[D.cls], mm = R.Mdd - D.mach;
  const sup = D.mach >= 1, tMax = RI && RI.heat ? RI.heat.fusMax - 273 : 400, tSk = R.Trec - 273;
  $('gauges').innerHTML = gauge('CRUISE L/D', R.LD, 0, sup ? 12 : 25, R.LD.toFixed(1), sup ? R.LD > 0.7 * 4 * (D.mach + 3) / D.mach : R.LD > 10)
    + gauge('STATIC MARGIN', R.SM * 100, -10, 40, (R.SM * 100).toFixed(0) + '%', R.SM >= C.sm[0] && R.SM <= C.sm[1])
    + (sup ? gauge('SKIN TEMP', tSk, 0, tMax * 1.3, Math.round(tSk) + '°C', tSk <= tMax) : C.jet ? gauge('MACH MARGIN', mm, -0.1, 0.15, (mm >= 0 ? '+' : '') + mm.toFixed(2), mm >= -0.005) : gauge('FIELD', R.tofl, 0, C.tofl * 1.5, Math.round(R.tofl) + 'm', R.tofl <= C.tofl));
}

/* ---- illustrative airflow streaks ---- */
function buildFlow(s, size) {
  if (flow) { scene.remove(flow); flow.geometry.dispose(); }
  if (!view.flow) { flow = null; return; }
  const n = 220, pos = new Float32Array(n * 6);
  flowData = [];
  for (let i = 0; i < n; i++) flowData.push({ x: -s * 0.8 + Math.random() * s * 1.6, y: (Math.random() - 0.5) * Math.max(size.z, 4) * 1.2, z: (Math.random() - 0.5) * s * 0.35, sp: 0.6 + Math.random() * 0.8 });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  flow = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x7fe4ff, transparent: true, opacity: 0.45 }));
  flow.userData.s = s; scene.add(flow);
}
function stepFlow(dt) {
  if (!flow) return;
  const s = flow.userData.s, a = flow.geometry.attributes.position.array, yBase = s * 0.18 + (craft.position.y || 0) * 0;
  const down = Math.min(0.12, (R ? R.CLc : 0.5) * 0.12) * s, wingX = R ? (R.xmacLE + R.cbar - centre.x) : 0;
  flowData.forEach((p, i) => {
    p.x += dt * s * 0.35 * p.sp; if (p.x > s * 0.85) { p.x = -s * 0.85; }
    const inSpan = Math.abs(p.y) < (D.wing.span / 2), dz = inSpan && p.x > wingX ? -down * Math.min(1, (p.x - wingX) / (s * 0.5)) : 0;
    const y = craft.position.y + (R ? R.wst[0].z : 0) + p.z + dz, len = s * 0.05 * p.sp;
    a.set([p.x, y, p.y, p.x + len, y + (dz ? -down * 0.02 : 0), p.y], i * 6);
  });
  flow.geometry.attributes.position.needsUpdate = true;
}

/* ---- render loop ---- */
let last = performance.now();
const v3 = new THREE.Vector3();
function place(tag, obj) {
  if (!obj) return;
  obj.getWorldPosition(v3); v3.project(camera);
  const W = view3d.clientWidth, H = view3d.clientHeight;
  tag.style.left = ((v3.x + 1) / 2 * W) + 'px'; tag.style.top = ((1 - v3.y) / 2 * H) + 'px';
  tag.style.display = v3.z < 1 ? 'block' : 'none';
}
function loop(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  controls.update();
  props.forEach(p => p.rotation.x += dt * 25);
  stepFlow(dt); stepWeather(t, dt);
  U.time.value = t / 1000;
  const bx = craft.userData.box;
  if (bx) { const span = bx.max.x - bx.min.x, ph = (t / 3200) % 1.6; U.sweep.value = ph < 1 ? bx.min.x - span * 0.1 + ph * span * 1.2 : -1e4; }
  padA.rotation.z += dt * 0.12; padB.rotation.z -= dt * 0.25;
  const hv = (pad.userData.hover || 5), sc = pad.scale.x;
  for (let i = 0; i < dustN; i++) { const [a, r, ph] = dustSeed[i], y = ((ph + t / 9000) % 1); dustPos.set([Math.cos(a + t / 7000) * r * 0.9, y * hv / 1, Math.sin(a + t / 7000) * r * 0.9], i * 3); }
  dust.scale.set(1, 1, 1); dustGeo.attributes.position.needsUpdate = true;
  if (composer) composer.render(); else renderer.render(scene, camera);
  placeCallouts();
  if (craft.userData.cg) {
    place($('cgTag'), craft.userData.cg); place($('npTag'), craft.userData.np);
    const c = $('cgTag').getBoundingClientRect(), n = $('npTag').getBoundingClientRect();
    if (Math.abs(c.left - n.left) < 90 && Math.abs(c.top - n.top) < 24) $('npTag').style.top = (parseFloat($('npTag').style.top) - 26) + 'px';
  }
  requestAnimationFrame(loop);
}
function resize() { const W = view3d.clientWidth, H = view3d.clientHeight; renderer.setSize(W, H, false); if (composer) { composer.setSize(W, H); composer.setPixelRatio && composer.setPixelRatio(Math.min(devicePixelRatio, 2)); } camera.aspect = W / H; camera.updateProjectionMatrix(); if (R) drawSpan(); }
new ResizeObserver(resize).observe(view3d);

/* ================= presets, undo, optimise, save, export ================= */
function loadPreset(k) {
  if (!A.PRESETS[k]) return false;
  commit(); undoStack.push(A.clone(D)); D = A.ensureInt(A.clone(A.PRESETS[k])); presetKey = k; committed = A.clone(D); rebuild3D.init = false; run(); return true;
}
$('presets').innerHTML = Object.entries(A.PRESETS).map(([k, p]) => `<button class="chip" data-k="${k}">${esc(p.name)}</button>`).join('');
$('presets').addEventListener('click', e => { const k = e.target.dataset.k; if (k) loadPreset(k); });
$('undo').onclick = () => { if (!undoStack.length) return; D = undoStack.pop(); committed = A.clone(D); run(); };
function doOptimise(goal = 'fuel') {
  commit(); const before = R; const r = A.optimise(D, goal); undoStack.push(A.clone(D)); D = r.design; D.name = baseName() + ' (optimised)'; committed = A.clone(D); run();
  return { before, after: R, evals: r.evals };
}
$('opt').onclick = () => {
  $('opt').disabled = true; $('opt').textContent = 'Optimising…';
  setTimeout(() => { const r = doOptimise('fuel'); $('opt').disabled = false; $('opt').textContent = 'Optimise';
    say(`Optimised the wing for minimum fuel in ${r.evals} evaluations: mission fuel ${t1(r.before.Wf)} → ${t1(r.after.Wf)}, take-off weight ${t1(r.before.W0)} → ${t1(r.after.W0)}, span ${r.before.b.toFixed(1)} → ${r.after.b.toFixed(1)} m. Undo reverts it.`); }, 30);
};
const store = { get() { try { return JSON.parse(localStorage.getItem('aeroStudio.designs') || '[]'); } catch (e) { return []; } }, set(v) { try { localStorage.setItem('aeroStudio.designs', JSON.stringify(v)); } catch (e) { } } };
function renderSaved() {
  const list = store.get();
  $('saved').innerHTML = list.length ? list.map((s, i) => `<button class="chip" data-i="${i}" style="margin:3px">${esc(s.name)} · ${esc((s.W0 / 1000).toFixed(1))} t</button>`).join('') : 'None yet. Save keeps designs in this browser.';
}
$('saved').addEventListener('click', e => { const i = e.target.dataset.i; if (i == null) return; const s = store.get()[+i]; if (s) { commit(); undoStack.push(A.clone(D)); D = A.clone(s.design); committed = A.clone(D); run(); } });
$('save').onclick = () => { const list = store.get(); list.unshift({ name: (D.name || 'Design') + ' ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), design: A.clone(D), W0: R.W0 }); store.set(list.slice(0, 12)); renderSaved(); say('Saved. It is under “Saved designs” on the right.'); };
function toOBJ() {
  let out = '# Aero Design Studio export, metres, y up\n', off = 1; craft.updateMatrixWorld(true);
  craft.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || !o.geometry.index) return;
    const g = o.geometry, p = g.attributes.position, v = new THREE.Vector3(); out += `o part${off}\n`;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); out += `v ${v.x.toFixed(4)} ${v.y.toFixed(4)} ${v.z.toFixed(4)}\n`; }
    const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) out += `f ${ix[i] + off} ${ix[i + 1] + off} ${ix[i + 2] + off}\n`;
    off += p.count;
  });
  return out;
}
let downloads = null;
/* ---- CFD export: watertight half-model surface (STL) + flight condition for OpenFOAM ---- */
function cfdGeometry() {
  const tris = [], f = D.fus, w = D.wing, wst = R.wst, bwb = D.cls === 'bwb';
  const tri = (a, b, c) => tris.push([a, b, c]);
  const ringStrip = (A1, B1) => { const n = A1.length; for (let j = 0; j < n; j++) { const j2 = (j + 1) % n; tri(A1[j], B1[j], A1[j2]); tri(A1[j2], B1[j], B1[j2]); } };
  const cap = (ring, flip) => { const c = ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length, s[2] + p[2] / ring.length], [0, 0, 0]);
    for (let j = 0; j < ring.length; j++) { const j2 = (j + 1) % ring.length; flip ? tri(c, ring[j2], ring[j]) : tri(c, ring[j], ring[j2]); } };
  const loftClosed = secs => { for (let i = 0; i < secs.length - 1; i++) ringStrip(secs[i], secs[i + 1]); cap(secs[0], true); cap(secs[secs.length - 1], false); };
  if (f.on) {   // fuselage, full (the symmetry plane cuts it in the mesher)
    const secs = [], n = 32;
    for (let i = 0; i <= 60; i++) { const x = f.L * (0.001 + 0.998 * i / 60), p = A.fusProfile(D, x), ring = [];
      for (let j = 0; j < n; j++) { const a = 2 * Math.PI * j / n; ring.push([x, p.r * Math.cos(a), p.zc + p.r * Math.sin(a)]); } secs.push(ring); }
    loftClosed(secs);
  }
  const surface = (st, tcFn, camber, yStart) => {
    const b2 = st[st.length - 1].y, secs = [];
    for (let i = 0; i <= 24; i++) { const y = yStart + (b2 - yStart) * (1 - Math.cos(Math.PI / 2 * i / 24)), p = A.interp(st, y);
      secs.push(airfoil(tcFn(y / b2), camber, 24).map(([xc, zc]) => [p.x + xc * p.c, y, p.z + zc * p.c])); }
    loftClosed(secs);
  };
  const camber = D.cls === 'fighter' || D.cls === 'hypersonic' ? 0 : 0.02;
  surface(wst, e => bwb ? (e < w.eta_k ? 0.17 + (w.tc - 0.17) * (e / w.eta_k) : w.tc) : w.tc * (1 - 0.2 * e), camber, f.on ? 0 : 0);
  if (D.ht.on && R.hst) surface(R.hst, () => 0.1, 0, 0);
  const fz = f.on ? f.D * 0.3 : (bwb ? 0.08 * w.cr : 0);
  const fin = (y0) => { const secs = []; for (let i = 0; i <= 10; i++) { const t = i / 10, h = t * D.vt.height, c = D.vt.cr + t * (D.vt.ct - D.vt.cr), x = D.vt.x_le + h * Math.tan(D.vt.sweep * D2R);
    secs.push(airfoil(0.1, 0, 16).map(([xc, zc]) => [x + xc * c, y0 + zc * c, fz - 0.3 * D.fus.D * (i === 0) + h])); } loftClosed(secs); };
  if (D.vt.n === 1) fin(0); if (D.vt.n === 2) fin(D.vt.y);
  return tris;
}
function toSTL(tris) {
  const out = ['solid aircraft'];
  for (const [a, b, c] of tris) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0]; const l = Math.hypot(nx, ny, nz) || 1;
    out.push(`facet normal ${(nx / l).toFixed(5)} ${(ny / l).toFixed(5)} ${(nz / l).toFixed(5)}\n outer loop\n  vertex ${a.map(q => q.toFixed(4)).join(' ')}\n  vertex ${b.map(q => q.toFixed(4)).join(' ')}\n  vertex ${c.map(q => q.toFixed(4)).join(' ')}\n endloop\nendfacet`);
  }
  out.push('endsolid aircraft'); return out.join('\n');
}
function cfdPackage(speed) {
  // the solver is incompressible: above Mach 0.5 fly the cruise lift coefficient at a sea-level speed where
  // compressibility is small (same CL, same angle of attack), so lift and stability compare directly
  const CL = R.CLc, lowSpeed = D.mach > 0.5;
  const atm = A.isa(lowSpeed ? 0 : D.alt), V = lowSpeed ? Math.sqrt(2 * 0.95 * R.W0 * 9.80665 / (atm.rho * R.S * CL)) : R.V;
  const CLaInc = R.CLa * Math.sqrt(Math.max(1 - Math.min(D.mach, 0.9) ** 2, 0.2)) / Math.sqrt(Math.max(1 - (V / atm.a) ** 2, 0.2));
  const alpha = Math.min(14, Math.max(-2, CL / CLaInc / D2R));
  return { tool: 'Aero Design Studio', version: 1, name: D.name || 'aircraft', condition: lowSpeed ? 'cruise CL at sea level (incompressible)' : 'cruise',
    U: +V.toFixed(2), alpha_deg: +alpha.toFixed(2), rho: +atm.rho.toFixed(5), nu: +atm.nu.toExponential(4), mach: +(V / atm.a).toFixed(3),
    Sref_half: +(R.S / 2).toFixed(3), cref: +R.cbar.toFixed(3), bref: +R.b.toFixed(3), xref: +R.xcg.toFixed(3), length: +Math.max(D.fus.on ? D.fus.L : 0, R.wst[0].x + R.wst[0].c).toFixed(3), half_span: +(R.b / 2).toFixed(3),
    studio: { CL: +CL.toFixed(4), CD: +(CL / R.LD).toFixed(5), LD: +R.LD.toFixed(2), CD0: +R.CD0.toFixed(5) },
    stl: toSTL(cfdGeometry()) };
}
async function saveText(name, data, msg) {
  if (downloads) { try { await downloads.save({ filename: name, data }); say(msg); } catch (e) { say('The download was cancelled.'); } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); say(msg);
}
async function exportCFD() {
  const pkg = cfdPackage(), name = (D.name || 'aircraft').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.cfd.json';
  await saveText(name, JSON.stringify(pkg), `Exported ${name} (${pkg.condition}, U ${pkg.U} m/s, α ${pkg.alpha_deg}°). Run it with: python cfd/aircraft3d.py ${name} --run, then import the results.json here.`);
}
// CFD results import: OpenFOAM forces + surface Cp sampled on the aircraft
function importCFD(file) {
  const rd = new FileReader();
  rd.onload = () => { try { importCFDData(JSON.parse(rd.result)); } catch (e) { say('That file is not an OpenFOAM results file from cfd/aircraft3d.py.'); } };
  rd.readAsText(file);
}
function importCFDData(r) {
  { if (!r.CL && r.CL !== 0) throw new Error('not a results file');
    CFDRES = r; buildCpLookup(); view.cp = true; view.lift = false; $('vCp').setAttribute('aria-pressed', true); $('vLift').setAttribute('aria-pressed', false); syncLegend(); rebuild3D();
    say(`OpenFOAM result for “${r.name}”: CL ${r.CL.toFixed(3)} (studio ${r.studio.CL.toFixed(3)}), CD ${r.CD.toFixed(4)} (studio ${r.studio.CD.toFixed(4)}), L/D ${(r.CL / r.CD).toFixed(1)} on ${r.cells.toLocaleString()} cells. The 3D pressure map now shows the CFD solution.`);
  }
}
function buildCpLookup() {   // spatial hash of the sampled surface points
  const pts = CFDRES.surface || [], h = CFDRES.cref * 0.25, g = new Map();
  for (const p of pts) { const k = Math.floor(p[0] / h) + ',' + Math.floor(Math.abs(p[1]) / h) + ',' + Math.floor(p[2] / h); (g.get(k) || g.set(k, []).get(k)).push(p); }
  cpGrid = { g, h };
}
function cfdCpAt(x, y, z) {
  if (!cpGrid) return null; const { g, h } = cpGrid, ay = Math.abs(y);
  let best = null, bd = 1e9; const i0 = Math.floor(x / h), j0 = Math.floor(ay / h), k0 = Math.floor(z / h);
  for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) { const c = g.get((i0 + di) + ',' + (j0 + dj) + ',' + (k0 + dk)); if (c) for (const p of c) { const d = (p[0] - x) ** 2 + (Math.abs(p[1]) - ay) ** 2 + (p[2] - z) ** 2; if (d < bd) { bd = d; best = p[3]; } } }
  return best;
}
$('export').onclick = async () => {
  const name = (D.name || 'aircraft').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.obj', data = toOBJ();
  if (downloads) { try { await downloads.save({ filename: name, data }); say(`Exported ${name}: opens in Blender, Fusion 360 or any CAD viewer.`); } catch (e) { say('The download was cancelled.'); } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'text/plain' })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  say(`Exported ${name}: opens in Blender, Fusion 360 or any CAD viewer.`);
};
const toggle = (id, key) => { $(id).onclick = () => { view[key] = !view[key]; $(id).setAttribute('aria-pressed', view[key]); rebuild3D(); }; };
toggle('vHolo', 'holo'); toggle('vFlow', 'flow');
const syncLegend = () => { $('legend').innerHTML = view.cp ? `pressure Cp ${CP_LO} <i class="cp"></i> +${CP_HI}<br>${CFDRES ? 'OpenFOAM solution (' + CFDRES.condition + ')' : D.mach >= 4 ? 'Newtonian (hypersonic)' : D.mach > 1.05 ? 'linear supersonic theory' : 'thin-airfoil + vortex lattice + slender body'}${CFDRES ? '' : ', cruise'}` : 'local lift <i></i> high<br>airflow streaks are illustrative'; };
$('vLift').onclick = () => { view.lift = !view.lift; if (view.lift) { view.cp = false; $('vCp').setAttribute('aria-pressed', false); } $('vLift').setAttribute('aria-pressed', view.lift); syncLegend(); rebuild3D(); };
$('vCp').onclick = () => { view.cp = !view.cp; if (view.cp) { view.lift = false; $('vLift').setAttribute('aria-pressed', false); } $('vCp').setAttribute('aria-pressed', view.cp); syncLegend(); rebuild3D(); };
$('vTop').onclick = () => frame('top'); $('vSide').onclick = () => frame('side'); $('v3q').onclick = () => frame('3q');
document.querySelector('.mobileTabs').addEventListener('click', e => { const t = e.target.dataset.t; if (!t) return; $('app').dataset.tab = t; document.querySelectorAll('.mobileTabs .chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === t)); });
$('params').addEventListener('input', onParam); $('params').addEventListener('change', onParam);

/* ================= VEDA ================= */
let sample = null, tts = null, voiceOn = false;
const history = [];
function say(text, cls = 'jv') {
  const p = document.createElement('p'); p.className = cls; p.textContent = text; $('log').appendChild(p); $('log').scrollTop = 1e9;
  if (cls === 'jv' && voiceOn && tts) tts.speak(text.slice(0, 1900), { voice: 'glassy', rate: 1.05 }).catch(() => { });
}
function summary() {
  return {
    name: D.name, class: A.CLASS[D.cls].label, mtow_t: +(R.W0 / 1000).toFixed(1), fuel_t: +(R.Wf / 1000).toFixed(1), empty_t: +(R.We / 1000).toFixed(1),
    cruise_LD: +R.LD.toFixed(1), wing_area_m2: +R.S.toFixed(0), aspect_ratio: +R.AR.toFixed(1), drag_divergence_mach: +R.Mdd.toFixed(3), static_margin_pct: +(R.SM * 100).toFixed(1),
    takeoff_field_m: Math.round(R.tofl), approach_speed_ms: +R.Vapp.toFixed(1), fuel_L_per_seat_100km: +R.perSeat.toFixed(2), design_closes: R.feasible,
    checks: R.checks.concat(RI.checks).map(c => `${c.state.toUpperCase()}: ${c.label} (${c.val})`),
    inside: { wing_root_bending_MNm: +(RI.struct.rootM / 1e6).toFixed(1), root_skin_mm: +(RI.struct.tRoot * 1000).toFixed(1), wing_material: RI.struct.mat, tip_deflection_1g_m: +RI.struct.tipDefl.toFixed(2),
      seats_abreast: RI.cabin.abreast, fuel_capacity_t: +(RI.fuel.cap / 1000).toFixed(1), main_wheels: RI.gear.wheels, tail_strike_deg: +RI.gear.strike.toFixed(1), engine: RI.engine.bpr != null ? { bpr: RI.engine.bpr, opr: RI.engine.opr, tsfc: +RI.engine.sfc.toFixed(3) } : { type: D.eng.type, mode: R.mode || undefined, isp_s: Math.round(R.isp), fuel: RI.fuel.kind, rocket_boost: D.eng.boost || undefined, booster_t: R.boostM ? +(R.boostM / 1000).toFixed(1) : undefined },
      skin_temp_C: Math.round(R.Trec - 273), leading_edge_temp_C: Math.round(R.Tstag - 273), dynamic_pressure_kPa: +(R.q / 1000).toFixed(0) },
    weather: { active: stress.on, condition: stress.wx.name || 'custom', gust_load_g: +WX.nGust.toFixed(2), takeoff_m: Math.round(WX.tofl), landing_m: Math.round(WX.lfl), results: WX.res.map(c => `${c.state.toUpperCase()}: ${c.label} (${c.val})`) },
  };
}
const ENUMS = { cls: Object.keys(A.CLASS), 'eng.type': Object.keys(A.ENGINES), 'eng.mount': ['wing', 'aft', 'top', 'nose', 'internal', 'belly'], 'int.fuel': ['jet', 'h2'], 'int.mat_wing': Object.keys(A.MATERIALS), 'int.mat_fus': Object.keys(A.MATERIALS) };
const BOOLS = ['composite', 'fus.on', 'ht.on', 'ht.ttail', 'int.centre_tank', 'eng.boost'];
function applyChanges(changes) {
  commit(); undoStack.push(A.clone(D)); const done = [];
  for (const { path, value } of changes || []) {
    if (ENUMS[path]) { if (ENUMS[path].includes(value)) { A.set(D, path, value); done.push(path); } continue; }
    if (BOOLS.includes(path)) { A.set(D, path, value === true || value === 'true'); done.push(path); continue; }
    if (A.LIMITS[path] || path === 'tw' || path === 'eng.n' || path === 'vt.n') { const v = +value; if (isFinite(v)) { A.set(D, path, v); done.push(path); } }
  }
  if (D.eng.type === 'internal') D.eng.mount = 'internal';
  if (HS.includes(D.eng.type)) D.eng.mount = 'belly'; else if (D.eng.mount === 'belly') D.eng.mount = D.eng.type === 'internal' ? 'internal' : 'wing';
  A.ensureInt(D);
  D.name = baseName() + ' (modified)';
  committed = A.clone(D); run(); return done;
}
const PARAM_DOC = Object.entries(A.LIMITS).map(([k, [lo, hi]]) => `${k} [${lo}..${hi}]`).join(', ')
  + `; int.mat_wing and int.mat_fus one of ${Object.keys(A.MATERIALS).map(k => k + ' (' + A.MATERIALS[k].label + ')').join(', ')}; tw (jets: thrust/weight 0.2-1.3; propeller classes: hp/lb 0.03-0.2); cls one of ${ENUMS.cls.join('/')}; eng.type ${ENUMS['eng.type'].join('/')}; eng.mount ${ENUMS['eng.mount'].join('/')}; booleans ${BOOLS.join(', ')}. Units: metres, degrees, km for range_km, metres for alt. wing.z: -1 low, 0 mid, 1 high. All x positions are metres from the nose.`;
const SYSTEM_EXTRA = ` Internal design parameters (int.*) cover structure (materials: ${Object.keys(A.MATERIALS).join('/')}, spar positions, rib/frame/stringer spacing), cabin (seat pitch m, business rows), fuel (tank reach, centre tank, aux tank m3), landing gear (height below belly, tip-back angle) and engine core (bpr, opr). Weather tests: use stress_test; explain results like a certification engineer (gust loads per Pratt formula vs limit load; ultimate load is 1.5 x limit, so exceeding limit but staying under ultimate means permanent deformation risk and a needed redesign, not failure; hot-and-high runway-limited weight, wet/snow landing distance, crosswind limit). For any request to design or build an aircraft to requirements, call design_autonomously once with the goal and the requirements you extract, then summarise its result in two or three sentences and mention the report. Use show_inside to show systems in X-ray. Use open_cfd for flow questions (stall, separation, pressure distribution, vortex shedding) and get_cfd to read results; the lab is 2D, low-speed and low-Reynolds, so say so when quoting it. High speed: cruise Mach goes to 12 and altitude to 40 km. Engine types: ${Object.entries(A.ENGINES).map(([k, e]) => k + ' (' + e.label + ', Mach ' + e.lo + '-' + e.hi + ')').join(', ')}. Ramjets and scramjets give no static thrust: use tbcc (turbine + ramjet + scramjet) for runway take-off, or set eng.boost true for a rocket booster / carrier drop. Dual-mode (ramscram) runs as a ramjet below about Mach 5 and a scramjet above. int.fuel jet (JP-7) or h2 (liquid hydrogen: about 2.5x the Isp but 11x the tank volume and heavy insulated tanks). Above Mach 3 heating sizes the materials: titanium to about 530 C, Inconel to 980 C, C/SiC ceramic composite to 1630 C; leading edges run hottest. Keep dynamic pressure 20-95 kPa for air-breathers (fly higher as Mach rises). For a hypersonic design start from the hypersonic preset.`;
const SYSTEM = `You are VEDA, the AI in an aircraft conceptual-design studio (like the advanced-design office at a major airframer). The engineer is Joydeep, an aeronautical engineer. Speak briefly (at most 3 short sentences unless asked for detail), confident, a little dry wit, technically exact. Use the tools to read and change the design; never invent numbers, quote only what tool results return. When you change something, say what you changed and the key effect (MTOW, fuel, L/D, any failed checks), and name the trade-off. For a new aircraft concept, start from the closest preset then adjust. Respect physics: explain why when a request is unrealistic. Parameters (path [min..max]): ${PARAM_DOC}. Presets: ${Object.keys(A.PRESETS).join(', ')}.` + SYSTEM_EXTRA;
/* ================= VEDA autonomous design agent ================= */
const AGENT = { running: false, stop: false, report: '', last: null };
function agentLine(text, cls = '') { const p = document.createElement('p'); p.className = 'ag ' + cls; p.textContent = text; $('log').appendChild(p); $('log').scrollTop = 1e9; return p; }
function mdToHtml(md) {
  const lines = md.split('\n'), out = []; let i = 0;
  const inl = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>');
  while (i < lines.length) {
    const l = lines[i];
    if (/^\|/.test(l)) { const rows = []; while (i < lines.length && /^\|/.test(lines[i])) { if (!/^\|\s*-/.test(lines[i])) rows.push(lines[i].split('|').slice(1, -1).map(c => c.trim())); i++; }
      out.push('<table>' + rows.map((r, k) => '<tr>' + r.map(c => k ? `<td>${inl(c)}</td>` : `<th>${inl(c)}</th>`).join('') + '</tr>').join('') + '</table>'); continue; }
    if (/^# /.test(l)) out.push(`<h1>${inl(l.slice(2))}</h1>`);
    else if (/^## /.test(l)) out.push(`<h2>${inl(l.slice(3))}</h2>`);
    else if (/^(\d+\.|-) /.test(l)) out.push(`<p style="margin:2px 0 2px 14px">${inl(l)}</p>`);
    else if (l.trim()) out.push(`<p>${inl(l)}</p>`);
    i++;
  }
  return out.join('');
}
function showReport() { $('repBody').innerHTML = mdToHtml(AGENT.report); $('rep').hidden = false; }
$('repClose').onclick = () => { $('rep').hidden = true; };
$('repDl').onclick = () => saveText('veda-design-report.md', AGENT.report, 'Downloaded the design report (Markdown; opens in any editor, Word or Google Docs).');
async function designAutonomously(goal, overrides = {}) {
  if (AGENT.running) return { error: 'an autonomous run is already in progress' };
  const req = Object.assign(AeroAgent.parseGoal(goal), Object.fromEntries(Object.entries(overrides).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length))));
  if (req.weather) req.weather = req.weather.filter(k => A.WEATHER[k] && k !== 'standard');
  AGENT.running = true; AGENT.stop = false; commit(); undoStack.push(A.clone(D));
  agentLine(`AUTONOMOUS RUN · goal: ${goal}`, 'hd');
  agentLine(`Requirements: ${req.pax ? req.pax + ' seats · ' : ''}${req.range_km ? Math.round(req.range_km).toLocaleString() + ' km · ' : ''}${req.mach ? 'Mach ' + req.mach + ' · ' : ''}${req.weather.length ? 'weather: ' + req.weather.map(k => A.WEATHER[k].name).join(', ') + ' · ' : ''}${req.runway_m ? 'runway ' + req.runway_m + ' m · ' : ''}priority: ${req.priority}`);
  const stopBtn = document.createElement('button'); stopBtn.className = 'btn agbtn'; stopBtn.textContent = 'Stop agent'; stopBtn.onclick = () => { AGENT.stop = true; }; $('log').appendChild(stopBtn);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  let fin = null, last = null, n = 0;
  for (const st of AeroAgent.run(req)) {
    if (AGENT.stop) { agentLine('Stopped by you; keeping the best design so far.', 'st'); break; }
    last = st;
    if (st.kind === 'done') { fin = st; break; }
    const show = st.kind === 'concept' || st.accepted || st.kind === 'stuck';
    if (st.kind === 'concept') agentLine('Concept: ' + st.text + ` Checks failing: ${st.ev.fails.length}, near limit: ${st.ev.warns.length}.`);
    else if (st.kind === 'try') agentLine(`${st.accepted ? '✓' : '✗'} ${st.check.label} (${st.check.val}): ${st.text}`, st.accepted ? 'ok' : 'no');
    else if (st.kind === 'stuck') agentLine('! ' + st.text, 'st');
    else if (st.kind === 'optimise') agentLine(`${st.accepted ? '✓' : '✗'} ${st.text}: take-off weight ${t1(st.before.R.W0)} → ${t1(st.after.R.W0)}${st.accepted ? '' : ' (rejected: it broke a check)'}`, st.accepted ? 'ok' : 'no');
    if (show) { D = A.clone(st.design); D.name = 'VEDA design (in progress)'; committed = A.clone(D); run(); n++; }
    await wait(show ? 420 : 160);
  }
  stopBtn.remove();
  if (!fin && last) fin = { design: last.design, ev: last.ev, history: [], stuck: [], req, iterations: 0 };
  D = A.clone(fin.design); D.name = 'VEDA design'; committed = A.clone(D);
  if (req.weather.length) setStress(true, req.weather[0]); else run();
  AGENT.report = AeroAgent.report(fin); AGENT.last = fin; AGENT.running = false;
  const ev = fin.ev;
  const verdict = ev.fails.length ? `${ev.fails.length} requirement(s) still fail: ${ev.fails.map(c => c.label).join('; ')}.` : ev.warns.length ? `It meets every requirement; ${ev.warns.length} item(s) sit close to their limits.` : 'It meets every requirement.';
  agentLine(`Finished after ${fin.iterations} trials: ${t1(ev.R.W0)} take-off weight, L/D ${ev.R.LD.toFixed(1)}, ${(fin.history || []).length} design decisions. ${verdict}`, 'hd');
  const b = document.createElement('button'); b.className = 'btn agbtn primary'; b.textContent = 'Open design report'; b.onclick = showReport; $('log').appendChild(b); $('log').scrollTop = 1e9;
  return { finished: true, mtow_t: +(ev.R.W0 / 1000).toFixed(1), cruise_LD: +ev.R.LD.toFixed(1), decisions: (fin.history || []).map(h => `${h.problem} -> ${h.fix}`), still_failing: ev.fails.map(c => `${c.label} (${c.val})`),
    near_limit: ev.warns.map(c => `${c.label} (${c.val})`), systems_notes: ev.notes.map(c => c.label), report_ready: true };
}
const TOOLS = [
  { name: 'design_autonomously', description: 'Run the autonomous design agent: from a goal it picks a concept, evaluates every check (sizing, aero, stability, structure, cabin, fuel, gear, heating, weather stress tests), fixes failures one by one, optimises the wing, and writes a design report. Use for any request to design or build an aircraft to requirements. Pass the user goal text, plus any requirements you can extract.',
    inputSchema: { type: 'object', properties: { goal: { type: 'string' }, pax: { type: 'integer' }, range_km: { type: 'number' }, mach: { type: 'number' }, cls: { type: 'string', enum: Object.keys(A.CLASS) }, weather: { type: 'array', items: { type: 'string', enum: ['monsoon', 'hothigh', 'icing', 'jetstream'] } }, runway_m: { type: 'number' }, priority: { type: 'string', enum: ['fuel', 'mtow', 'ld'] }, fuel: { type: 'string', enum: ['jet', 'h2'] }, composite: { type: 'boolean' } }, required: ['goal'] },
    execute: (o) => { const { goal, ...rest } = o || {}; return designAutonomously(goal || 'design an aircraft', rest); } },
  { name: 'open_report', description: 'Open the latest autonomous design report on screen.', inputSchema: { type: 'object', properties: {} }, execute: () => { if (!AGENT.report) return { error: 'no report yet' }; showReport(); return { opened: true }; } },

  { name: 'get_design', description: 'Current design parameters and analysis results.', inputSchema: { type: 'object', properties: {} }, execute: () => ({ design: D, results: summary() }) },
  { name: 'set_parameters', description: 'Change design parameters. Values are clamped to limits. Returns the new analysis.', inputSchema: { type: 'object', properties: { changes: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, value: {} }, required: ['path', 'value'] } } }, required: ['changes'] },
    execute: ({ changes }) => { const done = applyChanges(changes); return { applied: done, results: summary() }; } },
  { name: 'load_preset', description: 'Replace the design with a preset: ' + Object.keys(A.PRESETS).join(', '), inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    execute: ({ name }) => { if (!loadPreset(name)) throw new Error('unknown preset'); return { results: summary() }; } },
  { name: 'optimise_wing', description: 'Run the optimiser on wing span, chord, sweep, thickness and position. goal: fuel, mtow or ld.', inputSchema: { type: 'object', properties: { goal: { type: 'string', enum: ['fuel', 'mtow', 'ld'] } } },
    execute: ({ goal }) => { const r = doOptimise(goal || 'fuel'); return { evaluations: r.evals, before: { mtow_t: +(r.before.W0 / 1000).toFixed(1), fuel_t: +(r.before.Wf / 1000).toFixed(1) }, after: summary() }; } },
  { name: 'stress_test', description: 'Run or stop a weather stress test. preset: ' + Object.keys(A.WEATHER).join(', ') + '. Optional overrides: elev (m), dT (deg C vs ISA), wind (m/s, negative = headwind), xwind, gust (m/s), rwy (m), runway (dry/wet/snow), icing (bool).',
    inputSchema: { type: 'object', properties: { on: { type: 'boolean' }, preset: { type: 'string' }, overrides: { type: 'object' } } },
    execute: ({ on = true, preset, overrides }) => { if (preset && !A.WEATHER[preset]) throw new Error('unknown preset'); setStress(on, preset); if (overrides) { Object.assign(stress.wx, overrides); stress.key = 'custom'; setStress(on); } return { weather: summary().weather }; } },
  { name: 'show_inside', description: 'X-ray view of a system: all, structure, cabin, fuel, gear, engine. Use xray=false for the exterior.', inputSchema: { type: 'object', properties: { system: { type: 'string', enum: SUBS.map(s => s[0]) }, xray: { type: 'boolean' } } },
    execute: ({ system = 'all', xray = true }) => { if (!xray) { view.xray = false; $('vXray').setAttribute('aria-pressed', false); syncXray(); rebuild3D(); frame('3q'); } else setSys(system); return { inside: summary().inside }; } },
  { name: 'open_cfd', description: 'Open the CFD Lab: a live 2D lattice-Boltzmann flow solver around the wing root airfoil. Options: alpha (deg, -8..20), re (1000..50000), mode (0 speed, 1 vorticity, 2 pressure, 3 smoke), sweep (true runs an angle-of-attack sweep and plots the lift curve). Results (Cl, Cd) appear after the flow settles; read them with get_cfd.',
    inputSchema: { type: 'object', properties: { alpha: { type: 'number' }, re: { type: 'number' }, mode: { type: 'integer' }, sweep: { type: 'boolean' } } },
    execute: async (o) => { cfdOpen(o || {}); if (!CFD.lab || (o && o.sweep)) return { opened: !!CFD.lab, note: o && o.sweep ? 'sweep running; read it later with get_cfd' : 'GPU solver unavailable' };
      const L = CFD.lab, start = L.iter, t0 = performance.now();
      while ((L.iter - start) * L.u0() / L.chord < 8 && performance.now() - t0 < 15000) await new Promise(r => setTimeout(r, 250));   // let the flow settle (8 chord lengths)
      return { alpha: L.p.alpha, re: L.p.re, cl: +L.force.cl.toFixed(3), cd: +L.force.cd.toFixed(4), thin_airfoil_cl: +L.thinCl().toFixed(3), flow_time_chords: +((L.iter - start) * L.u0() / L.chord).toFixed(1),
        note: 'low-Reynolds 2D tunnel: stall shows as Cl falling well below thin-airfoil Cl with Cd rising sharply and large shed vortices' }; } },
  { name: 'get_cfd', description: 'Current CFD Lab readings: Cl, Cd, flow time, and any completed angle-sweep points.', inputSchema: { type: 'object', properties: {} },
    execute: () => CFD.lab ? { alpha: CFD.lab.p.alpha, re: CFD.lab.p.re, cl: +CFD.lab.force.cl.toFixed(3), cd: +CFD.lab.force.cd.toFixed(4), thin_airfoil_cl: +CFD.lab.thinCl().toFixed(3), flow_time_chords: +(CFD.lab.iter * 0.1 / CFD.lab.chord).toFixed(1), sweep: CFD.polar } : { error: 'CFD Lab not open' } },
  { name: 'export_cfd', description: 'Download the 3D OpenFOAM package (watertight half-model STL + flight condition JSON) for cfd/aircraft3d.py.', inputSchema: { type: 'object', properties: {} }, execute: async () => { await exportCFD(); return { ok: true }; } },
  { name: 'set_view', description: 'Camera: top, side or 3q.', inputSchema: { type: 'object', properties: { view: { type: 'string', enum: ['top', 'side', '3q'] } } }, execute: ({ view: v }) => { frame(v || '3q'); return { ok: true }; } },
];
async function askHost(q) {
  history.push({ role: 'user', content: q });
  while (history.length > 14) history.shift();
  if (history[0].role !== 'user') history.shift();
  const msgs = [{ role: 'user', content: SYSTEM + '\n\nCurrent results: ' + JSON.stringify(summary()) + '\n\n(Conversation follows.)' }, { role: 'assistant', content: 'Understood.' }, ...history];
  const p = document.createElement('p'); p.className = 'jv'; p.textContent = '…'; $('log').appendChild(p);
  const r = await sample(msgs, { tools: TOOLS, cache: false, onText: ({ text }) => { p.textContent = text; $('log').scrollTop = 1e9; } });
  p.textContent = r.text; history.push({ role: 'assistant', content: r.text });
  if (voiceOn && tts) tts.speak(r.text.slice(0, 1900), { voice: 'glassy', rate: 1.05 }).catch(() => { });
}

/* ---- online reasoning (through the VEDA relay, which keeps the API key server-side) ---- */
const RELAY_DEFAULT = 'https://veda-relay.joydeep-das-1611.workers.dev';
let relay = (() => { try { const u = new URLSearchParams(location.search).get('relay'); if (u) localStorage.setItem('veda.relay', u); return u || localStorage.getItem('veda.relay') || RELAY_DEFAULT; } catch (e) { return RELAY_DEFAULT; } })().replace(/\/+$/, '');
let aiOn = false;
const aiHistory = [];
const OAI_TOOLS = TOOLS.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
function thinking(text) {
  if (!text || !text.trim()) return;
  const d = document.createElement('details'); d.className = 'think';
  const s = document.createElement('summary'); s.textContent = 'VEDA reasoning (' + text.trim().split(/\s+/).length + ' words)';
  const b = document.createElement('div'); b.textContent = text.trim();
  d.append(s, b); $('log').appendChild(d); $('log').scrollTop = 1e9;
}
async function relayCall(messages) {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 90000);
  try {
    for (let attempt = 0; ; attempt++) {
      const r = await fetch(relay + '/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, tools: OAI_TOOLS, max_tokens: 3000 }), signal: ctl.signal });
      const j = await r.json().catch(() => ({}));
      if (r.ok) return j;
      if (r.status === 429 && attempt < 3) {   // free-tier per-minute limit: wait as told, then retry
        const m = String(j.message || '').match(/try again in\s*(?:(\d+)m)?\s*([\d.]+)\s*(ms|s)/i);
        let wait = m ? (+(m[1] || 0) * 60 + +m[2] / (m[3] === 'ms' ? 1000 : 1)) : 6;
        wait = Math.min(Math.max(wait + 0.5, 1), 25);
        const last = $('log').lastElementChild; if (last && last.className === 'jv') last.textContent = 'busy, retrying in ' + Math.ceil(wait) + ' s…';
        await new Promise(res => setTimeout(res, wait * 1000)); continue;
      }
      const e = new Error(j.message || j.error || ('relay ' + r.status)); e.code = r.status === 429 ? 'rate_limited' : 'relay_error'; throw e;
    }
  } finally { clearTimeout(tm); }
}
async function askCore(q) {
  aiHistory.push({ role: 'user', content: q });
  while (aiHistory.length > 12) aiHistory.shift();
  if (aiHistory[0].role !== 'user') aiHistory.shift();
  const turn = [{ role: 'system', content: SYSTEM + ' Reply in plain text, no markdown.\n\nCurrent results: ' + JSON.stringify(summary()) }, ...aiHistory];
  const p = document.createElement('p'); p.className = 'jv'; p.textContent = 'thinking…'; $('log').appendChild(p);
  for (let round = 0; round < 6; round++) {
    const j = await relayCall(turn);
    const m = (j.choices && j.choices[0] && j.choices[0].message) || {};
    let content = m.content || '';
    let reason = m.reasoning_content || m.reasoning || '';
    const tag = content.match(/<think>([\s\S]*?)<\/think>/); if (tag) { reason += tag[1]; content = content.replace(tag[0], ''); }
    content = content.replace(/<\/?think>/g, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#+\s*/gm, '').trim();
    if (reason) { p.remove(); thinking(reason); $('log').appendChild(p); }
    const calls = m.tool_calls || [];
    if (!calls.length) {
      const text = content || 'Done.';
      p.textContent = text; $('log').scrollTop = 1e9; aiHistory.push({ role: 'assistant', content: text });
      if (voiceOn && tts) tts.speak(text.slice(0, 1900), { voice: 'glassy', rate: 1.05 }).catch(() => { });
      return;
    }
    turn.push({ role: 'assistant', content: content || null, tool_calls: calls });
    for (const c of calls) {
      const tool = TOOLS.find(t => t.name === (c.function && c.function.name));
      let out;
      try { const args = c.function.arguments ? (typeof c.function.arguments === 'string' ? JSON.parse(c.function.arguments) : c.function.arguments) : {}; out = tool ? await tool.execute(args) : { error: 'unknown tool' }; }
      catch (e) { out = { error: String(e.message || e) }; }
      p.textContent = 'working: ' + (c.function && c.function.name ? c.function.name.replace(/_/g, ' ') : 'tool') + '…';
      turn.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(out).slice(0, 5000) });
    }
  }
  p.textContent = 'I ran out of steps on that one; the changes so far are applied.'; aiHistory.push({ role: 'assistant', content: p.textContent });
}
async function connectCore() {
  if (sample) return;
  if (!relay) { $('jstatus').textContent = 'VEDA offline command mode. Try “x-ray”, “stress test in monsoon”, “span to 40”.'; return; }
  try {
    const r = await fetch(relay + '/health'); const j = await r.json();
    if (j.ok && j.key) { aiOn = true; $('jstatus').textContent = 'VEDA online. Ask anything about your design.'; }
  } catch (e) { }
  if (!aiOn) $('jstatus').textContent = 'VEDA offline command mode. Try “x-ray”, “stress test in monsoon”, “span to 40”.';
}

/* ---- offline command parser ---- */
const WORDN = { one: 1, two: 2, three: 3, four: 4, single: 1, twin: 2, zero: 0, no: 0 };
const ALIASES = [
  [/wing ?span|span/, 'wing.span'], [/sweep/, 'wing.sweep_out'], [/passengers?|pax|seats?/, 'pax'], [/range/, 'range_km'], [/mach|speed/, 'mach'],
  [/altitude|ceiling/, 'alt'], [/fuselage length|length/, 'fus.L'], [/diameter|fuselage width|width/, 'fus.D'], [/engines?/, 'eng.n'], [/thickness|t\/c/, 'wing.tc'],
  [/dihedral/, 'wing.dihedral'], [/root chord/, 'wing.cr'], [/tip chord/, 'wing.ct'], [/thrust|t\/w/, 'tw'], [/wing position|move the wing|wing x/, 'wing.x_le'], [/tail ?plane|horizontal tail/, 'ht.span'], [/fin|vertical tail/, 'vt.height'], [/seat pitch|pitch/, 'int.seat_pitch'], [/business rows?|business class/, 'int.premium_rows'], [/bypass( ratio)?|bpr/, 'int.bpr'], [/pressure ratio|opr/, 'int.opr'], [/gear height|landing gear height/, 'int.gear_h'], [/rib spacing|rib pitch/, 'int.rib_pitch'], [/aux(iliary)? tank/, 'int.aux_tank'],
];
function local(q) {
  const s = q.toLowerCase();
  if (/autonom|requirement|mission:/.test(s) || (/^(please\s+)?(design|build|create|develop|make|i need|i want|give me)\b/.test(s) && /\d|monsoon|weather|hot|icing|runway|range|seat|passenger|mach|km/.test(s))) {
    designAutonomously(q).then(r => { if (r && r.error) say(r.error); }); return 'Starting an autonomous design run. Watch the aircraft change as I test and fix it.';
  }
  for (const k of Object.keys(A.PRESETS)) if (s.includes(k) || s.includes(A.PRESETS[k].name.toLowerCase()) || (k === 'bwb' && /blended|flying wing/.test(s)) || (k === 'light' && /cessna|trainer|light/.test(s)) || (k === 'fighter' && /fighter|jet fighter/.test(s)) || (k === 'hypersonic' && /hypersonic|mach [5-9]|mach 1[0-2]/.test(s) && !/scram|ram ?jet|engine/.test(s))) {
    if (/make|load|start|build|design|give|create|switch|show|new/.test(s) || s.trim().split(/\s+/).length <= 3) { loadPreset(k); return `Loaded the ${A.PRESETS[k].name}: ${t1(R.W0)} take-off weight, cruise L/D ${R.LD.toFixed(1)}.`; }
  }
  if (/undo/.test(s)) { $('undo').click(); return 'Reverted the last change.'; }
  if (/cfd|wind ?tunnel|flow (lab|solver|simulation)|simulate (the )?flow|ansys|fluent/.test(s)) { const am = s.match(/(-?\d+(?:\.\d+)?)\s*(°|deg|degrees)/); cfdOpen({ alpha: am ? +am[1] : undefined, sweep: /sweep|polar|lift curve/.test(s), mode: /vortic/.test(s) ? 1 : /pressure/.test(s) ? 2 : /smoke|streak/.test(s) ? 3 : undefined }); return 'CFD Lab open: live flow around your wing section. Give it a few seconds to settle, then read Cl and Cd on the right.'; }
  const wxMap = [[/monsoon|storm|thunder|rain/, 'monsoon'], [/hot|high altitude airport|leh|mountain/, 'hothigh'], [/ic(e|ing)|snow|winter|cold/, 'icing'], [/jet ?stream|headwind/, 'jetstream'], [/standard day|normal weather|calm/, 'standard']];
  if (/stop (the )?(stress|test|weather)/.test(s)) { setStress(false); return 'Stress test stopped.'; }
  for (const [re, k] of wxMap) if (re.test(s) && /test|stress|weather|fly|try|run|in |simulate/.test(s)) { setStress(true, k);
    const bad = WX.res.filter(c => c.state !== 'ok'); return `${A.WEATHER[k].name}: peak gust ${WX.nGust.toFixed(2)} g (limit ${RI.struct.nLim} g), take-off ${Math.round(WX.tofl)} m, landing ${Math.round(WX.lfl)} m. ` + (bad.length ? 'Concerns: ' + bad.map(c => `${c.label} (${c.val})`).join('; ') + '.' : 'The aircraft passes every check.'); }
  const sysMap = [[/engine (core|inside|cutaway)|inside the engine|turbine|compressor/, 'engine'], [/landing gear|wheels|undercarriage/, 'gear'], [/fuel tank|tanks/, 'fuel'], [/cabin|seats|seat map|interior/, 'cabin'], [/structure|spars?|ribs?|frames|skeleton/, 'structure'], [/x-?ray|inside|internal/, 'all']];
  for (const [re, k] of sysMap) if (re.test(s) && !/\d/.test(s)) { setSys(k); return `X-ray: ${SUBS.find(x => x[0] === k)[1].toLowerCase()}. The panel on the right has the numbers.`; }
  for (const [mk] of Object.entries(A.MATERIALS)) { const lab = A.MATERIALS[mk].label.toLowerCase(); if ((s.includes(mk) || s.includes(lab.split(' ')[0]) || (mk === 'cfrp' && /carbon/.test(s)) || (mk === 'ti' && /titanium/.test(s)) || (mk === 'inconel' && /inconel|nickel|superalloy/.test(s)) || (mk === 'cmc' && /ceramic|c\/sic|cmc/.test(s))) && /wing|fuselage|material|make|build|skin/.test(s) && /carbon|titanium|alumin|lithium|cfrp|inconel|nickel|superalloy|ceramic|c\/sic|cmc/.test(s)) {
    const part = /fuselage|body/.test(s) ? 'int.mat_fus' : 'int.mat_wing'; const b = RI.struct.wingStruct; applyChanges([{ path: part, value: mk }]);
    return `${part === 'int.mat_wing' ? 'Wing' : 'Fuselage'} now ${A.MATERIALS[mk].label}. Wing box material ${t1(b)} → ${t1(RI.struct.wingStruct)}, root skin ${(RI.struct.tRoot * 1000).toFixed(1)} mm.`; } }
  const engMap = [[/combined cycle|tbcc|turbine.*(ram|scram)|(ram|scram).*turbine/, 'tbcc'], [/dual[- ]mode|ram.*scram|scram.*ram/, 'ramscram'], [/scram ?jet|scramjet/, 'scramjet'], [/ram ?jet/, 'ramjet']];
  for (const [re, k] of engMap) if (re.test(s) && /engine|use|fit|make|switch|put|give|design|build/.test(s)) {
    if (D.cls !== 'hypersonic' && D.cls !== 'fighter') loadPreset('hypersonic');
    const ch = [{ path: 'eng.type', value: k }]; if (!A.ENGINES[k].static) ch.push({ path: 'eng.boost', value: true });
    const mm = s.match(/mach\s*(\d+(?:\.\d+)?)/); if (mm) ch.push({ path: 'mach', value: +mm[1] });
    applyChanges(ch);
    return `${A.ENGINES[k].label} fitted. Cruise Mach ${D.mach.toFixed(1)} in ${R.mode} mode, Isp ${Math.round(R.isp)} s, take-off weight ${t1(R.W0)}, skin ${Math.round(R.Trec - 273)} °C.` + (A.ENGINES[k].static ? '' : ` No static thrust, so it rides a rocket booster (≈ ${t1(R.boostM)}).`);
  }
  if (/hydrogen|lh2/.test(s)) { applyChanges([{ path: 'int.fuel', value: /no hydrogen|kerosene|jp-?7/.test(s) ? 'jet' : 'h2' }]); return `Fuel: ${RI.fuel.kind}. Isp ${Math.round(R.isp)} s, take-off weight ${t1(R.W0)}, tanks hold ${t1(RI.fuel.cap)} of ${t1(RI.fuel.need)} needed.`; }
  if (/optimi[sz]e/.test(s)) { const g = /weight|mtow/.test(s) ? 'mtow' : /l\/d|efficien/.test(s) ? 'ld' : 'fuel'; const r = doOptimise(g); return `Optimised for ${g === 'ld' ? 'lift-to-drag' : g === 'mtow' ? 'take-off weight' : 'fuel'}: MTOW ${t1(r.before.W0)} → ${t1(r.after.W0)}, fuel ${t1(r.before.Wf)} → ${t1(r.after.Wf)}.`; }
  if (/top view/.test(s)) { frame('top'); return 'Top view.'; } if (/side view/.test(s)) { frame('side'); return 'Side view.'; }
  if (/t-?tail/.test(s)) { applyChanges([{ path: 'ht.ttail', value: !/no t-?tail|remove/.test(s) }]); return 'T-tail ' + (D.ht.ttail ? 'fitted.' : 'removed.'); }
  if (/composite/.test(s)) { applyChanges([{ path: 'composite', value: !/no composite|alumin/.test(s) }]); return `Structure: ${D.composite ? 'composite' : 'aluminium'}. MTOW now ${t1(R.W0)}.`; }
  const changes = [];
  for (const [re, path] of ALIASES) {
    const m = s.match(new RegExp('(' + re.source + ')[^0-9a-z]*(?:to|=|of|at)?\\s*(-?\\d+(?:\\.\\d+)?)\\s*(%|km|nm|ft|m|deg|°)?'));
    const m2 = s.match(new RegExp('(-?\\d+(?:\\.\\d+)?|one|two|three|four|single|twin)\\s*(' + re.source + ')'));
    let v = null, unit = '';
    if (m) { v = +m[m.length - 2]; unit = m[m.length - 1] || ''; }
    else if (m2) { v = WORDN[m2[1]] ?? +m2[1]; }
    if (v == null) {
      const inc = s.match(new RegExp('(increase|more|bigger|longer|raise|larger|decrease|less|smaller|shorter|reduce|lower)[^.]*?(' + re.source + ')(?:[^0-9]*by\\s*(\\d+(?:\\.\\d+)?)\\s*(%)?)?'));
      if (inc) { const up = /increase|more|bigger|longer|raise|larger/.test(inc[1]), amt = inc[3] ? +inc[3] : 10, cur = A.get(D, path); v = inc[4] || !inc[3] ? cur * (1 + (up ? 1 : -1) * amt / 100) : cur + (up ? 1 : -1) * amt; }
    }
    if (v == null) continue;
    if (path === 'range_km' && unit === 'nm') v *= 1.852;
    if (path === 'alt' && unit === 'ft') v *= 0.3048;
    if (path === 'wing.tc' && v > 1) v /= 100;
    changes.push({ path, value: v });
    if (path === 'wing.sweep_out' && D.cls !== 'bwb') changes.push({ path: 'wing.sweep_in', value: v + 3 });
  }
  if (changes.length) {
    const b = R; applyChanges(changes);
    if (!R.feasible) return null;   // the range warning was already posted
    const bad = R.checks.filter(c => c.state === 'fail').map(c => c.label);
    return `Done. MTOW ${t1(b.W0)} → ${t1(R.W0)}, fuel ${t1(b.Wf)} → ${t1(R.Wf)}, cruise L/D ${b.LD.toFixed(1)} → ${R.LD.toFixed(1)}.` + (bad.length ? ` Watch: ${bad.join('; ')}.` : ' All checks hold.');
  }
  return 'Offline mode understands commands like “x-ray”, “show the landing gear”, “stress test in monsoon”, “carbon fibre wing”, “bypass ratio 12”,  “span to 40”, “4 engines”, “increase sweep by 5”, “range 12000 km”, “make it a blended wing body”, “optimise for fuel”, “T-tail”, “undo”.';
}
$('ask').addEventListener('submit', async e => {
  e.preventDefault(); const q = $('q').value.trim(); if (!q) return; $('q').value = ''; say(q, 'you');
  $('orb').classList.add('busy');
  try {
    if (sample) await askHost(q);
    else if (aiOn) {
      try { await askCore(q); }
      catch (err) { const last = $('log').lastElementChild; if (last && last.className === 'jv' && /thinking|working/.test(last.textContent)) last.remove();
        say(err.code === 'rate_limited' ? 'My reasoning core is busy, so this one ran offline.' : 'My reasoning core is not answering right now, so this one ran offline.', 'jv');
        const m = local(q); if (m) say(m); }
    }
    else { const m = local(q); if (m) say(m); }
  } catch (err) {
    if (err && err.code === 'not_granted') { sample = null; $('jstatus').textContent = 'VEDA is in offline command mode.'; say(local(q)); }
    else if (err && err.code === 'rate_limited') say('I need a moment; too many requests. Try again shortly.');
    else say(local(q));
  } finally { $('orb').classList.remove('busy'); }
});
$('voice').onclick = () => { voiceOn = !voiceOn; $('voice').setAttribute('aria-pressed', voiceOn); $('voice').textContent = voiceOn ? 'Voice on' : 'Voice off'; if (!voiceOn && tts) tts.stop(); };

$('vXray').onclick = () => { view.xray = !view.xray; $('vXray').setAttribute('aria-pressed', view.xray); syncXray(); rebuild3D(); };
$('vStress').onclick = () => setStress(!stress.on);
$('sysbar').addEventListener('click', e => { const k = e.target.dataset.sys; if (k) setSys(k); });
$('subTabs').addEventListener('click', e => { const k = e.target.dataset.sys; if (k) setSys(k); });
$('wxChips').addEventListener('click', e => { if (e.target.id === 'wxGo') return setStress(!stress.on); const k = e.target.dataset.wx; if (k) setStress(true, k); });
const onWx = e => { const k = e.target.dataset.wxK; if (!k) return; stress.key = 'custom'; stress.wx.name = 'Custom weather';
  stress.wx[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.tagName === 'SELECT' ? e.target.value : +e.target.value;
  if (k === 'icing') stress.wx.snow = e.target.checked ? 1 : 0; if (k === 'gust' || k === 'runway') stress.wx.rain = stress.wx.runway === 'wet' ? 1 : stress.wx.rain;
  WX = A.weather(D, R, RI, stress.wx); renderStress(); if (e.type === 'change') buildWeatherFx(); };
$('wxCtl').addEventListener('input', onWx); $('wxCtl').addEventListener('change', onWx);

/* ================= boot ================= */
buildParams(); buildStressCtl(); resize(); run(); renderSaved(); requestAnimationFrame(loop);
(() => { const boot = $('boot'), lines = [...boot.querySelectorAll('p')], quick = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (quick) { boot.remove(); return; }
  lines.forEach((p, i) => setTimeout(() => p.classList.add('on'), 250 + i * 320));
  setTimeout(() => { boot.style.opacity = 0; setTimeout(() => boot.remove(), 650); }, 250 + lines.length * 320 + 450); })();
say(`Good evening. ${A.PRESETS.narrowbody.name} loaded: ${t1(R.W0)} take-off weight, cruise L/D ${R.LD.toFixed(1)}. Drag any slider, pick a class above, or tell me what to build.`);
$('jstatus').textContent = 'Connecting VEDA…';
$('voice').style.display = 'none';
if (window.claude && window.claude.use) {
  window.claude.use('sample').then(s => { if (s) { sample = s; $('jstatus').textContent = 'VEDA online. Ask anything about your design.'; } }).catch(() => { });
  window.claude.use('tts').then(t => { if (t) { tts = t; $('voice').style.display = ''; } }).catch(() => { });
  window.claude.use('downloads').then(d => { if (d) downloads = d; }).catch(() => { });
}
setTimeout(connectCore, 600);

/* ================= CFD lab ================= */
const CFD = { lab: null, raf: 0, mode: 0, paused: false, sweep: null, polar: [], lastT: 0, spf: 6, rate: 0 };
const CFD_MODES = [['Speed', 0], ['Vorticity', 1], ['Pressure', 2], ['Smoke', 3]];
function cfdOpen(opts = {}) {
  $('cfd').hidden = false;
  if (!CFD.lab) {
    try {
      CFD.lab = new FlowLab($('cfdCanvas'));
      const small = matchMedia('(max-width: 900px)').matches;
      const nx = small ? 384 : 640, ny = nx / 2; $('cfdCanvas').width = nx * 2; $('cfdCanvas').height = ny * 2;
      CFD.lab.size(nx, ny);
    } catch (e) { $('cfdNote').textContent = 'This device cannot run the GPU solver: ' + e.message; return; }
    $('cfdModes').innerHTML = CFD_MODES.map(([t, m]) => `<button class="chip" data-m="${m}" aria-pressed="${m === CFD.mode}">${t}</button>`).join('');
    cfdFromWing();
  }
  if (opts.alpha != null) cfdSet('alpha', +opts.alpha);
  if (opts.re != null) cfdSet('re', +opts.re);
  if (opts.mode != null) cfdMode(opts.mode);
  cfdSync(); cancelAnimationFrame(CFD.raf); CFD.lastT = performance.now(); CFD.raf = requestAnimationFrame(cfdLoop);
  if (opts.sweep) cfdSweep();
}
function cfdClose() { $('cfd').hidden = true; cancelAnimationFrame(CFD.raf); }
function cfdSet(k, v) { CFD.lab.set(k, v); cfdSync(); }
function cfdMode(m) { CFD.mode = m; document.querySelectorAll('#cfdModes .chip').forEach(b => b.setAttribute('aria-pressed', +b.dataset.m === m)); cfdLegend(); }
function cfdFromWing() {
  const tc = Math.min(0.2, Math.max(0.04, D.wing.tc)), camber = D.cls === 'fighter' || D.cls === 'hypersonic' ? 0 : D.cls === 'light' || D.cls === 'turboprop' ? 0.02 : 0.02;
  CFD.lab.set('tc', tc); CFD.lab.set('camber', camber); CFD.lab.set('alpha', 4); CFD.lab.set('re', 6000); CFD.lab.reset(); CFD.polar = []; cfdSync(); cfdPolar();
}
function cfdSync() {
  const P = CFD.lab.p;
  $('cfdA').value = P.alpha; $('cfdAo').textContent = P.alpha.toFixed(1) + '°';
  $('cfdRe').value = Math.log10(P.re); $('cfdReo').textContent = Math.round(P.re).toLocaleString();
  $('cfdT').value = P.tc; $('cfdTo').textContent = (P.tc * 100).toFixed(1) + ' %';
  $('cfdC').value = P.camber; $('cfdCo').textContent = (P.camber * 100).toFixed(1) + ' %';
  $('cfdSub').textContent = `Live 2D flow solver on your graphics card · NACA ${Math.round(P.camber * 100)}4${String(Math.round(P.tc * 100)).padStart(2, '0')} section of “${baseName()}” · lattice Boltzmann + LES`;
  cfdLegend();
}
function cfdLegend() {
  const t = ['Speed / free stream: 0 <i></i> 1.8', 'Vorticity: <span style="color:#3b8cff">clockwise</span> · <span style="color:#ff4a3a">anticlockwise</span>', 'Pressure coefficient Cp: −1.5 <i></i> +1.5', 'Smoke streaklines, tinted by speed'][CFD.mode];
  $('cfdLegend').innerHTML = t;
}
function cfdLoop(t) {
  const L = CFD.lab; if (!L || $('cfd').hidden) return;
  const dt = t - CFD.lastT; CFD.lastT = t;
  if (!CFD.paused) {
    // adapt steps per frame to keep ~45 fps; faster while sweeping
    if (dt < 20 && CFD.spf < (CFD.sweep ? 60 : 24)) CFD.spf++; else if (dt > 28 && CFD.spf > 2) CFD.spf--;
    for (let i = 0; i < CFD.spf; i++) L.stepOnce();
    CFD.rate = 0.9 * CFD.rate + 0.1 * CFD.spf * 1000 / Math.max(dt, 1);
    if ((CFD.tick || 0) % 3 === 0) L.measure();
    if (CFD.sweep) cfdSweepTick();
  }
  L.render(CFD.mode);
  if ((CFD.tick = (CFD.tick || 0) + 1) % 10 === 0) cfdFigs();
  CFD.raf = requestAnimationFrame(cfdLoop);
}
function cfdFigs() {
  const L = CFD.lab, f = L.force, settled = L.iter > 2500;
  const flowTime = L.iter * L.u0() / L.chord;
  $('cfdFigs').innerHTML = [['Lift coefficient Cl', settled ? f.cl.toFixed(3) : '…'], ['Drag coefficient Cd', settled ? f.cd.toFixed(4) : '…'], ['Lift / drag', settled ? (f.cl / Math.max(f.cd, 1e-4)).toFixed(1) : '…'],
    ['Thin-airfoil Cl (inviscid)', L.thinCl().toFixed(3)], ['Flow time', flowTime.toFixed(1) + ' chords'], ['Solver speed', Math.round(CFD.rate) + ' steps/s']]
    .map(([l, v]) => `<div class="fig"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  cfdCp();
  $('cfdNote').textContent = CFD.sweep ? `Sweep: ${CFD.sweep.label}` : (D.mach > 0.7 ? `Your design cruises at Mach ${D.mach.toFixed(2)}; this tunnel is low-speed (incompressible), so read it as the take-off and landing flow. ` : '') +
    'This is a low-Reynolds-number tunnel (500–20,000; a real wing flies at millions): thick boundary layers mean less lift and more drag than the full-size wing, the way a small model behaves. Use it to see stall, separation, vortex shedding and pressure; for numbers you would publish use the OpenFOAM export.';
}
function cfdCp() {
  const s = $('cfdCp'), W = s.clientWidth || 300, H = s.clientHeight || 170, pts = CFD.lab.cp; if (!pts.length) { s.innerHTML = ''; return; }
  const X = x => 30 + x * (W - 40), Y = cp => 10 + (cp + 2.5) / 3.7 * (H - 26);   // Cp axis inverted (suction up): -2.5 top, +1.2 bottom
  let g = `<line x1="30" y1="${Y(0)}" x2="${W - 10}" y2="${Y(0)}" stroke="#5ad7ff" stroke-opacity=".3"/>`;
  for (const v of [-2, -1, 1]) g += `<text x="4" y="${Y(v) + 4}" fill="#8aa3bf" font-size="10">${v}</text><line x1="30" y1="${Y(v)}" x2="${W - 10}" y2="${Y(v)}" stroke="#5ad7ff" stroke-opacity=".08"/>`;
  for (const [x, cp, up] of pts) if (x >= 0 && x <= 1.02) g += up > 0 ? `<circle cx="${X(x)}" cy="${Y(Math.max(-2.5, Math.min(1.2, cp)))}" r="2" fill="#5ad7ff"/>` : `<circle cx="${X(x)}" cy="${Y(Math.max(-2.5, Math.min(1.2, cp)))}" r="2" fill="none" stroke="#ffc04d"/>`;
  g += `<text x="${W - 60}" y="${H - 4}" fill="#8aa3bf" font-size="10">x / chord</text><text x="34" y="14" fill="#8aa3bf" font-size="10">−Cp up (suction)</text>`;
  s.innerHTML = g;
}
function cfdPolar() {
  const s = $('cfdPolar'), W = s.clientWidth || 300, H = s.clientHeight || 170, P = CFD.polar;
  const X = a => 30 + (a + 6) / 24 * (W - 40), Y = cl => H - 16 - (cl + 0.6) / 2.4 * (H - 26);
  let g = `<line x1="30" y1="${Y(0)}" x2="${W - 10}" y2="${Y(0)}" stroke="#5ad7ff" stroke-opacity=".3"/><line x1="${X(0)}" y1="6" x2="${X(0)}" y2="${H - 16}" stroke="#5ad7ff" stroke-opacity=".3"/>`;
  for (const v of [-0.5, 0.5, 1, 1.5]) g += `<text x="4" y="${Y(v) + 4}" fill="#8aa3bf" font-size="10">${v}</text>`;
  for (const a of [-4, 0, 4, 8, 12, 16]) g += `<text x="${X(a) - 6}" y="${H - 3}" fill="#8aa3bf" font-size="10">${a}°</text>`;
  const thin = a => 2 * Math.PI * (a * D2R + 1.83 * CFD.lab.p.camber);
  g += `<line x1="${X(-6)}" y1="${Y(thin(-6))}" x2="${X(18)}" y2="${Y(thin(18))}" stroke="#ffffff" stroke-dasharray="4 4" stroke-opacity=".5"/>`;
  if (P.length) g += `<polyline fill="none" stroke="#5ad7ff" stroke-width="2" points="${P.map(p => X(p.a) + ',' + Y(p.cl)).join(' ')}"/>` + P.map(p => `<circle cx="${X(p.a)}" cy="${Y(p.cl)}" r="3" fill="#5ad7ff"><title>${p.a}°: Cl ${p.cl.toFixed(3)}, Cd ${p.cd.toFixed(4)}</title></circle>`).join('');
  g += `<text x="${W - 150}" y="14" fill="#8aa3bf" font-size="10">— solver   - - thin-airfoil theory</text>`;
  s.innerHTML = g;
}
function cfdSweep() {
  if (CFD.sweep) { CFD.sweep = null; $('cfdSweep').textContent = 'Run angle sweep'; return; }
  CFD.polar = []; cfdPolar();
  CFD.sweep = { list: [-4, 0, 2, 4, 6, 8, 10, 12, 14, 16], k: 0, start: 0, label: '' };
  $('cfdSweep').textContent = 'Stop sweep';
  cfdSweepNext();
}
function cfdSweepNext() {
  const S = CFD.sweep; if (!S) return;
  if (S.k >= S.list.length) { CFD.sweep = null; $('cfdSweep').textContent = 'Run angle sweep'; say(`Sweep finished: Cl max ${Math.max(...CFD.polar.map(p => p.cl)).toFixed(2)} at ${CFD.polar.reduce((b, p) => p.cl > b.cl ? p : b).a}°, best L/D ${Math.max(...CFD.polar.map(p => p.cl / p.cd)).toFixed(1)} (Reynolds ${Math.round(CFD.lab.p.re).toLocaleString()}).`); return; }
  CFD.lab.set('alpha', S.list[S.k]); S.start = CFD.lab.iter; cfdSync();
}
function cfdSweepTick() {
  const S = CFD.sweep, L = CFD.lab, settle = Math.round(12 * L.chord / L.u0()), avg = Math.round(3 * L.chord / L.u0());
  const n = L.iter - S.start;
  S.label = `angle ${S.list[S.k]}° (${S.k + 1} of ${S.list.length}), ${Math.min(100, Math.round(n / (settle + avg) * 100))} %`;
  if (n === settle) S.acc = { cl: 0, cd: 0, n: 0 };
  if (n > settle && S.acc) { S.acc.cl += L.force.cl; S.acc.cd += L.force.cd; S.acc.n++; }
  if (n >= settle + avg) { CFD.polar.push({ a: S.list[S.k], cl: S.acc.cl / S.acc.n, cd: S.acc.cd / S.acc.n }); cfdPolar(); S.k++; cfdSweepNext(); }
}
$('cfdOpen').onclick = () => cfdOpen();
$('cfdClose').onclick = cfdClose;
$('cfdModes').addEventListener('click', e => { const m = e.target.dataset.m; if (m != null) cfdMode(+m); });
$('cfdA').oninput = e => cfdSet('alpha', +e.target.value);
$('cfdRe').oninput = e => cfdSet('re', Math.pow(10, +e.target.value));
$('cfdT').oninput = e => cfdSet('tc', +e.target.value);
$('cfdC').oninput = e => cfdSet('camber', +e.target.value);
$('cfdPause').onclick = () => { CFD.paused = !CFD.paused; $('cfdPause').textContent = CFD.paused ? 'Resume' : 'Pause'; };
$('cfdReset').onclick = () => { CFD.lab.reset(); };
$('cfdWing').onclick = cfdFromWing;
$('cfdSweep').onclick = cfdSweep;
$('cfdExport').onclick = exportCFD;
$('cfdExample').onclick = async () => { try { loadPreset('narrowbody'); const r = await (await fetch('examples/narrowbody-cfd.json')).json(); cfdClose(); importCFDData(r); } catch (e) { say('Could not load the example result.'); } };
$('cfdImport').onclick = () => $('cfdFile').click();
$('cfdFile').onchange = e => { const f = e.target.files[0]; if (f) { importCFD(f); cfdClose(); } e.target.value = ''; };
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('cfd').hidden) cfdClose(); });
}
