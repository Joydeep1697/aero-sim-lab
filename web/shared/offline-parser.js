/* VEDA Design: offline command parser. Works with no connection at all.
   A parser is an ordered list of rules; the first rule that returns a reply wins.
   matchParams() is the shared piece: it turns typed text into parameter changes using a lab's
   offline vocabulary (plugin.offline.keywords / words) and its params. Pure JS, no DOM. */
(function (root) {
  'use strict';
  const VEDA = root.VEDA = root.VEDA || {};
  if (VEDA.Offline) { if (typeof module !== 'undefined' && module.exports) module.exports = VEDA.Offline; return; }

  const NUM = /(-?\d+(?:\.\d+)?)/;
  const LAB_ALIASES = {
    drone: /drone|multi-?rotor|quad-?copter|hexa-?copter|octo-?copter|\bhexa\b|\bocto\b|quad-?plane|\bvtol\b|\bfpv\b|air taxi|\bufo\b|saucer|flying dis[ck]/,   // first: "VTOL drone with a wing" is a drone, not an aircraft
    aircraft: /aircraft|aeroplane|airplane|\bplanes?\b|airliner|widebody|narrowbody|\baero\b|\bjet\b(?! ?engine)|\bwings?\b|wing ?span|fuselage|hypersonic|scram ?jet|ram ?jet|airfoil|\bcfd\b/,
    battery: /battery|\bpack\b|\bcells?\b/,
    engine: /\bengine|\bmotor\b|cylinder|piston/,
    vehicle: /vehicle|\bcar\b|bike|motorcycle|scooter|truck|chassis|sedan|suv|hatch|pickup|supercar|hypercar/,
  };

  /* Which lab does this text talk about? Returns a lab id or null. */
  function labFor(text, ids) {
    const s = String(text).toLowerCase();
    for (const id of ids || Object.keys(LAB_ALIASES)) if (LAB_ALIASES[id] && LAB_ALIASES[id].test(s)) return id;
    return null;
  }

  /* "open the battery lab", "go to aircraft" -> lab id, else null. */
  function openCommand(text, ids) {
    const s = String(text).toLowerCase().trim();
    if (!/^(please\s+)?(open|go to|switch to|show( me)?|take me to)\b/.test(s)) return null;
    return labFor(s, ids);
  }

  /* Ground-machine words that never belong to the aircraft studio ("4 engines" and "engine type" do, so plain "engine" is not here). */
  const GROUND = /battery|\bpack\b|\bcells?\b|scooter|\bcars?\b|e-?bike|motor ?bike|motorcycle|truck|sedan|\bsuv\b|hatch|pickup|vehicle|chassis|\bmotor\b|piston|cylinders?\b|\bbore\b|diesel|petrol|crumple|wheelbase/;

  /* No tabs: VEDA decides which lab a message is for.
     labs: plugins on this page, in priority order; current: the lab on screen.
     1) "open/show X"  2) the current lab understands it  3) a lab the text names  4) a lab whose vocabulary matches  5) stay. */
  function pickLab(text, current, labs) {
    const s = String(text).toLowerCase(), ids = labs.map(p => p.id);
    const opened = openCommand(s, ids); if (opened) return opened;
    const cur = labs.find(p => p.id === current);
    if (cur && Object.keys(matchParams(cur, s).changes).length) return current;
    const named = labFor(s, ids); if (named) return named;
    for (const p of labs) if (p.id !== current && Object.keys(matchParams(p, s).changes).length) return p.id;
    return current;
  }

  /* Text -> { changes: {key: value}, matched: [phrase] } for one lab. Selections by word, one number per message. */
  function matchParams(plugin, text) {
    const s = String(text).toLowerCase(), changes = {}, matched = [];
    const has = (k) => plugin.params.some(p => p.k === k);
    const voc = plugin.offline || {};
    // longest phrases first so "twin turbo" beats "turbo"
    for (const [w, [k, v]] of Object.entries(voc.words || {}).sort((a, b) => b[0].length - a[0].length)) {
      if (!has(k) || k in changes) continue;
      if (s.includes(w)) { changes[k] = v; matched.push(w); }
    }
    // numbers that belong to a matched name ("21700") are not values
    let rest = s; for (const w of matched) rest = rest.split(w).join(' '.repeat(w.length));
    for (const [re, k] of voc.keywords || []) {
      if (!has(k)) continue;
      const m = re.exec(rest); if (!m) continue;
      const v = nearestNumber(rest, m.index, m.index + m[0].length); if (v == null) continue;
      const p = plugin.params.find(x => x.k === k);
      changes[k] = Math.max(p.min, Math.min(p.max, v)); matched.push(k);
      break;
    }
    return { changes, matched };
  }
  /* The number closest to the keyword span [a, b), e.g. "20 in series" or "bore to 90". */
  function nearestNumber(s, a, b) {
    const re = new RegExp(NUM.source, 'g'); let best = null, bd = Infinity, m;
    while ((m = re.exec(s))) { const st = m.index, en = st + m[0].length, dist = en <= a ? a - en : st >= b ? st - b : 0; if (dist < bd) { bd = dist; best = +m[1]; } }
    return best;
  }

  function create() {
    const rules = [];
    return {
      add(rule) { rules.push(typeof rule === 'function' ? { id: 'rule' + rules.length, run: rule } : rule); return this; },
      rules,
      /* Returns the first reply, or null if nothing understood the text. */
      parse(q, ctx) {
        const s = String(q).toLowerCase().trim();
        for (const r of rules) {
          let out = null;
          try { out = r.run(s, q, ctx); } catch (e) { if (root.console) console.error('offline rule ' + r.id, e); }
          if (out) return out;
        }
        return null;
      },
    };
  }

  VEDA.Offline = { create, matchParams, labFor, openCommand, pickLab, LAB_ALIASES, GROUND };
  if (typeof module !== 'undefined' && module.exports) module.exports = VEDA.Offline;
})(typeof globalThis !== 'undefined' ? globalThis : this);
