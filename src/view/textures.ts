/**
 * 程序化贴图（v1.2）：纯色米白瓷砖（墙 100mm / 地 300mm / 顶 600mm）+ 蓝色池底马赛克 + 焦散 + 机关识别色
 * 全部 Canvas 2D 生成，无外部资源；重复平铺。
 */
import * as THREE from 'three';

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cv(w: number, h = w): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  return { c, g };
}

function toTex(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return `rgb(${r},${g},${bl})`;
}

interface TileOpts {
  cols: number;
  rows?: number;
  base: string;
  grout: string;
  gap: number;
  /** 单块色差（0..1） */
  vary: number;
  /** 污渍/水痕数量（全图统一压到很低） */
  grime?: number;
  seed: number;
  size?: number;
  /** 釉面高光条 */
  gloss?: boolean;
}

function drawTiles(o: TileOpts): HTMLCanvasElement {
  const S = o.size ?? 512;
  const rows = o.rows ?? o.cols;
  const rnd = makeRng(o.seed);
  const { c, g } = cv(S);
  g.fillStyle = o.grout;
  g.fillRect(0, 0, S, S);
  const tw = S / o.cols;
  const th = S / rows;
  const gap = o.gap;
  for (let r = 0; r < rows; r++) {
    for (let q = 0; q < o.cols; q++) {
      // 每块轻微明暗差（保持"纯色米白"的整体感）
      const d = (rnd() - 0.5) * o.vary;
      const col = d > 0 ? mix(o.base, '#ffffff', d) : mix(o.base, '#8a8578', -d);
      g.fillStyle = col;
      g.fillRect(q * tw + gap / 2, r * th + gap / 2, tw - gap, th - gap);
      if (o.gloss !== false) {
        g.fillStyle = 'rgba(255,255,255,0.07)';
        g.fillRect(q * tw + gap / 2 + 1, r * th + gap / 2 + 1, tw - gap - 2, Math.max(1.5, th * 0.07));
        g.fillStyle = 'rgba(0,0,0,0.035)';
        g.fillRect(q * tw + gap / 2 + 1, (r + 1) * th - gap / 2 - 3, tw - gap - 2, 2);
      }
    }
  }
  // 少量水渍（≤8%）
  const grime = o.grime ?? 3;
  for (let i = 0; i < grime; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const rr = (0.08 + rnd() * 0.16) * S;
    const grad = g.createRadialGradient(x, y, 0, x, y, rr);
    grad.addColorStop(0, 'rgba(70,72,62,0.10)');
    grad.addColorStop(0.6, 'rgba(70,72,62,0.04)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(x - rr, y - rr, rr * 2, rr * 2);
  }
  return c;
}

function drawMosaic(size: number, cols: number, base: string[], grout: string, seed: number): HTMLCanvasElement {
  const { c, g } = cv(size);
  const rnd = makeRng(seed);
  g.fillStyle = grout;
  g.fillRect(0, 0, size, size);
  const tw = size / cols;
  const gap = Math.max(2, size * 0.008);
  for (let r = 0; r < cols; r++) {
    for (let q = 0; q < cols; q++) {
      const b = base[Math.floor(rnd() * base.length)];
      const d = (rnd() - 0.5) * 0.18;
      g.fillStyle = d > 0 ? mix(b, '#ffffff', d) : mix(b, '#062a3d', -d);
      g.fillRect(q * tw + gap / 2, r * tw + gap / 2, tw - gap, tw - gap);
      g.fillStyle = 'rgba(255,255,255,0.10)';
      g.fillRect(q * tw + gap / 2 + 1, r * tw + gap / 2 + 1, tw - gap - 2, Math.max(1, tw * 0.12));
    }
  }
  return c;
}

function drawSlab(): HTMLCanvasElement {
  const S = 256;
  const { c, g } = cv(S);
  g.fillStyle = '#1b6f9c';
  g.fillRect(0, 0, S, S);
  g.strokeStyle = 'rgba(9,52,78,0.85)';
  g.lineWidth = 55;
  g.strokeRect(27.5, 27.5, S - 55, S - 55);
  // 面板砖
  g.fillStyle = '#35b8ff';
  const cols = 3;
  const tw = (S - 64) / cols;
  for (let r = 0; r < cols; r++) for (let q = 0; q < cols; q++) {
    g.fillRect(32 + q * tw + 3, 32 + r * tw + 3, tw - 6, tw - 6);
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.fillRect(32 + q * tw + 3, 32 + r * tw + 3, tw - 6, 3);
    g.fillStyle = '#35b8ff';
  }
  // 四角箭头（提示往返移动）
  g.fillStyle = '#eaffff';
  g.beginPath();
  g.moveTo(S / 2 - 26, S / 2);
  g.lineTo(S / 2 + 26, S / 2);
  g.lineTo(S / 2 + 12, S / 2 - 12);
  g.moveTo(S / 2 + 26, S / 2);
  g.lineTo(S / 2 + 12, S / 2 + 12);
  g.strokeStyle = '#eaffff';
  g.lineWidth = 6;
  g.stroke();
  return c;
}

function drawPad(): HTMLCanvasElement {
  const S = 256;
  const { c, g } = cv(S);
  g.fillStyle = '#8a6a0d';
  g.fillRect(0, 0, S, S);
  g.fillStyle = '#f5c63a';
  g.fillRect(12, 12, S - 24, S - 24);
  g.fillStyle = '#f8d96a';
  for (let r = 0; r < 4; r++) for (let q = 0; q < 4; q++) {
    if ((r + q) % 2 === 0) g.fillRect(14 + q * ((S - 28) / 4), 14 + r * ((S - 28) / 4), (S - 28) / 4 - 2, (S - 28) / 4 - 2);
  }
  g.strokeStyle = 'rgba(90,66,8,0.75)';
  g.lineWidth = 10;
  g.strokeRect(18, 18, S - 36, S - 36);
  return c;
}

function drawCrack(): HTMLCanvasElement {
  const S = 256;
  const { c, g } = cv(S);
  g.fillStyle = '#9a4526';
  g.fillRect(0, 0, S, S);
  g.fillStyle = '#ff8f66';
  g.fillRect(10, 10, S - 20, S - 20);
  g.fillStyle = 'rgba(255,255,255,0.16)';
  g.fillRect(10, 10, S - 20, 8);
  const rnd = makeRng(99);
  g.strokeStyle = '#7c2f16';
  g.lineCap = 'round';
  for (let k = 0; k < 5; k++) {
    let x = S * (0.2 + rnd() * 0.6);
    let y = S * (0.2 + rnd() * 0.6);
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(x, y);
    for (let i = 0; i < 4; i++) {
      x += (rnd() - 0.5) * 80;
      y += (rnd() - 0.5) * 80;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // 四角警示三角
  g.fillStyle = 'rgba(90,30,10,0.55)';
  for (const [sx, sy] of [[0, 0], [S, 0], [0, S], [S, S]]) {
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(sx + (sx === 0 ? 44 : -44), sy);
    g.lineTo(sx, sy + (sy === 0 ? 44 : -44));
    g.closePath();
    g.fill();
  }
  return c;
}

function drawBounce(): HTMLCanvasElement {
  const S = 256;
  const { c, g } = cv(S);
  g.fillStyle = '#2c641a';
  g.fillRect(0, 0, S, S);
  g.fillStyle = '#78d24f';
  g.fillRect(10, 10, S - 20, S - 20);
  // 同心环 + 上箭头
  g.strokeStyle = 'rgba(18,50,8,0.55)';
  g.lineWidth = 8;
  for (const r of [50, 78, 104]) {
    g.beginPath();
    g.arc(S / 2, S / 2 + 8, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.fillStyle = '#f4ffe9';
  g.beginPath();
  g.moveTo(S / 2, 44);
  g.lineTo(S / 2 + 30, 92);
  g.lineTo(S / 2 + 11, 92);
  g.lineTo(S / 2 + 11, 124);
  g.lineTo(S / 2 - 11, 124);
  g.lineTo(S / 2 - 11, 92);
  g.lineTo(S / 2 - 30, 92);
  g.closePath();
  g.fill();
  return c;
}

function drawCaustics(): HTMLCanvasElement {
  const S = 512;
  const { c, g } = cv(S);
  g.clearRect(0, 0, S, S);
  const rnd = makeRng(7);
  // 叠加正弦网格形成的网状亮线（近似水下焦散）
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x / S) * Math.PI * 2;
      const v = (y / S) * Math.PI * 2;
      const a = Math.sin(u * 3 + Math.sin(v * 2) * 1.4);
      const b = Math.sin(v * 3 + Math.sin(u * 2 + 1.1) * 1.4);
      const c2 = Math.sin((u + v) * 2.5 + 0.7);
      const val = Math.pow(Math.max(0, 1 - Math.abs((a + b + c2 * 0.6) / 3)), 6);
      const i = (y * S + x) * 4;
      img.data[i] = 220;
      img.data[i + 1] = 245;
      img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(255 * Math.min(1, val * 1.5));
    }
  }
  g.putImageData(img, 0, 0);
  void rnd;
  return c;
}

export interface TextureSet {
  wall: THREE.Texture;
  floor: THREE.Texture;
  ceiling: THREE.Texture;
  poolShallow: THREE.Texture;
  poolDeep: THREE.Texture;
  caustics: THREE.Texture;
  slab: THREE.Texture;
  pad: THREE.Texture;
  crack: THREE.Texture;
  bounce: THREE.Texture;
  /** 贴图对应的物理边长（米）：UV 以「米 / tileMeters」缩放 */
  tileMeters: { wall: number; floor: number; ceiling: number; pool: number };
}

export function makeTextures(): TextureSet {
  // 墙 100mm 小方砖：1m = 10×10
  const wallC = drawTiles({ cols: 10, base: '#E8E4D8', grout: '#cfc9b9', gap: 4, vary: 0.055, grime: 3, seed: 11 });
  // 地 300mm 方砖：1.2m = 4×4
  const floorC = drawTiles({ cols: 4, base: '#E4DFD2', grout: '#c8c2b1', gap: 4, vary: 0.05, grime: 4, seed: 23 });
  // 顶 600mm 方砖：1.2m = 2×2
  const ceilC = drawTiles({ cols: 2, base: '#DBD7CA', grout: '#c2bcab', gap: 4, vary: 0.04, grime: 2, seed: 37, gloss: false });
  // 池底马赛克：1m = 5×5（200mm）
  const shallowC = drawMosaic(512, 5, ['#bfe6f2', '#a9dcec', '#d3eef6', '#9fd5e8'], '#7fb8cc', 41);
  const deepC = drawMosaic(512, 5, ['#2f8fc0', '#2482b3', '#3b9ccb', '#1e76a6'], '#155f8a', 53);
  return {
    wall: toTex(wallC),
    floor: toTex(floorC),
    ceiling: toTex(ceilC),
    poolShallow: toTex(shallowC),
    poolDeep: toTex(deepC),
    caustics: toTex(drawCaustics()),
    slab: toTex(drawSlab()),
    pad: toTex(drawPad()),
    crack: toTex(drawCrack()),
    bounce: toTex(drawBounce()),
    tileMeters: { wall: 1.0, floor: 1.2, ceiling: 1.2, pool: 1.0 },
  };
}
