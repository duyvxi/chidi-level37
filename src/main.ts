import './style.css';
import { Simulation } from './sim/sim';
import { GameView } from './view/view';
import { SoundManager } from './audio/sound';
import { InputController } from './input';
import { Hud } from './ui/hud';
import { LayoutEditor } from './ui/layoutEditor';
import {
  applyControlToDom,
  applyLayout,
  clampJoyOpacity,
  loadSettings,
  saveSettings,
  type ControlId,
  type LayoutConfig,
  type SettingsData,
} from './ui/layout';
import { GATE, SLIDES, slidePointAt } from './sim/world';
import { emptyInput, type SimEvent, type InputState } from './sim/config';
import {
  NetHost,
  NetClient,
  normalizeCode,
  inputToFrame,
  frameHasEdge,
  interpolateSnapshots,
  type LobbyPlayer,
  type StartDef,
} from './net/net';
import type { SimSnapshot, InputFrame } from './sim/snapshot';
import type { PlayerRole } from './sim/sim';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
};

// ───────── 设备判定（?mobile=1 可强制触屏 UI，用于验证/截图） ─────────
const params = new URLSearchParams(location.search);
const coarse = window.matchMedia('(pointer: coarse)').matches;
const fine = window.matchMedia('(pointer: fine)').matches;
const isDesktop = params.has('mobile') ? false : coarse ? false : fine;
document.body.classList.add(isDesktop ? 'desktop' : 'touch');
if (params.has('mobile')) document.body.classList.add('force-mobile');

// ───────── 横竖屏适配：手机竖屏（含微信/QQ 等锁定竖屏的内置浏览器）自动把整个游戏旋转 90° 横屏显示 ─────────
// rot90：#app 旋转 90°，本地宽=视口高、本地高=视口宽；w640/h500/h520 为按「旋转后的本地宽高」切换的紧凑布局类
const rootEl = document.documentElement;
const savedSettings: SettingsData = loadSettings();
function syncLayout(): void {
  const rotated = window.matchMedia('(orientation: portrait) and (pointer: coarse)').matches;
  rootEl.classList.toggle('rot90', rotated);
  const lw = rotated ? window.innerHeight : window.innerWidth;
  const lh = rotated ? window.innerWidth : window.innerHeight;
  rootEl.style.setProperty('--rot-w', `${lw}px`);
  rootEl.style.setProperty('--rot-h', `${lh}px`);
  rootEl.classList.toggle('w640', lw <= 640);
  rootEl.classList.toggle('h500', lh <= 500);
  rootEl.classList.toggle('h520', lh <= 520);
}
syncLayout();
window.addEventListener('resize', () => {
  syncLayout();
  applyLayout(settings.layout);
  layoutEditor?.refreshIfOpen();
  view?.resize();
});
window.addEventListener('orientationchange', () => {
  syncLayout();
  applyLayout(settings.layout);
  layoutEditor?.refreshIfOpen();
  view?.resize();
});

const canvas = $<HTMLCanvasElement>('game');
const lookZone = $('lookZone');
const joyZone = $('joystickZone');
const joyBase = $('joyBase');
const joyKnob = $('joyKnob');
const btnJump = $<HTMLButtonElement>('btnJump');
const btnDecoy = $<HTMLButtonElement>('btnDecoy');
const btnGate = $<HTMLButtonElement>('btnGate');
const startOverlay = $('startOverlay');
const pauseOverlay = $('pauseOverlay');
const resultOverlay = $('resultOverlay');
const caughtFade = $('caughtFade');
const sensInput = $<HTMLInputElement>('sens');
const sensVal = $('sensVal');
const muteBtn = $<HTMLButtonElement>('muteBtn');
const btnLight = $<HTMLButtonElement>('btnLight');
const settingsOverlay = $('settingsOverlay');
const setSens = $<HTMLInputElement>('setSens');
const setSensVal = $('setSensVal');
const setJoyOpacity = $<HTMLInputElement>('setJoyOpacity');
const setJoyOpacityVal = $('setJoyOpacityVal');
const setMute = $<HTMLButtonElement>('setMute');
const playerNameInput = $<HTMLInputElement>('playerName');
const createRoomBtn = $<HTMLButtonElement>('createRoomBtn');
const joinCodeInput = $<HTMLInputElement>('joinCode');
const joinRoomBtn = $<HTMLButtonElement>('joinRoomBtn');
const lobbyOverlay = $('lobbyOverlay');
const lobbyCodeRow = $('lobbyCodeRow');
const lobbyCodeEl = $('lobbyCode');
const copyCodeBtn = $<HTMLButtonElement>('copyCodeBtn');
const lobbyStatus = $('lobbyStatus');
const lobbyPlayersEl = $('lobbyPlayers');
const lobbyMonsterSel = $<HTMLSelectElement>('lobbyMonster');
const lobbyStartBtn = $<HTMLButtonElement>('lobbyStartBtn');
const lobbyLeaveBtn = $<HTMLButtonElement>('lobbyLeaveBtn');
const resAgainBtn = $<HTMLButtonElement>('resAgain');
const resLobbyBtn = $<HTMLButtonElement>('resLobbyBtn');

// v1.6 设置与自定义布局
const settings: SettingsData = savedSettings;
let layoutEditor: LayoutEditor | null = null;

const hud = new Hud();
const sound = new SoundManager();

let sim = new Simulation({ seed: 20261222 });
let view: GameView;
try {
  view = new GameView(canvas);
} catch (err) {
  const panel = document.querySelector('#startOverlay .panel') as HTMLElement | null;
  if (panel) {
    panel.innerHTML =
      '<div class="eyebrow">WEBGL 不可用</div><h1 class="title">池底</h1><p class="lead">当前浏览器/设备未能创建 WebGL 上下文。请换用支持 WebGL 的现代浏览器（Chrome / Edge / Safari / 微信内置浏览器较新版本），或关闭无硬件加速模式后重试。</p>';
  }
  throw err;
}

let state: 'menu' | 'playing' | 'paused' | 'result' = 'menu';
let lastSpawnSeq = sim.player.spawnSeq;
let last = performance.now();
let menuT = 0;
const eventsLog: SimEvent[] = [];

const input = new InputController(
  canvas,
  lookZone,
  joyZone,
  joyBase,
  joyKnob,
  btnJump,
  btnDecoy,
  btnGate,
  () => {
    if (state === 'playing' && isDesktop) input.requestLock();
  },
  () => {
    if (state === 'playing') pauseGame();
    else if (state === 'paused') resumeGame();
  },
);

function showOverlay(name: 'none' | 'start' | 'pause' | 'result' | 'settings' | 'layout' | 'lobby'): void {
  startOverlay.classList.toggle('hidden', name !== 'start');
  pauseOverlay.classList.toggle('hidden', name !== 'pause');
  resultOverlay.classList.toggle('hidden', name !== 'result');
  settingsOverlay.classList.toggle('hidden', name !== 'settings');
  $('layoutOverlay').classList.toggle('hidden', name !== 'layout');
  $('lobbyOverlay').classList.toggle('hidden', name !== 'lobby');
}

let settingsReturn: 'start' | 'pause' | 'lobby' = 'start';
function openSettings(from: 'start' | 'pause' | 'lobby' = 'start'): void {
  settingsReturn = from;
  syncSettingsUi();
  showOverlay('settings');
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}
function closeSettings(): void {
  if (layoutEditor?.isOpen()) layoutEditor.close();
  showOverlay(settingsReturn);
  if (settingsReturn === 'start' && state === 'menu') last = performance.now();
}
function syncSettingsUi(): void {
  sensInput.value = String(settings.sens);
  sensVal.textContent = settings.sens.toFixed(1);
  setSens.value = String(settings.sens);
  setSensVal.textContent = settings.sens.toFixed(1);
  const muted = sound.isMuted;
  muteBtn.textContent = muted ? '音效：关' : '音效：开';
  setMute.textContent = muted ? '音效：关' : '音效：开';
  setJoyOpacity.value = String(settings.layout.joyOpacity);
  setJoyOpacityVal.textContent = `${Math.round(settings.layout.joyOpacity * 100)}%`;
}
function setSensValue(v: number): void {
  settings.sens = Math.max(0.4, Math.min(2, v));
  input.sens = settings.sens;
  saveSettings(settings);
  syncSettingsUi();
}
function onLayoutChanged(cfg: LayoutConfig): void {
  settings.layout = cfg;
  saveSettings(settings);
}

// ───────── v1.6 联机（WebRTC P2P · 房主权威）─────────
type NetMode = 'single' | 'host' | 'client' | 'local';
let netMode: NetMode = 'single';
let netHost: NetHost | null = null;
let netClient: NetClient | null = null;
let roomCode = '';
let lobbyList: LobbyPlayer[] = [];
let lobbyHostPid = 0;
let lobbyMonsterPid: number | null = 0;
let myPid = 0;
let netCreating = false;
let lastSnapSentAt = 0;
let netEventsBuf: SimEvent[] = [];
let lastInputSentAt = 0;
let lastInputSig = '';
const snapBuf: { t: number; snap: SimSnapshot }[] = [];

function getPlayerName(): string {
  const n = playerNameInput.value.trim().slice(0, 8);
  try {
    localStorage.setItem('chidi.name', n);
  } catch {
    /* noop */
  }
  return n || '玩家';
}

function leaveNet(): void {
  netHost?.destroy();
  netClient?.destroy();
  netHost = null;
  netClient = null;
  netMode = 'single';
  netCreating = false;
  myPid = 0;
  roomCode = '';
  lobbyList = [];
  lobbyMonsterPid = 0;
  snapBuf.length = 0;
  netEventsBuf = [];
}

function renderLobby(): void {
  const isHost = netMode === 'host';
  lobbyCodeRow.classList.toggle('hidden', !isHost);
  lobbyCodeEl.textContent = roomCode || '------';
  lobbyMonsterSel.disabled = !isHost;
  if (isHost) {
    lobbyStatus.textContent =
      lobbyList.length < 2 ? '房间已创建 · 把 6 位房间码发给朋友（2–6 人）' : '房间已就绪 · 选择初始怪物后开始游戏';
  } else {
    const onlineCount = lobbyList.filter((p) => p.online).length;
    lobbyStatus.classList.remove('err');
    lobbyStatus.textContent = `已加入房间 · 等待房主开始（${onlineCount}/${lobbyList.length} 在线）`;
  }
  // 玩家列表
  lobbyPlayersEl.innerHTML = lobbyList
    .map((p) => {
      const tags: string[] = [];
      if (p.pid === lobbyHostPid) tags.push('房主');
      if (p.pid === lobbyMonsterPid) tags.push('怪物');
      if (p.pid === myPid && netMode !== 'host') tags.push('你');
      else if (p.pid === myPid && netMode === 'host') tags.push('你');
      const roleCls = p.pid === lobbyMonsterPid ? 'monster' : '';
      return `<div class="lobby-player ${p.online ? '' : 'offline'}"><span class="lp-name">${escapeHtml(p.name)}${p.online ? '' : '（离线）'}</span><span class="lp-tags">${tags
        .map((t) => `<span class="lp-tag ${t === '怪物' ? roleCls : ''}">${t}</span>`)
        .join('')}</span></div>`;
    })
    .join('');
  // 怪物选择
  const online = lobbyList.filter((p) => p.online);
  const cur = lobbyMonsterPid ?? online[0]?.pid ?? 0;
  lobbyMonsterSel.innerHTML = lobbyList
    .map(
      (p) =>
        `<option value="${p.pid}" ${p.pid === cur ? 'selected' : ''}>${escapeHtml(p.name)}${p.pid === myPid ? '（你）' : ''}${
          p.online ? '' : '（离线）'
        }</option>`,
    )
    .join('');
  // 开始按钮
  if (isHost) {
    lobbyStartBtn.classList.remove('hidden');
    lobbyStartBtn.disabled = online.length < 2;
    lobbyStartBtn.textContent = online.length < 2 ? '等待玩家加入（≥2 人）' : '开始游戏';
  } else {
    lobbyStartBtn.classList.add('hidden');
  }
}

function escapeHtml(str: string): string {
  return str.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

function dispatchEvent(ev: SimEvent): void {
  if (
    ev.type !== 'ripple' ||
    ev.source === 'water' ||
    ev.source === 'collapse' ||
    ev.source === 'splash' ||
    ev.source === 'decoy' ||
    ev.source === 'slide'
  ) {
    if (eventsLog.length < 400) eventsLog.push(ev);
  }
  hud.onEvent(ev);
  view.onEvent(ev, sim);
  sound.onEvent(ev);
}

async function hostRoom(): Promise<void> {
  if (netMode !== 'single' || netCreating) return;
  netCreating = true;
  createRoomBtn.disabled = true;
  lobbyStatus.textContent = '正在连接公共信令并创建房间……';
  lobbyStatus.classList.remove('err');
  lobbyPlayersEl.innerHTML = '';
  lobbyCodeRow.classList.add('hidden');
  lobbyStartBtn.classList.add('hidden');
  lobbyMonsterSel.innerHTML = '';
  showOverlay('lobby');
  const host = new NetHost({
    onStatus(text, isError) {
      lobbyStatus.textContent = text;
      lobbyStatus.classList.toggle('err', !!isError);
    },
    onLobby(code, players, hostPid, monsterPid) {
      roomCode = code;
      lobbyList = players;
      lobbyHostPid = hostPid;
      lobbyMonsterPid = monsterPid;
      if (state === 'menu') renderLobby();
      else if (netHost && state === 'result') renderLobby();
    },
    onStart(seed, _monsterPid, players) {
      startMultiRound(seed, players, 0, 'host');
    },
    onPeerConnection(pid, online) {
      const pl = sim.players[pid];
      const name = pl?.name ?? lobbyList.find((p) => p.pid === pid)?.name ?? `玩家${pid}`;
      if (pl) pl.online = online;
      if (state === 'playing' || state === 'paused') {
        hud.toast(online ? `${name} 重新连上了` : `${name} 掉线了（30 秒内可重连）`, 2.6);
      } else if (state === 'menu' && netMode === 'host') {
        renderLobby();
      }
    },
    onPeerTimeout(pid) {
      const m = sim.monsterOf(pid);
      if (m && m.ownerPid === pid) {
        m.ownerPid = null;
        hud.toast(`${sim.players[pid]?.name ?? '玩家'} 掉线超过 30 秒 · 其怪物已交由 AI 接管`, 3.4);
      }
    },
  });
  netHost = host;
  try {
    const code = await host.start(getPlayerName());
    netMode = 'host';
    myPid = 0;
    roomCode = code;
    lobbyList = host.players.map((p) => ({ ...p }));
    lobbyMonsterPid = host.monsterPid;
    renderLobby();
  } catch (e) {
    host.destroy();
    netHost = null;
    lobbyStatus.textContent = `创建房间失败：${(e as Error).message || '网络不可用'}。请检查网络后重试（也可先玩单机）。`;
    lobbyStatus.classList.add('err');
  } finally {
    netCreating = false;
    createRoomBtn.disabled = false;
  }
}

function joinRoom(): void {
  if (netMode === 'host' || netCreating) return;
  // 允许在上一次加入失败/中断后直接改码重试（不必先离开房间）
  if (netMode !== 'single') leaveNet();
  const code = normalizeCode(joinCodeInput.value);
  if (code.length !== 6) {
    lobbyStatus.textContent = '请输入 6 位房间码';
    lobbyStatus.classList.add('err');
    showOverlay('lobby');
    return;
  }
  lobbyStatus.textContent = '正在连接公共信令……';
  lobbyStatus.classList.remove('err');
  lobbyPlayersEl.innerHTML = '';
  lobbyCodeRow.classList.add('hidden');
  lobbyStartBtn.classList.add('hidden');
  lobbyMonsterSel.innerHTML = '';
  showOverlay('lobby');
  const client = new NetClient({
    onStatus(text, isError) {
      lobbyStatus.textContent = text;
      lobbyStatus.classList.toggle('err', !!isError);
    },
    onLobby(c, players, hostPid, monsterPid) {
      roomCode = c;
      lobbyList = players;
      lobbyHostPid = hostPid;
      lobbyMonsterPid = monsterPid;
      if (state === 'menu') renderLobby();
    },
    onStart(seed, _monsterPid, players) {
      myPid = client.myPid;
      startMultiRound(seed, players, myPid, 'client');
    },
    onSnap(snap, events) {
      onClientSnap(snap, events);
    },
    onReconnected(pid) {
      myPid = pid;
      hud.toast('已重新连接房间', 2.4);
    },
    onHostGone() {
      if (netMode !== 'client') return;
      leaveNet();
      hud.toast('房主已离开房间', 3);
      backToMenu();
    },
  });
  netClient = client;
  netMode = 'client';
  myPid = 0;
  client.join(code, getPlayerName());
}

function onClientSnap(snap: SimSnapshot, events: SimEvent[]): void {
  if (netMode !== 'client') return;
  if (state !== 'playing' && state !== 'paused' && state !== 'result') return;
  const lastT = snapBuf.length ? snapBuf[snapBuf.length - 1].t : -Infinity;
  if (snap.t + 1e-6 < lastT) return;
  snapBuf.push({ t: snap.t, snap });
  while (snapBuf.length > 24) snapBuf.shift();
  if (events.length) {
    for (const ev of events) {
      if (state === 'playing') dispatchEvent(ev);
      else hud.onEvent(ev);
    }
  }
  if (snap.st !== 'playing') applyClientSnapshot(snap);
}

function applyClientSnapshot(snap: SimSnapshot): void {
  sim.applySnapshot(snap);
}

function clientInterpolatedSnapshot(): SimSnapshot | null {
  if (!snapBuf.length) return null;
  const latest = snapBuf[snapBuf.length - 1].snap;
  if (snapBuf.length === 1) return snapBuf[0].snap;
  const target = latest.t - 0.1;
  let idx = -1;
  for (let i = snapBuf.length - 2; i >= 0; i--) {
    if (snapBuf[i].t <= target) {
      idx = i;
      break;
    }
  }
  if (idx < 0) return snapBuf[0].snap;
  const a = snapBuf[idx];
  const b = snapBuf[idx + 1];
  if (!b) return a.snap;
  const alpha = b.t > a.t ? Math.min(1, Math.max(0, (target - a.t) / (b.t - a.t))) : 1;
  return interpolateSnapshots(a.snap, b.snap, alpha);
}

function startRound(seed?: number): void {
  if (netMode !== 'single') leaveNet();
  sound.init();
  const s = seed ?? ((Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0);
  sim = new Simulation({ seed: s });
  view.reset(sim);
  input.resetForRound();
  hud.reset();
  hud.showHud(true);
  showOverlay('none');
  caughtFade.classList.remove('show');
  state = 'playing';
  lastSpawnSeq = sim.player.spawnSeq;
  last = performance.now();
  hud.toast('找到 3 把钥匙，打开排水闸', 4.2);
  if (isDesktop) input.requestLock();
}

function startMultiRound(seed: number, defs: StartDef[], localPid: number, mode: 'host' | 'client'): void {
  sound.init();
  const players = defs.map((d) => ({ name: d.name, role: d.role as PlayerRole }));
  sim = new Simulation({ seed, players, localPid, multiplayer: true });
  view.reset(sim);
  input.resetForRound();
  hud.reset();
  hud.showHud(true);
  showOverlay('none');
  caughtFade.classList.remove('show');
  state = 'playing';
  lastSpawnSeq = sim.player.spawnSeq;
  last = performance.now();
  lastSnapSentAt = 0;
  netEventsBuf = [];
  snapBuf.length = 0;
  lastInputSentAt = 0;
  lastInputSig = '';
  const isMon = sim.player.role === 'monster';
  if (mode === 'host') {
    hud.toast(isMon ? `联机感染局开始 · 你是怪物 · 房间码 ${roomCode}` : `联机感染局开始 · 房间码 ${roomCode}`, 4.0);
  } else {
    hud.toast(isMon ? '你是怪物 · 0:10 入场，0:30 后可攻击' : '找到 3 把钥匙，打开排水闸', 4.2);
  }
  if (isDesktop) input.requestLock();
}

function pauseGame(): void {
  if (state !== 'playing') return;
  state = 'paused';
  showOverlay('pause');
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

function resumeGame(): void {
  if (state !== 'paused') return;
  state = 'playing';
  showOverlay('none');
  last = performance.now();
  if (isDesktop) input.requestLock();
}

function showResult(): void {
  if (state === 'result') return;
  state = 'result';
  caughtFade.classList.remove('show');
  hud.showHud(false);
  if (document.pointerLockElement === canvas) document.exitPointerLock();
  const res = sim.getResult();
  hud.fillResult(res);
  const multi = netMode !== 'single';
  resAgainBtn.classList.toggle('hidden', multi);
  resLobbyBtn.classList.toggle('hidden', !multi);
  if (multi && netMode === 'host' && netHost) {
    // 自动轮换：下一局初始怪轮给下一位在线玩家
    const online = netHost.players.filter((p) => p.online);
    if (online.length > 1) {
      const curIdx = online.findIndex((p) => p.pid === netHost!.monsterPid);
      const next = online[(curIdx + 1) % online.length];
      if (next && next.pid !== netHost.monsterPid) netHost.setMonsterPid(next.pid);
    }
  }
  showOverlay('result');
}

function backToMenu(): void {
  state = 'menu';
  if (netMode !== 'single') leaveNet();
  sim = new Simulation({ seed: 20261222 });
  view.reset(sim);
  input.resetForRound();
  overlayClean();
  hud.showHud(false);
  hud.reset();
  showOverlay('start');
}

function overlayClean(): void {
  caughtFade.classList.remove('show');
}

document.addEventListener('pointerlockchange', () => {
  if (isDesktop && state === 'playing' && document.pointerLockElement !== canvas) {
    pauseGame();
  }
});
document.addEventListener('pointerlockerror', () => {
  if (state === 'playing') hud.toast('鼠标锁定失败 · 点击画面重试', 2.2);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'playing') pauseGame();
});

// ───────── UI 绑定 ─────────
$('startBtn').addEventListener('click', () => startRound());
$('pauseBtn').addEventListener('click', () => pauseGame());
$('pauseResume').addEventListener('click', () => resumeGame());
$('pauseRestart').addEventListener('click', () => startRound());
$('resAgain').addEventListener('click', () => startRound());
$('resHome').addEventListener('click', () => backToMenu());
resLobbyBtn.addEventListener('click', () => {
  if (netMode === 'single' || netMode === 'local') {
    backToMenu();
    return;
  }
  state = 'menu';
  hud.showHud(false);
  if (document.pointerLockElement === canvas) document.exitPointerLock();
  showOverlay('lobby');
  renderLobby();
});
createRoomBtn.addEventListener('click', () => {
  void hostRoom();
});
joinRoomBtn.addEventListener('click', () => joinRoom());
joinCodeInput.addEventListener('input', () => {
  joinCodeInput.value = normalizeCode(joinCodeInput.value);
});
joinCodeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') joinRoom();
});
lobbyLeaveBtn.addEventListener('click', () => {
  const wasHost = netMode === 'host';
  leaveNet();
  if (state === 'playing' || state === 'paused' || state === 'result') {
    backToMenu();
  } else {
    showOverlay('start');
    if (wasHost) lobbyStatus.textContent = '';
    lobbyStatus.classList.remove('err');
  }
});
lobbyMonsterSel.addEventListener('change', () => {
  if (netMode !== 'host' || !netHost) return;
  const pid = parseInt(lobbyMonsterSel.value, 10);
  netHost.setMonsterPid(Number.isFinite(pid) ? pid : null);
});
lobbyStartBtn.addEventListener('click', () => {
  if (netMode !== 'host' || !netHost) return;
  const online = netHost.players.filter((p) => p.online);
  if (online.length < 2) {
    hud.toast('至少需要 2 名玩家才能开始联机感染局', 2.6);
    return;
  }
  const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
  netHost.startGame(seed);
});
copyCodeBtn.addEventListener('click', () => {
  const code = roomCode;
  if (!code) return;
  const done = () => hud.toast(`已复制房间码 ${code}`, 2.0);
  try {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(code).then(done).catch(() => hud.toast(`房间码：${code}`, 3));
    } else {
      hud.toast(`房间码：${code}`, 3);
    }
  } catch {
    hud.toast(`房间码：${code}`, 3);
  }
});
sensInput.addEventListener('input', () => setSensValue(parseFloat(sensInput.value) || 1));
setSens.addEventListener('input', () => setSensValue(parseFloat(setSens.value) || 1));
muteBtn.addEventListener('click', () => {
  sound.toggleMute();
  settings.muted = sound.isMuted;
  saveSettings(settings);
  syncSettingsUi();
});
setMute.addEventListener('click', () => {
  sound.toggleMute();
  settings.muted = sound.isMuted;
  saveSettings(settings);
  syncSettingsUi();
});
$('openSettingsBtn').addEventListener('click', () => openSettings('start'));
$('pauseSettings').addEventListener('click', () => openSettings('pause'));
$('settingsBtn').addEventListener('click', () => {
  if (state === 'playing') pauseGame();
  openSettings(state === 'menu' ? 'start' : 'pause');
});
$('settingsClose').addEventListener('click', () => closeSettings());
$('setJoyOpacity').addEventListener('input', () => {
  const v = clampJoyOpacity(parseFloat(setJoyOpacity.value) || 1);
  settings.layout = { ...settings.layout, joyOpacity: v };
  applyControlToDom(settings.layout, 'joystick' as ControlId);
  setJoyOpacityVal.textContent = `${Math.round(v * 100)}%`;
  saveSettings(settings);
});
$('setResetLayout').addEventListener('click', () => {
  settings.layout = { controls: {}, joyOpacity: 1 };
  applyLayout(settings.layout);
  saveSettings(settings);
  syncSettingsUi();
  layoutEditor?.refreshIfOpen();
});
$('openLayoutBtn').addEventListener('click', () => {
  showOverlay('layout');
  layoutEditor?.open(settings.layout);
});
$('layoutDone').addEventListener('click', () => {
  showOverlay('settings');
  syncSettingsUi();
});
function syncLightUi(on: boolean): void {
  btnLight.classList.toggle('on', on);
  btnLight.setAttribute('aria-pressed', on ? 'true' : 'false');
}
function toggleLight(): void {
  syncLightUi(view.toggleFlashlight());
}
btnLight.addEventListener('click', () => toggleLight());
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyF' && !e.repeat && (state === 'playing' || state === 'paused')) toggleLight();
});
syncLightUi(true);

// 初始化设置（灵敏度 / 静音 / 自定义布局）
input.sens = settings.sens;
try {
  const savedName = localStorage.getItem('chidi.name');
  if (savedName) playerNameInput.value = savedName;
} catch {
  /* noop */
}
sound.setMuted(settings.muted);
applyLayout(settings.layout);
layoutEditor = new LayoutEditor(onLayoutChanged);
syncSettingsUi();

view.reset(sim);
hud.reset();
hud.showHud(false);
showOverlay('start');

// ───────── 主循环 ─────────
function frame(now: number): void {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (!(dt > 0)) dt = 0;
  if (dt > 0.05) dt = 0.05;

  if (state === 'playing') {
    if (netMode === 'host' && netHost) {
      // 房主：本地输入 + 各端输入帧 → 权威模拟 → 20Hz 快照广播
      const local = input.buildInput();
      const inputs = netHost.collectInputs(local, myPid);
      sim.updateMulti(dt, inputs);
      const evs = sim.drainEvents();
      for (const ev of evs) {
        dispatchEvent(ev);
        netEventsBuf.push(ev);
      }
      if (now - lastSnapSentAt >= 50) {
        lastSnapSentAt = now;
        const snap = sim.exportSnapshot();
        netHost.broadcastSnap(snap, netEventsBuf, (pid) => {
          const pl = sim.players[pid];
          const mm = sim.monsterOf(pid);
          return !!mm || (!!pl && (pl.role === 'monster' || pl.infected));
        });
        netEventsBuf = [];
      }
    } else if (netMode === 'local') {
      // 本地联机调试：仅本地玩家有输入，其余玩家静止
      const local = input.buildInput();
      const inputs: Record<number, InputState> = {};
      for (const pl of sim.players) inputs[pl.pid] = pl.pid === sim.localPid ? local : emptyInput();
      sim.updateMulti(dt, inputs);
      for (const ev of sim.drainEvents()) dispatchEvent(ev);
    } else if (netMode === 'client') {
      // 客户端：只上行输入 + 应用插值快照
      const inp = input.buildInput();
      const frame = inputToFrame(myPid, inp);
      const sig = `${frame.r}${frame.q}${frame.i}`;
      if (frameHasEdge(frame) || sig !== lastInputSig || performance.now() - lastInputSentAt >= 33) {
        netClient?.sendInput(frame);
        lastInputSentAt = performance.now();
        lastInputSig = sig;
      }
      const snapNow = clientInterpolatedSnapshot();
      if (snapNow) applyClientSnapshot(snapNow);
    } else {
      const inp = input.buildInput();
      sim.update(dt, inp);
      const evs = sim.drainEvents();
      for (const ev of evs) dispatchEvent(ev);
    }

    if (sim.player.spawnSeq !== lastSpawnSeq) {
      lastSpawnSeq = sim.player.spawnSeq;
      input.resetLook();
    }
    // 滑梯期间镜头沿滑道切线自动转向
    if (sim.player.mode === 'slide') {
      const sl = SLIDES[sim.player.slideIdx] ?? SLIDES[0];
      const t = Math.min(1, sim.player.slideT / sl.duration);
      const a = slidePointAt(sim.player.slideIdx, t);
      const b = slidePointAt(sim.player.slideIdx, Math.min(1, t + 0.01));
      const tyaw = Math.atan2(-(b.x - a.x), -(b.z - a.z));
      let dy = tyaw - input.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      input.yaw += dy * Math.min(1, dt * 5);
      input.pitch += (-0.06 - input.pitch) * Math.min(1, dt * 4);
    }

    view.sync(sim, dt, input.yaw, input.pitch, false);
    hud.update(sim, dt, input.yaw);
    sound.update(sim, dt);
    caughtFade.classList.toggle('show', sim.player.mode === 'caught' && sim.status === 'playing');

    if (sim.status !== 'playing') {
      showResult();
    }
  } else if (state === 'menu') {
    menuT += dt;
    view.sync(sim, dt, -Math.PI / 2 + Math.sin(menuT * 0.16) * 0.06, 0.025, true);
    sound.update(sim, dt);
  } else if (state === 'paused') {
    view.sync(sim, 0, input.yaw, input.pitch, true);
  } else {
    view.sync(sim, dt, input.yaw, input.pitch, true);
    sound.update(sim, dt);
  }
  view.render();
}
requestAnimationFrame((t) => {
  last = t;
  requestAnimationFrame(frame);
});

// ───────── 调试 / 自动化验证接口（不参与玩法；便于我实机截图与排查） ─────────
interface DebugApi {
  get sim(): Simulation;
  readonly view: GameView;
  readonly input: InputController;
  readonly hud: Hud;
  readonly sound: SoundManager;
  readonly state: string;
  readonly eventsLog: SimEvent[];
  startRound(seed?: number): void;
  pauseGame(): void;
  resumeGame(): void;
  backToMenu(): void;
  teleport(x: number, z: number, yaw?: number, pitch?: number): void;
  lookAt(x: number, z: number): void;
  camera(): { x: number; z: number; yaw: number; pitch: number };
  readonly netMode: string;
  readonly roomCode: string;
  hostRoom(): Promise<void>;
  joinRoom(code: string): void;
  startMulti(seed: number, players: { name: string; role: 'survivor' | 'monster' }[], localPid?: number): void;
}
const debugApi: DebugApi = {
  get sim() {
    return sim;
  },
  view,
  input,
  hud,
  sound,
  get state() {
    return state;
  },
  eventsLog,
  startRound,
  pauseGame,
  resumeGame,
  backToMenu,
  teleport(x: number, z: number, yaw?: number, pitch?: number) {
    sim.debugPlace(x, z);
    if (yaw !== undefined) input.yaw = yaw;
    if (pitch !== undefined) input.pitch = pitch;
  },
  lookAt(x: number, z: number) {
    const p = sim.player;
    const dx = x - p.x;
    const dz = z - p.z;
    input.yaw = Math.atan2(-dx, -dz);
    input.pitch = 0;
  },
  camera() {
    return { x: sim.player.x, z: sim.player.z, yaw: input.yaw, pitch: input.pitch };
  },
  get netMode() {
    return netMode;
  },
  get roomCode() {
    return roomCode;
  },
  hostRoom,
  joinRoom(code: string) {
    joinCodeInput.value = normalizeCode(code);
    joinRoom();
  },
  startMulti(seed: number, players: { name: string; role: 'survivor' | 'monster' }[], localPid = 0) {
    if (netMode !== 'single') leaveNet();
    netMode = 'local';
    startMultiRound(seed, players, localPid, 'client');
  },
};
(window as unknown as { __game?: DebugApi }).__game = debugApi;

window.addEventListener('beforeunload', () => {
  leaveNet();
});

void GATE;
