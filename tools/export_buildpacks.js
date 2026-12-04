#!/usr/bin/env node
/* Write the VEDA build pack (spec sheet, BOM, wiring, test plan, CAD script, design JSON) for every preset,
   or for one: node tools/export_buildpacks.js <out-dir> [lab/preset] [--hot 50]
   Used by .github/workflows/cad-check.yml to run every CAD script with real CadQuery.
   tools/export_designs.js reuses buildCtx() to write only the design JSON for the Phase 5 solvers. */
const fs = require('fs'), path = require('path');
const W = path.join(__dirname, '..', 'web');
const F = require(path.join(W, 'forge', 'forge-core.js')); require(path.join(W, 'forge', 'drone-core.js')); require(path.join(W, 'forge', 'agent-core.js'));
const Verify = require(path.join(W, 'shared', 'verify-core.js'));
const Parts = require(path.join(W, 'parts', 'parts-core.js')), BP = require(path.join(W, 'parts', 'buildpack-core.js'));
const ix = Parts.index(JSON.parse(fs.readFileSync(path.join(W, 'parts', 'parts.json'), 'utf8')));
const LABS = ['battery', 'engine', 'vehicle', 'drone'];

/* the solver results for exactly this design, if the verify workflow has run on it */
function verifiedFile(lab, d, env) {
  try { const f = path.join(W, 'verified', Verify.key(lab, d, env) + '.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; } catch (e) { return null; }
}

/* the same context the site's build-pack button builds, for preset k of lab */
function buildCtx(lab, k, env = {}) {
  const L = F.LABS[lab], p = L.presets[k];
  if (!p) throw new Error(`no preset ${lab}/${k}`);
  const d = p.d, R = F.evaluate(lab, d);
  const ms = (L.metricsFor ? L.metricsFor(d) : L.metrics) || [];
  return {
    lab, labName: L.name, title: p.name, d, R, pick: Parts.pick(lab, d, R, ix), tests: F.runTests(lab, d, R, env), env, checks: R.checks,
    metrics: ms.map(([key, label, unit, dp]) => ({ key, label, value: R[key] == null ? null : +(+R[key]).toFixed(dp + 1), text: R[key] == null ? '—' : `${(+R[key]).toFixed(dp)} ${unit}`.trim() })),
    params: L.params.map(q => ({ label: q.label, text: String(d[q.k]) + (q.unit ? ' ' + q.unit : '') })),
    date: new Date().toISOString().slice(0, 10),
    fixes: F.Agent.FIXES[lab], Forge: F, verified: verifiedFile(lab, d, env),
  };
}

function main() {
  const args = process.argv.slice(2), out = args[0];
  if (!out) { console.error('usage: node tools/export_buildpacks.js <out-dir> [lab/preset] [--hot 50]'); process.exit(2); }
  const hotAt = args.indexOf('--hot'), env = hotAt > 0 ? { hot: +args[hotAt + 1] } : {};
  const only = args[1] && !args[1].startsWith('--') ? args[1] : null;
  let n = 0;
  for (const lab of LABS) {
    for (const k of Object.keys(F.LABS[lab].presets)) {
      if (only && only !== `${lab}/${k}`) continue;
      const ctx = buildCtx(lab, k, env);
      const dir = path.join(out, `${lab}-${k}`); fs.mkdirSync(dir, { recursive: true });
      for (const f of BP.files(ctx)) fs.writeFileSync(path.join(dir, f.name), f.text);
      console.log(`${lab}/${k}: ${ctx.pick.items.length} parts, about $${ctx.pick.totalUsd} (${ctx.pick.verdict})`);
      n++;
    }
  }
  if (!n) { console.error('no preset matched ' + only); process.exit(1); }
}

module.exports = { buildCtx, LABS };
if (require.main === module) main();
