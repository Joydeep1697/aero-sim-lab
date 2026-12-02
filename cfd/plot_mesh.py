"""Plot an OpenFOAM 2D mesh (z = 0 plane) to PNG. Usage: python plot_mesh.py CASE_DIR [xmin xmax ymin ymax]"""
import re
import sys
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection
import numpy as np


def _read_list(path, kind):
    txt = Path(path).read_text()
    m = re.search(r"\n(\d+)\s*\n\(", txt)
    n, body = int(m.group(1)), txt[m.end():]
    if kind == "points":
        vals = re.findall(r"\(([-\deE.+ ]+)\)", body)[:n]
        return np.array([[float(v) for v in s.split()] for s in vals])
    faces = re.findall(r"\d+\(([\d ]+)\)", body)[:n]
    return [list(map(int, f.split())) for f in faces]


def plot(case, window=None, out=None):
    pm = Path(case) / "constant" / "polyMesh"
    pts = _read_list(pm / "points", "points")
    faces = _read_list(pm / "faces", "faces")
    z0 = pts[:, 2].min()
    segs = []
    for f in faces:
        p = pts[f]
        if np.allclose(p[:, 2], z0):          # faces lying in the front plane
            segs.append(np.vstack([p[:, :2], p[:1, :2]]))
    fig, ax = plt.subplots(figsize=(10, 7), dpi=120)
    ax.add_collection(LineCollection(segs, linewidths=0.25, colors="k"))
    ax.set_aspect("equal")
    if window:
        ax.set_xlim(window[0], window[1]); ax.set_ylim(window[2], window[3])
    else:
        ax.autoscale()
    out = out or Path(case) / "mesh.png"
    fig.savefig(out, bbox_inches="tight")
    plt.close(fig)
    return out


if __name__ == "__main__":
    w = [float(v) for v in sys.argv[2:6]] if len(sys.argv) >= 6 else None
    print(plot(sys.argv[1], w))
