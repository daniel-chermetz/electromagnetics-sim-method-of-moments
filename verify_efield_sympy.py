#!/usr/bin/env python3
"""
Symbolic (SymPy) verification of `getEFieldBySourceSegAtTargetPoint` in EmSimServicec.js.

Derives the full 3D complex electric field vector E(r2) = (Ex, Ey, Ez) from first
principles using SymPy:
  1. Retarded magnetic vector potential (e^{+j*omega*t} phasor convention):
       A(r2) = (u0 / (4*pi)) * (Ir + j*Ii) * J_hat * exp(-j*k*R) / R
  2. Lorenz gauge:
       div(A) + u0 * e0 * dV/dt = 0   =>   V = -div(A) / (j * omega * u0 * e0)
  3. Electric field:
       E(r2) = -grad(V) - dA/dt = -grad(V) - j * omega * A

Compares all 6 returned components [Re(Ex), Im(Ex), Re(Ey), Im(Ey), Re(Ez), Im(Ez)]
directly against the live JavaScript function in EmSimServicec.js (executed via Node.js)
across structured orientations/regimes, far-field Hertzian dipole physics checks,
and 150 random 3D positions, orientations, frequencies, and complex currents.
"""

import json
import math
import subprocess
import sys
from pathlib import Path

import mpmath as mp
import numpy as np
import sympy as sp

# Exact SI constants matching EmSimServicec.js (lines 10-12)
JS_C = 299792458.0
JS_U0 = 4.0 * math.pi * 1e-7
JS_E0 = 1.0 / (JS_U0 * JS_C * JS_C)

MP_DPS = 50

COMPONENT_NAMES = [
    "Re(Ex)", "Im(Ex)",
    "Re(Ey)", "Im(Ey)",
    "Re(Ez)", "Im(Ez)",
]


def build_symbolic_efield_model():
    """Construct (Ex, Ey, Ez) symbolically from A, Lorenz gauge, and E = -grad V - j*w*A."""
    x1, y1, z1 = sp.symbols("x1 y1 z1", real=True)
    x2, y2, z2 = sp.symbols("x2 y2 z2", real=True)
    jx, jy, jz = sp.symbols("jx jy jz", real=True)  # unit source direction
    Ir, Ii = sp.symbols("Ir Ii", real=True)         # complex current phasor Ir + j*Ii
    f, c_sym, e0_sym, u0_sym = sp.symbols("f c e0 u0", positive=True)

    omega = 2 * sp.pi * f
    k = omega / c_sym
    R = sp.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2 + (z2 - z1) ** 2)

    # Retarded Green's function for e^{+j*omega*t}
    G = sp.exp(-sp.I * k * R) / R

    I_phasor = Ir + sp.I * Ii
    prefactor = u0_sym / (4 * sp.pi)
    Ax = prefactor * I_phasor * jx * G
    Ay = prefactor * I_phasor * jy * G
    Az = prefactor * I_phasor * jz * G

    # Lorenz gauge: div(A) + j*omega*u0*e0*V = 0
    div_A = sp.diff(Ax, x2) + sp.diff(Ay, y2) + sp.diff(Az, z2)
    V = -div_A / (sp.I * omega * u0_sym * e0_sym)

    # Electric field: E = -grad(V) - j*omega*A
    Ex = -sp.diff(V, x2) - sp.I * omega * Ax
    Ey = -sp.diff(V, y2) - sp.I * omega * Ay
    Ez = -sp.diff(V, z2) - sp.I * omega * Az

    args = (x1, y1, z1, x2, y2, z2, jx, jy, jz, Ir, Ii, f, c_sym, e0_sym, u0_sym)
    fn_Ex = sp.lambdify(args, Ex, modules="mpmath")
    fn_Ey = sp.lambdify(args, Ey, modules="mpmath")
    fn_Ez = sp.lambdify(args, Ez, modules="mpmath")

    return (fn_Ex, fn_Ey, fn_Ez)


def eval_sympy_case(fns, tc):
    """Evaluate symbolic (Ex, Ey, Ez) at 50-digit mpmath precision."""
    fn_Ex, fn_Ey, fn_Ez = fns
    with mp.workdps(MP_DPS):
        v = [mp.mpf(x) for x in tc["sourceSegVector"]]
        norm = mp.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2)
        u = [c / norm for c in v]

        x1, y1, z1 = (mp.mpf(x) for x in tc["sourceSegCenterPoint"])
        x2, y2, z2 = (mp.mpf(x) for x in tc["targetPoint"])
        Ir = mp.mpf(tc["sourceRealCurrent"])
        Ii = mp.mpf(tc["sourceImagCurrent"])
        f = mp.mpf(tc["frequency"])
        c_mp = mp.mpf(JS_C)
        u0_mp = 4 * mp.pi * mp.mpf("1e-7")
        e0_mp = 1 / (u0_mp * c_mp * c_mp)

        args = (x1, y1, z1, x2, y2, z2, u[0], u[1], u[2], Ir, Ii, f, c_mp, e0_mp, u0_mp)
        ex = fn_Ex(*args)
        ey = fn_Ey(*args)
        ez = fn_Ez(*args)

        return [
            float(mp.re(ex)), float(mp.im(ex)),
            float(mp.re(ey)), float(mp.im(ey)),
            float(mp.re(ez)), float(mp.im(ez)),
        ]


def eval_js_cases(js_path: Path, cases: list[dict]) -> list[list[float]]:
    """Invoke live getEFieldBySourceSegAtTargetPoint in EmSimServicec.js via Node.js."""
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
  sim.getEFieldBySourceSegAtTargetPoint(
    tc.sourceSegCenterPoint,
    tc.sourceSegVector,
    tc.sourceRealCurrent,
    tc.sourceImagCurrent,
    tc.targetPoint,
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


def generate_test_cases(num_random: int = 150, seed: int = 123) -> list[dict]:
    """Generate structured orientation/regime/current cases plus random 3D cases."""
    rng = np.random.default_rng(seed)
    cases = [
        # Broadside along X, Y, Z with purely real / purely imag / mixed currents
        {
            "label": "broadside z-seg, pure real I=1",
            "sourceSegCenterPoint": [0.0, 0.0, 0.0],
            "sourceSegVector": [0.0, 0.0, 1.0],
            "sourceRealCurrent": 1.0,
            "sourceImagCurrent": 0.0,
            "targetPoint": [1.0, 0.0, 0.0],
            "frequency": 300e6,
        },
        {
            "label": "broadside y-seg, pure imag I=-2.5j",
            "sourceSegCenterPoint": [0.0, 0.0, 0.0],
            "sourceSegVector": [0.0, 0.4, 0.0],
            "sourceRealCurrent": 0.0,
            "sourceImagCurrent": -2.5,
            "targetPoint": [0.0, 0.0, 0.75],
            "frequency": 300e6,
        },
        {
            "label": "broadside x-seg, mixed I=-1.3+4.2j",
            "sourceSegCenterPoint": [0.2, -0.5, 0.1],
            "sourceSegVector": [-3.0, 0.0, 0.0],
            "sourceRealCurrent": -1.3,
            "sourceImagCurrent": 4.2,
            "targetPoint": [0.2, 1.5, 0.1],
            "frequency": 150e6,
        },
        # End-fire (axial, theta=0) in near-field and far-field
        {
            "label": "end-fire z-seg, near field (0.05 lambda)",
            "sourceSegCenterPoint": [0.0, 0.0, 0.0],
            "sourceSegVector": [0.0, 0.0, 1.0],
            "sourceRealCurrent": 0.8,
            "sourceImagCurrent": -0.6,
            "targetPoint": [0.0, 0.0, 0.05],
            "frequency": 300e6,
        },
        {
            "label": "end-fire z-seg, far field (50 lambda)",
            "sourceSegCenterPoint": [0.0, 0.0, 0.0],
            "sourceSegVector": [0.0, 0.0, 1.0],
            "sourceRealCurrent": 1.0,
            "sourceImagCurrent": 0.5,
            "targetPoint": [0.0, 0.0, 50.0],
            "frequency": 300e6,
        },
        # 45-degree oblique observation in far field (for Hertzian dipole check)
        {
            "label": "oblique 45-deg far field (100 lambda)",
            "sourceSegCenterPoint": [0.0, 0.0, 0.0],
            "sourceSegVector": [0.0, 0.0, 1.0],
            "sourceRealCurrent": 1.2,
            "sourceImagCurrent": -0.7,
            "targetPoint": [70.71067811865476, 0.0, 70.71067811865476],
            "frequency": 300e6,
        },
        # Diagonal segment orientation in near-field (kR << 1)
        {
            "label": "diagonal seg, very near field (kR << 1)",
            "sourceSegCenterPoint": [0.1, -0.2, 0.3],
            "sourceSegVector": [0.7, -1.1, 0.4],
            "sourceRealCurrent": -0.02,
            "sourceImagCurrent": 0.05,
            "targetPoint": [0.102, -0.201, 0.3015],
            "frequency": 30e6,
        },
        # Zero current edge case
        {
            "label": "zero current I = 0 + 0j",
            "sourceSegCenterPoint": [0.0, 0.0, 0.0],
            "sourceSegVector": [1.0, 2.0, 3.0],
            "sourceRealCurrent": 0.0,
            "sourceImagCurrent": 0.0,
            "targetPoint": [0.5, -0.4, 0.8],
            "frequency": 500e6,
        },
    ]

    # 150 random 3D cases across 0.5 MHz to 10 GHz, 0.003*lambda to 20*lambda, arbitrary currents
    for i in range(num_random):
        freq = float(10 ** rng.uniform(math.log10(0.5e6), math.log10(10e9)))
        wavelength = JS_C / freq

        dist = float(wavelength * (10 ** rng.uniform(-2.5, 1.3)))
        direction = rng.normal(size=3)
        direction /= np.linalg.norm(direction)

        p1 = rng.uniform(-2.0, 2.0, size=3) * wavelength
        p2 = p1 + dist * direction

        # Arbitrary non-unit 3D segment vector
        v = rng.normal(size=3) * rng.uniform(0.05, 10.0)

        # Wide variety of real & imaginary currents (including pure real, pure imag, mixed, +/-)
        cur_mag = float(10 ** rng.uniform(-3.0, 1.5))
        if i % 10 == 0:
            ir, ii = cur_mag * rng.choice([-1.0, 1.0]), 0.0
        elif i % 10 == 1:
            ir, ii = 0.0, cur_mag * rng.choice([-1.0, 1.0])
        else:
            phase = rng.uniform(0, 2 * math.pi)
            ir = cur_mag * math.cos(phase)
            ii = cur_mag * math.sin(phase)

        cases.append({
            "label": f"random #{i + 1}",
            "sourceSegCenterPoint": p1.tolist(),
            "sourceSegVector": v.tolist(),
            "sourceRealCurrent": float(ir),
            "sourceImagCurrent": float(ii),
            "targetPoint": p2.tolist(),
            "frequency": freq,
        })

    return cases


def check_far_field_hertzian_physics(tc, js_val):
    """Verify JS E-field matches textbook Hertzian dipole far-field formula & transversality."""
    p1 = np.array(tc["sourceSegCenterPoint"], dtype=float)
    p2 = np.array(tc["targetPoint"], dtype=float)
    r_vec = p2 - p1
    R = np.linalg.norm(r_vec)
    r_hat = r_vec / R

    v = np.array(tc["sourceSegVector"], dtype=float)
    j_hat = v / np.linalg.norm(v)
    I = complex(tc["sourceRealCurrent"], tc["sourceImagCurrent"])
    w = 2 * math.pi * tc["frequency"]
    k = w / JS_C

    E_js = np.array([
        complex(js_val[0], js_val[1]),
        complex(js_val[2], js_val[3]),
        complex(js_val[4], js_val[5]),
    ])
    # Exact far-field asymptotic: E_far = (j*w*u0*I / 4pi) * (exp(-jkR)/R) * ((J_hat·r_hat)*r_hat - J_hat)
    E_far = (1j * w * JS_U0 * I / (4 * math.pi)) * (np.exp(-1j * k * R) / R) * (np.dot(j_hat, r_hat) * r_hat - j_hat)

    rel_err = np.linalg.norm(E_js - E_far) / np.linalg.norm(E_far)
    radial_ratio = abs(np.dot(E_js, r_hat)) / np.linalg.norm(E_js)
    return rel_err, radial_ratio


def main():
    js_path = Path(__file__).resolve().parent / "EmSimServicec.js"
    if not js_path.exists():
        print(f"ERROR: Could not find {js_path}", file=sys.stderr)
        sys.exit(1)

    print("1. Building symbolic 3D SymPy model (Ex, Ey, Ez) from A, Lorenz gauge, and E = -grad V - j*w*A...")
    fns = build_symbolic_efield_model()

    print("2. Generating test cases and running EmSimServicec.js via Node.js...")
    cases = generate_test_cases(num_random=150, seed=123)
    js_results = eval_js_cases(js_path, cases)

    print(f"3. Comparing SymPy ({MP_DPS}-digit mpmath) vs EmSimServicec.js across {len(cases)} test cases...\n")

    sym_results = [eval_sympy_case(fns, tc) for tc in cases]

    max_vec_rel_err = 0.0
    worst_vec_idx = 0
    max_comp_rel_err = np.zeros(6)
    max_comp_abs_err = np.zeros(6)
    worst_comp_idx = np.zeros(6, dtype=int)
    failures = []

    vec_rtol = 1e-11
    # Per-component tolerance normalized against |E| to handle near-zero orthogonal components cleanly
    comp_vs_norm_rtol = 1e-11

    for idx, (tc, js_val, sym_val) in enumerate(zip(cases, js_results, sym_results)):
        js_arr = np.asarray(js_val, dtype=float)
        sym_arr = np.asarray(sym_val, dtype=float)

        E_js = np.array([complex(js_arr[0], js_arr[1]), complex(js_arr[2], js_arr[3]), complex(js_arr[4], js_arr[5])])
        E_sym = np.array([complex(sym_arr[0], sym_arr[1]), complex(sym_arr[2], sym_arr[3]), complex(sym_arr[4], sym_arr[5])])

        e_norm = float(np.linalg.norm(E_sym))
        abs_err = np.abs(js_arr - sym_arr)

        if e_norm == 0.0:
            vec_rel = float(np.linalg.norm(E_js - E_sym))
            comp_rel_norm = abs_err
        else:
            vec_rel = float(np.linalg.norm(E_js - E_sym) / e_norm)
            comp_rel_norm = abs_err / e_norm

        if vec_rel > max_vec_rel_err:
            max_vec_rel_err = vec_rel
            worst_vec_idx = idx

        for c_i in range(6):
            if abs_err[c_i] > max_comp_abs_err[c_i]:
                max_comp_abs_err[c_i] = abs_err[c_i]
            if comp_rel_norm[c_i] > max_comp_rel_err[c_i]:
                max_comp_rel_err[c_i] = comp_rel_norm[c_i]
                worst_comp_idx[c_i] = idx

        if vec_rel > vec_rtol or np.max(comp_rel_norm) > comp_vs_norm_rtol:
            failures.append((idx, tc["label"], js_arr, sym_arr, vec_rel))

    # Print sample comparisons
    sample_indices = list(range(8)) + [8, 9, 10]
    print("Sample comparisons (JS vs SymPy):")
    print("-" * 105)
    for idx in sample_indices:
        tc = cases[idx]
        js_arr = np.asarray(js_results[idx], dtype=float)
        sym_arr = np.asarray(sym_results[idx], dtype=float)
        E_js = np.array([complex(js_arr[0], js_arr[1]), complex(js_arr[2], js_arr[3]), complex(js_arr[4], js_arr[5])])
        E_sym = np.array([complex(sym_arr[0], sym_arr[1]), complex(sym_arr[2], sym_arr[3]), complex(sym_arr[4], sym_arr[5])])
        e_norm = float(np.linalg.norm(E_sym))
        v_rel = float(np.linalg.norm(E_js - E_sym) / e_norm) if e_norm > 0 else float(np.linalg.norm(E_js))
        print(f"[{idx:3d}] {tc['label']} (f={tc['frequency']:.3e} Hz, I={tc['sourceRealCurrent']:.3g}{tc['sourceImagCurrent']:+.3g}j)  vec_rel={v_rel:.3e}")
        for axis, o in [("Ex", 0), ("Ey", 2), ("Ez", 4)]:
            print(
                f"      {axis}: JS = ({js_arr[o]: .12e}, {js_arr[o+1]: .12e}j) | "
                f"SymPy = ({sym_arr[o]: .12e}, {sym_arr[o+1]: .12e}j)"
            )
    print("-" * 105)

    # Far-field Hertzian dipole sanity check on case #5 (100 lambda oblique 45 deg)
    ff_rel, ff_radial = check_far_field_hertzian_physics(cases[5], js_results[5])
    print("\nFar-field Hertzian dipole sanity check (case #5, R = 100 lambda, theta = 45 deg):")
    print(f"  ||E_JS - E_far_textbook|| / ||E_far_textbook|| = {ff_rel:.3e}  (expected O(1/kR) ~ {1/(2*math.pi*100):.3e})")
    print(f"  |E_JS · r_hat| / ||E_JS|| (transversality)     = {ff_radial:.3e}  (expected O(1/kR) ~ {1/(2*math.pi*100):.3e})")

    # Broadside pure-axis symmetry checks (case #0: z-seg observed on x-axis => Ex == 0, Ey == 0)
    js_bs = js_results[0]
    bs_transverse_leak = max(abs(js_bs[0]), abs(js_bs[1]), abs(js_bs[2]), abs(js_bs[3]))
    print(f"  Broadside symmetry (z-seg on x-axis -> max |Ex, Ey|): {bs_transverse_leak:.3e}")

    # End-fire symmetry check (case #4: z-seg observed on z-axis => Ex == 0, Ey == 0, Ez pure radial 1/R^2+1/R^3)
    js_ef = js_results[4]
    ef_transverse_leak = max(abs(js_ef[0]), abs(js_ef[1]), abs(js_ef[2]), abs(js_ef[3]))
    print(f"  End-fire symmetry  (z-seg on z-axis -> max |Ex, Ey|): {ef_transverse_leak:.3e}")

    print("\nError summary across all 6 returned components (normalized by ||E||):")
    for c_i, name in enumerate(COMPONENT_NAMES):
        w_idx = worst_comp_idx[c_i]
        print(
            f"  [{c_i}] {name:8s}: "
            f"max_abs_err = {max_comp_abs_err[c_i]:.3e}, "
            f"max_err/||E|| = {max_comp_rel_err[c_i]:.3e} (case #{w_idx}: {cases[w_idx]['label']})"
        )
    print(
        f"  Full 3D complex vector ||E_JS - E_SymPy|| / ||E_SymPy||: "
        f"max_rel_err = {max_vec_rel_err:.3e} (case #{worst_vec_idx}: {cases[worst_vec_idx]['label']})"
    )

    print()
    if failures:
        print(f"RESULT: FAILED ({len(failures)} / {len(cases)} cases exceeded vec_rtol={vec_rtol})")
        for idx, label, js_arr, sym_arr, vec_rel in failures[:10]:
            print(f"  FAIL case #{idx} ({label}): vec_rel={vec_rel:.3e}")
            print(f"    JS:    {js_arr}")
            print(f"    SymPy: {sym_arr}")
        sys.exit(1)
    else:
        print(f"RESULT: ALL {len(cases)} CASES PASSED! (max_vec_rel={max_vec_rel_err:.3e} <= {vec_rtol})")


if __name__ == "__main__":
    main()
