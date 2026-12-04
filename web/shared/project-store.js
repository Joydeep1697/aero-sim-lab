/* VEDA Design: one JSON design project that holds every lab's design.
   - create / fromJSON / toJSON: plain data, versioned by `schema`.
   - load / save: localStorage (or any {getItem,setItem}) wrapped in try/catch, so private mode or a full disk never breaks a lab.
   - links: pure functions that pass parts between labs (vehicle <- battery + motor; drone/aircraft <- battery + motor).
   Pure JS, no DOM: browser (globalThis.VEDA.Project) and node (module.exports). */
(function (root) {
  'use strict';
  const VEDA = root.VEDA = root.VEDA || {};
  if (VEDA.Project) { if (typeof module !== 'undefined' && module.exports) module.exports = VEDA.Project; return; }

  const SCHEMA = 'veda.project/1';
  const KEY = 'veda.project';
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const now = () => new Date().toISOString();

  function create(name) {
    const t = now();
    return { schema: SCHEMA, name: name || 'Untitled project', created: t, updated: t, active: null, labs: {} };
  }

  /* Accepts a parsed object or a JSON string. Throws a plain-language error if it is not a VEDA project. */
  function fromJSON(x) {
    let o = x;
    if (typeof x === 'string') { try { o = JSON.parse(x); } catch (e) { throw new Error('That file is not valid JSON.'); } }
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('That file is not a VEDA project.');
    if (o.schema !== SCHEMA) throw new Error(o.schema ? `Unknown project version "${o.schema}".` : 'That file is not a VEDA project (no schema field).');
    const p = create(typeof o.name === 'string' ? o.name : undefined);
    p.created = o.created || p.created; p.updated = o.updated || p.updated;
    p.active = typeof o.active === 'string' ? o.active : null;
    for (const [id, e] of Object.entries(o.labs || {})) {
      if (e && typeof e === 'object' && e.d && typeof e.d === 'object' && !Array.isArray(e.d)) p.labs[id] = { d: clone(e.d), preset: typeof e.preset === 'string' ? e.preset : null, saved: e.saved || p.updated };
    }
    return p;
  }
  const toJSON = (p) => JSON.stringify(p, null, 2);

  function getDesign(p, lab) { const e = p && p.labs[lab]; return e ? clone(e.d) : null; }
  function getPreset(p, lab) { const e = p && p.labs[lab]; return e ? e.preset : null; }
  function setDesign(p, lab, d, preset) {
    p.labs[lab] = { d: clone(d), preset: preset || null, saved: now() };
    p.updated = p.labs[lab].saved;
    return p;
  }

  /* ---- storage (try/catch everywhere: storage may be missing, blocked or full) ---- */
  const defaultStorage = () => { try { return root.localStorage || null; } catch (e) { return null; } };
  function load(storage) {
    const s = storage === undefined ? defaultStorage() : storage;
    try {
      const raw = s && s.getItem(KEY);
      if (raw) return fromJSON(raw);
    } catch (e) { /* corrupt or blocked: start fresh below */ }
    return migrateLegacy(s) || create();
  }
  function save(p, storage) {
    const s = storage === undefined ? defaultStorage() : storage;
    try { if (!s) return false; s.setItem(KEY, JSON.stringify(p)); return true; } catch (e) { return false; }
  }
  /* Read-modify-write, so two open pages (studio + Forge) never wipe each other's labs. Returns the saved project. */
  function update(fn, storage) {
    const p = load(storage);
    fn(p);
    save(p, storage);
    return p;
  }
  const saveLab = (lab, d, preset, storage) => update(p => { setDesign(p, lab, d, preset); p.active = lab; }, storage);

  /* Older builds stored Forge designs under forge.d.<lab>. Bring them into a project once. */
  function migrateLegacy(s) {
    try {
      if (!s) return null;
      let p = null;
      for (const lab of ['battery', 'engine', 'vehicle']) {
        const raw = s.getItem('forge.d.' + lab); if (!raw) continue;
        const d = JSON.parse(raw); if (!d || typeof d !== 'object') continue;
        p = p || create(); setDesign(p, lab, d, null);
      }
      const lab = s.getItem('forge.lab'); if (p && lab) { try { p.active = JSON.parse(lab); } catch (e) { } }
      return p;
    } catch (e) { return null; }
  }

  /* ---- cross-lab links (pure: results in, design changes out) ---- */
  /* Vehicle <- battery + engine/motor. B and E are evaluated results of the battery and engine labs. */
  function powertrainForVehicle(B, E, engineDesign) {
    const ev = engineDesign.type === 'motor';
    if (ev) {
      const motorKw = Math.round(Math.min(E.peakKw, B.peakKw));
      return {
        changes: { pt: 'ev', kwh: +B.kwh.toFixed(1), packWhkg: Math.round(B.whkg), motorKw },
        limitedBy: B.peakKw < E.peakKw ? 'battery' : 'motor', ev: true,
      };
    }
    return { changes: { pt: 'ice', engKw: Math.round(E.peakKw) }, limitedBy: 'engine', ev: false };
  }
  /* Drone / electric aircraft <- battery + motor. Only passes parts across; flight physics lives in each lab's core. */
  function electricPowerUnit(B, E, engineDesign) {
    if (!B || !E) return null;
    const motor = engineDesign && engineDesign.type === 'motor';
    return {
      ok: !!motor,
      note: motor ? '' : 'The Engine Lab holds a combustion engine. Switch it to an electric motor for electric flight.',
      packKwh: B.kwh, packKg: B.packKg, packWhkg: B.whkg, packV: B.vnom, packPeakKw: B.peakKw,
      motorPeakKw: motor ? E.peakKw : 0, motorContKw: motor ? E.contKw : 0, motorKg: motor ? E.mass : 0,
      usableKw: motor ? Math.min(B.peakKw, E.peakKw) : 0,
    };
  }

  VEDA.Project = { SCHEMA, KEY, create, fromJSON, toJSON, getDesign, getPreset, setDesign, load, save, update, saveLab, migrateLegacy, links: { powertrainForVehicle, electricPowerUnit } };
  if (typeof module !== 'undefined' && module.exports) module.exports = VEDA.Project;
})(typeof globalThis !== 'undefined' ? globalThis : this);
