"""Shared helpers for the scripted demo recordings (Playwright + ffmpeg)."""
import subprocess, time
from pathlib import Path

CAPTION_CSS = """
#demo-cap{position:fixed;left:50%;bottom:58px;transform:translateX(-50%);max-width:78%;z-index:2147483647;
 background:rgba(3,10,20,.86);color:#eaf8ff;font:600 21px/1.35 'Segoe UI',Inter,system-ui,sans-serif;padding:10px 20px;
 border-left:4px solid #5ad7ff;border-radius:6px;box-shadow:0 6px 30px rgba(0,0,0,.5);transition:opacity .35s;text-align:left}
#demo-card{position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;
 background:radial-gradient(circle at 50% 40%,#0b2238,#02060c 70%);color:#fff;font-family:'Segoe UI',Inter,system-ui,sans-serif;text-align:center;transition:opacity .6s}
#demo-card h1{font-size:64px;margin:0 0 14px;letter-spacing:.04em;color:#fff;text-shadow:0 0 28px #5ad7ff}
#demo-card p{font-size:26px;margin:6px 0;color:#bfe9ff;max-width:1000px}
#demo-card small{font-size:18px;color:#7aa6c2;margin-top:22px}
"""

def setup(page):
    page.add_style_tag(content=CAPTION_CSS)

def caption(page, text, hold=0):
    page.evaluate("""t => { let c = document.getElementById('demo-cap'); if (!c) { c = document.createElement('div'); c.id = 'demo-cap'; document.body.appendChild(c); }
      c.style.opacity = t ? 1 : 0; if (t) c.textContent = t; }""", text)
    if hold: time.sleep(hold)

def card(page, title, lines=(), small="", hold=4):
    page.evaluate("""([t, ls, s]) => { let c = document.getElementById('demo-card'); if (!c) { c = document.createElement('div'); c.id = 'demo-card'; document.body.appendChild(c); }
      c.innerHTML = `<h1>${t}</h1>` + ls.map(l => `<p>${l}</p>`).join('') + (s ? `<small>${s}</small>` : ''); c.style.opacity = 1; c.style.display = 'flex'; }""", [title, list(lines), small])
    time.sleep(hold)
    page.evaluate("() => { const c = document.getElementById('demo-card'); if (c) { c.style.opacity = 0; setTimeout(() => c.style.display = 'none', 650); } }")
    time.sleep(0.7)

def to_mp4(webm, mp4):
    Path(mp4).parent.mkdir(parents=True, exist_ok=True)
    tmp = str(mp4) + '.part.mp4'
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', str(webm), '-vf', 'fps=30,format=yuv420p,scale=1280:720',
                    '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', '-movflags', '+faststart', '-an', tmp], check=True)
    Path(tmp).replace(mp4)   # replace, not rename: Windows will not rename over an existing file
