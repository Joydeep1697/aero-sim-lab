"""Shared helpers for the scripted demo recordings (Playwright + ffmpeg), with an optional spoken voice-over.

Voice-over: set VEDA_VOICE=1 (or a voice name, e.g. VEDA_VOICE="Microsoft Hazel Desktop"). Every caption is then also
spoken, the recording holds each caption at least as long as its speech, and to_mp4 mixes the speech into the MP4.
Windows uses the built-in System.Speech voices (no internet, no account); Linux uses espeak-ng if it is installed.
Without VEDA_VOICE the video is silent, as before.
"""
import os, subprocess, sys, tempfile, time, wave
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

VOICE = os.environ.get('VEDA_VOICE', '').strip()
_T0 = [None]
CUES = []          # (seconds from the start of the video, wav path)
_TMP = Path(tempfile.mkdtemp(prefix='veda-voice-'))


def start_clock():
    """Call right after the recorded page is created: the video's time zero."""
    _T0[0] = time.time()


def _say_to_wav(text, wav):
    """Speak text into a wav file. Returns True if a voice was available."""
    if sys.platform.startswith('win'):
        name = '' if VOICE in ('1', 'yes', 'true') else VOICE.replace("'", "''")
        ps = ("Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
              + (f"try {{ $s.SelectVoice('{name}') }} catch {{}}; " if name else
                 "$v = $s.GetInstalledVoices() | % { $_.VoiceInfo.Name } | ? { $_ -match 'Hazel|Zira|David' } | Select-Object -First 1; if ($v) { $s.SelectVoice($v) }; ")
              + "$s.Rate = 1; $s.SetOutputToWaveFile($env:VEDA_WAV); $s.Speak($env:VEDA_TEXT); $s.Dispose()")
        env = dict(os.environ, VEDA_WAV=str(wav), VEDA_TEXT=text)
        r = subprocess.run(['powershell', '-NoProfile', '-Command', ps], env=env, capture_output=True)
        return r.returncode == 0 and Path(wav).exists()
    try:
        subprocess.run(['espeak-ng', '-v', 'en-gb', '-s', '165', '-w', str(wav), text], check=True, capture_output=True)
        return True
    except (OSError, subprocess.CalledProcessError):
        return False


def _seconds(wav):
    with wave.open(str(wav)) as w:
        return w.getnframes() / float(w.getframerate())


def speak(text):
    """Synthesise text now; return (wav, seconds) or (None, 0). The cue is placed by mark()."""
    if not (VOICE and text and _T0[0]):
        return None, 0.0
    wav = _TMP / f'cue{len(CUES):03d}.wav'
    return (wav, _seconds(wav)) if _say_to_wav(text, wav) else (None, 0.0)


def mark(wav):
    if wav:
        CUES.append((time.time() - _T0[0], str(wav)))


def setup(page):
    page.add_style_tag(content=CAPTION_CSS)


def caption(page, text, hold=0, say=None):
    """Show a caption (and speak it, or `say` instead, when the voice-over is on); hold it at least as long as the speech."""
    wav, secs = speak(say if say is not None else text)
    page.evaluate("""t => { let c = document.getElementById('demo-cap'); if (!c) { c = document.createElement('div'); c.id = 'demo-cap'; document.body.appendChild(c); }
      c.style.opacity = t ? 1 : 0; if (t) c.textContent = t; }""", text)
    mark(wav)
    wait = max(hold, secs + 0.4 if wav else 0)
    if wait:
        time.sleep(wait)


def card(page, title, lines=(), small="", hold=4, say=None):
    wav, secs = speak(say) if say else (None, 0.0)
    page.evaluate("""([t, ls, s]) => { let c = document.getElementById('demo-card'); if (!c) { c = document.createElement('div'); c.id = 'demo-card'; document.body.appendChild(c); }
      c.innerHTML = `<h1>${t}</h1>` + ls.map(l => `<p>${l}</p>`).join('') + (s ? `<small>${s}</small>` : ''); c.style.opacity = 1; c.style.display = 'flex'; }""", [title, list(lines), small])
    mark(wav)
    time.sleep(max(hold, secs + 0.5 if wav else 0))
    page.evaluate("() => { const c = document.getElementById('demo-card'); if (c) { c.style.opacity = 0; setTimeout(() => c.style.display = 'none', 650); } }")
    time.sleep(0.7)


def to_mp4(webm, mp4):
    Path(mp4).parent.mkdir(parents=True, exist_ok=True)
    tmp = str(mp4) + '.part.mp4'
    cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-i', str(webm)]
    vf = ['-vf', 'fps=30,format=yuv420p,scale=1280:720', '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', '-movflags', '+faststart']
    if CUES:
        for _, wav in CUES:
            cmd += ['-i', wav]
        parts = [f'[{i + 1}:a]aresample=48000,adelay={int(t * 1000)}:all=1[a{i}]' for i, (t, _) in enumerate(CUES)]
        mix = ''.join(f'[a{i}]' for i in range(len(CUES))) + f'amix=inputs={len(CUES)}:normalize=0:dropout_transition=0,volume=1.6[aout]'
        cmd += ['-filter_complex', ';'.join(parts + [mix]), '-map', '0:v', '-map', '[aout]'] + vf + ['-c:a', 'aac', '-b:a', '160k', '-shortest', tmp]
    else:
        cmd += vf + ['-an', tmp]
    subprocess.run(cmd, check=True)
    Path(tmp).replace(mp4)   # replace, not rename: Windows will not rename over an existing file
