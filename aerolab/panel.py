"""Linear-strength vortex panel method for 2D inviscid, incompressible flow.

Formulation of Kuethe & Chow, *Foundations of Aerodynamics* (5th ed.), §5.10.
Gives pressure distribution, lift and quarter-chord pitching moment of an
arbitrary airfoil. Inviscid: no drag, no stall, so trust it only in the linear
lift range (roughly |alpha| < 10 deg for typical sections).
"""
from __future__ import annotations

from dataclasses import dataclass
import numpy as np


@dataclass
class PanelResult:
    alpha_deg: float
    cl: float
    cm_c4: float
    x_cp: np.ndarray      # control point x (panel midpoints)
    y_cp: np.ndarray
    cp: np.ndarray        # pressure coefficient at control points
    gamma: np.ndarray     # vortex strength at boundary points (per unit V_inf)


def _to_clockwise(x, y):
    """Selig order (TE->upper->LE->lower->TE) is counter-clockwise; flip it."""
    x, y = np.asarray(x, float), np.asarray(y, float)
    area2 = np.sum(x[:-1] * y[1:] - x[1:] * y[:-1])
    if area2 > 0:  # counter-clockwise
        x, y = x[::-1], y[::-1]
    return x, y


def solve(x, y, alpha_deg: float) -> PanelResult:
    """Solve the flow about the closed contour (x, y) at angle of attack ``alpha_deg``."""
    X, Y = _to_clockwise(x, y)
    n = len(X) - 1                      # number of panels
    alpha = np.radians(alpha_deg)
    xc = 0.5 * (X[:-1] + X[1:])
    yc = 0.5 * (Y[:-1] + Y[1:])
    dx, dy = np.diff(X), np.diff(Y)
    S = np.hypot(dx, dy)
    th = np.arctan2(dy, dx)

    xi = xc[:, None] - X[None, :-1]
    yi = yc[:, None] - Y[None, :-1]
    thi, thj = th[:, None], th[None, :]
    Sj = S[None, :]
    A = -xi * np.cos(thj) - yi * np.sin(thj)
    B = xi**2 + yi**2
    C = np.sin(thi - thj)
    D = np.cos(thi - thj)
    E = xi * np.sin(thj) - yi * np.cos(thj)
    with np.errstate(divide="ignore", invalid="ignore"):
        F = np.log(1.0 + Sj * (Sj + 2.0 * A) / B)
        G = np.arctan2(E * Sj, B + A * Sj)
        P = xi * np.sin(thi - 2 * thj) + yi * np.cos(thi - 2 * thj)
        Q = xi * np.cos(thi - 2 * thj) - yi * np.sin(thi - 2 * thj)
        Cn2 = D + 0.5 * Q * F / Sj - (A * C + D * E) * G / Sj
        Cn1 = 0.5 * D * F + C * G - Cn2
        Ct2 = C + 0.5 * P * F / Sj + (A * D - C * E) * G / Sj
        Ct1 = 0.5 * C * F - D * G - Ct2
    idx = np.arange(n)
    Cn1[idx, idx], Cn2[idx, idx] = -1.0, 1.0
    Ct1[idx, idx], Ct2[idx, idx] = 0.5 * np.pi, 0.5 * np.pi

    An = np.zeros((n + 1, n + 1))
    At = np.zeros((n, n + 1))
    An[:n, 0] = Cn1[:, 0]
    An[:n, 1:n] = Cn1[:, 1:] + Cn2[:, :-1]
    An[:n, n] = Cn2[:, -1]
    At[:, 0] = Ct1[:, 0]
    At[:, 1:n] = Ct1[:, 1:] + Ct2[:, :-1]
    At[:, n] = Ct2[:, -1]
    An[n, 0] = An[n, n] = 1.0          # Kutta condition
    rhs = np.zeros(n + 1)
    rhs[:n] = np.sin(th - alpha)
    g = np.linalg.solve(An, rhs)

    V = np.cos(th - alpha) + At @ g
    cp = 1.0 - V**2

    # Integrate surface pressure. Outward normal of a clockwise contour.
    nx, ny = -np.sin(th), np.cos(th)
    fx = -np.sum(cp * S * nx)
    fy = -np.sum(cp * S * ny)
    cl = fy * np.cos(alpha) - fx * np.sin(alpha)
    # Moment about quarter chord, nose-up positive.
    chord = X.max() - X.min()
    xr = X.min() + 0.25 * chord
    cm = np.sum(cp * S * (nx * (yc - 0.0) * -1.0 + ny * (xc - xr))) / chord**2
    return PanelResult(alpha_deg, cl / chord, cm, xc, yc, cp, g * 2 * np.pi)


def lift_curve(x, y, alphas_deg):
    """Cl and Cm for a list of angles; returns (alphas, cl, cm) arrays."""
    res = [solve(x, y, a) for a in alphas_deg]
    return (np.asarray(alphas_deg, float), np.array([r.cl for r in res]), np.array([r.cm_c4 for r in res]))
