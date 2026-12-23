/**
 * 世界定义 — 方案 v1.3 四倍扩图（680m · 330 落点平台 · 13 片水 · 8 段湿滑 · 3 座 3m 高台）
 * 坐标与俯视图 v3 逐项一致；俯视图 y → 世界 z。
 * 段一 x 0..234；段二 234..516；段三 516..680。
 * 缩放口径：坐标 ×2、尺寸 ×√2（面积 ×2）、高度/时间不变。
 */
import { PLATFORMS, type PlatformDef } from './platforms';

export type ZoneKind = 'dry' | 'shallow' | 'high' | 'ramp';
export type FloorMat = 'white' | 'none';

export interface Zone {
  id: string;
  kind: ZoneKind;
  shape: 'rect' | 'circle';
  /** 越高越优先（动态物件在 Sim 里另行优先于所有 zone） */
  priority: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  cx?: number;
  cz?: number;
  r?: number;
  /** 旋转矩形（度，逆时针为正 / 与地图 SVG rotate 一致）；仅 platform 与旋转矩形使用 */
  w?: number;
  h?: number;
  rot?: number;
  /** 仅 high：抬升高度（米） */
  height?: number;
  /** 仅 ramp */
  ramp?: boolean;
  /** 落点平台（荷叶平台）：怪物导航忽略，仅玩家可站 */
  platform?: boolean;
  /** 水域（渲染用） */
  water?: boolean;
  /** 岸台（渲染用，视觉抬高） */
  deck?: boolean;
  floor?: FloorMat;
}

const rect = (
  id: string,
  kind: ZoneKind,
  priority: number,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  extra: Partial<Zone> = {},
): Zone => ({ id, kind, shape: 'rect', priority, x0, x1, z0, z1, ...extra });

const circle = (
  id: string,
  kind: ZoneKind,
  priority: number,
  cx: number,
  cz: number,
  r: number,
  extra: Partial<Zone> = {},
): Zone => ({
  id,
  kind,
  shape: 'circle',
  priority,
  x0: cx - r,
  x1: cx + r,
  z0: cz - r,
  z1: cz + r,
  cx,
  cz,
  r,
  ...extra,
});

// ───────── 高台 / 坡道 ─────────
// v1.3：B4 高台东缘 426.6525；坡道 x0 对齐高台东缘（426.65 → 433.6，坡长 6.95m），
// 原方案 Q14 坡长 5.6m 以 x0=428.0 起算会与高台脱开 1.35m，故此处取对齐值。
export const RAMP = { x0: 426.65, x1: 433.6, z0: 13.8, z1: 17.0, h0: 3.0 } as const;

export function rampHeight(x: number): number {
  if (x <= RAMP.x0) return RAMP.h0;
  if (x >= RAMP.x1) return 0;
  return (RAMP.h0 * (RAMP.x1 - x)) / (RAMP.x1 - RAMP.x0);
}

/** 3m 高台（弹跳/滑梯落点） */
export const HIGH_ZONES: Zone[] = [
  circle('B3_TOP', 'high', 3, 373.2, 17.0, 2.475, { height: 3.0, floor: 'none' }),
  rect('B4_H', 'high', 3, 420.1475, 426.6525, 13.5615, 17.2385, { height: 3.0, floor: 'none' }),
  rect('C2_G', 'high', 3, 584.84, 592.76, 13.9615, 17.6385, { height: 3.0, floor: 'none' }),
];

/** 330 个落点平台转为 zone（旋转矩形 / 圆，高 0；优先级 2 高于水面）；3 个 high 条目由 HIGH_ZONES 建模，此处排除 */
export const PLATFORM_ZONES: Zone[] = PLATFORMS.filter((p: PlatformDef) => !p.high).map((p: PlatformDef) => {
  const z: Zone = {
    id: 'P:' + p.id,
    kind: 'dry',
    shape: p.shape,
    priority: 2,
    x0: 0,
    x1: 0,
    z0: 0,
    z1: 0,
    cx: p.cx,
    cz: p.cz,
    platform: true,
    floor: 'none',
  };
  if (p.shape === 'circle') {
    z.r = p.r;
    z.x0 = p.cx - (p.r as number);
    z.x1 = p.cx + (p.r as number);
    z.z0 = p.cz - (p.r as number);
    z.z1 = p.cz + (p.r as number);
  } else {
    z.w = p.w;
    z.h = p.h;
    z.rot = p.rot ?? 0;
    const a = ((p.rot ?? 0) * Math.PI) / 180;
    const hx = (Math.abs(Math.cos(a)) * (p.w as number) + Math.abs(Math.sin(a)) * (p.h as number)) / 2;
    const hz = (Math.abs(Math.sin(a)) * (p.w as number) + Math.abs(Math.cos(a)) * (p.h as number)) / 2;
    z.x0 = p.cx - hx;
    z.x1 = p.cx + hx;
    z.z0 = p.cz - hz;
    z.z1 = p.cz + hz;
  }
  return z;
});

/** 岸台（干地）—— v1.5：为 11 条宽 10m 水道让位，跨水道的岸台拆成南北两条干岸（水道位置见 CHANNELS） */
export const DECKS: { id: string; x0: number; z0: number; x1: number; z1: number }[] = [
  { id: 'A1', x0: 0, z0: 4, x1: 20, z1: 28 },
  // A2e（20–29）：起点水道 CH_start(z 9–19) 从中穿过
  { id: 'A2e-N', x0: 20, z0: 6, x1: 29, z1: 9 },
  { id: 'A2e-S', x0: 20, z0: 19, x1: 29, z1: 22 },
  // A2x / A3e：CH_A2_A3(z 10–20)
  { id: 'A2x-N', x0: 51, z0: 6, x1: 64, z1: 10 },
  { id: 'A2x-S', x0: 51, z0: 20, x1: 64, z1: 22 },
  { id: 'A3e-N', x0: 64, z0: 2, x1: 68.4, z1: 10 },
  { id: 'A3e-S', x0: 64, z0: 20, x1: 68.4, z1: 30 },
  // A3x / A4e：CH_A3_A4(z 11–21)
  { id: 'A3x-N', x0: 122.8, z0: 2, x1: 128, z1: 11 },
  { id: 'A3x-S', x0: 122.8, z0: 21, x1: 128, z1: 30 },
  { id: 'A4e-N', x0: 128, z0: 2, x1: 132, z1: 11 },
  { id: 'A4e-S', x0: 128, z0: 21, x1: 132, z1: 30 },
  // A4x / A5e：CH_A4_A5(z 11–21)
  { id: 'A4x-N', x0: 177.2, z0: 2, x1: 188, z1: 11 },
  { id: 'A4x-S', x0: 177.2, z0: 21, x1: 188, z1: 30 },
  { id: 'A5e-N', x0: 188, z0: 4, x1: 191.6, z1: 11 },
  { id: 'A5e-S', x0: 188, z0: 21, x1: 191.6, z1: 28 },
  // A5x / B1e：CH_A5_B1(z 13–23)（原 AB 窄连廊 228–234 已并入宽水道）
  { id: 'A5x-N', x0: 216, z0: 4, x1: 228, z1: 13 },
  { id: 'A5x-S', x0: 216, z0: 23, x1: 228, z1: 28 },
  { id: 'B1e-N', x0: 234, z0: 10, x1: 239.6, z1: 13 },
  { id: 'B1e-S', x0: 237.0, z0: 23, x1: 239.6, z1: 26 },
  // B1x / B2e：CH_B1_B2(z 14–24)
  { id: 'B1x-N', x0: 296.8, z0: 10, x1: 302, z1: 14 },
  { id: 'B1x-S', x0: 296.8, z0: 24, x1: 302, z1: 26 },
  { id: 'B2e-S', x0: 302, z0: 24, x1: 306.8, z1: 30 },
  // B2x / B3 塔基 / B3x / B4e：CH_B2_B4 从塔基南侧 z 24.5–34.5 绕行（不切塔基）
  { id: 'B2x-N', x0: 353.2, z0: 12, x1: 358, z1: 24.5 },
  { id: 'B3c', x0: 358, z0: 12, x1: 369.5, z1: 23.6 },
  { id: 'B3x-N', x0: 384.6, z0: 16, x1: 398, z1: 24.5 },
  { id: 'B4e-N', x0: 398, z0: 11, x1: 403.2, z1: 24.5 },
  // B4x / B5e：CH_B4_B5(z 14–24)
  { id: 'B4x-N', x0: 444.4, z0: 11, x1: 450, z1: 14 },
  { id: 'B4x-S', x0: 444.4, z0: 24, x1: 450, z1: 27 },
  { id: 'B5e-N', x0: 450, z0: 11, x1: 454.8, z1: 14 },
  { id: 'B5e-S', x0: 450, z0: 24, x1: 454.8, z1: 25 },
  // B5x / C1e：CH_B5_C1(z 12–22)（原 BC 窄连廊 510–516 已并入宽水道）
  { id: 'B5x-N', x0: 503.2, z0: 9, x1: 510, z1: 12 },
  { id: 'B5x-S', x0: 503.2, z0: 22, x1: 510, z1: 27 },
  { id: 'C1e-N', x0: 516, z0: 8, x1: 520.8, z1: 12 },
  { id: 'C1e-S', x0: 516, z0: 22, x1: 520.8, z1: 24 },
  // C1x / C2e：CH_C1_C2(z 12–22)
  { id: 'C1x-N', x0: 551.2, z0: 8, x1: 560, z1: 12 },
  { id: 'C1x-S', x0: 551.2, z0: 22, x1: 560, z1: 24 },
  { id: 'C2e-N', x0: 560, z0: 10, x1: 565.6, z1: 12 },
  { id: 'C2e-S', x0: 560, z0: 22, x1: 565.6, z1: 26 },
  // C2x / C3e：CH_C2_C3(z 12–22)
  { id: 'C2x-N', x0: 626.8, z0: 9, x1: 636, z1: 12 },
  { id: 'C2x-S', x0: 626.8, z0: 22, x1: 636, z1: 28 },
  { id: 'C3e-N', x0: 636, z0: 8, x1: 640.8, z1: 12 },
  { id: 'C3e-S', x0: 636, z0: 22, x1: 640.8, z1: 24 },
  { id: 'C3x', x0: 658.8, z0: 4, x1: 680, z1: 28 },
];

/**
 * v1.5 宽水道（11 条，净宽 10m）：把 A1 起点侧 → A2→A3→A4→A5→B1→B2→B3(浅潭)→B4→B5→C1→C2→C3 连成一张连续水网。
 * - CH_start：A1 起点更衣室东缘 → A2 池（20–30，z 9–19），怪物可从起点旁水面入场；
 * - CH_A2_A3 … CH_C2_C3：各相邻池之间切开原岸台成宽 10m 水道（东西两端各伸入池内 1m 保证连通）；
 * - CH_B2_B4：从 B3 塔基南侧 z 24.5–34.5 绕行，接 B2 池、B3 浅潭、B3x 岸台与 B4 池（不切塔基/高台/坡道）。
 */
export interface ChannelDef {
  id: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** 视觉封口：默认南北两侧墙 + 不封东西端（两端接水池）；'west' 额外封西端（CH_start 贴 A1 岸台） */
  endWalls?: 'west' | 'both';
}

export const CHANNELS: ChannelDef[] = [
  { id: 'CH_start', x0: 20.0, x1: 30.0, z0: 9.0, z1: 19.0, endWalls: 'west' },
  { id: 'CH_A2_A3', x0: 50.0, x1: 69.4, z0: 10.0, z1: 20.0 },
  { id: 'CH_A3_A4', x0: 121.8, x1: 133.0, z0: 11.0, z1: 21.0 },
  { id: 'CH_A4_A5', x0: 176.2, x1: 192.6, z0: 11.0, z1: 21.0 },
  { id: 'CH_A5_B1', x0: 215.0, x1: 240.6, z0: 13.0, z1: 23.0 },
  { id: 'CH_B1_B2', x0: 295.8, x1: 307.8, z0: 14.0, z1: 24.0 },
  { id: 'CH_B2_B4', x0: 352.2, x1: 404.2, z0: 24.5, z1: 34.5 },
  { id: 'CH_B4_B5', x0: 443.4, x1: 455.8, z0: 14.0, z1: 24.0 },
  { id: 'CH_B5_C1', x0: 502.2, x1: 521.8, z0: 12.0, z1: 22.0 },
  { id: 'CH_C1_C2', x0: 550.2, x1: 566.6, z0: 12.0, z1: 22.0 },
  { id: 'CH_C2_C3', x0: 625.8, x1: 641.8, z0: 12.0, z1: 22.0 },
];

/**
 * v1.4 统一水域（13 片，全部同一水深 0.90m；原「深水」6 片取消，全部并入浅水/水域）
 * 高度口径：干面/平台顶 y=0；水面 y=WATER_LEVEL(-0.20) → 平台高出水面 20cm；
 * 池底 y=POOL_FLOOR(-1.10) → 水深 0.90m（对 1.7m 身高约到腹部）。
 */
export const WATER_LEVEL = -0.2;
export const POOL_FLOOR = -1.1;
export const POOL_ZONES: Zone[] = [
  rect('A2_pool', 'shallow', 1, 29.0, 51.0, 6.0, 22.0, { water: true, floor: 'none' }),
  rect('A3_pool', 'shallow', 1, 68.4, 122.8, 2.0, 30.0, { water: true, floor: 'none' }),
  rect('A4_pool', 'shallow', 1, 132.0, 177.2, 2.0, 30.0, { water: true, floor: 'none' }),
  rect('A5_pool', 'shallow', 1, 191.6, 216.0, 4.0, 28.0, { water: true, floor: 'none' }),
  rect('B1_pool', 'shallow', 1, 239.6, 296.8, 4.0, 32.0, { water: true, floor: 'none' }),
  rect('B2_pool', 'shallow', 1, 306.8, 353.2, 4.0, 36.0, { water: true, floor: 'none' }),
  circle('B3_pond', 'shallow', 1, 382.0, 22.8, 3.8, { water: true, floor: 'none' }),
  rect('B4_pool', 'shallow', 1, 403.2, 444.4, 6.0, 34.0, { water: true, floor: 'none' }),
  rect('B5_pool', 'shallow', 1, 454.8, 503.2, 4.0, 32.0, { water: true, floor: 'none' }),
  rect('C1_pool', 'shallow', 1, 520.8, 551.2, 8.0, 24.0, { water: true, floor: 'none' }),
  rect('C2_pool', 'shallow', 1, 565.6, 626.8, 4.0, 32.0, { water: true, floor: 'none' }),
  rect('C2_basin', 'shallow', 1.5, 611.2, 626.8, 18.0, 27.0, { water: true, floor: 'none' }),
  rect('C3_pool', 'shallow', 1, 640.8, 658.8, 4.0, 28.0, { water: true, floor: 'none' }),
];

/** 全部水域（12 个泳池 13 条 zone + 11 条宽水道 = 24 条；统一水深 0.90m） */
export const WATER_ZONES: Zone[] = [
  ...POOL_ZONES,
  ...CHANNELS.map((c) => rect(c.id, 'shallow', 2.5, c.x0, c.x1, c.z0, c.z1, { water: true, floor: 'none' })),
];

/** B3 浅潭（圆形；与 B3x 岸台/塔基重叠） */
export const POND = { x: 382.0, z: 22.8, r: 3.8 } as const;

/** B3 塔基（半径 7.071 的干地圆） */
export const TOWER_BASE: Zone = circle('B3_tower', 'dry', 0, 373.2, 17.0, 7.071, { floor: 'white' });

const BASE_ZONES: Zone[] = [
  TOWER_BASE,
  ...WATER_ZONES,
  ...DECKS.map((d) => rect(d.id, 'dry', 2, d.x0, d.x1, d.z0, d.z1, { deck: true, floor: 'white' })),
];

/** 所有静态可行走面（含平台，供测试/渲染遍历） */
export const ZONES: Zone[] = [...HIGH_ZONES, ...BASE_ZONES, ...PLATFORM_ZONES];

/** 8 段湿滑地砖（v1.5：被宽水道切开的段落拆成南北两块，只保留干岸上的部分） */
export const WET_RECTS = [
  // A2e / CH_start(z 9–19)
  { x0: 23.6, x1: 29.0, z0: 6.0, z1: 9.0 },
  { x0: 23.6, x1: 29.0, z0: 19.0, z1: 22.0 },
  // A2x / CH_A2_A3(z 10–20)
  { x0: 55.0, x1: 61.0, z0: 6.0, z1: 10.0 },
  { x0: 55.0, x1: 61.0, z0: 20.0, z1: 22.0 },
  // A4x / CH_A4_A5(z 11–21)
  { x0: 180.4, x1: 185.2, z0: 2.0, z1: 11.0 },
  { x0: 180.4, x1: 185.2, z0: 21.0, z1: 30.0 },
  // A5x / CH_A5_B1(z 13–23)
  { x0: 220.4, x1: 226.4, z0: 4.0, z1: 13.0 },
  { x0: 220.4, x1: 226.4, z0: 23.0, z1: 28.0 },
  // B3x / CH_B2_B4(z 24.5–34.5)
  { x0: 389.2, x1: 395.2, z0: 16.0, z1: 24.5 },
  // C1e / CH_B5_C1(z 12–22)
  { x0: 517.2, x1: 520.8, z0: 8.0, z1: 12.0 },
  { x0: 517.2, x1: 520.8, z0: 22.0, z1: 24.0 },
  // C1x / CH_C1_C2(z 12–22)
  { x0: 552.4, x1: 556.8, z0: 8.0, z1: 12.0 },
  { x0: 552.4, x1: 556.8, z0: 22.0, z1: 24.0 },
  // C2x / CH_C2_C3(z 12–22)
  { x0: 627.6, x1: 631.6, z0: 9.0, z1: 12.0 },
  { x0: 627.6, x1: 631.6, z0: 22.0, z1: 28.0 },
] as const;

export interface RawSurface {
  zone: Zone;
  kind: ZoneKind;
  height: number;
  wet: boolean;
  platform: boolean;
}

function zoneContains(zn: Zone, x: number, z: number): boolean {
  if (zn.shape === 'circle') {
    const dx = x - (zn.cx as number);
    const dz = z - (zn.cz as number);
    return dx * dx + dz * dz <= (zn.r as number) * (zn.r as number);
  }
  if (zn.rot) {
    const dx = x - (zn.cx as number);
    const dz = z - (zn.cz as number);
    const a = (zn.rot * Math.PI) / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const lx = dx * c + dz * s;
    const lz = -dx * s + dz * c;
    return Math.abs(lx) <= (zn.w as number) / 2 + 1e-9 && Math.abs(lz) <= (zn.h as number) / 2 + 1e-9;
  }
  return x >= zn.x0 && x <= zn.x1 && z >= zn.z0 && z <= zn.z1;
}

export function zoneHeight(zn: Zone, x: number): number {
  if (zn.kind === 'high') return zn.height ?? 3;
  if (zn.ramp) return rampHeight(x);
  if (zn.kind === 'shallow') return POOL_FLOOR; // v1.4：踩到池底（−1.10），水面 −0.20
  return 0;
}

const SORTED_BASE = [...BASE_ZONES].sort((a, b) => b.priority - a.priority);
const SORTED_HIGH = [...HIGH_ZONES, ...([{ id: 'B4_ramp', kind: 'ramp', shape: 'rect', priority: 4, x0: RAMP.x0, x1: RAMP.x1, z0: RAMP.z0, z1: RAMP.z1, ramp: true } as Zone])].sort(
  (a, b) => b.priority - a.priority,
);

// ───────── 平台空间哈希（2m 网格，避免每帧遍历 330 个平台） ─────────
const HASH_CELL = 2.0;
const platHash = new Map<number, number[]>();
function hashKey(ix: number, iz: number): number {
  return (ix + 512) * 4096 + (iz + 512);
}
(function buildPlatHash() {
  for (let i = 0; i < PLATFORM_ZONES.length; i++) {
    const p = PLATFORM_ZONES[i];
    const ix0 = Math.floor(p.x0 / HASH_CELL);
    const ix1 = Math.floor(p.x1 / HASH_CELL);
    const iz0 = Math.floor(p.z0 / HASH_CELL);
    const iz1 = Math.floor(p.z1 / HASH_CELL);
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iz = iz0; iz <= iz1; iz++) {
        const k = hashKey(ix, iz);
        let arr = platHash.get(k);
        if (!arr) {
          arr = [];
          platHash.set(k, arr);
        }
        arr.push(i);
      }
    }
  }
})();

function platformAt(x: number, z: number): Zone | null {
  const arr = platHash.get(hashKey(Math.floor(x / HASH_CELL), Math.floor(z / HASH_CELL)));
  if (!arr) return null;
  for (let i = 0; i < arr.length; i++) {
    const p = PLATFORM_ZONES[arr[i]];
    if (zoneContains(p, x, z)) return p;
  }
  return null;
}

export function isWet(x: number, z: number): boolean {
  for (const r of WET_RECTS) {
    if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return true;
  }
  return false;
}

/**
 * 查静态区域（玩家用）：高台/坡道 → 落点平台 → 岸台/水/塔基。
 * 不考虑动态机关与闸门阻挡。
 */
export function rawLookup(x: number, z: number): RawSurface | null {
  for (let i = 0; i < SORTED_HIGH.length; i++) {
    const zn = SORTED_HIGH[i];
    if (!zoneContains(zn, x, z)) continue;
    const wet = zn.kind === 'dry' && !zn.ramp && isWet(x, z);
    return { zone: zn, kind: zn.kind, height: zoneHeight(zn, x), wet, platform: false };
  }
  const plat = platformAt(x, z);
  if (plat) return { zone: plat, kind: 'dry', height: 0, wet: false, platform: true };
  for (let i = 0; i < SORTED_BASE.length; i++) {
    const zn = SORTED_BASE[i];
    if (!zoneContains(zn, x, z)) continue;
    const wet = zn.kind === 'dry' && isWet(x, z);
    return { zone: zn, kind: zn.kind, height: zoneHeight(zn, x), wet, platform: false };
  }
  return null;
}

/** 不含落点平台的底面查询（怪物导航/速度/LOS 用：怪物在水里，平台对它只是视觉） */
export function rawLookupBase(x: number, z: number): RawSurface | null {
  for (let i = 0; i < SORTED_HIGH.length; i++) {
    const zn = SORTED_HIGH[i];
    if (!zoneContains(zn, x, z)) continue;
    const wet = zn.kind === 'dry' && !zn.ramp && isWet(x, z);
    return { zone: zn, kind: zn.kind, height: zoneHeight(zn, x), wet, platform: false };
  }
  for (let i = 0; i < SORTED_BASE.length; i++) {
    const zn = SORTED_BASE[i];
    if (!zoneContains(zn, x, z)) continue;
    const wet = zn.kind === 'dry' && isWet(x, z);
    return { zone: zn, kind: zn.kind, height: zoneHeight(zn, x), wet, platform: false };
  }
  return null;
}

export function isInside(x: number, z: number): boolean {
  return rawLookupBase(x, z) !== null;
}

/** 水平移动是否允许进入该点（高台/坡道依据脚部高度判定；闸门在 Sim 里单独处理） */
export function canStandAt(x: number, z: number, feetY: number, stepUp: number): RawSurface | null {
  const s = rawLookup(x, z);
  if (!s) return null;
  if (s.height - feetY > stepUp) return null;
  return s;
}

/** 视线：采样直线不得越出可行走区，也不得穿过 3m 高台体块 / 高坡段（忽略落点平台） */
export function hasLineOfSight(x1: number, z1: number, x2: number, z2: number): boolean {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(dist / 0.4));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const s = rawLookupBase(x1 + dx * t, z1 + dz * t);
    if (!s) return false;
    if (s.kind === 'high' || (s.kind === 'ramp' && s.height > 0.5)) return false;
  }
  return true;
}

// ───────── 检查点（0 起点 + CP1/CP2） ─────────
export const CHECKPOINTS = [
  { id: 0, x: 3.0, z: 14.0, name: '起点 · 更衣室', triggerR: 0 },
  // v1.5：A1→A2 开口宽水道后，CP1 移到 A1 东缘干地（原 21.2,14 已在 CH_start 水道内）
  { id: 1, x: 19.0, z: 14.0, name: '检查点 1 · 入口大厅', triggerR: 1.2 },
  // v1.5：CH_A5_B1 宽水道切过原 B1e 岸台，CP2 移到岸台南侧残余干地（紧贴水道南沿）
  { id: 2, x: 238.6, z: 23.4, name: '检查点 2 · 深水区入口', triggerR: 1.3 },
] as const;

// ───────── 钥匙候选（5 个点位抽 3：段一 ①②抽1；段二 ③④抽1；段三 ⑤ 固定） ─────────
export interface KeyDef {
  id: 1 | 2 | 3 | 4 | 5;
  segment: 1 | 2 | 3;
  x: number;
  z: number;
  /** 钥匙所在高度（③ 在 B3 塔顶 3m 高台） */
  y: number;
  label: string;
}
export const KEY_CANDIDATES: KeyDef[] = [
  { id: 1, segment: 1, x: 6.4, z: 8.4, y: 0, label: '更衣室储物柜' },
  { id: 2, segment: 1, x: 114.4, z: 8.8, y: 0, label: '浅水大厅钥匙台' },
  { id: 3, segment: 2, x: 374.61, z: 15.59, y: 3, label: '螺旋滑梯塔顶' },
  { id: 4, segment: 2, x: 506.4, z: 23.6, y: 0, label: '浮垫链终点岸台' },
  { id: 5, segment: 3, x: 544.4, z: 10.4, y: 0, label: '泵房水阀台' },
];

/** 每段可抽候选（segment 1 & 2 各 2 选 1，segment 3 固定 ⑤） */
export function chooseKeys(rand: () => number): KeyDef[] {
  const s1 = KEY_CANDIDATES.filter((k) => k.segment === 1);
  const s2 = KEY_CANDIDATES.filter((k) => k.segment === 2);
  const s3 = KEY_CANDIDATES.filter((k) => k.segment === 3);
  const k1 = s1[Math.floor(rand() * s1.length) % s1.length];
  const k2 = s2[Math.floor(rand() * s2.length) % s2.length];
  return [k1, k2, ...s3].sort((a, b) => a.id - b.id);
}

// ───────── 动态机关初始定义 ─────────
export interface SlabDef {
  id: string;
  /** 往返中心的 X 区间（最小 / 最大） */
  ax: number;
  bx: number;
  z: number;
  size: number;
  period: number; // 默认往返周期（秒）
  phase: number; // 0..1
}
export const SLABS: SlabDef[] = [
  { id: 'S1', ax: 72.0, bx: 85.2, z: 15.2, size: 2.828, period: 5.0, phase: 0 },
  { id: 'S2', ax: 136.8, bx: 149.6, z: 9.6, size: 2.828, period: 5.0, phase: 0 },
  { id: 'S3', ax: 136.8, bx: 149.6, z: 21.2, size: 2.828, period: 4.0, phase: 0 },
  { id: 'S4', ax: 194.8, bx: 201.6, z: 10.0, size: 2.828, period: 3.0, phase: 0 },
  { id: 'S5', ax: 194.8, bx: 201.6, z: 20.8, size: 2.828, period: 4.0, phase: 0 },
  { id: 'S6', ax: 270.0, bx: 283.2, z: 16.4, size: 2.828, period: 4.0, phase: 0 },
  { id: 'S7', ax: 311.2, bx: 322.0, z: 13.6, size: 2.828, period: 5.0, phase: 0 },
  { id: 'S8', ax: 311.2, bx: 322.0, z: 26.4, size: 2.828, period: 3.0, phase: 0 },
  { id: 'S9', ax: 340.4, bx: 348.8, z: 15.2, size: 2.828, period: 4.0, phase: 0 },
  { id: 'S10', ax: 340.4, bx: 348.8, z: 23.2, size: 2.828, period: 3.0, phase: 0 },
  { id: 'S11', ax: 524.4, bx: 534.0, z: 14.8, size: 2.828, period: 4.0, phase: 0 },
  { id: 'S12', ax: 644.4, bx: 653.2, z: 10.8, size: 2.828, period: 3.0, phase: 0 },
];

export interface TileDef {
  id: string;
  x: number;
  z: number;
  size: number;
}
export const COLLAPSE_TILES: TileDef[] = [
  { id: 'T1', x: 33.6, z: 9.6, size: 2.546 },
  { id: 'T2', x: 32.8, z: 18.0, size: 2.546 },
  { id: 'T3', x: 43.6, z: 11.2, size: 2.546 },
  { id: 'T4', x: 44.8, z: 18.4, size: 2.546 },
  { id: 'T5', x: 95.2, z: 10.4, size: 2.546 },
  { id: 'T6', x: 101.6, z: 13.2, size: 2.546 },
  { id: 'T7', x: 154.8, z: 8.8, size: 2.546 },
  { id: 'T8', x: 156.8, z: 15.2, size: 2.546 },
  { id: 'T9', x: 154.4, z: 22.8, size: 2.546 },
  { id: 'T10', x: 167.2, z: 13.6, size: 2.546 },
  { id: 'T11', x: 169.6, z: 21.6, size: 2.546 },
  { id: 'T12', x: 172.4, z: 8.4, size: 2.546 },
  { id: 'T13', x: 138.8, z: 25.6, size: 2.546 },
  { id: 'T14', x: 157.6, z: 26.8, size: 2.546 },
  { id: 'T15', x: 206.0, z: 10.4, size: 2.546 },
  { id: 'T16', x: 206.8, z: 20.4, size: 2.546 },
];

export interface PadDef {
  id: string;
  x: number;
  z: number;
  size: number;
}
/** 下沉浮垫：B1 P1–P3 + B5 P4–P9 */
export const SINK_PADS: PadDef[] = [
  { id: 'P1', x: 246.4, z: 12.8, size: 2.828 },
  { id: 'P2', x: 252.8, z: 19.6, size: 2.828 },
  { id: 'P3', x: 259.6, z: 12.4, size: 2.828 },
  { id: 'P4', x: 460.4, z: 12.8, size: 2.828 },
  { id: 'P5', x: 461.2, z: 23.6, size: 2.828 },
  { id: 'P6', x: 474.0, z: 19.2, size: 2.828 },
  { id: 'P7', x: 482.0, z: 19.6, size: 2.828 },
  { id: 'P8', x: 490.8, z: 23.6, size: 2.828 },
  { id: 'P9', x: 499.6, z: 20.4, size: 2.828 },
];

export interface BounceDef {
  id: string;
  x: number;
  z: number;
  size: number;
  /** 弹上 3m 高台后的落点 */
  landX: number;
  landZ: number;
}
/** 弹跳板 ×6：BP1→B3 塔顶；BP2/BP3→B4 高台；BP4–BP6→C2 泵架 */
export const BOUNCE_PADS: BounceDef[] = [
  { id: 'BP1', x: 368.0, z: 22.0, size: 2.546, landX: 372.0, landZ: 18.0 }, // v1.3 偏差：落点对齐 SL1 起滑点 (372.07,17.96) 0.1m 内，落地自动接滑梯
  { id: 'BP2', x: 408.0, z: 24.8, size: 2.546, landX: 422.0, landZ: 17.2 },
  { id: 'BP3', x: 411.2, z: 14.8, size: 2.546, landX: 424.4, landZ: 15.2 },
  { id: 'BP4', x: 570.4, z: 14.0, size: 2.546, landX: 586.0, landZ: 15.6 },
  { id: 'BP5', x: 573.2, z: 24.4, size: 2.546, landX: 588.8, landZ: 16.4 },
  { id: 'BP6', x: 576.8, z: 9.2, size: 2.546, landX: 591.2, landZ: 14.8 },
];

// ───────── 水滑梯 ×2（自动滑行） ─────────
export interface SlidePoint {
  x: number;
  z: number;
}

export interface SlideDef {
  id: 'SL1' | 'SL2';
  kind: 'spiral' | 'bezier';
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  triggerRadius: number;
  duration: number;
  /** 触发要求所在高台 zone id */
  triggerZone: string;
  // spiral
  cx?: number;
  cz?: number;
  theta0?: number;
  turns?: number;
  r0?: number;
  r1?: number;
  spiralFrac?: number;
  // bezier
  bx1?: number;
  bz1?: number;
}

export const SLIDES: SlideDef[] = [
  {
    id: 'SL1',
    kind: 'spiral',
    cx: 373.2,
    cz: 17.0,
    theta0: (140 * Math.PI) / 180,
    turns: 1.75,
    r0: 1.485,
    r1: 5.94,
    spiralFrac: 0.85,
    startX: 373.2 + 1.485 * Math.cos((140 * Math.PI) / 180),
    startZ: 17.0 + 1.485 * Math.sin((140 * Math.PI) / 180),
    endX: 382.0,
    endZ: 22.8,
    triggerRadius: 0.62,
    duration: 7.0,
    triggerZone: 'B3_TOP',
  },
  {
    id: 'SL2',
    kind: 'bezier',
    bx1: 606.0,
    bz1: 20.8,
    startX: 591.63,
    startZ: 15.66,
    endX: 618.8,
    endZ: 22.4,
    triggerRadius: 0.62,
    duration: 6.0,
    triggerZone: 'C2_G',
  },
];

/** t∈[0,1] 第 idx 条滑梯的中心线 */
export function slidePointAt(idx: number, t: number): SlidePoint {
  const sl = SLIDES[idx];
  const c = Math.max(0, Math.min(1, t));
  if (sl.kind === 'spiral') {
    const cx = sl.cx as number;
    const cz = sl.cz as number;
    const theta0 = sl.theta0 as number;
    const turns = sl.turns as number;
    const r0 = sl.r0 as number;
    const r1 = sl.r1 as number;
    const sp = sl.spiralFrac as number;
    const lastTheta = theta0 + turns * Math.PI * 2;
    const spiralEndX = cx + r1 * Math.cos(lastTheta);
    const spiralEndZ = cz + r1 * Math.sin(lastTheta);
    if (c <= sp) {
      const u = c / sp;
      const theta = theta0 + turns * Math.PI * 2 * u;
      const r = r0 + (r1 - r0) * u;
      return { x: cx + r * Math.cos(theta), z: cz + r * Math.sin(theta) };
    }
    const u = (c - sp) / (1 - sp);
    return {
      x: spiralEndX + (sl.endX - spiralEndX) * u,
      z: spiralEndZ + (sl.endZ - spiralEndZ) * u,
    };
  }
  // 二次贝塞尔
  const u = 1 - c;
  return {
    x: u * u * sl.startX + 2 * u * c * (sl.bx1 as number) + c * c * sl.endX,
    z: u * u * sl.startZ + 2 * u * c * (sl.bz1 as number) + c * c * sl.endZ,
  };
}

/** 兼容旧调用：默认第 0 条（SL1） */
export function slidePoint(t: number): SlidePoint {
  return slidePointAt(0, t);
}

// ───────── 闸门（C3） ─────────
export const GATE = {
  console: { x: 666.4, z: 16.0 },
  lineX: 674.0,
  doorZ0: 13.2,
  doorZ1: 19.6,
  exitX: 675.6,
  interact: { x0: 664.4, x1: 673.6, z0: 13.2, z1: 19.6 },
  noisePos: { x: 668.4, z: 16.4 },
  hintPos: { x: 667.2, z: 16.0 },
  wallZMin: 4.0,
  wallZMax: 28.0,
} as const;

// ───────── 怪物巡逻驻点（0:10 入场；P0→P1→P2→P1 环线） ─────────
// v1.5（Q31-A）：出生点改到地图起点旁水域 —— A2 池西端（CH_start 水道口以东），0:10 从起点旁水里入场
export const MONSTER_SPAWN = { x: 33.0, z: 14.0 } as const;
export const PATROL_POSTS = [
  { x: 241.6, z: 29.2 }, // B1 深水泳道 · 涵洞口
  { x: 330.0, z: 22.8 }, // B2 移动石板池 · 水面
  { x: 597.2, z: 27.2 }, // C2 泵心大厅 · 深水池
] as const;
export const PATROL_SEQ = [0, 1, 2, 1] as const;
export const PATROL_DWELL = 2.0;

// ───────── 场景装饰锚点（供 view 使用） ─────────
export const DECOR = {
  A1_lockerTop: { x0: 2.4, x1: 15.6, z0: 4.36, z1: 5.6 },
  A1_lockerBottom: { x0: 2.4, x1: 15.6, z0: 26.4, z1: 27.64 },
  A1_bench: { x0: 8.4, x1: 17.2, z0: 17.8, z1: 19.4 },
  A3_pillars: [
    { x: 82.4, z: 6.0 },
    { x: 102.0, z: 6.0 },
  ],
  A5_turnstiles: [
    { x: 224.0, z: 10.4 },
    { x: 224.0, z: 15.0 },
    { x: 224.0, z: 19.6 },
  ],
  C2_machines: [
    { x: 584.0, z: 25.2, r: 1.2, h: 2.2 },
    { x: 600.8, z: 28.4, r: 1.0, h: 2.0 },
  ],
  gateFrameZ: { zpostTop: 4.0, zDoor0: 13.2, zDoor1: 19.6, zpostBot: 28.0 },
} as const;

export { PLATFORMS, type PlatformDef };
