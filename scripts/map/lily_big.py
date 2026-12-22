# -*- coding: utf-8 -*-
"""v5 (四倍扩图) 荷叶平台生成 + 校验库。

口径（方案 v1.3 + 改版 v1.4 平台面积再 x1.5）：
  - 每个水池面积 x4（x、z 坐标各 x2）
  - 落点平台数量与 v4 逐池一致（9/46/31/14/45/42/34/38/14/45/12 = 330）
  - 平台面积 x2（v1.3，线性尺寸 x sqrt(2)）后再 x1.5（v1.4，线性尺寸再 x sqrt(1.5)）→ 合计面积 x3
  - 网格间距 x2（3.35x3.05 -> 6.70x6.10），抖动 / 行偏移 / 池缘留白同样 x2
  - 相邻平台（含机关踏面 / 岸台）可连跳的最大净间隙 GAP_MAX = 5.30m（奔跑跳跃 6.0m，留 0.7m 余量）

图口径：节点 = 落点平台 + 锚点（池口岸台 + 该池内/邻接的机关踏面：移动石板扫掠区、塌陷方砖、
下沉浮垫、弹跳板、坡道/高台等）。玩家可以借机关过渡，因此"孤立/连通/2-连通"都在含锚点的图上判定。
"""
import math
import random

SC = 2.0
SF = math.sqrt(2.0)
PAD_AREA_K = 1.5               # v1.4：平台面积再 x1.5
PAD_LIN = math.sqrt(PAD_AREA_K)  # 线性尺寸 x√1.5 ≈ 1.2247

SX, SZ = 3.35 * SC, 3.05 * SC   # 6.70 x 6.10
RIM = 0.78 * SC                 # 1.56
JIT0 = 0.46 * SC                # 0.92
ROW_SHIFT = 0.28 * SC           # 0.56
MIN_PAD_GAP = 1.10              # 平台与平台最小净间隙
MIN_OBS_GAP = 0.44              # 与机关 / 岸台 / 高台的最小净间隙
POOL_MARGIN = 0.20              # 平台距池缘
GAP_MAX = 5.30                  # 连跳极限净间隙

PAD_SPECS_V4 = [
    ("rect", (1.0, 1.0), 3.0), ("rect", (1.1, 1.1), 3.0), ("rect", (1.2, 1.2), 3.0),
    ("rect", (1.3, 1.3), 2.2), ("rect", (1.4, 1.4), 1.8), ("rect", (1.5, 1.5), 1.0),
    ("rect", (1.6, 1.6), 0.8), ("rect", (1.2, 1.0), 2.0), ("rect", (1.4, 1.0), 2.0),
    ("rect", (1.5, 1.1), 1.8), ("rect", (1.6, 1.1), 1.6), ("rect", (1.7, 1.2), 1.0),
    ("rect", (1.3, 1.5), 1.8), ("rect", (1.4, 1.7), 1.0), ("rect", (1.6, 1.3), 1.6),
    ("rect", (1.8, 1.2), 0.8), ("rect", (1.9, 1.3), 0.6), ("rect", (1.7, 1.7), 0.6),
    ("rect", (1.8, 1.6), 0.5),
    ("circle", 0.62, 2.0), ("circle", 0.70, 2.0), ("circle", 0.78, 1.8),
    ("circle", 0.86, 1.2), ("circle", 0.94, 0.8),
]
PAD_SPECS = []
for kind, par, w in PAD_SPECS_V4:
    if kind == "circle":
        PAD_SPECS.append(("circle", round(par * SF * PAD_LIN, 3), w))
    else:
        PAD_SPECS.append(("rect", (round(par[0] * SF * PAD_LIN, 3), round(par[1] * SF * PAD_LIN, 3)), w))
KEY_PAD_R = round(1.05 * SF * PAD_LIN, 3)


# ---------------- 几何 ----------------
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


def boundary(sh, n=40):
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


def inside_pool(shape, pool, margin=POOL_MARGIN):
    x0, z0, x1, z1 = pool
    for (x, z) in boundary(shape, 48):
        if not (x0 + margin <= x <= x1 - margin and z0 + margin <= z <= z1 - margin):
            return False
    return True


def bound_radius(sh):
    if sh["type"] == "circle":
        return sh["r"]
    return math.hypot(sh["w"] / 2, sh["h"] / 2)


def can_place(shape, pool, obstacles, placed, pad_gap=MIN_PAD_GAP, obs_gap=MIN_OBS_GAP):
    # 先用外接圆做廉价排斥，再做精确距离
    br = bound_radius(shape)
    cx, cz = shape["cx"], shape["cz"]
    x0, z0, x1, z1 = pool
    if cx - br < x0 + POOL_MARGIN or cx + br > x1 - POOL_MARGIN or cz - br < z0 + POOL_MARGIN or cz + br > z1 - POOL_MARGIN:
        return False
    for o in obstacles:
        if math.hypot(cx - o["cx"], cz - o["cz"]) > bound_radius(o) + br + obs_gap:
            continue
        if shape_dist(shape, o) < obs_gap:
            return False
    for p in placed:
        if math.hypot(cx - p["cx"], cz - p["cz"]) > bound_radius(p) + br + pad_gap:
            continue
        if shape_dist(shape, p) < pad_gap:
            return False
    return inside_pool(shape, pool)


def _pick_spec(rng, small=False):
    specs = PAD_SPECS
    if small:
        specs = [s for s in PAD_SPECS if (s[1] if s[0] == "circle" else min(s[1])) <= 1.0][:10] or PAD_SPECS
    weights = [s[2] for s in specs]
    kind, par, _ = rng.choices(specs, weights=weights, k=1)[0]
    if kind == "circle":
        return {"type": "circle", "r": par}
    w, h = par
    return {"type": "rect", "w": w, "h": h}


def gen_lattice(pool, obstacles, fixed_shapes, seed):
    rng = random.Random(seed)
    x0, z0, x1, z1 = pool
    W, D = x1 - x0, z1 - z0
    rim = RIM
    nz = max(2, int(round((D - 2 * rim) / SZ)) + 1)
    ez = (D - 2 * rim) / (nz - 1)
    nx = max(2, int(round((W - 2 * rim) / SX)) + 1)
    ex = (W - 2 * rim) / (nx - 1)
    placed = [dict(s) for s in fixed_shapes]
    row_shift = [rng.uniform(-ROW_SHIFT, ROW_SHIFT) for _ in range(nz)]
    for r in range(nz):
        cz_row = z0 + rim + r * ez + row_shift[r]
        off = 0.5 if r % 2 else 0.0
        for c in range(nx + 1):
            cx0 = x0 + rim + (c + off) * ex
            if cx0 > x1 - rim + 0.3 * SC:
                continue
            for att in range(12):
                spec = _pick_spec(rng)
                jit = JIT0 * (0.35 + 0.65 * att / 11)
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


# ---------------- 图与诊断 ----------------
def build_graph(shapes, gap=GAP_MAX):
    n = len(shapes)
    adj = [set() for _ in range(n)]
    cache = {}
    for i in range(n):
        ci = shapes[i]["cx"], shapes[i]["cz"]
        ri = bound_radius(shapes[i])
        for j in range(i + 1, n):
            cj = shapes[j]["cx"], shapes[j]["cz"]
            rj = bound_radius(shapes[j])
            if math.hypot(ci[0] - cj[0], ci[1] - cj[1]) > ri + rj + gap + 0.05:
                continue
            if shape_dist(shapes[i], shapes[j]) <= gap + 1e-9:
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


def coverage_worst(pool, shapes, step=0.5):
    x0, z0, x1, z1 = pool
    worst = (0.0, 0, 0)
    z = z0 + 0.3
    while z <= z1 - 0.29:
        x = x0 + 0.3
        while x <= x1 - 0.29:
            d = min(dist_point(s, x, z) for s in shapes)
            if d > worst[0]:
                worst = (d, x, z)
            x += step
        z += step
    return worst


def analyze(pool, pads, anchors, gap=GAP_MAX, entry=None, exit_=None, step=0.5):
    """pads: 落点平台；anchors: 岸台 + 机关踏面（入口/出口岸台以 entry/exit_ 索引标记在 anchors 内）"""
    shapes = pads + anchors
    P, A = len(pads), len(anchors)
    adj = build_graph(shapes, gap)
    comps = components(P + A, adj)
    degs = sorted(len(adj[i]) for i in range(P))
    breaks = 0
    if entry is not None and exit_ is not None:
        for rm in range(P):
            seen = {P + entry}
            stack = [P + entry]
            while stack:
                u = stack.pop()
                for v in adj[u]:
                    if v == rm or v in seen:
                        continue
                    seen.add(v)
                    stack.append(v)
            if P + exit_ not in seen:
                breaks += 1
    edges = []
    pad_edges = []
    for i in range(P):
        for j in range(i + 1, P):
            d = shape_dist(pads[i], pads[j])
            if d <= gap + 1e-9:
                edges.append(d)
            pad_edges.append((d, i, j))
    wg_pad = coverage_worst(pool, pads + [a for k, a in enumerate(anchors)], step=step)
    worst_all = coverage_worst(pool, shapes, step=step)
    return {
        "pads": P, "components": len(comps),
        "deg_min": degs[0] if degs else 0,
        "deg_avg": (sum(degs) / len(degs)) if degs else 0,
        "breaks": breaks,
        "worst_gap": worst_all[0], "worst_at": (round(worst_all[1], 1), round(worst_all[2], 1)),
        "worst_base": wg_pad[0],
        "edge_avg": (sum(edges) / len(edges)) if edges else 0,
        "edge_min": min(edges) if edges else 0,
        "edge_max": max(edges) if edges else 0,
        "edges": sorted(edges),
        "max_deg_pad": max(degs) if degs else 0,
    }


def _validate_trial(pool, trial_pads, anchors, gap, entry, exit_, worst_limit, min_deg=2):
    d = analyze(pool, trial_pads, anchors, gap=gap, entry=entry, exit_=exit_, step=0.8)
    if d["components"] != 1:
        return None
    if d["deg_min"] < min_deg:
        return None
    if d["worst_gap"] > worst_limit:
        return None
    return d


def prune_to_target(pool, pads, anchors, target, gap=GAP_MAX, entry=None, exit_=None,
                    protect=0, worst_limit=5.45):
    """从满格候选删到目标数：优先删最挤（最近邻间隙最小）且删后仍连通、每台≥2邻点、覆盖不超限的。"""
    pads = [dict(p) for p in pads]
    removed = []
    while len(pads) > target:
        shapes = pads + anchors
        P, A = len(pads), len(anchors)
        # 预计算 pad-pad / pad-anchor 距离，删后只做图判定
        plist = pads
        nn = []
        for i in range(protect, P):
            dmin = min(shape_dist(plist[i], plist[j]) for j in range(P) if j != i)
            dmin = min(dmin, min(shape_dist(plist[i], a) for a in anchors)) if anchors else dmin
            nn.append((dmin, i))
        nn.sort()
        done = False
        for dmin, i in nn:
            trial = plist[:i] + plist[i + 1:]
            d = _validate_trial(pool, trial, anchors, gap, entry, exit_, worst_limit)
            if d is None:
                continue
            removed.append((round(dmin, 2), plist[i]["cx"], plist[i]["cz"]))
            pads = trial
            done = True
            break
        if not done:
            break
    return pads, removed


def add_to_target(pool, pads, anchors, obstacles, target, rng, gap=GAP_MAX,
                  entry=None, exit_=None, worst_limit=5.45, min_deg=2):
    """不足目标数时补平台：在“能接入现图（含机关踏面）、且离最近踏面最远（补最大空隙）”处放置。"""
    pads = [dict(p) for p in pads]
    added = []
    guard = 0
    x0, z0, x1, z1 = pool
    while len(pads) < target and guard < 200:
        guard += 1
        shapes_all = pads + anchors
        # 1) 采样候选点（覆盖最差处优先）
        step = 1.4
        cands = []
        z = z0 + 1.0
        while z <= z1 - 1.0:
            x = x0 + 1.0
            while x <= x1 - 1.0:
                d = min(dist_point(s, x, z) for s in shapes_all)
                if 1.35 < d <= gap - 0.35:
                    # 优先势能：离最近踏面越远越好（填洞），并随机扰动
                    cands.append((d + rng.uniform(-0.7, 0.7), d, x, z))
                x += step
            z += step
        cands.sort(key=lambda t: -t[0])
        picked = None
        # 2) 依次尝试：先找“能连到 ≥2 个节点”的位置，否则接受 ≥1 个
        for require in (2, 1):
            best_local = None
            for sc, d, x, z in cands[:90]:
                for att in range(4):
                    small = att >= 2
                    spec = _pick_spec(rng, small=small)
                    if spec["type"] == "circle":
                        sh = {"type": "circle", "cx": x + rng.uniform(-0.45, 0.45),
                              "cz": z + rng.uniform(-0.45, 0.45), "r": spec["r"]}
                    else:
                        sh = {"type": "rect", "cx": x + rng.uniform(-0.45, 0.45), "cz": z + rng.uniform(-0.45, 0.45),
                              "w": spec["w"], "h": spec["h"], "rot": round(rng.uniform(-18, 18), 1)}
                    if not can_place(sh, pool, obstacles, pads):
                        continue
                    gaps = [shape_dist(sh, s) for s in shapes_all]
                    ok_gaps = [g for g in gaps if g <= gap - 0.12]
                    if len(ok_gaps) < require:
                        continue
                    # 评分：连的节点越多越好、离最近越远越好
                    score = (len(ok_gaps), min(ok_gaps), d)
                    if best_local is None or score > best_local[0]:
                        best_local = (score, sh, d, len(ok_gaps))
                    break
                if best_local is not None and best_local[3] >= 4:
                    break
            if best_local is not None:
                picked = best_local
                break
        if picked is None:
            break
        _, sh, d, nconn = picked
        pads.append(sh)
        added.append((round(d, 2), round(sh["cx"], 1), round(sh["cz"], 1), nconn))
    return pads, added
