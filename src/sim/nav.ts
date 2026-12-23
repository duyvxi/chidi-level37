/**
 * 怪物导航：0.5m 栅格 + A* + 拉直。
 * v1.5：怪物只能在水网格（泳池 + 11 条宽水道）内移动，干地岸台 / 高台 / 塔基 / 平台均不可通行；
 * 另排除闸门线以东（怪物不能穿闸门）。
 */
import { rawLookupBase, hasLineOfSight } from './world';

export const NAV = {
  CELL: 0.5,
  MIN_X: -2,
  MAX_X: 682,
  MIN_Z: -8,
  MAX_Z: 42,
  GATE_BLOCK_X: 673.6, // 闸门线 674.0 西侧 0.4m（v1.3 · 680m）
} as const;

const COLS = Math.ceil((NAV.MAX_X - NAV.MIN_X) / NAV.CELL);
const ROWS = Math.ceil((NAV.MAX_Z - NAV.MIN_Z) / NAV.CELL);

/** 怪物可在该点行走/停留（v1.5：仅水域 shallow；干地/高台/塔基/平台不可走；不能跨闸门） */
export function monsterPassable(x: number, z: number): boolean {
  if (x >= NAV.GATE_BLOCK_X) return false;
  const s = rawLookupBase(x, z);
  if (!s) return false;
  return s.kind === 'shallow';
}

function cellToWorld(ix: number, iz: number): { x: number; z: number } {
  return { x: NAV.MIN_X + (ix + 0.5) * NAV.CELL, z: NAV.MIN_Z + (iz + 0.5) * NAV.CELL };
}

function worldToCell(x: number, z: number): { ix: number; iz: number } {
  return {
    ix: Math.max(0, Math.min(COLS - 1, Math.floor((x - NAV.MIN_X) / NAV.CELL))),
    iz: Math.max(0, Math.min(ROWS - 1, Math.floor((z - NAV.MIN_Z) / NAV.CELL))),
  };
}

const passableCells = new Uint8Array(COLS * ROWS);
(function build() {
  for (let iz = 0; iz < ROWS; iz++) {
    for (let ix = 0; ix < COLS; ix++) {
      const c = cellToWorld(ix, iz);
      passableCells[iz * COLS + ix] = monsterPassable(c.x, c.z) ? 1 : 0;
    }
  }
})();

export function segmentClear(x1: number, z1: number, x2: number, z2: number): boolean {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(dist / 0.25));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (!monsterPassable(x1 + dx * t, z1 + dz * t)) return false;
  }
  return true;
}

/** 距离最近的可走格中心；找不到返回 null */
export function snapPassable(x: number, z: number, maxRadiusM = 3): { x: number; z: number } | null {
  const { ix, iz } = worldToCell(x, z);
  if (passableCells[iz * COLS + ix]) return { x, z };
  const maxR = Math.ceil(maxRadiusM / NAV.CELL);
  let best: { x: number; z: number } | null = null;
  let bestD = Infinity;
  for (let r = 1; r <= maxR; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const nx = ix + dx;
        const nz = iz + dz;
        if (nx < 0 || nz < 0 || nx >= COLS || nz >= ROWS) continue;
        if (!passableCells[nz * COLS + nx]) continue;
        const c = cellToWorld(nx, nz);
        const d = (c.x - x) * (c.x - x) + (c.z - z) * (c.z - z);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
    }
    if (best) break;
  }
  return best;
}

class MinHeap {
  private idx: number[] = [];
  private f: number[] = [];
  push(i: number, fv: number) {
    this.idx.push(i);
    this.f.push(fv);
    let c = this.idx.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (this.f[p] <= this.f[c]) break;
      this.swap(p, c);
      c = p;
    }
  }
  pop(): number {
    const top = this.idx[0];
    const lastI = this.idx.pop() as number;
    const lastF = this.f.pop() as number;
    if (this.idx.length > 0) {
      this.idx[0] = lastI;
      this.f[0] = lastF;
      let c = 0;
      for (;;) {
        const l = c * 2 + 1;
        const r = l + 1;
        let s = c;
        if (l < this.idx.length && this.f[l] < this.f[s]) s = l;
        if (r < this.idx.length && this.f[r] < this.f[s]) s = r;
        if (s === c) break;
        this.swap(s, c);
        c = s;
      }
    }
    return top;
  }
  get size() {
    return this.idx.length;
  }
  private swap(a: number, b: number) {
    const ti = this.idx[a];
    this.idx[a] = this.idx[b];
    this.idx[b] = ti;
    const tf = this.f[a];
    this.f[a] = this.f[b];
    this.f[b] = tf;
  }
}

const gBuf = new Float32Array(COLS * ROWS);
const cameBuf = new Int32Array(COLS * ROWS);
const stateBuf = new Uint8Array(COLS * ROWS); // 0 new 1 open 2 closed
let searchStamp = 0;
const stampBuf = new Uint32Array(COLS * ROWS);

/** A* 寻路；返回平滑后的世界坐标路点（不含起点，末点尽量贴近目标） */
export function findPath(x0: number, z0: number, tx: number, tz: number): { x: number; z: number }[] {
  const goalSnap = snapPassable(tx, tz, 3.5);
  const startSnap = snapPassable(x0, z0, 3.5);
  if (!goalSnap || !startSnap) return [];
  const s = worldToCell(startSnap.x, startSnap.z);
  const g = worldToCell(goalSnap.x, goalSnap.z);
  const sIdx = s.iz * COLS + s.ix;
  const gIdx = g.iz * COLS + g.ix;
  if (sIdx === gIdx) {
    const end = monsterPassable(tx, tz) ? { x: tx, z: tz } : goalSnap;
    return [end];
  }
  searchStamp++;
  const stamp = searchStamp;
  const heap = new MinHeap();
  stampBuf[sIdx] = stamp;
  stateBuf[sIdx] = 0;
  gBuf[sIdx] = 0;
  cameBuf[sIdx] = -1;
  stateBuf[sIdx] = 1;
  heap.push(sIdx, 0);
  const h = (i: number) => {
    const ix = i % COLS;
    const iz = (i / COLS) | 0;
    return Math.abs(ix - g.ix) + Math.abs(iz - g.iz);
  };
  let found = false;
  while (heap.size > 0) {
    const cur = heap.pop();
    if (stateBuf[cur] === 2 && stampBuf[cur] === stamp) continue;
    stateBuf[cur] = 2;
    if (cur === gIdx) {
      found = true;
      break;
    }
    const cx = cur % COLS;
    const cz = (cur / COLS) | 0;
    const neigh = [
      [cx + 1, cz],
      [cx - 1, cz],
      [cx, cz + 1],
      [cx, cz - 1],
    ];
    for (const [nx, nz] of neigh) {
      if (nx < 0 || nz < 0 || nx >= COLS || nz >= ROWS) continue;
      const ni = nz * COLS + nx;
      if (!passableCells[ni]) continue;
      if (stampBuf[ni] !== stamp) {
        stampBuf[ni] = stamp;
        stateBuf[ni] = 0;
        gBuf[ni] = Infinity;
        cameBuf[ni] = -1;
      }
      if (stateBuf[ni] === 2) continue;
      const ng = gBuf[cur] + 1;
      if (ng < gBuf[ni]) {
        gBuf[ni] = ng;
        cameBuf[ni] = cur;
        stateBuf[ni] = 1;
        heap.push(ni, ng + h(ni));
      }
    }
  }
  if (!found) return [];
  const cells: number[] = [];
  for (let c = gIdx; c !== -1; c = cameBuf[c]) {
    cells.push(c);
    if (c === sIdx) break;
  }
  cells.reverse();
  const pts: { x: number; z: number }[] = cells.map((c) => cellToWorld(c % COLS, (c / COLS) | 0));
  // 目标可走则把末点换成精确目标
  if (monsterPassable(tx, tz)) pts[pts.length - 1] = { x: tx, z: tz };
  // 从真实起点开始拉直
  const raw = [{ x: x0, z: z0 }, ...pts];
  const smooth: { x: number; z: number }[] = [];
  let anchor = raw[0];
  let i = 1;
  const LOOKAHEAD = 28; // 最多向前看 14m，避免 O(n²) 线段检测
  while (i < raw.length) {
    let far = i;
    // 贪心：在有限前瞻内尽量远跳
    for (let j = Math.min(raw.length - 1, i + LOOKAHEAD); j > i; j--) {
      if (segmentClear(anchor.x, anchor.z, raw[j].x, raw[j].z)) {
        far = j;
        break;
      }
    }
    smooth.push(raw[far]);
    anchor = raw[far];
    i = far + 1;
  }
  return smooth;
}

/** 调试/测试用：网格尺寸与可走点数 */
export function navStats() {
  let passable = 0;
  for (let i = 0; i < passableCells.length; i++) passable += passableCells[i];
  return { cols: COLS, rows: ROWS, cells: COLS * ROWS, passable, cell: NAV.CELL };
}

export { hasLineOfSight };
