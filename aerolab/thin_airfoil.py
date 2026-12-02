"""Classical thin-airfoil theory: zero-lift angle, lift slope 2*pi, Cm about c/4."""
from __future__ import annotations

import numpy as np
from .airfoils import camber_line


def _integrate(f, th):
    return np.trapezoid(f, th)


def thin_airfoil(code: str, n: int = 2001):
    """Return dict with alpha_L0 [deg], cl_alpha [1/rad], cm_c4 for a NACA camber line."""
    th = np.linspace(0.0, np.pi, n)
    x = 0.5 * (1 - np.cos(th))
    xs, _, dyc = camber_line(code, 4001)
    slope = np.interp(x, xs, dyc)
    alpha_l0 = -_integrate(slope * (np.cos(th) - 1.0), th) / np.pi
    A1 = 2 / np.pi * _integrate(slope * np.cos(th), th)
    A2 = 2 / np.pi * _integrate(slope * np.cos(2 * th), th)
    return {
        "alpha_L0_deg": float(np.degrees(alpha_l0)),
        "cl_alpha_per_rad": 2 * np.pi,
        "cm_c4": float(np.pi / 4 * (A2 - A1)),
    }


def cl(code: str, alpha_deg: float) -> float:
    t = thin_airfoil(code)
    return 2 * np.pi * np.radians(alpha_deg - t["alpha_L0_deg"])
