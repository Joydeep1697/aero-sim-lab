/* Fills the pitch slides from pitch-core.js: live agent run, Dubai tests, fleet numbers, verified results. */
(function () {
  'use strict';
  const P = window.Pitch, F = window.Forge, $ = (id) => document.getElementById(id), r = P.r;
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cite = (f) => `<a href="${f.url}" rel="noopener">${esc(f.src)}</a>`;
  const aed = (x) => 'AED ' + Math.round(x).toLocaleString('en');

  /* slide 2: facts, each with its source */
  const FX = P.FACTS;
  $('facts').innerHTML = [
    [FX.bikes.value.toLocaleString('en'), FX.bikes.text, FX.bikes],
    [FX.companies.value.toLocaleString('en'), FX.companies.text, FX.companies],
    ['Electric', FX.plan.text, FX.plan],
    ['Shamal', FX.shamal.text, FX.shamal],
    ['12:30–15:00', FX.heatBan.text, FX.heatBan],
    ['Swap', FX.swap.text, FX.swap],
  ].map(([big, t, f]) => `<div class="card"><span class="big${/Shamal|12:30/.test(big) ? ' heat' : ''}">${esc(big)}</span><p>${esc(t)}.</p><p class="src">Source: ${cite(f)}</p></div>`).join('');
  $('cites').innerHTML = 'Sources: ' + Object.values(FX).map(cite).join(' · ');

  /* slide 4: Dubai scenario */
  const DT = P.dubaiTests(F);
  $('dubai').innerHTML = DT.map(x => `<div class="card"><h3>${esc(x.name)} <span class="badge">concept estimate</span></h3>
    <p>${x.lab === 'battery' ? `${r(x.R.kwh, 1)} kWh · ${r(x.R.v, 0)} V · ${r(x.R.kg, 0)} kg · about $${r(x.R.cost, 0)}` : `${r(x.R.range, 0)} km range · ${r(x.R.whkm, 0)} Wh/km`}</p>
    <table><tbody>${x.tests.map(t => `<tr><td><i class="dot d-${t.status}"></i>${esc(t.name)}</td><td>${esc(t.headline)}</td></tr>`).join('')}</tbody></table>
    <p><b style="color:#fff">${x.pass} pass, ${x.warn} warning${x.warn === 1 ? '' : 's'}, ${x.fail} fail${x.fail === 1 ? 's' : ''}</b></p></div>`).join('');

  /* slide 6: the Dubai pack */
  const pk = DT[0];
  $('pack').textContent = `Example: the ${pk.name} (LFP, 20s20p, air-cooled) is ${r(pk.R.kwh, 1)} kWh at ${r(pk.R.v, 0)} V for about $${r(pk.R.cost, 0)} in parts (concept estimate). Its build pack is one tap away in the Battery Lab.`;

  /* slide 4 and 8: global climates and the first real pack */
  const GC = P.globalCase(F);
  $('global').textContent = `The same tests run in ${GC.n} places, from ${GC.names.slice(0, 6).join(', ')} to ${GC.names.slice(-3).join(', ')}: heat, cold, altitude, sand, wind and monsoon flooding switch on by place.`;
  $('firstPack').textContent = `A ${GC.first.s}S${GC.first.p}P, ${r(GC.first.v, 0)} V, ${r(GC.first.kwh, 2)} kWh e-bike pack (about ${r(GC.first.range, 0)} km, ${r(GC.first.kg, 1)} kg): VEDA design, real parts, standards pre-check, assembly guide. Next: build it, log it, fit the model.`;

  /* slide 7: fleet value from the fleet panel defaults */
  const FC = P.fleetCase(F), f = FC.perRider;
  $('market').innerHTML = [
    [aed(f.saveYear), `energy saving per rider per year: electric vs the same scooter on petrol (${f.inp.kmDay} km a day, ${f.inp.days} days)`],
    [aed(FC.allBikes.saveYear / 1e6) + 'M', `a year if all ${FC.allBikes.bikes.toLocaleString('en')} Dubai delivery bikes rode like that: the scale of the switch`],
    [`${r(f.range, 0)} → ${r(f.windRange, 0)} km`, 'scooter range, calm air vs every kilometre into a Shamal wind: why swap stations and Dubai-specific design matter'],
    [FX.companies.value.toLocaleString('en'), 'delivery companies that buy, run and charge these fleets: VEDA\'s first customers'],
  ].map(([b, t]) => `<div class="card"><span class="big">${esc(b)}</span><p>${esc(t)}.</p></div>`).join('');
  $('marketNote').innerHTML = `Concept estimates from VEDA's vehicle model. Energy only: no purchase price, battery wear or maintenance. Prices: electricity ${f.inp.kwh} AED/kWh (DEWA commercial slab plus fuel surcharge, before VAT), petrol ${f.inp.fuel} AED/L (UAE Special 95, December 2026). The model's petrol use (${r(f.lper100, 1)} L/100 km) is on the low side, so the saving is cautious. Bike count: ${cite(FX.bikes)}.`;

  /* slide 5: verified results, CFD and sim-to-real (fetched; a failed fetch says so) */
  const get = (u) => fetch(u, { cache: 'no-cache' }).then(x => { if (!x.ok) throw new Error(u + ': ' + x.status); return x; });
  get('../verified/index.json').then(x => x.json()).then(ix => Promise.all(ix.designs.map(d => get(`../verified/${d.key}.json`).then(x => x.json()))))
    .then(files => {
      const rows = P.validationRows(files), ok = rows.filter(x => x.verified != null);
      $('c-ver').textContent = ok.length;
      $('val').tBodies[0].innerHTML = rows.map(x => `<tr><td>${esc(x.design)}</td><td>${esc(x.what)}</td><td>${x.solver}</td><td class="n">${x.concept == null ? '—' : esc(x.concept) + ' ' + x.unit}</td>
        <td class="n">${x.verified == null ? `<span class="src">${x.status === 'unsupported' ? 'no solver model yet' : 'not run'}</span>` : `<span class="badge v">verified</span> ${esc(x.verified)} ${x.unit}`}</td><td class="n">${x.diff || '—'}</td></tr>`).join('');
    }).catch(e => { $('val').tBodies[0].innerHTML = `<tr><td colspan="6">Could not load the verified results (${esc(e.message)}).</td></tr>`; $('c-ver').textContent = '—'; });
  get('../verified/naca0012-cfd.json').then(x => x.json()).then(j => {
    const c = P.cfdRow(j);
    $('cfd').textContent = c ? `OpenFOAM, NACA 0012 at 10°: lift coefficient ${r(c.cl, 3)} vs ${r(c.ref, 3)} from NASA's reference codes (${c.diff >= 0 ? '+' : ''}${r(c.diff, 1)}%), ${c.cells.toLocaleString('en')} cells.` : 'No CFD result found.';
    $('cfd').classList.remove('wait');
  }).catch(e => { $('cfd').textContent = 'Could not load the CFD result.'; });
  get('../verified/examples/scooter-ride-pybamm.csv').then(x => x.text()).then(csv => {
    const s = P.simToReal(F, window.VEDA.Calib, csv);
    $('s2r').textContent = `VEDA predicted ${r(s.predicted, 1)} °C; the ${s.simulated ? 'simulated (PyBaMM) test' : 'measured test'} reached ${r(s.test, 1)} °C. VEDA then fits heat ×${r(s.kHeat, 2)} and cooling ×${r(s.kCool, 2)}. Real prototype data replaces this file next.`;
    $('s2r').classList.remove('wait');
  }).catch(e => { $('s2r').textContent = 'Could not load the example test.'; });

  /* slide 3: the agent, after the first paint */
  $('goal').textContent = '“' + P.GOAL + '”';
  setTimeout(() => {
    let a; try { a = P.agentDemo(F, 1500); } catch (e) { $('steps').innerHTML = `<li class="fail"><b>error</b><span>${esc(e.message)}</span></li>`; return; }
    $('c-tried').textContent = a.tried || '—';
    $('steps').innerHTML = a.steps.map(s => `<li class="${s.status}"><b>${s.step}</b><span>${esc(s.summary)}</span></li>`).join('');
  }, 60);

  /* slide navigation (laptop) */
  const slides = [...document.querySelectorAll('.slide')];
  slides.forEach((s, i) => { const n = document.createElement('span'); n.className = 'no'; n.textContent = `${i + 1} / ${slides.length}`; s.appendChild(n); });
  const cur = () => { const y = scrollY + innerHeight / 3; let k = 0; slides.forEach((s, i) => { if (s.offsetTop <= y) k = i; }); return k; };
  const go = (d) => { const k = Math.max(0, Math.min(slides.length - 1, cur() + d)); slides[k].scrollIntoView({ behavior: 'smooth' }); };
  $('prev').onclick = () => go(-1); $('next').onclick = () => go(1);
  addEventListener('keydown', (e) => { if (e.target.closest('input,textarea')) return; if (['ArrowDown', 'PageDown', 'ArrowRight', ' '].includes(e.key)) { e.preventDefault(); go(1); } else if (['ArrowUp', 'PageUp', 'ArrowLeft'].includes(e.key)) { e.preventDefault(); go(-1); } });
})();
