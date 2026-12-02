r"""Structured C-mesh generator for 2D airfoils (writes an OpenFOAM blockMeshDict).

Two-layer, 12-block C topology, one cell thick in z:

  * inner layer (wall -> "ring" ~1 chord away): grid lines leave the wall
    almost normal to it, wall spacing set from a target y+;
  * outer layer (ring -> farfield circle of radius R around the TE): the ring
    while the farfield edge is uniform, so cell sizes blend smoothly between
    blocks instead of jumping.

The surface is split at x = x_split (front / rear blocks) and the wake runs
from the TE to the outlet. Normal spacing is one geometric series from the
wall to the farfield, so the cell size is continuous across the ring.
"""
from __future__ import annotations

from dataclasses import dataclass
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from aerolab import airfoils, boundary_layer as bl  # noqa: E402


# --------------------------------------------------------------------------
# Geometry
# --------------------------------------------------------------------------
def tmr_naca0012(n: int = 801):
    """NASA TMR NACA 0012: scaled so it closes sharply at x = 1 (t/c = 11.894%)."""
    x = 0.5 * (1 - np.cos(np.linspace(0, np.pi, n)))
    y = 0.594689181 * (0.298222773 * np.sqrt(x) - 0.127125232 * x - 0.357907906 * x**2
                       + 0.291984971 * x**3 - 0.105174606 * x**4)
    return (x, y), (x, -y)


def surfaces(code: str, n: int = 801):
    """Upper and lower surfaces, each ordered LE -> TE, sharp TE at (1, 0)."""
    if code.lower() in ("tmr0012", "naca0012-tmr"):
        return tmr_naca0012(n)
    X, Y = airfoils.naca(code, n, closed_te=True)
    i_le = int(np.argmin(X))
    up = (X[: i_le + 1][::-1], Y[: i_le + 1][::-1])
    lo = (X[i_le:], Y[i_le:])
    # normalise so LE is at (0,0) and TE at (1,0) exactly
    return up, lo


def _arc_length(x, y):
    return np.concatenate([[0.0], np.cumsum(np.hypot(np.diff(x), np.diff(y)))])


def _split(xs, ys, x_split):
    """Split a LE->TE polyline at x = x_split; returns (front, rear) point arrays."""
    k = int(np.searchsorted(xs, x_split))
    ysplit = float(np.interp(x_split, xs, ys))
    front = np.column_stack([np.append(xs[:k], x_split), np.append(ys[:k], ysplit)])
    rear = np.column_stack([np.insert(xs[k:], 0, x_split), np.insert(ys[k:], 0, ysplit)])
    return front, rear


# --------------------------------------------------------------------------
# Spacing helpers
# --------------------------------------------------------------------------
def _cells_between(L, a, b, n_min=4):
    """Number of cells and blockMesh expansion (last/first) for a segment of
    length L with first cell ~a and last cell ~b."""
    if abs(a - b) / max(a, b) < 1e-3:
        n = max(n_min, round(L / a))
        return n, 1.0
    r = (L - a) / (L - b)
    n = max(n_min, round(1 + math.log(b / a) / math.log(r)))
    rr = bl.geometric_growth(a, L, n)
    return n, rr ** (n - 1)


@dataclass
class MeshSpec:
    airfoil: str = "tmr0012"
    farfield_radius: float = 50.0    # chords, measured from the TE (NASA TMR uses ~500)
    ring_radius: float = 1.0         # thickness of the wall-normal inner layer
    wake_cell_outlet: float = 2e-3   # wake-normal cell height at the outlet
    wake_length: float = 50.0        # chords behind the TE
    x_split: float = 0.30
    y_plus: float = 1.0
    reynolds: float = 6e6
    n_normal: int = 150
    ds_le: float = 0.0015            # chordwise cell size at the LE
    ds_mid: float = 0.02             # at the split point
    ds_te: float = 0.0025            # at the TE
    ds_outlet: float = 5.0           # wake cell size at the outlet
    span: float = 0.1                # z thickness (one cell)

    @classmethod
    def level(cls, name: str, **kw):
        """Preset refinement levels for grid-independence studies (factor ~1.5)."""
        presets = {
            "coarse": dict(n_normal=110, ds_le=0.0025, ds_mid=0.03, ds_te=0.004, ds_outlet=7.0),
            "medium": dict(),
            "fine":   dict(n_normal=220, ds_le=0.001, ds_mid=0.013, ds_te=0.0017, ds_outlet=3.5),
        }
        return cls(**{**presets[name], **kw})


def _fmt(p):
    return "(" + " ".join(f"{v:.9g}" for v in p) + ")"


def block_mesh_dict(spec: MeshSpec) -> str:
    up, lo = surfaces(spec.airfoil)
    uf, ur = _split(up[0], up[1], spec.x_split)
    lf, lr = _split(lo[0], lo[1], spec.x_split)
    xs, R, xo, dz = spec.x_split, spec.farfield_radius, 1.0 + spec.wake_length, spec.span
    ri = spec.ring_radius

    # ---- cell counts along the wall and the wake (x1 direction) ----
    L_uf, L_ur = _arc_length(*uf.T)[-1], _arc_length(*ur.T)[-1]
    L_lf, L_lr = _arc_length(*lf.T)[-1], _arc_length(*lr.T)[-1]
    nf, ef = _cells_between(0.5 * (L_uf + L_lf), spec.ds_le, spec.ds_mid)
    nr, er = _cells_between(0.5 * (L_ur + L_lr), spec.ds_mid, spec.ds_te)
    nw, ew = _cells_between(spec.wake_length, spec.ds_te, spec.ds_outlet)

    # ---- wall-normal distribution: one geometric series wall -> farfield ----
    nu = 1.0 / spec.reynolds
    h1 = bl.first_cell_height(spec.y_plus, 1.0, 1.0, nu)
    nn = spec.n_normal
    g = bl.geometric_growth(h1, R, nn)
    n_in = int(round(math.log(1 + ri * (g - 1) / h1) / math.log(g)))
    n_in = min(max(n_in, 10), nn - 10)
    n_out = nn - n_in
    g_in = bl.geometric_growth(h1, ri, n_in)
    e_in = g_in ** (n_in - 1)
    first_out = h1 * g_in ** n_in
    e_out = bl.geometric_growth(first_out, R - ri, n_out) ** (n_out - 1)
    # wake: relax the normal spacing towards the outlet (keeps aspect ratios sane)
    # cap it so the series still grows away from the wake line inside the ring
    hw = min(spec.wake_cell_outlet, 0.4 * ri / n_in)
    g_win = bl.geometric_growth(hw, ri, n_in)
    e_win = g_win ** (n_in - 1)
    e_wout = bl.geometric_growth(hw * g_win ** n_in, R - ri, n_out) ** (n_out - 1)

    # ---- farfield edges: uniform on the front/rear arcs (the outer layer
    # blends the ring's clustering into them); the wake's top edge grows from
    # the farfield cell size towards the outlet ----
    th5 = 120.0                          # farfield split angle above the split point
    s_far = R * math.radians(90.0) / (nf + nr)
    ew_out = (bl.geometric_growth(s_far, spec.wake_length, nw) ** (nw - 1)
              if s_far * nw < spec.wake_length else 1.0)

    def far(deg):
        return (1.0 + R * math.cos(math.radians(deg)), R * math.sin(math.radians(deg)))

    def ring(deg):
        return (xs + ri * math.cos(math.radians(deg)), ri * math.sin(math.radians(deg)))

    P = {
        "LE": (0.0, 0.0), "SU": tuple(uf[-1]), "TE": (1.0, 0.0), "SL": tuple(lf[-1]),
        "rF": ring(180), "rSU": (xs, ri), "rTU": (1.0, ri), "rOU": (xo, ri), "rO": (xo, 0.0),
        "rSL": (xs, -ri), "rTL": (1.0, -ri), "rOL": (xo, -ri),
        "fF": far(180), "fSU": far(th5), "fTU": (1.0, R), "fOU": (xo, R),
        "fSL": far(-th5), "fTL": (1.0, -R), "fOL": (xo, -R),
    }
    names = list(P)
    idx = {k: i for i, k in enumerate(names)}
    verts = [(*P[k], 0.0) for k in names] + [(*P[k], dz) for k in names]
    N = len(names)

    blocks, hexes = [], []

    def hexb(a, b, c, d, nx, ny, gw, go, gy, gy2=None):
        """gw/go: x1 grading on the v0-v1 / v3-v2 edges; gy/gy2: x2 grading on v0-v3 / v1-v2."""
        gy2 = gy if gy2 is None else gy2
        v = [idx[a], idx[b], idx[c], idx[d]]
        hexes.append(v)
        blocks.append(
            f"    hex ({' '.join(map(str, v))} {' '.join(str(i + N) for i in v)}) ({nx} {ny} 1) edgeGrading "
            f"({gw:.9g} {go:.9g} {go:.9g} {gw:.9g} {gy:.9g} {gy2:.9g} {gy2:.9g} {gy:.9g} 1 1 1 1)")

    # inner layer: x1 along wall/wake, x2 wall-normal
    hexb("LE", "SU", "rSU", "rF", nf, n_in, ef, ef, e_in)
    hexb("SU", "TE", "rTU", "rSU", nr, n_in, er, er, e_in)
    hexb("TE", "rO", "rOU", "rTU", nw, n_in, ew, ew, e_in, e_win)
    hexb("SL", "LE", "rF", "rSL", nf, n_in, 1 / ef, 1 / ef, e_in)
    hexb("TE", "SL", "rSL", "rTL", nr, n_in, 1 / er, 1 / er, e_in)
    hexb("rO", "TE", "rTL", "rOL", nw, n_in, 1 / ew, 1 / ew, e_win, e_in)
    # outer layer: ring edge keeps the wall clustering, farfield edge uniform
    hexb("rF", "rSU", "fSU", "fF", nf, n_out, ef, 1.0, e_out)
    hexb("rSU", "rTU", "fTU", "fSU", nr, n_out, er, 1.0, e_out)
    hexb("rTU", "rOU", "fOU", "fTU", nw, n_out, ew, ew_out, e_out, e_wout)
    hexb("rSL", "rF", "fF", "fSL", nf, n_out, 1 / ef, 1.0, e_out)
    hexb("rTL", "rSL", "fSL", "fTL", nr, n_out, 1 / er, 1.0, e_out)
    hexb("rOL", "rTL", "fTL", "fOL", nw, n_out, 1 / ew, 1 / ew_out, e_wout, e_out)

    def spline(a, b, arr):
        out = []
        for off, z in ((0, 0.0), (N, dz)):
            pts = " ".join(_fmt((x, y, z)) for x, y in arr[1:-1])
            out.append(f"    spline {idx[a]+off} {idx[b]+off} ({pts})")
        return out

    def arc(a, b, mid):
        return [f"    arc {idx[a]+off} {idx[b]+off} {_fmt((*mid, z))}" for off, z in ((0, 0.0), (N, dz))]

    edges = []
    edges += spline("LE", "SU", uf) + spline("SU", "TE", ur)
    edges += spline("LE", "SL", lf) + spline("SL", "TE", lr)
    edges += arc("rF", "rSU", ring(135)) + arc("rSL", "rF", ring(225))
    edges += arc("fF", "fSU", far(0.5 * (180 + th5))) + arc("fSU", "fTU", far(0.5 * (th5 + 90)))
    edges += arc("fSL", "fF", far(-0.5 * (180 + th5))) + arc("fTL", "fSL", far(-0.5 * (th5 + 90)))

    def quad(a, b):
        a, b = idx[a], idx[b]
        return f"            ({a} {b} {b+N} {a+N})"

    airfoil_faces = [quad("LE", "SU"), quad("SU", "TE"), quad("TE", "SL"), quad("SL", "LE")]
    far_faces = [quad("fF", "fSU"), quad("fSU", "fTU"), quad("fTU", "fOU"),
                 quad("fOL", "fTL"), quad("fTL", "fSL"), quad("fSL", "fF")]
    out_faces = [quad("fOU", "rOU"), quad("rOU", "rO"), quad("rO", "rOL"), quad("rOL", "fOL")]
    fb = [f"            ({d} {c} {b} {a})" for a, b, c, d in hexes] + \
         [f"            ({a+N} {b+N} {c+N} {d+N})" for a, b, c, d in hexes]

    info = (f"// cells: front {nf}, rear {nr}, wake {nw}, normal {nn} ({n_in} inner + {n_out} outer); "
            f"total {2 * (nf + nr + nw) * nn}; first cell height {h1:.3e} c (y+ target {spec.y_plus})")
    return f"""/*--------------------------------*- C++ -*----------------------------------*\\
  Generated by aero-sim-lab cfd/mesh.py  ({spec.airfoil})
  {info}
\\*---------------------------------------------------------------------------*/
FoamFile
{{
    version     2.0;
    format      ascii;
    class       dictionary;
    object      blockMeshDict;
}}

convertToMeters 1;

vertices
(
{chr(10).join('    ' + _fmt(v) + f'  // {i}' for i, v in enumerate(verts))}
);

blocks
(
{chr(10).join(blocks)}
);

edges
(
{chr(10).join(edges)}
);

boundary
(
    airfoil
    {{
        type wall;
        faces
        (
{chr(10).join(airfoil_faces)}
        );
    }}
    farfield
    {{
        type patch;
        faces
        (
{chr(10).join(far_faces)}
        );
    }}
    outlet
    {{
        type patch;
        faces
        (
{chr(10).join(out_faces)}
        );
    }}
    frontAndBack
    {{
        type empty;
        faces
        (
{chr(10).join(fb)}
        );
    }}
);

mergePatchPairs ();
"""


if __name__ == "__main__":
    print(block_mesh_dict(MeshSpec()))
