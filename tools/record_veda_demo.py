"""Record the 2-minute VEDA demo video (script: docs/demo-script.md): VEDA designs a UFO-style disc VTOL by itself.

    python tools/record_veda_demo.py videos/veda-demo.mp4
    VEDA_VOICE=1 adds a spoken voice-over (Windows voices or espeak-ng; see tools/rec_common.py)

Films the live site by default. VEDA_URL points it elsewhere (e.g. http://localhost:8765/),
VEDA_CHANNEL=chrome uses the installed Google Chrome instead of Playwright's Chromium.
Numbers in captions are read from the page at recording time, never typed in here.
"""
import os, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright
sys.path.insert(0, str(Path(__file__).parent))
from rec_common import setup, caption, card, to_mp4, start_clock

BASE = os.environ.get('VEDA_URL', 'https://joydeep1697.github.io/aero-sim-lab/').rstrip('/') + '/'
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else 'veda-demo.mp4')
GOAL = 'Design a UFO-style flying saucer that carries 2 kg across Dubai in 50 °C summers, with the longest flight time, under $6000.'
SITE = 'joydeep1697.github.io/aero-sim-lab'


def lab(pg, name):
    """Open a Forge lab; on the live site, wait until the deployed page has the climate picker (a push deploys it)."""
    for attempt in range(40):
        pg.goto(f'{BASE}forge/?demo={int(time.time())}#{name}', wait_until='networkidle')
        if pg.query_selector('#climate option[value="dubai"]') and pg.evaluate("() => !!(window.Forge && window.Forge.LABS.drone && window.Forge.LABS.drone.presets.ufo)"):
            break
        print('waiting for the site to deploy the disc VTOL...'); time.sleep(15)
    else:
        raise SystemExit('the site has no disc VTOL yet')
    pg.wait_for_selector('#boot', state='hidden', timeout=20000) if pg.query_selector('#boot') else None
    time.sleep(1.5); setup(pg)


def click(pg, sel):
    pg.evaluate("s => document.querySelector(s)?.click()", sel)


def climate(pg, key):
    """Pick a place in the climate picker: its stress tests run at once (heat, cold, altitude, sand, wind, flooding)."""
    pg.evaluate("k => { const s = document.querySelector('#climate'); s.value = k; s.dispatchEvent(new Event('change')); }", key)


def preset(pg, name):
    pg.evaluate("n => [...document.querySelectorAll('#presets .chip')].find(b => b.textContent.trim() === n)?.click()", name)


def show(pg, sel):
    pg.evaluate("s => document.querySelector(s)?.scrollIntoView({block: 'start', behavior: 'smooth'})", sel)


def last_log(pg):
    return pg.evaluate("() => { const p = [...document.querySelectorAll('#log p')].pop(); return p ? p.innerText.replace(/^VEDA\\s*/, '') : ''; }")


def ask(pg, text):
    pg.click('#q'); pg.fill('#q', ''); pg.type('#q', text, delay=26); click(pg, '#send')


with sync_playwright() as p:
    opts = dict(args=['--autoplay-policy=no-user-gesture-required'])
    if os.environ.get('VEDA_CHANNEL'):
        opts['channel'] = os.environ['VEDA_CHANNEL']
    if os.environ.get('VEDA_CHROMIUM'):
        opts['executable_path'] = os.environ['VEDA_CHROMIUM']
    b = p.chromium.launch(**opts)
    ctx = b.new_context(viewport={'width': 1280, 'height': 720}, record_video_dir='rec', record_video_size={'width': 1280, 'height': 720})
    pg = ctx.new_page(); start_clock()
    page_text = lambda js: pg.evaluate(js) or ''

    # 0:00 title
    lab(pg, 'drone')
    card(pg, 'VEDA DESIGN', ['An AI agent that designs machines for Dubai,', 'stress-tests them and hands over a build pack.'],
         'Create AI Agents Championship · Best Business AI Agent · Joydeep Das', 5,
         say='VEDA Design. An AI agent that designs machines, stress-tests them, and hands over a build pack.')
    # 0:07 the ask
    caption(pg, 'One sentence in. Today, something bold: a UFO-style flying saucer for Dubai, 50 °C summers, 2 kg of cargo.')
    ask(pg, GOAL); time.sleep(1.5)
    # 0:15 the agent runs; captions follow its timeline
    caption(pg, 'VEDA turns the sentence into targets, then builds and tests thousands of disc designs, right in the browser.')
    pg.wait_for_function("() => { const s = document.querySelector('#ag_stress'); return s && !/s-run|s-wait/.test(s.className); }", timeout=180000)
    caption(pg, 'The best five face the Dubai stress test: 50 °C heat, a sandstorm, the Shamal wind. VEDA explains each failure in plain words and fixes it.')
    pg.wait_for_function("() => { const s = document.querySelector('#ag_retest'); return s && !/s-run|s-wait/.test(s.className); }", timeout=180000)
    pg.wait_for_selector('#agEnd', state='visible', timeout=180000)
    pg.wait_for_function("() => { const e = document.querySelector('#ag_report .ags'); return e && !/waiting|running/i.test(e.textContent); }", timeout=60000); time.sleep(1)
    winner = page_text("() => (document.querySelector('#ag_report .ags') || {}).textContent || ''").replace('Design: ', '')
    caption(pg, 'Winner: ' + winner[:150], 3, say='It retests every fix and picks a winner.')
    click(pg, '#agClose'); time.sleep(0.8)

    # 0:52 the saucer itself, in the Dubai climate
    climate(pg, 'dubai'); time.sleep(1.5)
    caption(pg, 'Real physics, not science fiction: eight ducted fans inside a composite disc. The ducts add about 20% thrust for the same power.')
    wind = pg.evaluate("() => { const t = [...document.querySelectorAll('#tests .check b')].map(b => b.textContent).find(x => /headwind/i.test(x)); return t || ''; }")
    if wind:
        caption(pg, 'Honest about limits. ' + wind[:150] + '.', 3,
                say='And it is honest about limits. A disc swallows the oncoming air, so in a Shamal wind it is a slow craft. VEDA says so.')
    caption(pg, 'A flat disc is also hard to keep stable. VEDA flags it and asks for a tethered flight test first. The physics decides what passes.')
    # 1:15 uncertainty bands
    show(pg, '#uncBox'); time.sleep(0.8)
    unsure = pg.evaluate("() => { const b = document.querySelector('#uncBody .check b'); return b ? b.textContent : ''; }")
    caption(pg, 'How sure is VEDA? Every key number gets a 90% band from hundreds of runs.' + (f' {unsure}, so measure it on the prototype.' if unsure else ''))
    # 1:23 build pack
    click(pg, '#btnPack'); time.sleep(1.5)
    caption(pg, 'Then a build pack: real motors and batteries with prices, the ducts and disc shell, wiring, a test plan and a CAD script.', 3)
    for _ in range(3):
        pg.mouse.move(640, 400); pg.mouse.wheel(0, 300); time.sleep(1.0)
    click(pg, '#packClose'); time.sleep(0.5)

    # 1:36 verified + the rest of the platform
    lab(pg, 'battery'); preset(pg, 'Dubai delivery pack'); time.sleep(0.8); climate(pg, ''); time.sleep(1)
    show(pg, '#verBox'); time.sleep(0.8)
    caption(pg, 'Concept numbers are checked with real solvers: PyBaMM for cell heat, CalculiX for frames, OpenFOAM for airflow.')
    climate(pg, 'dubai'); time.sleep(1)
    caption(pg, 'The same agent designs battery packs, motors, delivery scooters and aircraft. Offline, on a phone, free.')
    caption(pg, '')
    # 1:55 close
    card(pg, 'VEDA DESIGN', ['Any machine, any climate. Honest numbers.', 'Try it free, no sign-in.'], SITE + ' · github.com/Joydeep1697/aero-sim-lab', 5,
         say='VEDA Design. Try it free. The link is on screen.')

    vid = pg.video.path(); ctx.close(); b.close()
    to_mp4(vid, OUT); print('wrote', OUT)
