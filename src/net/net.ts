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

/**
 * 公共 ICE 配置（v1.6.1 修复跨网络进不去房间）：
 * PeerJS 默认只带 Google STUN（stun.l.google.com），大陆网络下常拿不到 srflx 候选；
 * 跨 Wi-Fi / 蜂窝网时双方拿不到公网候选 → ICE 失败，表现为「一直进不去房间」。
 * 这里加入国内可达的 STUN（小米 / B 站 / QQ），Google / Cloudflare 作海外兜底，并挂公共 TURN 尽力中继。
 */
export const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: ['stun:stun.miwifi.com:3478', 'stun:stun.chat.bilibili.com:3478', 'stun:stun.qq.com:3478'] },
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
    {
      urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443?transport=tcp', 'turn:relay.metered.ca:443'],
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
  iceCandidatePoolSize: 2,
};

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
      const peer = new Peer(id, { debug: 0, config: ICE_CONFIG });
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
        peer.on('error', (err: { type?: string }) => {
          if (this.destroyed) return;
          const type = err?.type || '';
          if (
            type === 'network' ||
            type === 'socket-error' ||
            type === 'socket-closed' ||
            type === 'server-error' ||
            type === 'ssl-unavailable'
          ) {
            this.h.onStatus('联机信令不稳定，正在重连……（请保持本页在前台、勿锁屏）', true);
          } else if (type === 'unavailable-id') {
            this.h.onStatus('房间码冲突，请点击「离开房间」后重新创建', true);
          }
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

/** 客户端（v1.6.1：信令/握手/ICE 超时重试 + hello 重发 + 明确失败原因） */
export class NetClient {
  peer: Peer | null = null;
  conn: DataConnection | null = null;
  cid = makeCid();
  myPid = 0;
  code = '';
  destroyed = false;

  private name = '';
  private welcomed = false;
  private fatal = false;
  private hadLost = false;
  private retryStart = 0;
  private retryTimer: number | null = null;
  private retryCount = 0;
  private unavailCount = 0;
  private connecting = false;
  private helloTimer: number | null = null;
  private attemptTimer: number | null = null;
  private peerTimer: number | null = null;

  constructor(private h: ClientHandlers) {}

  private status(text: string, isError = false): void {
    this.h.onStatus(text, isError);
  }

  join(rawCode: string, name: string): void {
    this.code = normalizeCode(rawCode);
    this.name = (name || '').trim().slice(0, 8) || '玩家';
    if (this.code.length !== 6) {
      this.h.onStatus('房间码应为 6 位字母数字', true);
      return;
    }
    if (typeof RTCPeerConnection === 'undefined') {
      this.fatal = true;
      this.h.onStatus('当前浏览器不支持 WebRTC 联机，请改用 Chrome / Edge / Safari 新版本打开', true);
      return;
    }
    this.status('正在连接联机信令服务器……');
    this.spawnPeer();
  }

  private clearHello(): void {
    if (this.helloTimer) {
      window.clearInterval(this.helloTimer);
      this.helloTimer = null;
    }
  }

  private clearAttemptTimer(): void {
    if (this.attemptTimer) {
      window.clearTimeout(this.attemptTimer);
      this.attemptTimer = null;
    }
  }

  private clearPeerTimer(): void {
    if (this.peerTimer) {
      window.clearTimeout(this.peerTimer);
      this.peerTimer = null;
    }
  }

  private clearRetryTimer(): void {
    if (this.retryTimer) {
      window.clearInterval(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private dropPeer(): void {
    this.clearPeerTimer();
    const old = this.peer;
    this.peer = null;
    try {
      old?.destroy();
    } catch {
      /* noop */
    }
  }

  /** 关闭当前连接尝试（保留信令 Peer，等下一轮重试） */
  private closeAttempt(): void {
    this.clearAttemptTimer();
    this.clearHello();
    this.connecting = false;
    const c = this.conn;
    this.conn = null;
    if (c) {
      try {
        c.close();
      } catch {
        /* noop */
      }
    }
  }

  private armAttemptTimer(ms: number, conn: DataConnection, msg: string): void {
    this.clearAttemptTimer();
    this.attemptTimer = window.setTimeout(() => {
      this.attemptTimer = null;
      if (this.destroyed || this.fatal || this.welcomed || this.conn !== conn) return;
      this.status(msg, true);
      this.closeAttempt();
      this.beginRetry();
    }, ms);
  }

  private startHello(conn: DataConnection): void {
    this.clearHello();
    const sendHello = () => {
      if (this.destroyed || this.fatal || this.conn !== conn || !conn.open) return;
      try {
        conn.send({ k: 'hello', name: this.name, cid: this.cid } as NetMessage);
      } catch {
        /* noop */
      }
    };
    sendHello();
    // 重发 hello：避免主机 connection/data 事件竞争导致首包丢失，表现为「一直卡在等待大厅同步」
    this.helloTimer = window.setInterval(() => {
      if (this.welcomed && this.conn === conn) {
        this.clearHello();
        return;
      }
      sendHello();
    }, 1200);
  }

  private spawnPeer(): void {
    if (this.destroyed || this.fatal) return;
    if (this.peer && !this.peer.destroyed) {
      if (this.peer.open && !this.peer.disconnected) this.connectOnce();
      return;
    }
    let peer: Peer;
    try {
      peer = new Peer(undefined as unknown as string, { debug: 0, config: ICE_CONFIG });
    } catch {
      this.fail('无法初始化 WebRTC，请改用 Chrome / Edge / Safari 新版本打开');
      return;
    }
    this.peer = peer;
    this.clearPeerTimer();
    this.peerTimer = window.setTimeout(() => {
      this.peerTimer = null;
      if (this.destroyed || this.fatal || this.peer !== peer || peer.open) return;
      this.status('联机信令服务器连接超时，正在重试……（请检查网络或关闭代理）', true);
      this.dropPeer();
      this.beginRetry();
    }, 10000);
    peer.on('open', () => {
      if (this.destroyed || this.fatal || this.peer !== peer) return;
      this.clearPeerTimer();
      this.unavailCount = 0;
      this.status('联机信令已连接，正在联系房主……');
      if (this.welcomed) {
        // 重连场景：重新握手拿回原角色
        this.closeAttempt();
      }
      this.connectOnce();
    });
    peer.on('disconnected', () => {
      if (this.destroyed || this.fatal || this.peer !== peer) return;
      this.status('联机信令连接中断，正在重连……（请保持本页在前台）', true);
      this.dropPeer();
      this.beginRetry();
    });
    peer.on('error', (err: { type?: string; message?: string }) => {
      if (this.destroyed || this.fatal || this.peer !== peer) return;
      const type = err?.type || '';
      if (type === 'peer-unavailable') {
        if (this.welcomed) return;
        this.closeAttempt();
        this.unavailCount += 1;
        if (this.unavailCount >= 3) {
          this.fail('找不到该房间：请核对 6 位房间码（字母/数字），并确认房主仍停留在房间页面（房主切后台/锁屏/刷新会暂时离线）');
          return;
        }
        this.status(`未找到该房间，正在重试（${this.unavailCount}/3）……`, true);
        this.beginRetry();
        return;
      }
      if (type === 'browser-incompatible') {
        this.fail('当前浏览器不支持 WebRTC 联机，请改用 Chrome / Edge / Safari 新版本打开');
        return;
      }
      if (
        type === 'network' ||
        type === 'socket-error' ||
        type === 'socket-closed' ||
        type === 'server-error' ||
        type === 'ssl-unavailable'
      ) {
        this.status('联机信令服务器连接失败，正在重试……（请检查网络或关闭代理/VPN）', true);
        this.dropPeer();
        this.beginRetry();
      }
    });
  }

  private beginRetry(): void {
    if (this.destroyed || this.fatal || this.retryTimer) return;
    if (!this.retryStart) this.retryStart = performance.now();
    this.retryTimer = window.setInterval(() => {
      if (this.destroyed || this.fatal) return;
      if (performance.now() - this.retryStart > OFFLINE_AI_DELAY_MS) {
        this.clearRetryTimer();
        if (!this.welcomed) {
          this.fail('无法连接到房间。请确认：① 房间码正确且房主仍在房间页面；② 双方尽量连同一 Wi-Fi 或手机热点；③ 关闭代理/VPN 后重试（跨运营商移动网络可能无法直连）');
        } else {
          this.h.onHostGone();
        }
        return;
      }
      this.retryCount += 1;
      this.closeAttempt();
      const p = this.peer;
      if (p && !p.destroyed && p.open && !p.disconnected) {
        this.status(`正在重试连接房主……（第 ${this.retryCount} 次）`);
        this.connectOnce();
      } else if (p && !p.destroyed) {
        // 信令仍在建立中（peerTimer 负责超时后丢弃重建）
        this.status(`正在重连联机信令服务器……（第 ${this.retryCount} 次）`);
      } else {
        this.status(`正在重连联机信令服务器……（第 ${this.retryCount} 次）`);
        this.spawnPeer();
      }
    }, 2500);
  }

  private connectOnce(): void {
    if (this.destroyed || this.fatal || this.welcomed || this.connecting) return;
    const peer = this.peer;
    if (!peer || peer.destroyed || !peer.open || peer.disconnected) return;
    this.connecting = true;
    let conn: DataConnection;
    try {
      conn = peer.connect(PEER_PREFIX + this.code, { reliable: true });
    } catch {
      this.connecting = false;
      this.beginRetry();
      return;
    }
    this.conn = conn;
    this.status('正在打通 P2P 通道（跨网络通常 2–10 秒）……');
    this.armAttemptTimer(12000, conn, 'P2P 直连超时，正在重试……（建议双方连同一 Wi-Fi 或开手机热点）');

    let opened = false;
    conn.on('open', () => {
      if (this.destroyed || this.fatal || this.conn !== conn) return;
      opened = true;
      this.connecting = false;
      this.unavailCount = 0;
      this.status('已连上房主，正在握手……');
      this.startHello(conn);
      this.armAttemptTimer(8000, conn, '房主握手超时，正在重试……');
    });
    conn.on('data', (raw) => this.onData(raw));
    conn.on('close', () => this.onConnLost(conn));
    conn.on('error', () => this.onConnLost(conn));
    try {
      const pc = (conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
      if (pc) {
        pc.addEventListener('iceconnectionstatechange', () => {
          if (this.destroyed || this.fatal || opened || this.welcomed || this.conn !== conn) return;
          if (pc.iceConnectionState === 'failed') {
            this.status('P2P 直连失败（双方网络 NAT 受限），正在重试……（建议同一 Wi-Fi 或手机热点）', true);
            this.closeAttempt();
            this.beginRetry();
          }
        });
      }
    } catch {
      /* noop */
    }
  }

  private fail(msg: string): void {
    if (this.fatal) return;
    this.fatal = true;
    this.closeAttempt();
    this.clearRetryTimer();
    this.clearPeerTimer();
    this.dropPeer();
    this.status(msg, true);
  }

  private onConnLost(conn: DataConnection): void {
    if (this.destroyed || this.fatal || conn !== this.conn) return;
    this.clearHello();
    this.clearAttemptTimer();
    this.connecting = false;
    this.conn = null;
    if (this.welcomed) {
      this.hadLost = true;
      this.status('与房主的连接中断，正在重连……');
    } else {
      this.status('与房主的连接中断，正在重试……', true);
    }
    this.beginRetry();
  }

  private onData(raw: unknown): void {
    const msg = raw as NetMessage;
    if (!msg || typeof msg !== 'object' || !('k' in msg)) return;
    if (msg.k === 'welcome') {
      const wasWelcomed = this.welcomed;
      this.welcomed = true;
      this.myPid = msg.pid;
      this.connecting = false;
      this.unavailCount = 0;
      this.retryCount = 0;
      this.retryStart = 0;
      this.clearRetryTimer();
      this.clearAttemptTimer();
      this.clearHello();
      if (wasWelcomed) {
        if (this.hadLost) this.h.onReconnected(msg.pid);
        this.status('已重新连接房间');
      } else {
        this.status('已连接，等待大厅同步……');
      }
      this.hadLost = false;
    } else if (msg.k === 'lobby') {
      this.h.onLobby(msg.code, msg.players, msg.hostPid, msg.monsterPid);
    } else if (msg.k === 'start') {
      this.h.onStart(msg.seed, msg.monsterPid, msg.players);
    } else if (msg.k === 'snap') {
      this.h.onSnap(msg.snap, msg.events || []);
    } else if (msg.k === 'err') {
      this.fail(msg.msg || '无法加入房间');
    }
  }

  sendInput(frame: InputFrame): void {
    if (this.destroyed || this.fatal || !this.conn || !this.conn.open) return;
    try {
      this.conn.send({ k: 'input', frame } as NetMessage);
    } catch {
      /* noop */
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.clearRetryTimer();
    this.clearAttemptTimer();
    this.clearPeerTimer();
    this.clearHello();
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
