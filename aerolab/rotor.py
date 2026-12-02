"""Blade Element Momentum Theory (BEMT) for propellers and hovering rotors.

Covers hover and axial flight (climb / forward flight of a propeller).
Each annulus balances blade-element thrust against momentum-theory thrust
for the axial induced velocity, with Prandtl tip loss. Swirl is neglected,
which is accurate for lightly loaded rotors such as drone propellers.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import numpy as np
from scipy.optimize import brentq


@dataclass
class Polar:
    """Simple section polar: linear lift with stall clip, quadratic drag."""
    a0: float = 5.7              # lift slope [1/rad] (lower than 2pi: low Re)
    alpha0_deg: float = -2.0     # zero-lift angle
    cl_max: float = 1.2
    cl_min: float = -0.8
    cd0: float = 0.012
    k: float = 0.012             # cd = cd0 + k*(cl - cl_cd_min)^2
    cl_cd_min: float = 0.3

    def __call__(self, alpha_rad):
        cl_lin = self.a0 * (alpha_rad - np.radians(self.alpha0_deg))
        cl = np.clip(cl_lin, self.cl_min, self.cl_max)
        cd = self.cd0 + self.k * (cl - self.cl_cd_min) ** 2
        stalled = cl_lin != cl
        # post-stall drag growth (flat-plate-like), keeps the solver honest
        cd = np.where(stalled, cd + 1.8 * np.sin(np.abs(alpha_rad)) ** 2, cd)
        return cl, cd


@dataclass
class Rotor:
    radius: float                         # tip radius R [m]
    n_blades: int
    chord: callable                       # c(r) [m]
    pitch_deg: callable                   # geometric blade angle theta(r) [deg]
    hub_radius: float = 0.0
    polar: Polar = field(default_factory=Polar)

    @classmethod
    def from_prop_pitch(cls, diameter_m, pitch_m, n_blades=2, chord_frac=0.10,
                        taper=0.6, hub_frac=0.15, polar=None):
        """Generic propeller from its 'D x P' rating (e.g. 10x4.5 inch).

        Blade angle follows constant geometric pitch: theta = atan(P / (2 pi r)).
        Chord tapers linearly from ``chord_frac*R`` (at the hub) by ``taper``.
        """
        R = diameter_m / 2
        c_root = chord_frac * R * 1.0
        return cls(
            radius=R, n_blades=n_blades,
            chord=lambda r: c_root * (1 - (1 - taper) * (r - hub_frac * R) / (R * (1 - hub_frac))),
            pitch_deg=lambda r: np.degrees(np.arctan(pitch_m / (2 * np.pi * r))),
            hub_radius=hub_frac * R, polar=polar or Polar(),
        )


@dataclass
class RotorResult:
    rpm: float
    V_axial: float
    thrust: float      # N
    torque: float      # N m
    power: float       # W
    CT: float
    CP: float
    figure_of_merit: float
    efficiency: float  # propulsive, T V / P (0 in hover)
    r: np.ndarray
    dT_dr: np.ndarray
    inflow: np.ndarray
    alpha_deg: np.ndarray


def solve(rotor: Rotor, rpm: float, V_axial: float = 0.0, rho: float = 1.225, n_elem: int = 60) -> RotorResult:
    R, B = rotor.radius, rotor.n_blades
    omega = rpm * 2 * np.pi / 60
    edges = np.linspace(rotor.hub_radius if rotor.hub_radius > 0 else 0.05 * R, 0.999 * R, n_elem + 1)
    r = 0.5 * (edges[1:] + edges[:-1])
    dr = np.diff(edges)
    dT = np.zeros_like(r)
    dQ = np.zeros_like(r)
    vi = np.zeros_like(r)
    al = np.zeros_like(r)
    for i, ri in enumerate(r):
        c, theta = rotor.chord(ri), np.radians(rotor.pitch_deg(ri))
        Ut = omega * ri

        def parts(v):
            Up = V_axial + v
            phi = np.arctan2(Up, Ut)
            alpha = theta - phi
            cl, cd = rotor.polar(alpha)
            W2 = Up**2 + Ut**2
            dTb = 0.5 * rho * W2 * B * c * (cl * np.cos(phi) - cd * np.sin(phi))
            dQb = 0.5 * rho * W2 * B * c * (cl * np.sin(phi) + cd * np.cos(phi)) * ri
            sphi = max(np.sin(phi), 1e-6)
            f = B / 2 * (R - ri) / (ri * sphi)
            F = 2 / np.pi * np.arccos(np.clip(np.exp(-f), 0, 1))
            dTm = 4 * np.pi * rho * ri * F * Up * v
            return dTb, dTm, dQb, alpha

        g = lambda v: parts(v)[0] - parts(v)[1]
        v_hi = max(Ut, abs(V_axial)) + 1.0
        if g(0.0) <= 0:          # element produces no thrust: no induced flow
            v = 0.0
        else:
            v = brentq(g, 0.0, v_hi, xtol=1e-10)
        dTb, _, dQb, alpha = parts(v)
        dT[i], dQ[i], vi[i], al[i] = dTb, dQb, v, alpha
    T = float(np.sum(dT * dr))
    Q = float(np.sum(dQ * dr))
    P = Q * omega
    A = np.pi * R**2
    tip = omega * R
    CT = T / (rho * A * tip**2) if omega > 0 else 0.0
    CP = P / (rho * A * tip**3) if omega > 0 else 0.0
    FM = (T**1.5 / np.sqrt(2 * rho * A)) / P if (P > 0 and T > 0 and V_axial == 0) else 0.0
    eta = T * V_axial / P if (P > 0 and V_axial > 0) else 0.0
    return RotorResult(rpm, V_axial, T, Q, P, CT, CP, FM, eta, r, dT, vi / tip, np.degrees(al))


def rpm_for_thrust(rotor: Rotor, thrust_N: float, rho: float = 1.225, V_axial: float = 0.0):
    """RPM that produces ``thrust_N`` (e.g. drone weight / number of rotors)."""
    f = lambda rpm: solve(rotor, rpm, V_axial, rho, n_elem=40).thrust - thrust_N
    return brentq(f, 100.0, 60000.0, xtol=1.0)


def ideal_hover_power(thrust_N: float, radius: float, rho: float = 1.225) -> float:
    """Momentum-theory induced power in hover."""
    return thrust_N**1.5 / np.sqrt(2 * rho * np.pi * radius**2)
