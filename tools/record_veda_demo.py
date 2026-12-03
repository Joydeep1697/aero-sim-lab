"""Record the VEDA demo video from the live studio (run in CI: python tools/record_veda_demo.py out.mp4)."""
import sys, time, shutil
from pathlib import Path
from playwright.sync_api import sync_playwright
sys.path.insert(0, str(Path(__file__).parent))
from rec_common import setup, caption, card, to_mp4

URL = 'https://joydeep1697.github.io/aero-sim-lab/studio/'
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else 'veda-demo.mp4')
GOAL = 'Design a 180 seat airliner for 5000 km that can handle monsoon storms and hot and high airports'

def click(pg, sel):
    pg.evaluate("s => document.querySelector(s)?.click()", sel)

def ask(pg, text):
    pg.fill('#q', ''); pg.type('#q', text, delay=28); pg.keyboard.press('Enter')

def drag(pg, dx, steps=40):
    pg.mouse.move(640, 330); pg.mouse.down()
    for i in range(steps): pg.mouse.move(640 + dx * (i + 1) / steps, 330 + 6 * (i + 1) / steps); time.sleep(0.03)
    pg.mouse.up()

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 720}, record_video_dir='rec', record_video_size={'width': 1280, 'height': 720})
    pg = ctx.new_page()
    pg.goto(URL + '?v=demo', wait_until='networkidle'); time.sleep(6); setup(pg)
    card(pg, 'VEDA', ['An autonomous aircraft design agent', 'Give it a goal. It designs, tests and fixes the aircraft by itself.'], 'Create AI Agents Championship · Best Business AI Agent · Joydeep Das', 5)
    caption(pg, 'A complete aircraft design studio in the browser: sizing, aerodynamics, stability, structure, cabin, fuel and landing gear.')
    drag(pg, 260); time.sleep(3)
    caption(pg, 'Every number is computed live with textbook methods (Raymer sizing, vortex-lattice aerodynamics, Breguet range).', 4)
    caption(pg, 'Now VEDA gets a goal in plain English, the way a customer would write it.')
    ask(pg, GOAL); time.sleep(4)
    caption(pg, 'The agent turns the goal into requirements, picks a concept and sizes the wing for the weight...')
    time.sleep(7)
    caption(pg, '...then loops by itself: run every check and weather stress test, fix the most basic failure, keep only fixes that help.')
    time.sleep(10)
    caption(pg, 'Watch the aircraft change as VEDA engineers it: engines, flaps, landing gear, tanks.')
    time.sleep(10)
    caption(pg, 'It finishes with a design that passes, and flags what it could not fix instead of hiding it.')
    time.sleep(6)
    btn = pg.query_selector('#log button:has-text("Open design report")')
    if btn:
        btn.evaluate('e => e.click()'); time.sleep(1.5); caption(pg, 'A design report: requirements, final design, every decision VEDA made, weather results and open items.')
        for _ in range(6): pg.mouse.wheel(0, 260); time.sleep(1.1)
        time.sleep(2); click(pg, '#repClose'); time.sleep(1)
    caption(pg, 'X-ray view: the structure VEDA sized, with spars coloured by skin thickness.')
    click(pg, '#vXray'); time.sleep(5); click(pg, '#vXray'); time.sleep(1)
    caption(pg, 'Pressure on the whole aircraft: thin-airfoil theory plus the vortex-lattice loads.')
    click(pg, '#vCp'); time.sleep(5); click(pg, '#vCp'); time.sleep(1)
    caption(pg, 'CFD Lab: a live 2D flow solver on the graphics card. At 14 degrees the wing stalls and sheds vortices.')
    click(pg, '#cfdOpen'); time.sleep(2)
    pg.evaluate("() => { const a = document.getElementById('cfdA'); a.value = 14; a.dispatchEvent(new Event('input')); document.querySelector('#cfdModes [data-m=\"1\"]').click(); }")
    time.sleep(12)
    caption(pg, 'For full 3D CFD, VEDA exports the aircraft to OpenFOAM. Here: 328,000 cells, lift within 4 % of the studio estimate.')
    click(pg, '#cfdExample'); time.sleep(3); click(pg, '#cfdPause'); click(pg, '#cfdClose'); time.sleep(1); click(pg, '#vHolo'); time.sleep(6); click(pg, '#vHolo'); time.sleep(1)
    caption(pg, 'The same agent handles business jets, fighters and even Mach 6 hypersonic aircraft with combined-cycle engines.')
    click(pg, '#presets [data-k="hypersonic"]'); time.sleep(2); drag(pg, -220); time.sleep(4)
    caption(pg, '')
    card(pg, 'VEDA', ['Weeks of conceptual design, in minutes.', 'For drone and aircraft startups, universities and engineering teams.'], 'joydeep1697.github.io/aero-sim-lab/studio · github.com/Joydeep1697/aero-sim-lab', 6)
    vid = pg.video.path(); ctx.close(); b.close()
    to_mp4(vid, OUT); print('wrote', OUT)
