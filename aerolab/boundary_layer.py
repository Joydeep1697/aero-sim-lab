"""Flat-plate boundary-layer estimates and CFD first-cell sizing (y+)."""
from __future__ import annotations

import numpy as np


def cf_laminar(Re_x):
    """Local skin friction, Blasius."""
    return 0.664 / np.sqrt(Re_x)


def CF_laminar(Re_L):
    """Plate-averaged skin friction, Blasius."""
    return 1.328 / np.sqrt(Re_L)


def CF_turbulent(Re_L):
    """Plate-averaged, fully turbulent (Schlichting)."""
    return 0.455 / np.log10(Re_L) ** 2.58


def CF_transitional(Re_L, Re_tr=5e5):
    """Laminar start, turbulent after Re_tr (Schlichting correction)."""
    A = Re_tr * (CF_turbulent(Re_tr) - CF_laminar(Re_tr))
    return CF_turbulent(Re_L) - A / Re_L


def delta_laminar(x, Re_x):
    return 5.0 * x / np.sqrt(Re_x)


def delta_turbulent(x, Re_x):
    return 0.37 * x / Re_x**0.2


def first_cell_height(y_plus: float, U: float, L: float, nu: float) -> float:
    """Wall-normal height of the first cell for a target y+.

    Uses the flat-plate turbulent estimate Cf = 0.026 Re^-1/7 (White).
    For cell-centred solvers (OpenFOAM) the cell centre sits at half of
    this height, so the y+ you will see is about half the target.
    """
    Re = U * L / nu
    cf = 0.026 / Re ** (1 / 7)
    u_tau = U * np.sqrt(cf / 2)
    return y_plus * nu / u_tau


def geometric_growth(first: float, total: float, n: int) -> float:
    """Growth ratio r so that n cells starting at ``first`` sum to ``total``."""
    from scipy.optimize import brentq
    if abs(first * n - total) < 1e-14:
        return 1.0
    f = lambda r: first * (r**n - 1) / (r - 1) - total
    return brentq(f, 1.0 + 1e-9, 3.0) if first * n < total else brentq(f, 0.3, 1.0 - 1e-9)
