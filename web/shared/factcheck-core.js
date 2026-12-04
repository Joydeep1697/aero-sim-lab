/* VEDA number check: every number in an online reply must come from VEDA's own results.
   check(reply, evidence) finds the numbers in the reply and looks for each one in the evidence (tool results, design state,
   the user's own words). A number passes if it matches an evidence number after rounding, within 1%, or after a unit change that
   fits the unit written after it (×100 for %, ×1000 for W/kW, ×3.6 for m/s and km/h, ×60 for minutes). Counts up to 12, years and the
   numbers inside standard names (UN 38.3, IP67, 21700 cells) are not checked. Pure; runs in node and the browser. */
(function (root) {
  'use strict';
  // names whose digits are not measurements: standards, cell formats, IP codes, model and part numbers
  const NAMES = [
    /\b(?:UN|ECE|UNECE)\s?R?\s?\d+(?:\.\d+)?/gi, /\bAIS[-\s]?\d+/gi, /\b(?:IEC|ISO|IS|UL|EN|GB|SAE|ASTM|ANSI|DO|BS|DIN)\s?[A-Z]?\d+(?:[-.:]\d+)*/gi,
    /\b[A-Z]{2,}-STD-\d+\w*/gi, /\bIPX?\d{1,2}\b/gi, /\b(?:18650|21700|26650|32700|4680|46800)\b/g, /\b[A-Z]{1,5}\d*[-]?\d+[A-Z]+\w*/g,
    /\bR-?number\b/gi, /\bv?\d+\.\d+\.\d+\b/g, /\bClass\s[A-Z]\b/g, /\b[A-Z]\d{2,}\b/g,
    /\b(?:method|clause|annex|part|section|table|step|figure|phase|level|amendment|rev(?:ision)?)\s?\d+(?:\.\d+)*[A-Z]?\b/gi,
  ];
  const NUM = /[-−]?\d{1,3}(?:,\d{3})+(?:\.\d+)?|[-−]?\d+(?:\.\d+)?/g;
  /* unit changes allowed only when the unit after the number fits */
  const FACTORS = [[/^\s?%/, [100, 0.01]], [/^\s?(?:k?Wh?|M?W|mAh|Ah|kg|g|t\b|km|m\b|mm|kN|N\b|MPa|kPa|Pa)/, [1000, 0.001]],
    [/^\s?(?:km\/h|m\/s|kph)/, [3.6, 1 / 3.6]], [/^\s?(?:min|minutes?|h\b|hours?|s\b|sec|seconds?)/, [60, 1 / 60]]];

  function numbersIn(text, strip) {
    let s = String(text == null ? '' : text);
    if (strip) for (const re of NAMES) s = s.replace(re, ' ');
    const out = []; let m;
    NUM.lastIndex = 0;
    while ((m = NUM.exec(s))) {
      const raw = m[0], v = parseFloat(raw.replace(/,/g, '').replace('−', '-'));
      if (!isFinite(v)) continue;
      const dp = (raw.split('.')[1] || '').length;
      out.push({ raw, v, dp, at: m.index, after: s.slice(m.index + raw.length, m.index + raw.length + 8) });
    }
    return out;
  }
  /* every number anywhere in the evidence (objects walked recursively; numbers inside strings too) */
  function evidenceNumbers(items) {
    const set = [];
    const walk = (x, depth) => {
      if (x == null || depth > 12) return;
      if (typeof x === 'number') { if (isFinite(x)) set.push(x); return; }
      if (typeof x === 'string') { for (const n of numbersIn(x, false)) set.push(n.v); return; }
      if (Array.isArray(x)) { for (const y of x) walk(y, depth + 1); return; }
      if (typeof x === 'object') for (const k of Object.keys(x)) walk(x[k], depth + 1);
    };
    for (const it of items || []) walk(it, 0);
    return set;
  }
  const close = (x, e, dp) => {
    const half = 0.5 * Math.pow(10, -dp) + 1e-9;
    return Math.abs(x - e) <= half || Math.abs(x - Math.abs(e)) <= half || (e !== 0 && Math.abs(x / e - 1) <= 0.01);
  };
  function matches(n, ev) {
    const x = n.v;
    const fs = [1]; for (const [re, list] of FACTORS) if (re.test(n.after || '')) fs.push(...list);
    for (const e of ev) for (const f of fs) if (close(x, e * f, n.dp)) return true;
    return false;
  }
  /* a small whole number is a count ("3 tests") unless a unit follows it ("1 kW" is a measurement and is checked) */
  const UNIT = /^\s?(?:%|°|k?Wh?\b|M?W\b|V\b|A\b|mAh|Ah|kg|g\b|t\b|km|m\b|mm|kN|N\b|M?k?Pa|C\b|s\b|sec|min|h\b|hours?|kph)/;
  const exempt = (n) => (Number.isInteger(n.v) && Math.abs(n.v) <= 12 && n.dp === 0 && !UNIT.test(n.after || '')) || (n.dp === 0 && n.v >= 1900 && n.v <= 2100);

  /* reply: the model's text; evidence: array of anything (tool outputs, state, user messages). */
  function check(reply, evidence) {
    const ev = evidenceNumbers(evidence), nums = numbersIn(reply, true).filter(n => !exempt(n));
    const unknown = [], seen = new Set();
    for (const n of nums) if (!matches(n, ev) && !seen.has(n.raw)) { seen.add(n.raw); unknown.push(n.raw); }
    return { ok: !unknown.length, checked: nums.length, unknown };
  }
  const repairPrompt = (r) => `Number check failed: ${r.unknown.join(', ')} ${r.unknown.length === 1 ? 'is' : 'are'} not in any tool result or the design state. Rewrite your answer using only numbers from tool results or the state (call a tool if you need a number). Do not explain the check. Plain text, short.`;
  const note = (r) => r.ok ? (r.checked ? `Checked: ${r.checked} number${r.checked === 1 ? '' : 's'}, all from VEDA's results.` : '')
    : `Unverified: ${r.unknown.join(', ')} could not be traced to VEDA's results; treat ${r.unknown.length === 1 ? 'it' : 'them'} as unchecked.`;

  const FactCheck = { check, numbersIn, evidenceNumbers, repairPrompt, note };
  if (typeof module !== 'undefined' && module.exports) module.exports = FactCheck;
  root.VEDA = root.VEDA || {}; root.VEDA.FactCheck = FactCheck;
})(typeof globalThis !== 'undefined' ? globalThis : this);
