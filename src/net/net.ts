/**
 * v1.6 联机传输层：WebRTC P2P（PeerJS 公共信令），房主浏览器即权威服务器。
 * - NetHost：生成 6 位房间码 → 作为 PeerJS id 注册；管理 2–6 人大厅、收集各端输入帧、20Hz 广播快照 + 事件。
 * - NetClient：凭房间码加入；上行输入帧（30Hz），下行应用快照；断线 30s 内自动重连（同 cid 复用原 pid）。
 * 只负责传输与大堂状态，不包含游戏规则（规则在 Simulation.updateMulti）。
 */
import Peer, { type DataConnection } from 'peerjs';
import type { NetMessage, SimSnapshot, InputFrame } from '../sim/snapshot';
import type { SimEvent, InputState } from '../sim/config';
import { emptyInput } from '../sim/config';
import type { PlayerRole } from '../sim/sim';

export const PEER_PREFIX = 'chidi37-';
export const MAX_PLAYERS = 6;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const OFFLINE_AI_DELAY_MS = 30_000;
const FRAME_STALE_MS = 1200;

export function genRoomCode(): string {
  const buf = new Uint32Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(buf);
  else for (let i = 0; i < 6; i++) buf[i] = Math.floor(Math.random() * 1e9);
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_CHARS[buf[i] % CODE_CHARS.length];
  return s;
}

export function normalizeCode(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
}

function makeCid(): string {
  const buf = new Uint32Array(2);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(buf);
  else {
    buf[0] = Math.floor(Math.random() * 1e9);
    buf[1] = Math.floor(Math.random() * 1e9);
  }
  return buf[0].toString(36) + buf[1].toString(36);
}

export interface LobbyPlayer {
  pid: number;
  name: string;
  online: boolean;
}

export type StartDef = { name: string; role: PlayerRole };

export interface HostHandlers {
  onStatus(text: string, isError?: boolean): void;
  onLobby(code: string, players: LobbyPlayer[], hostPid: number, monsterPid: number | null): void;
  onStart(seed: number, monsterPid: number | null, players: StartDef[]): void;
  /** 玩家掉线 / 重连（立即通知，用于 online 标记与视图隐藏） */
  onPeerConnection(pid: number, online: boolean): void;
  /** 掉线超过 30 秒：怪物交由 AI 接管等 */
  onPeerTimeout(pid: number): void;
}

export interface ClientHandlers {
  onStatus(text: string, isError?: boolean): void;
  onLobby(code: string, players: LobbyPlayer[], hostPid: number, monsterPid: number | null): void;
  onStart(seed: number, monsterPid: number | null, players: StartDef[]): void;
  onSnap(snap: SimSnapshot, events: SimEvent[]): void;
  onReconnected(pid: number): void;
  onHostGone(): void;
}

type EdgeAcc = { j: boolean; t: boolean; me: boolean; po: boolean; so: boolean };

function frameToInput(f: InputFrame): InputState {
  const base = emptyInput();
  base.dirX = f.d[0];
  base.dirZ = f.d[1];
  base.wantRun = f.r === 1;
  base.wantQuiet = f.q === 1;
  base.interactHeld = f.i === 1;
  base.throwDirX = f.td[0];
  base.throwDirZ = f.td[1];
  base.aimYaw = f.a;
  return base;
}

export function inputToFrame(pid: number, inp: InputState): InputFrame {
  return {
    pid,
    d: [Math.round(inp.dirX * 1000) / 1000, Math.round(inp.dirZ * 1000) / 1000],
    r: inp.wantRun ? 1 : 0,
    q: inp.wantQuiet ? 1 : 0,
    j: inp.jumpRequested ? 1 : 0,
    t: inp.throwRequested ? 1 : 0,
    td: [Math.round(inp.throwDirX * 1000) / 1000, Math.round(inp.throwDirZ * 1000) / 1000],
    i: inp.interactHeld ? 1 : 0,
    a: Math.round((inp.aimYaw ?? 0) * 1000) / 1000,
    me: inp.meleeRequested ? 1 : 0,
    po: inp.pounceRequested ? 1 : 0,
    so: inp.sonarRequested ? 1 : 0,
  };
}

export function frameHasEdge(f: InputFrame): boolean {
  return !!(f.j || f.t || f.me || f.po || f.so);
}

/** 房主端 */
export class NetHost {
  peer: Peer | null = null;
  code = '';
  players: LobbyPlayer[] = [];
  monsterPid: number | null = 0;
  destroyed = false;

  private cids = new Map<number, string>();
  private conns = new Map<number, DataConnection>();
  private pidByConn = new WeakMap<DataConnection, number>();
  private lastFrames = new Map<number, InputFrame>();
  private frameAt = new Map<number, number>();
  private edges = new Map<number, EdgeAcc>();
  private offlineTimers = new Map<number, number>();
  private reconnectTimer: number | null = null;

  constructor(private h: HostHandlers) {}

  private newPeer(id: string): Promise<Peer> {
    return new Promise((resolve, reject) => {
      const peer = new Peer(id, { debug: 0 });
      let settled = false;
      const to = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          peer.destroy();
        } catch {
          /* noop */
        }
        reject(new Error('timeout'));
      }, 12000);
      peer.on('open', () => {
        if (settled) return;
        settled = true;
        clearTimeout(to);
        resolve(peer);
      });
      peer.on('error', (err: { type?: string; message?: string }) => {
        if (settled) return;
        settled = true;
        clearTimeout(to);
        try {
          peer.destroy();
        } catch {
          /* noop */
        }
        reject(new Error(err.type || err.message || 'peer-error'));
      });
    });
  }

  async start(hostName: string): Promise<string> {
    let lastErr = '';
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = genRoomCode();
      try {
        const peer = await this.newPeer(PEER_PREFIX + code);
        if (this.destroyed) {
          try {
            peer.destroy();
          } catch {
            /* noop */
          }
          throw new Error('destroyed');
        }
        this.peer = peer;
        this.code = code;
        this.players = [{ pid: 0, name: (hostName || '房主').slice(0, 8), online: true }];
        this.cids.set(0, 'host');
        this.monsterPid = 0;
        peer.on('connection', (conn) => this.onConnection(conn));
        peer.on('disconnected', () => {
          if (this.destroyed) return;
          this.h.onStatus('信令连接中断，正在重连……', true);
          if (!this.reconnectTimer) {
            this.reconnectTimer = window.setInterval(() => {
              if (this.destroyed || !this.peer) return;
              if (!this.peer.disconnected) {
                if (this.reconnectTimer) window.clearInterval(this.reconnectTimer);
                this.reconnectTimer = null;
                return;
              }
              try {
                this.peer.reconnect();
              } catch {
                /* noop */
              }
            }, 3000);
          }
        });
        peer.on('error', () => {
          /* 连接级错误由各 DataConnection 处理 */
        });
        this.broadcastLobby();
        return code;
      } catch (e) {
        lastErr = String((e as Error).message || e);
        if (lastErr === 'destroyed') throw e as Error;
      }
    }
    throw new Error(`创建房间失败（${lastErr || '信令不可达'}）`);
  }

  private onConnection(conn: DataConnection): void {
    conn.on('data', (raw) => {
      const msg = raw as NetMessage;
      if (!msg || typeof msg !== 'object' || !('k' in msg)) return;
      if (msg.k === 'hello') {
        this.onHello(conn, msg.name, msg.cid || makeCid());
      } else if (msg.k === 'input') {
        const pid = this.pidByConn.get(conn);
        if (pid === undefined) return;
        const f = msg.frame;
        f.pid = pid;
        this.lastFrames.set(pid, f);
        this.frameAt.set(pid, performance.now());
        const acc = this.edges.get(pid) ?? { j: false, t: false, me: false, po: false, so: false };
        if (f.j) acc.j = true;
        if (f.t) acc.t = true;
        if (f.me) acc.me = true;
        if (f.po) acc.po = true;
        if (f.so) acc.so = true;
        this.edges.set(pid, acc);
      } else if (msg.k === 'ping') {
        try {
          conn.send({ k: 'pong', t: msg.t });
        } catch {
          /* noop */
        }
      }
    });
    const lost = () => this.onConnLost(conn);
    conn.on('close', lost);
    conn.on('error', lost);
  }

  private onHello(conn: DataConnection, rawName: string, cid: string): void {
    const name = (rawName || '').trim().slice(0, 8) || '玩家';
    let pid = -1;
    for (const [p, c] of this.cids) {
      if (p !== 0 && c === cid) {
        pid = p;
        break;
      }
    }
    if (pid < 0) {
      const used = new Set(this.players.map((p) => p.pid));
      for (let i = 1; i < MAX_PLAYERS; i++) {
        if (!used.has(i)) {
          pid = i;
          break;
        }
      }
      if (pid < 0) {
        try {
          conn.send({ k: 'err', msg: `房间已满（最多 ${MAX_PLAYERS} 人）` });
        } catch {
          /* noop */
        }
        window.setTimeout(() => {
          try {
            conn.close();
          } catch {
            /* noop */
          }
        }, 600);
        return;
      }
      this.players.push({ pid, name, online: true });
      this.cids.set(pid, cid);
    } else {
      const pl = this.players.find((p) => p.pid === pid);
      if (pl) {
        pl.online = true;
        pl.name = name;
      }
      const t = this.offlineTimers.get(pid);
      if (t) {
        window.clearTimeout(t);
        this.offlineTimers.delete(pid);
      }
    }
    const old = this.conns.get(pid);
    if (old && old !== conn) {
      try {
        old.close();
      } catch {
        /* noop */
      }
    }
    this.conns.set(pid, conn);
    this.pidByConn.set(conn, pid);
    this.lastFrames.delete(pid);
    this.edges.delete(pid);
    try {
      conn.send({ k: 'welcome', pid, code: this.code });
    } catch {
      /* noop */
    }
    this.players.sort((a, b) => a.pid - b.pid);
    this.h.onPeerConnection(pid, true);
    this.broadcastLobby();
  }

  private onConnLost(conn: DataConnection): void {
    const pid = this.pidByConn.get(conn);
    if (pid === undefined) return;
    this.pidByConn.delete(conn);
    if (this.conns.get(pid) !== conn) return; // 已被新连接替换
    this.conns.delete(pid);
    this.lastFrames.delete(pid);
    this.edges.delete(pid);
    const pl = this.players.find((p) => p.pid === pid);
    if (pl) pl.online = false;
    this.h.onPeerConnection(pid, false);
    this.broadcastLobby();
    const oldT = this.offlineTimers.get(pid);
    if (oldT) window.clearTimeout(oldT);
    const t = window.setTimeout(() => {
      this.offlineTimers.delete(pid);
      const p2 = this.players.find((p) => p.pid === pid);
      if (p2 && !p2.online && !this.destroyed) this.h.onPeerTimeout(pid);
    }, OFFLINE_AI_DELAY_MS);
    this.offlineTimers.set(pid, t);
  }

  broadcastLobby(): void {
    const msg: NetMessage = {
      k: 'lobby',
      players: this.players.map((p) => ({ pid: p.pid, name: p.name, online: p.online })),
      hostPid: 0,
      monsterPid: this.monsterPid,
      code: this.code,
    };
    for (const conn of this.conns.values()) {
      if (!conn.open) continue;
      try {
        conn.send(msg);
      } catch {
        /* noop */
      }
    }
    this.h.onLobby(this.code, this.players.map((p) => ({ ...p })), 0, this.monsterPid);
  }

  setMonsterPid(pid: number | null): void {
    const pl = pid === null ? null : this.players.find((p) => p.pid === pid && p.online);
    this.monsterPid = pl ? pl.pid : null;
    this.broadcastLobby();
  }

  /** 房主开局：广播 start 并回调本地 onStart */
  startGame(seed: number): void {
    const defs: StartDef[] = this.players.map((p) => ({
      name: p.name,
      role: (p.pid === this.monsterPid ? 'monster' : 'survivor') as PlayerRole,
    }));
    const msg: NetMessage = { k: 'start', seed, monsterPid: this.monsterPid, players: defs };
    for (const conn of this.conns.values()) {
      if (!conn.open) continue;
      try {
        conn.send(msg);
      } catch {
        /* noop */
      }
    }
    this.h.onStart(seed, this.monsterPid, defs);
  }

  /** 收集各端最新输入（含边沿累积；本地玩家输入由参数传入） */
  collectInputs(local: InputState, localPid: number): Record<number, InputState> {
    const out: Record<number, InputState> = {};
    const now = performance.now();
    for (const p of this.players) {
      if (p.pid === localPid) {
        out[p.pid] = local;
        continue;
      }
      const base = emptyInput();
      const f = this.lastFrames.get(p.pid);
      const at = this.frameAt.get(p.pid) ?? 0;
      if (p.online && f && now - at <= FRAME_STALE_MS) {
        Object.assign(base, frameToInput(f));
      }
      const e = this.edges.get(p.pid);
      if (e) {
        base.jumpRequested = e.j;
        base.throwRequested = e.t;
        base.meleeRequested = e.me;
        base.pounceRequested = e.po;
        base.sonarRequested = e.so;
        e.j = e.t = e.me = e.po = e.so = false;
      }
      out[p.pid] = base;
    }
    return out;
  }

  /** 20Hz 广播快照（每端 lp 不同；过滤私密事件） */
  broadcastSnap(snap: SimSnapshot, events: SimEvent[], isMonsterSide: (pid: number) => boolean): void {
    for (const [pid, conn] of this.conns) {
      if (!conn.open) continue;
      const side = isMonsterSide(pid);
      const evs = events.filter((e) => e.type !== 'toast' && (e.type !== 'hint' || side));
      try {
        conn.send({ k: 'snap', snap: { ...snap, lp: pid }, events: evs } as NetMessage);
      } catch {
        /* noop */
      }
    }
  }

  destroy(): void {
    this.destroyed = true;
    if (this.reconnectTimer) {
      window.clearInterval(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    for (const t of this.offlineTimers.values()) window.clearTimeout(t);
    this.offlineTimers.clear();
    for (const c of this.conns.values()) {
      try {
        c.close();
      } catch {
        /* noop */
      }
    }
    this.conns.clear();
    try {
      this.peer?.destroy();
    } catch {
      /* noop */
    }
    this.peer = null;
  }
}

/** 客户端 */
export class NetClient {
  peer: Peer | null = null;
  conn: DataConnection | null = null;
  cid = makeCid();
  myPid = 0;
  code = '';
  destroyed = false;

  private name = '';
  private welcomed = false;
  private lostAt = 0;
  private retryTimer: number | null = null;
  private retryCount = 0;

  constructor(private h: ClientHandlers) {}

  private spawnPeer(): void {
    if (this.peer && !this.peer.destroyed) return;
    const peer = new Peer(undefined as unknown as string, { debug: 0 });
    this.peer = peer;
    peer.on('open', () => this.connectOnce());
    peer.on('disconnected', () => {
      if (this.destroyed) return;
      try {
        peer.reconnect();
      } catch {
        /* noop */
      }
    });
    peer.on('error', (err: { type?: string; message?: string }) => {
      if (this.destroyed) return;
      const type = err.type || '';
      if (type === 'peer-unavailable') {
        this.failConnect('房间不存在或房主不在线，请核对房间码');
      } else if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
        if (!this.welcomed) this.h.onStatus('公共信令连接失败，正在重试……', true);
      }
    });
  }

  private connecting = false;
  private connectOnce(): void {
    if (this.destroyed || !this.peer || this.connecting) return;
    this.connecting = true;
    let conn: DataConnection;
    try {
      conn = this.peer.connect(PEER_PREFIX + this.code, { reliable: true });
    } catch {
      this.connecting = false;
      this.scheduleRetry();
      return;
    }
    this.conn = conn;
    conn.on('open', () => {
      this.connecting = false;
      try {
        conn.send({ k: 'hello', name: this.name, cid: this.cid } as NetMessage);
      } catch {
        /* noop */
      }
    });
    conn.on('data', (raw) => this.onData(raw));
    conn.on('close', () => this.onConnLost(conn));
    conn.on('error', () => this.onConnLost(conn));
  }

  join(rawCode: string, name: string): void {
    this.code = normalizeCode(rawCode);
    this.name = (name || '').trim().slice(0, 8) || '玩家';
    if (this.code.length !== 6) {
      this.h.onStatus('房间码应为 6 位字母数字', true);
      return;
    }
    this.h.onStatus('正在连接公共信令……');
    this.spawnPeer();
  }

  private failConnect(msg: string): void {
    if (this.welcomed) return;
    this.clearRetry();
    this.h.onStatus(msg, true);
  }

  private clearRetry(): void {
    if (this.retryTimer) {
      window.clearInterval(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private scheduleRetry(): void {
    if (this.destroyed || this.retryTimer) return;
    this.retryTimer = window.setInterval(() => {
      if (this.destroyed) return;
      if (performance.now() - this.lostAt > OFFLINE_AI_DELAY_MS) {
        this.clearRetry();
        if (!this.welcomed) this.failConnect('无法连接房间（房间码错误或房主不在线）');
        else this.h.onHostGone();
        return;
      }
      this.retryCount += 1;
      this.h.onStatus(`连接中断，正在重连……（第 ${this.retryCount} 次）`, true);
      this.connecting = false;
      if (this.peer && this.peer.destroyed) this.peer = null;
      this.spawnPeer();
    }, 3000);
  }

  private onConnLost(conn: DataConnection): void {
    if (this.destroyed || conn !== this.conn) return;
    this.connecting = false;
    if (!this.welcomed) {
      // 可能还在建立中 / 房间不存在
      if (!this.retryTimer && performance.now() - (this.lostAt || 0) > 0) {
        this.lostAt = performance.now();
        this.scheduleRetry();
      }
      return;
    }
    if (!this.lostAt) this.lostAt = performance.now();
    this.scheduleRetry();
  }

  private onData(raw: unknown): void {
    const msg = raw as NetMessage;
    if (!msg || typeof msg !== 'object' || !('k' in msg)) return;
    if (msg.k === 'welcome') {
      const wasWelcomed = this.welcomed;
      this.welcomed = true;
      this.myPid = msg.pid;
      this.lostAt = 0;
      this.retryCount = 0;
      this.clearRetry();
      if (wasWelcomed) this.h.onReconnected(msg.pid);
      else this.h.onStatus('已连接，等待大厅同步……');
    } else if (msg.k === 'lobby') {
      this.h.onLobby(msg.code, msg.players, msg.hostPid, msg.monsterPid);
    } else if (msg.k === 'start') {
      this.h.onStart(msg.seed, msg.monsterPid, msg.players);
    } else if (msg.k === 'snap') {
      this.h.onSnap(msg.snap, msg.events || []);
    } else if (msg.k === 'err') {
      this.h.onStatus(msg.msg, true);
    }
  }

  sendInput(frame: InputFrame): void {
    if (this.destroyed || !this.conn || !this.conn.open) return;
    try {
      this.conn.send({ k: 'input', frame } as NetMessage);
    } catch {
      /* noop */
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.clearRetry();
    try {
      this.conn?.close();
    } catch {
      /* noop */
    }
    this.conn = null;
    try {
      this.peer?.destroy();
    } catch {
      /* noop */
    }
    this.peer = null;
  }
}

// ───────── 客户端快照插值 ─────────
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 返回 b 的插值副本（位置/朝向/机关随时间线性插值） */
export function interpolateSnapshots(a: SimSnapshot, b: SimSnapshot, t: number): SimSnapshot {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const out: SimSnapshot = { ...b, pl: b.pl.map((q, i) => {
    const p = a.pl[i];
    if (!p || p.i !== q.i || q.m !== 'normal' && q.m !== 'caught') return q;
    return { ...q, x: lerp(p.x, q.x, t), y: lerp(p.y, q.y, t), z: lerp(p.z, q.z, t) };
  }), ms: b.ms.map((q, i) => {
    const p = a.ms[i];
    if (!p || p.op !== q.op || p.sec !== q.sec) return q;
    let dy = q.yaw - p.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    return { ...q, x: lerp(p.x, q.x, t), z: lerp(p.z, q.z, t), yaw: p.yaw + dy * t };
  }) };
  return out;
}
