#!/usr/bin/env node
/* Write the design JSON (with its verification cases) for the designs the verify workflow checks.
     node tools/export_designs.js [out-dir]          default: verify/designs
   Each entry is lab/preset[@hot]; "@50" runs the mission at 50 °C, as VEDA does for a Dubai mission.
   The site shows a verified result only for the exact design and climate in that result's key. */
const fs = require('fs'), path = require('path');
const BP = require('../web/parts/buildpack-core.js');
const { buildCtx } = require('./export_buildpacks.js');

const LIST = [
  'battery/scooter', 'battery/scooter@50', 'battery/model3', 'battery/blade', 'battery/bus',
  'vehicle/evsedan', 'vehicle/hatch', 'vehicle/truck',
  'drone/camera', 'drone/dubai',
  'battery/dubai@50',
];

const out = process.argv[2] || path.join(__dirname, '..', 'verify', 'designs');
fs.mkdirSync(out, { recursive: true });
for (const item of LIST) {
  const [lp, hot] = item.split('@'), [lab, k] = lp.split('/');
  const ctx = buildCtx(lab, k, hot ? { hot: +hot } : {});
  const j = BP.designJson(ctx);
  const name = `${lab}-${k}${hot ? '-' + hot + 'c' : ''}.json`;
  fs.writeFileSync(path.join(out, name), JSON.stringify(j, null, 1) + '\n');
  console.log(`${name}: ${j.verification.key}, ${j.verification.cases.length} cases (${j.verification.cases.map(c => c.solver).join(', ') || 'none'})`);
}
