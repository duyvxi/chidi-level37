# -*- coding: utf-8 -*-
"""重算 scripts/map/stats_v4v5.json 的 v5 段（当前平台布局 = v1.3 + v1.4 面积 x1.5），v4 段沿用历史值。
运行：python scripts/map/stats_v4v5.py   （需先跑 gen_map_v5.py）
"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lily_big as L  # noqa: E402
import gen_map_v5 as G  # noqa: E402


def main():
    st_path = os.path.join(HERE, "stats_v4v5.json")
    old = json.load(open(st_path, encoding="utf-8")) if os.path.exists(st_path) else {}
    v4 = old.get("v4", {})
    G._generate_platforms(verbose=False)
    errs, _ = G.validate()
    assert not errs, errs
    v5 = {}
    for mod in G.MODULE_ORDER:
        pool = G.POOLS[mod]
        pads = [L.shape_of(p) for p in G.PLATFORMS[mod] if not p.get("high")]
        ex, mech = G._anchors_for(mod)
        d = L.analyze(pool, pads, ex + mech, entry=0, exit_=1, step=0.5)
        # nearest-neighbour (pad-pad) net gaps
        nn = []
        for i in range(len(pads)):
            best = 1e9
            for j in range(len(pads)):
                if i != j:
                    best = min(best, L.shape_dist(pads[i], pads[j]))
            nn.append(best)
        areas = [L.area_of(p) for p in pads]
        pool_area = (pool[2] - pool[0]) * (pool[3] - pool[1])
        v5[mod] = {
            "pads": len(pads),
            "pool_area": round(pool_area, 1),
            "deg_min": d["deg_min"],
            "deg_avg": round(d["deg_avg"], 2),
            "breaks": d["breaks"],
            "worst_gap": round(d["worst_gap"], 2),
            "worst_base": round(d["worst_base"], 2),
            "worst_at": list(d["worst_at"]),
            "edge_avg": round(d["edge_avg"], 2),
            "edge_min": round(d["edge_min"], 2),
            "edge_max": round(d["edge_max"], 2),
            "nn_avg": round(sum(nn) / len(nn), 2),
            "nn_min": round(min(nn), 2),
            "gap_any_min": round(min(nn), 2),
            "area_avg": round(sum(areas) / len(areas), 2),
            "area_max": round(max(areas), 2),
            "pool_share": round(sum(areas) / pool_area * 100, 1),
            "seed": G.LILY_SEEDS[mod],
        }
    with open(st_path, "w", encoding="utf-8") as f:
        json.dump({"v4": v4, "v5": v5}, f, ensure_ascii=False, indent=1)
    print("stats written", {m: v5[m]["worst_gap"] for m in G.MODULE_ORDER})
    print("avg area", round(sum(v5[m]["area_avg"] * v5[m]["pads"] for m in G.MODULE_ORDER) / 330, 3),
          "share avg", round(sum(v5[m]["pool_share"] for m in G.MODULE_ORDER) / 11, 2),
          "nn avg", round(sum(v5[m]["nn_avg"] * v5[m]["pads"] for m in G.MODULE_ORDER) / 330, 2),
          "edge avg", round(sum(v5[m]["edge_avg"] * v5[m]["pads"] for m in G.MODULE_ORDER) / 330, 2))


if __name__ == "__main__":
    main()
