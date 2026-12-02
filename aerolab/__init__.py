"""aerolab: a small, tested aerodynamics toolkit.

Modules
-------
atmosphere      ISA standard atmosphere, viscosity, Reynolds number
airfoils        NACA 4/5-digit geometry
panel           linear vortex panel method (Cp, Cl, Cm)
thin_airfoil    thin-airfoil theory
wing            Prandtl lifting line, drag polar, performance helpers
rotor           blade element momentum theory for propellers / rotors
compressible    compressibility corrections, isentropic flow, shocks
boundary_layer  skin friction, BL thickness, y+ first-cell height
"""
from . import atmosphere, airfoils, panel, thin_airfoil, wing, rotor, compressible, boundary_layer  # noqa: F401

__version__ = "0.1.0"
