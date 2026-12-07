"""Record the 2-minute VEDA demo video (script: docs/demo-script.md).

    python tools/record_veda_demo.py videos/veda-demo.mp4

Films the live site by default. VEDA_URL points it elsewhere (e.g. http://localhost:8765/),
VEDA_CHANNEL=chrome uses the installed Google Chrome instead of Playwright's Chromium.
Numbers in captions are read from the page at recording time, never typed in here.
"""
import os, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright
sys.path.insert(0, str(Path(__file__).parent))
from rec_common import setup, caption, card, to_mp4

BASE = os.environ.get('VEDA_URL', 'https://joydeep1697.github.io/aero-sim-lab/').rstrip('/') + '/'
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else 'veda-demo.mp4')
GOAL = 'Design a battery pack for Dubai delivery scooters: 50 °C summers, 150 km a day, under $800.'
SITE = 'joydeep1697.github.io/aero-sim-lab'


def lab(pg, name):
    """Open a Forge lab; on the live site, wait until the deployed page has the climate picker (a push deploys it)."""
    for attempt in range(40):
        pg.goto(f'{BASE}forge/?demo={int(time.time())}#{name}', wait_until='networkidle')
        if pg.query_selector('#climate option[value="dubai"]'):
            break
        print('waiting for the site to deploy the climate picker...'); time.sleep(15)
    else:
        raise SystemExit('the site has no climate picker')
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
    b = p.chromium.launch(**opts)
    ctx = b.new_context(viewport={'width': 1280, 'height': 720}, record_video_dir='rec', record_video_size={'width': 1280, 'height': 720})
    pg = ctx.new_page()

    # 0:00 title
    lab(pg, 'battery')
    card(pg, 'VEDA DESIGN', ['An AI agent that designs machines for Dubai,', 'stress-tests them and hands over a build pack.'],
         'Create AI Agents Championship · Best Business AI Agent · Joydeep Das', 5)
    # 0:06 the problem
    caption(pg, 'Dubai has about 46,600 delivery bikes, 50 °C summers, sandstorms and Shamal winds. Their batteries have to survive all of it.', 6)
    # 0:12 one sentence in
    caption(pg, 'One sentence in, the way a fleet manager would say it.')
    ask(pg, GOAL); time.sleep(1.5)
    # 0:20 the agent runs; captions follow its timeline
    caption(pg, 'VEDA turns the sentence into targets, then builds and tests thousands of packs, right in the browser.')
    pg.wait_for_function("() => { const s = document.querySelector('#ag_stress'); return s && !/s-run|s-wait/.test(s.className); }", timeout=120000)
    caption(pg, 'The best five face the Dubai stress test: 50 °C, a sandstorm and the Shamal wind. VEDA explains each failure and fixes it.')
    pg.wait_for_function("() => { const s = document.querySelector('#ag_retest'); return s && !/s-run|s-wait/.test(s.className); }", timeout=120000)
    caption(pg, 'It retests, checks the winner in hotter air, and reports what it could not fix instead of hiding it.')
    pg.wait_for_selector('#agEnd', state='visible', timeout=120000); time.sleep(5)
    caption(pg, 'Winner: ' + pg.evaluate("() => (document.querySelector('#ag_report .ags') || {}).textContent || ''").replace('Design: ', ''), 4)
    click(pg, '#agClose'); time.sleep(0.8)

    # 0:52 verified
    preset(pg, 'Scooter pack'); time.sleep(0.8); climate(pg, ''); time.sleep(1)
    show(pg, '#verBox'); time.sleep(0.8)
    caption(pg, 'Concept estimates are checked with real solvers: PyBaMM for cell heat, CalculiX for frames, OpenFOAM for airflow.', 6)
    # 1:04 sim-to-real
    show(pg, '#calBox'); time.sleep(0.6); click(pg, '#calEx'); time.sleep(2.5); show(pg, '#calBox')
    caption(pg, 'Sim-to-real: VEDA compares its prediction with a test and corrects its own model. This example test is simulated; prototype data replaces it.', 6)
    s2r = last_log(pg)
    if s2r:
        caption(pg, s2r[:180], 5)
    # 1:16 build pack
    preset(pg, 'Dubai delivery pack'); time.sleep(0.8)
    click(pg, '#btnPack'); time.sleep(1.5)
    caption(pg, 'A build pack: spec sheet, real parts with prices, wiring, test plan, assembly guide and CAD, plus a standards pre-check and a design FMEA.')
    for _ in range(4):
        pg.mouse.move(640, 400); pg.mouse.wheel(0, 300); time.sleep(1.2)
    time.sleep(1.5); click(pg, '#packClose'); time.sleep(0.5)
    ask(pg, 'standards'); time.sleep(1.2); show(pg, '#stdBox'); time.sleep(0.6)
    caption(pg, 'Industry language: UN 38.3, AIS-156, IEC 60529, MIL-STD-810H. A pre-check, never a certificate: what is likely, at risk or missing.', 5)
    # 1:30 uncertainty bands, in the Dubai climate (the "could go either way" line is read from the page)
    climate(pg, 'dubai'); time.sleep(1.2); show(pg, '#uncBox'); time.sleep(0.8)
    unsure = pg.evaluate("() => { const b = document.querySelector('#uncBody .check b'); return b ? b.textContent : ''; }")
    caption(pg, 'How sure is VEDA? Every key number gets a 90% band from hundreds of runs.' + (f' {unsure}, so measure it on the prototype.' if unsure else ''), 6)

    # 1:36 vehicle and fleet
    lab(pg, 'vehicle'); preset(pg, 'Dubai delivery scooter'); time.sleep(0.8); climate(pg, 'dubai'); time.sleep(1)
    caption(pg, last_log(pg)[:180], 4)
    show(pg, '#fleetBox'); time.sleep(0.8)
    caption(pg, 'The same pack in a delivery scooter. Into a Shamal wind its range drops sharply; the fleet panel shows the energy bill.', 6)
    # 1:48 drone
    lab(pg, 'drone'); preset(pg, 'Dubai delivery octo'); time.sleep(1); climate(pg, 'dubai'); time.sleep(1)
    caption(pg, 'Drones too: thinner hot air, Shamal gusts, a motor failing. A failing check stays red until it is fixed.', 6)
    caption(pg, '')
    # 1:56 close
    card(pg, 'VEDA DESIGN', ['Any climate, offline, on a phone, free to use.', 'Batteries, motors, vehicles, drones and aircraft.'], SITE + ' · github.com/Joydeep1697/aero-sim-lab', 6)

    vid = pg.video.path(); ctx.close(); b.close()
    to_mp4(vid, OUT); print('wrote', OUT)
