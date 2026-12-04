/* VEDA Design: client for the VEDA relay (a small server that keeps the reasoning-service key off the page).
   Endpoints: GET /health -> { ok, key }, POST /chat with chat-completions style { messages, tools } -> { choices: [{ message }] }.
   Online reasoning is an upgrade only: callers must fall back to the offline parser when ask() throws.
   Tools may use either shape: { name, description, parameters, run(args) } or { name, description, inputSchema, execute(args) }. */
(function (root) {
  'use strict';
  const VEDA = root.VEDA = root.VEDA || {};
  if (VEDA.Relay) { if (typeof module !== 'undefined' && module.exports) module.exports = VEDA.Relay; return; }

  const DEFAULT_URL = 'https://veda-relay.joydeep-das-1611.workers.dev';
  const FC = () => VEDA.FactCheck || (typeof require !== 'undefined' ? require('./factcheck-core.js') : null);

  /* ?relay=<url> overrides and is remembered; otherwise the saved or default URL. */
  function resolveUrl(loc, storage) {
    let u = null;
    try { u = new URLSearchParams((loc && loc.search) || '').get('relay'); if (u && storage) storage.setItem('veda.relay', u); } catch (e) { }
    try { if (!u && storage) u = storage.getItem('veda.relay'); } catch (e) { }
    return String(u || DEFAULT_URL).replace(/\/+$/, '');
  }

  /* compact: after the first step of a turn the model has already read the full tool descriptions, so later steps send each tool's
     short description (t.short, a string or function, else its first sentence) to stay under the relay's per-minute token limit */
  const shortOf = (t) => {
    const s = typeof t.short === 'function' ? t.short() : t.short;
    if (s) return String(s);
    const d = String(t.description || ''), m = d.match(/^.*?[.!?](?=\s|$)/);
    return (m ? m[0] : d).slice(0, 160);
  };
  const toWire = (tools, compact) => tools.map(t => ({ type: 'function', function: { name: t.name, description: compact ? shortOf(t) : t.description, parameters: t.parameters || t.inputSchema || { type: 'object', properties: {} } } }));
  /* VEDA's replies are shown as plain text and may be spoken, so markdown is turned into plain text:
     bold and italics lose their marks, headings their #, bullets become •, tables become "a, b" lines, code loses its backticks,
     links become "text (url)". Numbered lists stay as they are (they read fine). */
  const tableRow = (line) => line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(c => c.trim()).filter(Boolean).join(', ');
  const clean = (s) => String(s || '')
    .replace(/<\/?think>/g, '')
    .replace(/```[a-z]*\n?([\s\S]*?)```/gi, '$1')
    .replace(/^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(?:\|[ \t]*:?-{3,}:?[ \t]*)*\|?[ \t]*$/gm, '\u0000')   // table separator rows
    .replace(/^[ \t]*\|.*\|[ \t]*$/gm, tableRow)
    .replace(/\u0000\n?/g, '')
    .replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1')
    .replace(/(^|[\s(])\*(\S(?:[^*\n]*?\S)?)\*(?=[\s.,;:!?)]|$)/gm, '$1$2')
    .replace(/^#+\s*/gm, '')
    .replace(/^([ \t]*)[-*+][ \t]+/gm, '$1• ')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g, '$1 ($2)')
    .replace(/^[ \t]*(?:---+|\*\*\*+)[ \t]*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  /* a question (why, how much, what would you change) as opposed to a request to change something: callers give questions only read-only tools */
  const isQuestion = (q) => {
    const t = String(q).toLowerCase().replace(/\b(?:what|how) (?:would|could|should) (?:you|i|we) (?:change|do|improve|fix)\b/g, ' ')
      .replace(/\b(?:do not|don't|dont|without|no need to) (?:change|changing|touch|touching|modify|modifying)\b/g, ' ');
    const asks = /\?\s*$/.test(t) || /^(?:what|why|how|is|are|does|do|can|could|which|when|where|explain|tell me|show me|compare)\b/.test(t.trim());
    const change = /\b(?:change|make|set|switch|use|add|remove|increase|decrease|reduce|raise|lower|fix|improve|optimi[sz]e|design|build|load|apply|put|try|swap|replace|double|halve)\b/.test(t);
    return asks && !change;
  };

  /* Split a model message into visible text and its reasoning (several services put it in different places). */
  function splitMessage(m) {
    let content = (m && m.content) || '', reason = (m && (m.reasoning_content || m.reasoning)) || '';
    const tag = content.match(/<think>([\s\S]*?)<\/think>/);
    if (tag) { reason += tag[1]; content = content.replace(tag[0], ''); }
    return { text: clean(content), reasoning: String(reason).trim(), calls: (m && m.tool_calls) || [] };
  }

  function create(opts) {
    const o = Object.assign({ url: DEFAULT_URL, fetch: root.fetch && root.fetch.bind(root), timeoutMs: 90000, maxRounds: 7, maxTokens: 3000, historyLength: 12 }, opts);
    const history = [];
    let online = false;
    const wait = (ms) => new Promise(r => setTimeout(r, ms));

    async function health() {
      try {
        const r = await o.fetch(o.url + '/health');
        const j = await r.json();
        online = !!(j && j.ok && j.key);
      } catch (e) { online = false; }
      return online;
    }

    async function call(messages, tools, onProgress, compact) {
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const tm = ctl ? setTimeout(() => ctl.abort(), o.timeoutMs) : null;
      try {
        for (let attempt = 0; ; attempt++) {
          const r = await o.fetch(o.url + '/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, tools: toWire(tools, compact), max_tokens: o.maxTokens }), signal: ctl ? ctl.signal : undefined });
          const j = await r.json().catch(() => ({}));
          if (r.ok) return j;
          if (r.status === 429 && attempt < 3) {   // per-minute limit: wait as told, then retry
            const m = String(j.message || '').match(/try again in\s*(?:(\d+)m)?\s*([\d.]+)\s*(ms|s)/i);
            let s = m ? (+(m[1] || 0) * 60 + +m[2] / (m[3] === 'ms' ? 1000 : 1)) : 6;
            s = Math.min(Math.max(s + 0.5, 1), 25);
            if (onProgress) onProgress('busy, retrying in ' + Math.ceil(s) + ' s…');
            await wait(s * 1000); continue;
          }
          const e = new Error(j.message || j.error || ('relay ' + r.status)); e.code = r.status === 429 ? 'rate_limited' : 'relay_error'; throw e;
        }
      } finally { if (tm) clearTimeout(tm); }
    }

    /* One user turn: the model may call tools several times, then answers in text.
       ui: { system, state(), tools[], onProgress(text), onThinking(text), onCheck(report) }. Resolves to the final text.
       Number check (factcheck-core.js): every number in the answer must appear in a tool result, the design state or the
       user's words. If one does not, the model gets one chance to rewrite; anything still untraced is named in the answer. */
    async function ask(q, ui) {
      const tools = ui.tools || [];
      history.push({ role: 'user', content: q });
      while (history.length > o.historyLength) history.shift();
      if (history[0].role !== 'user') history.shift();
      const state0 = ui.state ? ui.state() : {}, evidence = [state0, ...history.filter(m => m.role === 'user').map(m => m.content)];
      const turn = [{ role: 'system', content: ui.system + ' Reply in plain text, no markdown.\n\nCurrent state: ' + JSON.stringify(state0) }, ...history];
      let repaired = false;
      for (let round = 0; round < o.maxRounds; round++) {
        const j = await call(turn, tools, ui.onProgress, round > 0);
        const msg = (j.choices && j.choices[0] && j.choices[0].message) || {};
        const { text, reasoning, calls } = splitMessage(msg);
        if (reasoning && ui.onThinking) ui.onThinking(reasoning);
        if (!calls.length) {
          let final = text || 'Done.';
          const fc = FC();
          if (fc) {
            const rep = fc.check(final, evidence.concat([ui.state ? ui.state() : {}]));
            if (!rep.ok && !repaired && round < o.maxRounds - 1) {   // one self-correction round
              repaired = true;
              if (ui.onProgress) ui.onProgress('checking its numbers…');
              turn.push({ role: 'assistant', content: final }, { role: 'user', content: fc.repairPrompt(rep) });
              continue;
            }
            rep.repaired = repaired;
            if (ui.onCheck) ui.onCheck(rep);
            if (!rep.ok) final += '\n' + fc.note(rep);   // a clean check is reported through onCheck, not in the text
          }
          history.push({ role: 'assistant', content: final }); return final;
        }
        turn.push({ role: 'assistant', content: text || null, tool_calls: calls });
        for (const c of calls) {
          const name = c.function && c.function.name, tool = tools.find(t => t.name === name);
          let out;
          try {
            const raw = c.function.arguments, args = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : {};
            out = tool ? await (tool.run || tool.execute)(args) : { error: 'unknown tool ' + name };
          } catch (e) { out = { error: String(e.message || e) }; }
          evidence.push(out);
          if (ui.onProgress) ui.onProgress('working: ' + String(name || 'tool').replace(/_/g, ' ') + '…');
          turn.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(out === undefined ? null : out).slice(0, 6000) });
        }
      }
      const stop = 'That took too many steps; the changes so far are applied.';
      history.push({ role: 'assistant', content: stop });
      return stop;
    }

    return { health, ask, get online() { return online; }, set online(v) { online = !!v; }, url: o.url, history };
  }

  VEDA.Relay = { DEFAULT_URL, resolveUrl, create, splitMessage, toWire, shortOf, isQuestion };
  if (typeof module !== 'undefined' && module.exports) module.exports = VEDA.Relay;
})(typeof globalThis !== 'undefined' ? globalThis : this);
