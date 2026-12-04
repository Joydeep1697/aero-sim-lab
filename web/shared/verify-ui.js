/* VEDA Design: "High-fidelity check" panel (Phase 5).
   Shows, for the current design, each solver check with the concept estimate and, when the verify workflow has run
   on this exact design and climate, the verified number beside it. Nothing is ever shown as verified unless a
   result file for this design's key exists in web/verified/.
   create({ base, lab(), design(), result(), env(), box, body, badge }) -> { render(), summary(), ready } */
(function (root) {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const SOLVER = { pybamm: 'PyBaMM', calculix: 'CalculiX', openfoam: 'OpenFOAM' };
  const STATUS = { ok: 'verified', warn: 'verified, with a caveat', skipped: 'not run yet', unsupported: 'no model yet', error: 'solver error' };
  const sign = (v) => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v);
  const diffText = (x) => x.diffPct != null ? sign(x.diffPct) + '%' : x.diff != null && x.unit === '°C' ? sign(+x.diff.toFixed(1)) + ' °C' : '';
  const num = (v, u) => v == null ? '—' : `${(+v).toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) < 10 ? 2 : 1 })}${u ? ' ' + u : ''}`;

  function create(o) {
    const V = root.VEDA && root.VEDA.Verify, $ = (id) => document.getElementById(id);
    let index = null; const cache = {}, got = {};
    const ready = fetch(o.base + 'index.json' + (o.stamp || ''), { cache: 'no-cache' }).then(r => r.ok ? r.json() : null)
      .then(j => { index = j && Array.isArray(j.designs) ? j : { designs: [] }; render(); }).catch(() => { index = { designs: [] }; render(); });

    function current() {
      const lab = o.lab(), d = o.design(), R = o.result(), env = o.env() || {};
      const cases = V ? V.cases(lab, d, R, env) : [];
      const key = V ? V.key(lab, d, env) : null;
      const listed = index && index.designs.find(x => x.key === key);
      return { lab, key, cases, listed, env };
    }
    function load(key) {
      if (!cache[key]) cache[key] = fetch(o.base + key + '.json' + (o.stamp || ''), { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null).then(j => (got[key] = j, j));
      return cache[key];
    }

    function rowHtml(c, v) {
      const st = v ? v.status : 'skipped', good = st === 'ok' || st === 'warn';
      const cmp = V.compare(c, good ? v : null);
      const lines = cmp.filter(x => x.concept != null || x.verified != null).map(x => `<tr><td>${esc(x.label)}</td><td class="num">${num(x.concept, x.unit)}</td><td class="num">${good ? num(x.verified, x.unit) : '—'}</td><td class="num">${good ? diffText(x) : ''}</td></tr>`).join('');
      const dot = good ? (st === 'ok' ? 'ok' : 'warn') : st === 'error' ? 'fail' : 'idle';
      return `<div class="verC"><div class="verH"><i class="dot d-${dot}"></i><b>${esc(c.title)}</b><span class="verS">${SOLVER[c.solver] || c.solver} · ${STATUS[st] || st}</span></div>
        <table class="verT"><tr><th></th><th>Concept</th><th>Verified</th><th></th></tr>${lines}</table>
        ${v && v.note ? `<p class="note">${esc(v.note)}</p>` : ''}</div>`;
    }

    function render() {
      const box = $(o.box), body = $(o.body); if (!box || !body) return;
      const cur = current();
      if (!V || !cur.cases.length) { box.hidden = true; setBadge(0); return; }
      box.hidden = false;
      if (!index) { body.innerHTML = '<p class="note">Loading verified results…</p>'; return; }
      if (!cur.listed) {
        setBadge(0);
        body.innerHTML = `<p class="note">Not verified yet. The concept numbers below are what the solvers would check. To verify: open the build pack, save the design JSON into <code>verify/designs/</code> and run the “Verify designs” workflow on GitHub.</p>`
          + cur.cases.map(c => rowHtml(c, null)).join('');
        return;
      }
      body.innerHTML = '<p class="note">Loading verified results…</p>';
      load(cur.key).then(j => {
        if (current().key !== cur.key) return;   // the design changed while loading
        const by = {}; ((j && j.cases) || []).forEach(c => { by[c.id] = c; });
        const n = cur.cases.filter(c => by[c.id] && (by[c.id].status === 'ok' || by[c.id].status === 'warn')).length;
        setBadge(n, cur.cases.length);
        const val = j && j.validation && j.validation.calculix;
        body.innerHTML = `<p class="note">Solver results for exactly this design${cur.env.hot ? ` at ${cur.env.hot} °C` : ''}, run ${esc(j ? j.ran : '')}${j && j.solvers ? ' with ' + esc(Object.values(j.solvers).join(', ')) : ''}. Change any setting and they no longer apply.</p>`
          + cur.cases.map(c => rowHtml(c, by[c.id])).join('')
          + (val ? `<p class="note">CalculiX self-check (textbook cantilever): ${esc(val.status === 'ok' ? 'passed' : 'FAILED')}.</p>` : '');
      });
    }

    function setBadge(n, of) {
      const b = $(o.badge); if (!b) return;
      const base = o.baseLabel ? o.baseLabel() : 'concept estimate';
      b.textContent = n ? `${base} · ${n} of ${of} checks verified` : base;
      b.classList.toggle('verified', false);   // the headline numbers stay concept estimates; only the listed checks are verified
      b.classList.toggle('partly', !!n);
    }

    /* plain-text answer for VEDA (offline parser and the verification tool) */
    async function summary() {
      await ready;
      const cur = current();
      if (!cur.cases.length) return 'There is no high-fidelity check for this kind of design yet. Everything shown is a concept estimate.';
      if (!cur.listed) return `Not verified yet: everything here is a concept estimate. The solvers would check ${cur.cases.map(c => c.title.toLowerCase()).join('; ')}. Save the design JSON from the build pack into verify/designs/ and run the “Verify designs” workflow.`;
      const j = await load(cur.key), by = {}; ((j && j.cases) || []).forEach(c => { by[c.id] = c; });
      return cur.cases.map(c => {
        const v = by[c.id];
        if (!v || !(v.status === 'ok' || v.status === 'warn')) return `${c.title}: ${STATUS[v ? v.status : 'skipped'] || 'not run'}.`;
        return `${c.title}: ` + V.compare(c, v).filter(x => x.verified != null && x.concept != null).map(x => `${x.label.toLowerCase()} ${num(x.verified, x.unit)} verified vs ${num(x.concept, x.unit)} concept (${diffText(x)})`).join(', ') + ` [${SOLVER[c.solver]}].`;
      }).join(' ');
    }

    /* the verified result file for the current design, if it has loaded (null otherwise): used by the build pack's DFMEA and credibility */
    function verifiedNow() { const k = current().key; return (k && got[k]) || null; }
    return { render, summary, ready, verifiedNow };
  }

  root.VEDA = root.VEDA || {}; root.VEDA.VerifyUI = { create };
})(typeof window !== 'undefined' ? window : globalThis);
