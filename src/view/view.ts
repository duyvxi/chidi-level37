/**
 * 3D 视图（Three.js）v1.5：Level 37 池核场景 — 米白砖瓦 + 真实池体（统一 0.9m 水深，池底 −1.10）
 * + 蓝色透明水面（−0.20）+ 7.5m 漆黑视野（黑雾 0.12 / 手电 10.5m·78）+ 荷叶平台（330 平台 ×1.5 面积）
 * + v1.5：11 条宽 10m 水道把 12 池连成连续水网（池壁在接入处自动留口）
 * 只读 Simulation 状态与事件，不参与规则判定。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeTextures, type TextureSet } from './textures';
import { makeWaterMaterial } from './water';
import {
  DECKS,
  CHANNELS,
  POOL_ZONES,
  type ChannelDef,
  WET_RECTS,
  PLATFORMS,
  SLIDES,
  slidePointAt,
  GATE,
  TOWER_BASE,
  POND,
  RAMP,
  MONSTER_SPAWN,
  rawLookup,
  rawLookupBase,
  isInside,
  hasLineOfSight,
  SLABS,
  SINK_PADS,
  COLLAPSE_TILES,
  BOUNCE_PADS,
  DECOR,
} from '../sim/world';
import { NAV } from '../sim/nav';
import { VIEW, SURV, MONSTER } from '../sim/config';
import type { Simulation, MonsterState } from '../sim/sim';
import type { SimEvent } from '../sim/config';

// v1.5：视野可见度 5→7.5m（×1.5）→ 纯黑雾密度 0.18→0.12（7.5m 处衰减与旧 5m 相同：e^(-0.81)≈44% 透过）
const FOG_COLOR = new THREE.Color('#000000');
const FOG_DENSITY = 0.12;
const WALL_H = 5.0;
const LAMP_Y = 4.86;
// v1.4 高度基准与 sim 对齐（干面 0 / 水面 −0.20 / 池底 −1.10）：镜头直接取 EYE_HEIGHT(1.6)+p.y
const DRY_Y = 0.0;
const WATER_Y = -0.2;
const POOL_Y = -1.1; // 水深 0.90m（踩池底时眼在水面上 0.70m，水线约在腹部）
const MONSTER_WATER_Y = WATER_Y - 1.94; // 怪物在水中：只露头/背在水面
const MONSTER_VIS = VIEW.VISIBLE_RANGE; // 7.5m 内才渲染
const TOWER_C = { x: TOWER_BASE.cx as number, z: TOWER_BASE.cz as number };
const TOWER_WALL_R = 5.02 * Math.SQRT2; // v1.3：7.099（塔基 r7.071 + 墙皮）

interface AvatarView {
  kind: 'survivor' | 'infected';
  root: THREE.Group;
  rig: THREE.Group;
  mat: THREE.MeshStandardMaterial;
  darkMat: THREE.MeshStandardMaterial;
  glow: THREE.Sprite;
  glowMat: THREE.SpriteMaterial;
  label: THREE.Sprite;
  labelMat: THREE.SpriteMaterial;
  labelName: string;
  vis: number;
  yaw: number;
  phase: number;
}

interface LampSpot {
  x: number;
  z: number;
}
function buildLampSpots(): LampSpot[] {
  const s: LampSpot[] = [];
  const push = (x: number, z: number) => s.push({ x, z });
  // A（v1.3：原 v1.2 灯位坐标 ×2）
  push(10, 16);
  push(26, 14); push(42, 14); push(58, 14);
  push(74, 14); push(92, 8); push(92, 22); push(110, 14);
  push(140, 10); push(140, 22); push(158, 10); push(158, 22); push(172, 14);
  push(200, 10); push(200, 20); push(222, 16); push(231, 16);
  // B
  push(248, 16); push(264, 16); push(280, 16); push(292, 18);
  push(314, 14); push(314, 26); push(330, 16); push(330, 30); push(344, 16); push(344, 26);
  push(372, 16);
  push(410, 16); push(422, 15); push(436, 16); push(436, 28);
  push(464, 16); push(480, 16); push(496, 16);
  push(513, 16);
  // C
  push(526, 16); push(542, 16);
  push(576, 16); push(592, 16); push(608, 16); push(620, 22);
  push(644, 16); push(656, 16); push(668, 16); push(678, 16);
  return s;
}

function uvScale(geo: THREE.BufferGeometry, su: number, sv: number): void {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
}

/** 塔基圆盘 Shape（Shape 坐标系 y = -世界 z）：当圆盘与浅潭相交时沿两圆交点切掉重叠弓形 */
function makeTowerBaseShape(R: number, px: number, py: number, pr: number): THREE.Shape {
  const shape = new THREE.Shape();
  const d = Math.hypot(px, py);
  if (d >= R + pr || d <= Math.abs(R - pr)) {
    shape.absarc(0, 0, R, 0, Math.PI * 2, false);
    return shape;
  }
  const angP = Math.atan2(py, px);
  const alpha = Math.acos(Math.max(-1, Math.min(1, (R * R + d * d - pr * pr) / (2 * R * d))));
  const beta = Math.acos(Math.max(-1, Math.min(1, (d * d + pr * pr - R * R) / (2 * d * pr))));
  // 外圆：从接触点逆时针绕一圈（跳过被浅潭覆盖的弓形）
  shape.absarc(0, 0, R, angP + alpha, angP - alpha + Math.PI * 2, false);
  // 浅潭内弧：沿潭圆回到外圆起点
  shape.absarc(px, py, pr, angP + Math.PI + beta, angP + Math.PI - beta, true);
  return shape;
}

export class GameView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly viewScene: THREE.Scene;
  readonly viewCam: THREE.PerspectiveCamera;

  private tex!: TextureSet;
  private glowTex!: THREE.Texture;
  private causticsTex!: THREE.Texture;
  private timeU = { value: 0 };
  private fogColor = FOG_COLOR.clone();
  private mats!: Record<string, THREE.MeshStandardMaterial>;
  private waterShallow!: THREE.ShaderMaterial;
  private causticsMat!: THREE.MeshBasicMaterial;
  private lampSpots: LampSpot[] = [];
  private pointLights: THREE.PointLight[] = [];
  private faultyLamps: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; seed: number }[] = [];

  // 手电筒
  private flashOn = true;
  private flashlight!: THREE.SpotLight;
  private flashSpill!: THREE.PointLight;

  // 动态
  private keyObjects: { group: THREE.Group; def: { id: number; x: number; z: number; y: number; label: string }; spin: number; baseY: number }[] = [];
  private slabViews: { group: THREE.Group; y: number }[] = [];
  private padViews: { group: THREE.Group; y: number }[] = [];
  private tileViews: { group: THREE.Group; y: number; seed: number }[] = [];
  private bounceViews: { group: THREE.Group; pulse: number }[] = [];
  private decoyViews: THREE.Group[] = [];

  // 怪物
  private monsterRoot!: THREE.Group;
  private monsterRig!: THREE.Group;
  private monsterArmL!: THREE.Group;
  private monsterArmR!: THREE.Group;
  private monsterMat!: THREE.MeshStandardMaterial;
  private monsterVis = 0;
  private monsterY = 0;
  private monsterYaw = 0;
  private monsterPhase = 0;

  // v1.6 联机：其他玩家化身（逃生者 / 次级怪）+ 本地怪物第三人称
  private avatars = new Map<number, AvatarView>();
  private labelTexCache = new Map<string, THREE.Texture>();
  private monsterMode = false;

  // 玩家手臂 viewmodel
  private armL!: THREE.Group;
  private armR!: THREE.Group;
  private armRig!: THREE.Group;
  private heldDecoy!: THREE.Mesh;
  private throwAnim = 0;
  private catchDrop = 0;
  private walkPhase = 0;

  // 波纹/光效
  private rings: {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    active: boolean;
    t: number;
    delay: number;
    life: number;
    radius: number;
    opacity: number;
  }[] = [];
  private lingering: { x: number; z: number; y: number; t: number; next: number }[] = [];
  private gateBars!: THREE.Group;
  private consoleScreenMat!: THREE.MeshBasicMaterial;
  private exitGlow!: THREE.Mesh;
  private gateY = 0;
  private fovKick = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.85;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.autoClear = false;
    this.renderer.setClearColor(FOG_COLOR, 1);

    this.scene = new THREE.Scene();
    this.scene.background = FOG_COLOR.clone();
    this.scene.fog = new THREE.FogExp2(FOG_COLOR.getHex(), FOG_DENSITY);

    this.camera = new THREE.PerspectiveCamera(VIEW.BASE_FOV, 16 / 9, VIEW.CAMERA_NEAR, VIEW.CAMERA_FAR);
    this.camera.rotation.order = 'YXZ';

    this.viewScene = new THREE.Scene();
    this.viewCam = new THREE.PerspectiveCamera(52, 16 / 9, 0.02, 6);
    this.viewScene.add(new THREE.AmbientLight(0xffffff, 1.15));
    const vl = new THREE.DirectionalLight(0xffe2b8, 1.5);
    vl.position.set(0.4, 0.7, 0.6);
    this.viewScene.add(vl);

    this.tex = makeTextures();
    this.causticsTex = this.tex.caustics.clone();
    this.causticsTex.needsUpdate = true;
    this.glowTex = this.makeGlowTexture();

    this.initMaterials();
    this.buildStatic();
    this.buildPlatforms();
    this.buildStructures();
    this.buildSlides();
    this.buildLamps();
    this.buildGate();
    this.buildDynamic();
    this.buildMonster();
    this.buildViewModel();
    this.buildRings();

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  // ───────── 手电筒 API ─────────
  setFlashlight(on: boolean): void {
    this.flashOn = on;
    this.flashlight.visible = on;
    this.flashSpill.visible = on;
  }
  toggleFlashlight(): boolean {
    this.setFlashlight(!this.flashOn);
    return this.flashOn;
  }
  get flashlightOn(): boolean {
    return this.flashOn;
  }

  private makeGlowTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,240,205,1)');
    grad.addColorStop(0.28, 'rgba(255,220,160,0.55)');
    grad.addColorStop(0.65, 'rgba(255,190,110,0.14)');
    grad.addColorStop(1, 'rgba(255,170,80,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private initMaterials(): void {
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
    const t = this.tex;
    this.mats = {
      wall: std({ map: t.wall, roughness: 0.42, metalness: 0.03, side: THREE.DoubleSide }),
      floor: std({ map: t.floor, roughness: 0.46, metalness: 0.04 }),
      platform: std({ map: t.floor, roughness: 0.5, metalness: 0.03 }),
      wet: std({ map: t.floor, color: '#b9b6a8', roughness: 0.16, metalness: 0.12 }),
      ceiling: std({ map: t.ceiling, roughness: 0.82, metalness: 0.02, side: THREE.DoubleSide }),
      // v1.4：统一池底（0.9m 水深，同一套浅水蓝马赛克；原深水材质删除）
      poolShallow: std({
        map: t.poolShallow,
        roughness: 0.32,
        metalness: 0.05,
        emissive: '#ffffff',
        emissiveMap: t.poolShallow,
        emissiveIntensity: 0.2,
      }),
      poolWall: std({ map: t.wall, roughness: 0.4, metalness: 0.03, side: THREE.DoubleSide }),
      metalDark: std({ color: '#39433f', roughness: 0.45, metalness: 0.6 }),
      metalLight: std({ color: '#aab9b2', roughness: 0.35, metalness: 0.7 }),
      ceramic: std({ color: '#dedacb', roughness: 0.28, metalness: 0.04 }),
      bench: std({ color: '#6f5f48', roughness: 0.7, metalness: 0.02 }),
      machine: std({ color: '#4f6f66', roughness: 0.42, metalness: 0.55 }),
      slide: std({
        color: '#2f9aa0',
        roughness: 0.18,
        metalness: 0.18,
        emissive: '#0d4a52',
        emissiveIntensity: 0.7,
        side: THREE.DoubleSide,
      }),
      slideRim: std({ color: '#d7ebe6', roughness: 0.3, metalness: 0.05, side: THREE.DoubleSide }),
      gold: std({ color: '#ffd77a', roughness: 0.22, metalness: 0.9, emissive: '#7a5410', emissiveIntensity: 0.55 }),
      greenPad: std({ color: '#4f9e3f', roughness: 0.55, metalness: 0.05, emissive: '#1c4a14', emissiveIntensity: 0.45 }),
    };
    this.waterShallow = makeWaterMaterial({
      kind: 'shallow',
      time: this.timeU,
      fogColor: this.fogColor,
      fogDensity: FOG_DENSITY,
    });
    this.causticsMat = new THREE.MeshBasicMaterial({
      map: this.causticsTex,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
  }

  // ───────── 平面/池体 ─────────
  private addFlat(
    shape: 'rect' | 'circle',
    a: number,
    b: number,
    cx: number,
    cz: number,
    y: number,
    mat: THREE.Material,
    tileU?: number,
    tileV?: number,
  ): THREE.Mesh {
    const geo = shape === 'rect' ? new THREE.PlaneGeometry(a, b) : new THREE.CircleGeometry(a, 40);
    geo.rotateX(-Math.PI / 2);
    if (tileU && tileV) uvScale(geo, tileU, tileV);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(cx, y, cz);
    this.scene.add(mesh);
    return mesh;
  }

  /** 区间扣除：从 [a,b] 中挖掉 holes */
  private subtractIntervals(a: number, b: number, holes: [number, number][]): [number, number][] {
    let segs: [number, number][] = [[a, b]];
    for (const [h0, h1] of holes) {
      const next: [number, number][] = [];
      for (const [s0, s1] of segs) {
        if (h1 <= s0 + 1e-6 || h0 >= s1 - 1e-6) {
          next.push([s0, s1]);
          continue;
        }
        if (h0 > s0 + 1e-6) next.push([s0, h0]);
        if (h1 < s1 - 1e-6) next.push([h1, s1]);
      }
      segs = next;
    }
    return segs;
  }

  /** 池壁上被宽水道切出的开口区间（axis='x' 表示沿 x 的墙 z=fixed；'z' 表示沿 z 的墙 x=fixed） */
  private channelHoles(axis: 'x' | 'z', fixed: number, a: number, b: number): [number, number][] {
    const holes: [number, number][] = [];
    for (const c of CHANNELS) {
      if (axis === 'x') {
        if (fixed < c.z0 - 1e-6 || fixed > c.z1 + 1e-6) continue;
        const h0 = Math.max(a, c.x0);
        const h1 = Math.min(b, c.x1);
        if (h1 > h0 + 1e-6) holes.push([h0, h1]);
      } else {
        if (fixed < c.x0 - 1e-6 || fixed > c.x1 + 1e-6) continue;
        const h0 = Math.max(a, c.z0);
        const h1 = Math.min(b, c.z1);
        if (h1 > h0 + 1e-6) holes.push([h0, h1]);
      }
    }
    return holes;
  }

  /** 水道池壁上落在泳池 / B3 浅潭内部的部分（不再立墙，避免墙片戳进水池） */
  private poolCutHoles(axis: 'x' | 'z', fixed: number, a: number, b: number): [number, number][] {
    const holes: [number, number][] = [];
    for (const p of POOL_ZONES) {
      if (p.shape === 'circle') continue;
      if (axis === 'x') {
        if (fixed < p.z0 - 1e-6 || fixed > p.z1 + 1e-6) continue;
        const h0 = Math.max(a, p.x0);
        const h1 = Math.min(b, p.x1);
        if (h1 > h0 + 1e-6) holes.push([h0, h1]);
      } else {
        if (fixed < p.x0 - 1e-6 || fixed > p.x1 + 1e-6) continue;
        const h0 = Math.max(a, p.z0);
        const h1 = Math.min(b, p.z1);
        if (h1 > h0 + 1e-6) holes.push([h0, h1]);
      }
    }
    // B3 浅潭（圆）
    const px = POND.x;
    const pz = POND.z;
    const pr = POND.r;
    if (axis === 'x') {
      const dz = fixed - pz;
      if (Math.abs(dz) < pr - 1e-6) {
        const dx = Math.sqrt(pr * pr - dz * dz);
        const h0 = Math.max(a, px - dx);
        const h1 = Math.min(b, px + dx);
        if (h1 > h0 + 1e-6) holes.push([h0, h1]);
      }
    } else {
      const dx = fixed - px;
      if (Math.abs(dx) < pr - 1e-6) {
        const dz = Math.sqrt(pr * pr - dx * dx);
        const h0 = Math.max(a, pz - dz);
        const h1 = Math.min(b, pz + dz);
        if (h1 > h0 + 1e-6) holes.push([h0, h1]);
      }
    }
    return holes;
  }

  /** 池壁（矩形池，朝内）；v1.5：在宽水道接入处自动留口 */
  private addPoolWalls(x0: number, z0: number, x1: number, z1: number, botY: number, topY: number, mat: THREE.Material): void {
    const h = topY - botY;
    const midY = (topY + botY) / 2;
    const mk = (a: number, b: number, alongX: boolean, fixed: number, ry: number) => {
      const holes = this.channelHoles(alongX ? 'x' : 'z', fixed, a, b);
      for (const [s0, s1] of this.subtractIntervals(a, b, holes)) {
        const len = s1 - s0;
        if (len <= 0.02) continue;
        const g = new THREE.PlaneGeometry(len, h);
        uvScale(g, len / 1.0, h / 1.0);
        g.rotateY(ry);
        if (alongX) g.translate((s0 + s1) / 2, midY, fixed);
        else g.translate(fixed, midY, (s0 + s1) / 2);
        this.scene.add(new THREE.Mesh(g, mat));
      }
    };
    mk(x0, x1, true, z0 + 0.01, 0); // 北（朝 +z）
    mk(x0, x1, true, z1 - 0.01, Math.PI); // 南（朝 -z）
    mk(z0, z1, false, x0 + 0.01, Math.PI / 2); // 西（朝 +x）
    mk(z0, z1, false, x1 - 0.01, -Math.PI / 2); // 东（朝 -x）
  }

  /** v1.5：宽水道水体（池底 −1.10 / 焦散 / 水面 −0.20 + 南北池壁；接入泳池处不立墙） */
  private addChannelRect(c: ChannelDef): void {
    const bot = POOL_Y;
    const w = c.x1 - c.x0;
    const d = c.z1 - c.z0;
    const cx = (c.x0 + c.x1) / 2;
    const cz = (c.z0 + c.z1) / 2;
    this.addFlat('rect', w, d, cx, cz, bot, this.mats.poolShallow, w / 1.0, d / 1.0);
    this.addFlat('rect', w, d, cx, cz, bot + 0.03, this.causticsMat, w / 3.2, d / 3.2);
    this.addFlat('rect', w, d, cx, cz, WATER_Y, this.waterShallow);
    const h = DRY_Y - bot;
    const midY = (DRY_Y + bot) / 2;
    const mk = (a: number, b: number, alongX: boolean, fixed: number, ry: number) => {
      const holes = this.poolCutHoles(alongX ? 'x' : 'z', fixed, a, b);
      for (const [s0, s1] of this.subtractIntervals(a, b, holes)) {
        const len = s1 - s0;
        if (len <= 0.02) continue;
        const g = new THREE.PlaneGeometry(len, h);
        uvScale(g, len / 1.0, h / 1.0);
        g.rotateY(ry);
        if (alongX) g.translate((s0 + s1) / 2, midY, fixed);
        else g.translate(fixed, midY, (s0 + s1) / 2);
        this.scene.add(new THREE.Mesh(g, this.mats.poolWall));
      }
    };
    mk(c.x0, c.x1, true, c.z0 + 0.01, 0); // 北壁（朝 +z）
    mk(c.x0, c.x1, true, c.z1 - 0.01, Math.PI); // 南壁（朝 -z）
    if (c.endWalls === 'west' || c.endWalls === 'both') mk(c.z0, c.z1, false, c.x0 + 0.01, Math.PI / 2); // 西端封口
    if (c.endWalls === 'both') mk(c.z0, c.z1, false, c.x1 - 0.01, -Math.PI / 2);
  }

  /** v1.4：统一池体（池底 POOL_Y=-1.10，水面 WATER_Y=-0.20，池深 0.90m） */
  private addPoolRect(x0: number, z0: number, x1: number, z1: number): void {
    const bot = POOL_Y;
    const w = x1 - x0;
    const d = z1 - z0;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    this.addFlat('rect', w, d, cx, cz, bot, this.mats.poolShallow, w / 1.0, d / 1.0);
    this.addPoolWalls(x0, z0, x1, z1, bot, DRY_Y, this.mats.poolWall);
    this.addFlat('rect', w, d, cx, cz, bot + 0.03, this.causticsMat, w / 3.2, d / 3.2);
    this.addFlat('rect', w, d, cx, cz, WATER_Y, this.waterShallow);
  }

  private buildStatic(): void {
    const t = this.tex;
    const m = this.mats;
    // 1) 干地岸台
    for (const d of DECKS) {
      const w = d.x1 - d.x0;
      const dep = d.z1 - d.z0;
      const geo = new THREE.PlaneGeometry(w, dep);
      geo.rotateX(-Math.PI / 2);
      uvScale(geo, w / t.tileMeters.floor, dep / t.tileMeters.floor);
      const mesh = new THREE.Mesh(geo, m.floor);
      mesh.position.set((d.x0 + d.x1) / 2, DRY_Y, (d.z0 + d.z1) / 2);
      this.scene.add(mesh);
    }
    // B3 塔基圆（挖掉浅潭弓形；略高 4mm 避免与 B3c 岸台共面 z-fighting）
    {
      const R = TOWER_BASE.r as number;
      const shape = makeTowerBaseShape(R, POND.x - TOWER_C.x, -(POND.z - TOWER_C.z), POND.r);
      const geo = new THREE.ShapeGeometry(shape, 96);
      geo.rotateX(-Math.PI / 2);
      uvScale(geo, 1 / t.tileMeters.floor, 1 / t.tileMeters.floor);
      const mesh = new THREE.Mesh(geo, m.floor);
      mesh.position.set(TOWER_C.x, DRY_Y + 0.004, TOWER_C.z);
      this.scene.add(mesh);
    }
    // 2) 湿滑带（略高一层、更亮的反射感）
    for (const r of WET_RECTS) {
      const w = r.x1 - r.x0;
      const d = r.z1 - r.z0;
      const geo = new THREE.PlaneGeometry(w, d);
      geo.rotateX(-Math.PI / 2);
      uvScale(geo, w / t.tileMeters.floor, d / t.tileMeters.floor);
      const mesh = new THREE.Mesh(geo, m.wet);
      mesh.position.set((r.x0 + r.x1) / 2, DRY_Y + 0.006, (r.z0 + r.z1) / 2);
      this.scene.add(mesh);
    }
    // 3) 水池：v1.4 统一 13 片同水深（0.90m，池底 POOL_Y=-1.10）、同一套浅水蓝水面/池底
    // A2 / A3 / A4 / A5
    this.addPoolRect(29.0, 6.0, 51.0, 22.0);
    this.addPoolRect(68.4, 2.0, 122.8, 30.0);
    this.addPoolRect(132.0, 2.0, 177.2, 30.0);
    this.addPoolRect(191.6, 4.0, 216.0, 28.0);
    // B1 / B2
    this.addPoolRect(239.6, 4.0, 296.8, 32.0);
    this.addPoolRect(306.8, 4.0, 353.2, 36.0);
    // B3 浅潭（圆形）
    {
      const cx = POND.x;
      const cz = POND.z;
      const r = POND.r;
      this.addFlat('circle', r, r, cx, cz, POOL_Y, m.poolShallow, (2 * r) / 1.0, (2 * r) / 1.0);
      // v1.5：CH_B2_B4 宽水道从浅潭南侧（+z 方向，z≥24.5）接入 → 圆柱池壁留出开口
      const gapHalf = Math.acos(Math.max(-1, Math.min(1, (24.5 - cz) / r)));
      const wall = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, DRY_Y - POOL_Y, 64, 1, true, gapHalf, Math.PI * 2 - gapHalf * 2),
        m.poolWall,
      );
      uvScale(wall.geometry, (2 * Math.PI * r) / 1.0, (DRY_Y - POOL_Y) / 1.0);
      wall.position.set(cx, (DRY_Y + POOL_Y) / 2, cz);
      this.scene.add(wall);
      this.addFlat('circle', r, r, cx, cz, POOL_Y + 0.03, this.causticsMat, 2.4, 2.4);
      this.addFlat('circle', r, r, cx, cz, WATER_Y, this.waterShallow);
    }
    // B4 / B5
    this.addPoolRect(403.2, 6.0, 444.4, 34.0);
    this.addPoolRect(454.8, 4.0, 503.2, 32.0);
    // C1
    this.addPoolRect(520.8, 8.0, 551.2, 24.0);
    // C2（把池底拆成 3 块避开缓流池 611.2–626.8, 18.0–27.0；水面另由缓流池补上）
    this.addPoolRect(565.6, 4.0, 611.2, 32.0);
    this.addPoolRect(611.2, 4.0, 626.8, 18.0);
    this.addPoolRect(611.2, 27.0, 626.8, 32.0);
    this.addPoolRect(611.2, 18.0, 626.8, 27.0);
    // C3
    this.addPoolRect(640.8, 4.0, 658.8, 28.0);
    // v1.5：11 条宽 10m 水道（同一池底 −1.10 / 水面 −0.20；接入泳池处池壁自动留口）
    for (const c of CHANNELS) this.addChannelRect(c);

    // 4) 自动化墙体 + 天花
    this.buildWalls();
    {
      const geo = new THREE.PlaneGeometry(684, 50);
      geo.rotateX(Math.PI / 2);
      uvScale(geo, 684 / t.tileMeters.ceiling, 50 / t.tileMeters.ceiling);
      const mesh = new THREE.Mesh(geo, m.ceiling);
      mesh.position.set(339, WALL_H, 17);
      this.scene.add(mesh);
    }
    // 天花线管（低对比，不抢米白砖）
    {
      const geos: THREE.BufferGeometry[] = [];
      for (const [px, py, pz, len, alongX] of [
        [100, 4.62, 27.2, 120, true],
        [320, 4.62, 4.8, 152, true],
        [500, 4.62, 28.4, 180, true],
      ] as [number, number, number, number, boolean][]) {
        const g = new THREE.CylinderGeometry(0.09, 0.09, len, 8);
        g.rotateZ(Math.PI / 2);
        if (!alongX) g.rotateY(Math.PI / 2);
        g.translate(px, py, pz);
        geos.push(g);
      }
      const pipes = new THREE.Mesh(mergeGeometries(geos, false)!, m.metalDark);
      this.scene.add(pipes);
    }
    // 5) 少量场景陈设
    this.buildDecor();
  }

  private buildWalls(): void {
    const CELL = NAV.CELL;
    const minX = NAV.MIN_X;
    const minZ = NAV.MIN_Z;
    const nx = Math.ceil((NAV.MAX_X - NAV.MIN_X) / NAV.CELL);
    const nz = Math.ceil((NAV.MAX_Z - NAV.MIN_Z) / NAV.CELL);
    const insideAt = (ix: number, iz: number): boolean => {
      if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) return false;
      return isInside(minX + (ix + 0.5) * CELL, minZ + (iz + 0.5) * CELL);
    };
    const vMap = new Map<number, [number, number][]>();
    const hMap = new Map<number, [number, number][]>();
    const inTowerBand = (px: number, pz: number): boolean => {
      const dx = px - TOWER_C.x;
      const dz = pz - TOWER_C.z;
      const d2 = dx * dx + dz * dz;
      const rIn = TOWER_WALL_R * 0.8367;
      const rOut = TOWER_WALL_R * 1.1853;
      return d2 > rIn * rIn && d2 < rOut * rOut;
    };
    const addV = (x: number, za: number, zb: number, raw = false) => {
      if (!raw && inTowerBand(x, (za + zb) / 2)) return;
      const k = Math.round(x * 1000);
      if (!vMap.has(k)) vMap.set(k, []);
      vMap.get(k)!.push([za, zb]);
    };
    const addH = (z: number, xa: number, xb: number, raw = false) => {
      if (!raw && inTowerBand((xa + xb) / 2, z)) return;
      const k = Math.round(z * 1000);
      if (!hMap.has(k)) hMap.set(k, []);
      hMap.get(k)!.push([xa, xb]);
    };
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        if (!insideAt(ix, iz)) continue;
        const x0 = minX + ix * CELL;
        const x1 = x0 + CELL;
        const z0 = minZ + iz * CELL;
        const z1 = z0 + CELL;
        if (!insideAt(ix - 1, iz)) addV(x0, z0, z1);
        if (!insideAt(ix + 1, iz)) addV(x1, z0, z1);
        if (!insideAt(ix, iz - 1)) addH(z0, x0, x1);
        if (!insideAt(ix, iz + 1)) addH(z1, x0, x1);
      }
    }
    // 闸门线：门框两侧墙
    addV(GATE.lineX, GATE.wallZMin, GATE.doorZ0, true);
    addV(GATE.lineX, GATE.doorZ1, GATE.wallZMax, true);

    const geos: THREE.BufferGeometry[] = [];
    const mergeIntervals = (arr: [number, number][]): [number, number][] => {
      const s = [...arr].sort((a, b) => a[0] - b[0]);
      const out: [number, number][] = [];
      for (const seg of s) {
        if (out.length && seg[0] <= out[out.length - 1][1] + 1e-6) {
          out[out.length - 1][1] = Math.max(out[out.length - 1][1], seg[1]);
        } else out.push([seg[0], seg[1]]);
      }
      return out;
    };
    const addWall = (len: number, midX: number, midZ: number, vertical: boolean) => {
      if (len <= 0.01) return;
      const g = new THREE.PlaneGeometry(len, WALL_H);
      uvScale(g, len / this.tex.tileMeters.wall, WALL_H / this.tex.tileMeters.wall);
      if (vertical) g.rotateY(Math.PI / 2);
      g.translate(midX, WALL_H / 2, midZ);
      geos.push(g);
    };
    for (const [k, arr] of vMap) {
      const x = k / 1000;
      for (const [a, b] of mergeIntervals(arr)) addWall(b - a, x, (a + b) / 2, true);
    }
    for (const [k, arr] of hMap) {
      const z = k / 1000;
      for (const [a, b] of mergeIntervals(arr)) addWall(b - a, (a + b) / 2, z, false);
    }
    // B3 圆形塔：平滑弧墙（开口：西侧走廊 153°–207°；东侧浅潭按 r7.099 与浅潭 r3.8 交点）
    {
      const R = TOWER_WALL_R;
      const dTC = Math.hypot(POND.x - TOWER_C.x, POND.z - TOWER_C.z);
      const angPond = Math.atan2(POND.z - TOWER_C.z, POND.x - TOWER_C.x);
      const delta = Math.acos(Math.max(-1, Math.min(1, (R * R + dTC * dTC - POND.r * POND.r) / (2 * R * dTC))));
      const gaps: [number, number][] = [
        [angPond - delta, angPond + delta],
        [(153 * Math.PI) / 180, (207 * Math.PI) / 180],
      ];
      const segs = 72;
      for (let k = 0; k < segs; k++) {
        const a0 = (k / segs) * Math.PI * 2;
        const a1 = ((k + 1) / segs) * Math.PI * 2;
        const am = (a0 + a1) / 2;
        if (gaps.some((g) => am > g[0] && am < g[1])) continue;
        const len = R * (a1 - a0) * 1.05;
        const px = TOWER_C.x + Math.cos(am) * R;
        const pz = TOWER_C.z + Math.sin(am) * R;
        const g = new THREE.PlaneGeometry(len, WALL_H);
        uvScale(g, len / this.tex.tileMeters.wall, WALL_H / this.tex.tileMeters.wall);
        g.rotateY(-am - Math.PI / 2);
        g.translate(px, WALL_H / 2, pz);
        geos.push(g);
      }
    }
    // 门楣（z 6.6–9.8, y 3.0–5.0）
    {
      const lintel = new THREE.PlaneGeometry(GATE.doorZ1 - GATE.doorZ0, WALL_H - 3.0);
      uvScale(lintel, (GATE.doorZ1 - GATE.doorZ0) / this.tex.tileMeters.wall, (WALL_H - 3.0) / this.tex.tileMeters.wall);
      lintel.rotateY(Math.PI / 2);
      lintel.translate(GATE.lineX, 3.0 + (WALL_H - 3.0) / 2, (GATE.doorZ0 + GATE.doorZ1) / 2);
      geos.push(lintel);
    }
    const mesh = new THREE.Mesh(mergeGeometries(geos, false)!, this.mats.wall);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  // ───────── 荷叶平台（330 个：合并成单网格） ─────────
  private buildPlatforms(): void {
    const boxGeos: THREE.BufferGeometry[] = [];
    const cylGeos: THREE.BufferGeometry[] = [];
    for (const p of PLATFORMS) {
      if (p.high) continue; // 3 个 3m 高台由 buildStructures 建模
      const base = rawLookupBase(p.cx, p.cz);
      const bot = base?.kind === 'shallow' ? POOL_Y : 0; // v1.4：池内平台立柱直落统一池底 −1.10
      const h = DRY_Y - bot;
      const cy = (DRY_Y + bot) / 2;
      if (p.shape === 'circle') {
        const r = p.r as number;
        const g = new THREE.CylinderGeometry(r, r, h, 20, 1, false);
        uvScale(g, (2 * Math.PI * r) / this.tex.tileMeters.floor, h / this.tex.tileMeters.floor);
        g.translate(p.cx, cy, p.cz);
        cylGeos.push(g);
      } else {
        const w = p.w as number;
        const d = p.h as number;
        const rot = p.rot ?? 0;
        const g = new THREE.BoxGeometry(w, h, d);
        uvScale(g, Math.max(w, d) / this.tex.tileMeters.floor, (h + 0.6) / this.tex.tileMeters.floor);
        g.rotateY((-rot * Math.PI) / 180);
        g.translate(p.cx, cy, p.cz);
        boxGeos.push(g);
      }
    }
    if (boxGeos.length) {
      const mesh = new THREE.Mesh(mergeGeometries(boxGeos, false)!, this.mats.platform);
      this.scene.add(mesh);
    }
    if (cylGeos.length) {
      const mesh = new THREE.Mesh(mergeGeometries(cylGeos, false)!, this.mats.platform);
      this.scene.add(mesh);
    }
  }

  // ───────── 高台 / 塔 / 坡道 / 泵架 ─────────
  private buildStructures(): void {
    const m = this.mats;
    const tile = this.tex.tileMeters.floor;
    // B4 高台 6.505×3.677 @ (423.4, 15.4)，顶 3.0（从池底 −2.28 起）
    {
      const h = 3.0 - POOL_Y;
      const W = 6.505;
      const D = 3.677;
      const g = new THREE.BoxGeometry(W, h, D);
      uvScale(g, W / tile, h / tile);
      const mesh = new THREE.Mesh(g, m.platform);
      mesh.position.set(423.4, (3.0 + POOL_Y) / 2, 15.4);
      this.scene.add(mesh);
      // 高台顶面米白砖
      this.addFlat('rect', W, D, 423.4, 15.4, 3.0 + 0.004, m.floor, W / tile, D / tile);
    }
    // B4 坡道：x RAMP.x0(h=3) → RAMP.x1(h=0)，z 13.8–17.0（x0 对齐高台东缘 426.65）
    {
      const len = Math.hypot(RAMP.x1 - RAMP.x0, RAMP.h0);
      const ang = Math.atan2(RAMP.h0, RAMP.x1 - RAMP.x0);
      const g = new THREE.BoxGeometry(len, 0.18, RAMP.z1 - RAMP.z0);
      uvScale(g, len / tile, 1.6 / tile);
      const mesh = new THREE.Mesh(g, m.platform);
      // 顶面中心在坡道中点 (215.4, 1.5)，沿坡面法线向下偏移半个厚度
      const nx = Math.sin(ang);
      const ny = Math.cos(ang);
      mesh.position.set((RAMP.x0 + RAMP.x1) / 2 - nx * 0.09, RAMP.h0 / 2 - ny * 0.09, (RAMP.z0 + RAMP.z1) / 2);
      mesh.rotation.z = -ang;
      this.scene.add(mesh);
    }
    // C2 泵架 7.92×3.677 @ (588.8, 15.8)，顶 3.0
    {
      const h = 3.0 - POOL_Y;
      const W = 7.92;
      const D = 3.677;
      const g = new THREE.BoxGeometry(W, h, D);
      uvScale(g, W / tile, h / tile);
      const mesh = new THREE.Mesh(g, m.platform);
      mesh.position.set(588.8, (3.0 + POOL_Y) / 2, 15.8);
      this.scene.add(mesh);
      this.addFlat('rect', W, D, 588.8, 15.8, 3.0 + 0.004, m.floor, W / tile, D / tile);
      // 泵机（放在高台后侧，不挡滑梯入口）
      const pump = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 1.25, 14), m.machine);
      pump.position.set(586.6, 3.62, 16.45);
      this.scene.add(pump);
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.5, 10), m.metalDark);
      pipe.position.set(586.6, 4.3, 16.45);
      this.scene.add(pipe);
    }
    // B3 塔：中心柱 + 塔顶高台 r2.475
    {
      const RTOP = 2.475;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 2.8, 18), m.wall);
      col.position.set(TOWER_C.x, DRY_Y + 1.4, TOWER_C.z);
      this.scene.add(col);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(RTOP, RTOP, 0.2, 48), m.platform);
      uvScale(top.geometry, (2 * Math.PI * RTOP) / tile, 0.22);
      top.position.set(TOWER_C.x, 2.9, TOWER_C.z);
      this.scene.add(top);
      const cap = new THREE.CircleGeometry(RTOP, 48);
      cap.rotateX(-Math.PI / 2);
      uvScale(cap, (2 * RTOP) / tile, (2 * RTOP) / tile);
      const capMesh = new THREE.Mesh(cap, m.floor);
      capMesh.position.set(TOWER_C.x, 3.002, TOWER_C.z);
      this.scene.add(capMesh);
    }
  }

  // ───────── 水滑梯 ×2（滑槽：底 + 两侧边） ─────────
  private buildSlides(): void {
    for (let si = 0; si < SLIDES.length; si++) {
      const N = 110;
      const halfW = 0.5;
      const pos: number[] = [];
      const idx: number[] = [];
      const posW: number[] = [];
      const idxW: number[] = [];
      const pts: { x: number; z: number; nx: number; nz: number; y: number }[] = [];
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        const c = slidePointAt(si, u);
        const c2 = slidePointAt(si, Math.min(1, u + 0.005));
        const c1 = slidePointAt(si, Math.max(0, u - 0.005));
        let tx = c2.x - c1.x;
        let tz = c2.z - c1.z;
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl;
        tz /= tl;
        const y = 3.1 - 3.28 * Math.pow(u, 0.92); // v1.4：终点落到水面 −0.20 上方 2cm（旧 0.18 是旧水位 0.12 时）
        pts.push({ x: c.x, z: c.z, nx: -tz, nz: tx, y });
      }
      for (let i = 0; i <= N; i++) {
        const p = pts[i];
        const lx = p.x - p.nx * halfW;
        const lz = p.z - p.nz * halfW;
        const rx = p.x + p.nx * halfW;
        const rz = p.z + p.nz * halfW;
        pos.push(lx, p.y, lz, rx, p.y, rz);
        posW.push(lx, p.y, lz, lx, p.y + 0.42, lz, rx, p.y, rz, rx, p.y + 0.42, rz);
        if (i < N) {
          const a = i * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          const w = i * 4;
          idxW.push(w, w + 4, w + 1, w + 1, w + 4, w + 5);
          idxW.push(w + 2, w + 3, w + 6, w + 3, w + 7, w + 6);
        }
      }
      const mk = (p: number[], ix: number[], mat: THREE.Material, flatUV: boolean) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
        if (flatUV) {
          const uv: number[] = [];
          for (let i = 0; i < p.length / 3; i++) uv.push(p[i * 3] * 0.5, p[i * 3 + 2] * 0.5);
          g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        }
        g.setIndex(ix);
        g.computeVertexNormals();
        const mesh = new THREE.Mesh(g, mat);
        this.scene.add(mesh);
      };
      mk(pos, idx, this.mats.slide, true);
      mk(posW, idxW, this.mats.slideRim, true);
      // 起滑点标记环
      const s0 = SLIDES[si];
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.32, 0.035, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0x8ff3e2 }),
      );
      ring.position.set(s0.startX, s0.triggerZone === 'B3_TOP' ? 3.06 : 3.06, s0.startZ);
      ring.rotation.x = Math.PI / 2;
      this.scene.add(ring);
    }
  }

  // ───────── 场景陈设 ─────────
  private buildDecor(): void {
    const m = this.mats;
    // A1 储物柜（上下两排靠墙）
    for (const band of [DECOR.A1_lockerTop, DECOR.A1_lockerBottom]) {
      for (let i = 0; i < 4; i++) {
        const w = (band.x1 - band.x0) / 4 - 0.08;
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, 1.9, band.z1 - band.z0), m.metalLight);
        b.position.set(band.x0 + (i + 0.5) * ((band.x1 - band.x0) / 4), DRY_Y + 0.95, (band.z0 + band.z1) / 2);
        this.scene.add(b);
      }
    }
    // A1 长凳
    {
      const bc = DECOR.A1_bench;
      const b = new THREE.Mesh(
        new THREE.BoxGeometry(bc.x1 - bc.x0, 0.12, bc.z1 - bc.z0),
        m.bench,
      );
      b.position.set((bc.x0 + bc.x1) / 2, DRY_Y + 0.45, (bc.z0 + bc.z1) / 2);
      this.scene.add(b);
      for (const dx of [-1.4, 1.4]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.45, 0.6), m.metalDark);
        leg.position.set((bc.x0 + bc.x1) / 2 + dx, DRY_Y + 0.22, (bc.z0 + bc.z1) / 2);
        this.scene.add(leg);
      }
    }
    // A5 检票旋转闸（放在出口岸台）
    for (const t of DECOR.A5_turnstiles) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.95, 10), m.metalLight);
      post.position.set(t.x, DRY_Y + 0.48, t.z);
      this.scene.add(post);
      for (let k = 0; k < 3; k++) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.62), m.metalLight);
        arm.position.set(t.x, DRY_Y + 0.95, t.z + 0.0);
        arm.rotation.y = (k * Math.PI) / 3;
        arm.translateZ(0.31);
        this.scene.add(arm);
      }
    }
    // C2 水池中的泵机
    for (const mc of DECOR.C2_machines) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(mc.r, mc.r * 1.08, mc.h, 16), m.machine);
      c.position.set(mc.x, POOL_Y + mc.h / 2, mc.z);
      this.scene.add(c);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(mc.r * 0.8, 0.08, 8, 20), m.metalDark);
      rim.position.set(mc.x, POOL_Y + mc.h + 0.05, mc.z);
      rim.rotation.x = Math.PI / 2;
      this.scene.add(rim);
    }
  }

  // ───────── 吊灯 / 光照 / 手电筒 ─────────
  private buildLamps(): void {
    this.lampSpots = buildLampSpots();
    const count = this.lampSpots.length;
    const housingGeo = new THREE.BoxGeometry(1.5, 0.09, 0.36);
    const housingMat = new THREE.MeshStandardMaterial({ color: '#2b3330', roughness: 0.6, metalness: 0.5 });
    const housing = new THREE.InstancedMesh(housingGeo, housingMat, count);
    const panelGeo = new THREE.PlaneGeometry(1.32, 0.24);
    panelGeo.rotateX(Math.PI / 2);
    const panelMat = new THREE.MeshBasicMaterial({ color: 0xfff0d2 });
    const panels = new THREE.InstancedMesh(panelGeo, panelMat, count);
    const dummy = new THREE.Object3D();
    const glowPos: number[] = [];
    const faultyIdx = new Set<number>([5, 17, 29, 41]);
    const faultyPanels: number[] = [];
    for (let i = 0; i < count; i++) {
      const sp = this.lampSpots[i];
      dummy.position.set(sp.x, LAMP_Y, sp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      housing.setMatrixAt(i, dummy.matrix);
      if (faultyIdx.has(i)) {
        faultyPanels.push(i);
        dummy.position.set(0, -999, 0);
      } else {
        dummy.position.set(sp.x, LAMP_Y - 0.055, sp.z);
        dummy.rotation.set(0, 0, 0);
      }
      dummy.updateMatrix();
      panels.setMatrixAt(i, dummy.matrix);
      glowPos.push(sp.x, LAMP_Y - 0.16, sp.z);
    }
    housing.frustumCulled = false;
    panels.frustumCulled = false;
    this.scene.add(housing, panels);
    for (const i of faultyPanels) {
      const sp = this.lampSpots[i];
      const mat = new THREE.MeshBasicMaterial({ color: 0xfff0d2 });
      const mesh = new THREE.Mesh(panelGeo, mat);
      mesh.position.set(sp.x, LAMP_Y - 0.052, sp.z);
      this.scene.add(mesh);
      this.faultyLamps.push({ mesh, mat, seed: i * 13.7 });
    }
    {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(glowPos, 3));
      const pm = new THREE.PointsMaterial({
        map: this.glowTex,
        color: 0xffd79a,
        size: 2.8,
        sizeAttenuation: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.7,
      });
      const pts = new THREE.Points(g, pm);
      pts.frustumCulled = false;
      this.scene.add(pts);
    }
    // 点光池（4 盏，跟随最近吊灯；v1.4 5m 漆黑：强度 14/10→5/3.5，照射距离 11→6.5m）
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffe6bd, i === 0 ? 5 : 3.5, 6.5, 1.9);
      this.scene.add(l);
      this.pointLights.push(l);
    }
    // v1.4 环境光压到很低（5m 之外漆黑）
    this.scene.add(new THREE.HemisphereLight(0xb4c6c8, 0x101816, 0.06));
    const dl = new THREE.DirectionalLight(0xd6e2df, 0.02);
    dl.position.set(0.3, 1, 0.2);
    this.scene.add(dl);

    // 手电筒（v1.5：光照半径 ×1.5）—— 照射距离 7→10.5m / 半角仍 28°（光斑半径随距离 ×1.5）/ 强度 52→78
    this.flashlight = new THREE.SpotLight(0xf2f6ff, 78, 10.5, (28 * Math.PI) / 180, 0.7, 1.0);
    this.flashlight.penumbra = 0.7;
    this.flashlight.decay = 1.0;
    this.flashlight.distance = 10.5;
    this.flashlight.intensity = 78;
    this.scene.add(this.flashlight);
    this.scene.add(this.flashlight.target);
    // 近身补光（v1.5：5→7.5m，强度 3.2→4.8）
    this.flashSpill = new THREE.PointLight(0xeef3ff, 4.8, 7.5, 1.5);
    this.scene.add(this.flashSpill);
  }

  private buildGate(): void {
    const m = this.mats;
    // 控制台（西侧面向玩家）
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.0, 1.35), m.machine);
    base.position.set(GATE.console.x, DRY_Y + 0.5, GATE.console.z);
    this.scene.add(base);
    this.consoleScreenMat = new THREE.MeshBasicMaterial({ color: 0xffb85c });
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.56, 1.06), m.metalDark);
    bezel.position.set(GATE.console.x - 0.375, DRY_Y + 0.66, GATE.console.z);
    this.scene.add(bezel);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.44), this.consoleScreenMat);
    screen.position.set(GATE.console.x - 0.41, DRY_Y + 0.66, GATE.console.z);
    screen.rotation.y = -Math.PI / 2;
    this.scene.add(screen);
    // 闸门门板（两扇，开启时上滑）
    this.gateBars = new THREE.Group();
    const doorMat = new THREE.MeshStandardMaterial({ color: '#8a9a94', roughness: 0.42, metalness: 0.55 });
    const span = GATE.doorZ1 - GATE.doorZ0;
    for (let i = 0; i < 5; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, span - 0.1), this.mats.metalLight);
      bar.position.set(GATE.lineX, 0.42 + i * 0.62, (GATE.doorZ0 + GATE.doorZ1) / 2);
      this.gateBars.add(bar);
    }
    for (const z of [GATE.doorZ0 + 0.08, GATE.doorZ1 - 0.08]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.0, 0.14), doorMat);
      rail.position.set(GATE.lineX, 1.5, z);
      this.gateBars.add(rail);
    }
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.2, span - 0.35), doorMat);
    plate.position.set(GATE.lineX, 1.5, (GATE.doorZ0 + GATE.doorZ1) / 2);
    this.gateBars.add(plate);
    this.scene.add(this.gateBars);
    // 出口辉光（闸门后）
    const glowGeo = new THREE.PlaneGeometry(2.6, 3.0);
    this.exitGlow = new THREE.Mesh(
      glowGeo,
      new THREE.MeshBasicMaterial({
        color: 0xa8ffd8,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    this.exitGlow.position.set(GATE.lineX + 2.6, 1.9, (GATE.doorZ0 + GATE.doorZ1) / 2);
    this.exitGlow.rotation.y = -Math.PI / 2;
    this.scene.add(this.exitGlow);
  }

  // ───────── 动态物件（静态壳） ─────────
  private buildDynamic(): void {
    const m = this.mats;
    // 移动石板 ×12
    for (const s of SLABS) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(s.size, 0.14, s.size),
        new THREE.MeshStandardMaterial({ color: '#0d3c57', roughness: 0.35, metalness: 0.35, emissive: '#0a2a3c', emissiveIntensity: 0.5 }),
      );
      base.position.y = -0.07;
      g.add(base);
      const top = new THREE.Mesh(
        new THREE.PlaneGeometry(s.size, s.size),
        new THREE.MeshBasicMaterial({ map: this.tex.slab, toneMapped: true }),
      );
      top.rotation.x = -Math.PI / 2;
      top.position.y = 0.005;
      g.add(top);
      g.position.set((s.ax + s.bx) / 2, DRY_Y, s.z);
      this.scene.add(g);
      this.slabViews.push({ group: g, y: 0 });
    }
    // 下沉浮垫 ×9
    for (const p of SINK_PADS) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(p.size, 0.16, p.size),
        new THREE.MeshStandardMaterial({ color: '#c99c2a', roughness: 0.55, emissive: '#4d3908', emissiveIntensity: 0.4 }),
      );
      base.position.y = -0.08;
      g.add(base);
      const top = new THREE.Mesh(
        new THREE.PlaneGeometry(p.size, p.size),
        new THREE.MeshBasicMaterial({ map: this.tex.pad, toneMapped: true }),
      );
      top.rotation.x = -Math.PI / 2;
      top.position.y = 0.005;
      g.add(top);
      g.position.set(p.x, DRY_Y + 0.02, p.z);
      this.scene.add(g);
      this.padViews.push({ group: g, y: DRY_Y + 0.02 });
    }
    // 塌陷方砖 ×16
    for (const t of COLLAPSE_TILES) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(t.size, 0.1, t.size),
        new THREE.MeshStandardMaterial({ color: '#7c4232', roughness: 0.7 }),
      );
      base.position.y = -0.05;
      g.add(base);
      const top = new THREE.Mesh(
        new THREE.PlaneGeometry(t.size, t.size),
        new THREE.MeshBasicMaterial({ map: this.tex.crack, toneMapped: true }),
      );
      top.rotation.x = -Math.PI / 2;
      top.position.y = 0.005;
      g.add(top);
      g.position.set(t.x, DRY_Y - 0.02, t.z);
      this.scene.add(g);
      this.tileViews.push({ group: g, y: DRY_Y - 0.02, seed: t.x * 3.1 + t.z });
    }
    // 弹跳板 ×6
    for (const b of BOUNCE_PADS) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(b.size, 0.12, b.size), m.greenPad);
      base.position.y = -0.06;
      g.add(base);
      const top = new THREE.Mesh(
        new THREE.PlaneGeometry(b.size, b.size),
        new THREE.MeshBasicMaterial({ map: this.tex.bounce, toneMapped: true }),
      );
      top.rotation.x = -Math.PI / 2;
      top.position.y = 0.006;
      g.add(top);
      g.position.set(b.x, DRY_Y + 0.03, b.z);
      this.scene.add(g);
      this.bounceViews.push({ group: g, pulse: 0 });
    }
    // 诱饵（拖鞋）
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const sole = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.05, 0.34),
        new THREE.MeshStandardMaterial({ color: '#d9e6e2', roughness: 0.6 }),
      );
      const strap = new THREE.Mesh(
        new THREE.TorusGeometry(0.085, 0.022, 6, 12, Math.PI),
        new THREE.MeshStandardMaterial({ color: '#6fb9b0', roughness: 0.5 }),
      );
      strap.rotation.x = Math.PI / 2;
      strap.position.set(0, 0.035, -0.02);
      g.add(sole, strap);
      g.visible = false;
      this.scene.add(g);
      this.decoyViews.push(g);
    }
  }

  private buildMonster(): void {
    this.monsterMat = new THREE.MeshStandardMaterial({
      color: '#050c0b',
      roughness: 0.2,
      metalness: 0.45,
      transparent: true,
      opacity: 0,
      emissive: '#052220',
      emissiveIntensity: 0.45,
    });
    const mat = this.monsterMat;
    this.monsterRoot = new THREE.Group();
    this.monsterRig = new THREE.Group();
    this.monsterRoot.add(this.monsterRig);
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.48, 1.3, 12), mat);
    torso.position.y = 1.25;
    torso.scale.set(0.9, 1, 0.62);
    this.monsterRig.add(torso);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.44, 14, 10), mat);
    belly.position.set(0, 1.35, 0.04);
    belly.scale.set(0.95, 1.15, 0.62);
    this.monsterRig.add(belly);
    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.4, 14, 10), mat);
    chest.position.set(0, 1.8, 0);
    chest.scale.set(1.12, 0.72, 0.64);
    this.monsterRig.add(chest);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), mat);
    head.position.set(0, 2.2, 0.06);
    head.scale.set(0.92, 1.22, 0.95);
    this.monsterRig.add(head);
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.285, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), mat);
    crown.position.set(0, 2.26, 0.03);
    crown.scale.set(0.95, 1.45, 1.0);
    this.monsterRig.add(crown);
    const makeArm = (side: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.48, 1.86, 0.02);
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.72, 10), mat);
      upper.position.y = -0.34;
      pivot.add(upper);
      const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.105, 0.72, 10), mat);
      fore.position.set(0, -0.98, 0.08);
      fore.rotation.x = -0.22;
      pivot.add(fore);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), mat);
      hand.position.set(0, -1.36, 0.17);
      hand.scale.set(0.8, 1.25, 0.7);
      pivot.add(hand);
      pivot.rotation.z = side * 0.14;
      return pivot;
    };
    this.monsterArmL = makeArm(-1);
    this.monsterArmR = makeArm(1);
    this.monsterRig.add(this.monsterArmL, this.monsterArmR);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.75, 10), mat);
      leg.position.set(side * 0.2, 0.38, 0);
      this.monsterRig.add(leg);
    }
    this.monsterRoot.position.set(MONSTER_SPAWN.x, 0, MONSTER_SPAWN.z);
    this.monsterRoot.visible = false;
    this.scene.add(this.monsterRoot);
  }

  private buildViewModel(): void {
    this.armRig = new THREE.Group();
    this.viewScene.add(this.armRig);
    const skin = new THREE.MeshStandardMaterial({ color: '#d8b49c', roughness: 0.62, metalness: 0.02 });
    const cuffMat = new THREE.MeshStandardMaterial({ color: '#e9e4d6', roughness: 0.6 });
    const makeArm = (side: number) => {
      const g = new THREE.Group();
      const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.072, 0.62, 14), skin);
      fore.position.y = 0.14;
      g.add(fore);
      const wrist = new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 8), skin);
      wrist.position.y = 0.45;
      wrist.scale.set(1, 0.85, 0.8);
      g.add(wrist);
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.13, 0.045), skin);
      palm.position.set(0, 0.54, 0.01);
      palm.rotation.x = 0.25;
      g.add(palm);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.08, 0.1, 14), cuffMat);
      cuff.position.y = -0.08;
      g.add(cuff);
      g.position.set(side * 0.4, -0.44, -0.48);
      g.scale.setScalar(0.82);
      g.rotation.set(-1.06, side * -0.16, side * -0.3);
      return g;
    };
    this.armL = makeArm(-1);
    this.armR = makeArm(1);
    this.armRig.add(this.armL, this.armR);
    this.heldDecoy = new THREE.Mesh(
      new THREE.BoxGeometry(0.072, 0.03, 0.17),
      new THREE.MeshStandardMaterial({ color: '#e3eeea', roughness: 0.6 }),
    );
    this.heldDecoy.position.set(0, 0.58, 0.05);
    this.heldDecoy.rotation.set(0.6, 0.2, 0);
    this.armR.add(this.heldDecoy);
  }

  // ───────── v1.6 其他玩家化身 / 怪物第三人称 ─────────
  private makeLabelTex(text: string, color: string): THREE.Texture {
    const key = `${text}|${color}`;
    const hit = this.labelTexCache.get(key);
    if (hit) return hit;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const g = c.getContext('2d');
    if (g) {
      g.font = 'bold 32px "PingFang SC","Microsoft YaHei",sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 8;
      g.strokeStyle = 'rgba(0,0,0,0.78)';
      g.strokeText(text, 128, 34);
      g.fillStyle = color;
      g.fillText(text, 128, 34);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.labelTexCache.set(key, tex);
    return tex;
  }

  private buildAvatar(kind: 'survivor' | 'infected'): AvatarView {
    const root = new THREE.Group();
    const isInf = kind === 'infected';
    const mat = new THREE.MeshStandardMaterial({
      color: isInf ? '#071a16' : '#c9d6d2',
      roughness: isInf ? 0.25 : 0.75,
      metalness: isInf ? 0.35 : 0.02,
      emissive: isInf ? '#06302a' : '#0e1c19',
      emissiveIntensity: isInf ? 0.55 : 0.28,
      transparent: true,
      opacity: 0,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: isInf ? '#051210' : '#3c4f4c',
      roughness: 0.72,
      metalness: 0.02,
      transparent: true,
      opacity: 0,
    });
    const rig = new THREE.Group();
    rig.scale.setScalar(isInf ? 0.9 : 1);
    root.add(rig);
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.72, 10), mat);
    torso.position.y = 1.05;
    torso.scale.set(1, 1, 0.62);
    rig.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(isInf ? 0.24 : 0.175, 12, 10), mat);
    head.position.set(0, isInf ? 1.72 : 1.6, 0);
    head.scale.set(1, isInf ? 1.2 : 1.05, 0.95);
    rig.add(head);
    if (isInf) {
      const crown = new THREE.Mesh(new THREE.SphereGeometry(0.235, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), mat);
      crown.position.set(0, 1.78, 0);
      crown.scale.set(0.95, 1.4, 1);
      rig.add(crown);
    }
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.075, 0.72, 8), darkMat);
      leg.position.set(side * 0.12, 0.38, 0);
      rig.add(leg);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.06, isInf ? 0.95 : 0.62, 8), isInf ? mat : darkMat);
      arm.position.set(side * (isInf ? 0.34 : 0.31), isInf ? 1.02 : 1.08, 0);
      arm.rotation.z = side * (isInf ? 0.18 : 0.08);
      if (isInf) arm.rotation.x = -0.35;
      rig.add(arm);
    }
    const glowMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: 0x7fe0cf,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.95,
    });
    const glow = new THREE.Sprite(glowMat);
    glow.scale.set(2.6, 3.2, 1);
    glow.position.y = 1.0;
    glow.visible = false;
    root.add(glow);
    const labelMat = new THREE.SpriteMaterial({
      map: this.makeLabelTex('玩家', '#d8fff7'),
      transparent: true,
      depthWrite: false,
      opacity: 0.95,
    });
    const label = new THREE.Sprite(labelMat);
    label.scale.set(1.8, 0.45, 1);
    label.position.y = 2.3;
    label.visible = false;
    root.add(label);
    root.visible = false;
    this.scene.add(root);
    return { kind, root, rig, mat, darkMat, glow, glowMat, label, labelMat, labelName: '', vis: 0, yaw: 0, phase: Math.random() * 6 };
  }

  private poseMonster(mo: MonsterState, dt: number): void {
    const raw = rawLookupBase(mo.x, mo.z);
    const targetY = raw?.kind === 'shallow' ? MONSTER_WATER_Y : DRY_Y;
    this.monsterY += (targetY - this.monsterY) * Math.min(1, dt * 4);
    let dy = Math.PI / 2 - mo.yaw - this.monsterYaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.monsterYaw += dy * Math.min(1, dt * 4.5);
    this.monsterRoot.position.set(mo.x, this.monsterY, mo.z);
    this.monsterRoot.rotation.y = this.monsterYaw;
    const moving = mo.isMoving;
    this.monsterPhase += dt * (moving ? 5.5 : 2.0);
    this.monsterRig.position.y = Math.sin(this.monsterPhase) * (moving ? 0.05 : 0.025);
    let lean = 0.16;
    let armSwing = 0;
    let armRaise = 0;
    if (mo.state === 'windup') {
      lean = -0.18;
      armRaise = 1.9 * (1 - mo.windupT / 0.35);
    } else if (mo.state === 'dash') {
      lean = 0.42;
      armRaise = 1.25;
    } else if (mo.state === 'recover') {
      lean = 0.32;
    } else if (mo.state === 'chase') {
      lean = 0.22;
      armSwing = moving ? 0.45 : 0.15;
    } else if (mo.state === 'patrol' || mo.state === 'investigate') {
      lean = 0.12;
      armSwing = moving ? 0.26 : 0.05;
    }
    this.monsterRig.rotation.x = lean;
    if (armRaise > 0) {
      this.monsterArmL.rotation.x = -armRaise;
      this.monsterArmR.rotation.x = -armRaise;
    } else {
      this.monsterArmL.rotation.x = Math.sin(this.monsterPhase) * armSwing;
      this.monsterArmR.rotation.x = -Math.sin(this.monsterPhase) * armSwing;
    }
  }

  /** 怪物玩家第三人称追尾肩后视角：镜头在怪物后上方约 4m，可用 yaw/pitch 环视 */
  private thirdPersonCamera(m: MonsterState, yaw: number, pitch: number): void {
    const dist = 4.0;
    const cp = Math.cos(pitch);
    const fx = -Math.sin(yaw) * cp;
    const fy = Math.sin(pitch);
    const fz = -Math.cos(yaw) * cp;
    const raw = rawLookupBase(m.x, m.z);
    const gy = raw && raw.kind === 'shallow' ? WATER_Y : DRY_Y;
    const ty = gy + 1.25;
    const cx = m.x - fx * dist;
    let cy = ty - fy * dist + 0.55;
    const cz = m.z - fz * dist;
    const minY = gy + 0.35;
    if (cy < minY) cy = minY;
    this.camera.position.set(cx, cy, cz);
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
  }

  private updateAvatars(sim: Simulation, dt: number, rx: number, rz: number, monsterMode: boolean, myMon: MonsterState | null, myPid: number): void {
    const alive = new Set<number>();
    for (const q of sim.players) {
      if (q.pid === myPid) continue;
      if (q.role === 'monster') continue; // 初始怪玩家由主怪物渲染通道处理
      if (q.escaped) continue;
      if (q.online === false && !q.infected) continue;
      const qm = sim.monsterOf(q.pid);
      const isInf = q.infected && !!qm;
      let ax = q.x;
      let az = q.z;
      let ay = q.y;
      let yaw = 0;
      let moving = false;
      if (isInf && qm) {
        ax = qm.x;
        az = qm.z;
        const raw = rawLookupBase(ax, az);
        ay = raw && raw.kind === 'shallow' ? POOL_Y + 0.1 : DRY_Y;
        yaw = Math.PI / 2 - qm.yaw;
        moving = qm.isMoving;
      } else {
        ay = q.y;
        const sp = Math.hypot(q.vx, q.vz);
        moving = sp > 0.3;
        if (moving) yaw = Math.atan2(q.vx, q.vz);
      }
      const kind: 'survivor' | 'infected' = isInf ? 'infected' : 'survivor';
      let av = this.avatars.get(q.pid);
      if (!av || av.kind !== kind) {
        if (av) {
          this.scene.remove(av.root);
        }
        av = this.buildAvatar(kind);
        this.avatars.set(q.pid, av);
      }
      alive.add(q.pid);
      const dist = Math.hypot(ax - rx, az - rz);
      let show = false;
      let op = 1;
      let glow = false;
      let reveal = false;
      if (monsterMode) {
        reveal = !!myMon && myMon.revealT > 0 && myMon.sonarTargetPid === q.pid && dist <= MONSTER.SONAR_REVEAL_RANGE;
        if (isInf) {
          show = dist <= 12;
          op = 0.75;
        } else {
          if (dist <= 2.5) {
            show = true;
            op = Math.min(1, Math.max(0.3, (2.5 - dist) / 0.6));
          }
          if (reveal) {
            show = true;
            op = 0.95;
            glow = true;
          }
        }
      } else if (isInf) {
        if (dist <= MONSTER_VIS) {
          show = true;
          op = 0.5 * Math.min(1, Math.max(0.14, (MONSTER_VIS - dist) / 2.0));
        }
      } else if (dist <= MONSTER_VIS && hasLineOfSight(ax, az, rx, rz)) {
        show = true;
        op = Math.min(1, Math.max(0.14, (MONSTER_VIS - dist) / 2.0));
      }
      av.vis += ((show ? 1 : 0) - av.vis) * Math.min(1, dt * 8);
      const vis = av.vis;
      const opacity = show ? op * vis : 0;
      av.mat.opacity = opacity;
      av.darkMat.opacity = opacity;
      av.root.visible = vis > 0.04 && opacity > 0.02;
      av.phase += dt * (moving ? 7.5 : 2.0);
      av.yaw = yaw;
      av.root.position.set(ax, ay + (moving ? Math.abs(Math.sin(av.phase)) * 0.045 : 0), az);
      av.root.rotation.y = yaw;
      // 名称标签
      const wanted = q.name + (isInf ? ' · 已感染' : '');
      if (av.labelName !== wanted) {
        av.labelName = wanted;
        av.labelMat.map = this.makeLabelTex(wanted, isInf ? '#ffb3a3' : '#d8fff7');
        av.labelMat.needsUpdate = true;
      }
      av.label.visible = show && vis > 0.3;
      av.labelMat.opacity = 0.95 * vis;
      av.glow.visible = glow && av.root.visible;
      av.glowMat.opacity = 0.55 + 0.35 * Math.sin(this.timeU.value * 9);
    }
    for (const [pid, av] of this.avatars) {
      if (!alive.has(pid)) {
        this.scene.remove(av.root);
        this.avatars.delete(pid);
      }
    }
  }

  private buildRings(): void {
    const geo = new THREE.RingGeometry(0.86, 1.0, 40);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 44; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x7fe0cf,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 5;
      this.scene.add(mesh);
      this.rings.push({ mesh, mat, active: false, t: 0, delay: 0, life: 1, radius: 3, opacity: 0.8 });
    }
  }

  private waterYAt(x: number, z: number): number {
    const raw = rawLookupBase(x, z);
    if (!raw) return DRY_Y + 0.01;
    if (raw.kind === 'shallow') return WATER_Y + 0.004;
    if (raw.kind === 'high') return raw.height + 0.02;
    return DRY_Y + 0.01;
  }

  private spawnRing(
    x: number,
    z: number,
    radius: number,
    color: number,
    life = 0.9,
    delay = 0,
    opacity = 0.82,
    y?: number,
  ): void {
    const r = this.rings.find((it) => !it.active);
    if (!r) return;
    r.active = true;
    r.t = 0;
    r.delay = delay;
    r.life = life;
    r.radius = radius;
    r.opacity = opacity;
    r.mat.color.setHex(color);
    r.mat.opacity = 0;
    r.mesh.position.set(x, (y ?? this.waterYAt(x, z)) + 0.006, z);
    r.mesh.visible = delay <= 0;
    r.mesh.scale.setScalar(0.15);
  }

  // ───────── 重置（新一局） ─────────
  reset(sim: Simulation): void {
    for (const k of this.keyObjects) this.scene.remove(k.group);
    this.keyObjects = [];
    for (const slot of sim.chosenKeys) {
      const def = slot.def;
      const group = new THREE.Group();
      const key = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.04, 8, 20), this.mats.gold);
      key.add(ring);
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.055, 0.055), this.mats.gold);
      shaft.position.x = 0.3;
      key.add(shaft);
      for (const [dx, h] of [
        [0.36, 0.16],
        [0.5, 0.12],
      ] as [number, number][]) {
        const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, h), this.mats.gold);
        tooth.position.set(dx, 0, h / 2);
        key.add(tooth);
      }
      key.scale.setScalar(1.4);
      key.rotation.z = 0.35;
      key.position.y = 1.0;
      group.add(key);
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.glowTex,
          color: 0xffd98a,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          opacity: 0.75,
        }),
      );
      sprite.scale.set(2.6, 2.6, 1);
      sprite.position.y = 1.0;
      group.add(sprite);
      const raw = rawLookup(def.x, def.z);
      const baseY = def.y > 0 ? def.y + 0.02 : raw?.platform ? DRY_Y + 0.02 : DRY_Y + 0.4;
      const ringFloor = new THREE.Mesh(
        new THREE.RingGeometry(0.42, 0.58, 28),
        new THREE.MeshBasicMaterial({ color: 0xf6d27e, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
      );
      ringFloor.rotation.x = -Math.PI / 2;
      ringFloor.position.y = -0.06;
      group.add(ringFloor);
      group.position.set(def.x, baseY, def.z);
      this.scene.add(group);
      this.keyObjects.push({ group, def, spin: Math.random() * 6, baseY });
    }
    for (const r of this.rings) {
      r.active = false;
      r.mesh.visible = false;
    }
    this.lingering = [];
    this.gateY = 0;
    this.gateBars.position.y = 0;
    this.monsterVis = 0;
    this.monsterMode = false;
    this.monsterRoot.visible = false;
    for (const av of this.avatars.values()) this.scene.remove(av.root);
    this.avatars.clear();
    this.armRig.visible = true;
    this.throwAnim = 0;
    this.catchDrop = 0;
    this.fovKick = 0;
  }

  // ───────── 事件 → 视觉反馈 ─────────
  onEvent(ev: SimEvent, sim?: Simulation): void {
    const myPid = sim ? sim.player.pid : 0;
    // v1.4 Q26-B：逃生者视野不渲染水纹发光环（水波「发光」只属于怪物感知）——只剩水声/脚步音效
    if (ev.type === 'ripple' || ev.type === 'splash') {
      if (ev.x === undefined || ev.z === undefined) return;
      if (ev.source === 'slide' || ev.source === 'splash') {
        if (ev.pid === undefined || ev.pid === myPid) this.fovKick = Math.max(this.fovKick, 2);
      }
      return;
    }
    if (ev.type === 'decoyLand') {
      if (ev.x === undefined || ev.z === undefined) return;
      if (ev.level) {
        this.spawnRing(ev.x, ev.z, ev.radius ?? 10, 0xffd166, 1.4, 0, 0.9);
        this.spawnRing(ev.x, ev.z, 6.0, 0xffe39a, 1.3, 0.22, 0.65);
        this.lingering.push({ x: ev.x, z: ev.z, y: this.waterYAt(ev.x, ev.z), t: 0, next: 0.3 });
      }
    } else if (ev.type === 'decoyThrow') {
      if (ev.pid === undefined || ev.pid === myPid) this.throwAnim = 1;
    } else if (ev.type === 'bounce') {
      if (ev.x !== undefined && ev.z !== undefined) {
        const idx = BOUNCE_PADS.findIndex((b) => Math.abs(b.x - (ev.x as number)) < 0.05);
        if (idx >= 0) this.bounceViews[idx].pulse = 1;
      }
    } else if (ev.type === 'pull') {
      // v1.5：被扑抓拽入水（只拉近身位，不受伤）→ 轻微镜头前冲
      if (ev.targetPid === undefined || ev.targetPid === myPid) this.fovKick = Math.max(this.fovKick, -3);
      else if (ev.pid === myPid) this.fovKick = Math.max(this.fovKick, 2);
    } else if (ev.type === 'melee') {
      // v1.5：普攻命中（唯一伤害来源）→ 比扑抓更强的镜头冲击
      if (ev.targetPid === undefined || ev.targetPid === myPid) this.fovKick = -8;
      else if (ev.pid === myPid) this.fovKick = Math.max(this.fovKick, 2.5);
    } else if (ev.type === 'caught') {
      if (ev.targetPid === undefined || ev.targetPid === myPid) this.fovKick = Math.min(this.fovKick, -6);
    } else if (ev.type === 'pounceDash') {
      if (ev.pid === undefined || ev.pid === myPid) this.fovKick = 3;
    } else if (ev.type === 'gateOpen') {
      this.fovKick = 1.5;
    }
  }

  // ───────── 每帧同步 ─────────
  sync(sim: Simulation, dt: number, yaw: number, pitch: number, locked: boolean): void {
    this.timeU.value += dt;
    const p = sim.player;
    const myMon = sim.monsterOf(p.pid);
    const monsterMode = !!myMon;
    this.monsterMode = monsterMode;
    const rx = myMon ? myMon.x : p.x;
    const rz = myMon ? myMon.z : p.z;
    const slideIdx = p.slideIdx;
    const slideDef = SLIDES[slideIdx] ?? SLIDES[0];

    // 相机
    let camYaw = yaw;
    let camPitch = pitch;
    let roll = 0;
    // v1.4：真实高度（干面 0 / 水面 −0.20 / 池底 −1.10），镜头 = 1.6 + 脚部 y；
    // 踩池底时 eye=0.50，水面 −0.20 → 眼在水面上 0.70m（水线到腹部，全程不入水）
    let eye = VIEW.EYE_HEIGHT + p.y;
    const spd = Math.hypot(p.vx, p.vz);
    if (p.mode === 'slide') {
      const t = Math.min(1, p.slideT / slideDef.duration);
      const a = slidePointAt(slideIdx, t);
      const b = slidePointAt(slideIdx, Math.min(1, t + 0.01));
      const yawTan = Math.atan2(-(b.x - a.x), -(b.z - a.z));
      camYaw = yawTan;
      camPitch = -0.1 + Math.sin(t * Math.PI * 6) * 0.03;
      roll = Math.sin(t * Math.PI * 5.2) * 0.07;
      eye = 1.5 - 0.1 * t;
      this.fovKick = 4;
    } else if (p.mode === 'bounce') {
      roll = 0;
      const u = Math.min(1, p.bounceT / SURV.BOUNCE_DURATION);
      this.fovKick = Math.max(this.fovKick, 6 * Math.sin(u * Math.PI));
    } else if (p.mode === 'caught') {
      const k = Math.min(1, p.caughtTimer / SURV.CAUGHT_DURATION);
      eye = VIEW.EYE_HEIGHT - 0.45 * (1 - Math.abs(k - 0.5) * 2) + 0.2;
      roll = 0.12 * (1 - k);
      camPitch = pitch - 0.15 * (1 - k);
    }

    if (p.mode === 'normal' && p.grounded) {
      this.walkPhase += dt * (spd * 1.55 + 1.0);
      const amp = Math.min(0.03, 0.006 + spd * 0.0042);
      eye += Math.sin(this.walkPhase * 2) * amp;
      roll += Math.cos(this.walkPhase) * Math.min(0.014, spd * 0.0026);
    }
    // 手电筒随视角轻微晃动
    if (p.mode === 'normal' && p.grounded) {
      camPitch += Math.sin(this.walkPhase * 2) * 0.002;
    }
    this.fovKick *= Math.pow(0.02, dt);
    const targetFov = VIEW.BASE_FOV + this.fovKick;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 8);
    if (monsterMode && myMon) {
      // v1.6：怪物玩家第三人称追尾肩后视角
      this.thirdPersonCamera(myMon, yaw, pitch);
    } else {
      this.camera.position.set(p.x, eye, p.z);
      this.camera.rotation.set(camPitch, camYaw, roll, 'YXZ');
    }
    this.camera.updateProjectionMatrix();
    const eyeY = monsterMode ? this.camera.position.y : eye;

    // 手电筒位置/朝向（怪物玩家不携带手电）
    {
      const showFlash = this.flashOn && !monsterMode;
      this.flashlight.visible = showFlash;
      this.flashSpill.visible = showFlash;
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      this.flashlight.position.set(rx - fwd.x * 0.1, eyeY - 0.12, rz - fwd.z * 0.1);
      this.flashlight.target.position.set(rx + fwd.x * 12, eyeY - 0.12 + fwd.y * 12, rz + fwd.z * 12);
      this.flashlight.target.updateMatrixWorld();
      this.flashSpill.position.set(rx, eyeY - 0.05, rz);
    }
    // 焦散滚动
    this.causticsTex.offset.x = this.timeU.value * 0.012;
    this.causticsTex.offset.y = Math.sin(this.timeU.value * 0.11) * 0.03;
    void locked;

    // 钥匙
    for (let i = 0; i < this.keyObjects.length; i++) {
      const ko = this.keyObjects[i];
      const slot = sim.chosenKeys[i];
      ko.group.visible = !!slot && !slot.picked;
      if (ko.group.visible) {
        ko.spin += dt * 1.5;
        ko.group.position.y = ko.baseY + 0.06 + Math.sin(this.timeU.value * 1.8 + i) * 0.06;
        const key = ko.group.children[0] as THREE.Group;
        key.rotation.y = ko.spin;
      }
    }

    // 石板
    for (let i = 0; i < this.slabViews.length; i++) {
      const sv = this.slabViews[i];
      const st = sim.slabs[i];
      const targetY = st.state === 'sunk' ? -0.9 : 0;
      sv.y += (targetY - sv.y) * Math.min(1, dt * 9);
      sv.group.position.set(st.x, DRY_Y + sv.y, st.z);
      sv.group.visible = sv.y > -0.78;
    }
    // 浮垫
    for (let i = 0; i < this.padViews.length; i++) {
      const pv = this.padViews[i];
      const st = sim.pads[i];
      const targetY = st.state === 'sunk' ? WATER_Y - 0.35 : DRY_Y + 0.02;
      pv.y += (targetY - pv.y) * Math.min(1, dt * (st.state === 'sunk' ? 4.5 : 6));
      pv.group.position.y = pv.y;
      const wobble = st.state === 'active' ? (1 - st.remaining / 3.0) * 0.03 : 0;
      pv.group.rotation.z = Math.sin(this.timeU.value * 9 + i) * wobble;
    }
    // 塌陷方砖
    for (let i = 0; i < this.tileViews.length; i++) {
      const tv = this.tileViews[i];
      const st = sim.tiles[i];
      let ty = DRY_Y - 0.02;
      let shake = 0;
      if (st.state === 'triggered') {
        shake = Math.sin(this.timeU.value * 85 + tv.seed) * 0.025;
        ty = DRY_Y - 0.02 - (1 - st.timer / 0.6) * 0.035;
      } else if (st.state === 'gone') {
        ty = -0.55;
      }
      tv.y += (ty - tv.y) * Math.min(1, dt * 18);
      tv.group.position.set(st.x + shake, tv.y, st.z + shake * 0.7);
      tv.group.rotation.x = shake * 1.2;
      tv.group.rotation.z = shake;
      tv.group.visible = st.state !== 'gone' || tv.y > -0.4;
    }
    // 弹跳板
    for (let i = 0; i < this.bounceViews.length; i++) {
      const bv = this.bounceViews[i];
      bv.pulse = Math.max(0, bv.pulse - dt * 4);
      const baseY = DRY_Y + 0.03 + Math.sin(this.timeU.value * 2.1 + i) * 0.015;
      bv.group.position.y = baseY + bv.pulse * 0.06;
      const s = 1 + bv.pulse * 0.08;
      bv.group.scale.set(s, 1, s);
    }

    // 诱饵飞行
    for (let i = 0; i < this.decoyViews.length; i++) {
      const mesh = this.decoyViews[i];
      const d = sim.decoyProjectiles[i];
      if (!d) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      const u = Math.min(1, d.t / d.dur);
      mesh.position.set(
        d.sx + (d.tx - d.sx) * u,
        eyeY - 0.3 + 1.6 * u * (1 - u),
        d.sz + (d.tz - d.sz) * u,
      );
      mesh.rotation.x += dt * 9;
      mesh.rotation.z += dt * 5;
    }

    // 波纹环
    for (const r of this.rings) {
      if (!r.active) continue;
      if (r.delay > 0) {
        r.delay -= dt;
        if (r.delay <= 0) r.mesh.visible = true;
        continue;
      }
      r.t += dt;
      const u = Math.min(1, r.t / r.life);
      const ease = 1 - Math.pow(1 - u, 2.2);
      const sc = 0.2 + (r.radius - 0.2) * ease;
      r.mesh.scale.setScalar(sc);
      r.mat.opacity = (1 - u) * (1 - u) * r.opacity;
      if (u >= 1) {
        r.active = false;
        r.mesh.visible = false;
      }
    }
    for (let i = this.lingering.length - 1; i >= 0; i--) {
      const l = this.lingering[i];
      l.t += dt;
      l.next -= dt;
      if (l.next <= 0 && l.t < SURV.DECOY_RIPPLE_LIFE) {
        l.next = 0.3;
        const k = l.t / SURV.DECOY_RIPPLE_LIFE;
        this.spawnRing(l.x, l.z, 3.2 - k * 1.2, 0xffe08a, 0.9, 0, 0.5 * (1 - k * 0.7), l.y);
      }
      if (l.t >= SURV.DECOY_RIPPLE_LIFE) this.lingering.splice(i, 1);
    }

    // 怪物（v1.6：本地怪物玩家常显专用模型；其余怪物按 7.5m 渐显；其他玩家化身单独渲染）
    const mo = sim.monster;
    if (myMon) {
      // 本地玩家操控怪物（初始怪或次级怪）：专用 monsterRoot 常显（入场前 hidden）
      this.monsterMat.opacity = 1;
      this.monsterRoot.visible = myMon.state !== 'hidden';
      if (myMon.state !== 'hidden') this.poseMonster(myMon, dt);
    } else {
      const dist = Math.hypot(mo.x - rx, mo.z - rz);
      const spawned = mo.state !== 'hidden';
      const visTarget = spawned && dist <= MONSTER_VIS ? 1 : 0;
      this.monsterVis += (visTarget - this.monsterVis) * Math.min(1, dt * 6);
      const fade = visTarget ? Math.min(1, Math.max(0, (MONSTER_VIS - dist) / 2.0)) : 0;
      const show = spawned && this.monsterVis > 0.04;
      const opacity = show ? Math.max(0.05, fade) * Math.min(1, this.monsterVis) : 0;
      this.monsterMat.opacity = opacity;
      this.monsterRoot.visible = opacity > 0.03;
      if (spawned) this.poseMonster(mo, dt);
    }
    this.updateAvatars(sim, dt, rx, rz, monsterMode, myMon, p.pid);

    // 闸门
    const gateTargetY = sim.gate.opened ? 3.1 : 0;
    this.gateY += (gateTargetY - this.gateY) * Math.min(1, dt * 3.5);
    this.gateBars.position.y = this.gateY;
    if (sim.gate.opened) {
      this.consoleScreenMat.color.setHex(0x8bff9e);
    } else if ((sim.multiplayer ? sim.teamKeys : p.keyCount) >= 3) {
      this.consoleScreenMat.color.setHex(sim.gate.holding ? 0xd8fff7 : 0x7fe0cf);
    } else {
      this.consoleScreenMat.color.setHex(0xffb85c);
    }

    // 灯具闪烁 + 点光池（4 盏最近）
    for (const fl of this.faultyLamps) {
      const t = this.timeU.value;
      const s = Math.sin(t * 23 + fl.seed) * Math.sin(t * 7.3 + fl.seed * 2.0);
      const v = s > 0.15 ? 1 : s > -0.1 ? 0.35 : 0.06;
      fl.mat.color.setRGB(1 * v, 0.89 * v, 0.68 * v);
    }
    {
      const order = this.lampSpots
        .map((s, i) => ({ i, d: (s.x - rx) * (s.x - rx) + (s.z - rz) * (s.z - rz) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 4);
      for (let i = 0; i < this.pointLights.length; i++) {
        const o = order[i];
        if (!o) continue;
        const sp = this.lampSpots[o.i];
        const l = this.pointLights[i];
        l.position.set(sp.x, LAMP_Y - 0.55, sp.z);
        const flick = 0.92 + 0.08 * Math.sin(this.timeU.value * 3.1 + i * 2.1);
        l.intensity = (i === 0 ? 14 : 10) * flick;
      }
    }

    // 玩家手臂 viewmodel（怪物玩家隐藏）
    this.armRig.visible = !monsterMode;
    this.throwAnim = Math.max(0, this.throwAnim - dt * 3.4);
    const wantDrop = p.mode === 'caught' || (sim.status !== 'playing' && sim.status !== 'escaped') ? 1 : 0;
    this.catchDrop += (wantDrop - this.catchDrop) * Math.min(1, dt * 5);
    this.armRig.position.y =
      -this.catchDrop * 0.75 + Math.sin(this.walkPhase * 2) * Math.min(0.014, 0.004 + spd * 0.0022) - 0.02;
    this.armRig.position.x = Math.sin(this.walkPhase) * Math.min(0.012, 0.003 + spd * 0.0018);
    const slideT = p.mode === 'slide' ? Math.min(1, p.slideT / slideDef.duration) : 0;
    const raise = p.mode === 'slide' ? Math.sin(slideT * Math.PI) * 0.25 : 0;
    this.armRig.position.y += raise;
    this.armRig.rotation.z = p.mode === 'slide' ? Math.sin(slideT * Math.PI * 5.2) * 0.05 : 0;
    const th = Math.sin(this.throwAnim * Math.PI);
    this.armR.rotation.x = -1.06 - th * 0.7;
    this.armR.position.z = -0.48 - th * 0.24;
    this.armR.position.y = -0.44 + th * 0.05;
    this.armL.rotation.x = -1.06 - th * 0.16;
    this.armL.position.z = -0.48 - th * 0.1;
    this.heldDecoy.visible = p.decoys > 0 && p.mode === 'normal' && this.throwAnim < 0.3;
    this.armL.rotation.z = -0.3 + (p.sprinting ? Math.sin(this.walkPhase) * 0.05 : 0);

    // 出口灯呼吸
    this.exitGlow.scale.setScalar(1 + Math.sin(this.timeU.value * 1.7) * 0.015);
  }

  resize(): void {
    // 手机竖屏（html.rot90）下 #app 已旋转 90°，画布本地宽高 = 视口高 × 视口宽
    const rotated = document.documentElement.classList.contains('rot90');
    const w = rotated ? window.innerHeight : window.innerWidth;
    const h = rotated ? window.innerWidth : window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.viewCam.aspect = w / h;
    this.viewCam.updateProjectionMatrix();
  }

  render(): void {
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.clearDepth();
    this.renderer.render(this.viewScene, this.viewCam);
  }
}
