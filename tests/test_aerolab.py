"""Checks every module against closed-form or textbook values."""
import numpy as np
import pytest

from aerolab import atmosphere, airfoils, panel, thin_airfoil, wing, rotor, compressible, boundary_layer as bl


# ---------- atmosphere (ICAO standard table values) ----------
@pytest.mark.parametrize("h,T,p,rho", [
    (0, 288.15, 101325, 1.2250),
    (5000, 255.65, 54048, 0.73643),
    (11000, 216.65, 22632, 0.36392),
    (20000, 216.65, 5474.9, 0.088035),
])
def test_isa_table(h, T, p, rho):
    s = atmosphere.isa(h)
    assert s.temperature == pytest.approx(T, abs=0.01)
    assert s.pressure == pytest.approx(p, rel=1e-3)
    assert s.density == pytest.approx(rho, rel=1e-3)


def test_sea_level_sound_and_viscosity():
    s = atmosphere.isa(0)
    assert s.speed_of_sound == pytest.approx(340.29, abs=0.05)
    assert s.dynamic_viscosity == pytest.approx(1.789e-5, rel=5e-3)


# ---------- geometry ----------
def test_naca0012_thickness_and_closure():
    x, y = airfoils.naca("0012", 201)
    assert x[0] == pytest.approx(1) and x[-1] == pytest.approx(1)
    assert y[0] == pytest.approx(0, abs=1e-12) and y[-1] == pytest.approx(0, abs=1e-12)
    assert (y.max() - y.min()) == pytest.approx(0.12, abs=2e-3)


# ---------- panel method ----------
def test_symmetric_zero_lift():
    x, y = airfoils.naca("0012", 121)
    assert panel.solve(x, y, 0.0).cl == pytest.approx(0.0, abs=1e-9)


def test_lift_slope_thickness_corrected():
    # inviscid slope of a 12% section ~ 2*pi*(1 + 0.77 t/c)
    x, y = airfoils.naca("0012", 161)
    cl5 = panel.solve(x, y, 5.0).cl
    expected = 2 * np.pi * (1 + 0.77 * 0.12) * np.radians(5)
    assert cl5 == pytest.approx(expected, rel=0.02)


def test_cambered_zero_lift_angle_matches_thin_airfoil():
    x, y = airfoils.naca("2412", 161)
    a, cl, _ = panel.lift_curve(x, y, [-4, 0, 4])
    alpha_l0 = np.interp(0, cl, a)
    assert alpha_l0 == pytest.approx(thin_airfoil.thin_airfoil("2412")["alpha_L0_deg"], abs=0.25)


def test_panel_converges_with_resolution():
    cls = [panel.solve(*airfoils.naca("4412", n), 4.0).cl for n in (81, 161)]
    assert abs(cls[1] - cls[0]) < 0.01


# ---------- thin airfoil ----------
def test_thin_airfoil_2412():
    t = thin_airfoil.thin_airfoil("2412")
    assert t["alpha_L0_deg"] == pytest.approx(-2.08, abs=0.05)
    assert t["cm_c4"] == pytest.approx(-0.053, abs=0.003)


# ---------- lifting line ----------
def test_elliptic_wing_is_ideal():
    w = wing.Wing(span=10, root_chord=1.0, elliptic=True)
    r = wing.solve(w, 5.0)
    AR = w.aspect_ratio
    a = 2 * np.pi / (1 + 2 * np.pi / (np.pi * AR))
    assert r.e == pytest.approx(1.0, abs=1e-3)
    assert r.CL == pytest.approx(a * np.radians(5), rel=1e-3)
    assert r.CDi == pytest.approx(r.CL**2 / (np.pi * AR), rel=1e-3)


def test_rectangular_wing_efficiency():
    # AR 6 rectangular wing: e ~ 0.95 (Anderson, Fig. 5.20)
    w = wing.Wing(span=6, root_chord=1.0)
    assert 0.92 < wing.solve(w, 5.0).e < 0.98


def test_taper_04_is_near_elliptic():
    w = wing.Wing(span=8, root_chord=1.0, taper=0.4)
    assert wing.solve(w, 5.0).e > 0.98


# ---------- rotor ----------
def test_hover_rotor_physical():
    prop = rotor.Rotor.from_prop_pitch(0.254, 0.1143)  # 10x4.5 inch
    r = rotor.solve(prop, 6000)
    assert r.thrust > 0 and r.power > 0
    assert 0.35 < r.figure_of_merit < 0.85
    # thrust scales ~ rpm^2
    r2 = rotor.solve(prop, 12000)
    assert r2.thrust / r.thrust == pytest.approx(4.0, rel=0.1)


def test_rpm_for_thrust_roundtrip():
    prop = rotor.Rotor.from_prop_pitch(0.254, 0.1143)
    rpm = rotor.rpm_for_thrust(prop, 5.0)
    assert rotor.solve(prop, rpm).thrust == pytest.approx(5.0, rel=0.02)


def test_propeller_efficiency_bounded():
    prop = rotor.Rotor.from_prop_pitch(0.254, 0.1524)
    r = rotor.solve(prop, 8000, V_axial=10.0)
    assert 0.3 < r.efficiency < 0.9


# ---------- compressible ----------
def test_normal_shock_m2():
    s = compressible.normal_shock(2.0)
    assert s["M2"] == pytest.approx(0.5774, abs=1e-4)
    assert s["p2_p1"] == pytest.approx(4.5, abs=1e-6)
    assert s["p02_p01"] == pytest.approx(0.7209, abs=1e-4)


def test_isentropic_area_ratio():
    assert compressible.isentropic(2.0)["A_Astar"] == pytest.approx(1.6875, abs=1e-4)


def test_oblique_shock_weak():
    assert compressible.oblique_shock_beta(2.0, 10.0) == pytest.approx(39.31, abs=0.05)


def test_critical_mach_naca0012():
    # Cp_min ~ -0.43 at 0 deg -> M_crit ~ 0.72-0.74
    assert 0.70 < compressible.critical_mach(-0.43) < 0.76


# ---------- boundary layer ----------
def test_skin_friction_values():
    assert bl.CF_laminar(1e6) == pytest.approx(1.328e-3, rel=1e-6)
    assert bl.CF_turbulent(1e7) == pytest.approx(2.99e-3, rel=0.01)


def test_first_cell_height_order():
    h = bl.first_cell_height(1.0, U=1.0, L=1.0, nu=1 / 6e6)
    assert 1e-6 < h < 1e-5
