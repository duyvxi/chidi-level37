/**
 * 《池底》v0.1 单机垂直切片 — 纯逻辑模拟内核（不依赖 Three.js / DOM）
 * 渲染层只读取这里的状态与事件；所有规则判定、计时、AI 都在这里完成。
 */
import {
  ROUND,
  SURV,
  MONSTER,
  OBJECTS,
  emptyInput,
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
import type { SimSnapshot, PlayerSnap, MonsterSnap } from './snapshot';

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
export type SimStatus = 'playing' | 'escaped' | 'timeout' | 'infected';
export type PlayerRole = 'survivor' | 'monster';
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
  pid: number;
}

export interface PlayerState {
  pid: number;
  name: string;
  role: PlayerRole;
  infected: boolean;
  escaped: boolean;
  online: boolean;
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

  /** 脚下支撑（每帧结算） */
  support: SupportInfo | null;
  /** 移动噪音节流状态 */
  noiseKey: 'none' | 'shallow' | 'run' | 'walk';
  noiseTimer: number;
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
  /** v1.6：控制者 pid（null = AI） */
  ownerPid: number | null;
  /** 次级怪（被感染的逃生者） */
  secondary: boolean;
  /** 当前追逐目标 pid（-1 无） */
  targetPid: number;
  /** 声呐轮廓目标 pid（-1 无） */
  sonarTargetPid: number;
  /** 次级怪贴身抓取累计 / 目标 / 成功硬直 */
  grabT: number;
  grabPid: number;
  stunT: number;
  /** 次级怪滴水声节流 */
  dripT: number;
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
  /** v1.6 联机：玩家列表（默认单人逃生者） */
  players?: { name?: string; role?: PlayerRole }[];
  /** v1.6 联机：本地玩家索引（pid = 数组下标） */
  localPid?: number;
  /** v1.6 联机：感染局规则（被抓变次级怪、终局暴露、团队结算） */
  multiplayer?: boolean;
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

  players: PlayerState[];
  monsters: MonsterState[];
  localPid = 0;
  multiplayer = false;
  gate: GateState = { progress: 0, opened: false, holding: false, noiseT: 0 };
  /** 团队共享钥匙进度（0..3） */
  teamKeys = 0;
  /** 终局暴露倒计时 */
  finalExposeT = 15;

  /** 本地玩家（单机 = players[0]） */
  get player(): PlayerState {
    return this.players[this.localPid] ?? this.players[0];
  }
  /** 主怪物（AI 或人类初始怪） */
  get monster(): MonsterState {
    return this.monsters[0];
  }
  /** 指定玩家当前操控的怪物实体（人类怪物/次级怪），没有则返回 null */
  monsterOf(pid: number): MonsterState | null {
    return this.monsters.find((m) => m.ownerPid === pid) ?? null;
  }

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
    this.multiplayer = !!opts.multiplayer || !!opts.players;
    this.localPid = opts.localPid ?? 0;
    const defs: { name?: string; role?: PlayerRole }[] =
      opts.players && opts.players.length ? opts.players : [{ name: '你', role: 'survivor' }];
    this.players = defs.map((d, i) => this.makePlayer(i, d.name ?? `玩家${i + 1}`, d.role ?? 'survivor'));
    this.monsters = this.makeInitialMonsters();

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
    for (const p of this.players) {
      p.support = this.lookupSurface(p.x, p.z, p.y);
      this.syncSurfaceFields(p);
    }
    this.support = this.player.support;
  }

  private makeInitialMonsters(): MonsterState[] {
    const monsterDef = this.players.find((p) => p.role === 'monster');
    if (monsterDef) {
      const m = this.makeMonster(monsterDef.pid, false);
      m.x = MONSTER_SPAWN.x;
      m.z = MONSTER_SPAWN.z;
      m.state = 'hidden';
      return [m];
    }
    return [this.makeMonster(null, false)];
  }

  private makePlayer(pid = 0, name = '你', role: PlayerRole = 'survivor'): PlayerState {
    const cp = CHECKPOINTS[0];
    // 多人出生点轻微错开（避免重叠在 CP0）
    const offX = pid === 0 ? 0 : Math.floor(pid / 3) * 1.1;
    const offZ = pid === 0 ? 0 : ((pid % 3) - 1) * 1.1;
    return {
      pid,
      name,
      role,
      infected: false,
      escaped: false,
      online: true,
      x: cp.x + offX,
      z: cp.z + offZ,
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
      support: null,
      noiseKey: 'none',
      noiseTimer: 0,
    };
  }

  private makeMonster(ownerPid: number | null = null, secondary = false): MonsterState {
    return {
      ownerPid,
      secondary,
      targetPid: -1,
      sonarTargetPid: -1,
      grabT: 0,
      grabPid: -1,
      stunT: 0,
      dripT: 0,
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

  private syncSurfaceFields(p: PlayerState = this.player): void {
    const s = p.support;
    if (!s) return;
    p.surface = s.type;
    p.wet = s.wet;
    if (p === this.player) this.support = s;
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

  /** 主循环唯一入口（单机/房主本地玩家）：dt 建议 ≤0.05（超出会被截断） */
  update(dtRaw: number, input: InputState): void {
    this.updateMulti(dtRaw, { [this.localPid]: input });
  }

  /** v1.6 联机：房主每帧传入所有玩家输入（pid → InputState） */
  updateMulti(dtRaw: number, inputs: Record<number, InputState>): void {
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
    for (const p of this.players) {
      this.updatePlayer(p, dt, inputs[p.pid] ?? emptyInput());
    }
    this.updateDecoys(dt);
    if (this.status !== 'playing') return;
    this.updateGate(dt, inputs);
    if (this.status !== 'playing') return;
    this.updateMonsters(dt, inputs);
    if (this.multiplayer) this.updateMultiRules(dt);

    // 兜底同步：保证 HUD/视图拿到的脚下面信息总是最新
    const lp = this.player;
    if (lp.mode === 'normal' && lp.grounded) {
      const s = this.lookupSurface(lp.x, lp.z, lp.y);
      if (s) {
        lp.support = s;
        this.syncSurfaceFields(lp);
      }
    }
    this.support = lp.support;
  }

  // ───────── 机关：移动石板 ─────────
  private updateSlabs(dt: number): void {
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
      // 载人：上一帧站在该板上的所有逃生者（≥4 人超载触发沉没）
      let riders = 0;
      for (const p of this.players) {
        if (p.support?.onKind !== 'slab' || p.support.onId !== s.id) continue;
        riders += 1;
        if (p.role === 'survivor' && !p.infected && p.grounded && p.mode === 'normal') p.x += nx - prevX;
      }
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
    for (const pad of this.pads) {
      if (pad.state === 'active') {
        let n = 0;
        let rider: PlayerState | null = null;
        for (const p of this.players) {
          if (p.support?.onKind === 'pad' && p.support.onId === pad.id) {
            n += 1;
            rider = rider ?? p;
          }
        }
        if (n > 0) {
          const tt = OBJECTS.PAD_SINK_TIME[clamp(n, 1, OBJECTS.PAD_MAX_RIDERS)];
          pad.remaining -= dt * (OBJECTS.PAD_SINK_TIME[1] / tt);
          if (pad.remaining <= 0) {
            pad.remaining = 0;
            pad.state = 'sunk';
            pad.sunkT = OBJECTS.PAD_RESET;
            if (rider) {
              this.emitNoise('splash', rider.x, rider.z, SURV.RIPPLE_SPLASH, 'pad', 'splash', rider.pid);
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
        for (const p of this.players) {
          if (p.support?.onKind === 'tile' && p.support.onId === t.id) {
            t.state = 'triggered';
            t.timer = OBJECTS.TILE_TRIGGER_DELAY;
            break;
          }
        }
      } else if (t.state === 'triggered') {
        t.timer -= dt;
        if (t.timer <= 0) {
          t.state = 'gone';
          t.timer = OBJECTS.TILE_RESET;
          for (const p of this.players) {
            if (p.support?.onKind === 'tile' && p.support.onId === t.id) {
              this.emitNoise('ripple', p.x, p.z, SURV.RIPPLE_FALL_TILE, 'collapse', 'shallow', p.pid);
              this.emitEvent({ type: 'tileFall', x: t.x, z: t.z });
              break;
            }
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

  // ───────── 玩家（v1.6：多逃生者 / 感染局） ─────────
  private updatePlayer(p: PlayerState, dt: number, input: InputState): void {
    if (p.role !== 'survivor' || p.infected || p.escaped) return;
    if (p.mode === 'caught') {
      p.caughtTimer -= dt;
      if (p.caughtTimer <= 0) {
        if (this.multiplayer) this.convertToInfected(p);
        else this.respawnAtCheckpoint(p);
      }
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
        p.support = this.lookupSurface(p.x, p.z, p.y);
        this.syncSurfaceFields(p);
        this.emitNoise('splash', p.x, p.z, SURV.RIPPLE_SPLASH, 'slide', 'splash', p.pid);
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
        p.support = s;
        this.syncSurfaceFields(p);
      }
      return;
    }

    // 普通状态
    // 1) 投掷诱饵
    if (input.throwRequested) this.tryThrowDecoy(p, input);
    // 2) 跳跃（v1.4：水里也可从池底起跳——跳高 1.2m 越过 1.10m 的池底→平台落差）
    if (input.jumpRequested && p.grounded) {
      const s = this.lookupSurface(p.x, p.z, p.y);
      if (s) {
        p.grounded = false;
        p.vy = SURV.JUMP_V0;
        if (p.support?.onKind === 'slab' && p.support.onId) {
          const sb = this.slabs.find((x) => x.id === p.support?.onId);
          if (sb) p.vx += sb.vx; // GDD：起跳继承石板水平速度
        }
      }
    }

    if (!p.grounded) {
      this.updateAir(p, dt, input);
    } else {
      this.updateGround(p, dt, input);
    }

    // 3) 落地/地面后的统一结算
    if (this.status !== 'playing') return;
    if (p.mode !== 'normal') return;
    if (!p.grounded) {
      // 空中不允许闸门读条
      if (p.pid === this.localPid && this.gate.progress > 0) {
        this.gate.progress = 0;
        this.gate.holding = false;
      }
      this.updateNoise(p, dt, 'none');
      return;
    }
    this.postNormal(p, dt, input);
  }

  private tryThrowDecoy(p: PlayerState, input: InputState): void {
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
    const proj: DecoyProjectile = { sx: p.x, sz: p.z, tx: lx, tz: lz, t: 0, dur: SURV.DECOY_FLIGHT, pid: p.pid };
    this.decoyProjectiles.push(proj);
    this.emitEvent({ type: 'decoyThrow', x: p.x, z: p.z, pid: p.pid });
  }

  private updateGround(p: PlayerState, dt: number, input: InputState): void {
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
    if (this.groundAllowed(p, nx, p.z)) p.x = nx;
    else p.vx = 0;
    const nz = p.z + p.vz * dt;
    if (this.groundAllowed(p, p.x, nz)) p.z = nz;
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

  private groundAllowed(p: PlayerState, nx: number, nz: number): boolean {
    if (this.gateBlocks(p.x, nx, p.z)) return false;
    // 联机：逃生者之间软碰撞（避免完全重叠）
    if (this.multiplayer && this.blockedByOtherPlayer(p, nx, nz)) return false;
    const s = rawLookup(nx, nz);
    if (!s) return false;
    if (s.height - p.y > SURV.STEP_UP) return false;
    return true;
  }

  private airAllowed(p: PlayerState, nx: number, nz: number): boolean {
    if (this.gateBlocks(p.x, nx, p.z)) return false;
    const s = rawLookup(nx, nz);
    if (!s) return false;
    if (s.height - p.y > SURV.STEP_UP) return false;
    return true;
  }

  private blockedByOtherPlayer(p: PlayerState, nx: number, nz: number): boolean {
    for (const q of this.players) {
      if (q === p || q.role !== 'survivor' || q.infected || q.escaped) continue;
      if (Math.hypot(q.x - nx, q.z - nz) < 0.55) return true;
    }
    return false;
  }

  /** 闸门关闭时不可越过闸门线；开启后仅门洞（z∈door）可通过 */
  private gateBlocks(fromX: number, toX: number, z: number): boolean {
    const L = GATE.lineX;
    const crosses = (fromX < L && toX >= L) || (fromX >= L && toX < L) || (fromX === L && Math.abs(toX - L) > 1e-9);
    if (!crosses) return false;
    if (!this.gate.opened) return true;
    return !(z >= GATE.doorZ0 && z <= GATE.doorZ1);
  }

  private updateAir(p: PlayerState, dt: number, input: InputState): void {
    const g = SURV.JUMP_G;
    const prevY = p.y;
    // v1.4.1 空中操舵：原地起跳时（贴平台立柱会把 vx/vz 清零，起跳瞬间无水平速度）
    // 若空中不读移动输入，就只会原地垂直起落、无法越上平台边缘。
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
    if (this.airAllowed(p, nx, p.z)) p.x = nx;
    else p.vx = 0;
    const nz = p.z + p.vz * dt;
    if (this.airAllowed(p, p.x, nz)) p.z = nz;
    else p.vz = 0;
    p.distance += Math.hypot(p.vx, p.vz) * dt;

    // v1.4 真实水体：向下穿过水面（−0.20）→ 落水水花 14m + 入水阻尼（水平 ×0.5、下沉限速 2.0m/s）
    const sW = this.lookupSurface(p.x, p.z, p.y);
    const overWater = !!sW && sW.type === 'shallow';
    if (overWater && p.vy < 0) {
      if (prevY > WATER_LEVEL && p.y <= WATER_LEVEL) {
        this.emitNoise('splash', p.x, p.z, SURV.RIPPLE_SPLASH, 'splash', 'splash', p.pid);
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
          this.emitNoise('ripple', p.x, p.z, SURV.RIPPLE_SHALLOW, 'water', 'shallow', p.pid);
        }
      }
    }
  }

  private updateNoise(p: PlayerState, dt: number, key: 'none' | 'shallow' | 'run' | 'walk'): void {
    if (key !== p.noiseKey) {
      p.noiseKey = key;
      p.noiseTimer = key === 'none' ? 0 : 0.06;
    }
    if (key === 'none') return;
    p.noiseTimer -= dt;
    if (p.noiseTimer > 0) return;
    if (key === 'shallow') {
      this.emitNoise('ripple', p.x, p.z, SURV.RIPPLE_SHALLOW, 'water', 'shallow', p.pid);
      p.noiseTimer = SURV.RIPPLE_INTERVAL_SHALLOW;
    } else if (key === 'run') {
      this.emitNoise('footstep', p.x, p.z, SURV.FOOTSTEP_RUN_RADIUS, 'footstep', undefined, p.pid);
      p.noiseTimer = SURV.FOOTSTEP_RUN_INTERVAL;
    } else {
      // v1.4：3.5 步行 → 干地弱脚步 9m
      this.emitNoise('footstep', p.x, p.z, SURV.FOOTSTEP_WALK_RADIUS, 'footstep', undefined, p.pid);
      p.noiseTimer = SURV.FOOTSTEP_WALK_INTERVAL;
    }
  }

  private postNormal(p: PlayerState, dt: number, input: InputState): void {
    const s = this.lookupSurface(p.x, p.z, p.y);
    if (!s) return; // 兜底：脚下无可站面（理论上不会发生）
    p.support = s;
    this.syncSurfaceFields(p);

    // 移动噪音（v1.4：水中移动水纹 11m（静步也发）；干地疾跑脚步 13m、步行 3.5 弱脚步 9m；干地静步无声）
    const spd = Math.hypot(p.vx, p.vz);
    let key: 'none' | 'shallow' | 'run' | 'walk' = 'none';
    if (spd > 0.35) {
      if (s.type === 'shallow') key = 'shallow';
      else if (p.sprinting) key = 'run';
      else if (!input.wantQuiet) key = 'walk';
    }
    this.updateNoise(p, dt, key);

    // 塌陷方砖：踩上即进入 0.6s 倒计时
    if (s.onKind === 'tile' && s.onId) {
      const t = this.tiles.find((x) => x.id === s.onId);
      if (t && t.state === 'solid') {
        t.state = 'triggered';
        t.timer = OBJECTS.TILE_TRIGGER_DELAY;
      }
    }

    // 钥匙拾取（1.2m 自动，团队共享进度）
    for (const k of this.chosenKeys) {
      if (k.picked) continue;
      if (Math.abs(k.def.y - p.y) <= 0.6 && Math.hypot(k.def.x - p.x, k.def.z - p.z) <= SURV.KEY_PICK_RADIUS) {
        k.picked = true;
        this.teamKeys += 1;
        for (const q of this.players) q.keyCount = this.teamKeys;
        this.emitEvent({
          type: 'pickup',
          x: k.def.x,
          z: k.def.z,
          value: k.def.id,
          pid: p.pid,
          text: `钥匙 ${this.teamKeys}/3 · ${k.def.label}`,
        });
      }
    }

    // 检查点：到达 CHECKPOINTS 坐标触发半径内即记录（顺序推进）
    for (const cp of CHECKPOINTS) {
      if (cp.id <= p.checkpoint || cp.triggerR <= 0) continue;
      if (Math.hypot(p.x - cp.x, p.z - cp.z) <= cp.triggerR) {
        p.checkpoint = cp.id;
        this.emitEvent({ type: 'checkpoint', value: cp.id, pid: p.pid, text: `检查点 ${cp.id} 已记录 · ${cp.name}` });
        break;
      }
    }

    // 滑梯触发（SL1：B3 塔顶；SL2：C2 泵架）
    const raw = rawLookup(p.x, p.z);
    if (raw) {
      for (let i = 0; i < SLIDES.length; i++) {
        const sl = SLIDES[i];
        if (raw.zone.id === sl.triggerZone && Math.hypot(p.x - sl.startX, p.z - sl.startZ) <= sl.triggerRadius) {
          this.startSlide(p, i);
          return;
        }
      }
    }

    // 弹跳板触发
    if (s.onKind === 'bounce' && s.onId) {
      this.startBounce(p, s.onId);
      return;
    }
  }

  /** 闸门读条与穿门逃出（每帧一次，多逃生者共享进度） */
  private updateGate(dt: number, inputs: Record<number, InputState>): void {
    if (this.gate.opened) {
      this.gate.holding = false;
    } else {
      let anyHolding = false;
      for (const p of this.players) {
        if (p.role !== 'survivor' || p.infected || p.escaped) continue;
        if (p.mode !== 'normal' || !p.grounded) continue;
        if (!inRect(p.x, p.z, GATE.interact)) continue;
        const inp = inputs[p.pid];
        if (!inp?.interactHeld) continue;
        if (p.keyCount >= 3) {
          anyHolding = true;
        } else if (p.pid === this.localPid || !this.multiplayer) {
          this.gateHintT -= dt;
          if (this.gateHintT <= 0) {
            this.gateHintT = SURV.GATE_HINT_INTERVAL;
            this.toast(`还差 ${3 - p.keyCount} 把钥匙，闸门读条无效`);
          }
        }
      }
      if (anyHolding) {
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
      }
    }

    // 穿门逃出
    if (this.gate.opened) {
      for (const p of this.players) {
        if (p.role !== 'survivor' || p.infected || p.escaped) continue;
        if (p.mode === 'normal' && p.x >= GATE.exitX) {
          this.finishEscaped(p);
          if (this.status !== 'playing') return;
        }
      }
    }
  }

  private startSlide(p: PlayerState, idx: number): void {
    p.mode = 'slide';
    p.slideT = 0;
    p.slideIdx = idx;
    p.vx = p.vz = p.vy = 0;
    p.grounded = true;
    p.noiseKey = 'none';
    p.noiseTimer = 0;
    this.emitEvent({ type: 'slideStart', x: p.x, z: p.z, value: idx, pid: p.pid });
  }

  private startBounce(p: PlayerState, id: string): void {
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
    p.noiseKey = 'none';
    p.noiseTimer = 0;
    this.emitEvent({ type: 'bounce', x: pad.x, z: pad.z, value: this.bouncePads.indexOf(pad) + 1, pid: p.pid });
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
        pid: d.pid,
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
        pid: d.pid,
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
    pid?: number,
  ): void {
    const ev: SimEvent = { type, x, z, radius, source, level, pid };
    this.emitEvent(ev);
    this.onNoise(ev);
  }

  /** 怪物听见的声源（水纹/脚步/诱饵/闸门）。规则见 GDD §5.3 / §7.1；v1.6 对每个 AI 怪物生效 */
  private onNoise(ev: SimEvent): void {
    if (this.status !== 'playing') return;
    if (ev.source === 'monster' || ev.source === 'fire') return;
    if (ev.x === undefined || ev.z === undefined) return;
    for (const m of this.monsters) {
      if (m.ownerPid !== null) continue; // 人类怪物不受 AI 听觉驱动
      if (m.state === 'hidden' || m.state === 'windup' || m.state === 'dash' || m.state === 'recover') continue;
      const dist = Math.hypot(ev.x - m.x, ev.z - m.z);
      if (m.secondary) {
        // 次级怪 AI：只对近处水声/脚步起反应
        if (ev.source === 'gate' || ev.source === 'decoy') continue;
        const hearR = Math.min(ev.radius ?? 0, 22);
        if (dist <= hearR) {
          m.state = 'chase';
          m.lastKnownX = ev.x;
          m.lastKnownZ = ev.z;
          m.targetPid = ev.pid ?? -1;
          m.lostT = 0;
        }
        continue;
      }

      // 闸门读条声：全场可听（不依赖距离）
      if (ev.source === 'gate') {
        const tgt = m.targetPid >= 0 ? this.players[m.targetPid] : null;
        const seeing =
          !!tgt &&
          !tgt.infected &&
          !tgt.escaped &&
          tgt.mode !== 'caught' &&
          Math.hypot(tgt.x - m.x, tgt.z - m.z) <= MONSTER.VISION_RANGE &&
          this.los(m.x, m.z, tgt.x, tgt.z);
        if (m.state === 'chase' && seeing) continue;
        this.monsterInvestigate(m, GATE.noisePos.x, GATE.noisePos.z, MONSTER.INVESTIGATE_GATE);
        continue;
      }

      // 诱饵：只调查落点，不触发“近距追击”
      if (ev.source === 'decoy') {
        if (dist <= (ev.radius ?? 0)) {
          const look = ev.level ? MONSTER.INVESTIGATE_DECOY_WATER : MONSTER.INVESTIGATE_DECOY_DRY;
          this.monsterInvestigate(m, ev.x, ev.z, look);
        }
        continue;
      }

      // 干地脚步：弱提示，只调查
      if (ev.source === 'footstep') {
        if (dist <= (ev.radius ?? 0)) {
          const look = (ev.radius ?? 0) >= SURV.FOOTSTEP_RUN_RADIUS ? MONSTER.INVESTIGATE_FOOTSTEP : 1.8;
          this.monsterInvestigate(m, ev.x, ev.z, look);
        }
        continue;
      }

      // 水纹/落水：≤28m 有效；距声源 ≤15m（v1.4 NEAR_RIPPLE_CHASE=15）→ 直觉精确追出声点，否则只调查
      const hearRadius = Math.min(ev.radius ?? 0, MONSTER.SONAR_RANGE);
      if (dist <= hearRadius) {
        if (dist <= MONSTER.NEAR_RIPPLE_CHASE) {
          this.monsterChaseTo(m, ev.x, ev.z, ev.pid);
        } else {
          this.monsterInvestigate(m, ev.x, ev.z, MONSTER.INVESTIGATE_WATER);
        }
      }
    }
  }

  // ───────── 怪物 AI / 人类怪物 / 感染（v1.6 多人感染局） ─────────
  private activeSurvivors(): PlayerState[] {
    return this.players.filter((p) => p.role === 'survivor' && !p.infected && !p.escaped && p.mode !== 'caught');
  }

  private nearestSurvivor(m: MonsterState, maxDist: number, needLos: boolean): PlayerState | null {
    let best: PlayerState | null = null;
    let bestD = maxDist;
    for (const p of this.activeSurvivors()) {
      const d = Math.hypot(p.x - m.x, p.z - m.z);
      if (d > bestD) continue;
      if (needLos && !this.los(m.x, m.z, p.x, p.z)) continue;
      best = p;
      bestD = d;
    }
    return best;
  }

  private findMeleeVictim(m: MonsterState, range: number = MONSTER.MELEE_RANGE): PlayerState | null {
    let best: PlayerState | null = null;
    let bestD = range;
    for (const p of this.activeSurvivors()) {
      if (p.y > MONSTER.MELEE_MAX_Y) continue;
      const d = Math.hypot(p.x - m.x, p.z - m.z);
      if (d <= bestD) {
        best = p;
        bestD = d;
      }
    }
    return best;
  }

  private resetMonsterToPatrol(m: MonsterState = this.monster): void {
    if (m.secondary) return;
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

  private spawnMonster(m: MonsterState = this.monster): void {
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
    const owner = m.ownerPid !== null ? this.players[m.ownerPid] : null;
    const text = owner
      ? `怪物玩家「${owner.name}」入场了（0:30 前不会攻击）`
      : '池底传来水声……它入场了（0:30 前不会攻击）';
    this.emitEvent({ type: 'monsterEnter', x: m.x, z: m.z, text });
  }

  /** 兼容旧接口：怪物[0] 是否看见 pid（默认本地玩家） */
  monsterCanSee(pid?: number): boolean {
    const m = this.monster;
    const p = pid !== undefined ? this.players[pid] : this.player;
    if (!p) return false;
    if (m.state === 'hidden' || p.mode === 'caught' || p.infected || p.escaped || this.status !== 'playing') return false;
    const dist = Math.hypot(p.x - m.x, p.z - m.z);
    if (dist > MONSTER.VISION_RANGE) return false;
    return this.los(m.x, m.z, p.x, p.z);
  }

  private los(x1: number, z1: number, x2: number, z2: number): boolean {
    return hasLineOfSight(x1, z1, x2, z2);
  }

  private monsterInvestigate(m: MonsterState, x: number, z: number, look: number): void {
    if (m.state === 'hidden' || m.state === 'windup' || m.state === 'dash' || m.state === 'recover') return;
    if (m.ownerPid !== null) return; // 人类怪物自行判断，不受声纹 AI 摆布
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

  private monsterChaseTo(m: MonsterState, x: number, z: number, targetPid?: number): void {
    if (m.state === 'hidden' || m.state === 'windup' || m.state === 'dash' || m.state === 'recover') return;
    if (m.state !== 'chase') {
      m.state = 'chase';
      m.path = [];
      m.pathI = 0;
      m.repathT = 0;
    }
    m.lastKnownX = x;
    m.lastKnownZ = z;
    if (targetPid !== undefined) m.targetPid = targetPid;
    m.lostT = 0;
  }

  private ensurePathTo(m: MonsterState, tx: number, tz: number, interval: number): void {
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
  private followPath(m: MonsterState, dt: number): boolean {
    if (m.pathI >= m.path.length) return true;
    const target = m.path[m.pathI];
    const dx = target.x - m.x;
    const dz = target.z - m.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) {
      m.pathI += 1;
      return m.pathI >= m.path.length;
    }
    const speed = this.monsterSpeedAt(m.x, m.z) * (m.secondary ? 0.9 : 1);
    const step = Math.min(d, speed * dt);
    const nx = m.x + (dx / d) * step;
    const nz = m.z + (dz / d) * step;
    if (monsterPassable(nx, nz)) {
      m.x = nx;
      m.z = nz;
      m.yaw = Math.atan2(dz, dx);
      m.isMoving = true;
      this.monsterMoveNoise(m, dt, speed);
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

  private monsterMoveNoise(m: MonsterState, dt: number, speed: number): void {
    if (m.secondary) {
      m.dripT -= dt;
      if (m.dripT <= 0) {
        m.dripT = 0.45;
        this.emitEvent({
          type: 'ripple',
          x: m.x,
          z: m.z,
          radius: 10,
          source: 'monster',
          level: 'shallow',
          pid: m.ownerPid ?? undefined,
          data: { drip: true, secondary: true },
        });
      }
      return;
    }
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
   * 主动技能「声呐」（v1.4/v1.6）：从怪物位置 ping，15m 内无视遮挡获得一名逃生者精确轮廓 2s；
   * 冷却 30s。AI 在驻点停留 / 调查到位凝视时冷却一好就放；人类怪物由玩家按钮触发。
   */
  private tryCastSonar(m: MonsterState): void {
    if (m.sonarCd > 0) return;
    m.sonarCd = MONSTER.SONAR_CD;
    let target: PlayerState | null = null;
    if (this.status === 'playing') {
      let bestD: number = MONSTER.SONAR_REVEAL_RANGE;
      for (const p of this.activeSurvivors()) {
        const d = Math.hypot(p.x - m.x, p.z - m.z);
        if (d <= bestD) {
          bestD = d;
          target = p;
        }
      }
    }
    const hit = !!target;
    this.emitEvent({
      type: 'sonar',
      x: m.x,
      z: m.z,
      source: 'monster',
      value: hit ? 1 : 0,
      pid: m.ownerPid ?? undefined,
      targetPid: target?.pid,
    });
    if (target) {
      m.revealT = MONSTER.SONAR_REVEAL_TIME;
      m.sonarTargetPid = target.pid;
      m.lastKnownX = target.x;
      m.lastKnownZ = target.z;
      m.targetPid = target.pid;
      m.lostT = 0;
      if (m.state !== 'chase') {
        m.state = 'chase';
        m.path = [];
        m.pathI = 0;
        m.repathT = 0;
      }
    }
  }

  /** 每帧更新所有怪物：AI / 人类怪物 / 次级怪 */
  private updateMonsters(dt: number, inputs: Record<number, InputState>): void {
    for (const m of this.monsters) {
      if (m.ownerPid === null) {
        this.updateMonsterAI(m, dt);
      } else {
        this.updateHumanMonster(m, dt, inputs[m.ownerPid] ?? emptyInput());
      }
    }
  }

  // 兼容旧名字（单测/调试直接调用）
  private updateMonster(dt: number): void {
    this.updateMonsters(dt, {});
  }

  private updateMonsterAI(m: MonsterState, dt: number): void {
    if (m.secondary) {
      this.updateSecondaryAI(m, dt);
      return;
    }
    if (m.state === 'hidden') {
      if (this.elapsed >= ROUND.MONSTER_SPAWN_AT) this.spawnMonster(m);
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

      const victim = this.findMeleeVictim(m, MONSTER.POUNCE_HIT_RADIUS);
      if (this.status === 'playing' && victim) {
        // v1.5（Q34-B）：扑抓命中只拉近身位，不造成伤害；普攻才是唯一伤害来源
        this.pouncePull(m, victim);
        m.dashT = 0;
        m.state = 'recover';
        m.recoverT = MONSTER.POUNCE_MISS_RECOVER;
        this.emitEvent({
          type: 'pull',
          x: victim.x,
          z: victim.z,
          pid: victim.pid,
          targetPid: victim.pid,
          text: '被它拽进水里了！快游开上岸（它下次普攻才会抓人）',
        });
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
        const seen = this.nearestSurvivor(m, MONSTER.VISION_RANGE, true);
        if (seen) {
          // v1.5 修复：recover 中调用 monsterChaseTo 会被自身状态守卫挡掉 → 显式转入 chase
          m.state = 'chase';
          m.lastKnownX = seen.x;
          m.lastKnownZ = seen.z;
          m.targetPid = seen.pid;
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
    const seen = this.nearestSurvivor(m, MONSTER.VISION_RANGE, true); // 仅 2.5m 内 + 视线通
    const revTarget =
      m.revealT > 0 && m.sonarTargetPid >= 0 && this.players[m.sonarTargetPid]
        ? this.players[m.sonarTargetPid]
        : null;
    const revealed =
      revTarget && !revTarget.infected && !revTarget.escaped && revTarget.mode !== 'caught' ? revTarget : null;
    const p: PlayerState | null = seen ?? revealed;
    if (p) {
      if (m.state !== 'chase') {
        m.state = 'chase';
        m.path = [];
        m.pathI = 0;
        m.repathT = 0;
      }
      m.lastKnownX = p.x;
      m.lastKnownZ = p.z;
      m.targetPid = p.pid;
      m.lostT = 0;
    }

    if (m.state === 'patrol') {
      if (m.dwellT > 0) {
        if (m.sonarCd <= 0) {
          this.tryCastSonar(m);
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
      this.ensurePathTo(m, post.x, post.z, 0.6);
      const arrived = this.followPath(m, dt);
      if (arrived || Math.hypot(post.x - m.x, post.z - m.z) < 0.45) {
        m.dwellT = PATROL_DWELL;
      }
      return;
    }

    if (m.state === 'investigate') {
      if (m.lookLeft > 0) {
        if (m.sonarCd <= 0) {
          this.tryCastSonar(m);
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
      this.ensurePathTo(m, m.invX, m.invZ, 0.6);
      const arrived = this.followPath(m, dt);
      if (arrived || Math.hypot(m.invX - m.x, m.invZ - m.z) < 0.6) {
        m.lookLeft = m.lookTime;
      }
      return;
    }

    if (m.state === 'chase') {
      if (!seen && !revealed) {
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
      const tgt = p ?? (m.targetPid >= 0 ? this.players[m.targetPid] ?? null : null);
      if (p) {
        m.yaw = Math.atan2(p.z - m.z, p.x - m.x);
      }
      this.ensurePathTo(m, m.lastKnownX, m.lastKnownZ, 0.5);
      this.followPath(m, dt);

      // 普攻判定（v1.5：唯一造成伤害的攻击；水边 2.6m 内够到岸上/平台上、3m 高台不可及）
      if (this.elapsed >= ROUND.MONSTER_FREE_ATTACK_AT && m.meleeCd <= 0) {
        const victim = this.findMeleeVictim(m);
        if (victim) {
          m.meleeCd = MONSTER.MELEE_CD;
          this.emitEvent({ type: 'melee', x: m.x, z: m.z, targetPid: victim.pid });
          this.handleCaught(victim);
          return;
        }
      }

      // 扑抓判定（只拉近身位，不造成伤害）
      if (this.elapsed >= ROUND.MONSTER_FREE_ATTACK_AT && m.cooldown <= 0) {
        let best: PlayerState | null = null;
        let bestD: number = MONSTER.POUNCE_RANGE;
        for (const q of this.activeSurvivors()) {
          const dx = q.x - m.x;
          const dz = q.z - m.z;
          const d = Math.hypot(dx, dz);
          if (d <= 1e-6 || d > bestD) continue;
          const ang = Math.atan2(dz, dx);
          const diff = Math.abs(normAngle(ang - m.yaw));
          if (diff <= MONSTER.POUNCE_HALF_ANGLE && this.los(m.x, m.z, q.x, q.z)) {
            best = q;
            bestD = d;
          }
        }
        if (best) {
          const ang = Math.atan2(best.z - m.z, best.x - m.x);
          m.state = 'windup';
          m.windupT = MONSTER.POUNCE_WINDUP;
          m.yaw = ang;
          m.isMoving = false;
          this.emitEvent({ type: 'windup', x: m.x, z: m.z });
        }
      }
      void tgt;
    }
  }

  /** 次级怪 AI（被感染者掉线/由 AI 接管时）：直线追最近逃生者 + 贴身 0.4s 抓取 */
  private updateSecondaryAI(m: MonsterState, dt: number): void {
    m.cooldown = Math.max(0, m.cooldown - dt);
    m.sonarCd = Math.max(0, m.sonarCd - dt);
    if (m.revealT > 0) m.revealT = Math.max(0, m.revealT - dt);
    m.isMoving = false;
    if (m.stunT > 0) {
      m.stunT -= dt;
      return;
    }
    m.repathT -= dt;
    const target = this.nearestSurvivor(m, 34, false);
    if (!target) {
      m.grabT = 0;
      m.grabPid = -1;
      return;
    }
    m.yaw = Math.atan2(target.z - m.z, target.x - m.x);
    const dist = Math.hypot(target.x - m.x, target.z - m.z);
    if (dist <= 1.8 && target.y <= MONSTER.MELEE_MAX_Y) {
      if (m.grabPid === target.pid) m.grabT += dt;
      else {
        m.grabPid = target.pid;
        m.grabT = 0;
      }
      if (m.grabT >= 0.4) {
        m.grabT = 0;
        m.grabPid = -1;
        m.stunT = 0.8;
        this.emitEvent({ type: 'melee', x: m.x, z: m.z, targetPid: target.pid });
        this.handleCaught(target);
      }
      return;
    }
    m.grabT = 0;
    m.grabPid = -1;
    this.ensurePathTo(m, target.x, target.z, 0.5);
    this.followPath(m, dt);
    if (m.sonarCd <= 0) this.tryCastSonar(m);
  }

  /** 人类怪物（初始怪 / 次级怪）输入驱动 */
  private updateHumanMonster(m: MonsterState, dt: number, input: InputState): void {
    if (m.state === 'hidden') {
      if (this.elapsed >= ROUND.MONSTER_SPAWN_AT) this.spawnMonster(m);
      return;
    }
    m.cooldown = Math.max(0, m.cooldown - dt);
    m.meleeCd = Math.max(0, m.meleeCd - dt);
    m.sonarCd = Math.max(0, m.sonarCd - dt);
    if (m.revealT > 0) m.revealT = Math.max(0, m.revealT - dt);
    if (m.stunT > 0) {
      m.stunT -= dt;
      m.isMoving = false;
      return;
    }
    m.isMoving = false;

    if (input.sonarRequested && m.sonarCd <= 0) this.tryCastSonar(m);

    // 扑抓前摇
    if (m.state === 'windup') {
      m.windupT -= dt;
      if (m.windupT <= 0) {
        m.state = 'dash';
        m.dashT = MONSTER.POUNCE_DASH;
        m.dashDirX = Math.cos(m.yaw);
        m.dashDirZ = Math.sin(m.yaw);
        this.emitEvent({ type: 'pounceDash', x: m.x, z: m.z, pid: m.ownerPid ?? undefined });
      }
      return;
    }
    // 扑抓冲刺
    if (m.state === 'dash') {
      const dtEff = Math.min(dt, m.dashT);
      const step = MONSTER.POUNCE_DASH_SPEED * dtEff;
      const nx = m.x + m.dashDirX * step;
      if (monsterPassable(nx, m.z)) m.x = nx;
      const nz = m.z + m.dashDirZ * step;
      if (monsterPassable(m.x, nz)) m.z = nz;
      m.dashT -= dt;
      m.isMoving = true;
      const victim = this.findMeleeVictim(m, MONSTER.POUNCE_HIT_RADIUS);
      if (this.status === 'playing' && victim) {
        this.pouncePull(m, victim);
        m.dashT = 0;
        m.state = 'recover';
        m.recoverT = MONSTER.POUNCE_MISS_RECOVER;
        this.emitEvent({
          type: 'pull',
          x: victim.x,
          z: victim.z,
          pid: victim.pid,
          targetPid: victim.pid,
          text: '被它拽进水里了！快游开上岸（它下次普攻才会抓人）',
        });
        return;
      }
      if (m.dashT <= 0) {
        m.dashT = 0;
        m.state = 'recover';
        m.recoverT = MONSTER.POUNCE_MISS_RECOVER;
        this.emitEvent({ type: 'pounceMiss', x: m.x, z: m.z, pid: m.ownerPid ?? undefined });
      }
      return;
    }
    if (m.state === 'recover') {
      m.recoverT -= dt;
      if (m.recoverT <= 0) {
        m.cooldown = MONSTER.POUNCE_CD;
        m.state = 'patrol';
      }
      return;
    }

    // 移动（仅水网，轴分离贴墙滑动）
    const speed = this.monsterSpeedAt(m.x, m.z) * (m.secondary ? 0.9 : 1);
    const len = Math.hypot(input.dirX, input.dirZ);
    const moving = len > 0.05;
    if (moving) {
      const dx = input.dirX / len;
      const dz = input.dirZ / len;
      const step = speed * dt;
      const nx = m.x + dx * step;
      if (monsterPassable(nx, m.z)) m.x = nx;
      const nz = m.z + dz * step;
      if (monsterPassable(m.x, nz)) m.z = nz;
      m.yaw = Math.atan2(dz, dx);
      m.isMoving = true;
      m.state = 'chase';
      this.monsterMoveNoise(m, dt, speed);
    } else if (m.state === 'chase') {
      m.state = 'patrol';
    }

    if (m.secondary) {
      // 次级怪：无扑抓、无普攻；1.8m 贴身持续 0.4s 抓取，成功自身硬直 0.8s
      let near: PlayerState | null = null;
      let nd = 1.8;
      for (const p of this.activeSurvivors()) {
        if (p.y > MONSTER.MELEE_MAX_Y) continue;
        const d = Math.hypot(p.x - m.x, p.z - m.z);
        if (d <= nd) {
          nd = d;
          near = p;
        }
      }
      if (near && (moving || input.interactHeld || input.meleeRequested || input.pounceRequested)) {
        if (m.grabPid === near.pid) m.grabT += dt;
        else {
          m.grabPid = near.pid;
          m.grabT = 0;
        }
        if (m.grabT >= 0.4) {
          m.grabT = 0;
          m.grabPid = -1;
          m.stunT = 0.8;
          this.emitEvent({ type: 'melee', x: m.x, z: m.z, pid: m.ownerPid ?? undefined, targetPid: near.pid });
          this.handleCaught(near);
        }
      } else {
        m.grabT = 0;
        m.grabPid = -1;
      }
      return;
    }

    // 初始怪：普攻（2.6m 唯一抓人手段） + 扑抓（拉近身位）
    if (this.elapsed >= ROUND.MONSTER_FREE_ATTACK_AT) {
      if ((input.meleeRequested || input.interactHeld) && m.meleeCd <= 0) {
        const victim = this.findMeleeVictim(m);
        if (victim) {
          m.meleeCd = MONSTER.MELEE_CD;
          this.emitEvent({ type: 'melee', x: m.x, z: m.z, pid: m.ownerPid ?? undefined, targetPid: victim.pid });
          this.handleCaught(victim);
          return;
        }
      }
      if (input.pounceRequested && m.cooldown <= 0) {
        const aimYaw = input.aimYaw ?? 0;
        const dirX = -Math.sin(aimYaw);
        const dirZ = -Math.cos(aimYaw);
        m.yaw = Math.atan2(dirZ, dirX);
        m.state = 'windup';
        m.windupT = MONSTER.POUNCE_WINDUP;
        m.cooldown = MONSTER.POUNCE_CD;
        this.emitEvent({ type: 'windup', x: m.x, z: m.z, pid: m.ownerPid ?? undefined });
      }
    }
  }

  /**
   * v1.5：扑抓命中只拉近身位（不造成伤害）。
   * 把逃生者沿连线拉到距怪物 MONSTER.PULL_DIST 的最近可站水面（通常直接落水），
   * 并给一段普攻宽限（PULL_GRACE）作为逃生者挣脱窗口。
   */
  private pouncePull(m: MonsterState, p: PlayerState): void {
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
        p.support = this.lookupSurface(p.x, p.z, p.y);
        this.syncSurfaceFields(p);
        this.emitNoise('splash', p.x, p.z, SURV.RIPPLE_SPLASH, 'splash', 'splash', p.pid);
      }
    }
    m.meleeCd = Math.max(m.meleeCd, MONSTER.PULL_GRACE);
  }

  private handleCaught(victim: PlayerState): void {
    const p = victim;
    if (p.mode === 'caught' || p.infected || p.escaped) return;
    p.mode = 'caught';
    p.caughtTimer = this.multiplayer ? 5.0 : SURV.CAUGHT_DURATION;
    p.vx = p.vz = p.vy = 0;
    p.grounded = true;
    p.sprinting = false;
    p.caughtCount += 1;
    p.decoys = 0; // 被抓时身上的诱饵作废（GDD §4.6）
    p.noiseKey = 'none';
    p.noiseTimer = 0;
    this.gate.progress = 0;
    this.gate.holding = false;
    this.gate.noiseT = 0;
    this.emitEvent({
      type: 'caught',
      x: p.x,
      z: p.z,
      pid: p.pid,
      targetPid: p.pid,
      text: this.multiplayer ? `${p.name} 被抓住了……正在被拖入水底` : '被池底的东西抓住了……返回检查点',
    });
    if (!this.multiplayer) {
      this.decoyProjectiles = [];
      this.resetMonsterToPatrol();
    } else {
      this.decoyProjectiles = this.decoyProjectiles.filter((d) => d.pid !== p.pid);
    }
  }

  private nearestMonsterSpot(x: number, z: number): { x: number; z: number } {
    if (monsterPassable(x, z)) return { x, z };
    for (let r = 0.5; r <= 16; r += 0.5) {
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const cx = x + Math.cos(a) * r;
        const cz = z + Math.sin(a) * r;
        if (monsterPassable(cx, cz)) return { x: cx, z: cz };
      }
    }
    return { x: MONSTER_SPAWN.x, z: MONSTER_SPAWN.z };
  }

  /** 感染局：逃生者被吞没后变成次级怪（-10% 速度、无扑抓、贴身 0.4s 抓取、声呐、10m 滴水声） */
  private convertToInfected(p: PlayerState): void {
    if (p.infected || p.role !== 'survivor') return;
    p.infected = true;
    p.mode = 'normal';
    p.caughtTimer = 0;
    p.vx = p.vz = p.vy = 0;
    p.sprinting = false;
    p.decoys = 0;
    const spot = this.nearestMonsterSpot(p.x, p.z);
    p.x = spot.x;
    p.z = spot.z;
    p.y = POOL_FLOOR;
    p.grounded = true;
    p.support = this.lookupSurface(p.x, p.z, p.y);
    this.syncSurfaceFields(p);
    const m = this.makeMonster(p.pid, true);
    m.x = spot.x;
    m.z = spot.z;
    m.state = 'patrol';
    m.stunT = 3.0; // 3.0s 原地僵直
    m.dwellT = 0;
    this.monsters.push(m);
    this.emitEvent({
      type: 'caught',
      x: spot.x,
      z: spot.z,
      pid: p.pid,
      targetPid: p.pid,
      text: `${p.name} 被感染了……变成次级怪（速度 -10%）`,
      data: { infected: true },
    });
    this.checkMultiEnd();
  }

  private checkMultiEnd(): void {
    if (!this.multiplayer || this.status !== 'playing') return;
    const survivors = this.players.filter((p) => p.role === 'survivor');
    if (survivors.length === 0) return;
    const pending = survivors.filter((p) => !p.escaped && !p.infected).length;
    if (pending > 0) return;
    const escaped = survivors.filter((p) => p.escaped).length;
    this.gate.holding = false;
    if (escaped > 0) {
      this.status = 'escaped';
      this.emitEvent({ type: 'escaped', text: `逃生方胜利 · 共 ${escaped} 人逃出 Level 37` });
    } else {
      this.status = 'infected';
      this.emitEvent({ type: 'timeout', text: '全员被感染 · 怪物方胜利' });
    }
  }

  private respawnAtCheckpoint(p: PlayerState): void {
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
    p.support = this.lookupSurface(p.x, p.z, p.y);
    this.syncSurfaceFields(p);
    p.noiseKey = 'none';
    p.noiseTimer = 0;
    this.decoyProjectiles = [];
    this.gate.progress = 0;
    this.gate.holding = false;
    this.emitEvent({
      type: 'respawn',
      x: p.x,
      z: p.z,
      pid: p.pid,
      text: '回到检查点 · 钥匙进度保留（计时不重置）',
    });
  }

  private finishEscaped(p?: PlayerState): void {
    if (!this.multiplayer) {
      this.status = 'escaped';
      this.gate.holding = false;
      this.emitEvent({ type: 'escaped', text: '你逃出了 Level 37', value: this.timeLeft });
      return;
    }
    const who = p ?? this.player;
    if (who.escaped) return;
    who.escaped = true;
    who.vx = who.vz = who.vy = 0;
    who.mode = 'normal';
    who.grounded = true;
    who.decoys = 0;
    who.noiseKey = 'none';
    this.emitEvent({ type: 'escaped', x: who.x, z: who.z, pid: who.pid, text: `${who.name} 逃出了 Level 37`, value: this.timeLeft });
    this.checkMultiEnd();
  }

  private finishTimeout(): void {
    if (this.status !== 'playing') return;
    this.status = 'timeout';
    this.gate.holding = false;
    this.emitEvent({ type: 'timeout', text: this.multiplayer ? '10:00 到点 · 未全员逃出，逃生方判负' : '10:00 到点 · 未穿过排水闸，判负' });
  }

  /** 感染局：终局暴露最后一名逃生者（开局逃生者 ≥2 且未感染存活数降为 1 时每 15s 一次） */
  private updateMultiRules(dt: number): void {
    if (!this.multiplayer || this.status !== 'playing') return;
    const totalSurvivors = this.players.filter((p) => p.role === 'survivor').length;
    const alive = this.activeSurvivors();
    if (totalSurvivors >= 2 && alive.length === 1) {
      this.finalExposeT -= dt;
      if (this.finalExposeT <= 0) {
        this.finalExposeT = 15;
        const target = alive[0];
        const m = this.monsters[0];
        if (m) {
          const dx = target.x - m.x;
          const dz = target.z - m.z;
          const dist = Math.hypot(dx, dz);
          const ns = dz < 0 ? '北' : '南';
          const ew = dx < 0 ? '西' : '东';
          const nsMain = Math.abs(dz) >= Math.abs(dx) ? ns : '';
          const ewMain = Math.abs(dx) > Math.abs(dz) ? ew : '';
          const dir = (nsMain + ewMain) || `${ns}${ew}`;
          const band = dist < 10 ? '10m 内' : dist < 25 ? '10–25m' : dist < 50 ? '25–50m' : '50m 外';
          this.emitEvent({
            type: 'hint',
            x: target.x,
            z: target.z,
            targetPid: target.pid,
            text: `最后的逃生者：${dir}方向 · ${band}`,
            data: { dx, dz, band, expose: true },
          });
        }
      }
    } else {
      this.finalExposeT = 15;
    }
  }

  /** 当前是否在闸门交互区（供 HUD 切换按钮） */
  isNearGate(): boolean {
    const p = this.player;
    return inRect(p.x, p.z, GATE.interact) && p.mode === 'normal';
  }

  // ───────── 调试/自动化测试用（游戏流程中不调用） ─────────
  debugPlace(x: number, z: number, pid?: number): void {
    const p = pid !== undefined ? this.players[pid] ?? this.player : this.player;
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
    p.support = this.lookupSurface(x, z, p.y) ?? top;
    this.syncSurfaceFields(p);
    p.noiseKey = 'none';
    p.noiseTimer = 0;
    if (p === this.player) this.support = p.support;
  }

  debugPickAllKeys(): void {
    for (const k of this.chosenKeys) k.picked = true;
    this.teamKeys = 3;
    for (const p of this.players) p.keyCount = 3;
  }

  /** v1.6 联机调试：直接放置指定玩家 */
  debugPlacePlayer(pid: number, x: number, z: number): void {
    this.debugPlace(x, z, pid);
  }

  /** v1.6 联机调试：直接放置指定怪物实体（索引） */
  debugSetMonsterAt(idx: number, x: number, z: number): void {
    const m = this.monsters[idx];
    if (!m) return;
    m.x = x;
    m.z = z;
    m.state = 'patrol';
    m.stunT = 0;
    m.path = [];
    m.pathI = 0;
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
    m.stunT = 0;
    m.grabT = 0;
    m.grabPid = -1;
    m.ownerPid = m.ownerPid; // 保持控制者不变
    m.lastKnownX = x;
    m.lastKnownZ = z;
    m.invX = x;
    m.invZ = z;
  }

  getResult() {
    const p = this.player;
    const timeUsed = Math.min(ROUND.DURATION, Math.max(0, ROUND.DURATION - this.timeLeft));
    if (this.multiplayer) return this.getPlayerResult(p.pid);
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

  /** v1.6 联机：个人 + 阵营结算 */
  getPlayerResult(pid?: number) {
    const p = pid !== undefined ? this.players[pid] ?? this.player : this.player;
    const timeUsed = Math.min(ROUND.DURATION, Math.max(0, ROUND.DURATION - this.timeLeft));
    const survivors = this.players.filter((q) => q.role === 'survivor');
    const escapedCount = survivors.filter((q) => q.escaped).length;
    const infectedCount = survivors.filter((q) => q.infected).length;
    const totalSurvivors = survivors.length;
    const teamWin = this.status === 'escaped' && escapedCount > 0 ? 'survivor' : 'monster';
    const isMonsterSide = p.role === 'monster' || p.infected;
    let win = false;
    if (p.role === 'monster' || p.infected) {
      win = teamWin === 'monster';
    } else {
      win = p.escaped;
    }
    const m = this.monsterOf(p.pid);
    return {
      status: this.status,
      win,
      escaped: !!p.escaped,
      infected: !!p.infected,
      role: p.role,
      secondaryOwner: !!m?.secondary,
      isMonsterSide,
      teamWin,
      escapedCount,
      infectedCount,
      totalSurvivors,
      timeUsed,
      timeLeft: Math.max(0, this.timeLeft),
      keys: this.teamKeys,
      caught: p.caughtCount,
      decoysLeft: p.decoys,
      distance: p.distance,
      name: p.name,
    };
  }

  // ───────── v1.6 联机快照 ─────────
  exportSnapshot(): SimSnapshot {
    const pl: PlayerSnap[] = this.players.map((p) => ({
      i: p.pid,
      n: p.name,
      r: p.role,
      f: p.infected ? 1 : 0,
      e: p.escaped ? 1 : 0,
      o: p.online ? 1 : 0,
      x: p.x,
      y: p.y,
      z: p.z,
      vx: p.vx,
      vy: p.vy,
      vz: p.vz,
      g: p.grounded ? 1 : 0,
      m: p.mode,
      st: p.stamina,
      ex: p.exhausted ? 1 : 0,
      sp: p.sprinting ? 1 : 0,
      d: p.decoys,
      cp: p.checkpoint,
      kc: p.keyCount,
      cc: p.caughtCount,
      di: p.distance,
      sl: p.slideIdx,
      sT: p.slideT,
      bT: p.bounceT,
      bfx: p.bounceFromX,
      bfz: p.bounceFromZ,
      blx: p.bounceLandX,
      blz: p.bounceLandZ,
      ct: p.caughtTimer,
      sf: p.surface,
      w: p.wet ? 1 : 0,
      sq: p.spawnSeq,
    }));
    const ms: MonsterSnap[] = this.monsters.map((m, i) => ({
      id: i,
      op: m.ownerPid,
      sec: m.secondary ? 1 : 0,
      x: m.x,
      z: m.z,
      yaw: m.yaw,
      st: m.state,
      mv: m.isMoving ? 1 : 0,
      cd: m.cooldown,
      mcd: m.meleeCd,
      scd: m.sonarCd,
      rev: m.revealT,
      wt: m.windupT,
      dt: m.dashT,
      rt: m.recoverT,
      ddx: m.dashDirX,
      ddz: m.dashDirZ,
      stun: m.stunT,
      grab: m.grabT,
      gp: m.grabPid,
      tp: m.targetPid,
      stp: m.sonarTargetPid,
      lx: m.lastKnownX,
      lz: m.lastKnownZ,
      px: Number.isFinite(m.pathTX) ? m.pathTX : -9999,
      pz: Number.isFinite(m.pathTZ) ? m.pathTZ : -9999,
      pi: m.pathI,
      ptx: Number.isFinite(m.pathTX) ? m.pathTX : -9999,
      ptz: Number.isFinite(m.pathTZ) ? m.pathTZ : -9999,
      rep: m.repathT,
      invX: m.invX,
      invZ: m.invZ,
      lookTime: m.lookTime,
      lookLeft: m.lookLeft,
      lostT: m.lostT,
      dwellT: m.dwellT,
      psi: m.patrolSeqIdx,
      noiseT: m.moveNoiseT,
      drip: m.dripT,
    }));
    return {
      v: 1,
      t: this.elapsed,
      tl: this.timeLeft,
      st: this.status,
      lp: this.localPid,
      mp: this.multiplayer ? 1 : 0,
      pl,
      ms,
      sl: this.slabs.map((s) => ({ x: s.x, s: s.state === 'sunk' ? 1 : 0, ot: s.overloadT, st: s.sunkT })),
      pd: this.pads.map((s) => ({ s: s.state === 'sunk' ? 1 : 0, r: s.remaining, st: s.sunkT })),
      ti: this.tiles.map((t) => ({ s: t.state === 'solid' ? 0 : t.state === 'triggered' ? 1 : 2, t: t.timer })),
      ky: this.chosenKeys.map((k) => (k.picked ? 1 : 0)),
      gt: { p: this.gate.progress, o: this.gate.opened ? 1 : 0, h: this.gate.holding ? 1 : 0, n: this.gate.noiseT },
      dp: this.decoyProjectiles.map((d) => ({ sx: d.sx, sz: d.sz, tx: d.tx, tz: d.tz, t: d.t, dur: d.dur, pid: d.pid })),
      tk: this.teamKeys,
      fe: this.finalExposeT,
      aw: this.awakeAnnounced ? 1 : 0,
    };
  }

  /** 客户端应用房主快照（保留本地玩家快照 id 供 view/hud 使用） */
  applySnapshot(snap: SimSnapshot): void {
    this.elapsed = snap.t;
    this.timeLeft = snap.tl;
    this.status = snap.st;
    this.localPid = snap.lp;
    this.multiplayer = snap.mp === 1;
    this.teamKeys = snap.tk;
    this.finalExposeT = snap.fe;
    this.awakeAnnounced = snap.aw === 1;
    this.players = snap.pl.map((q) => ({
      pid: q.i,
      name: q.n,
      role: q.r,
      infected: q.f === 1,
      escaped: q.e === 1,
      online: q.o === 1,
      x: q.x,
      z: q.z,
      y: q.y,
      vx: q.vx,
      vz: q.vz,
      vy: q.vy,
      grounded: q.g === 1,
      mode: q.m,
      stamina: q.st,
      exhausted: q.ex === 1,
      sprinting: q.sp === 1,
      regenTimer: 0,
      decoys: q.d,
      checkpoint: q.cp,
      keyCount: q.kc,
      caughtCount: q.cc,
      distance: q.di,
      slideT: q.sT,
      slideIdx: q.sl,
      bounceT: q.bT,
      bounceFromX: q.bfx,
      bounceFromZ: q.bfz,
      bounceLandX: q.blx,
      bounceLandZ: q.blz,
      caughtTimer: q.ct,
      surface: q.sf,
      wet: q.w === 1,
      spawnSeq: q.sq,
      support: null,
      noiseKey: 'none',
      noiseTimer: 0,
    }));
    this.monsters = snap.ms.map((q) => ({
      x: q.x,
      z: q.z,
      yaw: q.yaw,
      state: q.st,
      isMoving: q.mv === 1,
      patrolSeqIdx: q.psi,
      dwellT: q.dwellT,
      invX: q.invX,
      invZ: q.invZ,
      lookTime: q.lookTime,
      lookLeft: q.lookLeft,
      lastKnownX: q.lx,
      lastKnownZ: q.lz,
      lostT: q.lostT,
      windupT: q.wt,
      dashT: q.dt,
      dashDirX: q.ddx,
      dashDirZ: q.ddz,
      recoverT: q.rt,
      cooldown: q.cd,
      path: [],
      pathI: q.pi,
      pathTX: q.px,
      pathTZ: q.pz,
      repathT: q.rep,
      moveNoiseT: q.noiseT,
      sonarCd: q.scd,
      revealT: q.rev,
      meleeCd: q.mcd,
      ownerPid: q.op,
      secondary: q.sec === 1,
      targetPid: q.tp,
      sonarTargetPid: q.stp,
      grabT: q.grab,
      grabPid: q.gp,
      stunT: q.stun,
      dripT: q.drip,
    }));
    for (let i = 0; i < this.slabs.length && i < snap.sl.length; i++) {
      const s = this.slabs[i];
      const o = snap.sl[i];
      s.x = o.x;
      s.state = o.s === 1 ? 'sunk' : 'normal';
      s.overloadT = o.ot;
      s.sunkT = o.st;
    }
    for (let i = 0; i < this.pads.length && i < snap.pd.length; i++) {
      const s = this.pads[i];
      const o = snap.pd[i];
      s.state = o.s === 1 ? 'sunk' : 'active';
      s.remaining = o.r;
      s.sunkT = o.st;
    }
    for (let i = 0; i < this.tiles.length && i < snap.ti.length; i++) {
      const s = this.tiles[i];
      const o = snap.ti[i];
      s.state = o.s === 0 ? 'solid' : o.s === 1 ? 'triggered' : 'gone';
      s.timer = o.t;
    }
    for (let i = 0; i < this.chosenKeys.length && i < snap.ky.length; i++) {
      this.chosenKeys[i].picked = snap.ky[i] === 1;
    }
    this.gate.progress = snap.gt.p;
    this.gate.opened = snap.gt.o === 1;
    this.gate.holding = snap.gt.h === 1;
    this.gate.noiseT = snap.gt.n;
    this.decoyProjectiles = snap.dp.map((d) => ({ ...d }));
    this.support = null;
  }
}

export { ZONES, type RawSurface };
