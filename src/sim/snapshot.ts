/**
 * 联机快照协议（v1.6）：房主权威模拟 → 客户端镜像
 * 全部为 JSON 可序列化结构，短字段名减小体积。
 */
import type { SimStatus, PlayerRole, PlayerMode, MonsterStateName, SurfaceType } from './sim';

export interface PlayerSnap {
  i: number;
  n: string;
  r: PlayerRole;
  f: 0 | 1;
  e: 0 | 1;
  o: 0 | 1;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  g: 0 | 1;
  m: PlayerMode;
  st: number;
  ex: 0 | 1;
  sp: 0 | 1;
  d: number;
  cp: number;
  kc: number;
  cc: number;
  di: number;
  sl: number;
  sT: number;
  bT: number;
  bfx: number;
  bfz: number;
  blx: number;
  blz: number;
  ct: number;
  sf: SurfaceType;
  w: 0 | 1;
  sq: number;
}

export interface MonsterSnap {
  id: number;
  op: number | null;
  sec: 0 | 1;
  x: number;
  z: number;
  yaw: number;
  st: MonsterStateName;
  mv: 0 | 1;
  cd: number;
  mcd: number;
  scd: number;
  rev: number;
  wt: number;
  dt: number;
  rt: number;
  ddx: number;
  ddz: number;
  stun: number;
  grab: number;
  gp: number;
  tp: number;
  stp: number;
  lx: number;
  lz: number;
  px: number;
  pz: number;
  pi: number;
  ptx: number;
  ptz: number;
  rep: number;
  invX: number;
  invZ: number;
  lookTime: number;
  lookLeft: number;
  lostT: number;
  dwellT: number;
  psi: number;
  noiseT: number;
  drip: number;
}

export interface SimSnapshot {
  v: 1;
  t: number;
  tl: number;
  st: SimStatus;
  lp: number;
  mp: 0 | 1;
  pl: PlayerSnap[];
  ms: MonsterSnap[];
  sl: { x: number; s: 0 | 1; ot: number; st: number }[];
  pd: { s: 0 | 1; r: number; st: number }[];
  ti: { s: 0 | 1 | 2; t: number }[];
  ky: number[];
  gt: { p: number; o: 0 | 1; h: 0 | 1; n: number };
  dp: { sx: number; sz: number; tx: number; tz: number; t: number; dur: number; pid: number }[];
  tk: number;
  fe: number;
  aw: 0 | 1;
}

/** 客户端 → 房主的输入帧 */
export interface InputFrame {
  /** 玩家 pid */
  pid: number;
  /** 紧凑输入：d=方向向量、r/q=疾跑/静步、j/t/i=跳/诱饵/交互、a=镜头 yaw */
  d: [number, number];
  r: 0 | 1;
  q: 0 | 1;
  j: 0 | 1;
  t: 0 | 1;
  td: [number, number];
  i: 0 | 1;
  a: number;
  me: 0 | 1;
  po: 0 | 1;
  so: 0 | 1;
}

export type NetMessage =
  | { k: 'hello'; name: string; cid?: string }
  | { k: 'welcome'; pid: number; code: string }
  | { k: 'lobby'; players: { pid: number; name: string; online: boolean }[]; hostPid: number; monsterPid: number | null; code: string }
  | { k: 'start'; seed: number; monsterPid: number | null; players: { name: string; role: PlayerRole }[] }
  | { k: 'snap'; snap: SimSnapshot; events: import('./config').SimEvent[] }
  | { k: 'input'; frame: InputFrame }
  | { k: 'lobbyMonster'; monsterPid: number | null }
  | { k: 'ping'; t: number }
  | { k: 'pong'; t: number }
  | { k: 'chat'; text: string }
  | { k: 'err'; msg: string };
