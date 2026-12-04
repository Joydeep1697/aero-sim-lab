#!/usr/bin/env node
/* Write the VEDA build pack (spec sheet, BOM, wiring, test plan, CAD script, design JSON) for every preset,
   or for one: node tools/export_buildpacks.js <out-dir> [lab/preset] [--hot 50]
   Used by .github/workflows/cad-check.yml to run every CAD script with real CadQuery. */
const fs = require('fs'), path = require('path');
const W = path.join(__dirname, '..', 'web');
const F = require(path.join(W, 'forge', 'forge-core.js')); require(path.join(W, 'forge', 'drone-core.js'));
const Parts = require(path.join(W, 'parts', 'parts-core.js')), BP = require(path.join(W, 'parts', 'buildpack-core.js'));
const ix = Parts.index(JSON.parse(fs.readFileSync(path.join(W, 'parts', 'parts.json'), 'utf8')));

const args = process.argv.slice(2), out = args[0];
if (!out) { console.error('usage: node tools/export_buildpacks.js <out-dir> [lab/preset] [--hot 50]'); process.exit(2); }
const hotAt = args.indexOf('--hot'), env = hotAt > 0 ? { hot: +args[hotAt + 1] } : {};
const only = args[1] && !args[1].startsWith('--') ? args[1] : null;

let n = 0;
for (const lab of ['battery', 'engine', 'vehicle', 'drone']) {
  for (const [k, p] of Object.entries(F.LABS[lab].presets)) {
    if (only && only !== `${lab}/${k}`) continue;
    const d = p.d, R = F.evaluate(lab, d), L = F.LABS[lab];
    const ms = (L.metricsFor ? L.metricsFor(d) : L.metrics) || [];
    const ctx = {
      lab, labName: L.name, title: p.name, d, R, pick: Parts.pick(lab, d, R, ix), tests: F.runTests(lab, d, R, env), env, checks: R.checks,
      metrics: ms.map(([key, label, unit, dp]) => ({ key, label, value: R[key] == null ? null : +(+R[key]).toFixed(dp + 1), text: R[key] == null ? '—' : `${(+R[key]).toFixed(dp)} ${unit}`.trim() })),
      params: L.params.map(q => ({ label: q.label, text: String(d[q.k]) + (q.unit ? ' ' + q.unit : '') })),
      date: new Date().toISOString().slice(0, 10),
    };
    const dir = path.join(out, `${lab}-${k}`); fs.mkdirSync(dir, { recursive: true });
    for (const f of BP.files(ctx)) fs.writeFileSync(path.join(dir, f.name), f.text);
    console.log(`${lab}/${k}: ${ctx.pick.items.length} parts, about $${ctx.pick.totalUsd} (${ctx.pick.verdict})`);
    n++;
  }
}
if (!n) { console.error('no preset matched ' + only); process.exit(1); }
