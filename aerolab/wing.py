"""Finite wing by Prandtl's lifting-line theory (Fourier-series solution).

Straight (unswept) wing with linear taper and linear geometric twist.
Gives CL, induced drag, span efficiency and the spanwise lift distribution.
"""
from __future__ import annotations

from dataclasses import dataclass
import numpy as np


@dataclass
class Wing:
    span: float                 # b [m]
    root_chord: float           # [m]
    taper: float = 1.0          # tip chord / root chord
    twist_tip_deg: float = 0.0  # geometric twist at tip (negative = washout)
    a0: float = 2 * np.pi       # section lift slope [1/rad]
    alpha_L0_deg: float = 0.0   # section zero-lift angle
    elliptic: bool = False      # elliptic planform (ignores taper)

    @property
    def area(self) -> float:
        if self.elliptic:
            return np.pi / 4 * self.span * self.root_chord
        return 0.5 * self.span * self.root_chord * (1 + self.taper)

    @property
    def aspect_ratio(self) -> float:
        return self.span**2 / self.area

    def chord(self, y):
        eta = np.abs(2 * np.asarray(y) / self.span)
        if self.elliptic:
            return self.root_chord * np.sqrt(np.clip(1 - eta**2, 0, None))
        return self.root_chord * (1 - (1 - self.taper) * eta)

    def mean_aero_chord(self) -> float:
        y = np.linspace(0, self.span / 2, 2001)
        c = self.chord(y)
        return 2 / self.area * np.trapezoid(c**2, y)


@dataclass
class LLTResult:
    alpha_deg: float
    CL: float
    CDi: float
    e: float
    y: np.ndarray
    cl_local: np.ndarray
    circulation: np.ndarray   # Gamma / V_inf [m]


def solve(wing: Wing, alpha_deg: float, n_terms: int = 40) -> LLTResult:
    b = wing.span
    N = n_terms
    th = np.linspace(np.pi / (2 * N), np.pi - np.pi / (2 * N), N)  # avoid tips
    y = -0.5 * b * np.cos(th)
    c = wing.chord(y)
    twist = np.radians(wing.twist_tip_deg) * np.abs(2 * y / b)
    alpha_eff = np.radians(alpha_deg) + twist - np.radians(wing.alpha_L0_deg)
    n = np.arange(1, N + 1)
    mu = wing.a0 * c / (4 * b)
    M = np.sin(np.outer(th, n)) * (mu[:, None] * n[None, :] + np.sin(th)[:, None])
    A = np.linalg.solve(M, mu * alpha_eff * np.sin(th))
    AR = wing.aspect_ratio
    CL = np.pi * AR * A[0]
    CDi = np.pi * AR * np.sum(n * A**2)
    e = CL**2 / (np.pi * AR * CDi) if CDi > 0 else 1.0
    gam = 2 * b * (np.sin(np.outer(th, n)) @ A)
    cl_local = 2 * gam / c
    return LLTResult(alpha_deg, CL, CDi, e, y, cl_local, gam)


def drag_polar(CL, CD0: float, AR: float, e: float):
    """Parabolic drag polar CD = CD0 + CL^2 / (pi e AR)."""
    return CD0 + np.asarray(CL) ** 2 / (np.pi * e * AR)


def best_glide(CD0: float, AR: float, e: float):
    """(CL*, L/D max) of a parabolic polar."""
    k = 1 / (np.pi * e * AR)
    CL = np.sqrt(CD0 / k)
    return CL, CL / (2 * CD0)


def stall_speed(weight_N: float, area: float, CL_max: float, rho: float = 1.225) -> float:
    return np.sqrt(2 * weight_N / (rho * area * CL_max))
