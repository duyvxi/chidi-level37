# -*- coding: utf-8 -*-
"""Generate 三段跑酷地图_俯视图_v2.html — v3 platform redesign (irregular small platforms, multi-route)."""
import math

OUT = r"D:\wd缓存\后室游戏\三段跑酷地图_俯视图_v2.html"

DARKTXT = "#d7e5df"
MUT = "#9db3ab"
DIM = "#7d928b"
INK = "#26362f"
INK2 = "#4f625b"
SHAL_INK = "#0c3e4a"
DEEP_INK = "#eaf7fb"
DEEP_INK2 = "#b7dcea"
RED_INK = "#a52e2e"
RED_WAT = "#ffd0d0"
RED_DARK = "#ff9d9d"
ALT = "#8a4b12"
ALT_ON_DEEP = "#ffcf9e"


def fmt(v):
    s = f"{v:.2f}"
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return s


def attrs(kw):
    return " ".join(f'{k.replace("_", "-")}="{v}"' for k, v in kw.items())


def R(x0, z0, x1, z1, **kw):
    return (f'<rect x="{fmt(x0)}" y="{fmt(z0)}" width="{fmt(x1 - x0)}" '
            f'height="{fmt(z1 - z0)}" {attrs(kw)}/>')


def C(cx, cz, r, **kw):
    return f'<circle cx="{fmt(cx)}" cy="{fmt(cz)}" r="{fmt(r)}" {attrs(kw)}/>'


def T(x, z, s, cls="sm", fill=DARKTXT, anchor="middle", extra=""):
    return (f'<text x="{fmt(x)}" y="{fmt(z)}" text-anchor="{anchor}" '
            f'class="{cls}" fill="{fill}" {extra}>{s}</text>')


# =====================================================================
# DATA — platforms
# =====================================================================
def P(pid, n, typ, cx, cz, **kw):
    d = {"id": pid, "label": n, "type": typ, "cx": cx, "cz": cz}
    d.update(kw)
    return d


PLATFORMS = {}

SLABS = [  # id, ax, bx, z, period
    ("S1", 36.0, 42.6, 7.6, 5), ("S2", 68.4, 74.8, 4.8, 5), ("S3", 68.4, 74.8, 10.6, 4),
    ("S4", 97.4, 100.8, 5.0, 3), ("S5", 97.4, 100.8, 10.4, 4), ("S6", 135.0, 141.6, 8.2, 4),
    ("S7", 155.6, 161.0, 6.8, 5), ("S8", 155.6, 161.0, 13.2, 3), ("S9", 170.2, 174.4, 7.6, 4),
    ("S10", 170.2, 174.4, 11.6, 3), ("S11", 262.2, 267.0, 7.4, 4), ("S12", 322.2, 326.6, 5.4, 3),
]
TILES = [
    ("T1", 16.8, 4.8), ("T2", 16.4, 9.0), ("T3", 21.8, 5.6), ("T4", 22.4, 9.2),
    ("T5", 47.6, 5.2), ("T6", 50.8, 6.6),
    ("T7", 77.4, 4.4), ("T8", 78.4, 7.6), ("T9", 77.2, 11.4), ("T10", 83.6, 6.8),
    ("T11", 84.8, 10.8), ("T12", 86.2, 4.2), ("T13", 69.4, 12.8), ("T14", 78.8, 13.4),
    ("T15", 103.0, 5.2), ("T16", 103.4, 10.2),
]
PADS = [
    ("P1", 123.2, 6.4), ("P2", 126.4, 9.8), ("P3", 129.8, 6.2),
    ("P4", 230.2, 6.4), ("P5", 230.6, 11.8), ("P6", 237.0, 9.6),
    ("P7", 241.0, 9.8), ("P8", 245.4, 11.8), ("P9", 249.8, 10.2),
]
BOUNCES = [
    ("BP1", 184.0, 11.0, 185.8, 9.4), ("BP2", 204.0, 12.4, 211.0, 8.6), ("BP3", 205.6, 7.4, 212.2, 7.6),
    ("BP4", 285.2, 7.0, 293.0, 7.8), ("BP5", 286.6, 12.2, 294.4, 8.2), ("BP6", 288.4, 4.6, 295.6, 7.4),
]
KEYS = {
    "1": (3.2, 4.2, "rect"), "2": (57.2, 4.4, "circle"), "3": (187.6, 7.5, "circle"),
    "4": (253.2, 11.8, "deck"), "5": (272.2, 5.2, "circle"),
}
POOLS = {
    "A2": (14.5, 3, 25.5, 11), "A3": (34.2, 1, 61.4, 15), "A4": (66, 1, 88.6, 15), "A5": (95.8, 2, 108, 14),
    "B1": (119.8, 2, 148.4, 16), "B2": (153.4, 2, 176.6, 18), "B4": (201.6, 3, 222.2, 17),
    "B5": (227.4, 2, 251.6, 16), "C1": (260.4, 4, 275.6, 12), "C2": (282.8, 2, 313.4, 16),
    "C3": (320.4, 2, 329.4, 14),
}
POOL_OF_MODULE = {m: m for m in ["A2", "A3", "A4", "A5", "B1", "B2", "B4", "B5", "C1", "C2", "C3"]}
DECKS = [  # (module, x0, z0, x1, z1)
    ("A1", 0, 2, 10, 14), ("A2e", 10, 3, 14.5, 11), ("A2x", 25.5, 3, 32, 11),
    ("A3e", 32, 1, 34.2, 15), ("A3x", 61.4, 1, 64, 15),
    ("A4e", 64, 1, 66, 15), ("A4x", 88.6, 1, 94, 15),
    ("A5e", 94, 2, 95.8, 14), ("A5x", 108, 2, 114, 14), ("AB", 114, 6, 117, 10),
    ("B1e", 117, 5, 119.8, 13), ("B1x", 148.4, 5, 151, 13),
    ("B2e", 151, 7, 153.4, 15), ("B2x", 176.6, 6, 179, 16),
    ("B3c", 179, 6, 181.8, 11), ("B3x", 193.2, 8, 199, 14.5),
    ("B4e", 199, 5.5, 201.6, 13.5), ("B4x", 222.2, 5.5, 225, 13.5),
    ("B5e", 225, 5.5, 227.4, 12.5), ("B5x", 251.6, 4.5, 255, 13.5), ("BC", 255, 6.5, 258, 9.5),
    ("C1e", 258, 4, 260.4, 12), ("C1x", 275.6, 4, 280, 12),
    ("C2e", 280, 5, 282.8, 13), ("C2x", 313.4, 4.5, 318, 14),
    ("C3e", 318, 4, 320.4, 12), ("C3x", 329.4, 2, 340, 14),
]
TOWER_BASE = ("circle", 186.6, 8.5, 5.0)
POND = ("circle", 191.0, 11.4, 2.4)
RAMP = (214.0, 6.9, 216.8, 8.5)


# =====================================================================
# GEOMETRY / VALIDATION
# =====================================================================
def shape_of(p):
    if p["type"] == "circle":
        return {"type": "circle", "cx": p["cx"], "cz": p["cz"], "r": p["r"]}
    return {"type": "rect", "cx": p["cx"], "cz": p["cz"], "w": p["w"], "h": p["h"], "rot": p.get("rot", 0)}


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


def boundary(sh, n=56):
    if sh["type"] == "circle":
        r = sh["r"]
        return [(sh["cx"] + r * math.cos(2 * math.pi * i / n), sh["cz"] + r * math.sin(2 * math.pi * i / n)) for i in range(n)]
    w, h = sh["w"], sh["h"]
    rot = math.radians(sh.get("rot", 0))
    c, s = math.cos(rot), math.sin(rot)
    k = max(10, n // 4)
    pts = []
    cs = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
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
    for p in boundary(a, 64):
        d = dist_point(b, p[0], p[1])
        if d < best:
            best = d
    for p in boundary(b, 64):
        d = dist_point(a, p[0], p[1])
        if d < best:
            best = d
    return best


def rect_shape(x0, z0, x1, z1):
    return {"type": "rect", "cx": (x0 + x1) / 2, "cz": (z0 + z1) / 2, "w": x1 - x0, "h": z1 - z0, "rot": 0}


def area_of(p):
    return math.pi * p["r"] ** 2 if p["type"] == "circle" else p["w"] * p["h"]


def all_platforms():
    out = []
    for m, arr in PLATFORMS.items():
        for p in arr:
            q = dict(p)
            q["module"] = m
            out.append(q)
    return out


# =====================================================================
# LILY-PAD PLATFORM GENERATION (v4, deterministic)
# =====================================================================
import random as _random
import lily as _lily

FIXED = {
    "A3": [P("A3-K", None, "circle", 57.2, 4.4, r=1.05, key=True)],
    "C1": [P("C1-K", None, "circle", 272.2, 5.2, r=1.05, key=True)],
    "B3": [P("B3-TOP", None, "circle", 186.6, 8.5, r=1.75, high=True, tag="塔顶 3m")],
    "B4": [P("B4-H", None, "rect", 211.7, 7.7, w=4.6, h=2.6, rot=0, high=True, tag="高台 3m")],
    "C2": [P("C2-G", None, "rect", 294.4, 7.9, w=5.6, h=2.6, rot=0, high=True, tag="泵架 3m")],
}
BASIN_RECT = (305.6, 9.0, 313.4, 13.5)
LILY_SEEDS = {"A2": 4109, "A3": 4231, "A4": 4362, "A5": 4529, "B1": 4624, "B2": 4755,
              "B4": 4886, "B5": 5017, "C1": 5148, "C2": 5279, "C3": 5410}
LILY_DIAG = {}


def circle_shape(cx, cz, r):
    return {"type": "circle", "cx": cx, "cz": cz, "r": r}


def inside_pool(sh, pool, margin=0.05):
    return _lily.inside_pool(sh, pool, margin)


def _mech_boxes():
    obs = []
    for sid, ax, bx, z, per in SLABS:
        obs.append((sid, rect_shape(ax - 1, z - 1, bx + 1, z + 1)))
    for tid, x, z in TILES:
        obs.append((tid, rect_shape(x - 0.9, z - 0.9, x + 0.9, z + 0.9)))
    for pid, x, z in PADS:
        obs.append((pid, rect_shape(x - 1, z - 1, x + 1, z + 1)))
    for bid, x, z, lx, lz in BOUNCES:
        obs.append((bid, rect_shape(x - 0.9, z - 0.9, x + 0.9, z + 0.9)))
    return obs


def _extras_for(mod):
    ex = []
    for did in (mod + "e", mod + "x"):
        for d in DECKS:
            if d[0] == did:
                ex.append(rect_shape(*d[1:]))
    if mod == "C2":
        ex.append(rect_shape(*BASIN_RECT))
    return ex


def _high_shapes(mod):
    return [shape_of(p) for p in FIXED.get(mod, []) if p.get("high")]


def _generate_platforms():
    base_obs = [rect_shape(*d[1:]) for d in DECKS] + [sh for _, sh in _mech_boxes()] + [
        circle_shape(186.6, 8.5, 5.0), rect_shape(*RAMP), rect_shape(*BASIN_RECT), circle_shape(191.0, 11.4, 2.4)]
    all_fixed = [(m, p["id"], shape_of(p)) for m, arr in FIXED.items() for p in arr]
    for mod, pool in POOLS.items():
        own = [p for p in FIXED.get(mod, []) if not p.get("high")]
        own_ids = {p["id"] for p in own}
        own_sh = [shape_of(p) for p in own]
        obs = list(base_obs) + [sh for _, pid, sh in all_fixed if pid not in own_ids]
        seed = LILY_SEEDS[mod]
        pads = _lily.gen_pads_for_pool(mod, pool, obs, own_sh, seed=seed)
        _lily.fill_holes(pool, pads, obs, _random.Random(seed + 1))
        ex = _extras_for(mod)
        added = _lily.repair_pool(mod, pool, pads, ex, obs, _random.Random(seed + 2), want_degree=2, extra_degree=2)
        out = [dict(p) for p in FIXED.get(mod, [])]
        gen = pads[len(own_sh):]
        for k, sh in enumerate(gen):
            q = dict(sh)
            q["id"] = f"{mod}-{k + 1:02d}"
            q["label"] = None
            q["lily"] = True
            out.append(q)
        PLATFORMS[mod] = out
        LILY_DIAG[mod] = {"repair_added": added}
    for m, arr in FIXED.items():
        if m not in PLATFORMS:
            PLATFORMS[m] = [dict(p) for p in arr]


def validate():
    errs = []
    plats = all_platforms()
    ordinary = [p for p in plats if not p.get("high")]
    # 1) area <= 4
    for p in ordinary:
        a = area_of(p)
        if a > 4.0 + 1e-9:
            errs.append(f"{p['id']} area {a:.2f} > 4")
    # 2) inside its pool
    for p in plats:
        if p["id"].startswith("B3-TOP"):
            continue
        pool = POOLS[POOL_OF_MODULE[p["module"]]]
        if not inside_pool(shape_of(p), pool, margin=0.02):
            errs.append(f"{p['id']} outside pool {p['module']}")
    # 3) pads never overlap each other
    shapes = [(p["id"], shape_of(p)) for p in plats]
    for i in range(len(shapes)):
        for j in range(i + 1, len(shapes)):
            d = shape_dist(shapes[i][1], shapes[j][1])
            if d < 0.12:
                errs.append(f"OVERLAP/TIGHT {shapes[i][0]} - {shapes[j][0]} d={d:.2f}")
    # 4) pads never overlap mechanisms / decks / high platforms
    obst = [(sid, sh) for sid, sh in _mech_boxes()]
    for did, x0, z0, x1, z1 in DECKS:
        obst.append((did, rect_shape(x0, z0, x1, z1)))
    for m, arr in FIXED.items():
        for p in arr:
            obst.append((p["id"], shape_of(p)))
    obst.append(("TOWER", circle_shape(186.6, 8.5, 5.0)))
    obst.append(("RAMP", rect_shape(*RAMP)))
    obst.append(("BASIN", rect_shape(*BASIN_RECT)))
    obst.append(("POND", circle_shape(191.0, 11.4, 2.4)))
    for pid, sh in shapes:
        for oid, osh in obst:
            if pid == oid:
                continue
            if pid == "B3-TOP" and oid == "TOWER":
                continue
            if pid == "B4-H" and oid == "RAMP":
                continue
            d = shape_dist(sh, osh)
            if d < 0.12:
                errs.append(f"OVERLAP/TIGHT {pid} - {oid} d={d:.2f}")
    # 5) mechanism counts
    if len(SLABS) != 12 or len(TILES) != 16 or len(PADS) != 9 or len(BOUNCES) != 6:
        errs.append("mechanism counts mismatch")
    # 6) bounce landings / keys / slide endpoints
    land_of = {"BP1": "B3-TOP", "BP2": "B4-H", "BP3": "B4-H", "BP4": "C2-G", "BP5": "C2-G", "BP6": "C2-G"}
    for bid, x, z, lx, lz in BOUNCES:
        if not point_in(shape_of(PS(land_of[bid])), lx, lz):
            errs.append(f"{bid} landing ({lx},{lz}) outside {land_of[bid]}")
    if not point_in(shape_of(PS("A3-K")), *KEYS["2"][:2]):
        errs.append("key2 outside A3-K")
    if not point_in(shape_of(PS("B3-TOP")), *KEYS["3"][:2]):
        errs.append("key3 outside B3-TOP")
    if not point_in(shape_of(PS("C1-K")), *KEYS["5"][:2]):
        errs.append("key5 outside C1-K")
    if not point_in(shape_of(PS("B3-TOP")), 185.80, 9.18):
        errs.append("SL1 start outside B3-TOP")
    if not point_in(shape_of(PS("C2-G")), 296.4, 7.8):
        errs.append("SL2 start outside C2-G")
    if not point_in(rect_shape(305.6, 9.0, 313.4, 13.5), 309.4, 11.2):
        errs.append("SL2 end outside basin")
    for kk, (kx, kz) in [("key1", (3.2, 4.2)), ("key4", (253.2, 11.8)), ("CP1", (10.6, 7.0)), ("CP2", (118.5, 9.0)),
                         ("SPAWN", (1.5, 7.0)), ("POST0", (120.8, 14.6)), ("POST1", (165.0, 11.4)), ("POST2", (298.6, 13.6))]:
        ok = any(x0 <= kx <= x1 and z0 <= kz <= z1 for did, x0, z0, x1, z1 in DECKS)
        if kk == "POST0":
            ok = (119.8 <= kx <= 148.4 and 2 <= kz <= 16)
        if kk == "POST1":
            ok = (153.4 <= kx <= 176.6 and 2 <= kz <= 18)
        if kk == "POST2":
            ok = (282.8 <= kx <= 313.4 and 2 <= kz <= 16)
        if not ok:
            errs.append(f"{kk} not on land/water ({kx},{kz})")
    # 7) per-pool stepping graph: connected, no isolated pad, full coverage
    for mod, pool in POOLS.items():
        pads = [shape_of(p) for p in PLATFORMS[mod] if not p.get("high")]
        ex = _extras_for(mod)
        d = _lily.analyze_pool(mod, pool, pads, ex)
        if d["components"] != 1:
            errs.append(f"pool {mod}: graph has {d['components']} components")
        if d["deg_min"] < 1:
            errs.append(f"pool {mod}: isolated pad")
        if d["worst_gap"] > 2.86:
            errs.append(f"pool {mod}: coverage gap {d['worst_gap']:.2f} > 2.85")
    return errs, plats


def PS(pid):
    for p in all_platforms():
        if p["id"] == pid:
            return shape_of(p)
    raise KeyError(pid)


def RS(x0, z0, x1, z1, tag=""):
    s = rect_shape(x0, z0, x1, z1)
    s["id"] = tag
    return s


def SW(ax, bx, z, tag=""):
    s = rect_shape(ax - 1, z - 1, bx + 1, z + 1)
    s["id"] = tag
    return s


def TS(tid):
    for t, x, z in TILES:
        if t == tid:
            s = rect_shape(x - 0.9, z - 0.9, x + 0.9, z + 0.9)
            s["id"] = tid
            return s
    raise KeyError(tid)


def DS(did):
    for d, x0, z0, x1, z1 in DECKS:
        if d == did:
            s = rect_shape(x0, z0, x1, z1)
            s["id"] = did
            return s
    raise KeyError(did)


def BS(bid, land=False):
    for b, x, z, lx, lz in BOUNCES:
        if b == bid:
            if land:
                s = rect_shape(lx - 0.5, lz - 0.5, lx + 0.5, lz + 0.5)
            else:
                s = rect_shape(x - 0.9, z - 0.9, x + 0.9, z + 0.9)
            s["id"] = bid + ("L" if land else "")
            return s
    raise KeyError(bid)


def PAD(pid):
    for p, x, z in PADS:
        if p == pid:
            s = rect_shape(x - 1, z - 1, x + 1, z + 1)
            s["id"] = pid
            return s
    raise KeyError(pid)


# route node sequences for validation (main + alts)
# =====================================================================
# DRAW HELPERS
# =====================================================================
def defs(uid, mk):
    return f'''<defs>
  <pattern id="grid{uid}" width="1" height="1" patternUnits="userSpaceOnUse">
    <rect width="1" height="1" fill="#e8e2d2"/><path d="M1 0H0V1" fill="none" stroke="#d3ccba" stroke-width="0.045"/>
  </pattern>
  <pattern id="shal{uid}" width="1.3" height="1.3" patternUnits="userSpaceOnUse">
    <rect width="1.3" height="1.3" fill="#9fd7e1"/><path d="M0 0.65 q0.33 -0.24 0.65 0 t0.65 0" fill="none" stroke="#c9eff5" stroke-width="0.065" opacity="0.85"/>
  </pattern>
  <pattern id="deep{uid}" width="1.5" height="1.5" patternUnits="userSpaceOnUse">
    <rect width="1.5" height="1.5" fill="#2f7e9a"/><path d="M0 0.75 q0.38 -0.25 0.75 0 t0.75 0" fill="none" stroke="#4797b3" stroke-width="0.07" opacity="0.8"/>
  </pattern>
  <pattern id="wet{uid}" width="0.55" height="0.55" patternUnits="userSpaceOnUse">
    <rect width="0.55" height="0.55" fill="#d9d5c5"/><path d="M-0.1 0.62 L0.62 -0.1" stroke="#6fa9a2" stroke-width="0.14" opacity="0.82"/>
  </pattern>
  <pattern id="hi{uid}" width="0.42" height="0.42" patternUnits="userSpaceOnUse">
    <rect width="0.42" height="0.42" fill="#dccb9f"/><path d="M0 0.42 L0.42 0" stroke="#b39d6b" stroke-width="0.075" opacity="0.9"/>
  </pattern>
  <marker id="arr{uid}" markerUnits="userSpaceOnUse" markerWidth="{mk}" markerHeight="{mk}" refX="6.6" refY="5" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#16363f"/></marker>
  <marker id="arrA{uid}" markerUnits="userSpaceOnUse" markerWidth="{mk*0.85:.2f}" markerHeight="{mk*0.85:.2f}" refX="6.6" refY="5" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="{ALT}"/></marker>
  <marker id="arrR{uid}" markerUnits="userSpaceOnUse" markerWidth="{mk*0.92:.2f}" markerHeight="{mk*0.92:.2f}" refX="6.6" refY="5" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#c73a3a"/></marker>
  <marker id="arrG{uid}" markerUnits="userSpaceOnUse" markerWidth="{mk*0.82:.2f}" markerHeight="{mk*0.82:.2f}" refX="6.6" refY="5" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#2c641a"/></marker>
  <marker id="arrC{uid}" markerUnits="userSpaceOnUse" markerWidth="{mk*0.9:.2f}" markerHeight="{mk*0.9:.2f}" refX="6.6" refY="5" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#0d857c"/></marker>
  <g id="key{uid}"><circle r="0.82" fill="#f5c869" stroke="#3a2c06" stroke-width="0.11"/><circle r="1.28" fill="none" stroke="#b98a16" stroke-width="0.07" stroke-dasharray="0.3 0.26" opacity="0.95"/></g>
</defs>'''


def d_slab(uid, sid, ax, bx, z, k=1.0):
    tc = "#1c86c9"
    return "\n".join([
        f'<path d="M {fmt(ax)} {fmt(z)} H {fmt(bx)}" stroke="{tc}" stroke-width="0.1" stroke-dasharray="0.32 0.26" opacity="0.95" fill="none"/>',
        f'<path d="M {fmt(ax + 0.02)} {fmt(z)} l -0.36 -0.25 v 0.5 z" fill="{tc}"/>',
        f'<path d="M {fmt(bx - 0.02)} {fmt(z)} l 0.36 -0.25 v 0.5 z" fill="{tc}"/>',
        R(bx - 1, z - 1, bx + 1, z + 1, rx=0.18, fill="none", stroke=tc, stroke_width=0.085, stroke_dasharray="0.3 0.24", opacity=0.9),
        R(ax - 1, z - 1, ax + 1, z + 1, rx=0.2, fill="#35b8ff", stroke="#0a547e", stroke_width=0.11),
        T(ax, z + 0.24, sid, "mid", "#052231"),
    ])


def d_tile(tid, x, z):
    return "\n".join([
        R(x - 0.9, z - 0.9, x + 0.9, z + 0.9, rx=0.16, fill="#ff8f66", stroke="#8a3a22", stroke_width=0.085),
        f'<path d="M {fmt(x - 0.52)} {fmt(z - 0.52)} L {fmt(x + 0.04)} {fmt(z + 0.06)} L {fmt(x - 0.16)} {fmt(z + 0.55)} '
        f'M {fmt(x + 0.04)} {fmt(z + 0.06)} L {fmt(x + 0.56)} {fmt(z - 0.2)}" fill="none" stroke="#8e3a23" stroke-width="0.075" stroke-linecap="round" opacity="0.85"/>',
        T(x, z + 0.24, tid, "mid", "#4a1c0c"),
    ])


def d_pad(pid, x, z):
    return "\n".join([
        R(x - 1, z - 1, x + 1, z + 1, rx=0.32, fill="#f5c63a", stroke="#8a6a0d", stroke_width=0.1),
        T(x, z + 0.25, pid, "mid", "#3a2b05"),
    ])


def d_bounce(uid, bid, x, z, lx, lz):
    mx, mz = (x + lx) / 2, (z + lz) / 2
    dx, dz = lx - x, lz - z
    px, pz = -dz, dx
    ln = math.hypot(px, pz) or 1
    cx, cz = mx + px / ln * 1.3, mz + pz / ln * 1.3
    if cz > mz:
        cx, cz = mx - px / ln * 1.3, mz - pz / ln * 1.3
    return "\n".join([
        f'<path d="M {fmt(x)} {fmt(z)} Q {fmt(cx)} {fmt(cz)} {fmt(lx)} {fmt(lz)}" fill="none" stroke="#2c641a" stroke-width="0.085" stroke-dasharray="0.3 0.22" marker-end="url(#arrG{uid})" opacity="0.95"/>',
        R(x - 0.9, z - 0.9, x + 0.9, z + 0.9, rx=0.2, fill="#78d24f", stroke="#2c641a", stroke_width=0.1),
        T(x, z + 0.23, bid, "mid", "#123208"),
    ])


def d_plat(uid, p):
    if p["type"] == "circle":
        s = C(p["cx"], p["cz"], p["r"], fill="#f7f2e6", stroke="#2f423c", stroke_width=0.09 if not p.get("high") else 0.12)
    else:
        rot = p.get("rot", 0)
        tf = f' transform="rotate({rot} {fmt(p["cx"])} {fmt(p["cz"])})"' if rot else ""
        s = (f'<rect x="{fmt(p["cx"] - p["w"] / 2)}" y="{fmt(p["cz"] - p["h"] / 2)}" width="{fmt(p["w"])}" '
             f'height="{fmt(p["h"])}" fill="#f7f2e6" stroke="#2f423c" stroke-width="0.09"{tf}/>')
    if p.get("label"):
        s += "\n" + T(p["cx"], p["cz"] + 0.26, p["label"], "mid", INK)
    return s


def d_key(uid, kid, x, z):
    return "\n".join([f'<use href="#key{uid}" x="{fmt(x)}" y="{fmt(z)}"/>', T(x, z + 0.29, kid, "kt", "#221b06")])


def d_cp(uid, x, z, label, ty, fill):
    return "\n".join([
        f'<path d="M {fmt(x)} {fmt(z)} V {fmt(z - 1.55)}" stroke="#2c3e38" stroke-width="0.13"/>',
        f'<path d="M {fmt(x)} {fmt(z - 1.55)} L {fmt(x + 1.2)} {fmt(z - 1.2)} L {fmt(x)} {fmt(z - 0.85)} Z" fill="#3d8f7e" stroke="#22332e" stroke-width="0.05"/>',
        C(x, z, 0.26, fill="#f4fbf8", stroke="#22332e", stroke_width=0.08),
        T(x + 0.25, ty, label, "xs", fill, "start"),
    ])


def d_route(uid, pts, rw, kind="main", arrow=True):
    # v4: no fixed player routes are drawn — lily-pad coverage makes routes countless
    if kind in ("main", "alt"):
        return ""
    d = "M " + " L ".join(f"{fmt(x)} {fmt(z)}" for x, z in pts)
    s = f'<path d="{d}" fill="none" stroke="#ffffff" stroke-width="{rw * (1.9 if kind == "main" else 1.6):.2f}" stroke-linecap="round" stroke-linejoin="round" opacity="{0.5 if kind == "main" else 0.42}"/>'
    if kind == "main":
        col, mk, dash, w = "#16363f", f' marker-end="url(#arr{uid})"', "0.26 0.22", rw
    elif kind == "alt":
        col, mk, dash, w = ALT, f' marker-end="url(#arrA{uid})"', "0.34 0.26", rw * 0.82
    elif kind == "red":
        col, mk, dash, w = "#c73a3a", "", "0.3 0.24", rw * 0.85
    else:  # slide cyan
        col, mk, dash, w = "#0f8f86", f' marker-end="url(#arrC{uid})"', "", rw * 1.05
    if not arrow:
        mk = ""
    ds = f' stroke-dasharray="{dash}"' if dash else ""
    s += f'<path d="{d}" fill="none" stroke="{col}" stroke-width="{w:.2f}"{ds} stroke-linecap="round" stroke-linejoin="round"{mk}/>'
    return s


def plat_text(m):
    arr = PLATFORMS[m]
    parts = []
    for p in arr:
        if p.get("high"):
            continue
        if p["type"] == "circle":
            parts.append(f"钥匙台 r{p['r']}@{p['cx']:.1f},{p['cz']:.1f}" if p["label"] is None else f"#{p['label']} ⌀{2 * p['r']:.1f}@({p['cx']:.1f},{p['cz']:.1f})")
        else:
            rot = f"∠{p['rot']}°" if p.get("rot") else ""
            if p["label"] is None:
                parts.append(f"钥匙台 r{p['r']}@({p['cx']:.1f},{p['cz']:.1f})" if p["type"] == "circle" else f"@{p['cx']:.1f},{p['cz']:.1f}")
            else:
                parts.append(f"#{p['label']} {p['w']:.1f}×{p['h']:.1f}{rot}@({p['cx']:.1f},{p['cz']:.1f})")
    return "；".join(parts)


# =====================================================================
# ROWS
# =====================================================================
def pc(mod):
    return sum(1 for p in PLATFORMS[mod] if not p.get("high"))


def row_a1():
    uid = "A1"; rw = 0.15
    g = []; add = g.append
    # A1
    add(R(0, 2, 10, 14, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.15))
    for i in range(4):
        add(R(1.2 + i * 2.05, 2.18, 2.75 + i * 2.05, 2.8, fill="#5d6b65", stroke="#8fa198", stroke_width=0.05))
        add(R(1.2 + i * 2.05, 13.2, 2.75 + i * 2.05, 13.82, fill="#5d6b65", stroke="#8fa198", stroke_width=0.05))
    add(R(4.2, 8.9, 8.6, 9.7, rx=0.18, fill="#8a7a5e", stroke="#6b5c45", stroke_width=0.06))
    # A2
    add(R(10, 3, 11.8, 11, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.12))
    add(R(11.8, 3, 14.5, 11, fill=f"url(#wet{uid})", stroke="#7c9c96", stroke_width=0.1))
    add(R(14.5, 3, 25.5, 11, fill=f"url(#shal{uid})", stroke="#2f8095", stroke_width=0.14))
    add(R(25.5, 3, 27.5, 11, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.12))
    add(R(27.5, 3, 30.5, 11, fill=f"url(#wet{uid})", stroke="#7c9c96", stroke_width=0.1))
    add(R(30.5, 3, 32, 11, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.12))
    # A3
    add(R(32, 1, 34.2, 15, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.12))
    add(R(34.2, 1, 61.4, 15, fill=f"url(#shal{uid})", stroke="#2f8095", stroke_width=0.14))
    add(R(61.4, 1, 64, 15, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.12))
    # platforms
    for m in ("A2", "A3"):
        for p in PLATFORMS[m]:
            add(d_plat(uid, p))
    # mechanisms
    for s in SLABS:
        if s[0] == "S1":
            add(d_slab(uid, *s))
    for t in TILES:
        if t[0] in ("T1", "T2", "T3", "T4", "T5", "T6"):
            add(d_tile(*t))
    # routes main
    add(d_route(uid, [(1.5, 7.0), (10.6, 7.0), (12.6, 6.4), (16.8, 4.8), (19.4, 6.8), (21.8, 5.6), (24.4, 7.2),
                      (26.6, 7.2), (31.0, 7.8), (36.0, 7.6), (42.6, 7.6), (44.8, 6.6), (47.6, 5.2), (50.8, 6.6),
                      (53.4, 8.2), (56.6, 9.6), (58.4, 7.0), (61.0, 7.2), (63.4, 7.6)], rw, "main"))
    # alt: A2 south
    add(d_route(uid, [(10.6, 7.0), (12.8, 8.6), (16.4, 9.0), (19.4, 6.8), (22.4, 9.2), (24.4, 7.2)], rw, "alt", arrow=False))
    # alt: A3 south lane
    add(d_route(uid, [(42.6, 7.6), (44.6, 10.6), (47.8, 8.6), (50.6, 10.2), (53.4, 8.2)], rw, "alt", arrow=False))
    # alt: key2 branch
    add(d_route(uid, [(50.8, 6.6), (54.4, 5.0), (57.2, 4.4), (58.4, 7.0)], rw, "alt", arrow=False))

    # labels
    add(T(5, 0.55, "A1 更衣室", "mt", DARKTXT))
    add(T(5, 1.68, "纯步行 10m", "ms", MUT))
    add(T(5, 12.95, "储物柜 / 长凳 / 出生点", "xs", INK2))
    add(T(21, 0.92, "A2 淋浴走廊 22m", "mt", DARKTXT))
    add(T(21, 2.18, f"湿滑带×2 · 方砖×4 · 平台×{pc('A2')}", "ms", MUT))
    add(T(48, -1.1, "A3 浅水大厅 32m", "mt", DARKTXT))
    add(T(48, 0.16, f"浅水0.6m · S1 + 方砖×2 + 平台×{pc('A3')}（满铺）", "ms", MUT))
    add(T(56.0, 6.4, "钥匙②台", "xs wl", SHAL_INK))
    for (txt, x, z) in [("浅水 0.6m", 20.0, 10.45), ("浅水 0.6m", 37.2, 14.2), ("浅水 0.6m", 59.6, 14.2)]:
        add(T(x, z, txt, "xs wl", SHAL_INK))
    add(C(1.5, 7.0, 0.34, fill="#f4fbf8", stroke="#22332e", stroke_width=0.08))
    add(T(2.55, 6.55, "出生", "xs", INK, "start"))
    add(d_cp(uid, 10.6, 7.0, "CP1", 5.55, INK))
    add(d_key(uid, "①", *KEYS["1"][:2]))
    add(d_key(uid, "②", *KEYS["2"][:2]))
    svg = f'''<svg viewBox="-2.2 -4.8 68.8 23.4" font-size="0.86" role="img" aria-label="段一上排：更衣室、淋浴走廊、浅水大厅">
{defs(uid, 0.82)}
{chr(10).join(g)}
</svg>'''
    return svg


def row_a2():
    uid = "A2r"; rw = 0.12
    g = []; add = g.append
    # A4
    add(R(64, 1, 66, 15, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.12))
    add(R(66, 1, 88.6, 15, fill=f"url(#shal{uid})", stroke="#2f8095", stroke_width=0.14))
    add(R(88.6, 1, 90.2, 15, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.12))
    add(R(90.2, 1, 92.6, 15, fill=f"url(#wet{uid})", stroke="#7c9c96", stroke_width=0.1))
    add(R(92.6, 1, 94, 15, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.12))
    # A5
    add(R(94, 2, 95.8, 14, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.12))
    add(R(95.8, 2, 108, 14, fill=f"url(#shal{uid})", stroke="#2f8095", stroke_width=0.14))
    add(R(108, 2, 110.2, 14, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.12))
    add(R(110.2, 2, 113.2, 14, fill=f"url(#wet{uid})", stroke="#7c9c96", stroke_width=0.1))
    add(R(113.2, 2, 114, 14, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.12))
    add(R(114, 6, 117, 10, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.12))
    for m in ("A4", "A5"):
        for p in PLATFORMS[m]:
            add(d_plat(uid, p))
    for s in SLABS:
        if s[0] in ("S2", "S3", "S4", "S5"):
            add(d_slab(uid, *s))
    for t in TILES:
        if t[0] in ("T7", "T8", "T9", "T10", "T11", "T12", "T13", "T14", "T15", "T16"):
            add(d_tile(*t))
    # main route: A4 north -> A5 north -> exit
    add(d_route(uid, [(65.0, 4.8), (68.4, 4.8), (74.8, 4.8), (77.4, 4.4), (80.8, 5.0), (83.6, 6.8), (86.2, 4.2),
                      (88.8, 4.8), (91.2, 5.0), (94.8, 5.0), (97.4, 5.0), (100.8, 5.0), (103.0, 5.2), (105.8, 6.2),
                      (107.8, 6.8), (110.2, 7.2), (112.0, 7.6), (114.6, 8.0), (116.6, 8.0)], rw, "main"))
    # alt: A4 south via S3
    add(d_route(uid, [(65.2, 10.6), (68.4, 10.6), (74.8, 10.6), (77.2, 11.4), (81.0, 11.2), (84.8, 10.8), (86.6, 7.6),
                      (88.8, 6.8)], rw, "alt", arrow=False))
    add(d_route(uid, [(65.8, 13.0), (69.4, 12.8), (73.4, 13.2), (77.2, 11.4)], rw, "alt", arrow=False))
    add(d_route(uid, [(74.8, 4.8), (78.4, 7.6), (81.0, 11.2)], rw, "alt", arrow=False))
    # alt: A5 south via S5
    add(d_route(uid, [(94.8, 10.4), (97.4, 10.4), (100.8, 10.4), (103.4, 10.2), (106.4, 9.6), (108.6, 9.0), (111.4, 8.6),
                      (114.4, 8.2), (116.6, 8.0)], rw, "alt", arrow=False))
    add(d_route(uid, [(103.0, 5.2), (105.4, 3.6), (107.8, 4.2), (110.0, 5.6), (112.4, 7.0)], rw, "alt", arrow=False))

    add(T(79, -0.9, "A4 断桥池 30m", "mt", DARKTXT))
    add(T(79, 0.25, f"双桥/斜跳 · 方砖×8 + 石板 S2/S3 + 平台×{pc('A4')}", "ms", MUT))
    add(T(103, 0.45, "A5 检票闸口 20m", "mt", DARKTXT))
    add(T(103, 1.65, f"石板 S4/S5 + 方砖×2 + 平台×{pc('A5')}", "ms", MUT))
    add(T(115.5, 5.2, "连接廊 3m", "xs", MUT))
    for (txt, x, z) in [("浅水 0.6m", 68.0, 14.3), ("浅水 0.6m", 97.6, 13.35)]:
        add(T(x, z, txt, "xs wl", SHAL_INK))
    svg = f'''<svg viewBox="62.4 -4.6 56.4 23.4" font-size="0.7" role="img" aria-label="段一下排：断桥池、检票闸口、连接廊">
{defs(uid, 0.65)}
{chr(10).join(g)}
</svg>'''
    return svg


def row_b1():
    uid = "B1r"; rw = 0.2
    g = []; add = g.append
    # B1
    add(R(117, 5, 119.8, 13, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.14))
    add(R(119.8, 2, 148.4, 16, fill=f"url(#deep{uid})", stroke="#1d5b74", stroke_width=0.16))
    add(R(148.4, 5, 151, 13, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.14))
    # B2
    add(R(151, 7, 153.4, 15, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.14))
    add(R(153.4, 2, 176.6, 18, fill=f"url(#deep{uid})", stroke="#1d5b74", stroke_width=0.16))
    add(R(176.6, 6, 179, 16, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.14))
    # B3
    add(R(179, 6, 181.8, 11, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.14))
    add(C(186.6, 8.5, 5.0, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.16))
    add(C(191.0, 11.4, 2.4, fill=f"url(#shal{uid})", stroke="#1f7389", stroke_width=0.13))
    add(R(193.2, 8, 194.6, 14.5, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.12))
    add(R(194.6, 8, 197.6, 14.5, fill=f"url(#wet{uid})", stroke="#7c9c96", stroke_width=0.1))
    add(R(197.6, 8, 199, 14.5, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.12))
    add(C(186.6, 8.5, 1.75, fill=f"url(#hi{uid})", stroke="#5a5238", stroke_width=0.13))
    for m in ("B1", "B2"):
        for p in PLATFORMS[m]:
            add(d_plat(uid, p))
    for s in SLABS:
        if s[0] in ("S6", "S7", "S8", "S9", "S10"):
            add(d_slab(uid, *s))
    for p in PADS:
        if p[0] in ("P1", "P2", "P3"):
            add(d_pad(*p))
    add(d_bounce(uid, *BOUNCES[0]))
    # SL1 spiral
    sp = []
    cx0, cz0, th0 = 186.6, 8.5, math.radians(140)
    endx, endz = 191.0, 11.4
    last = th0 + 1.75 * 2 * math.pi
    for i in range(91):
        c = i / 90
        if c <= 0.85:
            u = c / 0.85
            th = th0 + 1.75 * 2 * math.pi * u
            r = 1.05 + (4.2 - 1.05) * u
            sp.append((cx0 + r * math.cos(th), cz0 + r * math.sin(th)))
        else:
            u = (c - 0.85) / 0.15
            sx = cx0 + 4.2 * math.cos(last)
            sz = cz0 + 4.2 * math.sin(last)
            sp.append((sx + (endx - sx) * u, sz + (endz - sz) * u))
    add(d_route(uid, sp, rw * 0.95, "slide"))
    add(C(185.80, 9.18, 0.3, fill="#0f8f86", stroke="#f4fbf8", stroke_width=0.07))

    # routes
    add(d_route(uid, [(117.4, 9.0), (120.6, 8.4), (123.2, 6.4), (126.4, 9.8), (129.8, 6.2), (132.4, 9.6), (132.4, 6.0),
                      (135.0, 8.2), (141.6, 8.2), (144.4, 5.8), (146.6, 8.6), (148.8, 8.8), (150.2, 9.8), (152.2, 10.2)],
                 rw, "main"))
    add(d_route(uid, [(141.6, 8.2), (144.6, 10.2), (146.6, 8.6)], rw, "alt", arrow=False))
    add(d_route(uid, [(153.6, 9.6), (155.6, 6.8), (161.0, 6.8), (163.6, 5.8), (166.8, 7.2), (170.2, 7.6), (174.4, 7.6),
                      (176.8, 8.4), (178.6, 9.0), (180.2, 8.4), (182.8, 10.2)], rw, "main"))
    add(d_route(uid, [(153.6, 12.6), (155.6, 13.2), (161.0, 13.2), (163.8, 14.6), (167.0, 15.0), (167.6, 11.2),
                      (170.2, 11.6), (174.4, 11.6), (176.8, 10.6), (178.6, 9.8), (180.2, 8.8)], rw, "alt", arrow=False))
    add(d_route(uid, [(161.0, 6.8), (164.4, 9.6), (166.8, 7.2)], rw, "alt", arrow=False))
    add(d_route(uid, [(164.4, 9.6), (167.6, 11.2), (170.2, 11.6)], rw, "alt", arrow=False))
    add(d_route(uid, [(182.8, 10.6), (184.0, 11.0), (185.8, 9.4), (187.6, 7.5), (185.8, 9.18)], rw, "main"))
    add(d_route(uid, [(191.0, 11.4), (193.4, 11.5), (195.2, 11.2), (198.4, 10.6), (199.6, 10.4)], rw, "main"))

    # monster route part 1
    add(d_route(uid, [(120.8, 14.6), (130, 14.9), (140, 14.9), (148, 14.6), (150.2, 13.2), (153.0, 14.8), (159, 16.2),
                      (165, 15.7), (170, 16.7), (174.8, 15.4), (177.8, 13.4), (180.6, 10.6), (184.2, 11.2), (188.2, 12.6),
                      (193.4, 12.6), (197.2, 12.4), (199.4, 13.2)], rw, "red"))

    # labels
    add(T(133.5, 0.55, "B1 深水泳道 34m", "mt", DARKTXT))
    add(T(133.5, 1.78, f"深水2.4m · 浮垫P1–P3 + 平台×{pc('B1')} + 石板S6", "ms", MUT))
    add(T(165, 0.55, "B2 移动石板池 28m", "mt", DARKTXT))
    add(T(165, 1.78, f"深水2.4m · 石板S7–S10 + 平台×{pc('B2')}", "ms", MUT))
    add(T(189.2, 2.1, "B3 螺旋滑梯塔 ⌀10", "mt", DARKTXT))
    add(T(189.2, 3.22, "塔顶高台3m(钥匙③) + SL1 7s", "ms", MUT))
    pass
    pass
    add(T(191.0, 12.75, "浅潭 0.6m", "xs wl", SHAL_INK))
    add(T(189.5, 14.85, "SL1 螺旋 7s → 浅潭", "xs", MUT))
    add(d_cp(uid, 118.5, 9.0, "CP2", 7.55, INK))
    add(C(120.8, 14.6, 0.95, fill="none", stroke="#ff6b6b", stroke_width=0.12, stroke_dasharray="0.34 0.26"))
    add(C(120.8, 14.6, 0.4, fill="#ff6b6b"))
    add(T(120.8, 17.3, "怪物入场口 0:10 · 驻点0", "xs", RED_DARK))
    add(C(165.0, 11.4, 0.52, fill="none", stroke="#ffe1e1", stroke_width=0.12))
    add(C(165.0, 11.4, 0.22, fill="#ffe1e1"))
    add(T(165.0, 13.05, "驻点1", "xs", "#fff1f1"))
    add(d_key(uid, "③", *KEYS["3"][:2]))
    add(T(126.5, 19.45, "红色虚线：怪物水路（深水 / 池底涵洞，仅怪物可走）", "xs", RED_DARK, "start"))
    svg = f'''<svg viewBox="115 -5 85.6 25.2" font-size="1.05" role="img" aria-label="段二上排：深水泳道、移动石板池、螺旋滑梯塔">
{defs(uid, 1.0)}
{chr(10).join(g)}
</svg>'''
    return svg


def row_b2():
    uid = "B2r"; rw = 0.15
    g = []; add = g.append
    # B4
    add(R(199, 5.5, 201.6, 13.5, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.14))
    add(R(201.6, 3, 222.2, 17, fill=f"url(#deep{uid})", stroke="#1d5b74", stroke_width=0.16))
    add(R(222.2, 5.5, 225, 13.5, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.14))
    add(R(209.4, 6.4, 214.0, 9.0, fill=f"url(#hi{uid})", stroke="#5a5238", stroke_width=0.15))
    add(R(214.0, 6.9, 216.8, 8.5, fill="#e0cf9f", stroke="#5a5238", stroke_width=0.12))
    add(f'<path d="M 214.7 7.7 H 216.3" stroke="#5a5238" stroke-width="0.1" marker-end="url(#arrG{uid})"/>')
    # B5
    add(R(225, 5.5, 227.4, 12.5, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.14))
    add(R(227.4, 2, 251.6, 16, fill=f"url(#deep{uid})", stroke="#1d5b74", stroke_width=0.16))
    add(R(251.6, 4.5, 255, 13.5, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.14))
    add(R(255, 6.5, 258, 9.5, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.12))
    for m in ("B4", "B5"):
        for p in PLATFORMS[m]:
            add(d_plat(uid, p))
    for b in BOUNCES:
        if b[0] in ("BP2", "BP3", "BP4", "BP5", "BP6"):
            add(d_bounce(uid, *b))
    for p in PADS:
        if p[0] in ("P4", "P5", "P6", "P7", "P8", "P9"):
            add(d_pad(*p))
    # routes
    add(d_route(uid, [(198.0, 10.2), (200.2, 7.4), (203.2, 6.6), (205.6, 7.4), (212.2, 7.6), (215.4, 7.7), (218.2, 7.4),
                      (220.2, 10.4), (223.4, 10.4), (226.4, 9.8)], rw, "main"))
    add(d_route(uid, [(198.0, 11.9), (204.0, 12.4), (211.0, 8.6), (214.8, 7.8)], rw, "alt", arrow=False))
    add(d_route(uid, [(218.2, 7.4), (220.4, 5.2), (222.6, 5.2), (225.4, 8.2)], rw, "alt", arrow=False))
    add(d_route(uid, [(226.8, 9.6), (230.2, 6.4), (233.4, 8.8), (237.0, 9.6), (241.0, 9.8), (245.4, 11.8), (249.8, 10.2),
                      (252.0, 10.4), (253.2, 11.8), (255.2, 9.6), (257.6, 8.0), (259.4, 8.0)], rw, "main"))
    add(d_route(uid, [(226.8, 11.8), (230.6, 11.8), (233.4, 8.8), (235.4, 5.6), (237.0, 9.6), (239.4, 6.6), (243.4, 7.6),
                      (245.4, 11.8), (248.2, 8.0), (249.8, 10.2)], rw, "alt", arrow=False))
    # monster part 2
    add(d_route(uid, [(198.0, 13.2), (203.0, 14.8), (209.0, 14.8), (219.0, 14.8), (221.6, 13.4), (223.4, 10.8),
                      (225.8, 10.0), (228.6, 12.6), (236, 14.6), (244, 14.6), (250.6, 13.2), (252.8, 10.2), (255.0, 8.6),
                      (257.6, 8.0), (259.6, 8.0)], rw, "red"))

    add(T(212, 0.8, "B4 跳台高台 26m", "mt", DARKTXT))
    add(T(212, 1.86, f"弹跳BP2/BP3 → 高台3m + 坡道 + 落点平台×{pc('B4')}", "ms", MUT))
    add(T(240, 0.8, "B5 浮垫链池 30m", "mt", DARKTXT))
    add(T(240, 1.86, f"下沉浮垫×6 + 平台×{pc('B5')} · 1/2/3人=3.0/2.0/1.5s", "ms", MUT))
    pass
    pass
    add(T(220.8, 9.62, "坡道", "xs", DEEP_INK))
    add(T(211.95, 7.95, "高台 3m", "xs", INK))
    add(T(257.3, 4.85, "连接廊 3m", "xs", MUT))
    add(d_key(uid, "④", *KEYS["4"][:2]))
    add(T(199.6, 19.3, "← 上排 B3 出口（x 199）", "xs", DIM, "start"))
    svg = f'''<svg viewBox="197.6 -5 62.8 25.8" font-size="0.78" role="img" aria-label="段二下排：跳台高台、浮垫链池、连接廊">
{defs(uid, 0.72)}
{chr(10).join(g)}
</svg>'''
    return svg


def row_c():
    uid = "Cr"; rw = 0.2
    g = []; add = g.append
    # C1
    add(R(258, 4, 260.4, 12, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.14))
    add(R(258.6, 4, 260.4, 12, fill=f"url(#wet{uid})", stroke="#7c9c96", stroke_width=0.1))
    add(R(260.4, 4, 275.6, 12, fill=f"url(#shal{uid})", stroke="#1f7389", stroke_width=0.14))
    add(R(275.6, 4, 280, 12, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.14))
    add(R(276.2, 4, 278.4, 12, fill=f"url(#wet{uid})", stroke="#7c9c96", stroke_width=0.1))
    # C2
    add(R(280, 5, 282.8, 13, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.14))
    add(R(282.8, 2, 313.4, 16, fill=f"url(#deep{uid})", stroke="#1d5b74", stroke_width=0.16))
    add(R(305.6, 9.0, 313.4, 13.5, fill=f"url(#shal{uid})", stroke="#1f7389", stroke_width=0.12))
    add(R(313.4, 4.5, 318, 14, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.14))
    add(R(313.8, 4.5, 315.8, 14, fill=f"url(#wet{uid})", stroke="#7c9c96", stroke_width=0.1))
    add(R(291.6, 6.6, 297.2, 9.2, fill=f"url(#hi{uid})", stroke="#5a5238", stroke_width=0.15))
    # C3
    add(R(318, 4, 320.4, 12, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.14))
    add(R(320.4, 2, 329.4, 14, fill=f"url(#deep{uid})", stroke="#1d5b74", stroke_width=0.16))
    add(R(329.4, 2, 340, 14, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.15))
    for m in ("C1", "C2", "C3"):
        for p in PLATFORMS[m]:
            add(d_plat(uid, p))
    for s in SLABS:
        if s[0] in ("S11", "12"):
            pass
    for s in SLABS:
        if s[0] in ("S11", "S12"):
            add(d_slab(uid, *s))
    for b in BOUNCES:
        if b[0] in ("BP4", "BP5", "BP6"):
            add(d_bounce(uid, *b))
    # SL2 quadratic bezier
    p0, p1, p2 = (296.4, 7.8), (303.0, 10.4), (309.4, 11.2)
    sl2 = []
    for i in range(25):
        t = i / 24
        x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0]
        z = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]
        sl2.append((x, z))
    add(d_route(uid, sl2, rw * 0.9, "slide"))
    add(C(296.4, 7.8, 0.3, fill="#0f8f86", stroke="#f4fbf8", stroke_width=0.07))

    # gate
    add(R(336.85, 2.0, 337.15, 6.6, fill="#f3ecda", stroke="#5b6a63", stroke_width=0.06))
    add(R(336.85, 9.8, 337.15, 14.0, fill="#f3ecda", stroke="#5b6a63", stroke_width=0.06))
    add(R(336.8, 6.6, 337.2, 9.8, fill="#ffd166", stroke="#8a6710", stroke_width=0.07))
    add(R(332.4, 7.2, 334.0, 8.8, rx=0.2, fill="#1f6d7c", stroke="#0b3540", stroke_width=0.09))
    add(C(333.2, 8.0, 0.32, fill="#9fe8dc"))

    # routes
    add(d_route(uid, [(258.2, 8.0), (260.6, 7.6), (262.2, 7.4), (267.0, 7.4), (269.6, 5.4), (272.2, 5.2), (271.8, 8.6),
                      (274.0, 7.4), (276.4, 7.6), (279.2, 8.4)], rw, "main"))
    add(d_route(uid, [(267.0, 7.4), (269.4, 9.8), (272.8, 11.0), (275.8, 10.4), (279.0, 9.4)], rw, "alt", arrow=False))
    add(d_route(uid, [(280.8, 9.0), (282.0, 7.4), (285.2, 7.0), (293.0, 7.8), (296.4, 7.8)] + sl2 +
                [(311.4, 11.2), (314.6, 10.6), (317.4, 8.6)], rw, "main"))
    add(d_route(uid, [(281.0, 11.4), (284.8, 11.8), (286.6, 12.2), (294.4, 8.2), (296.6, 8.0)], rw, "alt", arrow=False))
    add(d_route(uid, [(297.0, 9.4), (298.8, 11.4), (302.0, 13.0), (305.0, 12.6), (307.8, 11.8)], rw, "alt"))
    add(d_route(uid, [(318.4, 8.0), (320.6, 5.6), (322.2, 5.4), (326.6, 5.4), (329.8, 6.2), (333.2, 8.0), (337.0, 8.0),
                      (338.8, 8.0)], rw, "main"))
    add(d_route(uid, [(318.6, 10.4), (320.8, 10.4), (323.2, 10.4), (325.8, 11.6), (328.2, 10.2), (331.0, 9.8),
                      (333.6, 9.0)], rw, "alt", arrow=False))
    # monster
    add(d_route(uid, [(258.4, 8.0), (261.2, 10.4), (267.2, 10.6), (274.8, 10.6), (277.6, 9.6), (280.6, 9.6), (283.6, 12.6),
                      (289.0, 14.6), (298.6, 13.6), (305.8, 14.2), (311.2, 13.2), (314.2, 11.8), (317.0, 10.0),
                      (319.8, 10.8), (322.6, 12.8), (327.4, 12.8), (330.6, 11.6), (336.3, 9.4)], rw, "red"))

    add(T(269, 2.3, "C1 泵房走廊 22m", "mt", DARKTXT))
    add(T(269, 3.4, f"浅水0.6m · 湿滑×2 · S11 + 平台×{pc('C1')}", "ms", MUT))
    add(T(299, 0.22, "C2 泵心大厅 38m", "mt", DARKTXT))
    add(T(299, 1.24, f"深水2.4m + 缓流池0.6m · BP4–BP6 → 泵架3m + SL2 + 平台×{pc('C2')}", "ms", MUT))
    add(T(329.6, 0.22, "C3 闸门房 22m", "mt", DARKTXT))
    add(T(329.6, 1.24, "深水2.4m + 闸门平台（步行 10.6m）", "ms", MUT))
    add(T(263.2, 11.35, "浅水 0.6m", "xs", SHAL_INK))
    pass
    add(T(309.6, 14.6, "缓流池 0.6m", "xs wl", DEEP_INK2))
    pass
    add(T(294.4, 7.95, "泵架 3m", "xs", INK))
    add(T(308.4, 8.35, "SL2 6s", "xs", DEEP_INK))
    add(T(272.2, 6.62, "钥匙台", "xs wl", SHAL_INK))
    add(T(333.2, 6.75, "控制台", "xs", INK))
    add(T(333.2, 9.75, "按住 2.5s 开门", "xs", INK))
    add(T(339.6, 15.2, "闸门 x=337.0 · 门洞 z 6.6–9.8", "xs", DARKTXT, "end"))
    add(T(339.6, 16.1, "穿门 x≥337.8 即逃出", "xs", DARKTXT, "end"))
    add(d_key(uid, "⑤", *KEYS["5"][:2]))
    add(C(298.6, 13.6, 0.55, fill="none", stroke="#ff9d9d", stroke_width=0.12))
    add(C(298.6, 13.6, 0.24, fill="#ff9d9d"))
    add(T(300.8, 13.2, "驻点2", "xs", RED_WAT, "start"))
    add(f'<path d="M 338.6 8.0 l 0.9 0" stroke="#16363f" stroke-width="0.2" marker-end="url(#arr{uid})"/>')
    add(T(338.0, 5.8, "出口", "xs", INK))
    svg = f'''<svg viewBox="256 -4.6 86 24" font-size="1.06" role="img" aria-label="段三：泵房走廊、泵心大厅、闸门房">
{defs(uid, 1.0)}
{chr(10).join(g)}
</svg>'''
    return svg


CSS = '''
:root{--bg:#0a100f;--card:#101917;--card2:#0c1412;--line:#22322f;--text:#e3eee9;--muted:#8ea39c;--dim:#6c8079;--teal:#7fe0cf;--gold:#f5c869;}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:radial-gradient(1100px 480px at 15% -10%, #12312d 0%, transparent 60%),radial-gradient(900px 420px at 95% 0%, #102a33 0%, transparent 55%),var(--bg);color:var(--text);font-family:"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",system-ui,-apple-system,sans-serif;line-height:1.55;padding:26px 16px 48px}
.wrap{max-width:1180px;margin:0 auto}
.eyebrow{font-size:12px;letter-spacing:.22em;color:var(--teal);font-weight:700;text-transform:uppercase}
h1{font-size:30px;line-height:1.2;margin:8px 0 8px;letter-spacing:.02em}
.sub{color:var(--muted);font-size:14px;margin:0 0 14px;max-width:960px}
.kpis{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;margin:12px 0 16px}
.kpi{background:linear-gradient(180deg,#0f1b18,#0c1412);border:1px solid var(--line);border-radius:12px;padding:9px 11px}
.kpi b{display:block;font-size:20px;color:#ecf7f3;line-height:1.2}
.kpi span{font-size:11.5px;color:var(--muted);letter-spacing:.04em}
.kpi em{font-style:normal;color:var(--teal)}
.flowbar{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 16px}
.flowchip{display:flex;align-items:center;gap:8px;padding:7px 12px;border-radius:999px;background:#0f1a18;border:1px solid var(--line);font-size:13px;color:#cfe0da}
.flowchip b{color:var(--teal);font-weight:800;letter-spacing:.08em}
.flowchip i{font-style:normal;color:var(--muted);font-size:12px}
.legend{background:linear-gradient(180deg,#0f1917,#0c1412);border:1px solid var(--line);border-radius:16px;padding:14px 16px 12px;margin-bottom:22px}
.legend h3{margin:0 0 10px;font-size:13px;letter-spacing:.12em;color:var(--muted);font-weight:700}
.legend-grid{display:flex;flex-wrap:wrap;gap:8px 16px}
.lg{display:flex;align-items:center;gap:7px;font-size:12.5px;color:#cbdcd6;white-space:nowrap}
.sw{width:20px;height:14px;border-radius:4px;flex:0 0 auto;border:1px solid rgba(255,255,255,.18)}
.sw.dry{background-color:#e8e2d2;background-image:linear-gradient(rgba(120,110,90,.25) 1px,transparent 1px),linear-gradient(90deg,rgba(120,110,90,.25) 1px,transparent 1px);background-size:5px 5px}
.sw.shallow{background:#9fd7e1}
.sw.deep{background:#2f7e9a}
.sw.wet{background:repeating-linear-gradient(135deg,#6fa9a2 0 3px,#d9d5c5 3px 6px)}
.sw.plat{background:#f7f2e6;border-color:#2f423c}
.sw.slab{background:#35b8ff}
.sw.crack{background:#ff8f66}
.sw.pad{background:#f5c63a}
.sw.bounce{background:#78d24f}
.sw.slide{background:#0f8f86}
.sw.high{background:repeating-linear-gradient(45deg,#b39d6b 0 2px,#dccb9f 2px 5px)}
.sw.key{background:radial-gradient(circle at 50% 50%,#f5c869 0 46%,transparent 50%)}
.sw.cp{background:linear-gradient(90deg,transparent 44%,#2c3e38 44% 56%,transparent 56%),linear-gradient(0deg,transparent 55%,#3d8f7e 55%)}
.sw.route{background:linear-gradient(90deg,#16363f 0 45%,transparent 45% 55%,#16363f 55%)}
.sw.alt{background:linear-gradient(90deg,#8a4b12 0 45%,transparent 45% 55%,#8a4b12 55%)}
.sw.culvert{background:transparent;border:1.5px dashed #ff6b6b}
.sw.gate{background:linear-gradient(90deg,#f3ecda 0 36%,#ffd166 36% 64%,#f3ecda 64% 100%)}
.card{background:linear-gradient(180deg,var(--card),var(--card2));border:1px solid var(--line);border-radius:18px;padding:18px 18px 16px;margin-bottom:22px;box-shadow:0 18px 40px rgba(0,0,0,.35)}
.card-head{display:flex;align-items:flex-start;gap:14px;margin-bottom:8px}
.num{flex:0 0 auto;width:44px;height:44px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:20px;color:#06201b;background:linear-gradient(160deg,#9ff0e0,#4fbfae)}
.card h2{margin:1px 0 4px;font-size:19px;letter-spacing:.02em}
.meta{margin:0;color:var(--muted);font-size:12.5px}
.stat{margin-left:auto;flex:0 0 auto;font-size:12px;color:var(--teal);border:1px solid rgba(127,224,207,.35);border-radius:999px;padding:5px 11px;background:rgba(127,224,207,.06);white-space:nowrap}
.rowcap{font-size:12px;color:var(--muted);margin:8px 2px 2px;letter-spacing:.05em}
.svg-wrap{overflow-x:auto;padding:4px 0 2px;-webkit-overflow-scrolling:touch}
.svg-wrap svg{display:block;width:100%;min-width:1040px;height:auto}
.scroll-hint{display:none;font-size:12px;color:var(--dim);margin:2px 0 0}
@media (max-width:900px){.scroll-hint{display:block}.stat{display:none}h1{font-size:25px}.kpis{grid-template-columns:repeat(3,minmax(0,1fr))}}
.notes{margin:10px 0 0;padding:0;list-style:none;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 20px}
@media (max-width:760px){.notes{grid-template-columns:1fr}}
.notes li{font-size:12.5px;color:#c4d5cf;padding-left:14px;position:relative;line-height:1.6}
.notes li::before{content:"";position:absolute;left:0;top:.62em;width:6px;height:6px;border-radius:2px;background:var(--teal);opacity:.75}
.notes b{color:#eaf4f0}
.notes .plist{color:#a9c3bb}
svg text{font-family:inherit}
.mt{font-size:1.08em;font-weight:800}
.ms{font-size:.74em;font-weight:500}
.lbl{font-size:.95em;font-weight:700}
.sm{font-size:.82em;font-weight:500}
.xs{font-size:.72em;font-weight:500}
.wl{paint-order:stroke;stroke:#f3faf7;stroke-width:.26;stroke-linejoin:round}
.mid{font-size:.72em;font-weight:800}
.kt{font-size:.84em;font-weight:800}
.totals h3{margin:4px 0 10px;font-size:16px;letter-spacing:.04em}
table.tb{width:100%;border-collapse:collapse;font-size:13px;margin:0 0 16px}
table.tb th,table.tb td{border-bottom:1px solid var(--line);padding:7px 8px;text-align:left;color:#c9dbd4}
table.tb th{color:var(--muted);font-weight:600;font-size:12px;letter-spacing:.06em}
table.tb td.n,table.tb th.n{text-align:right;font-variant-numeric:tabular-nums;color:#eaf4f0;font-weight:700;white-space:nowrap}
table.tb tr.sum td{color:var(--teal);font-weight:800}
.grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 22px}
@media (max-width:820px){.grid2{grid-template-columns:1fr}}
.foot{margin-top:26px;color:var(--dim);font-size:12px;border-top:1px dashed var(--line);padding-top:14px}
.foot b{color:var(--muted)}
'''


def card(head, rows, notes, hint=True):
    body = ""
    for cap, svg in rows:
        body += f'<div class="rowcap">{cap}</div><div class="svg-wrap">{svg}</div>'
    return f'<section class="card">{head}{body}{"<p class=scroll-hint>← 左右滑动查看完整地图 →</p>" if hint else ""}{notes}</section>'


def head(num, title, meta, stat):
    return (f'<div class="card-head"><div class="num">{num}</div><div><h2>{title}</h2><p class="meta">{meta}</p></div>'
            f'<div class="stat">{stat}</div></div>')


def stats():
    plats = all_platforms()
    ordinary = [p for p in plats if not p.get("high")]
    areas = sorted(area_of(p) for p in ordinary)
    dims = set()
    rots = 0
    circles = 0
    for p in ordinary:
        if p["type"] == "circle":
            dims.add("circle")
            circles += 1
        else:
            a, b = sorted((round(p["w"], 2), round(p["h"], 2)))
            dims.add(f"{a}x{b}")
            if p.get("rot"):
                rots += 1
    return ordinary, areas, dims, rots, circles


def _diag_all():
    out = {}
    for mod, pool in POOLS.items():
        pads = [shape_of(p) for p in PLATFORMS[mod] if not p.get("high")]
        ex = _extras_for(mod)
        d = _lily.analyze_pool(mod, pool, pads, ex)
        mech_here = [sh for sh in _high_shapes(mod)]
        x0, z0, x1, z1 = pool
        for sid, ax, bx, z, per in SLABS:
            if x0 <= ax <= x1 and z0 <= z <= z1:
                mech_here.append(rect_shape(ax - 1, z - 1, bx + 1, z + 1))
        for tid, x, z in TILES:
            if x0 <= x <= x1 and z0 <= z <= z1:
                mech_here.append(rect_shape(x - 0.9, z - 0.9, x + 0.9, z + 0.9))
        for pid, x, z in PADS:
            if x0 <= x <= x1 and z0 <= z <= z1:
                mech_here.append(rect_shape(x - 1, z - 1, x + 1, z + 1))
        for bid, x, z, lx, lz in BOUNCES:
            if x0 <= x <= x1 and z0 <= z <= z1:
                mech_here.append(rect_shape(x - 0.9, z - 0.9, x + 0.9, z + 0.9))
        wm = _lily.coverage_with_mechanisms(pool, pads, ex, mech_here)
        d["worst_all"] = wm
        d["mech_here"] = len(mech_here)
        out[mod] = d
    return out


MOD_NAME = {
    "A2": "A2 淋浴走廊", "A3": "A3 浅水大厅", "A4": "A4 断桥池", "A5": "A5 检票闸口",
    "B1": "B1 深水泳道", "B2": "B2 移动石板池", "B4": "B4 跳台高台", "B5": "B5 浮垫链池",
    "C1": "C1 泵房走廊", "C2": "C2 泵心大厅", "C3": "C3 闸门房",
}
MECH_TXT = {
    "A2": "塌陷方砖 T1–T4 夹在平台之间（2×2 交错）",
    "A3": "移动石板 S1（36.0–42.6, z 7.6）+ 方砖 T5/T6",
    "A4": "双石板 S2/S3（68.4–74.8）+ 方砖 T7–T14",
    "A5": "双石板 S4/S5（97.4–100.8）+ 方砖 T15/T16",
    "B1": "浮垫 P1–P3 + 石板 S6（135.0–141.6, z 8.2）",
    "B2": "四条石板 S7–S10（两条横向轨道 ×2）",
    "B4": "弹跳板 BP2/BP3 → 3m 高台（4.6×2.6）+ 坡道",
    "B5": "浮垫 P4–P9（6 个）散在平台之间",
    "C1": "石板 S11（262.2–267.0, z 7.4）+ 钥匙台 K",
    "C2": "弹跳 BP4–BP6 → 泵架高台 3m + 滑梯 SL2（6s 落缓流池）",
    "C3": "石板 S12（322.2–326.6, z 5.4）",
}
POOL_TXT = {
    "A2": "池 11×8m", "A3": "池 27.2×14m", "A4": "池 22.6×14m", "A5": "池 12.2×12m",
    "B1": "池 28.6×14m", "B2": "池 23.2×16m", "B4": "池 20.6×14m", "B5": "池 24.2×14m",
    "C1": "池 15.2×8m", "C2": "池 30.6×14m", "C3": "池 9×12m",
}


def build():
    errs, plats = validate()
    if errs:
        print("VALIDATION ERRORS:", len(errs))
        for e in errs[:80]:
            print(" -", e)
    else:
        print("VALIDATION OK")
    ordinary, areas, dims, rots, circles = stats()
    DIAG = _diag_all()
    print("platforms: ordinary", len(ordinary), "high", len(plats) - len(ordinary), "total", len(plats))
    print("area min/avg/max", round(areas[0], 2), round(sum(areas) / len(areas), 2), round(areas[-1], 2))
    print("shapes", len(dims), "rect-rotated", rots, "circles", circles)
    for mod in POOLS:
        d = DIAG[mod]
        print(f"  {mod}: pads={d['pads']:2d} deg {d['deg_min']}/{d['deg_avg']:.1f} (>=2: {d['deg_ge2']}/{d['pads']}) "
              f"2conn_breaks={len(d['breaks_2conn'])} gapPad={d['worst_gap']:.2f} gapAll={d['worst_all'][0]:.2f}")

    def pcount(*mods):
        return sum(pc(m) for m in mods)

    a_ord = pcount("A2", "A3", "A4", "A5")
    b_ord = pcount("B1", "B2", "B4", "B5")
    c_ord = pcount("C1", "C2", "C3")

    worst_gap = max(d["worst_gap"] for d in DIAG.values())
    worst_all = max(d["worst_all"][0] for d in DIAG.values())
    avg_deg = sum(d["deg_avg"] * d["pads"] for d in DIAG.values()) / sum(d["pads"] for d in DIAG.values())
    min_deg = min(d["deg_min"] for d in DIAG.values())
    two_conn_ex = [m for m, d in DIAG.items() if d["breaks_2conn"]]
    max_pool_pads = max(d["pads"] for d in DIAG.values())
    min_pool_pads = min(d["pads"] for d in DIAG.values())

    def diag_li(mod):
        d = DIAG[mod]
        return (f'<li><b>{MOD_NAME[mod]}</b>（{POOL_TXT[mod]}）：落点平台 <b>{d["pads"]} 个</b>铺满整片水面；'
                f'平均每个平台 <b>{d["deg_avg"]:.1f}</b> 个可达邻点，池内任意点到最近平台的空隙最大 <b>{d["worst_gap"]:.2f}m</b>'
                f'（算上机关/高台 {d["worst_all"][0]:.2f}m）；机关：{MECH_TXT[mod]}。</li>')

    notes_a = ("<ul class=\"notes\">"
               + diag_li("A2") + diag_li("A3") + diag_li("A4") + diag_li("A5")
               + f'<li><b>段一统计</b>：117m · 机关 <b>21</b>（石板 5 / 方砖 16）· 落点平台 <b>{a_ord}</b> 个 · 湿滑 4 段 · 浅水 4 片 · 钥匙 ①②。</li></ul>')
    notes_b = ("<ul class=\"notes\">"
               + diag_li("B1") + diag_li("B2")
               + '<li><b>B3 螺旋滑梯塔</b>：塔基 ⌀10；弹跳板 <b>BP1</b> (184.0, 11.0) → <b>塔顶高台 r1.75 / 3m</b>（钥匙③ (187.6, 7.5)）；滑梯 SL1 7s 落浅潭 ⌀4.8 (191.0, 11.4) → 出口台。</li>'
               + diag_li("B4") + diag_li("B5")
               + f'<li><b>段二统计</b>：141m · 机关 <b>18</b>（石板 5 / 浮垫 9 / 弹跳 3 / 滑梯 1）· 落点平台 <b>{b_ord}</b> 个 + 2 座 3m 高台（B3 塔顶、B4 高台）+ 1 坡道 · 湿滑 1 段 · 深水 4 + 浅潭 1。</li></ul>')
    notes_c = ("<ul class=\"notes\">"
               + diag_li("C1") + diag_li("C2") + diag_li("C3")
               + f'<li><b>段三统计</b>：82m · 机关 <b>6</b>（石板 2 / 弹跳 3 / 滑梯 1）· 落点平台 <b>{c_ord}</b> 个 + 1 座 3m 高台（C2 泵架）· 湿滑 3 段 · 浅水 2 + 深水 2 · 控制台 (333.2, 8.0)、闸门 x=337.0（门洞 z 6.6–9.8）、穿门 x≥337.8 逃出。</li></ul>')

    a_card = card(head("A", "段一 · 更衣与浅水跑酷", "0:00–1:40 · 浅水 0.6m + 干地 · 荷叶式平台铺满每片水面，<b>不设固定路线</b>，任意方向都能连跳",
                        f"A1 → connAB · 117m · 平台 {a_ord}"),
                  [("上排 · A1 → A3（x 0–64）· 更衣室 / 淋浴走廊 / 浅水大厅", row_a1()),
                   ("下排 · A4 → 连接廊 AB（x 64–117）· 断桥池 / 检票闸口", row_a2())], notes_a)
    b_card = card(head("B", "段二 · 深水跑酷与滑梯塔", "1:40–3:40 · 深水 2.4m（×0.65）· 平台像荷叶盖满整池，浮垫 / 石板 / 弹跳 / 滑梯散布其间",
                        f"B1 → connBC · 141m · 平台 {b_ord}+2 高台"),
                  [("上排 · B1 → B3（x 117–199）· 深水泳道 / 移动石板池 / 螺旋滑梯塔", row_b1()),
                   ("下排 · B4 → 连接廊 BC（x 199–258，接上排 B3 出口）· 跳台高台 / 浮垫链池", row_b2())], notes_b)
    c_card = card(head("C", "段三 · 泵房与出口闸", "3:40–6:30 · 深水 + 高台 · 泵架弹跳 / 泄水滑道 / 快石板 + 满铺平台",
                        f"C1 → C3 · 82m · 平台 {c_ord}+1 高台"),
                  [("C1 → C3（x 258–340）· 泵房走廊 / 泵心大厅 / 闸门房", row_c())], notes_c)

    two_conn_txt = ("11 个水池全部满足「入口 ↔ 出口」2-连通（删掉任意 1 个平台仍可绕行）" if not two_conn_ex
                    else ("11 个水池中 10 个满足 2-连通；仅 A2 入口受 T1/T2 两块方砖夹道限制只有 1 个平台入口（仍可由 T1–T4 进入）" if two_conn_ex == ["A2"]
                          else "2-连通例外：" + "、".join(two_conn_ex)))

    totals = f'''
<section class="card totals">
  <h2 style="margin-top:0">全图统计与自检（v4 · 荷叶满铺 · 340m）</h2>
  <div class="grid2">
    <div>
      <table class="tb">
        <tr><th>机关类型</th><th class="n">段一</th><th class="n">段二</th><th class="n">段三</th><th class="n">合计</th></tr>
        <tr><td>移动蓝色石板（S1–S12）</td><td class="n">5</td><td class="n">5</td><td class="n">2</td><td class="n">12</td></tr>
        <tr><td>塌陷方砖（T1–T16）</td><td class="n">16</td><td class="n">0</td><td class="n">0</td><td class="n">16</td></tr>
        <tr><td>下沉浮垫（P1–P9）</td><td class="n">0</td><td class="n">9</td><td class="n">0</td><td class="n">9</td></tr>
        <tr><td>弹跳板（BP1–BP6）</td><td class="n">0</td><td class="n">3</td><td class="n">3</td><td class="n">6</td></tr>
        <tr><td>水滑梯（SL1–SL2）</td><td class="n">0</td><td class="n">1</td><td class="n">1</td><td class="n">2</td></tr>
        <tr class="sum"><td>合计</td><td class="n">21</td><td class="n">18</td><td class="n">6</td><td class="n">45</td></tr>
      </table>
    </div>
    <div>
      <table class="tb">
        <tr><th>平台 / 水区 / 湿滑</th><th class="n">段一</th><th class="n">段二</th><th class="n">段三</th><th class="n">合计</th></tr>
        <tr><td>落点平台（≤4 m²，含钥匙台）</td><td class="n">{a_ord}</td><td class="n">{b_ord}</td><td class="n">{c_ord}</td><td class="n">{len(ordinary)}</td></tr>
        <tr><td>3m 高台（弹跳/滑梯落点）</td><td class="n">0</td><td class="n">2</td><td class="n">1</td><td class="n">3</td></tr>
        <tr class="sum"><td>静态平台合计</td><td class="n">{a_ord}</td><td class="n">{b_ord + 2}</td><td class="n">{c_ord + 1}</td><td class="n">{len(plats)}</td></tr>
        <tr><td>湿滑带（段）</td><td class="n">4</td><td class="n">1</td><td class="n">3</td><td class="n">8</td></tr>
        <tr><td>浅水池（0.6m）</td><td class="n">4</td><td class="n">1</td><td class="n">2</td><td class="n">7</td></tr>
        <tr><td>深水池（2.4m）</td><td class="n">0</td><td class="n">4</td><td class="n">2</td><td class="n">6</td></tr>
      </table>
    </div>
  </div>
  <table class="tb">
    <tr><th>落点平台核对（荷叶满铺）</th><th>数值 / 说明</th></tr>
    <tr><td>数量</td><td>{len(ordinary)} 个落点平台（另有 3 座 3m 高台）；段一 {a_ord} / 段二 {b_ord} / 段三 {c_ord}；单个水池 {min_pool_pads}–{max_pool_pads} 个，铺满池子的长度与宽度（不再只聚在一侧）</td></tr>
    <tr><td>面积</td><td>全部 ≤ 4 m²：最小 {areas[0]:.2f} m²（1.0×1.0），平均 {sum(areas)/len(areas):.2f} m²，最大 {areas[-1]:.2f} m²（钥匙台圆 r1.05）；普通平台最大 1.8×1.6 = 2.88 m²</td></tr>
    <tr><td>形状 / 尺寸</td><td>方形、长方形（共 {len(dims) - 1} 种矩形尺寸，1.0×1.0 – 1.9×1.3）+ 圆形（r0.62–0.94，共 {circles - 2} 个；另有 2 个钥匙圆台 r1.05），合计 {len(dims) + 1} 种规格；{rots} 个矩形带随机旋转（约 ±3°–29°）</td></tr>
    <tr><td>铺满程度</td><td>每个水池内任意一点到最近平台的空隙 ≤ <b>{worst_gap:.2f}m</b>；把机关与 3m 高台也算作落脚面后 ≤ <b>{worst_all:.2f}m</b>（奔跑跳远 3.3m，上限 2.85m）</td></tr>
    <tr><td>连通与多路线</td><td>11 个水池踏板图全部连通；平均每平台 {avg_deg:.1f} 个可达邻点（最少 {min_deg} 个）；{two_conn_txt}</td></tr>
    <tr><td>路线</td><td><b>不画固定路线</b>：平台铺满水面后实际可走路线有无数条；红色虚线仅表示怪物水路（池底涵洞），青色线为水滑梯滑道</td></tr>
    <tr><td>主线占比</td><td>总长 340m = 纯步行 26.6m（7.8%）+ 跑酷段 313.4m（92.2%）</td></tr>
  </table>
</section>'''

    html = f'''<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>《池底》三段跑酷地图 · 俯视图 v2（荷叶满铺 340m）</title>
<style>{CSS}</style>
</head>
<body>
<div class="wrap">
  <div class="eyebrow">LEVEL 37 · TOP-DOWN DESIGN · v2 改版 · 荷叶满铺 v4 · 340m · 2026-12-22</div>
  <h1>《池底》三段跑酷地图 · 俯视图 v2（荷叶满铺）</h1>
  <p class="sub">米白砖瓦 + 真实水深（浅 0.6m / 深 2.4m）+ 跑酷占比 92.2%。本版把落点平台改成<b>荷叶式满铺</b>：<b>每片水面从岸边到池心、从左到右都散布小平台，形状/大小/角度各异、全部 ≤4 m²，不画固定路线</b>——相邻平台间距 ≤2.85m，玩家想往哪个方向走都可以。米白=陆地与落点平台，浅蓝=浅水 0.6m，深蓝=深水 2.4m，斜纹=湿滑带，沙色斜纹=3m 高台；红色虚线=怪物水路，青色线=水滑梯。</p>

  <div class="kpis">
    <div class="kpi"><b>340 m</b><span>主线总长 · 三段</span></div>
    <div class="kpi"><b><em>{len(plats)}</em> 个</b><span>静态平台（{len(ordinary)} 落点 + 3 高台）</span></div>
    <div class="kpi"><b>≤ 4 m²</b><span>落点平台面积上限（均 {sum(areas)/len(areas):.2f} m²）</span></div>
    <div class="kpi"><b><em>{worst_gap:.2f} m</em></b><span>池内任意点到最近平台的最大空隙</span></div>
    <div class="kpi"><b><em>45</em> 个</b><span>机关（石板12/方砖16/浮垫9/弹跳6/滑梯2）</span></div>
    <div class="kpi"><b><em>92.2%</em></b><span>跑酷里程占比 · 13 片水 · 湿滑 8 段</span></div>
  </div>

  <div class="flowbar">
    <div class="flowchip"><b>段一</b> 更衣与浅水跑酷 <i>0–117m · 机关 21 · 落点平台 {a_ord}</i></div>
    <div class="flowchip"><b>段二</b> 深水跑酷与滑梯塔 <i>117–258m · 机关 18 · 落点平台 {b_ord}+2 高台</i></div>
    <div class="flowchip"><b>段三</b> 泵房与出口闸 <i>258–340m · 机关 6 · 落点平台 {c_ord}+1 高台</i></div>
    <div class="flowchip"><b>钥匙</b> ①A1 ②A3 ③B3 ④B5 ⑤C1 <i>段一①②抽1 · 段二③④抽1 · 段三固定⑤</i></div>
    <div class="flowchip"><b>速度</b> 奔跑 7.5 · 跳跃 3.3m · 怪物 5.7/8.4/9.9</div>
  </div>

  <div class="legend">
    <h3>图例 LEGEND</h3>
    <div class="legend-grid">
      <div class="lg"><span class="sw dry"></span>陆地 / 岸台（米白砖）</div>
      <div class="lg"><span class="sw plat"></span>落点平台（≤4 m²，荷叶式铺满水面，无编号）</div>
      <div class="lg"><span class="sw shallow"></span>浅水 0.6m（×0.85，8m 水纹）</div>
      <div class="lg"><span class="sw deep"></span>深水 2.4m（×0.65，不可跑跳，12m 水纹）</div>
      <div class="lg"><span class="sw wet"></span>湿滑带（滑行 2.4m）</div>
      <div class="lg"><span class="sw high"></span>3m 高台（含坡道）</div>
      <div class="lg"><span class="sw slab"></span>移动蓝色石板 ×12</div>
      <div class="lg"><span class="sw crack"></span>塌陷方砖 ×16</div>
      <div class="lg"><span class="sw pad"></span>下沉浮垫 ×9</div>
      <div class="lg"><span class="sw bounce"></span>弹跳板 ×6</div>
      <div class="lg"><span class="sw slide"></span>水滑梯 ×2（SL1 / SL2）</div>
      <div class="lg"><span class="sw key"></span>钥匙候选 ①–⑤</div>
      <div class="lg"><span class="sw cp"></span>检查点 CP1 / CP2</div>
      <div class="lg"><span class="sw culvert"></span>怪物入场口 / 巡逻驻点 / 水路</div>
      <div class="lg"><span class="sw gate"></span>控制台 + 排水闸 / 出口</div>
    </div>
  </div>

  {a_card}
  {b_card}
  {c_card}
  {totals}

  <div class="foot">
    <b>说明</b>：单位为米（1 单位 = 1m），可直接用于搭白盒。<b>不画玩家路线</b>——平台以 3.35×3.05m 错位网格 + 随机抖动铺满每个水池，再按「任意点到最近平台 ≤2.85m、每平台至少 2 个可达邻点」自动补桥与校验；逐平台坐标/尺寸见 <code>后室泳池跑酷_v0.1改版优化方案.md</code> §6.6。红色虚线为怪物水路（高台与闸门线不可通过）。
  </div>
</div>
</body>
</html>'''
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(html)
    print("written", OUT, len(html))


if __name__ == "__main__":
    _generate_platforms()
    build()
