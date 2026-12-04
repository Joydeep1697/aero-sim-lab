/* VEDA Design: the lab plugin interface.
   Every lab (battery, engine, vehicle, aircraft, drone, ...) registers one plugin object:
     { id, name, icon, params, presets, calc(d), tests[], objectives, metricsFor(d), draw(ctx, d, R, t, view), tools[] }
   Optional: offline { keywords: [[RegExp, paramKey]], words: { phrase: [paramKey, value] } } for the offline parser,
             href (a lab that lives on another page, e.g. the three.js aircraft studio).
   Pure JS, no DOM: loads in the browser (globalThis.VEDA.Labs) and in node (module.exports). */
(function (root) {
  'use strict';
  const VEDA = root.VEDA = root.VEDA || {};
  if (VEDA.Labs) { if (typeof module !== 'undefined' && module.exports) module.exports = VEDA.Labs; return; }

  const REQUIRED = {
    id: 'string', name: 'string', params: 'array', presets: 'object', calc: 'function', tests: 'array',
    objectives: 'object', metricsFor: 'function', draw: 'function', tools: 'array',
  };
  const kind = (v) => Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;

  /* Returns a list of problems (empty = the plugin meets the interface). */
  function check(p) {
    const bad = [];
    if (!p || typeof p !== 'object') return ['plugin is not an object'];
    for (const [k, t] of Object.entries(REQUIRED)) if (kind(p[k]) !== t) bad.push(`${k} should be ${t}, got ${kind(p[k])}`);
    if (!bad.length) {
      for (const q of p.params) {
        if (!q.k || !q.label) bad.push(`param without k/label: ${JSON.stringify(q).slice(0, 60)}`);
        if (q.type === 'select' && !(Array.isArray(q.options) && q.options.length)) bad.push(`select ${q.k} has no options`);
        if ((q.type || 'range') === 'range' && !(q.min < q.max && q.step > 0)) bad.push(`range ${q.k} needs min < max and step > 0`);
      }
      for (const [k, pr] of Object.entries(p.presets)) if (!pr || !pr.name || typeof pr.d !== 'object') bad.push(`preset ${k} needs name and d`);
      for (const t of p.tests) if (!t.id || !t.name || typeof t.run !== 'function') bad.push(`test ${t.id || '?'} needs id, name, run()`);
      for (const t of p.tools) if (!t.name || !t.description || typeof t.run !== 'function') bad.push(`tool ${t.name || '?'} needs name, description, run()`);
    }
    return bad;
  }

  const registry = new Map();
  function register(p) {
    const bad = check(p);
    if (bad.length) throw new Error(`Lab "${p && p.id}" does not meet the plugin interface: ${bad.join('; ')}`);
    registry.set(p.id, p);
    return p;
  }
  const get = (id) => registry.get(id) || null;
  const list = () => [...registry.values()];

  /* Clamp/convert a raw value (typed or spoken) to what a parameter accepts. Returns undefined if unusable. */
  function coerce(param, v) {
    if (!param) return undefined;
    if (param.type === 'bool') return v === true || v === 'true' || v === 1 || v === 'yes' || v === 'on';
    if (param.type === 'select') {
      const opt = param.options.find(o => String(o[0]) === String(v)) || param.options.find(o => String(o[1]).toLowerCase() === String(v).toLowerCase());
      return opt ? opt[0] : undefined;
    }
    const n = +v; if (!isFinite(n)) return undefined;
    const c = Math.max(param.min, Math.min(param.max, n));
    return +(Math.round(c / param.step) * param.step).toFixed(6);
  }

  /* Apply {key: value} changes to a copy of design d. Returns { d, changed: [keys], ignored: [keys] }. */
  function applyParams(p, d, changes) {
    const out = Object.assign({}, d), changed = [], ignored = [];
    for (const [k, v] of Object.entries(changes || {})) {
      const param = p.params.find(x => x.k === k), val = coerce(param, v);
      if (val === undefined) { ignored.push(k); continue; }
      out[k] = val; changed.push(k);
      // a setting that only exists for one kind of machine switches to that kind ("bore" -> combustion engine)
      if (param.when && out.type !== param.when && out.pt !== param.when && out.config !== param.when) {
        const sw = p.params.find(x => x.type === 'select' && x.options.some(o => o[0] === param.when) && !(x.k in changes));
        if (sw) { out[sw.k] = param.when; changed.push(sw.k); }
      }
    }
    return { d: out, changed, ignored };
  }

  /* calc + overall verdict (worst check). Every result is a concept estimate unless a lab says otherwise. */
  function evaluate(p, d) {
    const R = p.calc(d);
    const checks = R.checks || [];
    R.verdict = checks.some(c => c.status === 'fail') ? 'fail' : checks.some(c => c.status === 'warn') ? 'warn' : 'ok';
    if (!R.fidelity) R.fidelity = 'concept estimate';
    return R;
  }
  const runTests = (p, d, R, env) => p.tests.map(t => Object.assign({ id: t.id, name: t.name, desc: t.desc }, t.run(d, R, env || {})));

  /* Short spec of a lab's parameters, for tool descriptions (so the online model uses the real keys). */
  const paramSpec = (p) => p.params.map(q => q.type === 'select' ? `${q.k} (${q.options.map(o => o[0]).join('|')})`
    : q.type === 'bool' ? `${q.k} (true|false)` : `${q.k} ${q.min}-${q.max}${q.unit ? ' ' + q.unit : ''}`).join(', ');

  VEDA.Labs = { REQUIRED, check, register, get, list, coerce, applyParams, evaluate, runTests, paramSpec };
  if (typeof module !== 'undefined' && module.exports) module.exports = VEDA.Labs;
})(typeof globalThis !== 'undefined' ? globalThis : this);
