# -*- coding: utf-8 -*-
"""Lily-pad (荷叶式) platform distribution generator + geometric validation.

Pure geometry helpers (same shape-dict convention as gen_map_v3):
  circle: {"type": "circle", "cx", "cz", "r"}
  rect:   {"type": "rect", "cx", "cz", "w", "h", "rot"}
"""
import math
import random

GAP_MAX = 2.85          # max edge-to-edge gap a player can clear (RUN 7.5, JUMP 3.3m)
MIN_PAD_GAP = 0.32      # pads never merge into one long bridge
MIN_OBS_GAP = 0.22      # clearance to mechanisms / decks / high platforms
POOL_MARGIN = 0.10      # pads stay this far inside the pool rim

# varied pad specs: small pads more common; every area <= 4 m²
PAD_SPECS = [
    ("rect", (1.0, 1.0), 3.0),
    ("rect", (1.1, 1.1), 3.0),
    ("rect", (1.2, 1.2), 3.0),
    ("rect", (1.3, 1.3), 2.2),
    ("rect", (1.4, 1.4), 1.8),
    ("rect", (1.5, 1.5), 1.0),
    ("rect", (1.6, 1.6), 0.8),
    ("rect", (1.2, 1.0), 2.0),
    ("rect", (1.4, 1.0), 2.0),
    ("rect", (1.5, 1.1), 1.8),
    ("rect", (1.6, 1.1), 1.6),
    ("rect", (1.7, 1.2), 1.0),
    ("rect", (1.3, 1.5), 1.8),
    ("rect", (1.4, 1.7), 1.0),
    ("rect", (1.6, 1.3), 1.6),
    ("rect", (1.8, 1.2), 0.8),
    ("rect", (1.9, 1.3), 0.6),
    ("rect", (1.7, 1.7), 0.6),
    ("rect", (1.8, 1.6), 0.5),
    ("circle", 0.62, 2.0),
    ("circle", 0.70, 2.0),
    ("circle", 0.78, 1.8),
    ("circle", 0.86, 1.2),
    ("circle", 0.94, 0.8),
]


def rect_shape(x0, z0, x1, z1):
    return {"type": "rect", "cx": (x0 + x1) / 2, "cz": (z0 + z1) / 2, "w": x1 - x0, "h": z1 - z0, "rot": 0}


def circle_shape(cx, cz, r):
    return {"type": "circle", "cx": cx, "cz": cz, "r": r}


def shape_of(p):
    if p["type"] == "circle":
        return {"type": "circle", "cx": p["cx"], "cz": p["cz"], "r": p["r"]}
    return {"type": "rect", "cx": p["cx"], "cz": p["cz"], "w": p["w"], "h": p["h"], "rot": p.get("rot", 0)}


def area_of(p):
    return math.pi * p["r"] ** 2 if p["type"] == "circle" else p["w"] * p["h"]


def point_in(sh, x, z):
    dx = x - sh["cx"]
    dz = z - sh["cz"]
    if sh["type"] == "circle":
        return dx * dx + dz * dz <= sh["r"] ** 2 + 1e-9
    a = math.radians(-sh.get("rot", 0))
    c, s = math.cos(a), math.sin(a)
    lx = dx * c - dz * s
    lz = dx * s + dz * c
    return abs(lx) <= sh["w"] / 2 + 1e-9 and abs(lz) <= sh["h"] / 2 + 1e-9


def boundary(sh, n=48):
    if sh["type"] == "circle":
        r = sh["r"]
        return [(sh["cx"] + r * math.cos(2 * math.pi * i / n), sh["cz"] + r * math.sin(2 * math.pi * i / n)) for i in range(n)]
    w, h = sh["w"], sh["h"]
    rot = math.radians(sh.get("rot", 0))
    c, s = math.cos(rot), math.sin(rot)
    k = max(8, n // 4)
    cs = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
    pts = []
    for i in range(4):
        a = cs[i]
        b = cs[(i + 1) % 4]
        for j in range(k):
            t = j / k
            lx = a[0] + (b[0] - a[0]) * t
            lz = a[1] + (b[1] - a[1]) * t
            pts.append((sh["cx"] + lx * c - lz * s, sh["cz"] + lx * s + lz * c))
    return pts


def dist_point(sh, x, z):
    if sh["type"] == "circle":
        return max(0.0, math.hypot(x - sh["cx"], z - sh["cz"]) - sh["r"])
    dx = x - sh["cx"]
    dz = z - sh["cz"]
    a = math.radians(-sh.get("rot", 0))
    c, s = math.cos(a), math.sin(a)
    lx = dx * c - dz * s
    lz = dx * s + dz * c
    qx = max(abs(lx) - sh["w"] / 2, 0.0)
    qz = max(abs(lz) - sh["h"] / 2, 0.0)
    return math.hypot(qx, qz)


def shape_dist(a, b):
    if point_in(a, b["cx"], b["cz"]) or point_in(b, a["cx"], a["cz"]):
        return 0.0
    best = 1e9
    for p in boundary(a, 40):
        d = dist_point(b, p[0], p[1])
        if d < best:
            best = d
    for p in boundary(b, 40):
        d = dist_point(a, p[0], p[1])
        if d < best:
            best = d
    return best


def closest_points(a, b):
    """Approximate pair of closest points (one on each boundary)."""
    if point_in(a, b["cx"], b["cz"]):
        return (b["cx"], b["cz"]), (b["cx"], b["cz"])
    if point_in(b, a["cx"], a["cz"]):
        return (a["cx"], a["cz"]), (a["cx"], a["cz"])
    best = (1e9, (a["cx"], a["cz"]), (b["cx"], b["cz"]))
    for p in boundary(a, 40):
        d = dist_point(b, p[0], p[1])
        if d < best[0]:
            best = (d, p, p)
    # refine: nearest boundary point of b to that point
    pa = best[1]
    best2 = (1e9, pa, pa)
    for q in boundary(b, 48):
        d = math.hypot(pa[0] - q[0], pa[1] - q[1])
        if d < best2[0]:
            best2 = (d, pa, q)
    return best2[1], best2[2]


def inside_pool(shape, pool, margin=POOL_MARGIN):
    x0, z0, x1, z1 = pool
    for (x, z) in boundary(shape, 48):
        if not (x0 + margin <= x <= x1 - margin and z0 + margin <= z <= z1 - margin):
            return False
    return True


def can_place(shape, pool, obstacles, placed, extra_gap=0.0):
    if not inside_pool(shape, pool):
        return False
    for o in obstacles:
        if shape_dist(shape, o) < MIN_OBS_GAP + extra_gap:
            return False
    for p in placed:
        if shape_dist(shape, p) < MIN_PAD_GAP + extra_gap:
            return False
    return True


def _pick_spec(rng):
    weights = [s[2] for s in PAD_SPECS]
    kind, par, _ = rng.choices(PAD_SPECS, weights=weights, k=1)[0]
    if kind == "circle":
        return {"type": "circle", "r": par}
    w, h = par
    return {"type": "rect", "w": w, "h": h}


def gen_pads_for_pool(mod, pool, obstacles, fixed_shapes, seed, sx=3.35, sz=3.05):
    """Jittered staggered lattice covering the whole pool, retrying each site with
    progressively smaller jitter / pad so rim sites still fill."""
    rng = random.Random(seed)
    x0, z0, x1, z1 = pool
    W, D = x1 - x0, z1 - z0
    rim = 0.78
    nz = max(2, int(round((D - 2 * rim) / sz)) + 1)
    ez = (D - 2 * rim) / (nz - 1)
    nx = max(2, int(round((W - 2 * rim) / sx)) + 1)
    ex = (W - 2 * rim) / (nx - 1)
    placed = [dict(s) for s in fixed_shapes]
    row_shift = [rng.uniform(-0.28, 0.28) for _ in range(nz)]
    for r in range(nz):
        cz_row = z0 + rim + r * ez + row_shift[r]
        off = 0.5 if r % 2 else 0.0
        for c in range(nx + 1):
            cx0 = x0 + rim + (c + off) * ex
            if cx0 > x1 - rim + 0.3:
                continue
            for att in range(11):
                spec = _pick_spec(rng)
                jit = 0.46 * (0.3 + 0.7 * att / 10)
                cx = cx0 + rng.uniform(-jit, jit)
                cz = cz_row + rng.uniform(-jit * 0.85, jit * 0.85)
                if spec["type"] == "circle":
                    sh = {"type": "circle", "cx": cx, "cz": cz, "r": spec["r"]}
                else:
                    rot = rng.choice([-26, -20, -15, -10, -7, 0, 0, 7, 10, 15, 20, 26]) + rng.uniform(-3, 3)
                    sh = {"type": "rect", "cx": cx, "cz": cz, "w": spec["w"], "h": spec["h"], "rot": round(rot, 1)}
                if can_place(sh, pool, obstacles, placed):
                    placed.append(sh)
                    break
    return placed


def fill_holes(pool, pads, obstacles, rng, step=1.2, max_dist=1.12):
    """Any pool spot still far from stepping surfaces gets a small pad."""
    shapes = list(pads)
    x0, z0, x1, z1 = pool
    cands = []
    z = z0 + 0.5
    while z <= z1 - 0.49:
        x = x0 + 0.5
        while x <= x1 - 0.49:
            d = min(dist_point(s, x, z) for s in shapes)
            if d > max_dist:
                cands.append((d, x, z))
            x += step
        z += step
    cands.sort(reverse=True)
    added = 0
    for d, x, z in cands:
        if min(dist_point(s, x, z) for s in pads) <= max_dist:
            continue
        for spec in ({"type": "rect", "w": 1.2, "h": 1.2, "rot": round(rng.uniform(-18, 18), 1)},
                     {"type": "rect", "w": 1.0, "h": 1.0, "rot": 0},
                     {"type": "circle", "r": 0.62}):
            if spec["type"] == "circle":
                sh = {"type": "circle", "cx": x, "cz": z, "r": spec["r"]}
            else:
                sh = {"type": "rect", "cx": x, "cz": z, "w": spec["w"], "h": spec["h"], "rot": spec["rot"]}
            if can_place(sh, pool, obstacles, pads, extra_gap=-0.06):
                sh["bridge"] = True
                pads.append(sh)
                added += 1
                break
    return added


def build_graph(nodes, gap=GAP_MAX):
    n = len(nodes)
    adj = [set() for _ in range(n)]
    for i in range(n):
        for j in range(i + 1, n):
            if shape_dist(nodes[i]["sh"], nodes[j]["sh"]) <= gap + 1e-9:
                adj[i].add(j)
                adj[j].add(i)
    return adj


def components(n, adj, allowed=None):
    if allowed is None:
        allowed = set(range(n))
    seen = set()
    comps = []
    for s in range(n):
        if s in seen or s not in allowed:
            continue
        stack = [s]
        seen.add(s)
        comp = []
        while stack:
            u = stack.pop()
            comp.append(u)
            for v in adj[u]:
                if v in allowed and v not in seen:
                    seen.add(v)
                    stack.append(v)
        comps.append(comp)
    return comps


def _try_bridge(a_sh, b_sh, pool, obstacles, placed, rng, extra_gap=0.0):
    pa, pb = closest_points(a_sh, b_sh)
    for t in (0.5, 0.42, 0.58, 0.34, 0.66):
        cx = pa[0] + (pb[0] - pa[0]) * t
        cz = pa[1] + (pb[1] - pa[1]) * t
        specs = [
            {"type": "rect", "cx": cx, "cz": cz, "w": 1.25, "h": 1.25, "rot": round(rng.uniform(-12, 12), 1)},
            {"type": "rect", "cx": cx, "cz": cz, "w": 1.1, "h": 1.1, "rot": 0},
            {"type": "circle", "cx": cx, "cz": cz, "r": 0.62},
            {"type": "rect", "cx": cx, "cz": cz, "w": 1.0, "h": 1.0, "rot": 0},
        ]
        for sh in specs:
            if can_place(sh, pool, obstacles, placed, extra_gap=extra_gap):
                return dict(sh)
    return None


def repair_pool(mod, pool, pads, extras, obstacles, rng, want_degree=2, extra_degree=2):
    """Add bridge pads until pads+extras form one component and pads have degree>=want_degree."""
    added = 0
    for _ in range(80):
        nodes = [{"sh": s} for s in pads] + [{"sh": s, "extra": True} for s in extras]
        adj = build_graph(nodes)
        comps = components(len(nodes), adj)
        changed = False
        if len(comps) > 1:
            pairs = []
            for i in range(len(nodes)):
                for j in range(i + 1, len(nodes)):
                    ci = next(k for k, c in enumerate(comps) if i in c)
                    cj = next(k for k, c in enumerate(comps) if j in c)
                    if ci == cj:
                        continue
                    d = shape_dist(nodes[i]["sh"], nodes[j]["sh"])
                    if d <= GAP_MAX * 1.85:
                        pairs.append((d, i, j))
            pairs.sort()
            for d, i, j in pairs[:16]:
                sh = _try_bridge(nodes[i]["sh"], nodes[j]["sh"], pool, obstacles, pads, rng, extra_gap=-0.04)
                if sh is not None:
                    sh["bridge"] = True
                    pads.append(sh)
                    added += 1
                    changed = True
                    break
            if changed:
                continue
        # degree check (pads only)
        if want_degree or extra_degree:
            low = [i for i in range(len(pads)) if len(adj[i]) < want_degree]
            low += [i for i in range(len(pads), len(nodes)) if len(adj[i]) < extra_degree]
            if low:
                low.sort(key=lambda i: len(adj[i]))
                for i in low[:4]:
                    cand = sorted(
                        ((shape_dist(nodes[i]["sh"], nodes[j]["sh"]), j) for j in range(len(nodes))
                         if j != i and j not in adj[i] and not nodes[j].get("extra")),
                    )
                    for d, j in cand:
                        if d > GAP_MAX * 1.85:
                            break
                        sh = _try_bridge(nodes[i]["sh"], nodes[j]["sh"], pool, obstacles, pads, rng, extra_gap=-0.04)
                        if sh is not None:
                            sh["bridge"] = True
                            pads.append(sh)
                            added += 1
                            changed = True
                            break
                    if changed:
                        break
            if changed:
                continue
        break
    return added


def analyze_pool(mod, pool, pads, extras):
    """Connectivity, degree, 2-connectivity and coverage diagnostics."""
    nodes = [{"sh": s} for s in pads] + [{"sh": s, "extra": True} for s in extras]
    n = len(nodes)
    adj = build_graph(nodes)
    comps = components(n, adj)
    degs = sorted(len(adj[i]) for i in range(len(pads)))
    n_entry = len(pads)
    n_exit = len(pads) + 1 if len(extras) >= 2 else n_entry
    # 2-connectivity: remove each pad, check entry<->exit
    breaks = []
    base_allowed = set(range(n))
    for rm in range(len(pads)):
        allowed = base_allowed - {rm}
        seen = {n_entry}
        stack = [n_entry]
        while stack:
            u = stack.pop()
            for v in adj[u]:
                if v in allowed and v not in seen:
                    seen.add(v)
                    stack.append(v)
        if n_exit not in seen:
            breaks.append(rm)
    # coverage: every point of the pool within X of nearest stepping surface
    x0, z0, x1, z1 = pool
    step = 0.45
    worst = (0.0, 0, 0)
    worst_pad_only = (0.0, 0, 0)
    shapes = [s for s in pads] + list(extras)
    z = z0 + 0.3
    while z <= z1 - 0.29:
        x = x0 + 0.3
        while x <= x1 - 0.29:
            d = min(dist_point(s, x, z) for s in shapes)
            if d > worst[0]:
                worst = (d, x, z)
            x += step
        z += step
    return {
        "pads": len(pads), "components": len(comps),
        "deg_min": degs[0] if degs else 0,
        "deg_avg": sum(degs) / len(degs) if degs else 0,
        "deg_ge2": sum(1 for d in degs if d >= 2),
        "deg_hist": {k: degs.count(k) for k in sorted(set(degs))},
        "breaks_2conn": breaks,
        "worst_gap": worst[0], "worst_at": (worst[1], worst[2]),
    }


def coverage_with_mechanisms(pool, pads, extras, mech_shapes):
    x0, z0, x1, z1 = pool
    shapes = list(pads) + list(extras) + list(mech_shapes)
    worst = (0.0, 0, 0)
    z = z0 + 0.3
    while z <= z1 - 0.29:
        x = x0 + 0.3
        while x <= x1 - 0.29:
            d = min(dist_point(s, x, z) for s in shapes)
            if d > worst[0]:
                worst = (d, x, z)
            x += 0.45
        z += 0.45
    return worst
