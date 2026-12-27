#!/usr/bin/env python3
"""
Symbolic (SymPy) verification of `getInfluenceOfSourceSeg1OnTargetSeg2` in EmSimServicec.js.

Derives the tangential electric field E · u_target from first principles using SymPy:
  1. Retarded magnetic vector potential (e^{+j*omega*t} phasor convention):
       A(r2) = (u0 / (4*pi)) * I * J_hat * exp(-j*k*R) / R
  2. Lorenz gauge:
       div(A) + u0 * e0 * dV/dt = 0   =>   V = -div(A) / (j * omega * u0 * e0)
  3. Electric field:
       E = -grad(V) - dA/dt = -grad(V) - j * omega * A
  4. Tangential projection onto target segment unit vector u_hat:
       E_tan = E · u_hat

Evaluates the resulting symbolic expression on random 3D segment geometries and
frequencies, and compares directly against the actual JavaScript implementation
in EmSimServicec.js executed via Node.js.
"""

import json
import math
import subprocess
import sys
from pathlib import Path

import mpmath as mp
import numpy as np
import sympy as sp

# Exact physical constants as defined in EmSimServicec.js (lines 10-12)
JS_C = 299792458.0
JS_U0 = 4.0 * math.pi * 1e-7
JS_E0 = 1.0 / (JS_U0 * JS_C * JS_C)

# High precision for evaluating the symbolic reference without float64 cancellation
MP_DPS = 50

COMPONENT_NAMES = [
    "Re(E_tan) from Re(I)=1",
    "Re(E_tan) from Im(I)=1",
    "Im(E_tan) from Re(I)=1",
    "Im(E_tan) from Im(I)=1",
]


def build_symbolic_model():
    """Construct E_tan symbolically directly from A, Lorenz gauge, and E = -grad V - dA/dt."""
    x1, y1, z1 = sp.symbols("x1 y1 z1", real=True)
    x2, y2, z2 = sp.symbols("x2 y2 z2", real=True)
    jx, jy, jz = sp.symbols("jx jy jz", real=True)  # source unit vector
    ux, uy, uz = sp.symbols("ux uy uz", real=True)  # target unit vector
    f, c_sym, e0_sym, u0_sym = sp.symbols("f c e0 u0", positive=True)
    Ir, Ii = sp.symbols("Ir Ii", real=True)

    omega = 2 * sp.pi * f
    k = omega / c_sym
    R = sp.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2 + (z2 - z1) ** 2)

    # Retarded scalar Green's function for e^{+j*omega*t} phasors
    G = sp.exp(-sp.I * k * R) / R

    # Magnetic vector potential A from complex current phasor I = Ir + j*Ii along J_hat
    I_phasor = Ir + sp.I * Ii
    prefactor = u0_sym / (4 * sp.pi)
    Ax = prefactor * I_phasor * jx * G
    Ay = prefactor * I_phasor * jy * G
    Az = prefactor * I_phasor * jz * G

    # Lorenz gauge: div(A) + j*omega*u0*e0*V = 0  (derivatives wrt observation point r2)
    div_A = sp.diff(Ax, x2) + sp.diff(Ay, y2) + sp.diff(Az, z2)
    V = -div_A / (sp.I * omega * u0_sym * e0_sym)

    # Electric field: E = -grad(V) - j*omega*A
    Ex = -sp.diff(V, x2) - sp.I * omega * Ax
    Ey = -sp.diff(V, y2) - sp.I * omega * Ay
    Ez = -sp.diff(V, z2) - sp.I * omega * Az

    # Tangential projection along target segment unit vector
    E_tan = Ex * ux + Ey * uy + Ez * uz

    E_from_real_I = E_tan.subs({Ir: 1, Ii: 0})
    E_from_imag_I = E_tan.subs({Ir: 0, Ii: 1})

    args = (x1, y1, z1, x2, y2, z2, jx, jy, jz, ux, uy, uz, f, c_sym, e0_sym, u0_sym)
    fn_real_I = sp.lambdify(args, E_from_real_I, modules="mpmath")
    fn_imag_I = sp.lambdify(args, E_from_imag_I, modules="mpmath")

    symbols = {
        "x1": x1, "y1": y1, "z1": z1,
        "x2": x2, "y2": y2, "z2": z2,
        "jx": jx, "jy": jy, "jz": jz,
        "ux": ux, "uy": uy, "uz": uz,
        "f": f, "c": c_sym, "e0": e0_sym, "u0": u0_sym,
        "omega": omega, "k": k, "R": R,
    }
    return E_from_real_I, E_from_imag_I, fn_real_I, fn_imag_I, symbols


def eval_sympy_case(fn_real_I, fn_imag_I, tc, c_val=JS_C, e0_val=None, u0_val=None):
    """Evaluate the SymPy symbolic expressions at 50-digit precision via mpmath."""
    with mp.workdps(MP_DPS):
        # Convert exact IEEE-754 float64 inputs so both JS and SymPy see identical input values
        v1 = [mp.mpf(x) for x in tc["sourceSegVector"]]
        v2 = [mp.mpf(x) for x in tc["targetSegVector"]]
        n1 = mp.sqrt(v1[0] ** 2 + v1[1] ** 2 + v1[2] ** 2)
        n2 = mp.sqrt(v2[0] ** 2 + v2[1] ** 2 + v2[2] ** 2)
        u1 = [c / n1 for c in v1]
        u2 = [c / n2 for c in v2]

        x1, y1, z1 = (mp.mpf(x) for x in tc["sourceSegCenterPoint"])
        x2, y2, z2 = (mp.mpf(x) for x in tc["targetSegInfluencePoint"])
        f = mp.mpf(tc["frequency"])
        c_mp = mp.mpf(c_val)
        u0_mp = (4 * mp.pi * mp.mpf("1e-7")) if u0_val is None else mp.mpf(u0_val)
        e0_mp = (1 / (u0_mp * c_mp * c_mp)) if e0_val is None else mp.mpf(e0_val)

        args = (
            x1, y1, z1,
            x2, y2, z2,
            u1[0], u1[1], u1[2],
            u2[0], u2[1], u2[2],
            f, c_mp, e0_mp, u0_mp,
        )
        e_from_real = fn_real_I(*args)
        e_from_imag = fn_imag_I(*args)

        return [
            float(mp.re(e_from_real)),
            float(mp.re(e_from_imag)),
            float(mp.im(e_from_real)),
            float(mp.im(e_from_imag)),
        ]


def eval_js_cases(js_path: Path, cases: list[dict]) -> list[list[float]]:
    """Invoke the actual getInfluenceOfSourceSeg1OnTargetSeg2 in EmSimServicec.js via Node.js."""
    node_runner = r"""
const fs = require("fs");
const vm = require("vm");
const code = fs.readFileSync(process.argv[1], "utf8");
const sandbox = {
  Math,
  console,
  wireService: {
    radiusFactor: 0.001,
    updateWiresOnFrequencyChange() {},
  },
};
vm.runInNewContext(code, sandbox);
const sim = new sandbox.ElectromagneticSimulationService();
const cases = JSON.parse(fs.readFileSync(0, "utf8"));
const results = cases.map((tc) =>
  sim.getInfluenceOfSourceSeg1OnTargetSeg2(
    tc.sourceSegVector,
    tc.sourceSegCenterPoint,
    tc.targetSegVector,
    tc.targetSegInfluencePoint,
    tc.frequency
  )
);
process.stdout.write(JSON.stringify(results));
"""
    proc = subprocess.run(
        ["node", "-e", node_runner, str(js_path)],
        input=json.dumps(cases),
        text=True,
        capture_output=True,
        check=True,
    )
    return json.loads(proc.stdout)


def generate_test_cases(num_random: int = 100, seed: int = 42) -> list[dict]:
    """Generate a mix of structured edge cases and random 3D geometries across scales."""
    rng = np.random.default_rng(seed)
    cases = []

    # Structured / special cases
    cases.append({
        "label": "parallel-z (same-wire geometry)",
        "sourceSegVector": [0.0, 0.0, 1.0],
        "sourceSegCenterPoint": [0.0, 0.0, 0.0],
        "targetSegVector": [0.0, 0.0, 1.0],
        "targetSegInfluencePoint": [0.001, 0.0, 0.25],
        "frequency": 300e6,
    })
    cases.append({
        "label": "broadside parallel-y",
        "sourceSegVector": [0.0, 2.5, 0.0],
        "sourceSegCenterPoint": [0.0, 0.0, 0.0],
        "targetSegVector": [0.0, -0.4, 0.0],
        "targetSegInfluencePoint": [0.5, 0.0, 0.0],
        "frequency": 300e6,
    })
    cases.append({
        "label": "orthogonal segments (x -> y, non-zero offset)",
        "sourceSegVector": [1.0, 0.0, 0.0],
        "sourceSegCenterPoint": [0.1, -0.2, 0.3],
        "targetSegVector": [0.0, 1.0, 0.0],
        "targetSegInfluencePoint": [0.6, 0.4, -0.1],
        "frequency": 150e6,
    })
    cases.append({
        "label": "very near field (kR << 1)",
        "sourceSegVector": [0.3, -0.7, 0.5],
        "sourceSegCenterPoint": [0.0, 0.0, 0.0],
        "targetSegVector": [-0.4, 0.2, 0.8],
        "targetSegInfluencePoint": [1e-3, -2e-3, 1.5e-3],
        "frequency": 30e6,
    })
    cases.append({
        "label": "far field (kR >> 1)",
        "sourceSegVector": [1.2, 0.4, -0.9],
        "sourceSegCenterPoint": [-5.0, 2.0, 1.0],
        "targetSegVector": [0.5, -1.1, 0.3],
        "targetSegInfluencePoint": [15.0, -8.0, 12.0],
        "frequency": 2.4e9,
    })

    # Random 3D cases spanning MHz to GHz, near-field to far-field, non-unit vectors
    for i in range(num_random):
        freq = float(10 ** rng.uniform(6.0, 9.5))  # 1 MHz to ~3.16 GHz
        wavelength = JS_C / freq

        # Sample distances logarithmically from 0.002*lambda to 5*lambda
        dist = float(wavelength * (10 ** rng.uniform(-2.7, 0.7)))
        direction = rng.normal(size=3)
        direction /= np.linalg.norm(direction)

        p1 = rng.uniform(-2.0, 2.0, size=3) * wavelength
        p2 = p1 + dist * direction

        # Non-unit arbitrary 3D vectors to also test normalization
        v1 = rng.normal(size=3) * rng.uniform(0.1, 10.0)
        v2 = rng.normal(size=3) * rng.uniform(0.1, 10.0)

        cases.append({
            "label": f"random #{i + 1}",
            "sourceSegVector": v1.tolist(),
            "sourceSegCenterPoint": p1.tolist(),
            "targetSegVector": v2.tolist(),
            "targetSegInfluencePoint": p2.tolist(),
            "frequency": freq,
        })

    return cases


def verify_pocklington_identity(E_from_real_I, symbols):
    """
    Symbolically verify that for two parallel z-directed segments separated by
    radial distance `a` and axial distance `dz`, j * omega * e0 * E_tan reduces
    to the exact Pocklington kernel used in `getInfluenceMatrixOfAllSegmentsOnAllSegmentsInSameWire`:
        K(R) = exp(-j*k*R) / (4*pi*R^5) * [(1 + j*k*R)*(2*R^2 - 3*a^2) + (k*a*R)^2]
    assuming c = 1 / sqrt(u0 * e0).
    """
    a, dz = sp.symbols("a dz", positive=True)
    u0_s, e0_s, c_s, k_s, omega_s = (
        symbols["u0"], symbols["e0"], symbols["c"], symbols["k"], symbols["omega"]
    )

    # Substitute parallel z-directed geometry and exact speed of light c = 1/sqrt(u0*e0)
    subs_map = {
        symbols["x1"]: 0, symbols["y1"]: 0, symbols["z1"]: 0,
        symbols["x2"]: a, symbols["y2"]: 0, symbols["z2"]: dz,
        symbols["jx"]: 0, symbols["jy"]: 0, symbols["jz"]: 1,
        symbols["ux"]: 0, symbols["uy"]: 0, symbols["uz"]: 1,
    }
    E_parallel = E_from_real_I.subs(subs_map)
    lhs = (sp.I * omega_s * e0_s * E_parallel).subs(c_s, 1 / sp.sqrt(u0_s * e0_s))

    R_p = sp.sqrt(a**2 + dz**2)
    beta = omega_s * sp.sqrt(u0_s * e0_s)
    A_pock = 2 * R_p**2 - 3 * a**2 + (beta * a * R_p) ** 2
    B_pock = beta * (2 * R_p**3 - 3 * a**2 * R_p)
    rhs = (A_pock + sp.I * B_pock) * sp.exp(-sp.I * beta * R_p) / (4 * sp.pi * R_p**5)

    diff = sp.simplify(lhs - rhs)
    return diff == 0, diff


def main():
    js_path = Path(__file__).resolve().parent / "EmSimServicec.js"
    if not js_path.exists():
        print(f"ERROR: Could not find {js_path}", file=sys.stderr)
        sys.exit(1)

    print("1. Building symbolic SymPy model from Maxwell/potential equations...")
    E_from_real_I, E_from_imag_I, fn_real_I, fn_imag_I, symbols = build_symbolic_model()

    print("2. Checking symbolic reduction to Pocklington kernel (collinear/parallel wire)...")
    pock_ok, pock_diff = verify_pocklington_identity(E_from_real_I, symbols)
    print(f"   Symbolic identity (j*w*e0*E_z == Pocklington kernel): {'EXACT MATCH (diff == 0)' if pock_ok else f'MISMATCH: {pock_diff}'}")

    print("3. Generating test cases and running EmSimServicec.js via Node.js...")
    cases = generate_test_cases(num_random=100, seed=42)
    js_results = eval_js_cases(js_path, cases)

    print(f"4. Comparing SymPy ({MP_DPS}-digit mpmath) vs EmSimServicec.js across {len(cases)} test cases...\n")

    max_abs_err = np.zeros(4)
    max_rel_err = np.zeros(4)
    worst_case_idx = np.zeros(4, dtype=int)
    max_phasor_rel_err = 0.0
    worst_phasor_idx = 0
    failures = []
    # Component-wise tolerance accounts for expected float64 cancellation in Re(E) when kR << 1
    # (where |Im(E)| / |Re(E)| can exceed 1e8), while phasor relative error checks full float64 precision.
    comp_rtol = 1e-9
    phasor_rtol = 1e-12

    sym_results = [eval_sympy_case(fn_real_I, fn_imag_I, tc) for tc in cases]

    for idx, (tc, js_val, sym_val) in enumerate(zip(cases, js_results, sym_results)):
        js_arr = np.asarray(js_val, dtype=float)
        sym_arr = np.asarray(sym_val, dtype=float)

        abs_err = np.abs(js_arr - sym_arr)
        denom = np.maximum(np.abs(sym_arr), 1e-30)
        rel_err = abs_err / denom

        # Complex phasor relative errors for I=1 and I=j
        e_js_r = complex(js_arr[0], js_arr[2])
        e_sym_r = complex(sym_arr[0], sym_arr[2])
        e_js_i = complex(js_arr[1], js_arr[3])
        e_sym_i = complex(sym_arr[1], sym_arr[3])
        phasor_rel = max(
            abs(e_js_r - e_sym_r) / max(abs(e_sym_r), 1e-30),
            abs(e_js_i - e_sym_i) / max(abs(e_sym_i), 1e-30),
        )
        if phasor_rel > max_phasor_rel_err:
            max_phasor_rel_err = phasor_rel
            worst_phasor_idx = idx

        for c_i in range(4):
            if abs_err[c_i] > max_abs_err[c_i]:
                max_abs_err[c_i] = abs_err[c_i]
            if rel_err[c_i] > max_rel_err[c_i]:
                max_rel_err[c_i] = rel_err[c_i]
                worst_case_idx[c_i] = idx

        if np.max(rel_err) > comp_rtol or phasor_rel > phasor_rtol:
            failures.append((idx, tc["label"], js_arr, sym_arr, abs_err, rel_err, phasor_rel))

    # Show first 5 structured cases + 3 random cases side-by-side
    sample_indices = list(range(5)) + [5, 6, 7]
    print("Sample comparisons (JS vs SymPy):")
    print("-" * 100)
    for idx in sample_indices:
        tc = cases[idx]
        js_arr = np.asarray(js_results[idx], dtype=float)
        sym_arr = np.asarray(sym_results[idx], dtype=float)
        rel = np.max(np.abs(js_arr - sym_arr) / np.maximum(np.abs(sym_arr), 1e-30))
        e_js_r = complex(js_arr[0], js_arr[2])
        e_sym_r = complex(sym_arr[0], sym_arr[2])
        p_rel = abs(e_js_r - e_sym_r) / max(abs(e_sym_r), 1e-30)
        print(f"[{idx:3d}] {tc['label']} (f={tc['frequency']:.3e} Hz)  comp_rel={rel:.3e}  phasor_rel={p_rel:.3e}")
        for c_i, name in enumerate(COMPONENT_NAMES):
            print(f"      {name:24s}: JS = {js_arr[c_i]: .15e} | SymPy = {sym_arr[c_i]: .15e}")
    print("-" * 100)

    print("\nError summary across all 4 returned components:")
    for c_i, name in enumerate(COMPONENT_NAMES):
        w_idx = worst_case_idx[c_i]
        print(
            f"  [{c_i}] {name:24s}: "
            f"max_abs_err = {max_abs_err[c_i]:.3e}, "
            f"max_rel_err = {max_rel_err[c_i]:.3e} (case #{w_idx}: {cases[w_idx]['label']})"
        )
    print(
        f"  Complex phasor |E_JS - E_SymPy| / |E_SymPy|: "
        f"max_rel_err = {max_phasor_rel_err:.3e} (case #{worst_phasor_idx}: {cases[worst_phasor_idx]['label']})"
    )

    # Also check how sensitive the JS parallel case is to c=3e8 vs c_exact=1/sqrt(u0*e0)
    tc_par = cases[0]
    js_par = np.asarray(js_results[0], dtype=float)
    w_par = 2 * math.pi * tc_par["frequency"]
    # What getInfluenceMatrixOfWire1OnWire2 does: j*w*e0*E = (Real_from_imag*w*e0) + j*(Real_from_real*w*e0)
    multiwire_re = js_par[1] * (w_par * JS_E0)
    multiwire_im = js_par[0] * (w_par * JS_E0)
    # What getInfluenceMatrixOfAllSegmentsOnAllSegmentsInSameWire does:
    a = 0.001
    dz = 0.25
    R = math.hypot(a, dz)
    beta = w_par / JS_C
    A_p = 2 * R**2 - 3 * a**2 + (beta * a * R) ** 2
    B_p = beta * (2 * R**3 - 3 * a**2 * R)
    samewire_re = (math.cos(beta * R) * A_p + math.sin(beta * R) * B_p) / (4 * math.pi * R**5)
    samewire_im = (B_p * math.cos(beta * R) - A_p * math.sin(beta * R)) / (4 * math.pi * R**5)
    c_from_u0_e0 = 1.0 / math.sqrt(JS_U0 * JS_E0)
    print("\nConsistency check: multi-wire formula (j*w*e0*E) vs same-wire Pocklington formula:")
    print(f"  Multi-wire (getInfluenceOfSourceSeg1OnTargetSeg2 * j*w*e0): {multiwire_re: .12e} + j*({multiwire_im: .12e})")
    print(f"  Same-wire  (Pocklington kernel with beta=w/c):              {samewire_re: .12e} + j*({samewire_im: .12e})")
    print(
        f"  Relative diff: Re={abs(multiwire_re - samewire_re)/abs(samewire_re):.3e}, "
        f"Im={abs(multiwire_im - samewire_im)/abs(samewire_im):.3e}"
    )
    print(
        f"  (Constants check: c={JS_C:.8e}, e0={JS_E0:.6e}, 1/sqrt(u0*e0)={c_from_u0_e0:.8e}, "
        f"diff={abs(JS_C - c_from_u0_e0)/c_from_u0_e0:.3e})"
    )

    print()
    if failures:
        print(
            f"RESULT: FAILED ({len(failures)} / {len(cases)} cases exceeded "
            f"comp_rtol={comp_rtol}, phasor_rtol={phasor_rtol})"
        )
        for idx, label, js_arr, sym_arr, abs_err, rel_err, phasor_rel in failures[:10]:
            print(
                f"  FAIL case #{idx} ({label}): max_comp_rel={np.max(rel_err):.3e}, "
                f"phasor_rel={phasor_rel:.3e}, max_abs={np.max(abs_err):.3e}"
            )
            print(f"    JS:    {js_arr}")
            print(f"    SymPy: {sym_arr}")
        sys.exit(1)
    else:
        print(
            f"RESULT: ALL {len(cases)} CASES PASSED! "
            f"(max_phasor_rel={max_phasor_rel_err:.3e} <= {phasor_rtol}, "
            f"max_comp_rel={np.max(max_rel_err):.3e} <= {comp_rtol})"
        )


if __name__ == "__main__":
    main()
