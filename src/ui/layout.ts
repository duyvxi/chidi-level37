/**
 * 触屏控件自定义布局（v1.6）
 * - 控件中心按本地屏幕宽高归一化（0..1），尺寸用倍率 scale（0.6–1.8）
 * - 未修改的控件使用默认值（随屏幕尺寸自适应）
 * - 持久化到 localStorage；可恢复默认
 */

export type ControlId = 'joystick' | 'look' | 'jump' | 'gate' | 'decoy' | 'light' | 'pause';

export interface ControlPos {
  /** 中心 x（0..1 本地宽） */
  x: number;
  /** 中心 y（0..1 本地高） */
  y: number;
  /** 缩放倍率 0.6–1.8 */
  scale: number;
}

export interface LayoutConfig {
  controls: Partial<Record<ControlId, ControlPos>>;
  /** 摇杆透明度 0.35–1 */
  joyOpacity: number;
}

export interface SettingsData {
  layout: LayoutConfig;
  sens: number;
  muted: boolean;
}

export const SCALE_MIN = 0.6;
export const SCALE_MAX = 1.8;
export const JOY_OPACITY_MIN = 0.35;
export const JOY_OPACITY_MAX = 1;

const LAYOUT_KEY = 'chidi.layout.v1';
const SETTINGS_KEY = 'chidi.settings.v1';

export interface ControlMeta {
  id: ControlId;
  label: string;
  /** 代理框的基准像素尺寸（按本地未缩放） */
  w: number;
  h: number;
  /** 是否支持缩放 */
  scalable: boolean;
  /** 是否以「区域矩形」形式显示 */
  box?: boolean;
}

export const CONTROLS: ControlMeta[] = [
  { id: 'joystick', label: '移动摇杆', w: 150, h: 150, scalable: true },
  { id: 'look', label: '视角滑动区', w: 260, h: 160, scalable: true, box: true },
  { id: 'jump', label: '跳跃 / 扑抓', w: 86, h: 86, scalable: true },
  { id: 'gate', label: '按住开门 / 普攻', w: 86, h: 86, scalable: true },
  { id: 'decoy', label: '诱饵', w: 62, h: 62, scalable: true },
  { id: 'light', label: '手电筒', w: 38, h: 38, scalable: true },
  { id: 'pause', label: '暂停', w: 38, h: 38, scalable: true },
];

export function defaultJoyOpacity(): number {
  return 1;
}

export function defaultLayout(): LayoutConfig {
  return { controls: {}, joyOpacity: defaultJoyOpacity() };
}

export function clampScale(s: number): number {
  if (!Number.isFinite(s)) return 1;
  return Math.max(SCALE_MIN, Math.min(SCALE_MAX, Math.round(s * 100) / 100));
}
export function clampJoyOpacity(v: number): number {
  if (!Number.isFinite(v)) return defaultJoyOpacity();
  return Math.max(JOY_OPACITY_MIN, Math.min(JOY_OPACITY_MAX, Math.round(v * 100) / 100));
}

/** 本地屏幕尺寸（rot90 时宽=视口高、高=视口宽） */
export function localSize(): { w: number; h: number } {
  const rotated = document.documentElement.classList.contains('rot90');
  return {
    w: rotated ? window.innerHeight : window.innerWidth,
    h: rotated ? window.innerWidth : window.innerHeight,
  };
}

/** 指针坐标 → 应用本地坐标（与 input.ts 一致） */
export function toLocalPoint(clientX: number, clientY: number): { x: number; y: number } {
  const rotated = document.documentElement.classList.contains('rot90');
  if (rotated) return { x: clientY, y: window.innerWidth - clientX };
  return { x: clientX, y: clientY };
}

/** 控件默认中心（归一化 0..1）与默认倍率 */
export function defaultControlPos(id: ControlId, w: number, h: number): ControlPos {
  const nx = (px: number) => Math.max(0.02, Math.min(0.98, px / Math.max(1, w)));
  const ny = (py: number) => Math.max(0.04, Math.min(0.96, py / Math.max(1, h)));
  switch (id) {
    case 'joystick':
      return { x: 0.23, y: 0.66, scale: 1 };
    case 'look':
      return { x: 0.73, y: 0.5, scale: 1 };
    case 'jump':
      return { x: nx(w - 163), y: ny(h - 63), scale: 1 };
    case 'gate':
      return { x: nx(w - 63), y: ny(h - 63), scale: 1 };
    case 'decoy':
      return { x: nx(w - 251), y: ny(h - 89), scale: 1 };
    case 'light':
      return { x: nx(77), y: ny(29), scale: 1 };
    case 'pause':
      return { x: nx(31), y: ny(29), scale: 1 };
  }
}

export function resolveControl(cfg: LayoutConfig, id: ControlId): ControlPos {
  const { w, h } = localSize();
  const def = defaultControlPos(id, w, h);
  const o = cfg.controls[id];
  if (!o) return def;
  return {
    x: Math.max(0.02, Math.min(0.98, Number.isFinite(o.x) ? o.x : def.x)),
    y: Math.max(0.04, Math.min(0.96, Number.isFinite(o.y) ? o.y : def.y)),
    scale: clampScale(o.scale ?? 1),
  };
}

export function loadLayout(): LayoutConfig {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (!raw) return defaultLayout();
    const obj = JSON.parse(raw) as Partial<LayoutConfig>;
    const controls: Partial<Record<ControlId, ControlPos>> = {};
    for (const c of CONTROLS) {
      const o = obj.controls?.[c.id];
      if (o && typeof o.x === 'number' && typeof o.y === 'number') {
        controls[c.id] = {
          x: Math.max(0.02, Math.min(0.98, o.x)),
          y: Math.max(0.04, Math.min(0.96, o.y)),
          scale: clampScale(o.scale ?? 1),
        };
      }
    }
    return { controls, joyOpacity: clampJoyOpacity(obj.joyOpacity ?? 1) };
  } catch {
    return defaultLayout();
  }
}

export function saveLayout(cfg: LayoutConfig): void {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(cfg));
  } catch {
    /* 存储不可用时忽略 */
  }
}

export function loadSettings(): SettingsData {
  let sens = 1;
  let muted = false;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const obj = JSON.parse(raw) as Partial<SettingsData>;
      if (typeof obj.sens === 'number' && obj.sens >= 0.4 && obj.sens <= 2) sens = obj.sens;
      if (typeof obj.muted === 'boolean') muted = obj.muted;
    }
  } catch {
    /* ignore */
  }
  return { layout: loadLayout(), sens, muted };
}

export function saveSettings(data: SettingsData): void {
  saveLayout(data.layout);
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ sens: data.sens, muted: data.muted }));
  } catch {
    /* ignore */
  }
}

// ───────── DOM 应用 ─────────

const BTN_DOM: Partial<Record<ControlId, string>> = {
  jump: 'btnJump',
  gate: 'btnGate',
  decoy: 'btnDecoy',
  light: 'btnLight',
  pause: 'pauseBtn',
};

function setPx(el: HTMLElement, prop: 'left' | 'top' | 'width' | 'height', px: number): void {
  el.style[prop] = `${px.toFixed(1)}px`;
}

/** 把一个控件布局应用到真实 DOM */
export function applyControlToDom(cfg: LayoutConfig, id: ControlId): void {
  const { w: W, h: H } = localSize();
  const pos = resolveControl(cfg, id);
  const cx = pos.x * W;
  const cy = pos.y * H;
  const root = document.documentElement;

  if (id === 'joystick') {
    const zone = document.getElementById('joystickZone');
    if (zone) {
      const zw = Math.max(120, Math.min(W * 0.9, W * 0.46 * pos.scale));
      const zh = Math.max(120, Math.min(H * 0.95, H * 0.68 * pos.scale));
      const left = Math.max(0, Math.min(W - zw, cx - zw / 2));
      const top = Math.max(0, Math.min(H - zh, cy - zh / 2));
      zone.style.left = `${left.toFixed(1)}px`;
      zone.style.top = `${top.toFixed(1)}px`;
      zone.style.width = `${zw.toFixed(1)}px`;
      zone.style.height = `${zh.toFixed(1)}px`;
      zone.style.right = 'auto';
      zone.style.bottom = 'auto';
    }
    // 摇杆基座/摇杆头尺寸与透明度
    root.style.setProperty('--joy-size', `${(116 * pos.scale).toFixed(1)}px`);
    root.style.setProperty('--joy-knob', `${(48 * pos.scale).toFixed(1)}px`);
    root.style.setProperty('--joy-opacity', String(clampJoyOpacity(cfg.joyOpacity)));
    return;
  }

  if (id === 'look') {
    const zone = document.getElementById('lookZone');
    if (zone) {
      const zw = Math.max(120, Math.min(W, W * 0.54 * pos.scale));
      const zh = Math.max(120, Math.min(H, H * 1.0 * pos.scale));
      const left = Math.max(0, Math.min(W - zw, cx - zw / 2));
      const top = Math.max(0, Math.min(H - zh, cy - zh / 2));
      zone.style.left = `${left.toFixed(1)}px`;
      zone.style.top = `${top.toFixed(1)}px`;
      zone.style.width = `${zw.toFixed(1)}px`;
      zone.style.height = `${zh.toFixed(1)}px`;
      zone.style.right = 'auto';
      zone.style.bottom = 'auto';
    }
    return;
  }

  const domId = BTN_DOM[id];
  if (!domId) return;
  const el = document.getElementById(domId);
  if (!el) return;
  el.style.position = 'absolute';
  setPx(el, 'left', cx);
  setPx(el, 'top', cy);
  el.style.right = 'auto';
  el.style.bottom = 'auto';
  el.style.margin = '0';
  el.style.transform = `translate(-50%, -50%) scale(${pos.scale})`;
  el.style.setProperty('--ctrl-s', String(pos.scale));
  el.style.zIndex = el.style.zIndex || '4';
}

export function applyLayout(cfg: LayoutConfig): void {
  for (const c of CONTROLS) applyControlToDom(cfg, c.id);
}

/** 读取控件当前屏幕盒（本地坐标，含缩放） */
export function controlBox(cfg: LayoutConfig, id: ControlId): { cx: number; cy: number; w: number; h: number; scale: number } {
  const { w: W, h: H } = localSize();
  const pos = resolveControl(cfg, id);
  const c = CONTROLS.find((x) => x.id === id)!;
  let bw = c.w;
  let bh = c.h;
  if (id === 'look') {
    bw = W * 0.54;
    bh = H;
  }
  if (id === 'joystick') {
    bw = W * 0.46;
    bh = H * 0.68;
  }
  return { cx: pos.x * W, cy: pos.y * H, w: bw * pos.scale, h: bh * pos.scale, scale: pos.scale };
}

export function setControlPos(cfg: LayoutConfig, id: ControlId, x: number, y: number, scale?: number): LayoutConfig {
  const cur = resolveControl(cfg, id);
  const next: LayoutConfig = {
    ...cfg,
    controls: {
      ...cfg.controls,
      [id]: {
        x: Math.max(0.02, Math.min(0.98, x)),
        y: Math.max(0.04, Math.min(0.96, y)),
        scale: clampScale(scale ?? cur.scale),
      },
    },
  };
  return next;
}

export function resetControl(cfg: LayoutConfig, id: ControlId): LayoutConfig {
  const controls = { ...cfg.controls };
  delete controls[id];
  return { ...cfg, controls };
}

export function resetAllLayout(): LayoutConfig {
  return defaultLayout();
}
