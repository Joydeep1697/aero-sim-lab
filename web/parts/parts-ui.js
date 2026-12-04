/* VEDA Design: Hardware mode and build pack UI (Phase 4). Browser only.
   Hardware mode lists real, buyable parts for the current design (right panel) and can snap the design to them.
   The build pack window downloads the spec sheet, BOM, wiring diagram, test plan, CAD script and design JSON.
   The page passes callbacks, so this file knows nothing about a particular lab:
   create({ libUrl, lab(), labName(), design(), result(), tests() -> { list, ran }, env(), title(), goal(), metrics(), params(), apply(changes), say(text) }) */
(function (root) {
  'use strict';
  const V = root.VEDA, Parts = V.Parts, BP = V.BuildPack;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const money = (x) => '$' + Math.round(x).toLocaleString('en-US'), rupees = (x) => '₹' + Math.round(x).toLocaleString('en-IN');
  const WORD = { ok: 'fits', warn: 'close', fail: 'no fit' };
  const KEY = 'veda.hw';

  function download(name, text, mime) {
    const blob = text instanceof Uint8Array ? new Blob([text], { type: mime }) : new Blob([text], { type: mime + ';charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  function create(o) {
    const st = { on: false, lib: null, err: null, pick: null, files: null };
    try { st.on = localStorage.getItem(KEY) === '1'; } catch (e) { /* private mode: stays off */ }
    const ready = fetch(o.libUrl).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(j => { st.lib = Parts.index(j); }).catch(e => { st.err = `The parts library could not load (${e.message}). Hardware mode needs it; everything else still works.`; })
      .then(() => render());

    function current() {
      if (!st.lib) return null;
      try { st.pick = Parts.pick(o.lab(), o.design(), o.result(), st.lib); } catch (e) { st.pick = null; st.err = 'Could not match parts: ' + e.message; }
      return st.pick;
    }
    function render() {
      const btn = $('hwBtn'); if (btn) btn.setAttribute('aria-pressed', String(st.on));
      const box = $('hwBox'); if (!box) return;
      box.hidden = !st.on; if (!st.on) return;
      const body = $('hwBody');
      if (st.err && !st.lib) { body.innerHTML = `<p class="note">${esc(st.err)}</p>`; return; }
      if (!st.lib) { body.innerHTML = '<p class="note">Loading the parts library…</p>'; return; }
      const p = current();
      if (!p) { body.innerHTML = `<p class="note">${esc(st.err || 'No parts.')}</p>`; return; }
      const ch = Parts.snapChanges(o.design(), p.snap);
      body.innerHTML = (p.items.length ? `<div class="hwTot"><b>${money(p.totalUsd)}</b><span>${rupees(p.totalInr)} · ${p.items.length} lines · <i class="dot d-${p.verdict}"></i> ${p.verdict === 'ok' ? 'every part fits' : p.verdict === 'warn' ? 'fits with warnings' : 'a part does not fit'}</span></div>` : '') +
        p.items.map(i => `<div class="check hwI"><i class="dot d-${i.fit}"></i><div><b>${esc(i.role)}: ${esc(i.mfr === 'Custom' || i.mfr === '—' ? i.name : i.mfr + ' ' + i.pn)}</b><span>${i.qty ? `${esc(i.qty)} ${esc(i.qty === 1 && i.unit === 'pcs' ? 'pc' : i.unit)} · ${money(i.totalUsd)}` : esc(WORD[i.fit])}${i.spec ? ' · ' + esc(i.spec) : ''}${i.why ? ' · ' + esc(i.why) : ''}</span><span class="hwSrc">${esc(i.conf)}${i.source ? ': ' + esc(i.source) : ''}</span></div></div>`).join('') +
        `<h2>Real-parts checks</h2>` + p.checks.map(c => `<div class="check"><i class="dot d-${c.status}"></i><div><b>${esc(c.name)}</b><span>${esc(c.detail)}</span></div></div>`).join('') +
        `<div class="hwBtns">${Object.keys(ch).length ? `<button class="btn" id="hwSnap" title="Change the design to use exactly these parts">⇄ Use these parts</button>` : ''}<button class="btn heat" id="hwPack">🧰 Build pack</button></div>` +
        `<p class="note">Prices are approximate retail. “datasheet” values come from the maker; “typical” and “estimate” ones vary by seller. Check before buying.</p>`;
      if ($('hwSnap')) $('hwSnap').onclick = () => o.say(snap());
      $('hwPack').onclick = () => o.say(openPack());
    }
    function toggle(on) {
      st.on = on == null ? !st.on : !!on;
      try { localStorage.setItem(KEY, st.on ? '1' : '0'); } catch (e) { /* not saved */ }
      render();
      if (st.on && innerWidth <= 980 && $('hwBox')) $('hwBox').scrollIntoView({ behavior: 'smooth', block: 'start' });
      return st.on ? (st.lib ? summary() : 'Hardware mode on. Loading the parts library…') : 'Hardware mode off: back to concept parts.';
    }
    function summary() {
      const p = current();
      if (!p) return st.err || 'The parts library is still loading.';
      if (!p.items.length) return p.checks.map(c => c.detail).join(' ');
      const bad = p.items.filter(i => i.fit === 'fail');
      return `Real parts for this design: about ${money(p.totalUsd)} (${rupees(p.totalInr)}), ${p.items.length} lines. ` +
        (bad.length ? `Not covered yet: ${bad.map(i => i.role.toLowerCase()).join(', ')}. ` : '') +
        (Object.keys(Parts.snapChanges(o.design(), p.snap)).length ? 'Say “use these parts” to change the design to match them. ' : '') + 'Say “build pack” for the files.';
    }
    function snap() {
      const p = current(); if (!p) return st.err || 'The parts library is still loading.';
      const ch = Parts.snapChanges(o.design(), p.snap);
      if (!Object.keys(ch).length) return 'The design already uses these real parts.';
      o.apply(ch);
      const after = current();
      return `Changed the design to match the real parts (${Object.entries(ch).map(([k, v]) => `${k} ${v}`).join(', ')}). Every result is recalculated with them${after && after.verdict !== 'ok' ? '; some parts still only fit with warnings' : ''}.`;
    }
    function context() {
      const d = o.design(), R = o.result(), t = o.tests();   // { list, ran }: ran = run just now for the pack
      return {
        lab: o.lab(), labName: o.labName(), title: o.title(), goal: o.goal(), d, R, pick: current() || { items: [], checks: [], fx: null, totalUsd: 0, totalInr: 0, verdict: 'warn', real: {} },
        tests: t.list, ranTests: t.ran, env: o.env(), checks: R.checks, metrics: o.metrics(), params: o.params(), date: new Date().toISOString().slice(0, 10),
        fixes: o.fixes ? o.fixes() : null, Forge: o.forge ? o.forge() : null, verified: o.verified ? o.verified() : null,
      };
    }
    function openPack() {
      if (!st.lib) return st.err || 'The parts library is still loading; try again in a moment.';
      const ctx = context(), files = BP.files(ctx); st.files = files;
      const pk = ctx.pick, base = BP.slug(ctx.title);
      $('packTitle').textContent = ctx.title;
      $('packSum').innerHTML = `<p><b>${pk.items.length ? `${money(pk.totalUsd)} · ${rupees(pk.totalInr)}` : 'No real parts matched'}</b> · ${files.length} files · <span class="veda-fidelity">concept estimate</span></p>` +
        (ctx.ranTests ? '<p class="note">Stress tests were run for this pack so their predictions are in the test plan.</p>' : '');
      $('packFiles').innerHTML = files.map((f, i) => `<button class="btn pkf" data-i="${i}"><b>⬇ ${esc(f.label)}</b><span>${esc(f.name)}</span></button>`).join('') +
        `<button class="btn primary pkf" id="packZip"><b>⬇ Everything (.zip)</b><span>${esc(base)}-build-pack.zip</span></button>` +
        `<button class="btn pkf" id="packPrint"><b>🖨 Open the spec sheet to print or save as PDF</b><span>opens in a new tab</span></button>`;
      for (const b of $('packFiles').querySelectorAll('[data-i]')) b.onclick = () => { const f = files[+b.dataset.i]; download(f.name, f.text, f.mime); };
      $('packZip').onclick = () => download(base + '-build-pack.zip', BP.zip(files, new Date()), 'application/zip');
      $('packPrint').onclick = () => {
        const url = URL.createObjectURL(new Blob([files[0].text], { type: 'text/html;charset=utf-8' }));
        const w = window.open(url, '_blank'); if (!w) download(files[0].name, files[0].text, 'text/html'); setTimeout(() => URL.revokeObjectURL(url), 60000);
      };
      const svg = files.find(f => f.mime === 'image/svg+xml');
      $('packSvg').innerHTML = svg ? svg.text : '<p class="note">No wiring diagram for this design.</p>';
      $('pack').hidden = false; $('packClose').focus();
      return `Build pack ready for ${ctx.title}: ${files.map(f => f.label.replace(/ \(.*\)$/, '').replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())).join(', ')}.${pk.items.length ? ` Real parts about ${money(pk.totalUsd)}.` : ''} Everything is a concept estimate until it is tested.`;
    }
    function closePack() { $('pack').hidden = true; }
    if ($('hwBtn')) $('hwBtn').onclick = () => o.say(toggle());
    if ($('packClose')) $('packClose').onclick = closePack;
    if ($('pack')) $('pack').addEventListener('keydown', (e) => { if (e.key === 'Escape') closePack(); });
    render();
    return { st, ready, render, toggle, summary, snap, openPack, closePack, context, current };
  }

  V.PartsUI = { create, download };
})(window);
