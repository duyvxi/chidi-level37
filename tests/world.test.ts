import { describe, it, expect } from 'vitest';
import {
  rawLookup,
  rawLookupBase,
  isInside,
  hasLineOfSight,
  CHECKPOINTS,
  KEY_CANDIDATES,
  GATE,
  SLIDES,
  slidePointAt,
  RAMP,
  rampHeight,
  BOUNCE_PADS,
  SINK_PADS,
  COLLAPSE_TILES,
  SLABS,
  PLATFORMS,
  MONSTER_SPAWN,
  PATROL_POSTS,
  DECKS,
  WATER_LEVEL,
  POOL_FLOOR,
} from '../src/sim/world';
import { findPath, navStats, monsterPassable, snapPassable } from '../src/sim/nav';

const POOLS: Record<string, [number, number, number, number]> = {
  A2: [29.0, 6.0, 51.0, 22.0],
  A3: [68.4, 2.0, 122.8, 30.0],
  A4: [132.0, 2.0, 177.2, 30.0],
  A5: [191.6, 4.0, 216.0, 28.0],
  B1: [239.6, 4.0, 296.8, 32.0],
  B2: [306.8, 4.0, 353.2, 36.0],
  B4: [403.2, 6.0, 444.4, 34.0],
  B5: [454.8, 4.0, 503.2, 32.0],
  C1: [520.8, 8.0, 551.2, 24.0],
  C2: [565.6, 4.0, 626.8, 32.0],
  C3: [640.8, 4.0, 658.8, 28.0],
};

function distToPlat(p: (typeof PLATFORMS)[number], x: number, z: number): number {
  const dx = x - p.cx;
  const dz = z - p.cz;
  if (p.shape === 'circle') return Math.max(0, Math.hypot(dx, dz) - (p.r as number));
  const a = ((p.rot ?? 0) * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const lx = dx * c + dz * s;
  const lz = -dx * s + dz * c;
  const qx = Math.max(Math.abs(lx) - (p.w as number) / 2, 0);
  const qz = Math.max(Math.abs(lz) - (p.h as number) / 2, 0);
  return Math.hypot(qx, qz);
}

describe('world zones / 可行性边界（v1.4 统一水域 · 680m）', () => {
  it('关键点都落在可行走区', () => {
    const pts = [
      ...CHECKPOINTS.map((c) => ({ x: c.x, z: c.z, name: c.name })),
      ...KEY_CANDIDATES.map((k) => ({ x: k.x, z: k.z, name: `key${k.id}` })),
      { x: GATE.console.x, z: GATE.console.z, name: 'gate-console' },
      { x: GATE.exitX + 0.5, z: 16.4, name: 'gate-exit-deck' },
      { x: SLIDES[0].startX, z: SLIDES[0].startZ, name: 'SL1-start' },
      { x: slidePointAt(0, 1).x, z: slidePointAt(0, 1).z, name: 'SL1-end' },
      { x: SLIDES[1].startX, z: SLIDES[1].startZ, name: 'SL2-start' },
      { x: slidePointAt(1, 1).x, z: slidePointAt(1, 1).z, name: 'SL2-end' },
      { x: MONSTER_SPAWN.x, z: MONSTER_SPAWN.z, name: 'monster-spawn' },
      ...PATROL_POSTS.map((p, i) => ({ x: p.x, z: p.z, name: `post${i}` })),
    ];
    for (const p of pts) {
      const s = rawLookup(p.x, p.z);
      expect(s, p.name).not.toBeNull();
    }
    expect(rawLookup(SLIDES[0].startX, SLIDES[0].startZ)!.height).toBe(3);
    expect(rawLookup(SLIDES[1].startX, SLIDES[1].startZ)!.height).toBe(3);
  });

  it('墙与边界不可行走', () => {
    expect(isInside(-1, 16)).toBe(false);
    expect(isInside(40, 4)).toBe(false); // A2 池上方
    expect(isInside(80, -3)).toBe(false);
    expect(isInside(320, 2)).toBe(false); // B2 池上方
    expect(isInside(504, 30)).toBe(false); // B5x 岸台下方外
    expect(isInside(506, 16)).toBe(true); // B5x 岸台
    expect(isInside(681, 16)).toBe(false);
    expect(isInside(675, 10)).toBe(true); // C3x 岸台延伸
  });

  it('统一水域（全图 shallow，无 deep）/ 湿滑 / 高台 / 平台分类正确 + 真实高度', () => {
    expect(WATER_LEVEL).toBe(-0.2);
    expect(POOL_FLOOR).toBe(-1.1);
    expect(rawLookup(96, 24)!.kind).toBe('shallow'); // A3 水域
    expect(rawLookup(150, 20)!.kind).toBe('shallow'); // A4 水域
    expect(rawLookupBase(210, 16)!.kind).toBe('shallow'); // A5 水域（该点上方有荷叶平台，底面仍是水）
    expect(rawLookup(210, 16)!.platform).toBe(true);
    expect(rawLookup(260, 24)!.kind).toBe('shallow'); // B1（原深水，v1.4 统一）
    expect(rawLookupBase(316, 30)!.kind).toBe('shallow'); // B2（该点在平台下方，底面仍是水）
    expect(rawLookupBase(316, 30)!.height).toBe(POOL_FLOOR);
    expect(rawLookup(580, 24)!.kind).toBe('shallow'); // C2
    expect(rawLookup(620, 22)!.kind).toBe('shallow'); // C2 缓流池
    expect(rawLookup(530, 16)!.kind).toBe('shallow'); // C1
    // 真实高度：干面 0 / 水域踩池底 −1.10 / 高台 3（平台高出水面 0.20m、水深 0.90m）
    expect(rawLookup(96, 24)!.height).toBe(POOL_FLOOR);
    expect(rawLookup(260, 24)!.height).toBe(POOL_FLOOR);
    expect(rawLookup(10, 14)!.height).toBe(0);
    expect(rawLookup(10, 14)!.height - WATER_LEVEL).toBeCloseTo(0.2, 9);
    expect(WATER_LEVEL - POOL_FLOOR).toBeCloseTo(0.9, 9);
    expect(rawLookup(10, 14)!.kind).toBe('dry'); // A1 更衣室
    // 8 段湿滑地砖
    const wets: [number, number][] = [
      [26.4, 7.5],
      [58, 8],
      [182, 5],
      [223, 8],
      [392, 20],
      [519, 10],
      [554.6, 10],
      [629, 25],
    ];
    for (const [x, z] of wets) {
      expect(rawLookup(x, z)!.wet, `wet ${x},${z}`).toBe(true);
      expect(rawLookup(x, z)!.kind, `wet dry ${x},${z}`).toBe('dry');
    }
    expect(rawLookup(10, 14)!.wet).toBe(false);
    expect(rawLookup(368, 17)!.kind).toBe('dry'); // B3 塔基（岸台）
    expect(rawLookup(382, 22.8)!.kind).toBe('shallow'); // B3 浅潭
    expect(rawLookup(423.4, 15.4)!.kind).toBe('high'); // B4 高台
    expect(rawLookup(423.4, 15.4)!.height).toBe(3);
    expect(rawLookup(588.8, 15.8)!.kind).toBe('high'); // C2 泵架
    expect(rawLookup(588.8, 15.8)!.height).toBe(3);
    expect(rawLookup(373.2, 17)!.kind).toBe('high'); // B3 塔顶
    expect(rawLookup(373.2, 17)!.height).toBe(3);
    const p0 = PLATFORMS.find((p) => p.id === 'A2-01')!;
    expect(rawLookup(p0.cx, p0.cz)!.platform).toBe(true); // 荷叶平台
    expect(rawLookup(p0.cx, p0.cz)!.kind).toBe('dry');
    expect(rawLookupBase(p0.cx, p0.cz)!.kind).toBe('shallow'); // 怪物脚下仍是水
    expect(rawLookup(669, 16)!.kind).toBe('dry'); // 闸门平台
  });

  it('高台阻挡 / 坡道连续可走（B4：x 426.65→433.6 由 3m 降到 0）', () => {
    expect(RAMP.x0).toBeCloseTo(426.65, 5);
    expect(RAMP.x1).toBeCloseTo(433.6, 5);
    expect(rampHeight(RAMP.x0)).toBeCloseTo(3, 5);
    expect(rampHeight(RAMP.x1)).toBeCloseTo(0, 5);
    expect(rampHeight((RAMP.x0 + RAMP.x1) / 2)).toBeGreaterThan(1);
    expect(rampHeight(RAMP.x0 + 1)).toBeGreaterThan(rampHeight(RAMP.x0 + 2));
    expect(rawLookup(RAMP.x0 + 0.2, 15.4)!.height).toBeGreaterThan(2.5);
    expect(rawLookup(RAMP.x1 - 0.2, 15.4)!.height).toBeLessThan(0.5);
  });

  it('B3 浅潭连接 B3 塔基与 B3 出口岸台', () => {
    expect(isInside(379, 21)).toBe(true); // 塔基与浅潭重叠区
    expect(isInside(382, 22.8)).toBe(true); // 浅潭
    expect(rawLookup(379, 21)!.zone.id).toBe('B3_pond');
    expect(rawLookup(382, 22.8)!.zone.id).toBe('B3_pond');
    expect(rawLookup(385, 22.8)!.zone.id).toBe('B3x-N');
    expect(rawLookup(390, 26)!.zone.id).toBe('CH_B2_B4'); // v1.5：宽水道绕塔基南侧
    expect(rawLookup(390, 26)!.kind).toBe('shallow');
  });

  it('LOS：穿墙/穿高台被挡，开阔水面可见', () => {
    expect(hasLineOfSight(260, 24, 280, 24)).toBe(true); // B1 开阔水面
    expect(hasLineOfSight(96, 24, 96, 32)).toBe(false); // 穿出地图外
    expect(hasLineOfSight(410, 15.4, 436, 15.4)).toBe(false); // B4 高台体块 + 高坡段
    expect(hasLineOfSight(440, 24, 448, 24)).toBe(true);
    expect(hasLineOfSight(530, 16, 541, 16)).toBe(true); // C1 水面
  });

  it('机关落点与表面正确', () => {
    for (const b of BOUNCE_PADS) {
      expect(rawLookup(b.x, b.z)!.platform, b.id).toBe(false);
      expect(['shallow', 'dry']).toContain(rawLookup(b.x, b.z)!.kind);
      expect(rawLookup(b.landX, b.landZ)!.kind).toBe('high');
      expect(rawLookup(b.landX, b.landZ)!.height).toBe(3);
    }
    for (const p of SINK_PADS) {
      expect(rawLookup(p.x, p.z)!.kind).toBe('shallow');
      expect(rawLookupBase(p.x, p.z)!.kind).toBe('shallow');
      expect(rawLookup(p.x, p.z)!.platform).toBe(false);
    }
    for (const t of COLLAPSE_TILES) {
      expect(rawLookup(t.x, t.z)!.kind).toBe('shallow');
      expect(rawLookup(t.x, t.z)!.platform).toBe(false);
    }
    for (const s of SLABS) {
      expect(rawLookup(s.ax, s.z)!.kind).toBe('shallow');
      expect(rawLookup(s.ax, s.z)!.platform).toBe(false);
    }
  });
});

describe('荷叶平台（330 落点 + 3 高台，v1.4 面积 ×1.5（相对 v1.3 再 ×1.5 → 合计 ×3））几何约束', () => {
  it('数量 333（330 落点 + 3 高台）、面积 3.0–8.67（钥匙台 10.39）、中心为平台/高台', () => {
    expect(PLATFORMS.length).toBe(333);
    expect(PLATFORMS.filter((p) => !p.high).length).toBe(330);
    expect(PLATFORMS.filter((p) => p.high).map((p) => p.id).sort()).toEqual(['B3-TOP', 'B4-H', 'C2-G']);
    const keyPads = PLATFORMS.filter((p) => p.key);
    expect(keyPads.map((p) => p.id).sort()).toEqual(['A3-K', 'C1-K']);
    for (const p of PLATFORMS) {
      expect(rawLookupBase(p.cx, p.cz), p.id).not.toBeNull();
      if (p.high) {
        const s = rawLookup(p.cx, p.cz)!;
        expect(s.kind, p.id).toBe('high');
        expect(s.height, p.id).toBe(3);
        continue;
      }
      const area = p.shape === 'circle' ? Math.PI * (p.r as number) ** 2 : (p.w as number) * (p.h as number);
      expect(area, p.id).toBeLessThanOrEqual((p.key ? 10.5 : 9.0) + 1e-9);
      expect(area, p.id).toBeGreaterThanOrEqual(2.999);
      expect(rawLookup(p.cx, p.cz)!.platform, p.id).toBe(true);
      expect(rawLookup(p.cx, p.cz)!.zone.id).toBe('P:' + p.id);
      expect(rawLookup(p.cx, p.cz)!.height, p.id).toBe(0); // 平台顶 = 干面 0（高出水面 0.20m）
    }
  });

  it('旋转矩形命中：中心在内、旋转后的角落在内、外接框角落在外', () => {
    const rot = PLATFORMS.find((p) => p.shape === 'rect' && Math.abs(p.rot ?? 0) > 15)!;
    expect(rot).toBeTruthy();
    const a = ((rot.rot as number) * Math.PI) / 180;
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    const w = rot.w as number;
    const h = rot.h as number;
    // 局部 (w/2-0.05, h/2-0.05) → 世界
    const lx = w / 2 - 0.05;
    const lz = h / 2 - 0.05;
    const wx = rot.cx + lx * cs - lz * sn;
    const wz = rot.cz + lx * sn + lz * cs;
    expect(rawLookup(wx, wz)!.zone.id).toBe('P:' + rot.id);
    // 外接框角落（局部 (w/2+0.25, h/2+0.25)）不应命中该平台
    const ox = rot.cx + (w / 2 + 0.25) * cs - (h / 2 + 0.25) * sn;
    const oz = rot.cz + (w / 2 + 0.25) * sn + (h / 2 + 0.25) * cs;
    expect(rawLookup(ox, oz)?.zone.id === 'P:' + rot.id).toBe(false);
  });

  it('铺满程度：每个水池内任意一点到最近平台的空隙 ≤ 6.5m（采样 0.75m；v1.4 实测最大 6.21 A5，v1.3 为 6.05 B1）', () => {
    const pools = Object.entries(POOLS).map(([m, r]) => ({ m, r }));
    for (const { m, r } of pools) {
      const [x0, z0, x1, z1] = r;
      const modPlats = PLATFORMS.filter((p) => p.module === m && !p.high);
      // 岸台 / 连接平台也算落脚面（与方案校验口径一致：平台 + 入口/出口岸台 + C2 缓流池）
      const decks = DECKS.filter((d) => d.id.startsWith(m));
      if (m === 'C2') decks.push({ id: 'C2_basin', x0: 611.2, z0: 18.0, x1: 626.8, z1: 27.0 });
      let worst = 0;
      for (let z = z0 + 0.3; z <= z1 - 0.29; z += 0.75) {
        for (let x = x0 + 0.3; x <= x1 - 0.29; x += 0.75) {
          let best = Infinity;
          for (const p of modPlats) {
            const d = distToPlat(p, x, z);
            if (d < best) best = d;
            if (best === 0) break;
          }
          for (const d of decks) {
            const qx = Math.max(d.x0 - x, 0, x - d.x1);
            const qz = Math.max(d.z0 - z, 0, z - d.z1);
            const dd = Math.hypot(qx, qz);
            if (dd < best) best = dd;
          }
          if (best > worst) worst = best;
        }
      }
      expect(worst, `${m} 最大空隙`).toBeLessThanOrEqual(6.5);
    }
  });

  it('A3 不再只聚在一侧：左/右/上/下四个方向都有平台', () => {
    const a3 = PLATFORMS.filter((p) => p.module === 'A3');
    expect(a3.length).toBe(46);
    expect(a3.some((p) => p.cx < 76)).toBe(true); // 左侧（入口侧）
    expect(a3.some((p) => p.cx > 114)).toBe(true); // 右侧（出口侧）
    expect(a3.some((p) => p.cz < 7)).toBe(true); // 上侧
    expect(a3.some((p) => p.cz > 25)).toBe(true); // 下侧
  });

  it('平台与机关互不压叠（机关表面未被平台覆盖）', () => {
    for (const t of BOUNCE_PADS) expect(rawLookup(t.x, t.z)!.platform).toBe(false);
    for (const t of COLLAPSE_TILES) expect(rawLookup(t.x, t.z)!.platform).toBe(false);
    for (const p of SINK_PADS) expect(rawLookup(p.x, p.z)!.platform).toBe(false);
  });
});

describe('monster nav grid / A*', () => {
  it('网格覆盖 680m，可走点数量合理；高台/闸门后不可走', () => {
    const st = navStats();
    expect(st.cols).toBe(1368);
    expect(st.rows).toBe(100);
    expect(st.passable).toBeGreaterThan(50000);
    expect(st.passable).toBeLessThan(80000);
    expect(monsterPassable(MONSTER_SPAWN.x, MONSTER_SPAWN.z)).toBe(true);
    expect(monsterPassable(330, 22.8)).toBe(true);
    expect(monsterPassable(597.2, 27.2)).toBe(true);
    expect(monsterPassable(423.4, 15.4)).toBe(false); // B4 高台
    expect(monsterPassable(588.8, 15.8)).toBe(false); // C2 泵架
    expect(monsterPassable(676, 16)).toBe(false); // 闸门后
    expect(monsterPassable(670, 16)).toBe(false); // 闸门前岸台也是干地（v1.5 怪物不能上岸）
    expect(monsterPassable(10, 14)).toBe(false); // A1 更衣室干地
    expect(monsterPassable(368, 17)).toBe(false); // B3 塔基干地
    expect(monsterPassable(25, 14)).toBe(true); // CH_start 宽水道
    expect(monsterPassable(62, 15)).toBe(true); // CH_A2_A3 宽水道
    expect(monsterPassable(390, 28)).toBe(true); // CH_B2_B4 绕塔基南侧
    expect(monsterPassable(80, 20)).toBe(true); // 荷叶平台下方的水可走
  });

  it('怪物从入场点到 3 个驻点 / 闸门前 / 各段关键点均有路', () => {
    const targets = [
      { x: 330.0, z: 22.8 },
      { x: 597.2, z: 27.2 },
      { x: 280.0, z: 24.0 }, // B1 深水
      { x: 650.0, z: 16.0 }, // C3 水域（闸门厅前）
      { x: 238.0, z: 18.0 }, // CP2 旁（CH_A5_B1 水道）
      { x: 382.0, z: 22.8 }, // B3 浅潭（塔基干地怪物不能上）
      { x: 390.0, z: 26.0 }, // B3x 岸台外沿水
      { x: 480.0, z: 24.0 }, // B5
      { x: 534.0, z: 18.0 }, // C1
      { x: 620.0, z: 12.0 }, // C2 东段
    ];
    for (const t of targets) {
      const path = findPath(MONSTER_SPAWN.x, MONSTER_SPAWN.z, t.x, t.z);
      expect(path.length, `path to ${t.x},${t.z}`).toBeGreaterThan(0);
      const last = path[path.length - 1];
      const snap = snapPassable(t.x, t.z);
      expect(snap, `snap ${t.x},${t.z}`).not.toBeNull();
      expect(Math.hypot(last.x - snap!.x, last.z - snap!.z)).toBeLessThan(0.8);
    }
    // 干地 / 闸门厅岸台不在水网内：怪物无法到达
    expect(findPath(MONSTER_SPAWN.x, MONSTER_SPAWN.z, 670.0, 16.0)).toEqual([]);
    expect(findPath(MONSTER_SPAWN.x, MONSTER_SPAWN.z, 10.0, 14.0)).toEqual([]);
  });

  it('v1.5：11 条宽水道把全 12 池连成一张连续水网；怪物只能走水（A2→…→C3）', () => {
    const centers = [
      [40, 14], // A2
      [96, 16], // A3
      [155, 16], // A4
      [204, 16], // A5
      [270, 18], // B1
      [330, 20], // B2
      [382, 22.8], // B3 浅潭
      [424, 20], // B4
      [480, 18], // B5
      [536, 16], // C1
      [596, 18], // C2
      [650, 16], // C3
    ];
    for (let i = 1; i < centers.length; i++) {
      const [ax, az] = centers[i - 1];
      const [bx, bz] = centers[i];
      const path = findPath(ax, az, bx, bz);
      expect(path.length, `pool ${i} -> ${i + 1}`).toBeGreaterThan(0);
      for (const pt of path) expect(monsterPassable(pt.x, pt.z)).toBe(true);
    }
    for (const p of PATROL_POSTS) {
      expect(monsterPassable(p.x, p.z)).toBe(true);
      expect(findPath(MONSTER_SPAWN.x, MONSTER_SPAWN.z, p.x, p.z).length).toBeGreaterThan(0);
    }
  });

  it('往返路径对称可达（C2 驻点 → B2 驻点 → B1 入场点）', () => {
    const p1 = findPath(597.2, 27.2, 330.0, 22.8);
    const p2 = findPath(330.0, 22.8, 241.6, 29.2);
    expect(p1.length).toBeGreaterThan(0);
    expect(p2.length).toBeGreaterThan(0);
  });

  it('A* 目标在高台时吸附到最近可走点', () => {
    const path = findPath(400, 20, 423.4, 15.4);
    expect(path.length).toBeGreaterThan(0);
    for (const pt of path) expect(monsterPassable(pt.x, pt.z)).toBe(true);
    const last = path[path.length - 1];
    expect(monsterPassable(last.x, last.z)).toBe(true);
    expect(Math.hypot(last.x - 423.4, last.z - 15.4)).toBeLessThan(4.5);
  });
});
