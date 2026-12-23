/**
 * 《池底》v0.1 单机垂直切片 — 纯逻辑模拟内核（不依赖 Three.js / DOM）
 * 渲染层只读取这里的状态与事件；所有规则判定、计时、AI 都在这里完成。
 */
import {
  ROUND,
  SURV,
  MONSTER,
  OBJECTS,
  type InputState,
  type SimEvent,
  type SimEventType,
} from './config';
import {
  ZONES,
  CHECKPOINTS,
  GATE,
  SLABS,
  type SlabDef,
  type TileDef,
  COLLAPSE_TILES,
  type PadDef,
  SINK_PADS,
  type BounceDef,
  BOUNCE_PADS,
  KEY_CANDIDATES,
  type KeyDef,
  chooseKeys,
  rawLookup,
  rawLookupBase,
  hasLineOfSight,
  SLIDES,
  slidePointAt,
  MONSTER_SPAWN,
  PATROL_POSTS,
  PATROL_SEQ,
  PATROL_DWELL,
  WATER_LEVEL,
  POOL_FLOOR,
  type RawSurface,
} from './world';
import { findPath, monsterPassable } from './nav';

// ───────────────────────── 小工具 ─────────────────────────
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
function normAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
function approach(cur: number, target: number, maxDelta: number): number {
  const d = target - cur;
  if (Math.abs(d) <= maxDelta) return target;
  return cur + Math.sign(d) * maxDelta;
}
function inRect(x: number, z: number, r: { x0: number; x1: number; z0: number; z1: number }): boolean {
  return x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
}

// ───────────────────────── 类型 ─────────────────────────
export type SimStatus = 'playing' | 'escaped' | 'timeout';
export type SurfaceType = 'dry' | 'shallow'; // v1.4：统一水域，'shallow' 即水中（真实高度）
export type PlayerMode = 'normal' | 'slide' | 'bounce' | 'caught';
export type OnKind = 'none' | 'slab' | 'pad' | 'tile' | 'bounce';

export interface SupportInfo {
  type: SurfaceType;
  height: number;
  wet: boolean;
  onKind: OnKind;
  onId: string | null;
}

export interface SlabState {
  id: string;
  ax: number;
  bx: number;
  z: number;
  size: number;
  period: number;
  phase: number;
  x: number;
  vx: number;
  state: 'normal' | 'sunk';
  overloadT: number; // 超载累计（>3 人）
  sunkT: number;
}

export interface PadState {
  id: string;
  x: number;
  z: number;
  size: number;
  state: 'active' | 'sunk';
  remaining: number; // 剩余可站立时间
  sunkT: number;
}

export interface TileState {
  id: string;
  x: number;
  z: number;
  size: number;
  state: 'solid' | 'triggered' | 'gone';
  timer: number;
}

export interface DecoyProjectile {
  sx: number;
  sz: number;
  tx: number;
  tz: number;
  t: number;
  dur: number;
}

export interface PlayerState {
  x: number;
  z: number;
  y: number; // 脚部高度（干面 0 / 高台 3 / 坡道 / 池底 −1.1）
  vx: number;
  vz: number;
  vy: number;
  grounded: boolean;
  mode: PlayerMode;

  stamina: number;
  exhausted: boolean;
  sprinting: boolean;
  regenTimer: number;

  decoys: number;
  checkpoint: number;
  keyCount: number;
  caughtCount: number;
  distance: number;

  slideT: number;
  slideIdx: number;
  bounceT: number;
  bounceFromX: number;
  bounceFromZ: number;
  bounceLandX: number;
  bounceLandZ: number;
  caughtTimer: number;

  surface: SurfaceType;
  wet: boolean;
  spawnSeq: number;
}

export type MonsterStateName =
  | 'hidden'
  | 'patrol'
  | 'investigate'
  | 'chase'
  | 'windup'
  | 'dash'
  | 'recover';

export interface MonsterState {
  x: number;
  z: number;
  yaw: number;
  state: MonsterStateName;
  isMoving: boolean;
  patrolSeqIdx: number;
  dwellT: number;
  invX: number;
  invZ: number;
  lookTime: number;
  lookLeft: number;
  lastKnownX: number;
  lastKnownZ: number;
  lostT: number;
  windupT: number;
  dashT: number;
  dashDirX: number;
  dashDirZ: number;
  recoverT: number;
  cooldown: number;
  path: { x: number; z: number }[];
  pathI: number;
  pathTX: number;
  pathTZ: number;
  repathT: number;
  moveNoiseT: number;
  /** 主动技能「声呐」：剩余冷却（秒） */
  sonarCd: number;
  /** 声呐命中后「精确轮廓」剩余显示时间（秒），期间无视视线持续锁定逃生者 */
  revealT: number;
  /** v1.5 普攻冷却（唯一造成伤害的攻击） */
  meleeCd: number;
}

export interface GateState {
  progress: number;
  opened: boolean;
  holding: boolean;
  noiseT: number;
}

export interface KeySlot {
  def: KeyDef;
  picked: boolean;
}

export interface SimOptions {
  seed?: number;
  /** 测试/调试：直接指定 3 把钥匙候选 id（段一 1/2，段二 3/4，段三 5） */
  keyIds?: [number, number, number];
  /** 测试/调试：12 块石板周期（按 SLABS 顺序） */
  slabPeriods?: number[];
  /** 测试/调试：12 块石板相位 0..1 */
  slabPhases?: number[];
}

// ───────────────────────── Simulation ─────────────────────────
export class Simulation {
  status: SimStatus = 'playing';
  elapsed = 0;
  timeLeft: number = ROUND.DURATION;

  player: PlayerState;
  monster: MonsterState;
  gate: GateState = { progress: 0, opened: false, holding: false, noiseT: 0 };

  slabs: SlabState[] = [];
  pads: PadState[] = [];
  tiles: TileState[] = [];
  bouncePads: BounceDef[] = BOUNCE_PADS.map((b) => ({ ...b }));
  decoyProjectiles: DecoyProjectile[] = [];
  chosenKeys: KeySlot[] = [];
  events: SimEvent[] = [];

  /** 当前脚下支撑（上一帧结算） */
  support: SupportInfo | null = null;

  private rng: () => number;
  private noiseKey: 'none' | 'shallow' | 'run' | 'walk' = 'none';
  private noiseTimer = 0;
  private gateHintT = 0;
  private awakeAnnounced = false;

  constructor(opts: SimOptions = {}) {
    const seed = opts.seed ?? (Date.now() & 0xffffffff);
    this.rng = mulberry32(seed);
    this.player = this.makePlayer();
    this.monster = this.makeMonster();

    // 钥匙 5 选 3：段一 ①②抽1、段二 ③④抽1、段三固定⑤
    let chosen: KeyDef[];
    if (opts.keyIds) {
      chosen = opts.keyIds
        .map((id) => KEY_CANDIDATES.find((k) => k.id === id))
        .filter((k): k is KeyDef => !!k)
        .sort((a, b) => a.id - b.id);
    } else {
      chosen = chooseKeys(this.rng);
    }
    this.chosenKeys = chosen.map((def) => ({ def, picked: false }));

    // 移动石板：3 套节拍（慢5/中4/快3）随机分配
    const periods: number[] = opts.slabPeriods
      ? [...opts.slabPeriods]
      : (() => {
          const arr = SLABS.map((d) => d.period);
          for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(this.rng() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
          }
          return arr;
        })();
    this.slabs = SLABS.map((d, i) => {
      const phase = opts.slabPhases ? opts.slabPhases[i] : this.rng();
      const x = this.slabXAt(0, d, periods[i], phase);
      return {
        id: d.id,
        ax: d.ax,
        bx: d.bx,
        z: d.z,
        size: d.size,
        period: periods[i],
        phase,
        x,
        vx: 0,
        state: 'normal',
        overloadT: 0,
        sunkT: 0,
      } satisfies SlabState;
    });

    this.pads = SINK_PADS.map((d) => ({
      id: d.id,
      x: d.x,
      z: d.z,
      size: d.size,
      state: 'active',
      remaining: OBJECTS.PAD_SINK_TIME[1],
      sunkT: 0,
    }));
    this.tiles = COLLAPSE_TILES.map((d) => ({
      id: d.id,
      x: d.x,
      z: d.z,
      size: d.size,
      state: 'solid',
      timer: 0,
    }));
    this.support = this.lookupSurface(this.player.x, this.player.z, this.player.y);
    this.syncSurfaceFields();
  }

  private makePlayer(): PlayerState {
    const cp = CHECKPOINTS[0];
    return {
      x: cp.x,
      z: cp.z,
      y: 0,
      vx: 0,
      vz: 0,
      vy: 0,
      grounded: true,
      mode: 'normal',
      stamina: SURV.STAMINA_MAX,
      exhausted: false,
      sprinting: false,
      regenTimer: 0,
      decoys: SURV.DECOY_MAX,
      checkpoint: 0,
      keyCount: 0,
      caughtCount: 0,
      distance: 0,
      slideT: 0,
      slideIdx: 0,
      bounceT: 0,
      bounceFromX: 0,
      bounceFromZ: 0,
      bounceLandX: 0,
      bounceLandZ: 0,
      caughtTimer: 0,
      surface: 'dry',
      wet: false,
      spawnSeq: 0,
    };
  }

  private makeMonster(): MonsterState {
    return {
      x: MONSTER_SPAWN.x,
      z: MONSTER_SPAWN.z,
      yaw: 0,
      state: 'hidden',
      isMoving: false,
      patrolSeqIdx: 0,
      dwellT: 0,
      invX: 0,
      invZ: 0,
      lookTime: 0,
      lookLeft: 0,
      lastKnownX: MONSTER_SPAWN.x,
      lastKnownZ: MONSTER_SPAWN.z,
      lostT: 0,
      windupT: 0,
      dashT: 0,
      dashDirX: 0,
      dashDirZ: 0,
      recoverT: 0,
      cooldown: 0,
      path: [],
      pathI: 0,
      pathTX: NaN,
      pathTZ: NaN,
      repathT: 0,
      moveNoiseT: 0,
      sonarCd: 0,
      revealT: 0,
      meleeCd: 0,
    };
  }

  // ───────── 查询辅助 ─────────
  private slabXAt(t: number, d: { ax: number; bx: number }, period: number, phase: number): number {
    const u = (t / period + phase) % 1;
    const s = 0.5 - 0.5 * Math.cos(Math.PI * 2 * u);
    return d.ax + (d.bx - d.ax) * s;
  }
  private slabVxAt(t: number, d: { ax: number; bx: number }, period: number, phase: number): number {
    const u = (t / period + phase) % 1;
    return ((d.bx - d.ax) * Math.PI / period) * Math.sin(Math.PI * 2 * u);
  }

  /**
   * 动态表面优先，其次静态区域。
   * v1.4 真实高度：传入 feetY 时只返回「脚够得着站立」的支撑面
   * （面高 − 脚高 ≤ STEP_UP）；踩池底（−1.10）时不会被浮在 0 的机关/平台/荷叶面吸上去。
   * 不传 feetY 时返回该点最高的可站面（调试放置 / 诱饵落点使用）。
   */
  lookupSurface(x: number, z: number, feetY?: number): SupportInfo | null {
    const reachable = (h: number) => feetY === undefined || h - feetY <= SURV.STEP_UP + 1e-9;
    if (reachable(0)) {
      for (const b of this.bouncePads) {
        if (Math.abs(x - b.x) <= b.size / 2 && Math.abs(z - b.z) <= b.size / 2) {
          return { type: 'dry', height: 0, wet: false, onKind: 'bounce', onId: b.id };
        }
      }
      for (const s of this.slabs) {
        if (s.state !== 'normal') continue;
        if (Math.abs(x - s.x) <= s.size / 2 && Math.abs(z - s.z) <= s.size / 2) {
          return { type: 'dry', height: 0, wet: false, onKind: 'slab', onId: s.id };
        }
      }
      for (const p of this.pads) {
        if (p.state !== 'active') continue;
        if (Math.abs(x - p.x) <= p.size / 2 && Math.abs(z - p.z) <= p.size / 2) {
          return { type: 'dry', height: 0, wet: false, onKind: 'pad', onId: p.id };
        }
      }
      for (const t of this.tiles) {
        if (t.state === 'gone') continue;
        if (Math.abs(x - t.x) <= t.size / 2 && Math.abs(z - t.z) <= t.size / 2) {
          return { type: 'dry', height: 0, wet: false, onKind: 'tile', onId: t.id };
        }
      }
    }
    const raw = rawLookup(x, z);
    if (!raw) return null;
    if (!reachable(raw.height)) return null;
    const type: SurfaceType = raw.kind === 'shallow' ? 'shallow' : 'dry';
    return { type, height: raw.height, wet: raw.wet, onKind: 'none', onId: null };
  }

  private syncSurfaceFields(): void {
    const p = this.player;
    const s = this.support;
    if (!s) return;
    p.surface = s.type;
    p.wet = s.wet;
  }

  private emitEvent(ev: SimEvent): void {
    this.events.push(ev);
  }
  private toast(text: string): void {
    this.events.push({ type: 'toast', text });
  }

  drainEvents(): SimEvent[] {
    return this.events.splice(0, this.events.length);
  }

  /** 主循环唯一入口：dt 建议 ≤0.05（超出会被截断） */
  update(dtRaw: number, input: InputState): void {
    if (this.status !== 'playing') return;
    const dt = clamp(dtRaw, 0, 0.05);
    if (dt <= 0) return;

    this.elapsed += dt;
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.finishTimeout();
      return;
    }

    this.updateSlabs(dt);
    this.updatePadsAndTiles(dt);
    this.updatePlayer(dt, input);
    this.updateDecoys(dt);
    if (this.status !== 'playing') return;
    this.updateMonster(dt);

    // 兜底同步：保证 HUD/视图拿到的脚下面信息总是最新
    if (this.player.mode === 'normal' && this.player.grounded) {
      const s = this.lookupSurface(this.player.x, this.player.z, this.player.y);
      if (s) {
        this.support = s;
        this.syncSurfaceFields();
      }
    }
  }

  // ───────── 机关：移动石板 ─────────
  private updateSlabs(dt: number): void {
    const p = this.player;
    for (const s of this.slabs) {
      const prevX = s.x;
      if (s.state === 'sunk') {
        s.x = this.slabXAt(this.elapsed, s, s.period, s.phase);
        s.vx = 0;
        s.sunkT -= dt;
        if (s.sunkT <= 0) {
          s.state = 'normal';
          s.overloadT = 0;
        }
        continue;
      }
      const nx = this.slabXAt(this.elapsed, s, s.period, s.phase);
      s.vx = (nx - prevX) / dt;
      s.x = nx;
      // 载人：上一帧站在该板上（单机 1 人；≥4 人超载只在未来联机出现，逻辑保留）
      if (p.grounded && p.mode === 'normal' && this.support?.onKind === 'slab' && this.support.onId === s.id) {
        p.x += nx - prevX;
      }
      const riders = this.support?.onKind === 'slab' && this.support.onId === s.id ? 1 : 0;
      if (riders > OBJECTS.SLAB_MAX_RIDERS) {
        s.overloadT += dt;
        if (s.overloadT >= OBJECTS.SLAB_OVERLOAD_DELAY) {
          s.state = 'sunk';
          s.sunkT = OBJECTS.SLAB_OVERLOAD_SINK;
          s.overloadT = 0;
          if (riders > 0) this.emitNoise('splash', s.x, s.z, SURV.RIPPLE_SPLASH, 'splash', 'splash');
        }
      } else {
        s.overloadT = 0;
      }
    }
  }

  // ───────── 机关：下沉浮垫 / 塌陷方砖 ─────────
  private updatePadsAndTiles(dt: number): void {
    const p = this.player;
    for (const pad of this.pads) {
      if (pad.state === 'active') {
        const n = this.support?.onKind === 'pad' && this.support.onId === pad.id ? 1 : 0;
        if (n > 0) {
          const tt = OBJECTS.PAD_SINK_TIME[clamp(n, 1, OBJECTS.PAD_MAX_RIDERS)];
          pad.remaining -= dt * (OBJECTS.PAD_SINK_TIME[1] / tt);
          if (pad.remaining <= 0) {
            pad.remaining = 0;
            pad.state = 'sunk';
            pad.sunkT = OBJECTS.PAD_RESET;
            if (n > 0) {
              this.emitNoise('splash', p.x, p.z, SURV.RIPPLE_SPLASH, 'pad', 'splash');
              this.emitEvent({ type: 'padSink', x: pad.x, z: pad.z });
            }
          }
        } else {
          pad.remaining = Math.min(OBJECTS.PAD_SINK_TIME[1], pad.remaining + dt * 1.0);
        }
      } else {
        pad.sunkT -= dt;
        if (pad.sunkT <= 0) {
          pad.state = 'active';
          pad.remaining = OBJECTS.PAD_SINK_TIME[1];
        }
      }
    }

    for (const t of this.tiles) {
      if (t.state === 'solid') {
        if (this.support?.onKind === 'tile' && this.support.onId === t.id) {
          t.state = 'triggered';
          t.timer = OBJECTS.TILE_TRIGGER_DELAY;
        }
      } else if (t.state === 'triggered') {
        t.timer -= dt;
        if (t.timer <= 0) {
          t.state = 'gone';
          t.timer = OBJECTS.TILE_RESET;
          if (this.support?.onKind === 'tile' && this.support.onId === t.id) {
            this.emitNoise('ripple', p.x, p.z, SURV.RIPPLE_FALL_TILE, 'collapse', 'shallow');
            this.emitEvent({ type: 'tileFall', x: t.x, z: t.z });
          }
        }
      } else {
        t.timer -= dt;
        if (t.timer <= 0) {
          t.state = 'solid';
          t.timer = 0;
        }
      }
    }
  }

  // ───────── 玩家 ─────────
  private updatePlayer(dt: number, input: InputState): void {
    const p = this.player;
    if (p.mode === 'caught') {
      p.caughtTimer -= dt;
      if (p.caughtTimer <= 0) this.respawnAtCheckpoint();
      return;
    }
    if (p.mode === 'slide') {
      p.slideT += dt;
      const slDef = SLIDES[p.slideIdx] ?? SLIDES[0];
      const t = p.slideT / slDef.duration;
      if (t >= 1) {
        const end = slidePointAt(p.slideIdx, 1);
        p.x = end.x;
        p.z = end.z;
        // v1.4：两条滑梯终点都在水里 → 冲入水面后踩水阻沉到池底（落水水花 14m）
        p.y = WATER_LEVEL;
        p.vx = p.vz = p.vy = 0;
        p.grounded = false;
        p.mode = 'normal';
        this.support = this.lookupSurface(p.x, p.z, p.y);
        this.syncSurfaceFields();
        this.emitNoise('splash', p.x, p.z, SURV.RIPPLE_SPLASH, 'slide', 'splash');
      } else {
        const pt = slidePointAt(p.slideIdx, t);
        p.x = pt.x;
        p.z = pt.z;
        p.y = 0;
      }
      return;
    }
    if (p.mode === 'bounce') {
      p.bounceT += dt;
      const u = Math.min(1, p.bounceT / SURV.BOUNCE_DURATION);
      p.x = lerp(p.bounceFromX, p.bounceLandX, u);
      p.z = lerp(p.bounceFromZ, p.bounceLandZ, u);
      p.y = 3 * u + 1.8 * 4 * u * (1 - u);
      if (u >= 1) {
        p.x = p.bounceLandX;
        p.z = p.bounceLandZ;
        const s = this.lookupSurface(p.x, p.z);
        p.y = s ? s.height : 3;
        p.vx = p.vz = p.vy = 0;
        p.grounded = true;
        p.mode = 'normal';
        this.support = s;
        this.syncSurfaceFields();
      }
      return;
    }

    // 普通状态
    // 1) 投掷诱饵
    if (input.throwRequested) this.tryThrowDecoy(input);
    // 2) 跳跃（v1.4：水里也可从池底起跳——跳高 1.2m 越过 1.10m 的池底→平台落差）
    if (input.jumpRequested && p.grounded) {
      const s = this.lookupSurface(p.x, p.z, p.y);
      if (s) {
        p.grounded = false;
        p.vy = SURV.JUMP_V0;
        if (this.support?.onKind === 'slab' && this.support.onId) {
          const sb = this.slabs.find((x) => x.id === this.support?.onId);
          if (sb) p.vx += sb.vx; // GDD：起跳继承石板水平速度
        }
      }
    }

    if (!p.grounded) {
      this.updateAir(dt, input);
    } else {
      this.updateGround(dt, input);
    }

    // 3) 落地/地面后的统一结算
    if (this.status !== 'playing') return;
    if (p.mode !== 'normal') return;
    if (!p.grounded) {
      // 空中不允许闸门读条
      if (this.gate.progress > 0) {
        this.gate.progress = 0;
        this.gate.holding = false;
      }
      this.updateNoise(dt, 'none');
      return;
    }
    this.postNormal(dt, input);
  }

  private tryThrowDecoy(input: InputState): void {
    const p = this.player;
    if (p.decoys <= 0) return;
    let len = Math.hypot(input.throwDirX, input.throwDirZ);
    let dx = input.throwDirX,
      dz = input.throwDirZ;
    if (len < 1e-4) {
      dx = 1;
      dz = 0;
      len = 1;
    }
    dx /= len;
    dz /= len;
    // 沿投掷线前进，遇到墙/闸门线截断（0.25m 步长，最远 DECOY_RANGE=11m）
    let lx = p.x;
    let lz = p.z;
    let crossed = false;
    const steps = Math.round(SURV.DECOY_RANGE / 0.25);
    for (let k = 1; k <= steps; k++) {
      const d = k * 0.25;
      const cx = p.x + dx * d;
      const cz = p.z + dz * d;
      if (!rawLookup(cx, cz)) break;
      const nowPast = cx >= GATE.lineX;
      if (nowPast && !crossed) {
        crossed = true;
        if (!this.gate.opened || cz < GATE.doorZ0 || cz > GATE.doorZ1) break;
      }
      lx = cx;
      lz = cz;
    }
    p.decoys -= 1;
    this.decoyProjectiles.push({ sx: p.x, sz: p.z, tx: lx, tz: lz, t: 0, dur: SURV.DECOY_FLIGHT });
    this.emitEvent({ type: 'decoyThrow', x: p.x, z: p.z });
  }

  private updateGround(dt: number, input: InputState): void {
    const p = this.player;
    const s0 = this.lookupSurface(p.x, p.z, p.y);
    if (!s0) {
      // 安全兜底：理论上不会发生
      p.vx = p.vz = 0;
      return;
    }
    const moving = Math.hypot(input.dirX, input.dirZ) > 0.05;
    const inWater = s0.type === 'shallow';
    const canSprint = !inWater; // v1.4：水中不能疾跑（可静步 / 步行 / 跳）

    let speed = 0;
    if (moving) {
      const wantRun = input.wantRun;
      if (wantRun && canSprint) {
        if (!p.exhausted && p.stamina > 0) {
          p.sprinting = true;
          p.stamina -= SURV.STAMINA_DRAIN * dt;
          p.regenTimer = 0;
          if (p.stamina <= 0) {
            p.stamina = 0;
            p.exhausted = true;
            p.sprinting = false;
          }
        } else {
          p.sprinting = false;
        }
      } else {
        p.sprinting = false;
      }
      // v1.4 三档：疾跑 7.5（耗尽/水中不加速 → 落回当前档位）/ 静步 2.2 / 默认步行 3.5；水中整体 ×0.5
      if (p.sprinting) speed = SURV.RUN_SPEED;
      else if (input.wantQuiet) speed = SURV.QUIET_SPEED;
      else speed = SURV.WALK_SPEED;
      if (inWater) speed *= SURV.WATER_MULT;
    } else {
      p.sprinting = false;
    }

    if (!p.sprinting) {
      p.regenTimer += dt;
      if (p.regenTimer >= SURV.REGEN_DELAY) {
        p.stamina = Math.min(SURV.STAMINA_MAX, p.stamina + SURV.STAMINA_REGEN * dt);
        if (p.exhausted && p.stamina >= SURV.EXHAUST_RECOVER) p.exhausted = false;
      }
    }

    // 速度趋近（湿滑地砖：加速 ×3 慢、急停滑行 ~2.4m）
    if (moving) {
      const rate = s0.wet ? SURV.ACCEL_WET : SURV.ACCEL_NORMAL;
      p.vx = approach(p.vx, input.dirX * speed, rate * dt);
      p.vz = approach(p.vz, input.dirZ * speed, rate * dt);
    } else {
      const rate = s0.wet ? SURV.DECEL_WET : SURV.DECEL_NORMAL;
      p.vx = approach(p.vx, 0, rate * dt);
      p.vz = approach(p.vz, 0, rate * dt);
    }

    // 轴分离位移
    const nx = p.x + p.vx * dt;
    if (this.groundAllowed(nx, p.z)) p.x = nx;
    else p.vx = 0;
    const nz = p.z + p.vz * dt;
    if (this.groundAllowed(p.x, nz)) p.z = nz;
    else p.vz = 0;

    p.distance += Math.hypot(p.vx, p.vz) * dt;

    const s1 = this.lookupSurface(p.x, p.z, p.y);
    if (!s1) return;
    if (s1.height < p.y - SURV.DROP_THRESHOLD) {
      // 走出高台/坡道边缘 → 开始下落
      p.grounded = false;
      p.vy = 0;
    } else {
      p.y = s1.height; // 贴地 / 沿坡道
    }
  }

  private groundAllowed(nx: number, nz: number): boolean {
    const p = this.player;
    if (this.gateBlocks(p.x, nx, p.z)) return false;
    const s = rawLookup(nx, nz);
    if (!s) return false;
    if (s.height - p.y > SURV.STEP_UP) return false;
    return true;
  }

  private airAllowed(nx: number, nz: number): boolean {
    const p = this.player;
    if (this.gateBlocks(p.x, nx, p.z)) return false;
    const s = rawLookup(nx, nz);
    if (!s) return false;
    if (s.height - p.y > SURV.STEP_UP) return false;
    return true;
  }

  /** 闸门关闭时不可越过闸门线；开启后仅门洞（z∈door）可通过 */
  private gateBlocks(fromX: number, toX: number, z: number): boolean {
    const L = GATE.lineX;
    const crosses = (fromX < L && toX >= L) || (fromX >= L && toX < L) || (fromX === L && Math.abs(toX - L) > 1e-9);
    if (!crosses) return false;
    if (!this.gate.opened) return true;
    return !(z >= GATE.doorZ0 && z <= GATE.doorZ1);
  }

  private updateAir(dt: number, input: InputState): void {
    const p = this.player;
    const g = SURV.JUMP_G;
    const prevY = p.y;
    // v1.4.1 空中操舵：原地起跳时（贴平台立柱会把 vx/vz 清零，起跳瞬间无水平速度）
    // 若空中不读移动输入，就只会原地垂直起落、无法越上平台边缘。
    // 有方向输入时按当前档位向目标速度加速（水柱上方 ×WATER_MULT 且不可疾跑）；
    // 只补足沿输入方向的速度，不削减已有更高动量（奔跑起跳 / 跃过水面仍保持 7.5 m/s、6.0m 跳距）；
    // 无方向输入时保持原水平速度不变（纯抛物线）。
    if (Math.hypot(input.dirX, input.dirZ) > 0.05) {
      const col = rawLookup(p.x, p.z);
      const overWater = !!col && col.kind === 'shallow'; // 平台/岸台/高台柱体返回 dry/high
      const canRun = !overWater && !p.exhausted && p.stamina > 0;
      let target: number;
      if (input.wantRun && canRun) target = SURV.RUN_SPEED;
      else if (input.wantQuiet) target = SURV.QUIET_SPEED;
      else target = SURV.WALK_SPEED;
      if (overWater) target *= SURV.WATER_MULT;
      const along = p.vx * input.dirX + p.vz * input.dirZ;
      if (along < target - 1e-9) {
        p.vx = approach(p.vx, input.dirX * target, SURV.ACCEL_NORMAL * dt);
        p.vz = approach(p.vz, input.dirZ * target, SURV.ACCEL_NORMAL * dt);
      }
    }
    // 常加速度精确积分：apex 精确等于 JUMP_H=1.2m，奔跑 7.5m/s 时落地水平距离精确 6.0m（滞空 0.8s）
    p.y += p.vy * dt - 0.5 * g * dt * dt;
    p.vy -= g * dt;
    const nx = p.x + p.vx * dt;
    if (this.airAllowed(nx, p.z)) p.x = nx;
    else p.vx = 0;
    const nz = p.z + p.vz * dt;
    if (this.airAllowed(p.x, nz)) p.z = nz;
    else p.vz = 0;
    p.distance += Math.hypot(p.vx, p.vz) * dt;

    // v1.4 真实水体：向下穿过水面（−0.20）→ 落水水花 14m + 入水阻尼（水平 ×0.5、下沉限速 2.0m/s）
    const sW = this.lookupSurface(p.x, p.z, p.y);
    const overWater = !!sW && sW.type === 'shallow';
    if (overWater && p.vy < 0) {
      if (prevY > WATER_LEVEL && p.y <= WATER_LEVEL) {
        this.emitNoise('splash', p.x, p.z, SURV.RIPPLE_SPLASH, 'splash', 'splash');
        p.vx *= SURV.WATER_MULT;
        p.vz *= SURV.WATER_MULT;
      }
      if (p.y <= WATER_LEVEL && p.vy < -SURV.WATER_SINK_SPEED) p.vy = -SURV.WATER_SINK_SPEED;
    }

    if (p.vy <= 0) {
      const s = this.lookupSurface(p.x, p.z, p.y);
      if (s && p.y <= s.height) {
        p.y = s.height;
        p.vy = 0;
        p.grounded = true;
        if (s.type === 'shallow') {
          // 触底：一记水下闷涟漪（11m 水纹）
          this.emitNoise('ripple', p.x, p.z, SURV.RIPPLE_SHALLOW, 'water', 'shallow');
        }
      }
    }
  }

  private updateNoise(dt: number, key: 'none' | 'shallow' | 'run' | 'walk'): void {
    if (key !== this.noiseKey) {
      this.noiseKey = key;
      this.noiseTimer = key === 'none' ? 0 : 0.06;
    }
    if (key === 'none') return;
    this.noiseTimer -= dt;
    if (this.noiseTimer > 0) return;
    const p = this.player;
    if (key === 'shallow') {
      this.emitNoise('ripple', p.x, p.z, SURV.RIPPLE_SHALLOW, 'water', 'shallow');
      this.noiseTimer = SURV.RIPPLE_INTERVAL_SHALLOW;
    } else if (key === 'run') {
      this.emitNoise('footstep', p.x, p.z, SURV.FOOTSTEP_RUN_RADIUS, 'footstep');
      this.noiseTimer = SURV.FOOTSTEP_RUN_INTERVAL;
    } else {
      // v1.4：3.5 步行 → 干地弱脚步 9m
      this.emitNoise('footstep', p.x, p.z, SURV.FOOTSTEP_WALK_RADIUS, 'footstep');
      this.noiseTimer = SURV.FOOTSTEP_WALK_INTERVAL;
    }
  }

  private postNormal(dt: number, input: InputState): void {
    const p = this.player;
    const s = this.lookupSurface(p.x, p.z, p.y);
    if (!s) return; // 兜底：脚下无可站面（理论上不会发生）
    this.support = s;
    this.syncSurfaceFields();

    // 移动噪音（v1.4：水中移动水纹 11m（静步也发）；干地疾跑脚步 13m、步行 3.5 弱脚步 9m；干地静步无声）
    const spd = Math.hypot(p.vx, p.vz);
    let key: 'none' | 'shallow' | 'run' | 'walk' = 'none';
    if (spd > 0.35) {
      if (s.type === 'shallow') key = 'shallow';
      else if (p.sprinting) key = 'run';
      else if (!input.wantQuiet) key = 'walk';
    }
    this.updateNoise(dt, key);

    // 塌陷方砖：踩上即进入 0.6s 倒计时
    if (s.onKind === 'tile' && s.onId) {
      const t = this.tiles.find((x) => x.id === s.onId);
      if (t && t.state === 'solid') {
        t.state = 'triggered';
        t.timer = OBJECTS.TILE_TRIGGER_DELAY;
      }
    }

    // 钥匙拾取（1.2m 自动）
    for (const k of this.chosenKeys) {
      if (k.picked) continue;
      if (Math.abs(k.def.y - p.y) <= 0.6 && Math.hypot(k.def.x - p.x, k.def.z - p.z) <= SURV.KEY_PICK_RADIUS) {
        k.picked = true;
        p.keyCount += 1;
        this.emitEvent({
          type: 'pickup',
          x: k.def.x,
          z: k.def.z,
          value: k.def.id,
          text: `钥匙 ${p.keyCount}/3 · ${k.def.label}`,
        });
      }
    }

    // 检查点：到达 CHECKPOINTS 坐标触发半径内即记录（顺序推进）
    for (const cp of CHECKPOINTS) {
      if (cp.id <= p.checkpoint || cp.triggerR <= 0) continue;
      if (Math.hypot(p.x - cp.x, p.z - cp.z) <= cp.triggerR) {
        p.checkpoint = cp.id;
        this.emitEvent({ type: 'checkpoint', value: cp.id, text: `检查点 ${cp.id} 已记录 · ${cp.name}` });
        break;
      }
    }

    // 闸门
    if (inRect(p.x, p.z, GATE.interact)) {
      if (!this.gate.opened) {
        if (input.interactHeld) {
          if (p.keyCount >= 3) {
            this.gate.holding = true;
            this.gate.progress = Math.min(SURV.GATE_HOLD, this.gate.progress + dt);
            this.gate.noiseT -= dt;
            if (this.gate.noiseT <= 0) {
              this.gate.noiseT = SURV.GATE_NOISE_INTERVAL;
              this.emitNoise('gateTick', GATE.noisePos.x, GATE.noisePos.z, 999, 'gate');
            }
            if (this.gate.progress >= SURV.GATE_HOLD) {
              this.gate.opened = true;
              this.gate.holding = false;
              this.gate.noiseT = 0;
              this.emitEvent({ type: 'gateOpen', x: GATE.console.x, z: GATE.console.z, text: '排水闸开启！穿过闸门逃出' });
              this.emitNoise('gateTick', GATE.noisePos.x, GATE.noisePos.z, 999, 'gate');
            }
          } else {
            this.gate.holding = false;
            this.gate.progress = 0;
            this.gateHintT -= dt;
            if (this.gateHintT <= 0) {
              this.gateHintT = SURV.GATE_HINT_INTERVAL;
              this.toast(`还差 ${3 - p.keyCount} 把钥匙，闸门读条无效`);
            }
          }
        } else {
          this.gate.holding = false;
          this.gate.progress = 0;
        }
      } else {
        this.gate.holding = false;
      }
    } else {
      this.gate.holding = false;
      if (this.gate.progress > 0) this.gate.progress = 0;
    }

    // 穿门逃出
    if (this.gate.opened && p.x >= GATE.exitX) {
      this.finishEscaped();
      return;
    }

    // 滑梯触发（SL1：B3 塔顶；SL2：C2 泵架）
    const raw = rawLookup(p.x, p.z);
    if (raw) {
      for (let i = 0; i < SLIDES.length; i++) {
        const sl = SLIDES[i];
        if (raw.zone.id === sl.triggerZone && Math.hypot(p.x - sl.startX, p.z - sl.startZ) <= sl.triggerRadius) {
          this.startSlide(i);
          return;
        }
      }
    }

    // 弹跳板触发
    if (s.onKind === 'bounce' && s.onId) {
      this.startBounce(s.onId);
      return;
    }
  }

  private startSlide(idx: number): void {
    const p = this.player;
    p.mode = 'slide';
    p.slideT = 0;
    p.slideIdx = idx;
    p.vx = p.vz = p.vy = 0;
    p.grounded = true;
    this.noiseKey = 'none';
    this.noiseTimer = 0;
    this.emitEvent({ type: 'slideStart', x: p.x, z: p.z, value: idx });
  }

  private startBounce(id: string): void {
    const p = this.player;
    const pad = this.bouncePads.find((b) => b.id === id);
    if (!pad) return;
    p.mode = 'bounce';
    p.bounceT = 0;
    p.bounceFromX = p.x;
    p.bounceFromZ = p.z;
    p.bounceLandX = pad.landX;
    p.bounceLandZ = pad.landZ;
    p.vx = p.vz = p.vy = 0;
    p.grounded = false;
    this.noiseKey = 'none';
    this.noiseTimer = 0;
    this.emitEvent({ type: 'bounce', x: pad.x, z: pad.z, value: this.bouncePads.indexOf(pad) + 1 });
  }

  // ───────── 诱饵 ─────────
  private updateDecoys(dt: number): void {
    for (let i = this.decoyProjectiles.length - 1; i >= 0; i--) {
      const d = this.decoyProjectiles[i];
      d.t += dt;
      if (d.t >= d.dur) {
        this.decoyProjectiles.splice(i, 1);
        this.landDecoy(d);
      }
    }
  }

  private landDecoy(d: DecoyProjectile): void {
    const s = this.lookupSurface(d.tx, d.tz);
    const water = s && s.type === 'shallow';
    if (water && s) {
      const ev: SimEvent = {
        type: 'decoyLand',
        x: d.tx,
        z: d.tz,
        radius: SURV.RIPPLE_DECOY,
        source: 'decoy',
        level: 'shallow',
      };
      this.emitEvent(ev);
      this.onNoise(ev);
    } else {
      const ev: SimEvent = {
        type: 'decoyLand',
        x: d.tx,
        z: d.tz,
        radius: SURV.DECOY_DRY_RADIUS,
        source: 'decoy',
      };
      this.emitEvent(ev);
      this.onNoise(ev);
    }
  }

  // ───────── 声纹事件与 AI 听觉 ─────────
  private emitNoise(
    type: SimEventType,
    x: number,
    z: number,
    radius: number,
    source: NonNullable<SimEvent['source']>,
    level?: SimEvent['level'],
  ): void {
    const ev: SimEvent = { type, x, z, radius, source, level };
    this.emitEvent(ev);
    this.onNoise(ev);
  }

  /** 怪物听见的声源（水纹/脚步/诱饵/闸门）。规则见 GDD §5.3 / §7.1 */
  private onNoise(ev: SimEvent): void {
    if (this.status !== 'playing') return;
    const m = this.monster;
    if (m.state === 'hidden') return;
    if (ev.source === 'monster' || ev.source === 'fire') return;
    if (m.state === 'windup' || m.state === 'dash' || m.state === 'recover') return;
    if (ev.x === undefined || ev.z === undefined) return;

    // 闸门读条声：全场可听（不依赖距离）
    if (ev.source === 'gate') {
      if (m.state === 'chase' && this.monsterCanSee()) return;
      this.monsterInvestigate(GATE.noisePos.x, GATE.noisePos.z, MONSTER.INVESTIGATE_GATE);
      return;
    }

    const dist = Math.hypot(ev.x - m.x, ev.z - m.z);

    // 诱饵：只调查落点，不触发“近距追击”
    if (ev.source === 'decoy') {
      if (dist <= (ev.radius ?? 0)) {
        const look = ev.level ? MONSTER.INVESTIGATE_DECOY_WATER : MONSTER.INVESTIGATE_DECOY_DRY;
        this.monsterInvestigate(ev.x, ev.z, look);
      }
      return;
    }

    // 干地脚步：弱提示，只调查
    if (ev.source === 'footstep') {
      if (dist <= (ev.radius ?? 0)) {
        const look = (ev.radius ?? 0) >= SURV.FOOTSTEP_RUN_RADIUS ? MONSTER.INVESTIGATE_FOOTSTEP : 1.8;
        this.monsterInvestigate(ev.x, ev.z, look);
      }
      return;
    }

    // 水纹/落水：≤28m 有效；距声源 ≤15m（v1.4 NEAR_RIPPLE_CHASE=15）→ 直觉精确追出声点，否则只调查
    const hearRadius = Math.min(ev.radius ?? 0, MONSTER.SONAR_RANGE);
    if (dist <= hearRadius) {
      if (dist <= MONSTER.NEAR_RIPPLE_CHASE) {
        this.monsterChaseTo(ev.x, ev.z);
      } else {
        this.monsterInvestigate(ev.x, ev.z, MONSTER.INVESTIGATE_WATER);
      }
    }
  }

  // ───────── 怪物 AI 控制 ─────────
  private resetMonsterToPatrol(): void {
    const m = this.monster;
    if (this.elapsed < ROUND.MONSTER_SPAWN_AT) {
      m.state = 'hidden';
      return;
    }
    m.x = MONSTER_SPAWN.x;
    m.z = MONSTER_SPAWN.z;
    m.yaw = 0;
    m.state = 'patrol';
    m.isMoving = false;
    m.patrolSeqIdx = 0;
    m.dwellT = 0.7;
    m.lookLeft = 0;
    m.lookTime = 0;
    m.path = [];
    m.pathI = 0;
    m.pathTX = NaN;
    m.pathTZ = NaN;
    m.repathT = 0;
    m.lastKnownX = m.x;
    m.lastKnownZ = m.z;
    m.lostT = 0;
    m.cooldown = 1.0;
    m.windupT = 0;
    m.dashT = 0;
    m.recoverT = 0;
    m.moveNoiseT = 0;
    m.sonarCd = 0;
    m.revealT = 0;
    m.meleeCd = 0;
    m.invX = m.x;
    m.invZ = m.z;
  }

  private spawnMonster(): void {
    const m = this.monster;
    m.x = MONSTER_SPAWN.x;
    m.z = MONSTER_SPAWN.z;
    m.yaw = 0;
    m.state = 'patrol';
    m.patrolSeqIdx = 0;
    m.dwellT = 0.7;
    m.cooldown = 0;
    m.sonarCd = 0;
    m.revealT = 0;
    m.meleeCd = 0;
    m.path = [];
    m.pathI = 0;
    m.repathT = 0;
    this.emitEvent({ type: 'monsterEnter', x: m.x, z: m.z, text: '池底传来水声……它入场了（0:30 前不会攻击）' });
  }

  monsterCanSee(): boolean {
    const m = this.monster;
    const p = this.player;
    if (m.state === 'hidden' || p.mode === 'caught' || this.status !== 'playing') return false;
    const dist = Math.hypot(p.x - m.x, p.z - m.z);
    if (dist > MONSTER.VISION_RANGE) return false;
    // 延迟 import：见文件底部
    return this.los(m.x, m.z, p.x, p.z);
  }

  private los(x1: number, z1: number, x2: number, z2: number): boolean {
    return hasLineOfSight(x1, z1, x2, z2);
  }

  private monsterInvestigate(x: number, z: number, look: number): void {
    const m = this.monster;
    if (m.state === 'hidden' || m.state === 'windup' || m.state === 'dash' || m.state === 'recover') return;
    if (m.state === 'investigate' && Math.hypot(x - m.invX, z - m.invZ) < 0.45) {
      m.lookTime = Math.max(m.lookTime, look);
      return;
    }
    m.state = 'investigate';
    m.invX = x;
    m.invZ = z;
    m.lookTime = look;
    m.lookLeft = 0;
    m.path = [];
    m.pathI = 0;
    m.repathT = 0;
  }

  private monsterChaseTo(x: number, z: number): void {
    const m = this.monster;
    if (m.state === 'hidden' || m.state === 'windup' || m.state === 'dash' || m.state === 'recover') return;
    if (m.state !== 'chase') {
      m.state = 'chase';
      m.path = [];
      m.pathI = 0;
      m.repathT = 0;
    }
    m.lastKnownX = x;
    m.lastKnownZ = z;
    m.lostT = 0;
  }

  private ensurePathTo(tx: number, tz: number, interval: number): void {
    const m = this.monster;
    const far = !Number.isFinite(m.pathTX) || Math.hypot(tx - m.pathTX, tz - m.pathTZ) > 0.7;
    if (m.path.length === 0 || m.pathI >= m.path.length || far || m.repathT <= 0) {
      m.path = findPath(m.x, m.z, tx, tz);
      m.pathI = 0;
      m.pathTX = tx;
      m.pathTZ = tz;
      m.repathT = interval;
    }
  }

  /** v1.5：怪物只在水网格内活动，只有水中速度 8.4（无干地速度） */
  private monsterSpeedAt(_x: number, _z: number): number {
    return MONSTER.SHALLOW_SPEED;
  }

  /** 跟随路径；返回是否已到达终点 */
  private followPath(dt: number): boolean {
    const m = this.monster;
    if (m.pathI >= m.path.length) return true;
    const target = m.path[m.pathI];
    const dx = target.x - m.x;
    const dz = target.z - m.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) {
      m.pathI += 1;
      return m.pathI >= m.path.length;
    }
    const speed = this.monsterSpeedAt(m.x, m.z);
    const step = Math.min(d, speed * dt);
    const nx = m.x + (dx / d) * step;
    const nz = m.z + (dz / d) * step;
    if (monsterPassable(nx, nz)) {
      m.x = nx;
      m.z = nz;
      m.yaw = Math.atan2(dz, dx);
      m.isMoving = true;
      this.monsterMoveNoise(dt, speed);
      if (step >= d - 1e-9) {
        m.pathI += 1;
        return m.pathI >= m.path.length;
      }
    } else {
      m.path = [];
      m.pathI = 0;
      m.repathT = 0;
    }
    return false;
  }

  private monsterMoveNoise(dt: number, speed: number): void {
    const m = this.monster;
    m.moveNoiseT -= dt;
    if (m.moveNoiseT > 0) return;
    const raw = rawLookupBase(m.x, m.z);
    if (raw && raw.kind === 'shallow' && speed > 0.5) {
      m.moveNoiseT = 0.42;
      // 仅给渲染/音频用，不回灌 AI
      this.emitEvent({
        type: 'ripple',
        x: m.x,
        z: m.z,
        radius: 1.5,
        source: 'monster',
        level: 'shallow',
      });
    }
  }

  /**
   * 主动技能「声呐」（v1.4）：从怪物位置 ping，15m 内无视遮挡获得逃生者精确轮廓 2s；
   * 冷却 30s。AI 在驻点停留 / 调查到位凝视时冷却一好就放。
   */
  private tryCastSonar(): void {
    const m = this.monster;
    if (m.sonarCd > 0) return;
    m.sonarCd = MONSTER.SONAR_CD;
    const p = this.player;
    const hit =
      this.status === 'playing' &&
      p.mode !== 'caught' &&
      Math.hypot(p.x - m.x, p.z - m.z) <= MONSTER.SONAR_REVEAL_RANGE;
    this.emitEvent({ type: 'sonar', x: m.x, z: m.z, source: 'monster', value: hit ? 1 : 0 });
    if (hit) {
      m.revealT = MONSTER.SONAR_REVEAL_TIME;
      m.lastKnownX = p.x;
      m.lastKnownZ = p.z;
      m.lostT = 0;
      if (m.state !== 'chase') {
        m.state = 'chase';
        m.path = [];
        m.pathI = 0;
        m.repathT = 0;
      }
    }
  }

  private updateMonster(dt: number): void {
    const m = this.monster;
    if (m.state === 'hidden') {
      if (this.elapsed >= ROUND.MONSTER_SPAWN_AT) this.spawnMonster();
      return;
    }
    if (!this.awakeAnnounced && this.elapsed >= ROUND.MONSTER_FREE_ATTACK_AT) {
      this.awakeAnnounced = true;
      this.emitEvent({ type: 'monsterAwake', text: '它醒了……现在会扑抓与普攻了' });
    }
    m.cooldown = Math.max(0, m.cooldown - dt);
    m.meleeCd = Math.max(0, m.meleeCd - dt);
    m.sonarCd = Math.max(0, m.sonarCd - dt);
    if (m.revealT > 0) m.revealT = Math.max(0, m.revealT - dt);
    m.isMoving = false;

    if (m.state === 'windup') {
      m.windupT -= dt;
      if (m.windupT <= 0) {
        m.state = 'dash';
        m.dashT = MONSTER.POUNCE_DASH;
        m.dashDirX = Math.cos(m.yaw);
        m.dashDirZ = Math.sin(m.yaw);
        this.emitEvent({ type: 'pounceDash', x: m.x, z: m.z });
      }
      return;
    }

    if (m.state === 'dash') {
      const dtEff = Math.min(dt, m.dashT);
      const step = MONSTER.POUNCE_DASH_SPEED * dtEff;
      const nx = m.x + m.dashDirX * step;
      if (monsterPassable(nx, m.z)) m.x = nx;
      const nz = m.z + m.dashDirZ * step;
      if (monsterPassable(m.x, nz)) m.z = nz;
      m.dashT -= dt;
      m.isMoving = true;

      const p = this.player;
      if (
        this.status === 'playing' &&
        p.mode !== 'caught' &&
        p.y <= MONSTER.MELEE_MAX_Y && // 3m 高台上方不会被水面扑抓
        Math.hypot(p.x - m.x, p.z - m.z) <= MONSTER.POUNCE_HIT_RADIUS
      ) {
        // v1.5（Q34-B）：扑抓命中只拉近身位，不造成伤害；普攻才是唯一伤害来源
        this.pouncePull();
        m.dashT = 0;
        m.state = 'recover';
        m.recoverT = MONSTER.POUNCE_MISS_RECOVER;
        this.emitEvent({ type: 'pull', x: p.x, z: p.z, text: '被它拽进水里了！快游开上岸（它下次普攻才会抓人）' });
        return;
      }
      if (m.dashT <= 0) {
        m.dashT = 0;
        m.state = 'recover';
        m.recoverT = MONSTER.POUNCE_MISS_RECOVER;
        this.emitEvent({ type: 'pounceMiss', x: m.x, z: m.z });
      }
      return;
    }

    if (m.state === 'recover') {
      m.recoverT -= dt;
      if (m.recoverT <= 0) {
        m.cooldown = MONSTER.POUNCE_CD;
        if (this.monsterCanSee()) {
          // v1.5 修复：recover 中调用 monsterChaseTo 会被自身状态守卫挡掉 → 显式转入 chase
          m.state = 'chase';
          m.lastKnownX = this.player.x;
          m.lastKnownZ = this.player.z;
          m.lostT = 0;
          m.path = [];
          m.pathI = 0;
          m.repathT = 0;
        } else {
          m.state = 'patrol';
          m.dwellT = 0;
          m.path = [];
          m.pathI = 0;
        }
      }
      return;
    }

    // patrol / investigate / chase
    m.repathT -= dt;
    const p = this.player;
    const sees = this.monsterCanSee(); // 仅 2.5m 内 + 视线通
    const revealed = m.revealT > 0; // 声呐轮廓：15m 内无视遮挡精确锁定 2s
    if (sees || revealed) {
      if (m.state !== 'chase') {
        m.state = 'chase';
        m.path = [];
        m.pathI = 0;
        m.repathT = 0;
      }
      m.lastKnownX = p.x;
      m.lastKnownZ = p.z;
      m.lostT = 0;
    }

    if (m.state === 'patrol') {
      if (m.dwellT > 0) {
        if (m.sonarCd <= 0) {
          this.tryCastSonar();
          if (m.state !== 'patrol') return;
        }
        m.dwellT -= dt;
        if (m.dwellT <= 0) {
          m.patrolSeqIdx = (m.patrolSeqIdx + 1) % PATROL_SEQ.length;
          m.path = [];
          m.pathI = 0;
          m.repathT = 0;
        }
        return;
      }
      const post = PATROL_POSTS[PATROL_SEQ[m.patrolSeqIdx]];
      this.ensurePathTo(post.x, post.z, 0.6);
      const arrived = this.followPath(dt);
      if (arrived || Math.hypot(post.x - m.x, post.z - m.z) < 0.45) {
        m.dwellT = PATROL_DWELL;
      }
      return;
    }

    if (m.state === 'investigate') {
      if (m.lookLeft > 0) {
        if (m.sonarCd <= 0) {
          this.tryCastSonar();
          if (m.state !== 'investigate') return;
        }
        m.lookLeft -= dt;
        if (m.lookLeft <= 0) {
          m.lookLeft = 0;
          m.state = 'patrol';
          m.dwellT = 0;
          m.patrolSeqIdx = (m.patrolSeqIdx + 1) % PATROL_SEQ.length;
          m.path = [];
          m.pathI = 0;
          m.repathT = 0;
        }
        return;
      }
      this.ensurePathTo(m.invX, m.invZ, 0.6);
      const arrived = this.followPath(dt);
      if (arrived || Math.hypot(m.invX - m.x, m.invZ - m.z) < 0.6) {
        m.lookLeft = m.lookTime;
      }
      return;
    }

    if (m.state === 'chase') {
      if (!sees && !revealed) {
        m.lostT += dt;
        if (m.lostT > MONSTER.LOSE_TARGET_TIME) {
          m.state = 'patrol';
          m.dwellT = 0;
          m.lookLeft = 0;
          m.path = [];
          m.pathI = 0;
          m.repathT = 0;
          return;
        }
      }
      // 朝向：看见玩家 / 声呐轮廓锁定时面向玩家，否则沿路径
      if (sees || revealed) {
        m.yaw = Math.atan2(p.z - m.z, p.x - m.x);
      }
      this.ensurePathTo(m.lastKnownX, m.lastKnownZ, 0.5);
      this.followPath(dt);

      // 普攻判定（v1.5：唯一造成伤害的攻击；水边 2.6m 内够到岸上/平台上、3m 高台不可及）
      const dx = p.x - m.x;
      const dz = p.z - m.z;
      const dist = Math.hypot(dx, dz);
      if (
        this.elapsed >= ROUND.MONSTER_FREE_ATTACK_AT &&
        m.meleeCd <= 0 &&
        dist <= MONSTER.MELEE_RANGE &&
        p.y <= MONSTER.MELEE_MAX_Y &&
        p.mode !== 'caught'
      ) {
        m.meleeCd = MONSTER.MELEE_CD;
        this.emitEvent({ type: 'melee', x: m.x, z: m.z });
        this.handleCaught();
        return;
      }

      // 扑抓判定（只拉近身位，不造成伤害）
      if (
        this.elapsed >= ROUND.MONSTER_FREE_ATTACK_AT &&
        m.cooldown <= 0 &&
        dist > 1e-6 &&
        dist <= MONSTER.POUNCE_RANGE &&
        p.mode !== 'caught'
      ) {
        const ang = Math.atan2(dz, dx);
        const diff = Math.abs(normAngle(ang - m.yaw));
        if (diff <= MONSTER.POUNCE_HALF_ANGLE && this.los(m.x, m.z, p.x, p.z)) {
          m.state = 'windup';
          m.windupT = MONSTER.POUNCE_WINDUP;
          m.yaw = ang;
          m.isMoving = false;
          this.emitEvent({ type: 'windup', x: m.x, z: m.z });
        }
      }
    }
  }

  /**
   * v1.5：扑抓命中只拉近身位（不造成伤害）。
   * 把逃生者沿连线拉到距怪物 MONSTER.PULL_DIST 的最近可站水面（通常直接落水），
   * 并给一段普攻宽限（PULL_GRACE）作为逃生者挣脱窗口。
   */
  private pouncePull(): void {
    const m = this.monster;
    const p = this.player;
    const dx = p.x - m.x;
    const dz = p.z - m.z;
    const d = Math.hypot(dx, dz);
    const ux = d > 1e-6 ? dx / d : 1;
    const uz = d > 1e-6 ? dz / d : 0;
    if (d > MONSTER.PULL_DIST + 1e-6) {
      let tx = p.x;
      let tz = p.z;
      let found = false;
      for (let r = MONSTER.PULL_DIST; r <= d + 1e-6; r += 0.25) {
        const rr = Math.min(r, d);
        const cx = m.x + ux * rr;
        const cz = m.z + uz * rr;
        if (monsterPassable(cx, cz)) {
          tx = cx;
          tz = cz;
          found = true;
          break;
        }
      }
      if (found) {
        p.x = tx;
        p.z = tz;
        p.vx = 0;
        p.vz = 0;
        p.vy = 0;
        p.y = WATER_LEVEL;
        p.grounded = false; // 被拽入水 → 踩水阻沉到池底
        this.support = this.lookupSurface(p.x, p.z, p.y);
        this.syncSurfaceFields();
        this.emitNoise('splash', p.x, p.z, SURV.RIPPLE_SPLASH, 'splash', 'splash');
      }
    }
    m.meleeCd = Math.max(m.meleeCd, MONSTER.PULL_GRACE);
  }

  private handleCaught(): void {
    const p = this.player;
    if (p.mode === 'caught') return;
    p.mode = 'caught';
    p.caughtTimer = SURV.CAUGHT_DURATION;
    p.vx = p.vz = p.vy = 0;
    p.grounded = true;
    p.sprinting = false;
    p.caughtCount += 1;
    p.decoys = 0; // 被抓时身上的诱饵作废（GDD §4.6）
    this.gate.progress = 0;
    this.gate.holding = false;
    this.gate.noiseT = 0;
    this.noiseKey = 'none';
    this.noiseTimer = 0;
    this.decoyProjectiles = [];
    this.emitEvent({
      type: 'caught',
      x: p.x,
      z: p.z,
      text: '被池底的东西抓住了……返回检查点',
    });
    this.resetMonsterToPatrol();
  }

  private respawnAtCheckpoint(): void {
    const p = this.player;
    const cp = CHECKPOINTS[p.checkpoint];
    p.x = cp.x;
    p.z = cp.z;
    p.y = 0;
    p.vx = p.vz = p.vy = 0;
    p.grounded = true;
    p.mode = 'normal';
    p.slideT = 0;
    p.bounceT = 0;
    p.caughtTimer = 0;
    p.stamina = SURV.STAMINA_MAX;
    p.exhausted = false;
    p.sprinting = false;
    p.regenTimer = 0;
    p.decoys = SURV.DECOY_MAX; // 检查点重开补满诱饵
    p.spawnSeq += 1;
    this.support = this.lookupSurface(p.x, p.z, p.y);
    this.syncSurfaceFields();
    this.noiseKey = 'none';
    this.noiseTimer = 0;
    this.decoyProjectiles = [];
    this.gate.progress = 0;
    this.gate.holding = false;
    this.emitEvent({
      type: 'respawn',
      x: p.x,
      z: p.z,
      text: '回到检查点 · 钥匙进度保留（计时不重置）',
    });
  }

  private finishEscaped(): void {
    this.status = 'escaped';
    this.gate.holding = false;
    this.emitEvent({ type: 'escaped', text: '你逃出了 Level 37', value: this.timeLeft });
  }

  private finishTimeout(): void {
    if (this.status !== 'playing') return;
    this.status = 'timeout';
    this.gate.holding = false;
    this.emitEvent({ type: 'timeout', text: '10:00 到点 · 未穿过排水闸，判负' });
  }

  /** 当前是否在闸门交互区（供 HUD 切换按钮） */
  isNearGate(): boolean {
    const p = this.player;
    return inRect(p.x, p.z, GATE.interact) && p.mode === 'normal';
  }

  // ───────── 调试/自动化测试用（游戏流程中不调用） ─────────
  debugPlace(x: number, z: number): void {
    const p = this.player;
    // 放到该点「最高可站面」（机关踏面 / 荷叶平台 / 干地 / 池底），方便测试直接站上机关/平台
    const top = this.lookupSurface(x, z);
    const raw = rawLookup(x, z);
    p.x = x;
    p.z = z;
    p.y = top ? top.height : raw ? raw.height : 0;
    p.vx = p.vz = p.vy = 0;
    p.grounded = true;
    p.mode = 'normal';
    p.slideT = 0;
    p.slideIdx = 0;
    p.bounceT = 0;
    p.caughtTimer = 0;
    this.support = this.lookupSurface(x, z, p.y) ?? top;
    this.syncSurfaceFields();
    this.noiseKey = 'none';
    this.noiseTimer = 0;
  }

  debugPickAllKeys(): void {
    for (const k of this.chosenKeys) k.picked = true;
    this.player.keyCount = 3;
  }

  debugSetMonster(x: number, z: number, state: MonsterStateName = 'patrol'): void {
    const m = this.monster;
    m.x = x;
    m.z = z;
    m.state = state;
    m.path = [];
    m.pathI = 0;
    m.repathT = 0;
    m.dwellT = 0;
    m.lookLeft = 0;
    m.windupT = 0;
    m.dashT = 0;
    m.recoverT = 0;
    m.lostT = 0;
    m.cooldown = 0;
    m.yaw = 0;
    m.sonarCd = 0;
    m.revealT = 0;
    m.meleeCd = 0;
    m.lastKnownX = x;
    m.lastKnownZ = z;
    m.invX = x;
    m.invZ = z;
  }

  getResult() {
    const p = this.player;
    const timeUsed = Math.min(ROUND.DURATION, Math.max(0, ROUND.DURATION - this.timeLeft));
    return {
      status: this.status,
      win: this.status === 'escaped',
      escaped: this.status === 'escaped',
      timeUsed,
      timeLeft: Math.max(0, this.timeLeft),
      keys: p.keyCount,
      caught: p.caughtCount,
      decoysLeft: p.decoys,
      distance: p.distance,
    };
  }
}

export { ZONES, type RawSurface };
