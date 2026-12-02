"""NACA 4- and 5-digit airfoil geometry.

Coordinates are returned as one closed loop in Selig order: from the trailing
edge along the upper surface to the leading edge, then back along the lower
surface to the trailing edge. Chord = 1.
"""
from __future__ import annotations

import numpy as np

# Thickness coefficients. The last one is -0.1015 for the classic (open,
# finite-thickness) trailing edge and -0.1036 for a closed, sharp TE.
_A = (0.2969, -0.1260, -0.3516, 0.2843)
_A4_OPEN, _A4_CLOSED = -0.1015, -0.1036

# NACA 5-digit standard (non-reflexed) mean lines: designation -> (p, m, k1)
_FIVE_DIGIT = {
    "210": (0.05, 0.0580, 361.400),
    "220": (0.10, 0.1260, 51.640),
    "230": (0.15, 0.2025, 15.957),
    "240": (0.20, 0.2900, 6.643),
    "250": (0.25, 0.3910, 3.230),
}


def cosine_spacing(n: int) -> np.ndarray:
    """``n`` x-stations in [0, 1] clustered at LE and TE."""
    beta = np.linspace(0.0, np.pi, n)
    return 0.5 * (1.0 - np.cos(beta))


def thickness(x: np.ndarray, t: float, closed_te: bool = True) -> np.ndarray:
    a4 = _A4_CLOSED if closed_te else _A4_OPEN
    return 5.0 * t * (_A[0] * np.sqrt(x) + _A[1] * x + _A[2] * x**2 + _A[3] * x**3 + a4 * x**4)


def _camber_4digit(x, m, p):
    yc = np.zeros_like(x)
    dyc = np.zeros_like(x)
    if m == 0 or p == 0:
        return yc, dyc
    f = x < p
    yc[f] = m / p**2 * (2 * p * x[f] - x[f] ** 2)
    dyc[f] = 2 * m / p**2 * (p - x[f])
    b = ~f
    yc[b] = m / (1 - p) ** 2 * ((1 - 2 * p) + 2 * p * x[b] - x[b] ** 2)
    dyc[b] = 2 * m / (1 - p) ** 2 * (p - x[b])
    return yc, dyc


def _camber_5digit(x, code3):
    if code3 not in _FIVE_DIGIT:
        raise ValueError(f"unsupported 5-digit mean line {code3}; use one of {sorted(_FIVE_DIGIT)}")
    _, m, k1 = _FIVE_DIGIT[code3]
    yc = np.empty_like(x)
    dyc = np.empty_like(x)
    f = x < m
    xf = x[f]
    yc[f] = k1 / 6 * (xf**3 - 3 * m * xf**2 + m**2 * (3 - m) * xf)
    dyc[f] = k1 / 6 * (3 * xf**2 - 6 * m * xf + m**2 * (3 - m))
    yc[~f] = k1 * m**3 / 6 * (1 - x[~f])
    dyc[~f] = -k1 * m**3 / 6
    return yc, dyc


def naca(code: str, n_per_side: int = 121, closed_te: bool = True):
    """Return (x, y) arrays of a NACA 4- or 5-digit section (Selig order).

    Examples: ``naca("0012")``, ``naca("2412")``, ``naca("23012")``.
    """
    code = code.strip().upper().replace("NACA", "").strip()
    x = cosine_spacing(n_per_side)
    if len(code) == 4 and code.isdigit():
        m, p, t = int(code[0]) / 100, int(code[1]) / 10, int(code[2:]) / 100
        yc, dyc = _camber_4digit(x, m, p)
    elif len(code) == 5 and code.isdigit():
        t = int(code[3:]) / 100
        yc, dyc = _camber_5digit(x, code[:3])
    else:
        raise ValueError("code must be a NACA 4- or 5-digit designation, e.g. '2412' or '23012'")
    yt = thickness(x, t, closed_te)
    th = np.arctan(dyc)
    xu, yu = x - yt * np.sin(th), yc + yt * np.cos(th)
    xl, yl = x + yt * np.sin(th), yc - yt * np.cos(th)
    X = np.concatenate([xu[::-1], xl[1:]])
    Y = np.concatenate([yu[::-1], yl[1:]])
    return X, Y


def camber_line(code: str, n: int = 201):
    """Mean line (x, yc, dyc/dx) for thin-airfoil theory."""
    code = code.strip().upper().replace("NACA", "").strip()
    x = cosine_spacing(n)
    if len(code) == 4:
        yc, dyc = _camber_4digit(x, int(code[0]) / 100, int(code[1]) / 10)
    else:
        yc, dyc = _camber_5digit(x, code[:3])
    return x, yc, dyc


def max_thickness(code: str) -> float:
    return int(code.strip()[-2:]) / 100
