/* VEDA sim-to-real (Phase 6): read a measured test, replay it through the battery model, fit correction factors.
   Pure functions, browser and node.

   parseCsv(text)               -> { t[s], T[°C], I[A]?, V[V]?, amb[°C]?, cols, notes[] }
   simulate(R, d, data, f)      -> predicted cell temperature at every measured time, driven by the measured current
   fit(R, d, data)              -> { kHeat, kCool, before, after, ... } correction factors that best match the measurement
   The thermal model is the lab's own lumped cell model (forge-core battery): m cp dT/dt = I_cell^2 R_cell kHeat - h kCool A (T - T_air).
   Measured current is the PACK current unless the column header says "cell". */
(function (root) {
  'use strict';
  const rr = (x, dp = 2) => (x == null || !isFinite(x) ? null : +(+x).toFixed(dp));

  /* ---------------------------------------------------------------- CSV */
  const COLS = [
    // [field, header pattern]; first match wins, so the specific ones come first
    ['amb', /amb|air|room|environment|outside/],
    ['T', /temp|°c|degc|\bt\b|thermo|cell.?t|surface/],
    ['V', /volt|\bv\b|\(v\)|\[v\]|vbat|vpack|vcell/],
    ['I', /curr|amp|\bi\b|\(a\)|\[a\]|ibat|ipack|icell/],
    ['t', /time|^t$|\bsec|\bs\b|\(s\)|\[s\]|\bmin|elapsed|timestamp/],
  ];
  function splitLine(line, sep) {
    const out = []; let cur = '', q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === sep && !q) { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }
  function parseCsv(text) {
    const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
    if (lines.length < 3) throw new Error('The file needs a header row and at least two rows of numbers.');
    const sep = [';', '\t', ','].map(s => [s, lines[0].split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
    const head = splitLine(lines[0], sep).map(h => h.toLowerCase());
    const cols = {}, notes = [];
    head.forEach((h, i) => { for (const [k, rx] of COLS) if (cols[k] == null && rx.test(h)) { cols[k] = i; break; } });
    if (cols.t == null) throw new Error('No time column found. Name it "time_s" (or time_min).');
    if (cols.T == null) throw new Error('No temperature column found. Name it "cell_temp_C".');
    const num = (s) => { if (s == null || s === '') return NaN; const v = sep === ';' ? s.replace(',', '.') : s; return +v; };
    const rows = lines.slice(1).map(l => splitLine(l, sep)).filter(r => isFinite(num(r[cols.t])) && isFinite(num(r[cols.T])));
    if (rows.length < 2) throw new Error('Fewer than two rows have both a time and a temperature.');
    const th = head[cols.t], tScale = /\bms\b|millis/.test(th) ? 0.001 : /min/.test(th) ? 60 : /\bh\b|hour/.test(th) ? 3600 : 1;
    if (tScale !== 1) notes.push(`Time column "${th}" read as ${tScale === 60 ? 'minutes' : tScale === 3600 ? 'hours' : 'milliseconds'}.`);
    const col = (k) => cols[k] == null ? null : rows.map(r => num(r[cols[k]]));
    const t0 = num(rows[0][cols.t]);
    const out = { t: rows.map(r => (num(r[cols.t]) - t0) * tScale), T: col('T'), I: col('I'), V: col('V'), amb: col('amb'), cols: {}, notes, perCell: false };
    for (const k of Object.keys(cols)) out.cols[k] = head[cols[k]];
    if (/fahrenheit|°f|degf/.test(head[cols.T])) { out.T = out.T.map(f => (f - 32) * 5 / 9); notes.push('Temperature read as °F and converted.'); }
    if (out.I && cols.I != null && /cell/.test(head[cols.I])) out.perCell = true;
    if (out.I) { out.I = out.I.map(Math.abs); if (out.I.some(x => !isFinite(x))) { out.I = out.I.map(x => isFinite(x) ? x : 0); notes.push('Blank current cells read as 0 A.'); } }
    for (let i = 1; i < out.t.length; i++) if (!(out.t[i] > out.t[i - 1])) throw new Error(`Time does not increase at row ${i + 2}.`);
    return out;
  }

  /* ---------------------------------------------------------------- replay the test through the model */
  function ambientAt(data, i, fallback) { return data.amb && isFinite(data.amb[i]) ? data.amb[i] : fallback; }
  function simulate(R, d, data, f = {}) {
    const kHeat = (f.kHeat || 1) * R.kHeat, kCool = (f.kCool || 1);
    const h = R.hEff * kCool, mcp = R.cellKg * (root.Forge ? root.Forge.CELL_CP : 1000), A = R.area;
    const amb0 = f.ambient != null ? f.ambient : data.amb ? data.amb[0] : data.T[0];
    const T = [data.T[0]];
    for (let i = 1; i < data.t.length; i++) {
      const dt = data.t[i] - data.t[i - 1], n = Math.max(1, Math.ceil(dt / 5)), h1 = dt / n;
      const I = data.I ? (data.perCell ? data.I[i - 1] : data.I[i - 1] / d.p) : 0;
      const q = I * I * R.cellR * kHeat, amb = ambientAt(data, i - 1, amb0);
      let x = T[i - 1];
      for (let k = 0; k < n; k++) x += h1 * (q - h * A * (x - amb)) / mcp;
      T.push(x);
    }
    return T;
  }
  const rms = (a, b) => Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0) / a.length);

  /* Resistance from the voltage: how much V drops per amp where the current steps. Uses neighbouring samples only,
     so the slow fall of voltage as charge drains does not count as resistance. Returns ohms at the level the data is
     (cell if the current column is per cell, else pack) with the model's value at the same level. */
  function resistance(data, R) {
    if (!data.V || !data.I || data.I.length < 4) return null;
    const I = data.I, V = data.V, mI = I.reduce((a, b) => a + b, 0) / I.length;
    const sd = Math.sqrt(I.reduce((a, x) => a + (x - mI) ** 2, 0) / I.length);
    if (sd < 0.05 * Math.max(mI, 0.1)) return null;   // constant current: resistance cannot be read from the voltage
    let num = 0, den = 0;
    for (let i = 1; i < I.length; i++) { const dI = I[i] - I[i - 1], dV = V[i] - V[i - 1]; if (Math.abs(dI) > 0.2 * sd) { num += -dV * dI; den += dI * dI; } }
    if (!den || num <= 0) return null;
    return { ohm: rr(num / den, 5), level: data.perCell ? 'cell' : 'pack', model: rr(data.perCell ? R.cellR : R.packR, 5) };
  }

  /* ---------------------------------------------------------------- fit */
  function fit(R, d, data) {
    if (!data.I) {
      return { ok: false, reason: 'No current column: without the current the model has no heat to compare. Add "current_A" (pack current).' };
    }
    const err = (kH, kC) => rms(simulate(R, d, data, { kHeat: kH, kCool: kC }), data.T);
    let best = { kH: 1, kC: 1, e: err(1, 1) };
    let span = Math.log(5);                    // search factors from 1/5 to 5, then zoom in
    for (let round = 0; round < 5; round++) {
      const c = best, N = 12;
      for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) {
        const kH = Math.exp(Math.log(c.kH) + span * i / N), kC = Math.exp(Math.log(c.kC) + span * j / N);
        if (kH < 0.2 || kH > 5 || kC < 0.2 || kC > 5) continue;
        const e = err(kH, kC); if (e < best.e) best = { kH, kC, e };
      }
      span /= 4;
    }
    const before = simulate(R, d, data), after = simulate(R, d, data, { kHeat: best.kH, kCool: best.kC });
    const dur = data.t[data.t.length - 1], tau = R.tau;
    const peak = (a) => Math.max(...a), iPk = data.T.indexOf(peak(data.T));
    // with a test much shorter than the time constant, only heat/cooling as a ratio is pinned down
    const weak = dur < 0.8 * tau;
    const res = resistance(data, R);
    return {
      ok: true, kHeat: rr(best.kH, 3), kCool: rr(best.kC, 3), weak,
      rmsBefore: rr(rms(before, data.T)), rmsAfter: rr(best.e),
      measuredPeak: rr(peak(data.T), 1), predictedPeak: rr(peak(before), 1), fittedPeak: rr(peak(after), 1), peakAtS: rr(data.t[iPk], 0),
      durationS: rr(dur, 0), tauS: rr(tau, 0), n: data.t.length, before, after,
      resistance: res,
    };
  }

  /* the sentence VEDA says: prediction first, then what the fit changed */
  function describe(r, o = {}) {
    if (!r.ok) return r.reason;
    const d = r.measuredPeak - r.predictedPeak;
    let s = `VEDA predicted ${r.predictedPeak} °C at the hottest point; ${o.simulated ? 'the simulated test reached' : 'the test measured'} ${r.measuredPeak} °C (${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} °C). `;
    s += `Fitting the model to all ${r.n} readings: heat ×${r.kHeat}, cooling ×${r.kCool}; error ${r.rmsBefore} → ${r.rmsAfter} °C RMS.`;
    if (r.weak) s += ` The test lasted ${Math.round(r.durationS / 60)} min, shorter than the cell's ${Math.round(r.tauS / 60)} min thermal time constant, so heat and cooling are not separated well; a longer test fixes that.`;
    return s;
  }

  const Calib = { parseCsv, simulate, fit, describe, resistance };
  if (typeof module !== 'undefined' && module.exports) module.exports = Calib;
  root.VEDA = root.VEDA || {}; root.VEDA.Calib = Calib;
})(typeof window !== 'undefined' ? window : globalThis);
