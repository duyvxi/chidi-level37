/**
 * 《池底》v0.1 单机垂直切片 — 数值基线（对应 GDD v1.0 §4 / §5 / §6 / §7 / §15.1）
 * 世界单位：米；时间：秒；角度：弧度。
 */

export const ROUND = {
  DURATION: 600, // 10:00 硬上限（v1.3 四倍图）
  MONSTER_SPAWN_AT: 10, // 0:10 入场
  MONSTER_FREE_ATTACK_AT: 30, // 入场后 20 秒（至 0:30）不可攻击
  FIRST_TOAST_MS: 4200,
} as const;

export const SURV = {
  QUIET_SPEED: 2.2, // 静步（移动端摇杆在轮盘内 / PC 按住 C）
  WALK_SPEED: 3.5, // v1.4 默认步行（移动端摇杆盘沿-1.4× / PC WASD；不疾跑）
  RUN_SPEED: 7.5, // 疾跑（移动端摇杆拖出 >1.4× / PC Shift）
  // v1.4：取消原疲惫档 2.8——体力耗尽只是不能疾跑，速度按当前档位（步行 3.5 / 静步 2.2）

  STAMINA_MAX: 100,
  STAMINA_DRAIN: 12,
  STAMINA_REGEN: 16,
  REGEN_DELAY: 1.5,
  EXHAUST_RECOVER: 20, // 疲惫后回满到该值才可再次奔跑（防 0/1 帧抖动）

  WATER_MULT: 0.5, // v1.4 统一水域：踩池底涉行 ×0.5，且不能疾跑
  WATER_SINK_SPEED: 2.0, // v1.4 入水后下沉最大速度（水阻；水平速度入水瞬间 ×WATER_MULT）

  // 跳跃：高 1.2m（v1.4：池底 −1.1 → 平台顶 0 落差 1.10m，起跳顶点高出平台 10cm）、
  // 水平 6.0m（奔跑 7.5m/s 时）。T = 6.0/7.5 = 0.80s；g = 8h/T² = 15.0；v0 = gT/2 = 6.0
  JUMP_H: 1.2,
  JUMP_HORIZ: 6.0,
  // 预计算值（由上面三数推导，勿手改）
  get JUMP_T() {
    return this.JUMP_HORIZ / this.RUN_SPEED;
  },
  get JUMP_G() {
    const t = this.JUMP_HORIZ / this.RUN_SPEED;
    return (8 * this.JUMP_H) / (t * t);
  },
  get JUMP_V0() {
    const t = this.JUMP_HORIZ / this.RUN_SPEED;
    return (this.JUMP_G * t) / 2;
  },

  ACCEL_TIME: 0.15,
  DECEL_TIME: 0.15,
  WET_ACCEL_TIME: 0.45, // 正常加速时间 ×3
  WET_STOP_DIST: 2.4, // 湿滑地砖：急停滑行约 2.4m
  get ACCEL_NORMAL() {
    return this.RUN_SPEED / this.ACCEL_TIME;
  },
  get DECEL_NORMAL() {
    return this.RUN_SPEED / this.DECEL_TIME;
  },
  get ACCEL_WET() {
    return this.RUN_SPEED / this.WET_ACCEL_TIME;
  },
  get DECEL_WET() {
    return (this.RUN_SPEED * this.RUN_SPEED) / (2 * this.WET_STOP_DIST); // v²/2d ≈ 5.208
  },

  STEP_UP: 0.45, // 步行可跨越的台阶（用于高台阻挡 / 坡道）
  DROP_THRESHOLD: 0.3, // 高于此落差进入下落

  // 声纹 / 声源半径（v1.4 统一水体：只有水纹 11 / 落水 14 两档；深水 17m 档删除）
  RIPPLE_SHALLOW: 11,
  RIPPLE_SPLASH: 14,
  RIPPLE_DECOY: 14,
  RIPPLE_FALL_TILE: 11,
  RIPPLE_INTERVAL_SHALLOW: 0.5,
  FOOTSTEP_RUN_RADIUS: 13,
  FOOTSTEP_WALK_RADIUS: 9, // v1.4：3.5 步行在干地的弱脚步
  FOOTSTEP_RUN_INTERVAL: 0.35,
  FOOTSTEP_WALK_INTERVAL: 0.45,
  DECOY_DRY_RADIUS: 8,

  DECOY_MAX: 2,
  DECOY_RANGE: 11,
  DECOY_FLIGHT: 0.6,
  DECOY_RIPPLE_LIFE: 2.0,

  KEY_PICK_RADIUS: 1.2,
  GATE_HOLD: 2.5,
  GATE_NOISE_INTERVAL: 0.35,
  GATE_HINT_INTERVAL: 1.5,

  SLIDE_DURATION: 7.0, // 兼容占位：实际时长见 world.SLIDES（SL1 7.0s / SL2 6.0s）
  BOUNCE_DURATION: 0.75,
  CAUGHT_DURATION: 1.6, // 0.8s 抓取 + 0.8s 隐去 → 回检查点
} as const;

export const MONSTER = {
  // v1.5：怪物只在水网格内活动（无法上岸）→ 只保留水中速度 8.4（干地 5.7 档删除）
  SHALLOW_SPEED: 8.4,
  VISION_RANGE: 2.5, // v1.4：怪物只有 2.5m 内能看见逃生者（无视黑暗外；环境照常）
  SONAR_RANGE: 28, // 听声上限
  DRAG_SOUND_RANGE: 17,
  // 主动技能「声呐」（v1.4）：从怪物位置 ping，15m 内无视墙体获得逃生者精确轮廓 2s，冷却 30s
  SONAR_REVEAL_RANGE: 15,
  SONAR_REVEAL_TIME: 2.0,
  SONAR_CD: 30,
  POUNCE_RANGE: 15.0,
  POUNCE_HALF_ANGLE: (35 * Math.PI) / 180,
  POUNCE_WINDUP: 0.35,
  POUNCE_DASH: 0.3,
  POUNCE_DASH_SPEED: 33.0, // 0.3s × 33.0m/s ≈ 9.9m
  POUNCE_HIT_RADIUS: 4.0,
  POUNCE_MISS_RECOVER: 1.2,
  POUNCE_CD: 5,
  // v1.5：扑抓只拉近身位（不造成伤害）；只有普攻（melee）造成伤害（抓取回检查点）
  PULL_DIST: 1.6, // 扑抓命中后把逃生者拉到距怪物 1.6m 处
  MELEE_RANGE: 2.6, // 普攻近战距离（水边够到岸上/平台上的逃生者）
  MELEE_CD: 2.0, // 普攻冷却
  MELEE_MAX_Y: 0.6, // 普攻可及的最大脚部高度（3m 高台绝对安全）
  PULL_GRACE: 1.2, // 被扑抓拉近后的普攻宽限（给逃生者挣脱窗口）
  NEAR_RIPPLE_CHASE: 15, // v1.4：被动水波定位精确追击阈值 11→15m（与声呐半径对齐）
  LOSE_TARGET_TIME: 3,
  PATROL_DWELL: 2.0,
  INVESTIGATE_WATER: 3.0,
  INVESTIGATE_FOOTSTEP: 2.0,
  INVESTIGATE_DECOY_WATER: 3.0,
  INVESTIGATE_DECOY_DRY: 1.5,
  INVESTIGATE_GATE: 3.0,
  BODY_RADIUS: 0.45,
} as const;

export const OBJECTS = {
  SLAB_SIZE: 2.828,
  SLAB_PERIODS: [5.0, 4.0, 3.0] as const, // 慢 / 中 / 快（往返周期）
  SLAB_MAX_RIDERS: 3,
  SLAB_OVERLOAD_DELAY: 0.6,
  SLAB_OVERLOAD_SINK: 3.0,

  TILE_SIZE: 2.546,
  TILE_TRIGGER_DELAY: 0.6,
  TILE_RESET: 2.5,

  PAD_SIZE: 2.828,
  PAD_SINK_TIME: [0, 3.0, 2.0, 1.5] as const, // 1 / 2 / 3 人
  PAD_MAX_RIDERS: 3,
  PAD_RESET: 2.5,

  BOUNCE_SIZE: 2.546,
} as const;

export const VIEW = {
  EYE_HEIGHT: 1.6,
  CAMERA_NEAR: 0.05,
  CAMERA_FAR: 24, // v1.5：视野可见度 ×1.5（7.5m）→ 相机远裁 16→24m
  VISIBLE_RANGE: 7.5, // v1.5：逃生者视野可见度 5→7.5m（之外漆黑；怪物只在 7.5m 内渲染）
  BASE_FOV: 74,
  WALL_HEIGHT: 5.0,
  MAX_TOUCH_LOOK_SENS: 1.0,
} as const;

/** 每帧输入（世界坐标方向；已由控制器根据镜头朝向换算） */
export interface InputState {
  dirX: number; // 世界 X 方向（单位向量或 0）
  dirZ: number; // 世界 Z 方向
  wantRun: boolean; // 疾跑：移动端摇杆拖出 >1.4×；PC=Shift
  wantQuiet: boolean; // 静步：移动端摇杆在轮盘内（<0.95×）；PC=按住 C
  jumpRequested: boolean; // 边沿触发，消费后清零
  throwRequested: boolean; // 边沿触发
  throwDirX: number; // 投掷方向（镜头前向）
  throwDirZ: number;
  interactHeld: boolean; // 靠近闸门时按住开门
  /** v1.6 联机/怪物玩家：镜头朝向（用于角色朝向与扑抓方向） */
  aimYaw?: number;
  /** v1.6 怪物玩家：扑抓 / 普攻 / 声呐 边沿请求 */
  pounceRequested?: boolean;
  meleeRequested?: boolean;
  sonarRequested?: boolean;
}

export function emptyInput(): InputState {
  return {
    dirX: 0,
    dirZ: 0,
    wantRun: false,
    wantQuiet: false,
    jumpRequested: false,
    throwRequested: false,
    throwDirX: 1,
    throwDirZ: 0,
    interactHeld: false,
  };
}

export type SimEventType =
  | 'toast'
  | 'pickup'
  | 'checkpoint'
  | 'ripple'
  | 'splash'
  | 'footstep'
  | 'decoyLand'
  | 'decoyThrow'
  | 'gateTick'
  | 'gateOpen'
  | 'monsterEnter'
  | 'monsterAwake'
  | 'windup'
  | 'pounceDash'
  | 'pounceMiss'
  | 'pull'
  | 'melee'
  | 'sonar'
  | 'caught'
  | 'respawn'
  | 'escaped'
  | 'timeout'
  | 'slideStart'
  | 'slideEnd'
  | 'bounce'
  | 'tileFall'
  | 'padSink'
  | 'hint';

export interface SimEvent {
  type: SimEventType;
  x?: number;
  z?: number;
  radius?: number;
  /** 声纹/音效来源 */
  source?:
    | 'water'
    | 'splash'
    | 'collapse'
    | 'pad'
    | 'slide'
    | 'decoy'
    | 'fire'
    | 'gate'
    | 'footstep'
    | 'monster';
  level?: 'shallow' | 'splash';
  text?: string;
  /** 供渲染/音频使用的附加参数（sonar：1=命中，0=空放） */
  value?: number;
  life?: number;
  /** v1.6 联机：事件归属玩家 / 目标玩家（undefined 表示全体） */
  pid?: number;
  targetPid?: number;
  /** v1.6 联机/怪物：事件扩展数据（如暴露方向、感染提示） */
  data?: Record<string, unknown>;
}
