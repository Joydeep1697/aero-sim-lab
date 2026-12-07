# VEDA Design: 2-minute demo script

The video is recorded by `tools/record_veda_demo.py` (GitHub workflow `demo-video.yml`, or locally, see the end).
It films the live site and adds the captions below. Every number on screen comes from the site at recording time,
so a caption never claims a number the app does not show.

Category: **Best Business AI Agent**, Create AI Agents Championship (Dubai Chamber of Digital Economy).
The submission needs the prototype (the live site), a pitch deck (`web/pitch/`, PDF in `docs/pitch/veda-pitch.pdf`) and this demo video.

| Time | Screen | Caption (what the viewer reads) |
|---|---|---|
| 0:00 | Title card | VEDA Design. An AI agent that designs machines for Dubai, tests them and hands over a build pack. |
| 0:06 | Battery Lab, empty design | Dubai has about 46,600 delivery bikes, 50 °C summers, sandstorms and Shamal winds. Their batteries have to survive all of it. |
| 0:12 | Goal typed into the VEDA console | One sentence in, the way a fleet manager would say it. |
| 0:20 | Agent timeline: Plan, Explore | VEDA turns the sentence into targets, then builds and tests thousands of packs in the browser. |
| 0:32 | Stress, Diagnose, Fix | The best five face the Dubai stress test: 50 °C, a sandstorm and the Shamal wind. VEDA explains each failure and fixes it. |
| 0:44 | Retest, Verify, Report | It retests, checks the winner in hotter air, and reports what it could not fix instead of hiding it. |
| 0:52 | Scooter pack, standard conditions, High-fidelity panel | Concept estimates are checked with real solvers: PyBaMM for cell heat, CalculiX for frames, OpenFOAM for airflow. |
| 1:04 | Measured data panel, example test | Sim-to-real: VEDA compares its prediction with a test and corrects its own model. (The example test is simulated; the prototype's data replaces it.) |
| 1:16 | Build pack window | A build pack: spec sheet, real parts with prices, wiring, test plan, assembly guide and CAD, plus a standards pre-check and a design FMEA. |
| 1:24 | Standards pre-check panel | Industry language: UN 38.3, AIS-156, IEC 60529, MIL-STD-810H. A pre-check, never a certificate: what is likely, at risk or missing. |
| 1:30 | Battery Lab, Dubai delivery pack in the Dubai climate, "How sure is VEDA?" panel | How sure is VEDA? Every key number gets a 90% band from hundreds of runs. (Plus the test that could go either way, read from the page, e.g. cold start.) |
| 1:36 | Vehicle Lab, Dubai delivery scooter, climate picker on Dubai, fleet panel | The same parts become a delivery scooter. Into a Shamal wind its range drops sharply; the fleet panel shows the energy bill. |
| 1:48 | Drone Lab, Dubai delivery octo, climate picker on Dubai | Drones too: thinner hot air, gusts, and one motor failing. |
| 1:56 | Closing card | Any climate, offline, on a phone, free to use. joydeep1697.github.io/aero-sim-lab |

## Rules the recording follows

- No AI provider names on screen. The assistant is only "VEDA".
- Every result says *concept estimate* or *verified*; the captions say the example test is simulated.
- Safety: the build pack carries the high-voltage and fire warning.
- Standards: the pre-check never says "certified"; only an accredited lab certifies.
- The climate picker has 24 places; the video uses Dubai because the championship is in Dubai.

## Record it

On GitHub: Actions, "Record VEDA demo video", Run workflow. A push that changes the recorder also runs it; it waits for the site to deploy first. It commits `videos/veda-demo.mp4`.

Locally (needs Python, `pip install playwright`, Google Chrome and ffmpeg):

```powershell
$env:VEDA_URL = 'http://localhost:8765/'; $env:VEDA_CHANNEL = 'chrome'; python tools/record_veda_demo.py videos/veda-demo.mp4
```
