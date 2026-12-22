# -*- coding: utf-8 -*-
"""v5 地图数据与生成（v1.3 四倍扩图 + v1.4 平台面积 x1.5）：全图坐标 x2（680m）、机关尺寸 x sqrt(2)、
平台尺寸 x sqrt(2) x sqrt(1.5)（面积 x3）、每池落点平台数量与 v4 完全一致（合计 330 + 3 高台）。

运行：python scripts/map/gen_map_v5.py   （仅生成/校验并打印统计 + 导出 TS/JSON 草稿，不写 src/）
"""
import json
import math
import os
import random
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lily_big as L

SC = 2.0
SF = math.sqrt(2.0)
HERE = os.path.dirname(os.path.abspath(__file__))


def r3(v):
    return round(v, 3)


def scale_pt(x, z):
    return (r3(x * SC), r3(z * SC))


# =====================================================================
# 数据（v4 坐标 x2；机关 / 平台尺寸 x sqrt(2)）
# =====================================================================
# 移动蓝色石板: id, ax, bx, z, period  (ax/bx/z = 中心/端点 z 中心线, x2)
SLABS = [
    ("S1", 72.0, 85.2, 15.2, 5), ("S2", 136.8, 149.6, 9.6, 5), ("S3", 136.8, 149.6, 21.2, 4),
    ("S4", 194.8, 201.6, 10.0, 3), ("S5", 194.8, 201.6, 20.8, 4), ("S6", 270.0, 283.2, 16.4, 4),
    ("S7", 311.2, 322.0, 13.6, 5), ("S8", 311.2, 322.0, 26.4, 3), ("S9", 340.4, 348.8, 15.2, 4),
    ("S10", 340.4, 348.8, 23.2, 3), ("S11", 524.4, 534.0, 14.8, 4), ("S12", 644.4, 653.2, 10.8, 3),
]
TILES = [
    ("T1", 33.6, 9.6), ("T2", 32.8, 18.0), ("T3", 43.6, 11.2), ("T4", 44.8, 18.4),
    ("T5", 95.2, 10.4), ("T6", 101.6, 13.2),
    ("T7", 154.8, 8.8), ("T8", 156.8, 15.2), ("T9", 154.4, 22.8), ("T10", 167.2, 13.6),
    ("T11", 169.6, 21.6), ("T12", 172.4, 8.4), ("T13", 138.8, 25.6), ("T14", 157.6, 26.8),
    ("T15", 206.0, 10.4), ("T16", 206.8, 20.4),
]
PADS = [
    ("P1", 246.4, 12.8), ("P2", 252.8, 19.6), ("P3", 259.6, 12.4),
    ("P4", 460.4, 12.8), ("P5", 461.2, 23.6), ("P6", 474.0, 19.2),
    ("P7", 482.0, 19.6), ("P8", 490.8, 23.6), ("P9", 499.6, 20.4),
]
BOUNCES = [  # id, x, z, landX, landZ  (x2)
    ("BP1", 368.0, 22.0, 372.0, 18.0), ("BP2", 408.0, 24.8, 422.0, 17.2), ("BP3", 411.2, 14.8, 424.4, 15.2),
    ("BP4", 570.4, 14.0, 586.0, 15.6), ("BP5", 573.2, 24.4, 588.8, 16.4), ("BP6", 576.8, 9.2, 591.2, 14.8),
]
KEYS = {  # 钥匙候选坐标（位置 x2；落在固定台上的相对偏移按 x sqrt(2) 重算）
    "1": (6.4, 8.4, "rect"), "2": (114.4, 8.8, "circle"), "3": (374.61, 15.59, "circle"),
    "4": (506.4, 23.6, "deck"), "5": (544.4, 10.4, "circle"),
}
POOLS = {  # 每片水池 x2（面积 x4）
    "A2": (29.0, 6.0, 51.0, 22.0), "A3": (68.4, 2.0, 122.8, 30.0),
    "A4": (132.0, 2.0, 177.2, 30.0), "A5": (191.6, 4.0, 216.0, 28.0),
    "B1": (239.6, 4.0, 296.8, 32.0), "B2": (306.8, 4.0, 353.2, 36.0),
    "B4": (403.2, 6.0, 444.4, 34.0), "B5": (454.8, 4.0, 503.2, 32.0),
    "C1": (520.8, 8.0, 551.2, 24.0), "C2": (565.6, 4.0, 626.8, 32.0),
    "C3": (640.8, 4.0, 658.8, 28.0),
}
MODULE_ORDER = ["A2", "A3", "A4", "A5", "B1", "B2", "B4", "B5", "C1", "C2", "C3"]
DECKS = [  # x2
    ("A1", 0, 4, 20, 28), ("A2e", 20, 6, 29, 22), ("A2x", 51, 6, 64, 22),
    ("A3e", 64, 2, 68.4, 30), ("A3x", 122.8, 2, 128, 30),
    ("A4e", 128, 2, 132, 30), ("A4x", 177.2, 2, 188, 30),
    ("A5e", 188, 4, 191.6, 28), ("A5x", 216, 4, 228, 28), ("AB", 228, 12, 234, 20),
    ("B1e", 234, 10, 239.6, 26), ("B1x", 296.8, 10, 302, 26),
    ("B2e", 302, 14, 306.8, 30), ("B2x", 353.2, 12, 358, 32),
    # B3 枢纽连桥修复（v1.3 实施时静态连通性检查发现）：塔基 r7.071 与 B3c/B3x 岸台按 x2/×√2 缩放后脱开
    # （B3c 右缘 363.6 → 塔基左缘 366.13 空 2.53m；浅潭右缘 385.4 → B3x 左缘 386.4 空 1.0m），
    # 而玩家/怪物均不能跨越 void（airAllowed/rawLookup 判空），故把 B3c 向东/南延伸成塔前小平台（兼覆盖 BP1 落点），
    # B3x 向西延伸 1.8m 与浅潭搭接。只动这两个岸台矩形，不触碰任何池内平台生成。
    ("B3c", 358, 12, 369.5, 23.6), ("B3x", 384.6, 16, 398, 29),
    ("B4e", 398, 11, 403.2, 27), ("B4x", 444.4, 11, 450, 27),
    ("B5e", 450, 11, 454.8, 25), ("B5x", 503.2, 9, 510, 27), ("BC", 510, 13, 516, 19),
    ("C1e", 516, 8, 520.8, 24), ("C1x", 551.2, 8, 560, 24),
    ("C2e", 560, 10, 565.6, 26), ("C2x", 626.8, 9, 636, 28),
    ("C3e", 636, 8, 640.8, 24), ("C3x", 658.8, 4, 680, 28),
]
TOWER_BASE = ("circle", 373.2, 17.0, r3(5.0 * SF))      # 塔基 r7.071
# 浅潭：r ×√2 为 3.394，但按 x2 平移后与塔基(r7.071)相切留 0.075m 缝、与 B3x 脱开 1.0m；
# 实施时放大到 r3.8（塔基重叠 0.33m、与 B3x 重叠 1.2m），保证「上岸 → 塔基 → 浅潭 → B3x」全程可涉水步行。
POND = ("circle", 382.0, 22.8, 3.8)                      # 浅潭 r3.8（v1.3 连通修正）
RAMP = (426.65, 13.8, 433.6, 17.0)                      # x2；x0 对齐 B4-H 东缘 426.6525（原 428.0 脱开 1.35m）
BASIN_RECT = (611.2, 18.0, 626.8, 27.0)                  # x2
GATE_LINE_X = 674.0
EXIT_X = 675.6

# 机关盒尺寸（线性 x sqrt(2)）
SLAB_HALF = r3(1.0 * SF)   # 1.414
TILE_HALF = r3(0.9 * SF)   # 1.273
PAD_HALF = r3(1.0 * SF)    # 1.414
BOUNCE_HALF = r3(0.9 * SF)  # 1.273

TARGET = {"A2": 9, "A3": 46, "A4": 31, "A5": 14, "B1": 45, "B2": 42, "B4": 34,
          "B5": 38, "C1": 14, "C2": 45, "C3": 12}
LILY_SEEDS = {"A2": 4109, "A3": 4231, "A4": 4362, "A5": 4529, "B1": 4624, "B2": 4755,
              "B4": 4886, "B5": 5017, "C1": 5148, "C2": 5279, "C3": 5410}

FIXED = {  # 固定平台（尺寸 x sqrt(2)）
    "A3": [{"id": "A3-K", "type": "circle", "cx": 114.4, "cz": 8.8, "r": L.KEY_PAD_R, "key": True}],
    "C1": [{"id": "C1-K", "type": "circle", "cx": 544.4, "cz": 10.4, "r": L.KEY_PAD_R, "key": True}],
    "B3": [{"id": "B3-TOP", "type": "circle", "cx": 373.2, "cz": 17.0, "r": r3(1.75 * SF), "high": True, "tag": "塔顶 3m"}],
    "B4": [{"id": "B4-H", "type": "rect", "cx": 423.4, "cz": 15.4, "w": r3(4.6 * SF), "h": r3(2.6 * SF), "rot": 0, "high": True, "tag": "高台 3m"}],
    "C2": [{"id": "C2-G", "type": "rect", "cx": 588.8, "cz": 15.8, "w": r3(5.6 * SF), "h": r3(2.6 * SF), "rot": 0, "high": True, "tag": "泵架 3m"}],
}

# 机关 45 个（数量 / 尺寸不变，只缩放）
SLIDES_SPEC = [
    {"id": "SL1", "cx": 373.2, "cz": 17.0, "r0": L.KEY_PAD_R, "r1": r3(4.2 * SF), "turns": 1.75, "theta0": 140.0,
     "spiralFrac": 0.85, "start": (372.07, 17.96), "end": (382.0, 22.8), "dur": 7.0, "high": "B3-TOP"},
    {"id": "SL2", "ctrl": (606.0, 20.8), "start": (591.63, 15.66), "end": (618.8, 22.4), "dur": 6.0, "high": "C2-G"},
]

PLATFORMS = {}
DIAG = {}


def rect_shape(x0, z0, x1, z1):
    return L.rect_shape(x0, z0, x1, z1)


def circle_shape(cx, cz, r):
    return L.circle_shape(cx, cz, r)


def _mech_boxes():
    obs = []
    for sid, ax, bx, z, per in SLABS:
        obs.append((sid, rect_shape(ax - SLAB_HALF, z - SLAB_HALF, bx + SLAB_HALF, z + SLAB_HALF)))
    for tid, x, z in TILES:
        obs.append((tid, rect_shape(x - TILE_HALF, z - TILE_HALF, x + TILE_HALF, z + TILE_HALF)))
    for pid, x, z in PADS:
        obs.append((pid, rect_shape(x - PAD_HALF, z - PAD_HALF, x + PAD_HALF, z + PAD_HALF)))
    for bid, x, z, lx, lz in BOUNCES:
        obs.append((bid, rect_shape(x - BOUNCE_HALF, z - BOUNCE_HALF, x + BOUNCE_HALF, z + BOUNCE_HALF)))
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


def _mech_anchors_for(pool):
    """踏面锚点：与水池距离 <= GAP_MAX + 1 的机关（石板扫掠区/方砖/浮垫/弹跳板）+ 3m 高台 + 坡道 + 浅潭 + 缓流池。"""
    pr = rect_shape(*pool)
    cand = [sh for _, sh in _mech_boxes()]
    cand += [L.shape_of(arr[0]) for m, arr in FIXED.items() if arr[0].get("high")]
    cand += [rect_shape(*RAMP), circle_shape(POND[1], POND[2], POND[3]), rect_shape(*BASIN_RECT)]
    out = []
    for sh in cand:
        if L.shape_dist(pr, sh) <= L.GAP_MAX + 1.0:
            out.append(dict(sh))
    return out


def _anchors_for(mod):
    pool = POOLS[mod]
    ex = _extras_for(mod)
    mech = _mech_anchors_for(pool)
    return ex, mech


def _base_obs():
    obs = [rect_shape(*d[1:]) for d in DECKS]
    obs += [sh for _, sh in _mech_boxes()]
    obs += [circle_shape(TOWER_BASE[1], TOWER_BASE[2], TOWER_BASE[3]),
            rect_shape(*RAMP), rect_shape(*BASIN_RECT),
            circle_shape(POND[1], POND[2], POND[3])]
    return obs


def _generate_platforms(verbose=True):
    base = _base_obs()
    all_fixed = [(m, p["id"], L.shape_of(p)) for m, arr in FIXED.items() for p in arr]
    t0 = time.time()
    for mod in MODULE_ORDER:
        pool = POOLS[mod]
        own = [dict(p) for p in FIXED.get(mod, []) if not p.get("high")]
        own_ids = {p["id"] for p in own}
        own_sh = [L.shape_of(p) for p in own]
        obs = list(base) + [sh for _, pid, sh in all_fixed if pid not in own_ids]
        seed = LILY_SEEDS[mod]
        ex, mech = _anchors_for(mod)
        anchors = ex + mech
        target = TARGET[mod]
        # 多次尝试不同 seed，取第一个全部满足（数量 / 连通 / 每台≥2邻点 / 覆盖≤5.35 / 2-连通）的方案
        best = None
        for k in range(24):
            sd = seed + k * 13
            rng = random.Random(sd + 7)
            pads = L.gen_lattice(pool, obs, own_sh, seed=sd)
            n_lat = len(pads)
            removed = []
            if len(pads) > target:
                pads, removed = L.prune_to_target(pool, pads, anchors, target, gap=L.GAP_MAX, protect=len(own_sh),
                                                  entry=0, exit_=1, worst_limit=5.35)
            added = []
            if len(pads) < target:
                pads, added = L.add_to_target(pool, pads, anchors, obs, target, rng, gap=L.GAP_MAX,
                                              entry=0, exit_=1, worst_limit=5.35)
            diag = L.analyze(pool, pads, anchors, entry=0, exit_=1)
            ok = (len(pads) == target and diag["components"] == 1 and diag["deg_min"] >= 2
                  and diag["worst_gap"] <= 5.35 and diag["edge_max"] <= L.GAP_MAX + 0.01 and diag["breaks"] == 0)
            score = (1 if ok else 0, -round(diag["worst_gap"], 2), diag["deg_min"], -round(diag["edge_avg"], 2))
            if best is None or score > best[0]:
                best = (score, pads, diag, n_lat, removed, added, sd, ok)
            if ok:
                break
        _, pads, diag, n_lat, removed, added, sd, ok = best
        diag["seed"] = sd
        diag["ok"] = ok
        out = [dict(p) for p in FIXED.get(mod, [])]
        gen = pads[len(own_sh):]
        for k, sh in enumerate(gen):
            q = dict(sh)
            q["id"] = f"{mod}-{k + 1:02d}"
            q["lily"] = True
            out.append(q)
        PLATFORMS[mod] = out
        diag["lattice"] = n_lat
        diag["removed"] = len(removed)
        diag["added"] = len(added)
        diag["elapsed"] = round(time.time() - t0, 1)
        DIAG[mod] = diag
        if verbose:
            print(f"{mod}: target {target} lattice {n_lat} -> {len(pads)} (pruned {len(removed)}, added {added}) | "
                  f"comps {diag['components']} deg {diag['deg_min']}/{diag['deg_avg']:.1f} "
                  f"worst {diag['worst_gap']:.2f} edge {diag['edge_min']:.2f}/{diag['edge_avg']:.2f}/{diag['edge_max']:.2f} "
                  f"breaks {diag['breaks']} t={diag['elapsed']}s")
    for m, arr in FIXED.items():
        if m not in PLATFORMS:
            PLATFORMS[m] = [dict(p) for p in arr]


def all_platforms():
    out = []
    for m in MODULE_ORDER + ["B3"]:
        for p in PLATFORMS.get(m, []):
            q = dict(p)
            q["module"] = m
            out.append(q)
    return out


def PS(pid):
    for p in all_platforms():
        if p["id"] == pid:
            return L.shape_of(p)
    raise KeyError(pid)


def validate():
    errs = []
    plats = all_platforms()
    ordinary = [p for p in plats if not p.get("high")]
    # 1) 数量：逐池与 v4 完全一致；总 330 + 3 高台
    for mod in MODULE_ORDER:
        n = len([p for p in PLATFORMS[mod] if not p.get("high")])
        if n != TARGET[mod]:
            errs.append(f"pool {mod}: pads {n} != target {TARGET[mod]}")
    if len(ordinary) != 330:
        errs.append(f"ordinary pads {len(ordinary)} != 330")
    if len(plats) != 333:
        errs.append(f"total static platforms {len(plats)} != 333")
    # 2) 面积：普通 <= 9 m²（v1.3 上限 6 x1.5），钥匙台 <= 10.5 m²（7 x1.5）；最小 3.0（v1.3 最小 2.0 x1.5）
    for p in ordinary:
        a = L.area_of(p)
        if p.get("key"):
            if a > 10.5 + 1e-6:
                errs.append(f"{p['id']} key area {a:.2f} > 10.5")
        elif a > 9.0 + 1e-6:
            errs.append(f"{p['id']} area {a:.2f} > 9")
        if a < 2.99:
            errs.append(f"{p['id']} area {a:.2f} < 3.0")
    # 3) 全部在池内
    for p in plats:
        if p["id"] == "B3-TOP":
            continue
        pool = POOLS[p["module"]]
        if not L.inside_pool(L.shape_of(p), pool, margin=0.09):
            errs.append(f"{p['id']} outside pool {p['module']}")
    # 4) 平台互不重叠，净间隙 >= 0.78（放行 0.02 舍入）
    shapes = [(p["id"], L.shape_of(p)) for p in plats]
    ord_ids = {p["id"] for p in ordinary}
    overlap_tight = []
    for i in range(len(shapes)):
        for j in range(i + 1, len(shapes)):
            if shapes[i][0] not in ord_ids or shapes[j][0] not in ord_ids:
                continue
            d = L.shape_dist(shapes[i][1], shapes[j][1])
            if d < L.MIN_PAD_GAP - 0.02:
                overlap_tight.append((shapes[i][0], shapes[j][0], d))
    for a, b, d in overlap_tight:
        errs.append(f"TIGHT/OVERLAP {a} - {b} d={d:.2f}")
    # 5) 平台与机关 / 岸台 / 高台 / 塔 / 坡道 / 缓流池 / 浅潭 间隙 >= 0.42（放行 0.02）
    obst = [(sid, sh) for sid, sh in _mech_boxes()]
    for did, x0, z0, x1, z1 in DECKS:
        obst.append((did, rect_shape(x0, z0, x1, z1)))
    for m, arr in FIXED.items():
        for p in arr:
            obst.append((p["id"], L.shape_of(p)))
    obst.append(("TOWER", circle_shape(TOWER_BASE[1], TOWER_BASE[2], TOWER_BASE[3])))
    obst.append(("RAMP", rect_shape(*RAMP)))
    obst.append(("BASIN", rect_shape(*BASIN_RECT)))
    obst.append(("POND", circle_shape(POND[1], POND[2], POND[3])))
    for pid, sh in shapes:
        for oid, osh in obst:
            if pid == oid:
                continue
            if pid == "B3-TOP" and oid == "TOWER":
                continue
            if pid == "B4-H" and oid == "RAMP":
                continue
            d = L.shape_dist(sh, osh)
            if d < 0.42:
                errs.append(f"TIGHT/OBS {pid} - {oid} d={d:.2f}")
    # 6) 机关计数
    if len(SLABS) != 12 or len(TILES) != 16 or len(PADS) != 9 or len(BOUNCES) != 6 or len(SLIDES_SPEC) != 2:
        errs.append("mechanism counts mismatch")
    # 7) 落点 / 钥匙 / 滑梯端点
    land_of = {"BP1": "B3-TOP", "BP2": "B4-H", "BP3": "B4-H", "BP4": "C2-G", "BP5": "C2-G", "BP6": "C2-G"}
    for bid, x, z, lx, lz in BOUNCES:
        if not L.point_in(PS(land_of[bid]), lx, lz):
            errs.append(f"{bid} landing ({lx},{lz}) outside {land_of[bid]}")
    if not L.point_in(PS("A3-K"), *KEYS["2"][:2]):
        errs.append("key2 outside A3-K")
    if not L.point_in(PS("B3-TOP"), *KEYS["3"][:2]):
        errs.append("key3 outside B3-TOP")
    if not L.point_in(PS("C1-K"), *KEYS["5"][:2]):
        errs.append("key5 outside C1-K")
    sl1 = SLIDES_SPEC[0]
    if not L.point_in(PS("B3-TOP"), *sl1["start"]):
        errs.append("SL1 start outside B3-TOP")
    sl2 = SLIDES_SPEC[1]
    if not L.point_in(PS("C2-G"), *sl2["start"]):
        errs.append("SL2 start outside C2-G")
    if not L.point_in(rect_shape(*BASIN_RECT), *sl2["end"]):
        errs.append("SL2 end outside basin")
    for kk, (kx, kz) in [("key1", KEYS["1"][:2]), ("key4", KEYS["4"][:2]),
                         ("CP1", (21.2, 14.0)), ("CP2", (237.0, 18.0)),
                         ("SPAWN", (3.0, 14.0)),
                         ("POST0", (241.6, 29.2)), ("POST1", (330.0, 22.8)), ("POST2", (597.2, 27.2))]:
        ok = any(x0 <= kx <= x1 and z0 <= kz <= z1 for did, x0, z0, x1, z1 in DECKS)
        if kk == "POST0":
            ok = (239.6 <= kx <= 296.8 and 4 <= kz <= 32)
        if kk == "POST1":
            ok = (306.8 <= kx <= 353.2 and 4 <= kz <= 36)
        if kk == "POST2":
            ok = (565.6 <= kx <= 626.8 and 4 <= kz <= 32)
        if not ok:
            errs.append(f"{kk} not on land/water ({kx},{kz})")
    # 8) 逐池踏板图：连通 / 每台 >= 2 邻点 / 覆盖 <= 5.35 / 2-连通
    for mod in MODULE_ORDER:
        pool = POOLS[mod]
        pads = [L.shape_of(p) for p in PLATFORMS[mod] if not p.get("high")]
        ex, mech = _anchors_for(mod)
        d = L.analyze(pool, pads, ex + mech, entry=0, exit_=1)
        if d["components"] != 1:
            errs.append(f"pool {mod}: graph has {d['components']} components")
        if d["deg_min"] < 2:
            errs.append(f"pool {mod}: deg_min {d['deg_min']} < 2")
        if d["worst_gap"] > 5.35:
            errs.append(f"pool {mod}: coverage gap {d['worst_gap']:.2f} > 5.30")
        if d["edge_max"] > L.GAP_MAX + 0.01:
            errs.append(f"pool {mod}: edge_max {d['edge_max']:.2f} > {L.GAP_MAX}")

    # 9) 静态可行走面（岸台 + 水池 + 塔基 + 浅潭 + 缓流池；不含平台/机关）必须全连通
    #    —— 玩家与怪物都不能跨过 void（rawLookup/airAllowed 判空），所以「看起来连着」必须是几何重叠。
    def static_in(x, z):
        for _id, dx0, dz0, dx1, dz1 in DECKS:
            if dx0 <= x <= dx1 and dz0 <= z <= dz1:
                return True
        for _p in POOLS.values():
            if _p[0] <= x <= _p[2] and _p[1] <= z <= _p[3]:
                return True
        if math.hypot(x - TOWER_BASE[1], z - TOWER_BASE[2]) <= TOWER_BASE[3]:
            return True
        if math.hypot(x - POND[1], z - POND[2]) <= POND[3]:
            return True
        if BASIN_RECT[0] <= x <= BASIN_RECT[2] and BASIN_RECT[1] <= z <= BASIN_RECT[3]:
            return True
        return False

    GX0, GZ0, GSTEP = -1.0, -8.0, 0.5
    GW, GH = int(round((682.0 - GX0) / GSTEP)), int(round((42.0 - GZ0) / GSTEP))
    ok = [[static_in(GX0 + (ix + 0.5) * GSTEP, GZ0 + (iz + 0.5) * GSTEP) for ix in range(GW)] for iz in range(GH)]
    sx, sz = int((3.0 - GX0) / GSTEP), int((14.0 - GZ0) / GSTEP)
    seen = [[False] * GW for _ in range(GH)]
    dq = [(sx, sz)]
    seen[sz][sx] = True
    while dq:
        cx, cz = dq.pop()
        for ax, az in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, nz = cx + ax, cz + az
            if 0 <= nx < GW and 0 <= nz < GH and ok[nz][nx] and not seen[nz][nx]:
                seen[nz][nx] = True
                dq.append((nx, nz))
    total = sum(sum(r) for r in ok)
    reach = sum(sum(r) for r in seen)
    if total != reach:
        errs.append(f"static walkable surface disconnected: {total - reach}/{total} cells unreachable")
    if not seen[int((16.0 - GZ0) / GSTEP)][int((676.0 - GX0) / GSTEP)]:
        errs.append("gate exit deck not reachable in static walkable surface")
    # 9b) 机关 / 关键点必须有静态底（或塔顶圆台）
    def has_base(x, z):
        if static_in(x, z):
            return True
        return any(not p.get("high") and L.point_in(L.shape_of(p), x, z) for m in MODULE_ORDER for p in PLATFORMS[m])
    for sid, ax, bx, z, per in SLABS:
        for xx in (ax, (ax + bx) / 2, bx):
            if not has_base(xx, z):
                errs.append(f"slab {sid} point ({xx},{z}) has no static base")
    for tid, x, z in TILES:
        if not has_base(x, z):
            errs.append(f"tile {tid} ({x},{z}) has no static base")
    for pid, x, z in PADS:
        if not has_base(x, z):
            errs.append(f"pad {pid} ({x},{z}) has no static base")
    for bid, x, z, lx, lz in BOUNCES:
        if not has_base(x, z):
            errs.append(f"bounce {bid} ({x},{z}) has no static base")
    for nm, (xx, zz) in [("CP0", (3.0, 14.0)), ("CP1", (21.2, 14.0)), ("CP2", (237.0, 18.0)),
                         ("POST0", (241.6, 29.2)), ("POST1", (330.0, 22.8)), ("POST2", (597.2, 27.2)),
                         ("CONSOLE", (666.4, 16.0)), ("SL1end", (382.0, 22.8)), ("SL2end", (618.8, 22.4))]:
        if not has_base(xx, zz):
            errs.append(f"{nm} ({xx},{zz}) has no static base")
    return errs, plats


def export_ts(path):
    """导出与 src/sim/platforms.ts 同结构的 TypeScript 草稿（待确认后再接入 src）。"""
    lines = []
    lines.append("// AUTO-GENERATED by scripts/map/gen_map_v5.py — v1.3 4x map (680m), 330 pads + 3 high")
    lines.append("export interface PlatformDef { id: string; module: string; type: 'rect' | 'circle'; cx: number; cz: number; w?: number; h?: number; r?: number; rot: number; high?: boolean; key?: boolean }")
    lines.append("export const PLATFORMS_V5: PlatformDef[] = [")
    for p in all_platforms():
        if p["type"] == "circle":
            body = f"id: '{p['id']}', module: '{p['module']}', type: 'circle', cx: {p['cx']}, cz: {p['cz']}, r: {p['r']}"
        else:
            body = f"id: '{p['id']}', module: '{p['module']}', type: 'rect', cx: {p['cx']}, cz: {p['cz']}, w: {p['w']}, h: {p['h']}"
        body += f", rot: {p.get('rot', 0)}"
        if p.get("high"):
            body += ", high: true"
        if p.get("key"):
            body += ", key: true"
        lines.append("  { " + body + " },")
    lines.append("];")
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


def export_json(path):
    data = {
        "scale_map": SC, "scale_size": round(SF, 4),
        "slabs": SLABS, "tiles": TILES, "pads": PADS, "bounces": BOUNCES, "keys": {k: list(v) for k, v in KEYS.items()},
        "pools": POOLS, "decks": DECKS, "tower_base": TOWER_BASE, "pond": POND, "ramp": RAMP,
        "basin_rect": BASIN_RECT, "gate_line_x": GATE_LINE_X, "exit_x": EXIT_X,
        "mechanism_sizes": {"slab_half": SLAB_HALF, "tile_half": TILE_HALF, "pad_half": PAD_HALF, "bounce_half": BOUNCE_HALF},
        "fixed": FIXED, "slides": SLIDES_SPEC,
        "platforms": [{k: v for k, v in p.items() if k != "lily"} for p in all_platforms()],
        "targets": TARGET,
        "diag": {m: {k: v for k, v in d.items() if k != "edges"} for m, d in DIAG.items()},
        "gap_max": L.GAP_MAX, "min_pad_gap": L.MIN_PAD_GAP, "min_obs_gap": L.MIN_OBS_GAP, "pool_margin": L.POOL_MARGIN,
    }
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    _generate_platforms()
    errs, plats = validate()
    ordinary = [p for p in plats if not p.get("high")]
    areas = sorted(L.area_of(p) for p in ordinary)
    print("ERR", len(errs))
    for e in errs[:40]:
        print(" -", e)
    print("counts:", {m: len([p for p in PLATFORMS[m] if not p.get("high")]) for m in MODULE_ORDER},
          "ordinary", len(ordinary), "total", len(plats))
    print("areas: min %.2f avg %.2f max %.2f" % (areas[0], sum(areas) / len(areas), areas[-1]))
    all_d = {}
    for m in MODULE_ORDER:
        ex, mech = _anchors_for(m)
        all_d[m] = L.analyze(POOLS[m], [L.shape_of(p) for p in PLATFORMS[m] if not p.get("high")], ex + mech, entry=0, exit_=1)
    print("worst_gap max:", round(max(d["worst_gap"] for d in all_d.values()), 2))
    print("breaks 2conn:", {m: d["breaks"] for m, d in all_d.items() if d["breaks"]})
    export_ts(os.path.join(HERE, "platforms_v5.generated.ts"))
    export_json(os.path.join(HERE, "map_v5.generated.json"))
    print("exported ts/json")
