"""Fit the DLS-style resource table to the match engine.

  1. npx vite-node scripts/collectDls.ts 8000        -> /tmp/dls_data.json (E[runs remaining | overs left, wickets lost])
  2. python3 scripts/fitDls.py                        -> prints DLS_Z0 / DLS_B to paste into src/engine/dls.ts

Model: R(u, w) = Z0[w] * (1 - exp(-B[w] * u)), smoothed across wickets so sparse states stay sane.
Re-run whenever the ball model is re-calibrated.
"""
import json
import numpy as np
from scipy.optimize import least_squares

d = json.load(open('/tmp/dls_data.json'))
S = np.array(d['sum']); C = np.array(d['cnt'])
M = np.where(C > 0, S / np.maximum(C, 1), np.nan)
W = 10

def model(p, u, w):
    return p[w] * (1 - np.exp(-p[W + w] * u))

pts = [(u, w, M[u][w], C[u][w]) for u in range(1, 21) for w in range(W) if C[u][w] >= 25]

def res(p):
    r = [np.sqrt(c) * (model(p, u, w) - m) / 8.0 for u, w, m, c in pts]
    lam = 30.0
    for w in range(1, W - 1):
        r.append(lam * (p[w + 1] - 2 * p[w] + p[w - 1]) / 20.0)
        r.append(lam * (p[W + w + 1] - 2 * p[W + w] + p[W + w - 1]) * 50)
    return np.array(r)

p0 = np.array([230 - 18 * w for w in range(W)] + [0.06 + 0.02 * w for w in range(W)], float)
fit = least_squares(res, p0, bounds=([30] * W + [0.01] * W, [600] * W + [1.5] * W))
Z, B = fit.x[:W], fit.x[W:]
print('export const DLS_Z0: number[] = [' + ', '.join(f'{x:.1f}' for x in Z) + '];')
print('export const DLS_B: number[] = [' + ', '.join(f'{x:.3f}' for x in B) + '];')
