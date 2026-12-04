/* VEDA Design: shared shell used by every lab page.
   - No tabs: VEDA picks the lab from what you type. nowLabel() shows what it is working on;
     handoff() carries a message to the page that hosts another lab.
   - console(): the VEDA console. Typing always works; speaking replies and the mic are optional extras.
   - projectMenu(): project name, export, import and new project, backed by VEDA.Project.
   Browser only (uses the DOM). */
(function (root) {
  'use strict';
  const VEDA = root.VEDA = root.VEDA || {};
  if (VEDA.Shell) return;
  const doc = root.document;

  /* Every lab on the platform, in tab order. page = which HTML page hosts it (relative to web/). */
  const NAV = [
    { id: 'aircraft', name: 'Aircraft', icon: '✈', page: 'studio/index.html' },
    { id: 'battery', name: 'Battery', icon: '▮', page: 'forge/index.html' },
    { id: 'engine', name: 'Engine', icon: '⚙', page: 'forge/index.html' },
    { id: 'vehicle', name: 'Vehicle', icon: '◢', page: 'forge/index.html' },
    { id: 'drone', name: 'Drone', icon: '✣', page: 'forge/index.html' },
  ];
  const hrefFor = (id) => { const n = NAV.find(x => x.id === id); return n ? '../' + n.page + '#' + id : null; };
  const el = (tag, attrs, text) => { const e = doc.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v); if (text != null) e.textContent = text; return e; };

  /* No tabs: a small label says what VEDA is designing right now. Returns { set(id) }. */
  function nowLabel(target, active) {
    target.classList.add('veda-now'); target.setAttribute('aria-live', 'polite');
    const set = (id) => { const n = NAV.find(x => x.id === id); target.textContent = n ? `${n.icon} ${n.name}` : ''; target.title = n ? `VEDA is working on: ${n.name}. Type to change anything; VEDA moves to the right part by itself.` : ''; };
    set(active);
    return { set };
  }

  /* Go to a lab: on this page via onSelect, otherwise load the page that hosts it. */
  function go(id, page, onSelect) {
    const n = NAV.find(x => x.id === id); if (!n) return false;
    if (n.page === page) { if (onSelect) onSelect(id); } else root.location.href = hrefFor(id);
    return true;
  }
  /* Carry a typed message to the page that hosts another lab, so the user never retypes it.
     Kept in sessionStorage (this tab only), never in the URL. */
  const PENDING = 'veda.pending';
  function handoff(id, q) {
    try { root.sessionStorage.setItem(PENDING, JSON.stringify({ q, lab: id, t: Date.now() })); } catch (e) { }
    root.location.href = hrefFor(id);
  }
  /* The message handed over from another page, if it is fresh and meant for a lab on this page; removed once read
     (so a message can never bounce between pages). */
  function takePending(page) {
    try {
      const raw = root.sessionStorage.getItem(PENDING); if (!raw) return null;
      root.sessionStorage.removeItem(PENDING);
      const o = JSON.parse(raw), n = o && NAV.find(x => x.id === o.lab);
      return o && o.q && n && n.page === page && Date.now() - o.t < 60000 ? o : null;
    } catch (e) { return null; }
  }
  const hasPending = () => { try { return !!root.sessionStorage.getItem(PENDING); } catch (e) { return false; } };
  /* Lab named in the URL hash (#battery), if any. */
  const hashLab = () => { const h = (root.location.hash || '').slice(1); return NAV.some(n => n.id === h) ? h : null; };

  /* opts: { log, input, sendBtn | form, mic, speakBtn, status, orb, cls: { me, veda }, speakLabels: [off, on], speak(text), stopSpeaking(), onSend(q) }
     onSend may return a string (VEDA's reply) or nothing (it replied itself). */
  function vedaConsole(opts) {
    const o = Object.assign({ cls: { me: 'me', veda: 'jv' }, speakLabels: ['🔈', '🔊'] }, opts);
    const log = o.log; let speakOn = false, busyCount = 0;
    const canSpeak = !!(o.speak || ('speechSynthesis' in root));
    const speakNow = (text) => {
      if (!speakOn) return;
      try {
        if (o.speak) return o.speak(text.slice(0, 1900));
        root.speechSynthesis.cancel(); root.speechSynthesis.speak(Object.assign(new root.SpeechSynthesisUtterance(text.slice(0, 600)), { rate: 1.05 }));
      } catch (e) { }
    };
    const scroll = () => { log.scrollTop = 1e9; };
    function say(text, who) {
      const p = el('p', { class: who === 'me' ? o.cls.me : o.cls.veda }, text); log.appendChild(p); scroll();
      if (who !== 'me') speakNow(text);
      return p;
    }
    /* A reply line that can be updated in place (thinking…, working…), then finished with done(text). */
    function pending(text) {
      const p = el('p', { class: o.cls.veda }, text || 'thinking…'); log.appendChild(p); scroll();
      return { el: p, update(t) { p.textContent = t; scroll(); }, done(t) { p.textContent = t; scroll(); speakNow(t); }, remove() { p.remove(); },
        // a small line under the reply that is shown, not spoken (e.g. the number check)
        mark(t) { if (!t) return; const s = el('small', { class: 'veda-check' }, t); p.appendChild(s); scroll(); } };
    }
    function thinking(text) {
      if (!text || !text.trim()) return;
      const d = el('details', { class: 'think' }), s = el('summary', null, 'VEDA reasoning (' + text.trim().split(/\s+/).length + ' words)'), b = el('div', null, text.trim());
      d.append(s, b); log.appendChild(d); scroll();
    }
    const status = (t) => { if (o.status) o.status.textContent = t; };
    const busy = (on) => { busyCount = Math.max(0, busyCount + (on ? 1 : -1)); if (o.orb) o.orb.classList.toggle('busy', busyCount > 0); };

    async function send() {
      const q = o.input.value.trim(); if (!q) return; o.input.value = ''; say(q, 'me');
      busy(true);
      try { const r = await o.onSend(q); if (typeof r === 'string' && r) say(r); }
      catch (e) { say('Something went wrong with that one: ' + (e && e.message || e)); if (root.console) console.error(e); }
      finally { busy(false); }
    }
    if (o.form) o.form.addEventListener('submit', (e) => { e.preventDefault(); send(); });
    if (o.sendBtn) o.sendBtn.addEventListener('click', send);
    if (o.input.tagName === 'TEXTAREA') o.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });

    if (o.speakBtn) {
      if (!canSpeak) o.speakBtn.hidden = true;
      const paint = () => { o.speakBtn.setAttribute('aria-pressed', String(speakOn)); o.speakBtn.textContent = o.speakLabels[speakOn ? 1 : 0]; };
      o.speakBtn.addEventListener('click', () => { speakOn = !speakOn; if (!speakOn) { try { o.stopSpeaking ? o.stopSpeaking() : root.speechSynthesis.cancel(); } catch (e) { } } paint(); });
      paint();
    }
    const SR = root.SpeechRecognition || root.webkitSpeechRecognition;
    if (o.mic) {
      if (!SR) o.mic.hidden = true;
      else o.mic.addEventListener('click', () => { try { const r = new SR(); r.lang = 'en-IN'; r.onresult = (e) => { o.input.value = e.results[0][0].transcript; send(); }; r.start(); } catch (e) { } });
    }
    return { say, pending, thinking, status, busy, send, get speakOn() { return speakOn; } };
  }

  /* Project menu. opts: { el (a container in the header), getProject(), onRename(name), onImport(project), onNew(), say(text) } */
  function projectMenu(opts) {
    const P = VEDA.Project, wrap = opts.el; wrap.classList.add('veda-proj');
    const btn = el('button', { type: 'button', class: 'veda-projBtn', 'aria-expanded': 'false', 'aria-haspopup': 'true', title: 'Project: save, export, import' }, '▤ Project');
    const panel = el('div', { class: 'veda-projPanel', hidden: '' });
    const name = el('input', { type: 'text', 'aria-label': 'Project name', maxlength: '80' });
    const info = el('p', { class: 'veda-projInfo' });
    const bExp = el('button', { type: 'button' }, 'Export JSON'), bImp = el('button', { type: 'button' }, 'Import JSON'), bNew = el('button', { type: 'button' }, 'New project');
    const file = el('input', { type: 'file', accept: '.json,application/json', hidden: '' });
    const row = el('div', { class: 'veda-projRow' }); row.append(bExp, bImp, bNew);
    panel.append(el('label', null, 'Project name'), name, info, row, file);
    wrap.append(btn, panel);
    const refresh = () => {
      const p = opts.getProject(); name.value = p.name;
      const labs = Object.keys(p.labs);
      info.textContent = (labs.length ? 'Holds: ' + labs.join(', ') + '. ' : 'Empty. ') + 'Saved automatically in this browser.';
    };
    const toggle = (open) => { panel.hidden = !open; btn.setAttribute('aria-expanded', String(open)); if (open) refresh(); };
    btn.onclick = () => toggle(panel.hidden);
    doc.addEventListener('click', (e) => { if (!wrap.contains(e.target)) toggle(false); });
    name.addEventListener('change', () => opts.onRename && opts.onRename(name.value.trim() || 'Untitled project'));
    bExp.onclick = () => {
      const p = opts.getProject(), blob = new Blob([P.toJSON(p)], { type: 'application/json' });
      const a = el('a', { href: URL.createObjectURL(blob), download: (p.name || 'veda-project').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '.veda.json' });
      doc.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      if (opts.say) opts.say('Exported the project as a JSON file.');
    };
    bImp.onclick = () => file.click();
    file.onchange = () => {
      const f = file.files && file.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => { try { const p = P.fromJSON(String(rd.result)); opts.onImport(p); toggle(false); } catch (e) { if (opts.say) opts.say('Could not import: ' + e.message); } file.value = ''; };
      rd.readAsText(f);
    };
    bNew.onclick = () => { if (root.confirm('Start a new empty project? Export first if you want to keep this one.')) { opts.onNew(); toggle(false); } };
    return { refresh };
  }

  VEDA.Shell = { NAV, hrefFor, nowLabel, go, handoff, takePending, hasPending, hashLab, console: vedaConsole, projectMenu };
})(typeof globalThis !== 'undefined' ? globalThis : this);
