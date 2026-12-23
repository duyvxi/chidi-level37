# -*- coding: utf-8 -*-
"""生成 三段跑酷地图_俯视图_v3.html —— v1.3 四倍扩图（680m）俯视图。"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gen_map_v5 as G
import lily_big as L

OUT = r"D:\wd缓存\后室游戏\三段跑酷地图_俯视图_v3.html"

DARKTXT = "#d7e5df"
MUT = "#9db3ab"
DIM = "#7d928b"
INK = "#26362f"
INK2 = "#4f625b"
SHAL_INK = "#0c3e4a"
DEEP_INK = "#eaf7fb"
RED = "#ff6b6b"

POOL_KIND = {"A2": "shallow", "A3": "shallow", "A4": "shallow", "A5": "shallow", "B1": "shallow", "B2": "shallow",
             "B4": "shallow", "B5": "shallow", "C1": "shallow", "C2": "shallow", "C3": "shallow"}  # v1.4 统一水域
POOL_NAME = {
    "A2": "淋浴走廊", "A3": "浅水大厅", "A4": "断桥池", "A5": "检票闸口",
    "B1": "深水泳道", "B2": "移动石板池", "B4": "跳台高台池", "B5": "浮垫链池",
    "C1": "泵房走廊", "C2": "泵心大厅", "C3": "闸门房",
}
# v1.5：湿滑带只保留干岸部分（被宽水道切开的段落拆成南北两块，共 15 段）
WET = [(23.6, 29.0, 6.0, 9.0), (23.6, 29.0, 19.0, 22.0),
       (55.0, 61.0, 6.0, 10.0), (55.0, 61.0, 20.0, 22.0),
       (180.4, 185.2, 2.0, 11.0), (180.4, 185.2, 21.0, 30.0),
       (220.4, 226.4, 4.0, 13.0), (220.4, 226.4, 23.0, 28.0),
       (389.2, 395.2, 16.0, 24.5),
       (517.2, 520.8, 8.0, 12.0), (517.2, 520.8, 22.0, 24.0),
       (552.4, 556.8, 8.0, 12.0), (552.4, 556.8, 22.0, 24.0),
       (627.6, 631.6, 9.0, 12.0), (627.6, 631.6, 22.0, 28.0)]
SPAWN = (3.0, 14.0)
CP1 = (19.0, 14.0)      # v1.5：原 21.2 已在 CH_start 水道内 → 移到 A1 东缘干地
CP2 = (238.6, 23.4)     # v1.5：CH_A5_B1 切过 B1e 岸台 → 移到南侧残余干地
POSTS = [(241.6, 29.2), (330.0, 22.8), (597.2, 27.2)]
MONSTER_SPAWN = (33.0, 14.0)   # v1.5：怪物在起点旁 A2 西端水域出生（0:10 入场）

# v1.5：11 条宽 10m 水道（与 src/sim/world.ts CHANNELS 同步）
V15_CHANNELS = [
    ("CH_start", 20.0, 30.0, 9.0, 19.0),
    ("CH_A2_A3", 50.0, 69.4, 10.0, 20.0),
    ("CH_A3_A4", 121.8, 133.0, 11.0, 21.0),
    ("CH_A4_A5", 176.2, 192.6, 11.0, 21.0),
    ("CH_A5_B1", 215.0, 240.6, 13.0, 23.0),
    ("CH_B1_B2", 295.8, 307.8, 14.0, 24.0),
    ("CH_B2_B4", 352.2, 404.2, 24.5, 34.5),
    ("CH_B4_B5", 443.4, 455.8, 14.0, 24.0),
    ("CH_B5_C1", 502.2, 521.8, 12.0, 22.0),
    ("CH_C1_C2", 550.2, 566.6, 12.0, 22.0),
    ("CH_C2_C3", 625.8, 641.8, 12.0, 22.0),
]
# v1.5：岸台被水道切成南北两条干岸（与 src/sim/world.ts DECKS 同步）
V15_DECKS = [
    ("A1", 0, 4, 20, 28),
    ("A2e-N", 20, 6, 29, 9), ("A2e-S", 20, 19, 29, 22),
    ("A2x-N", 51, 6, 64, 10), ("A2x-S", 51, 20, 64, 22),
    ("A3e-N", 64, 2, 68.4, 10), ("A3e-S", 64, 20, 68.4, 30),
    ("A3x-N", 122.8, 2, 128, 11), ("A3x-S", 122.8, 21, 128, 30),
    ("A4e-N", 128, 2, 132, 11), ("A4e-S", 128, 21, 132, 30),
    ("A4x-N", 177.2, 2, 188, 11), ("A4x-S", 177.2, 21, 188, 30),
    ("A5e-N", 188, 4, 191.6, 11), ("A5e-S", 188, 21, 191.6, 28),
    ("A5x-N", 216, 4, 228, 13), ("A5x-S", 216, 23, 228, 28),
    ("B1e-N", 234, 10, 239.6, 13), ("B1e-S", 237.0, 23, 239.6, 26),
    ("B1x-N", 296.8, 10, 302, 14), ("B1x-S", 296.8, 24, 302, 26),
    ("B2e-S", 302, 24, 306.8, 30),
    ("B2x-N", 353.2, 12, 358, 24.5),
    ("B3c", 358, 12, 369.5, 23.6),
    ("B3x-N", 384.6, 16, 398, 24.5), ("B4e-N", 398, 11, 403.2, 24.5),
    ("B4x-N", 444.4, 11, 450, 14), ("B4x-S", 444.4, 24, 450, 27),
    ("B5e-N", 450, 11, 454.8, 14), ("B5e-S", 450, 24, 454.8, 25),
    ("B5x-N", 503.2, 9, 510, 12), ("B5x-S", 503.2, 22, 510, 27),
    ("C1e-N", 516, 8, 520.8, 12), ("C1e-S", 516, 22, 520.8, 24),
    ("C1x-N", 551.2, 8, 560, 12), ("C1x-S", 551.2, 22, 560, 24),
    ("C2e-N", 560, 10, 565.6, 12), ("C2e-S", 560, 22, 565.6, 26),
    ("C2x-N", 626.8, 9, 636, 12), ("C2x-S", 626.8, 22, 636, 28),
    ("C3e-N", 636, 8, 640.8, 12), ("C3e-S", 636, 22, 640.8, 24),
    ("C3x", 658.8, 4, 680, 28),
]
# v1.5：怪物只能在水网里移动 —— 起点旁 (33,14) → 沿 11 条宽水道穿过全部 12 池
ROUTE_SEGS = [
    [(33.0, 14.0), (40.0, 15.0), (51.0, 15.0), (58.0, 15.0), (69.4, 15.0), (96.0, 16.0),
     (122.0, 16.0), (127.4, 16.0), (132.0, 16.0), (155.0, 16.0), (176.5, 16.0), (184.4, 16.0), (191.8, 16.0),
     (204.0, 16.0), (215.0, 18.0), (228.0, 18.0), (239.8, 18.0), (268.0, 18.0), (296.0, 19.0),
     (301.8, 19.0), (306.8, 19.0), (330.0, 20.0), (352.0, 23.0), (355.0, 29.5), (378.0, 29.5), (404.0, 29.5),
     (424.0, 28.0), (443.6, 26.0), (449.6, 19.0), (455.0, 19.0), (480.0, 18.0), (502.6, 17.0), (512.0, 17.0),
     (521.4, 17.0), (536.0, 16.0), (550.6, 17.0), (558.4, 17.0), (565.8, 17.0), (590.0, 18.0),
     (626.2, 17.0), (633.8, 17.0), (641.2, 17.0), (650.0, 16.0)],
]
GATE_CONSOLE = (666.4, 16.0)
GATE_X = 674.0
GATE_EXIT = 675.6
GATE_Z0, GATE_Z1 = 13.2, 19.6


def fmt(v):
    s = f"{v:.2f}"
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return s


def attrs(kw):
    return " ".join(f'{k.replace("_", "-")}="{v}"' for k, v in kw.items())


def R(x0, z0, x1, z1, **kw):
    return f'<rect x="{fmt(x0)}" y="{fmt(z0)}" width="{fmt(x1 - x0)}" height="{fmt(z1 - z0)}" {attrs(kw)}/>'


def C(cx, cz, r, **kw):
    return f'<circle cx="{fmt(cx)}" cy="{fmt(cz)}" r="{fmt(r)}" {attrs(kw)}/>'


def T(x, z, s, cls="sm", fill=DARKTXT, anchor="middle", extra=""):
    return f'<text x="{fmt(x)}" y="{fmt(z)}" text-anchor="{anchor}" class="{cls}" fill="{fill}" {extra}>{s}</text>'


def rect_shape(x0, z0, x1, z1):
    return L.rect_shape(x0, z0, x1, z1)


def defs(uid):
    return f'''<defs>
  <pattern id="grid{uid}" width="2" height="2" patternUnits="userSpaceOnUse">
    <rect width="2" height="2" fill="#e8e2d2"/><path d="M2 0H0V2" fill="none" stroke="#d3ccba" stroke-width="0.09"/>
  </pattern>
  <pattern id="shal{uid}" width="2.6" height="2.6" patternUnits="userSpaceOnUse">
    <rect width="2.6" height="2.6" fill="#9fd7e1"/><path d="M0 1.3 q0.65 -0.46 1.3 0 t1.3 0" fill="none" stroke="#c9eff5" stroke-width="0.13" opacity="0.85"/>
  </pattern>
  <pattern id="deep{uid}" width="3" height="3" patternUnits="userSpaceOnUse">
    <rect width="3" height="3" fill="#2f7e9a"/><path d="M0 1.5 q0.75 -0.5 1.5 0 t1.5 0" fill="none" stroke="#4797b3" stroke-width="0.14" opacity="0.8"/>
  </pattern>
  <pattern id="wet{uid}" width="1.1" height="1.1" patternUnits="userSpaceOnUse">
    <rect width="1.1" height="1.1" fill="#d9d5c5"/><path d="M-0.2 1.24 L1.24 -0.2" stroke="#6fa9a2" stroke-width="0.26" opacity="0.82"/>
  </pattern>
  <pattern id="hi{uid}" width="0.84" height="0.84" patternUnits="userSpaceOnUse">
    <rect width="0.84" height="0.84" fill="#dccb9f"/><path d="M0 0.84 L0.84 0" stroke="#b39d6b" stroke-width="0.14" opacity="0.9"/>
  </pattern>
  <marker id="arrC{uid}" markerUnits="userSpaceOnUse" markerWidth="3.2" markerHeight="3.2" refX="6.6" refY="5" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#0d857c"/></marker>
  <g id="key{uid}"><circle r="1.6" fill="#f5c869" stroke="#3a2c06" stroke-width="0.22"/><circle r="2.5" fill="none" stroke="#b98a16" stroke-width="0.14" stroke-dasharray="0.6 0.5" opacity="0.95"/></g>
</defs>'''


# ---------------- 元素绘制（尺寸随平台/机关 x sqrt(2)，坐标 x2） ----------------
def d_slab(sid, ax, bx, z, per):
    h = G.SLAB_HALF
    tc = "#1c86c9"
    return "\n".join([
        f'<path d="M {fmt(ax)} {fmt(z)} H {fmt(bx)}" stroke="{tc}" stroke-width="0.22" stroke-dasharray="0.7 0.55" opacity="0.95" fill="none"/>',
        f'<path d="M {fmt(ax + 0.04)} {fmt(z)} l -0.75 -0.5 v 1 z" fill="{tc}"/>',
        f'<path d="M {fmt(bx - 0.04)} {fmt(z)} l 0.75 -0.5 v 1 z" fill="{tc}"/>',
        R(bx - h, z - h, bx + h, z + h, rx=0.3, fill="none", stroke=tc, stroke_width=0.17, stroke_dasharray="0.6 0.48", opacity=0.85),
        R(ax - h, z - h, ax + h, z + h, rx=0.34, fill="#35b8ff", stroke="#0a547e", stroke_width=0.22),
        T(ax, z + 0.5, sid, "mid", "#052231"),
    ])


def d_tile(tid, x, z):
    h = G.TILE_HALF
    return "\n".join([
        R(x - h, z - h, x + h, z + h, rx=0.3, fill="#ff8f66", stroke="#8a3a22", stroke_width=0.17),
        f'<path d="M {fmt(x - 0.75)} {fmt(z - 0.75)} L {fmt(x + 0.06)} {fmt(z + 0.09)} L {fmt(x - 0.24)} {fmt(z + 0.8)} '
        f'M {fmt(x + 0.06)} {fmt(z + 0.09)} L {fmt(x + 0.82)} {fmt(z - 0.3)}" fill="none" stroke="#8e3a23" stroke-width="0.14" stroke-linecap="round" opacity="0.85"/>',
        T(x, z + 0.48, tid, "mid", "#4a1c0c"),
    ])


def d_pad(pid, x, z):
    h = G.PAD_HALF
    return "\n".join([
        R(x - h, z - h, x + h, z + h, rx=0.56, fill="#f5c63a", stroke="#8a6a0d", stroke_width=0.2),
        T(x, z + 0.5, pid, "mid", "#3a2b05"),
    ])


def d_bounce(uid, bid, x, z, lx, lz):
    h = G.BOUNCE_HALF
    mx, mz = (x + lx) / 2, (z + lz) / 2
    dx, dz = lx - x, lz - z
    px, pz = -dz, dx
    ln = math.hypot(px, pz) or 1
    cx, cz = mx + px / ln * 2.4, mz + pz / ln * 2.4
    if cz > mz:
        cx, cz = mx - px / ln * 2.4, mz - pz / ln * 2.4
    return "\n".join([
        f'<path d="M {fmt(x)} {fmt(z)} Q {fmt(cx)} {fmt(cz)} {fmt(lx)} {fmt(lz)}" fill="none" stroke="#2c641a" stroke-width="0.18" stroke-dasharray="0.6 0.45" opacity="0.95"/>',
        R(x - h, z - h, x + h, z + h, rx=0.36, fill="#78d24f", stroke="#2c641a", stroke_width=0.2),
        T(x, z + 0.46, bid, "mid", "#123208"),
    ])


def d_plat(p):
    if p["type"] == "circle":
        s = C(p["cx"], p["cz"], p["r"], fill="#f7f2e6", stroke="#2f423c", stroke_width=0.2 if not p.get("high") else 0.26)
    else:
        rot = p.get("rot", 0)
        tf = f' transform="rotate({rot} {fmt(p["cx"])} {fmt(p["cz"])})"' if rot else ""
        s = (f'<rect x="{fmt(p["cx"] - p["w"] / 2)}" y="{fmt(p["cz"] - p["h"] / 2)}" width="{fmt(p["w"])}" '
             f'height="{fmt(p["h"])}" fill="#f7f2e6" stroke="#2f423c" stroke-width="0.2"{tf}/>')
    if p.get("tag"):
        s += "\n" + T(p["cx"], p["cz"] + 0.5, p["tag"], "mid", INK)
    return s


def d_key(uid, kid, x, z):
    return "\n".join([f'<use href="#key{uid}" x="{fmt(x)}" y="{fmt(z)}"/>', T(x, z + 0.62, kid, "kt", "#221b06")])


def d_cp(uid, x, z, label, ty, fill):
    return "\n".join([
        f'<path d="M {fmt(x)} {fmt(z)} V {fmt(z - 3.0)}" stroke="#2c3e38" stroke-width="0.26"/>',
        f'<path d="M {fmt(x)} {fmt(z - 3.0)} L {fmt(x + 2.3)} {fmt(z - 2.3)} L {fmt(x)} {fmt(z - 1.6)} Z" fill="#3d8f7e" stroke="#22332e" stroke-width="0.1"/>',
        C(x, z, 0.5, fill="#f4fbf8", stroke="#22332e", stroke_width=0.16),
        T(x + 0.5, ty, label, "xs", fill, "start"),
    ])


def slide_pts(sl, n=90):
    pts = []
    if sl["id"] == "SL1":
        cx, cz, th0, turns, r0, r1, sp = sl["cx"], sl["cz"], math.radians(sl["theta0"]), sl["turns"], sl["r0"], sl["r1"], sl["spiralFrac"]
        last = th0 + turns * 2 * math.pi
        ex, ez = cx + r1 * math.cos(last), cz + r1 * math.sin(last)
        for i in range(n + 1):
            t = i / n
            if t <= sp:
                u = t / sp
                th = th0 + turns * 2 * math.pi * u
                r = r0 + (r1 - r0) * u
                pts.append((cx + r * math.cos(th), cz + r * math.sin(th)))
            else:
                u = (t - sp) / (1 - sp)
                pts.append((ex + (sl["end"][0] - ex) * u, ez + (sl["end"][1] - ez) * u))
    else:
        sx, sz = sl["start"]
        ex, ez = sl["end"]
        cx, cz = sl["ctrl"]
        for i in range(n + 1):
            t = i / n
            u = 1 - t
            pts.append((u * u * sx + 2 * u * t * cx + t * t * ex, u * u * sz + 2 * u * t * cz + t * t * ez))
    return pts


def slice_svg(uid, x0, x1):
    vx = x0 - 4
    vw = x1 - x0 + 8
    lo, hi = vx, vx + vw
    g = []
    add = g.append
    add(R(lo, -4, hi, 42, fill="#0b1412"))
    # 20m 参考虚线
    xx = math.ceil(lo / 20) * 20
    while xx <= hi:
        add(f'<path d="M {fmt(xx)} -3 V 37" stroke="#1d2e2b" stroke-width="0.14" stroke-dasharray="0.5 0.6"/>')
        add(T(xx, -2.6, f"{int(xx)}m", "xs", DIM))
        xx += 20
    # 岸台
    for did, dx0, dz0, dx1, dz1 in V15_DECKS:
        if dx1 < lo or dx0 > hi:
            continue
        add(R(dx0, dz0, dx1, dz1, fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.2))
        if dx1 - dx0 >= 5:
            add(T((dx0 + dx1) / 2, (dz0 + dz1) / 2 + 0.4, did, "xs", INK2))
    # 水池（深水在下，浅水/浅潭/缓流池叠在上面）
    late = []
    for mod in G.MODULE_ORDER:
        px0, pz0, px1, pz1 = G.POOLS[mod]
        if px1 < lo or px0 > hi:
            continue
        kind = POOL_KIND[mod]
        add(R(px0, pz0, px1, pz1, fill=f"url(#{'shal' if kind == 'shallow' else 'deep'}{uid})",
              stroke="#2f8095" if kind == "shallow" else "#1d5a75", stroke_width=0.26))
        pcx = (px0 + px1) / 2
        if not (x0 <= pcx <= x1):
            continue  # 池体仅边缘露在切片内时，不画池名标签（避免截断残条）
        lx = max(px0, lo + 0.6)
        late.append((lx, pz0 - 2.3, f"{mod} {POOL_NAME[mod]}", f"水域 0.9m · 平台×{G.TARGET[mod]}"))
    # v1.5：11 条宽 10m 水道（填色盖住池壁描边 → 视觉上与池体连成一张水网；仅补画南北池壁线）
    def _wall_segs(xa, xb, z, skips):
        segs = [(xa, xb)]
        for (scx, scz, sr) in skips:
            if abs(z - scz) >= sr:
                continue
            dx = math.sqrt(sr * sr - (z - scz) ** 2)
            ga, gb = scx - dx, scx + dx
            nxt = []
            for (sa, sb) in segs:
                if gb <= sa or ga >= sb:
                    nxt.append((sa, sb))
                    continue
                if ga > sa:
                    nxt.append((sa, min(ga, sb)))
                if gb < sb:
                    nxt.append((max(gb, sa), sb))
            segs = nxt
        return segs
    skips = [(G.POND[1], G.POND[2], G.POND[3]), (G.TOWER_BASE[1], G.TOWER_BASE[2], G.TOWER_BASE[3])]
    for cid, cx0, cx1, cz0, cz1 in V15_CHANNELS:
        if cx1 < lo or cx0 > hi:
            continue
        add(R(cx0, cz0, cx1, cz1, fill=f"url(#shal{uid})", stroke="none"))
        for wz in (cz0, cz1):
            for (sa, sb) in _wall_segs(cx0, cx1, wz, skips):
                if sb - sa > 0.2:
                    add(f'<path d="M {fmt(sa)} {fmt(wz)} H {fmt(sb)}" stroke="#2f8095" stroke-width="0.26" fill="none"/>')
        short = cid.replace("CH_", "")
        add(T((cx0 + cx1) / 2, (cz0 + cz1) / 2 + 0.45, f"水道 {short}", "xs", SHAL_INK))
    # 湿滑
    for (wx0, wx1, wz0, wz1) in WET:
        if wx1 < lo or wx0 > hi:
            continue
        add(R(wx0, wz0, wx1, wz1, fill=f"url(#wet{uid})", stroke="#7c9c96", stroke_width=0.18, opacity=0.95))
    # B3 塔基 / 浅潭 / C2 缓流池 / 坡道
    add(C(G.TOWER_BASE[1], G.TOWER_BASE[2], G.TOWER_BASE[3], fill=f"url(#grid{uid})", stroke="#8fa198", stroke_width=0.24))
    add(C(G.POND[1], G.POND[2], G.POND[3], fill=f"url(#shal{uid})", stroke="#2f8095", stroke_width=0.24))
    add(T(G.POND[1], G.POND[2] - 0.4, "浅潭", "xs wl", SHAL_INK))
    add(R(*G.BASIN_RECT, fill=f"url(#shal{uid})", stroke="#2f8095", stroke_width=0.24))
    add(G.SLIDES_SPEC and T((G.BASIN_RECT[0] + G.BASIN_RECT[2]) / 2, (G.BASIN_RECT[1] + G.BASIN_RECT[3]) / 2 + 0.4,
                            "C2 缓流池 浅水", "xs wl", SHAL_INK))
    add(R(*G.RAMP, fill=f"url(#hi{uid})", stroke="#8f7a4c", stroke_width=0.2))
    add(T(G.RAMP[0] - 0.2, G.RAMP[1] - 0.7, "坡道", "xs", "#e6d6ab", "end"))
    # 3m 高台
    for m, arr in G.FIXED.items():
        for p in arr:
            if p.get("high"):
                add(d_plat(p))
    # 机关
    for sid, ax, bx, z, per in G.SLABS:
        if bx + 4 >= lo and ax - 4 <= hi:
            add(d_slab(sid, ax, bx, z, per))
    for tid, x, z in G.TILES:
        if lo <= x <= hi:
            add(d_tile(tid, x, z))
    for pid, x, z in G.PADS:
        if lo <= x <= hi:
            add(d_pad(pid, x, z))
    for bid, x, z, lx, lz in G.BOUNCES:
        if lo - 8 <= x <= hi + 8:
            add(d_bounce(uid, bid, x, z, lx, lz))
    # 落点平台
    for m, arr in G.PLATFORMS.items():
        for p in arr:
            if p.get("high"):
                continue
            r = p["r"] if p["type"] == "circle" else max(p["w"], p["h"])
            if p["cx"] + r + 1 < lo or p["cx"] - r - 1 > hi:
                continue
            add(d_plat(p))
    # 滑梯
    for sl in G.SLIDES_SPEC:
        pts = slide_pts(sl)
        d = "M " + " L ".join(f"{fmt(x)} {fmt(z)}" for x, z in pts)
        add(f'<path d="{d}" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.5"/>')
        add(f'<path d="{d}" fill="none" stroke="#0f8f86" stroke-width="0.8" stroke-linecap="round" stroke-linejoin="round" marker-end="url(#arrC{uid})"/>')
        if sl["id"] == "SL1":
            add(T(sl["cx"], sl["cz"] + 12.6, "SL1 螺旋滑梯 7.0s", "xs wl", "#0a5f59"))
        else:
            add(T(sl["ctrl"][0], sl["ctrl"][1] - 8.6, "SL2 泄水滑梯 6.0s", "xs wl", "#0a5f59"))
    # 怪物水路（红色虚线，只在深水池内，非玩家路线）
    for seg in ROUTE_SEGS:
        for i in range(len(seg) - 1):
            ax, az = seg[i]
            bx, bz = seg[i + 1]
            if bx < lo or ax > hi:
                continue
            add(f'<path d="M {fmt(ax)} {fmt(az)} L {fmt(bx)} {fmt(bz)}" stroke="#ffd6d6" stroke-width="0.9" stroke-dasharray="1.1 0.9" opacity="0.5" fill="none"/>')
            add(f'<path d="M {fmt(ax)} {fmt(az)} L {fmt(bx)} {fmt(bz)}" stroke="#e03e3e" stroke-width="0.36" stroke-dasharray="1.1 0.9" opacity="0.85" fill="none"/>')
    # 怪物入场 / 驻点（v1.5：入口改到起点旁 A2 西端水域 (33,14)；只在水网内活动）
    add(C(*MONSTER_SPAWN, 0.85, fill="#ff5555", stroke="#5a1010", stroke_width=0.2))
    add(T(MONSTER_SPAWN[0] + 1.4, MONSTER_SPAWN[1] + 2.5, "怪入场 (33,14)", "xs wl", "#ffd0d0", "start"))
    for k, (px, pz) in enumerate(POSTS):
        add(C(px, pz, 0.85, fill="#ff5555", stroke="#5a1010", stroke_width=0.2))
        add(T(px, pz + 2.0, ["驻点 P1", "驻点 P2", "驻点 P3"][k], "xs wl", "#ffd0d0"))
    # 出生 / CP / 钥匙
    add(C(*SPAWN, 0.7, fill="#f4fbf8", stroke="#22332e", stroke_width=0.16))
    add(T(SPAWN[0] + 1.2, SPAWN[1] - 1.2, "出生", "xs", INK, "start"))
    add(d_cp(uid, CP1[0], CP1[1], "CP1", CP1[1] - 3.9, INK))
    add(d_cp(uid, CP2[0], CP2[1], "CP2", CP2[1] + 2.2, INK))
    for kid, (kx, kz, kind) in G.KEYS.items():
        if lo - 3 <= kx <= hi + 3:
            add(d_key(uid, kid, kx, kz))
    # 闸门
    if G.KEYS and hi >= 650:
        add(f'<path d="M {fmt(GATE_X)} 2 V 30" stroke="#ffd166" stroke-width="0.45" stroke-dasharray="1.1 0.7" opacity="0.8"/>')
        add(R(GATE_X, GATE_Z0, GATE_EXIT, GATE_Z1, fill="#ffd166", opacity=0.28, stroke="#ffd166", stroke_width=0.2))
        add(R(GATE_CONSOLE[0] - 1.1, GATE_CONSOLE[1] - 1.1, GATE_CONSOLE[0] + 1.1, GATE_CONSOLE[1] + 1.1, rx=0.3,
              fill="#f5c63a", stroke="#8a6a0d", stroke_width=0.2))
        add(T(GATE_CONSOLE[0], GATE_CONSOLE[1] - 2.0, "控制台", "xs", INK))
        add(T(GATE_EXIT + 1.2, (GATE_Z0 + GATE_Z1) / 2 + 0.5, "逃出", "sm", "#ffe6a3", "start"))
    # 池名标签（最后画，带底片避免压住平台/机关）
    for (lx, lz, t1, t2) in late:
        w = max(len(t1) * 1.62, len(t2) * 1.16) + 1.8
        add(R(lx - 0.55, lz - 1.9, lx - 0.55 + w, lz + 2.55, rx=0.55, fill="#f7f5ec", opacity=0.92, stroke="#20362f", stroke_width=0.12))
        add(T(lx, lz, t1, "lbl", "#17332c", "start"))
        add(T(lx, lz + 1.9, t2, "xs", "#2c4a42", "start"))
    svg = f'''<svg viewBox="{fmt(vx)} -4 {fmt(vw)} 46" font-size="1.72" style="width:{vw * 6.9:.0f}px;max-width:none;height:auto" role="img">
{defs(uid)}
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
.sub{color:var(--muted);font-size:14px;margin:0 0 14px;max-width:980px}
.kpis{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;margin:12px 0 16px}
.kpi{background:linear-gradient(180deg,#0f1b18,#0c1412);border:1px solid var(--line);border-radius:12px;padding:9px 11px}
.kpi b{display:block;font-size:19px;color:#ecf7f3;line-height:1.2}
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
.sw.shallow{background:#9fd7e1}.sw.deep{background:#2f7e9a}
.sw.wet{background:repeating-linear-gradient(135deg,#6fa9a2 0 3px,#d9d5c5 3px 6px)}
.sw.plat{background:#f7f2e6;border-color:#2f423c}
.sw.slab{background:#35b8ff}.sw.crack{background:#ff8f66}.sw.pad{background:#f5c63a}.sw.bounce{background:#78d24f}.sw.slide{background:#0f8f86}
.sw.high{background:repeating-linear-gradient(45deg,#b39d6b 0 2px,#dccb9f 2px 5px)}
.sw.key{background:radial-gradient(circle at 50% 50%,#f5c869 0 46%,transparent 50%)}
.sw.cp{background:linear-gradient(90deg,transparent 44%,#2c3e38 44% 56%,transparent 56%),linear-gradient(0deg,transparent 55%,#3d8f7e 55%)}
.sw.culvert{background:transparent;border:1.5px dashed #ff6b6b}
.sw.gate{background:linear-gradient(90deg,#f3ecda 0 36%,#ffd166 36% 64%,#f3ecda 64% 100%)}
.card{background:linear-gradient(180deg,var(--card),var(--card2));border:1px solid var(--line);border-radius:18px;padding:18px 18px 16px;margin-bottom:22px;box-shadow:0 18px 40px rgba(0,0,0,.35)}
.card-head{display:flex;align-items:flex-start;gap:14px;margin-bottom:8px}
.num{flex:0 0 auto;width:44px;height:44px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:20px;color:#06201b;background:linear-gradient(160deg,#9ff0e0,#4fbfae)}
.card h2{margin:1px 0 4px;font-size:19px;letter-spacing:.02em}
.meta{margin:0;color:var(--muted);font-size:12.5px}
.stat{margin-left:auto;flex:0 0 auto;font-size:12px;color:var(--teal);border:1px solid rgba(127,224,207,.35);border-radius:999px;padding:5px 11px;background:rgba(127,224,207,.06);white-space:nowrap}
.rowcap{font-size:12px;color:var(--muted);margin:10px 2px 2px;letter-spacing:.05em}
.svg-wrap{overflow-x:auto;padding:4px 0 2px;-webkit-overflow-scrolling:touch}
.svg-wrap svg{display:block;height:auto;border-radius:10px}
.scroll-hint{display:none;font-size:12px;color:var(--dim);margin:2px 0 0}
@media (max-width:900px){.scroll-hint{display:block}.stat{display:none}h1{font-size:25px}.kpis{grid-template-columns:repeat(3,minmax(0,1fr))}}
.notes{margin:10px 0 0;padding:0;list-style:none;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 20px}
@media (max-width:760px){.notes{grid-template-columns:1fr}}
.notes li{font-size:12.5px;color:#c4d5cf;padding-left:14px;position:relative;line-height:1.6}
.notes li::before{content:"";position:absolute;left:0;top:.62em;width:6px;height:6px;border-radius:2px;background:var(--teal);opacity:.75}
.notes b{color:#eaf4f0}
svg text{font-family:inherit}
.mt{font-size:1.08em;font-weight:800}.ms{font-size:.74em;font-weight:500}.lbl{font-size:.95em;font-weight:700}
.sm{font-size:.82em;font-weight:500}.xs{font-size:.72em;font-weight:500}
.wl{paint-order:stroke;stroke:#f3faf7;stroke-width:.5;stroke-linejoin:round}
.mid{font-size:.72em;font-weight:800}.kt{font-size:.84em;font-weight:800}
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


def main():
    G._generate_platforms(verbose=False)
    errs, plats = G.validate()
    assert not errs, errs
    st = json.load(open(os.path.join(HERE, "stats_v4v5.json"), encoding="utf-8"))
    v4, v5 = st["v4"], st["v5"]
    ordinary = [p for p in plats if not p.get("high")]
    areas = sorted(L.area_of(p) for p in ordinary)

    def pc(mod):
        return len([p for p in G.PLATFORMS[mod] if not p.get("high")])

    a_ord = pc("A2") + pc("A3") + pc("A4") + pc("A5")
    b_ord = pc("B1") + pc("B2") + pc("B4") + pc("B5")
    c_ord = pc("C1") + pc("C2") + pc("C3")
    worst_all = max(v5[m]["worst_gap"] for m in G.MODULE_ORDER)
    edge_avg_all = sum(v5[m]["edge_avg"] * pc(m) for m in G.MODULE_ORDER) / len(ordinary)
    edge_avg_v4 = sum(v4[m]["edge_avg"] * v4[m]["pads"] for m in G.MODULE_ORDER) / 330
    nn_v5 = sum(v5[m]["nn_avg"] * pc(m) for m in G.MODULE_ORDER) / len(ordinary)
    nn_v4 = sum(v4[m]["nn_avg"] * v4[m]["pads"] for m in G.MODULE_ORDER) / 330
    share_v5 = sum(v5[m]["pool_share"] for m in G.MODULE_ORDER) / 11
    share_v4 = sum(v4[m]["pool_share"] for m in G.MODULE_ORDER) / 11
    area_avg_v4 = sum(v4[m]["area_avg"] * v4[m]["pads"] for m in G.MODULE_ORDER) / 330
    pool_area_v4 = sum(v4[m]["pool_area"] for m in G.MODULE_ORDER)
    pool_area_v5 = sum(v5[m]["pool_area"] for m in G.MODULE_ORDER)
    nn_min_v4 = min(v4[m]["nn_min"] for m in G.MODULE_ORDER)
    edge_min_v5 = min(v5[m]["edge_min"] for m in G.MODULE_ORDER)
    edge_max_v5 = max(v5[m]["edge_max"] for m in G.MODULE_ORDER)

    def diag_li(mod):
        d = v5[mod]
        return (f'<li><b>{POOL_NAME[mod]}</b>（{G.TARGET[mod]} 个）：池 {int(d["pool_area"])} m² · 单台均 {d["area_avg"]} m² · '
                f'平台间平均跳距 <b>{d["edge_avg"]}m</b>（最近邻均 {d["nn_avg"]}m，最小 {d["nn_min"]}m）· '
                f'平均每台 <b>{d["deg_avg"]:.1f}</b> 个可达邻点（最少 {d["deg_min"]}）· 池内踏面最大空隙 {d["worst_gap"]}m · 2-连通 ✓。</li>')

    notes_a = ('<ul class="notes">' + diag_li("A2") + diag_li("A3") + diag_li("A4") + diag_li("A5")
               + f'<li><b>段一统计</b>：234m（原 117×2）· 机关 21（石板 5 / 方砖 16）· 落点平台 <b>{a_ord}</b> 个 · 湿滑 4 段 · 水域 4 片 · 钥匙 ①②。</li></ul>')
    notes_b = ('<ul class="notes">' + diag_li("B1") + diag_li("B2")
               + '<li><b>B3 螺旋滑梯塔</b>：塔基 ⌀14.14；弹跳板 <b>BP1</b> → 塔顶 r2.48 / 3m（钥匙③）；滑梯 SL1 7s 冲入浅潭 ⌀7.6（落水沉底）→ 出口台。</li>'
               + diag_li("B4") + diag_li("B5")
               + f'<li><b>段二统计</b>：282m（原 141×2）· 机关 18（石板 5 / 浮垫 9 / 弹跳 3 / 滑梯 1）· 落点平台 <b>{b_ord}</b> 个 + 2 座 3m 高台 + 1 坡道 · 湿滑 1 段 · 水域 5 片（含浅潭）。</li></ul>')
    notes_c = ('<ul class="notes">' + diag_li("C1") + diag_li("C2") + diag_li("C3")
               + f'<li><b>段三统计</b>：164m（原 82×2）· 机关 6（石板 2 / 弹跳 3 / 滑梯 1）· 落点平台 <b>{c_ord}</b> 个 + 1 座 3m 高台 · 湿滑 3 段 · 水域 4 片 · 控制台 (666.4, 16.0)、闸门 x=674.0（门洞 z 13.2–19.6）、穿门 x≥675.6 逃出。</li></ul>')

    def card(num, title, meta, stat, rows, notes):
        body = ""
        for cap, svg in rows:
            body += f'<div class="rowcap">{cap}</div><div class="svg-wrap">{svg}</div>'
        return (f'<section class="card"><div class="card-head"><div class="num">{num}</div><div><h2>{title}</h2>'
                f'<p class="meta">{meta}</p></div><div class="stat">{stat}</div></div>{body}'
                f'<p class="scroll-hint">← 左右滑动查看完整地图 →</p>{notes}</section>')

    rows_a = [("A1 → A3（x 0–128）· 更衣室 / 淋浴走廊 / 浅水大厅", slice_svg("VA1", 0, 128)),
              ("A4 → 连接廊 AB（x 128–234）· 断桥池 / 检票闸口", slice_svg("VA2", 128, 234))]
    rows_b = [("B1 → B3 螺旋滑梯塔（x 234–398）· 深水泳道 / 移动石板池 / 塔基 · 浅潭", slice_svg("VB1", 234, 398)),
              ("B4 → 连接廊 BC（x 398–516）· 跳台高台池 / 浮垫链池", slice_svg("VB2", 398, 516))]
    rows_c = [("C1 → C3（x 516–680）· 泵房走廊 / 泵心大厅（泵架 · 缓流池）/ 闸门房 / 出口", slice_svg("VC1", 516, 680))]

    pool_rows = ""
    for mod in G.MODULE_ORDER:
        d = v5[mod]
        pool_rows += (f'<tr><td>{mod} {POOL_NAME[mod]}</td><td class="n">{G.TARGET[mod]}</td><td class="n">{int(d["pool_area"])}</td>'
                      f'<td class="n">{d["area_avg"]}</td><td class="n">{d["share"] if "share" in d else d["pool_share"]}%</td>'
                      f'<td class="n">{d["nn_avg"]}</td><td class="n">{d["nn_min"]}</td><td class="n">{d["edge_avg"]}</td>'
                      f'<td class="n">{d["edge_min"]}–{d["edge_max"]}</td><td class="n">{d["worst_gap"]}</td>'
                      f'<td class="n">{d["deg_avg"]:.1f}</td><td class="n">✓</td></tr>')

    totals = f'''
<section class="card totals">
  <h2 style="margin-top:0">全图统计与自检（v3 · 四倍扩图 · 680m · 改版 v1.4：统一水域 0.9m / 平台面积再 ×1.5）</h2>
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
        <tr><th>数量核对（与 v4 逐池一致）</th><th class="n">段一</th><th class="n">段二</th><th class="n">段三</th><th class="n">合计</th></tr>
        <tr><td>落点平台（面积 ≤9 m²，钥匙台 ≤10.5 m²）</td><td class="n">{a_ord}</td><td class="n">{b_ord}</td><td class="n">{c_ord}</td><td class="n">{len(ordinary)}</td></tr>
        <tr><td>3m 高台（塔顶 / 跳台 / 泵架）</td><td class="n">0</td><td class="n">2</td><td class="n">1</td><td class="n">3</td></tr>
        <tr class="sum"><td>静态平台合计</td><td class="n">{a_ord}</td><td class="n">{b_ord + 2}</td><td class="n">{c_ord + 1}</td><td class="n">{len(plats)}</td></tr>
        <tr><td>湿滑带 / 统一水域（0.9m）</td><td class="n">4 / 4</td><td class="n">1 / 5</td><td class="n">3 / 4</td><td class="n">8 / 13</td></tr>
      </table>
    </div>
  </div>
  <table class="tb">
    <tr><th>v4 → 当前口径对比</th><th>v4（340m 荷叶满铺）</th><th>当前（680m 四倍扩图 + v1.4 平台面积再 ×1.5）</th><th>变化</th></tr>
    <tr><td>主线总长 / 每段</td><td>340m（A117 / B141 / C82）</td><td><b>680m</b>（A234 / B282 / C164）</td><td>×2（面积 ×4）</td></tr>
    <tr><td>水池总面积（11 池）</td><td>{pool_area_v4:.1f} m²</td><td>{pool_area_v5:.1f} m²</td><td>×4.00</td></tr>
    <tr><td>落点平台数量</td><td>330（逐池 9/46/31/14/45/42/34/38/14/45/12）</td><td><b>330</b>（逐池相同）</td><td>不变</td></tr>
    <tr><td>单台平均面积 / 上限</td><td>{area_avg_v4:.2f} m² / ≤4 m²（1.0×1.0–1.9×1.3，圆 r0.62–0.94）</td><td><b>{sum(areas)/len(areas):.2f} m² / ≤9.0 m²</b>（1.73×1.73–3.29×2.25，圆 r1.07–1.63；钥匙台 r1.819 = 10.39）</td><td>面积 ×3（v1.3 ×2 后再 ×1.5）</td></tr>
    <tr><td>平台间平均跳距（相邻平台净间隙）</td><td>{edge_avg_v4:.2f} m</td><td><b>{edge_avg_all:.2f} m</b>（最小 {edge_min_v5}m，最大 {edge_max_v5}m）</td><td>×{edge_avg_all/edge_avg_v4:.1f}</td></tr>
    <tr><td>最近邻平台平均净间隙</td><td>{nn_v4:.2f} m（最小 {nn_min_v4}m）</td><td><b>{nn_v5:.2f} m</b></td><td>×{nn_v5/nn_v4:.1f}</td></tr>
    <tr><td>池内任意点到最近踏面的最大空隙</td><td>1.69–2.77 m（≤2.86）</td><td><b>{min(v5[m]["worst_gap"] for m in G.MODULE_ORDER):.2f}–{worst_all:.2f} m</b>（含机关 / 高台 / 岸台）</td><td>×√2 量级</td></tr>
    <tr><td>平台面积占池面比例</td><td>约 {share_v4:.1f}%</td><td>约 <b>{share_v5:.1f}%</b></td><td>×0.5（稀疏一半）</td></tr>
    <tr><td>奔跑跳跃距离</td><td>3.3 m（T 0.44s）</td><td><b>6.0 m</b>（T 0.8s · 跳高 1.2m；v1.4 步行 3.5 / 疾跑 7.5 / 静步 2.2）</td><td>×1.82</td></tr>
    <tr><td>连通 / 2-连通</td><td>11 池连通；10/11 池 2-连通（A2 单口）</td><td><b>11/11 池连通且 2-连通</b>（A2 也满足）</td><td>更稳</td></tr>
  </table>
  <table class="tb">
    <tr><th>逐池分布（v5）</th><th class="n">平台</th><th class="n">池面积</th><th class="n">单台均面积</th><th class="n">平台占池面</th><th class="n">最近邻均</th><th class="n">最近邻最小</th><th class="n">相邻跳距均</th><th class="n">跳距范围</th><th class="n">最大空隙</th><th class="n">平均邻点</th><th class="n">2-连通</th></tr>
    {pool_rows}
    <tr class="sum"><td>合计 / 均值</td><td class="n">330</td><td class="n">{pool_area_v5:.0f}</td><td class="n">{sum(areas)/len(areas):.2f}</td><td class="n">{share_v5:.1f}%</td><td class="n">{nn_v5:.2f}</td><td class="n">{min(v5[m]["nn_min"] for m in G.MODULE_ORDER)}</td><td class="n">{edge_avg_all:.2f}</td><td class="n">{edge_min_v5}–{edge_max_v5}</td><td class="n">{worst_all:.2f}</td><td class="n">—</td><td class="n">11/11</td></tr>
  </table>
  <p class="sub" style="margin-bottom:0">校验口径：① 逐池数量 = v4；② 全部在池内、互不重叠且净间隙 ≥1.10m；③ 与机关/岸台/高台净间隙 ≥0.44m；
  ④ 落点平台面积 3.00–8.67 m²（钥匙台 10.39 m²）；⑤ 踏板图（平台 + 岸台 + 机关踏面 + 高台）连通、每台 ≥2 邻点、11/11 池 2-连通；
  ⑥ 池内任意点到最近踏面 ≤{worst_all:.2f}m（≤5.30m 上限）；⑦ 弹跳落点 / 钥匙 / 滑梯起终点落位全部通过；⑧ 生成确定性（固定 seed，见 <code>scripts/map/gen_map_v5.py</code>）。</p>
</section>'''

    html = f'''<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>《池底》三段跑酷地图 · 俯视图 v3（四倍扩图 680m · 改版 v1.5 宽水道水网）</title>
<style>{CSS}</style>
</head>
<body>
<div class="wrap">
  <div class="eyebrow">LEVEL 37 · TOP-DOWN DESIGN · v3 改版 · 四倍扩图 · 680m · 改版 v1.5 统一水域 / 11 条宽 10m 水道 / 怪物只在水网 · 2026-12-23</div>
  <h1>《池底》三段跑酷地图 · 俯视图 v3（四倍扩图 · 统一水域 · 11 条宽水道水网）</h1>
  <p class="sub">在 v1.3 四倍扩图（680m）基础上，<b>改版 v1.4</b>：① 取消深水，13 片水统一为 <b>0.90m 深的水域</b>（水面 −0.20、池底 −1.10，平台高出水面 20cm；逃生者不能走水面，落水沉底、跳高 1.2m 才能跳回平台）；② 落点平台数量仍为 330、<b>单台面积再 ×1.5</b>（相对 v4 合计 ×3）。
  <b>改版 v1.5</b>：③ 新增 <b>11 条宽 10m 水道</b>把 12 池连成一张连续水网（A1 更衣室保持干地，CH_start 自 A1 东缘 x=20 开口；CH_B2_B4 从 B3 塔基南侧 z 24.5–34.5 绕行，不切塔基/高台/坡道；原 AB、BC 窄连廊并入水道），跨水道的岸台拆成南北两条干岸、湿滑带只留干岸部分；④ 怪物<b>只能在水网内活动</b>（水中速 8.4 m/s，无法上岸），出生在起点旁 A2 西端水域 (33,14)，0:10 入场、0:30 前不攻击；扑抓只拉近身位（1.6m）不造成伤害，普攻（2.6m）才抓取，3m 高台上方免疫。
  平台仍是荷叶式铺满水面、不设固定路线，池面覆盖率约 {share_v5:.0f}%。米白=陆地与落点平台，浅蓝=水域 0.9m 与水网，斜纹=湿滑带，沙色斜纹=3m 高台；红色虚线=怪物水网路线，青色线=水滑梯。</p>

  <div class="kpis">
    <div class="kpi"><b>680 m</b><span>主线总长 · 三段（A234 / B282 / C164）</span></div>
    <div class="kpi"><b><em>{len(plats)}</em> 个</b><span>静态平台（{len(ordinary)} 落点 + 3 高台，数量不变）</span></div>
    <div class="kpi"><b><em>{sum(areas)/len(areas):.2f} m²</em></b><span>单台平均面积（v1.4 ×1.5；普通 ≤9 m²）</span></div>
    <div class="kpi"><b><em>{edge_avg_all:.2f} m</em></b><span>相邻平台平均净间隙（v4 {edge_avg_v4:.2f}m）</span></div>
    <div class="kpi"><b><em>45</em> 个</b><span>机关（石板12/方砖16/浮垫9/弹跳6/滑梯2）</span></div>
    <div class="kpi"><b><em>92.2%</em></b><span>跑酷里程占比 · 13 片水域 + 11 条宽水道 · 湿滑 15 段</span></div>
  </div>

  <div class="flowbar">
    <div class="flowchip"><b>段一</b> 更衣与涉水跑酷 <i>0–234m · 机关 21 · 落点平台 {a_ord}</i></div>
    <div class="flowchip"><b>段二</b> 深水池与滑梯塔 <i>234–516m · 机关 18 · 落点平台 {b_ord}+2 高台</i></div>
    <div class="flowchip"><b>段三</b> 泵房与出口闸 <i>516–680m · 机关 6 · 落点平台 {c_ord}+1 高台</i></div>
    <div class="flowchip"><b>钥匙</b> ①A1 ②A3 ③B3 ④B5 ⑤C1 <i>段一①②抽1 · 段二③④抽1 · 段三固定⑤</i></div>
    <div class="flowchip"><b>v1.5 数值</b> 静步 2.2 / 步行 3.5 / 疾跑 7.5 · 水中 ×0.5 · 跳 6.0m（高 1.2m）· 怪只在水网 8.4（目击 2.5m / 声呐 15m / 扑抓拉近 1.6m / 普攻 2.6m·CD 2.0s）</div>
  </div>

  <div class="legend">
    <h3>图例 LEGEND</h3>
    <div class="legend-grid">
      <div class="lg"><span class="sw dry"></span>陆地 / 岸台（米白砖）</div>
      <div class="lg"><span class="sw plat"></span>落点平台（v1.4 面积 ×1.5，荷叶式铺满，无编号）</div>
      <div class="lg"><span class="sw shallow"></span>统一水域 0.90m + 11 条宽 10m 水道（怪物只在水网内活动）</div>
      <div class="lg"><span class="sw wet"></span>湿滑带（滑行 2.4m）</div>
      <div class="lg"><span class="sw high"></span>3m 高台（含坡道）</div>
      <div class="lg"><span class="sw slab"></span>移动蓝色石板 ×12</div>
      <div class="lg"><span class="sw crack"></span>塌陷方砖 ×16</div>
      <div class="lg"><span class="sw pad"></span>下沉浮垫 ×9</div>
      <div class="lg"><span class="sw bounce"></span>弹跳板 ×6</div>
      <div class="lg"><span class="sw slide"></span>水滑梯 ×2（SL1 / SL2）</div>
      <div class="lg"><span class="sw key"></span>钥匙候选 ①–⑤</div>
      <div class="lg"><span class="sw cp"></span>检查点 CP1 / CP2</div>
      <div class="lg"><span class="sw culvert"></span>怪物入场 (33,14) / 驻点 P1–P3 / 水网路线（无法上岸）</div>
      <div class="lg"><span class="sw gate"></span>控制台 + 排水闸 / 出口</div>
    </div>
  </div>

  {card("A", "段一 · 更衣与涉水跑酷", "0:00–1:40 · 统一水域 0.9m + 干地 · 平台数量不变，v1.4 面积再 ×1.5", f"A1 → connAB · 234m · 平台 {a_ord}", rows_a, notes_a)}
  {card("B", "段二 · 深水池与滑梯塔", "1:40–3:40 · 统一水域 0.9m（移速 ×0.5，落水沉底需跳回）· 浮垫 / 石板 / 弹跳 / 滑梯散布其间", f"B1 → connBC · 282m · 平台 {b_ord}+2 高台", rows_b, notes_b)}
  {card("C", "段三 · 泵房与出口闸", "3:40–6:30 · 统一水域 + 高台 · 泵架弹跳 / 泄水滑道 / 快石板", f"C1 → C3 · 164m · 平台 {c_ord}+1 高台", rows_c, notes_c)}

  {totals}

  <div class="foot">
    <b>说明</b>：单位为米（1 单位 = 1m），坐标整体 ×2，可直接用于搭白盒。<b>不画玩家路线</b>——平台以 6.70×6.10m 错位网格 + 随机抖动铺满每个水池，
    再按「逐池数量与 v4 一致、相邻净间隙 ≥1.10m、与机关/岸台净间隙 ≥0.44m、池内任意点到最近踏面 ≤5.30m、含机关踏面的踏板图连通且 2-连通」自动补位与校验；
    v1.4 只放大平台尺寸（再 ×√1.5，面积 ×1.5）并重跑同一生成器与校验；机关数量 / 尺寸 / 滑梯时长不变。
    口径见 <code>后室泳池跑酷_GDD_v1.0.md</code>（v1.3 摘要 + v1.5 宽水道修订）与 README（改版 v1.5）；临时数据源 <code>scripts/map/map_v5.generated.json</code>。
    红色虚线为怪物水网路线（v1.5 起怪物只在水域内移动，无法上岸；高台与闸门线不可通过）。
  </div>
</div>
</body>
</html>'''
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(html)
    print("written", OUT, len(html))


if __name__ == "__main__":
    main()
