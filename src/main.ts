import './style.css';
import { Simulation } from './sim/sim';
import { GameView } from './view/view';
import { SoundManager } from './audio/sound';
import { InputController } from './input';
import { Hud } from './ui/hud';
import { GATE, SLIDES, slidePointAt } from './sim/world';
import type { SimEvent } from './sim/config';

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
  view?.resize();
});
window.addEventListener('orientationchange', () => {
  syncLayout();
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

function showOverlay(name: 'none' | 'start' | 'pause' | 'result'): void {
  startOverlay.classList.toggle('hidden', name !== 'start');
  pauseOverlay.classList.toggle('hidden', name !== 'pause');
  resultOverlay.classList.toggle('hidden', name !== 'result');
}

function startRound(seed?: number): void {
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
  showOverlay('result');
}

function backToMenu(): void {
  state = 'menu';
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
sensInput.addEventListener('input', () => {
  const v = parseFloat(sensInput.value) || 1;
  input.sens = v;
  sensVal.textContent = v.toFixed(1);
});
muteBtn.addEventListener('click', () => {
  const muted = sound.toggleMute();
  muteBtn.textContent = muted ? '音效：关' : '音效：开';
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
    const inp = input.buildInput();
    sim.update(dt, inp);

    const evs = sim.drainEvents();
    for (const ev of evs) {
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
      view.onEvent(ev);
      sound.onEvent(ev);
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
};
(window as unknown as { __game?: DebugApi }).__game = debugApi;

void GATE;
