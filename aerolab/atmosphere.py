"""International Standard Atmosphere (ISA, ICAO 1993) from 0 to 47 km geopotential altitude.

All units SI. Returns temperature [K], pressure [Pa], density [kg/m^3],
speed of sound [m/s], dynamic viscosity [Pa s] (Sutherland's law) and
kinematic viscosity [m^2/s].
"""
from __future__ import annotations

from dataclasses import dataclass
import math

R_AIR = 287.05287      # J/(kg K)
GAMMA = 1.4
G0 = 9.80665           # m/s^2
T0, P0 = 288.15, 101325.0

# (base altitude m, base lapse rate K/m)
_LAYERS = [
    (0.0, -0.0065),
    (11000.0, 0.0),
    (20000.0, 0.001),
    (32000.0, 0.0028),
    (47000.0, 0.0),
]


@dataclass(frozen=True)
class AtmosphereState:
    altitude: float
    temperature: float
    pressure: float
    density: float
    speed_of_sound: float
    dynamic_viscosity: float

    @property
    def kinematic_viscosity(self) -> float:
        return self.dynamic_viscosity / self.density


def sutherland_viscosity(T: float) -> float:
    """Dynamic viscosity of air [Pa s] by Sutherland's law."""
    mu_ref, T_ref, S = 1.716e-5, 273.15, 110.4
    return mu_ref * (T / T_ref) ** 1.5 * (T_ref + S) / (T + S)


def isa(altitude_m: float, delta_T: float = 0.0) -> AtmosphereState:
    """ISA state at geopotential altitude ``altitude_m`` (0-47 km).

    ``delta_T`` shifts temperature (ISA+15 hot day etc.) at constant pressure.
    """
    h = float(altitude_m)
    if not 0.0 <= h <= 47000.0:
        raise ValueError("altitude must be within 0..47000 m")
    T, p = T0, P0
    for i, (hb, lapse) in enumerate(_LAYERS[:-1]):
        h_top = _LAYERS[i + 1][0]
        dh = min(h, h_top) - hb
        if dh <= 0:
            break
        if lapse == 0.0:
            p = p * math.exp(-G0 * dh / (R_AIR * T))
        else:
            T_new = T + lapse * dh
            p = p * (T_new / T) ** (-G0 / (lapse * R_AIR))
            T = T_new
        if h <= h_top:
            break
    T_actual = T + delta_T
    rho = p / (R_AIR * T_actual)
    a = math.sqrt(GAMMA * R_AIR * T_actual)
    return AtmosphereState(h, T_actual, p, rho, a, sutherland_viscosity(T_actual))


def reynolds_number(velocity: float, length: float, altitude_m: float = 0.0) -> float:
    s = isa(altitude_m)
    return velocity * length / s.kinematic_viscosity
