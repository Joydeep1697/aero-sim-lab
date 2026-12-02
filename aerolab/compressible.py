"""Compressible-flow relations: corrections, isentropic flow, normal and oblique shocks."""
from __future__ import annotations

import numpy as np
from scipy.optimize import brentq

GAMMA = 1.4


def prandtl_glauert(cp0, M):
    return np.asarray(cp0) / np.sqrt(1 - M**2)


def karman_tsien(cp0, M):
    b = np.sqrt(1 - M**2)
    cp0 = np.asarray(cp0)
    return cp0 / (b + M**2 / (1 + b) * cp0 / 2)


def laitone(cp0, M, g=GAMMA):
    b = np.sqrt(1 - M**2)
    cp0 = np.asarray(cp0)
    return cp0 / (b + M**2 * (1 + (g - 1) / 2 * M**2) / (2 * b) * cp0)


def cp_critical(M, g=GAMMA):
    """Cp at which the local flow becomes sonic, for freestream Mach M."""
    return 2 / (g * M**2) * (((2 + (g - 1) * M**2) / (g + 1)) ** (g / (g - 1)) - 1)


def critical_mach(cp_min_incompressible: float, rule: str = "karman_tsien") -> float:
    """Freestream Mach at which the suction peak first reaches sonic speed."""
    corr = {"prandtl_glauert": prandtl_glauert, "karman_tsien": karman_tsien, "laitone": laitone}[rule]
    f = lambda M: corr(cp_min_incompressible, M) - cp_critical(M)
    # Karman-Tsien/Laitone become singular close to M=1, so take the first sign change.
    Ms = np.linspace(0.05, 0.99, 400)
    vals = np.array([f(M) for M in Ms])
    for i in range(len(Ms) - 1):
        if vals[i] > 0 >= vals[i + 1]:
            return brentq(f, Ms[i], Ms[i + 1])
    raise ValueError("no critical Mach found below M=0.99")


def isentropic(M, g=GAMMA):
    """Stagnation-to-static ratios and area ratio A/A*."""
    t = 1 + (g - 1) / 2 * M**2
    return {
        "T0_T": t,
        "p0_p": t ** (g / (g - 1)),
        "rho0_rho": t ** (1 / (g - 1)),
        "A_Astar": 1 / M * (2 / (g + 1) * t) ** ((g + 1) / (2 * (g - 1))),
    }


def normal_shock(M1, g=GAMMA):
    if M1 <= 1:
        raise ValueError("normal shock needs M1 > 1")
    M2 = np.sqrt((1 + (g - 1) / 2 * M1**2) / (g * M1**2 - (g - 1) / 2))
    p2_p1 = 1 + 2 * g / (g + 1) * (M1**2 - 1)
    rho2_rho1 = (g + 1) * M1**2 / ((g - 1) * M1**2 + 2)
    T2_T1 = p2_p1 / rho2_rho1
    p02_p01 = (rho2_rho1 ** (g / (g - 1))) * (1 / p2_p1) ** (1 / (g - 1))
    return {k: float(v) for k, v in {"M2": M2, "p2_p1": p2_p1, "rho2_rho1": rho2_rho1, "T2_T1": T2_T1, "p02_p01": p02_p01}.items()}


def oblique_shock_beta(M1, theta_deg, g=GAMMA, strong=False):
    """Shock angle beta [deg] for wedge deflection theta (weak solution by default)."""
    th = np.radians(theta_deg)

    def f(b):
        return np.tan(th) - 2 / np.tan(b) * (M1**2 * np.sin(b) ** 2 - 1) / (M1**2 * (g + np.cos(2 * b)) + 2)

    mu = np.arcsin(1 / M1)
    bs = np.linspace(mu + 1e-6, np.pi / 2 - 1e-6, 2000)
    vals = f(bs)
    roots = [brentq(f, bs[i], bs[i + 1]) for i in range(len(bs) - 1) if vals[i] * vals[i + 1] < 0]
    if not roots:
        raise ValueError("deflection exceeds theta_max: shock detaches")
    return float(np.degrees(roots[-1] if strong else roots[0]))
