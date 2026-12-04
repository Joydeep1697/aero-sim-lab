/* VEDA Design: "Measured data" panel (Phase 6, sim-to-real) for the battery lab.
   Import a CSV from a real test (time, cell temperature, current; voltage and air temperature optional),
   see VEDA's prediction against it on one chart, fit correction factors, and apply them to the model.
   create({ lab(), design(), result(), apply(cal|null), loadPreset(k), say(t), exampleUrl, box, body }) */
(function (root) {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const EXAMPLE = { preset: 'scooter', name: 'Example ride (simulated with PyBaMM, not a measurement)' };

  function create(o) {
    const C = root.VEDA.Calib, $ = (id) => document.getElementById(id);
    const st = { data: null, fit: null, source: null, simulated: false, error: null };

    function run(text, source, simulated) {
      st.error = null;
      try {
        st.data = C.parseCsv(text); st.source = source; st.simulated = !!simulated || /simulated|not a measurement/i.test(text.slice(0, 300));
        st.fit = C.fit(o.result(), o.design(), st.data);
      } catch (e) { st.data = null; st.fit = null; st.error = e.message; }
      render();
      const box = $(o.box); if (box && box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return st.error ? 'Could not read that file: ' + st.error : summary();
    }
    function importFile(file) {
      if (!file) return;
      const rd = new FileReader();
      rd.onload = () => o.say(run(String(rd.result), file.name, false));
      rd.onerror = () => o.say('Could not open that file.');
      rd.readAsText(file);
    }
    async function example() {
      if (o.lab() !== 'battery') return 'The example test is for the battery lab.';
      const d = o.design(), p = o.presets().scooter.d;
      if (['chem', 'format', 'cooling', 's', 'p'].some(k => d[k] !== p[k])) o.loadPreset(EXAMPLE.preset);
      try {
        const r = await fetch(o.exampleUrl, { cache: 'no-cache' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return run(await r.text(), EXAMPLE.name, true);
      } catch (e) { return 'The example file could not be loaded (' + e.message + '). Import your own CSV instead.'; }
    }
    function applyFit() {
      if (!st.fit || !st.fit.ok) return 'Import a test with current and temperature first.';
      // the fit is relative to the model as it stands: on a calibrated pack, the new factors multiply the old ones
      const d = o.design(), old = o.result().cal, r3 = (x) => +x.toFixed(3);
      o.apply({ chem: d.chem, format: d.format, cooling: d.cooling, kHeat: r3(st.fit.kHeat * (old ? old.kHeat : 1)), kCool: r3(st.fit.kCool * (old ? old.kCool : 1)), source: st.source, simulated: st.simulated,
        rms: st.fit.rmsAfter, n: st.fit.n, date: new Date().toISOString().slice(0, 10) });
      st.fit = C.fit(o.result(), o.design(), st.data);   // now the "before" line is the calibrated model
      render();
      return `Applied: heat ×${o.design().cal.kHeat}, cooling ×${o.design().cal.kCool}. Every heat number and stress test in this lab now uses them, for this chemistry, cell format and cooling only.`;
    }
    function clear() { o.apply(null); if (st.data) st.fit = C.fit(o.result(), o.design(), st.data); render(); return 'Calibration removed: back to the plain concept model.'; }

    /* ---------------- chart: measured dots, VEDA before (dashed), after the fit (solid) ---------------- */
    function draw() {
      const cv = $('calCv'); if (!cv || !st.fit || !st.fit.ok) return;
      const dpr = root.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr;
      const g = cv.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
      const t = st.data.t.map(x => x / 60), all = [...st.data.T, ...st.fit.before, ...st.fit.after];
      let lo = Math.floor(Math.min(...all) - 0.5), hi = Math.ceil(Math.max(...all) + 0.5); if (hi - lo < 2) hi = lo + 2;
      const m = { l: 36, r: 8, t: 8, b: 22 }, X = (x) => m.l + (x / (t[t.length - 1] || 1)) * (W - m.l - m.r), Y = (y) => H - m.b - (y - lo) / (hi - lo) * (H - m.t - m.b);
      g.font = '10px Inter, sans-serif'; g.fillStyle = '#8fb3d1'; g.strokeStyle = 'rgba(120,170,220,.18)'; g.lineWidth = 1;
      for (let k = 0; k <= 4; k++) { const y = lo + (hi - lo) * k / 4; g.beginPath(); g.moveTo(m.l, Y(y)); g.lineTo(W - m.r, Y(y)); g.stroke(); g.fillText(y.toFixed(0) + '°', 4, Y(y) + 3); }
      g.fillText('min', W - 24, H - 6); g.fillText('0', m.l, H - 6); g.fillText((t[t.length - 1]).toFixed(0), W - m.r - 30, H - 6);
      const line = (arr, col, dash, w) => { g.beginPath(); g.setLineDash(dash); g.strokeStyle = col; g.lineWidth = w; arr.forEach((y, i) => i ? g.lineTo(X(t[i]), Y(y)) : g.moveTo(X(t[i]), Y(y))); g.stroke(); g.setLineDash([]); };
      line(st.fit.before, '#ffb347', [6, 4], 2);
      line(st.fit.after, '#5ad7ff', [], 2);
      g.fillStyle = '#ffffff'; const step = Math.max(1, Math.floor(t.length / 120));
      for (let i = 0; i < t.length; i += step) { g.beginPath(); g.arc(X(t[i]), Y(st.data.T[i]), 1.8, 0, Math.PI * 2); g.fill(); }
    }

    function render() {
      const box = $(o.box), body = $(o.body); if (!box || !body) return;
      box.hidden = o.lab() !== 'battery'; if (box.hidden) return;
      const R = o.result(), cal = R.cal;
      let h = cal ? `<p class="calOn"><i class="dot d-ok"></i>Calibrated: heat ×${cal.kHeat}, cooling ×${cal.kCool}, from ${esc(cal.source || 'a test')} (${esc(cal.date || '')})${cal.simulated ? '. That test was simulated, not measured' : ''}.</p>`
        : (o.design().cal ? `<p class="note">A calibration is stored, but it was measured on different cells or cooling, so the plain concept model is in use.</p>` : '');
      if (st.error) h += `<p class="calErr">${esc(st.error)}</p>`;
      if (st.fit && st.fit.ok) {
        const f = st.fit, dlt = f.measuredPeak - f.predictedPeak;
        h += `<div class="calHead"><div><span>VEDA${cal ? ' (calibrated)' : ''} predicted</span><b>${f.predictedPeak}<small> °C</small></b></div><div><span>${st.simulated ? 'Simulated test' : 'Measured'}</span><b>${f.measuredPeak}<small> °C</small></b></div><div><span>Difference</span><b>${dlt >= 0 ? '+' : '−'}${Math.abs(dlt).toFixed(1)}<small> °C</small></b></div></div>
          <canvas id="calCv" aria-label="Cell temperature: measured dots, VEDA prediction dashed, after the fit solid"></canvas>
          <div class="calLeg"><span><i style="background:#fff"></i>${st.simulated ? 'simulated test' : 'measured'}</span><span><i style="background:#ffb347"></i>VEDA${cal ? ' (calibrated)' : ''}</span><span><i style="background:#5ad7ff"></i>after the fit</span></div>
          <p class="note">${esc(C.describe(f, { simulated: st.simulated }))}${f.resistance ? ` Resistance from the voltage steps: ${(f.resistance.ohm * 1000).toFixed(1)} mΩ (${f.resistance.level}) vs ${(f.resistance.model * 1000).toFixed(1)} mΩ in the model.` : ''} Source: ${esc(st.source)}.</p>`;
      } else if (st.fit && !st.fit.ok) h += `<p class="calErr">${esc(st.fit.reason)}</p>`;
      else h += `<p class="note">Upload a CSV from a real test: <code>time_s</code>, <code>cell_temp_C</code>, <code>pack_current_A</code>, and if you have them <code>pack_voltage_V</code> and <code>ambient_C</code>. VEDA replays the test through its model, shows prediction against measurement, and fits two correction factors (heat and cooling).</p>`;
      h += `<div class="hwBtns"><label class="btn" for="calFile">📂 Import CSV</label><button class="btn" id="calEx" type="button">Try the example</button>`
        + (st.fit && st.fit.ok && (Math.abs(st.fit.kHeat - 1) > 0.02 || Math.abs(st.fit.kCool - 1) > 0.02) ? `<button class="btn" id="calUse" type="button">Use these factors</button>` : '')
        + (cal ? `<button class="btn" id="calClr" type="button">Remove calibration</button>` : '') + `</div>`
        + `<input type="file" id="calFile" accept=".csv,text/csv,text/plain" hidden>`;
      body.innerHTML = h;
      $('calFile').onchange = (e) => importFile(e.target.files[0]);
      $('calEx').onclick = async () => o.say(await example());
      if ($('calUse')) $('calUse').onclick = () => o.say(applyFit());
      if ($('calClr')) $('calClr').onclick = () => o.say(clear());
      draw();
    }

    function summary() {
      if (st.error) return 'Could not read that file: ' + st.error;
      const cal = o.result().cal;
      if (!st.fit) return cal ? `This pack is calibrated (heat ×${cal.kHeat}, cooling ×${cal.kCool}) from ${cal.source}. Import a new test to check it again.` : 'No test data yet. Import a CSV (time, cell temperature, current) with “Import CSV” under Measured data, or type “try the example”.';
      return C.describe(st.fit, { simulated: st.simulated }) + (st.simulated ? ' (The test data is simulated, not measured.)' : '') + (st.fit.ok ? ' Say “use these factors” to apply them.' : '');
    }

    root.addEventListener && root.addEventListener('resize', () => draw());
    return { render, run, example, applyFit, clear, summary, state: st };
  }

  root.VEDA = root.VEDA || {}; root.VEDA.CalibUI = { create };
})(typeof window !== 'undefined' ? window : globalThis);
