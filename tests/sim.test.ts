import { describe, it, expect } from 'vitest';
import { Simulation } from '../src/sim/sim';
import { emptyInput, type InputState, SURV, ROUND, MONSTER, OBJECTS } from '../src/sim/config';
import {
  CHECKPOINTS,
  rawLookupBase,
  GATE,
  SLIDES,
  slidePointAt,
  BOUNCE_PADS,
  SINK_PADS,
  COLLAPSE_TILES,
  SLABS,
  KEY_CANDIDATES,
  PLATFORMS,
  rawLookup,
  hasLineOfSight,
  WATER_LEVEL,
  POOL_FLOOR,
} from '../src/sim/world';

const DT = 1 / 60;

function mk(extra: ConstructorParameters<typeof Simulation>[0] = {}): Simulation {
  return new Simulation({
    seed: 1234,
    keyIds: [1, 3, 5],
    slabPeriods: SLABS.map((s) => s.period),
    slabPhases: SLABS.map(() => 0),
    ...extra,
  });
}

function run(sim: Simulation, seconds: number, input: Partial<InputState> = {}, each?: () => void): void {
  const inp: InputState = { ...emptyInput(), ...input };
  const n = Math.ceil(seconds / DT);
  for (let i = 0; i < n; i++) {
    sim.update(DT, inp);
    each?.();
  }
}

/** 钉在固定点跑动（只测速度/声纹/体力，不位移） */
function runPinned(sim: Simulation, x: number, z: number, seconds: number, input: Partial<InputState> = {}): void {
  run(sim, seconds, input, () => {
    sim.player.x = x;
    sim.player.z = z;
  });
}

function ev(sim: Simulation, type: string, source?: string) {
  return sim.events.filter((e) => e.type === type && (source === undefined || e.source === source));
}

const near = (a: number, b: number, tol: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

describe('逃生者移动 / 体力 / 跳跃 / 湿滑（v1.4 三档速度 + 跳高 1.2）', () => {
  it('静步 2.2 m/s，无声，不耗体力（PC 按住 C / 移动端摇杆盘内）', () => {
    const sim = mk();
    sim.debugPlace(6, 14);
    sim.events.length = 0;
    run(sim, 1.0, { dirX: 1, dirZ: 0, wantQuiet: true });
    near(sim.player.x - 6, 2.13, 0.12);
    expect(sim.player.stamina).toBe(100);
    expect(sim.player.sprinting).toBe(false);
    expect(ev(sim, 'ripple').length + ev(sim, 'footstep').length).toBe(0);
  });

  it('默认步行 3.5 m/s（无输入修饰 / PC WASD / 摇杆盘沿），干地弱脚步 9m 每 0.45s，不耗体力', () => {
    const sim = mk();
    sim.debugPlace(2.4, 14);
    sim.events.length = 0;
    run(sim, 1.0, { dirX: 1, dirZ: 0 });
    near(sim.player.x - 2.4, 3.44, 0.15);
    expect(sim.player.stamina).toBe(100);
    expect(sim.player.sprinting).toBe(false);
    const steps = ev(sim, 'footstep');
    expect(steps.length).toBeGreaterThanOrEqual(2);
    expect(steps.length).toBeLessThanOrEqual(3);
    for (const s of steps) expect(s.radius).toBe(SURV.FOOTSTEP_WALK_RADIUS);
    expect(ev(sim, 'ripple').length).toBe(0);
  });

  it('疾跑 7.5 m/s，耗体力 12/s，干地脚步 13m 每 0.35s', () => {
    const sim = mk();
    sim.debugPlace(2.4, 14);
    sim.events.length = 0;
    run(sim, 1.0, { dirX: 1, dirZ: 0, wantRun: true });
    near(sim.player.x - 2.4, 6.94, 0.18);
    near(sim.player.stamina, 88, 0.3);
    const steps = ev(sim, 'footstep');
    expect(steps.length).toBe(3);
    for (const s of steps) expect(s.radius).toBe(SURV.FOOTSTEP_RUN_RADIUS);
    expect(ev(sim, 'ripple').length).toBe(0);
  });

  it('体力耗尽 → 不能疾跑（取消疲惫 2.8 档，按步行 3.5）；停 1.5s 后 16/s 回体；回到 20 才解除疲惫', () => {
    const sim = mk();
    sim.debugPlace(10, 14);
    const inp: InputState = { ...emptyInput(), dirX: 1, wantRun: true };
    const keep = () => {
      sim.player.x = 10;
      sim.player.z = 14;
    };
    for (let i = 0; i < Math.ceil(8.45 / DT); i++) {
      sim.update(DT, inp);
      keep();
    }
    expect(sim.player.stamina).toBe(0);
    expect(sim.player.exhausted).toBe(true);
    near(sim.player.vx, SURV.WALK_SPEED, 0.05); // 仍按着 Shift 也只是步行
    expect(sim.player.sprinting).toBe(false);

    run(sim, 1.35, {}, keep);
    expect(sim.player.stamina).toBe(0);
    run(sim, 1.0, {}, keep);
    expect(sim.player.stamina).toBeGreaterThan(10);
    expect(sim.player.stamina).toBeLessThan(18);
    expect(sim.player.exhausted).toBe(true);
    run(sim, 0.55, {}, keep);
    expect(sim.player.exhausted).toBe(false);
    expect(sim.player.stamina).toBeGreaterThanOrEqual(20);
  });

  it('统一水域：踩池底（−1.10），不能疾跑；步行 ×0.5=1.75、静步 ×0.5=1.10；水纹 11m/0.5s；水中可跳', () => {
    const sim = mk();
    sim.debugPlace(96, 24); // A3 水域
    expect(sim.player.surface).toBe('shallow');
    near(sim.player.y, POOL_FLOOR, 1e-9);
    near(sim.player.y, -1.1, 1e-9);
    expect(rawLookup(96, 24)!.height).toBe(POOL_FLOOR);

    runPinned(sim, 96, 24, 1.0, { dirX: 1, wantRun: true });
    near(sim.player.vx, SURV.WALK_SPEED * SURV.WATER_MULT, 0.05); // 1.75
    expect(sim.player.sprinting).toBe(false);
    expect(sim.player.stamina).toBe(100);
    expect(sim.player.surface).toBe('shallow');
    expect(
      sim.events.some(
        (e) => e.type === 'ripple' && e.source === 'water' && e.level === 'shallow' && e.radius === SURV.RIPPLE_SHALLOW,
      ),
    ).toBe(true);

    // 静步在水里更慢 1.10
    const simQ = mk();
    simQ.debugPlace(96, 24);
    runPinned(simQ, 96, 24, 1.0, { dirX: 1, wantQuiet: true });
    near(simQ.player.vx, SURV.QUIET_SPEED * SURV.WATER_MULT, 0.05);

    // 原深水区（B1）同样：
    const sim2 = mk();
    sim2.debugPlace(260, 24);
    expect(sim2.player.surface).toBe('shallow');
    expect(sim2.player.y).toBe(POOL_FLOOR);
    runPinned(sim2, 260, 24, 1.0, { dirX: 1, wantRun: true });
    near(sim2.player.vx, SURV.WALK_SPEED * SURV.WATER_MULT, 0.05);
    expect(sim2.player.sprinting).toBe(false);

    // 水中可起跳（跳高 1.2 → 顶点 −1.1+1.2=+0.10，高出平台顶 10cm）
    const sim3 = mk();
    sim3.debugPlace(96, 24);
    sim3.update(DT, { ...emptyInput(), jumpRequested: true });
    expect(sim3.player.grounded).toBe(false);
    expect(sim3.player.vy).toBeGreaterThan(0);
  });

  it('跳跃：高 1.2m、奔跑起跳水平 6.0m（滞空 0.8s）', () => {
    const sim = mk();
    sim.debugPlace(2, 14);
    run(sim, 0.5, { dirX: 1, wantRun: true });
    near(sim.player.vx, 7.5, 0.01);
    const x0 = sim.player.x;
    const y0 = sim.player.y;
    let maxY = 0;
    sim.update(DT, { ...emptyInput(), jumpRequested: true });
    maxY = Math.max(maxY, sim.player.y - y0);
    let guard = 0;
    while (!sim.player.grounded && guard++ < 200) {
      sim.update(DT, emptyInput());
      maxY = Math.max(maxY, sim.player.y - y0);
    }
    expect(sim.player.grounded).toBe(true);
    near(maxY, 1.2, 0.03);
    near(sim.player.x - x0, 6.0, 0.18);
  });

  it('湿滑地砖：高速急停滑行约 2.4m，且整体为湿区', () => {
    const sim = mk();
    sim.debugPlace(55.6, 8); // A2 出口湿滑带北段（v1.5 水道 CH_A2_A3 占 z10–20，湿滑带只余干岸）
    expect(sim.player.wet).toBe(true);
    expect(sim.player.surface).toBe('dry');
    sim.player.vx = SURV.RUN_SPEED;
    sim.player.vz = 0;
    const x0 = sim.player.x;
    let guard = 0;
    while (Math.abs(sim.player.vx) > 0.02 && guard++ < 400) {
      sim.update(DT, emptyInput());
    }
    expect(guard).toBeLessThan(400);
    const stop = sim.player.x;
    expect(stop).toBeLessThan(61.0); // 未滑出湿滑带
    near(stop - x0, 2.4, 0.18);
  });

  it('荷叶平台可站立（y=0，高出水面 0.20）；走出 3m 高台边缘 → 坠入水中沉到池底', () => {
    const sim = mk();
    const p0 = PLATFORMS.find((p) => p.id === 'A2-01')!;
    sim.debugPlace(p0.cx, p0.cz);
    expect(sim.player.surface).toBe('dry');
    expect(rawLookup(p0.cx, p0.cz)!.platform).toBe(true);
    expect(sim.player.y).toBe(0);
    expect(sim.player.y - WATER_LEVEL).toBeCloseTo(0.2, 9);

    // C2 泵架高台 → 向西走出边缘（西缘 x=584.84）→ 落水沉底
    const sim2 = mk();
    sim2.debugPlace(585.6, 15.8);
    expect(sim2.player.y).toBe(3);
    sim2.events.length = 0;
    run(sim2, 2.4, { dirX: -1 });
    expect(sim2.player.x).toBeLessThan(584.5);
    expect(sim2.player.grounded).toBe(true);
    expect(sim2.player.surface).toBe('shallow');
    near(sim2.player.y, POOL_FLOOR, 0.01);
    expect(sim2.events.some((e) => e.type === 'splash' && e.source === 'splash')).toBe(true);
  });

  it('岸台走下水：自由落体 → 落水 14m 水花 + 水阻（下沉限速）→ 踩池底；水面不承重', () => {
    const sim = mk();
    sim.debugPlace(18.5, 14); // A1 更衣室东缘 x=20 → v1.5 CH_start 宽水道（A1 保持干地）
    expect(sim.player.surface).toBe('dry');
    sim.events.length = 0;
    run(sim, 1.6, { dirX: 1, dirZ: 0 });
    expect(sim.player.surface).toBe('shallow');
    expect(sim.player.grounded).toBe(true);
    near(sim.player.y, POOL_FLOOR, 0.01);
    const sp = sim.events.filter((e) => e.type === 'splash' && e.source === 'splash');
    expect(sp.length).toBeGreaterThanOrEqual(1);
    expect(sp[0].radius).toBe(SURV.RIPPLE_SPLASH);
    expect(sp[0].level).toBe('splash');
  });

  it('水中不能走上平台（1.10m 落差 > STEP_UP 0.45），但可助跑起跳跳回平台', () => {
    // A3-K 钥匙圆台：中心 (114.4,8.8) r1.819 → 西缘 x=112.581
    const sim = mk();
    sim.debugPlace(112.2, 8.8);
    expect(sim.player.surface).toBe('shallow');
    near(sim.player.y, POOL_FLOOR, 1e-9);
    run(sim, 1.0, { dirX: 1 });
    expect(sim.player.x).toBeLessThan(112.581);
    expect(sim.player.y).toBe(POOL_FLOOR);
    expect(sim.player.grounded).toBe(true);

    // 从水下向西退 0.3m，向东助跑 0.22s（vx→1.75）后起跳 → 顶点 +0.10 越过平台 → 落上平台
    sim.debugPlace(111.9, 8.8);
    run(sim, 0.22, { dirX: 1 });
    sim.update(DT, { ...emptyInput(), dirX: 1, jumpRequested: true });
    expect(sim.player.grounded).toBe(false);
    run(sim, 1.0, { dirX: 1 });
    expect(sim.player.grounded).toBe(true);
    expect(sim.player.surface).toBe('dry');
    near(sim.player.y, 0, 0.001);
    expect(rawLookup(sim.player.x, sim.player.z)!.platform).toBe(true);
  });

  it('贴平台立柱原地起跳 + 持续推方向：空中可加速越上平台（不助跑也能上）', () => {
    const sim = mk();
    sim.debugPlace(112.2, 8.8);
    // 在水里一直向东推，贴住 A3-K 圆台西缘（x=112.581）被挡住 → vx 清零
    run(sim, 1.0, { dirX: 1 });
    expect(sim.player.x).toBeLessThan(112.581);
    expect(sim.player.surface).toBe('shallow');
    near(sim.player.vx, 0, 1e-9);
    // 原地起跳（没有助跑速度），同时保持向东输入
    sim.update(DT, { ...emptyInput(), dirX: 1, jumpRequested: true });
    expect(sim.player.grounded).toBe(false);
    run(sim, 1.0, { dirX: 1 });
    expect(sim.player.grounded).toBe(true);
    expect(sim.player.surface).toBe('dry');
    near(sim.player.y, 0, 0.001);
    expect(rawLookup(sim.player.x, sim.player.z)!.platform).toBe(true);
  });

  it('原地垂直起跳（无方向输入）不发生水平漂移', () => {
    const sim = mk();
    sim.debugPlace(2, 14);
    const x0 = sim.player.x;
    const z0 = sim.player.z;
    sim.update(DT, { ...emptyInput(), jumpRequested: true });
    run(sim, 1.0);
    near(sim.player.x, x0, 1e-9);
    near(sim.player.z, z0, 1e-9);
  });

  it('水中起跳按住 Shift：水柱上方仍 ×0.5、不可疾跑（空中不刷速度）', () => {
    const sim = mk();
    sim.debugPlace(244, 8); // B1 开阔水域
    sim.update(DT, { ...emptyInput(), dirX: 1, wantRun: true, jumpRequested: true });
    expect(sim.player.grounded).toBe(false);
    for (let i = 0; i < 40; i++) {
      sim.update(DT, { ...emptyInput(), dirX: 1, wantRun: true });
      expect(Math.hypot(sim.player.vx, sim.player.vz)).toBeLessThanOrEqual(
        SURV.WALK_SPEED * SURV.WATER_MULT + 0.01,
      );
    }
  });
});

describe('五类机关', () => {
  it('移动石板（12 块）：载人随板平移；起跳继承板速', () => {
    const sim = mk();
    run(sim, 0.2);
    const slab = sim.slabs[0];
    expect(slab.id).toBe('S1');
    expect(slab.period).toBe(5);
    const startSlabX = slab.x;
    sim.debugPlace(slab.x, slab.z);
    expect(sim.support?.onKind).toBe('slab');
    const offset = sim.player.x - slab.x;
    const x0 = sim.player.x;
    run(sim, 1.0);
    expect(Math.abs(slab.x - startSlabX)).toBeGreaterThan(0.5);
    near(sim.player.x - x0, slab.x - startSlabX, 0.02);
    near(sim.player.x - slab.x, offset, 0.02);
    expect(sim.support?.onKind).toBe('slab');

    const vSlab = sim.slabs[0].vx;
    expect(Math.abs(vSlab)).toBeGreaterThan(0.3);
    sim.update(DT, { ...emptyInput(), jumpRequested: true });
    near(sim.player.vx, vSlab, 0.05);
    expect(sim.player.grounded).toBe(false);
  });

  it('下沉浮垫（9 个）：1 人 3.0s 沉没 → 落水 14m 水花并沉底，2.5s 后复浮把人托回', () => {
    const sim = mk();
    const pad = sim.pads[0];
    expect(pad.id).toBe('P1');
    expect(pad.x).toBe(SINK_PADS[0].x);
    sim.debugPlace(pad.x, pad.z);
    sim.events.length = 0;
    run(sim, 2.9);
    expect(sim.pads[0].state).toBe('active');
    expect(sim.pads[0].remaining).toBeGreaterThan(0);
    expect(sim.pads[0].remaining).toBeLessThan(0.25);
    run(sim, 0.2);
    expect(sim.pads[0].state).toBe('sunk');
    const splashes = sim.events.filter((e) => e.source === 'pad');
    expect(splashes.length).toBeGreaterThanOrEqual(1);
    expect(splashes[0].radius).toBe(SURV.RIPPLE_SPLASH);
    expect(splashes[0].level).toBe('splash');
    // 浮垫沉没后玩家掉进水里沉到池底
    run(sim, 0.8);
    expect(sim.player.surface).toBe('shallow');
    expect(sim.player.grounded).toBe(true);
    near(sim.player.y, POOL_FLOOR, 0.01);
    run(sim, 1.4);
    expect(sim.pads[0].state).toBe('sunk');
    run(sim, 0.3);
    expect(sim.pads[0].state).toBe('active');
    // 复浮的垫面在水上 20cm：站在池底的人不会被隔空托起，仍在池底
    expect(sim.player.surface).toBe('shallow');
    near(sim.player.y, POOL_FLOOR, 0.01);
  });

  it('塌陷方砖（16 块）：踩上 0.6s 塌落 → 掉进水 11m 水纹 → 2.5s 复位', () => {
    const sim = mk();
    const tile = sim.tiles[0];
    expect(tile.x).toBe(COLLAPSE_TILES[0].x);
    sim.debugPlace(tile.x, tile.z);
    expect(sim.lookupSurface(sim.player.x, sim.player.z)?.onKind).toBe('tile');
    sim.events.length = 0;
    run(sim, 0.05);
    expect(sim.tiles[0].state).toBe('triggered');
    run(sim, 0.5);
    expect(sim.tiles[0].state).toBe('triggered');
    run(sim, 0.1);
    expect(sim.tiles[0].state).toBe('gone');
    const ripples = sim.events.filter((e) => e.source === 'collapse');
    expect(ripples.length).toBe(1);
    expect(ripples[0].radius).toBe(SURV.RIPPLE_FALL_TILE);
    expect(ripples[0].level).toBe('shallow');
    expect(sim.player.grounded).toBe(false); // 正在往下掉
    run(sim, 0.8);
    expect(sim.player.surface).toBe('shallow');
    expect(sim.player.grounded).toBe(true);
    near(sim.player.y, POOL_FLOOR, 0.01);
    run(sim, 1.5);
    expect(sim.tiles[0].state).toBe('gone');
    run(sim, 0.3);
    expect(sim.tiles[0].state).toBe('solid');
  });

  it('SL1 螺旋滑梯：7.0s 自动滑行 → 冲入浅潭落水 14m 水花 → 沉底', () => {
    const sim = mk();
    const sl = SLIDES[0];
    sim.debugPlace(sl.startX, sl.startZ);
    sim.events.length = 0;
    sim.update(DT, emptyInput());
    expect(sim.player.mode).toBe('slide');
    expect(sim.player.slideIdx).toBe(0);
    expect(ev(sim, 'slideStart').length).toBe(1);
    expect(sim.player.keyCount).toBe(0); // 钥匙③在塔顶另一侧，起滑点不拾取
    run(sim, 6.6);
    expect(sim.player.mode).toBe('slide');
    run(sim, 0.5);
    expect(sim.player.mode).toBe('normal');
    const end = slidePointAt(0, 1);
    near(sim.player.x, end.x, 0.05);
    near(sim.player.z, end.z, 0.05);
    expect(sim.player.surface).toBe('shallow');
    const splashes = sim.events.filter((e) => e.source === 'slide');
    expect(splashes.length).toBe(1);
    expect(splashes[0].radius).toBe(SURV.RIPPLE_SPLASH);
    expect(splashes[0].level).toBe('splash');
    run(sim, 1.0);
    expect(sim.player.grounded).toBe(true);
    near(sim.player.y, POOL_FLOOR, 0.01);

    // 钥匙③在塔顶，站上去即拾取
    sim.debugPlace(374.61, 15.59);
    sim.update(DT, emptyInput());
    expect(sim.player.keyCount).toBe(1);
  });

  it('SL2 泵架滑道：6.0s 自动滑行 → 冲入 C2 缓流池落水沉底', () => {
    const sim = mk();
    const sl = SLIDES[1];
    sim.debugPlace(sl.startX, sl.startZ);
    sim.events.length = 0;
    sim.update(DT, emptyInput());
    expect(sim.player.mode).toBe('slide');
    expect(sim.player.slideIdx).toBe(1);
    run(sim, 5.8);
    expect(sim.player.mode).toBe('slide');
    run(sim, 0.4);
    expect(sim.player.mode).toBe('normal');
    const end = slidePointAt(1, 1);
    near(sim.player.x, end.x, 0.05);
    near(sim.player.z, end.z, 0.05);
    expect(sim.player.surface).toBe('shallow');
    expect(rawLookup(sim.player.x, sim.player.z)!.zone.id).toBe('C2_basin');
    expect(sim.events.filter((e) => e.source === 'slide').length).toBe(1);
    run(sim, 1.0);
    expect(sim.player.grounded).toBe(true);
    near(sim.player.y, POOL_FLOOR, 0.01);
  });

  it('弹跳板（6 个）：踩上弹到对应 3m 高台（B4 高台 / C2 泵架 / B3 塔顶）', () => {
    for (const idx of [1, 2, 3]) {
      const sim = mk();
      const bp = BOUNCE_PADS[idx];
      sim.debugPlace(bp.x, bp.z);
      sim.events.length = 0;
      sim.update(DT, emptyInput());
      expect(sim.player.mode).toBe('bounce');
      expect(ev(sim, 'bounce').length).toBe(1);
      run(sim, 0.8);
      expect(sim.player.mode).toBe('normal');
      expect(sim.player.grounded).toBe(true);
      near(sim.player.x, bp.landX, 0.05);
      near(sim.player.z, bp.landZ, 0.05);
      near(sim.player.y, 3.0, 0.01);
      const raw = rawLookup(sim.player.x, sim.player.z)!;
      expect(raw.kind).toBe('high');
      expect(raw.height).toBe(3);
    }
    // BP1 → B3 塔顶（落点紧邻 SL1 起滑点，落地后自动接上螺旋滑梯）
    const sim = mk();
    sim.debugPlace(BOUNCE_PADS[0].x, BOUNCE_PADS[0].z);
    sim.update(DT, emptyInput());
    expect(sim.player.mode).toBe('bounce');
    expect(ev(sim, 'bounce').length).toBe(1);
    run(sim, 0.76);
    expect(sim.player.mode).toBe('slide');
    expect(sim.player.slideIdx).toBe(0);
    expect(rawLookup(BOUNCE_PADS[0].landX, BOUNCE_PADS[0].landZ)!.zone.id).toBe('B3_TOP');
  });
});

describe('钥匙 / 随机 / 拾取', () => {
  it('5 选 3：段一 ①②抽1、段二 ③④抽1、段三固定 ⑤；12 石板周期为默认表的重排', () => {
    const baseSorted = SLABS.map((s) => s.period).sort();
    for (let seed = 1; seed <= 60; seed++) {
      const sim = new Simulation({ seed });
      const ids = sim.chosenKeys.map((k) => k.def.id);
      expect(ids.length).toBe(3);
      expect(ids.filter((i) => i === 1 || i === 2).length).toBe(1);
      expect(ids.filter((i) => i === 3 || i === 4).length).toBe(1);
      expect(ids).toContain(5);
      expect(sim.slabs.length).toBe(12);
      expect(sim.slabs.map((s) => s.period).sort()).toEqual(baseSorted);
      for (const k of sim.chosenKeys) {
        const cand = KEY_CANDIDATES.find((c) => c.id === k.def.id)!;
        expect(k.def.x).toBe(cand.x);
        expect(rawLookup(cand.x, cand.z)).not.toBeNull();
      }
    }
  });

  it('1.2m 自动拾取，团队进度累加，不重复计数', () => {
    const sim = mk({ keyIds: [2, 4, 5] });
    const k = sim.chosenKeys[0].def;
    sim.debugPlace(k.x + 1.15, k.z);
    sim.events.length = 0;
    sim.update(DT, emptyInput());
    expect(sim.player.keyCount).toBe(1);
    expect(ev(sim, 'pickup').length).toBe(1);
    run(sim, 0.5);
    expect(sim.player.keyCount).toBe(1);
    const k2 = sim.chosenKeys[1].def;
    sim.debugPlace(k2.x, k2.z);
    sim.update(DT, emptyInput());
    expect(sim.player.keyCount).toBe(2);
    const k3 = sim.chosenKeys[2].def;
    sim.debugPlace(k3.x, k3.z);
    sim.update(DT, emptyInput());
    expect(sim.player.keyCount).toBe(3);
  });

  it('3m 外不触发拾取；塔顶钥匙在地面找不到', () => {
    const sim = mk();
    const k = sim.chosenKeys[0].def;
    sim.debugPlace(k.x + 3, k.z);
    run(sim, 0.2);
    expect(sim.player.keyCount).toBe(0);

    const sim2 = mk({ keyIds: [1, 3, 5] });
    sim2.debugPlace(376.5, 17); // 塔顶圆台外、塔基地面（高度 0）
    run(sim2, 0.2);
    expect(sim2.player.keyCount).toBe(0);
  });
});

describe('声音与声呐（玩家端声源，v1.4 统一水域）', () => {
  it('水中移动：每 0.5s 水纹脉冲半径 11m（原 B1 深水区同）', () => {
    const sim = mk();
    sim.debugPlace(96, 24);
    sim.events.length = 0;
    runPinned(sim, 96, 24, 1.12, { dirX: 1 });
    const rip = sim.events.filter((e) => e.type === 'ripple' && e.source === 'water');
    expect(rip.length).toBeGreaterThanOrEqual(2);
    expect(rip.length).toBeLessThanOrEqual(3);
    for (const r of rip) {
      expect(r.radius).toBe(SURV.RIPPLE_SHALLOW);
      expect(r.level).toBe('shallow');
    }
    expect(ev(sim, 'footstep').length).toBe(0);

    // B1（原深水）统一后同样 11m / 0.5s
    const sim2 = mk();
    sim2.debugPlace(260, 24);
    sim2.events.length = 0;
    runPinned(sim2, 260, 24, 1.12, { dirX: 1 });
    const rip2 = sim2.events.filter((e) => e.type === 'ripple' && e.source === 'water');
    expect(rip2.length).toBeGreaterThanOrEqual(2);
    for (const r of rip2) expect(r.radius).toBe(SURV.RIPPLE_SHALLOW);
  });

  it('水中起跳再落回：14m 水花（splash）；并触底涟漪', () => {
    const sim = mk();
    sim.debugPlace(96, 24);
    sim.events.length = 0;
    sim.update(DT, { ...emptyInput(), jumpRequested: true });
    run(sim, 1.25); // 下穿水面（−0.20）触发水花，下沉限速 2.0 → 约 1.07s 落回池底
    const sp = sim.events.filter((e) => e.type === 'splash' && e.source === 'splash');
    expect(sp.length).toBe(1);
    expect(sp[0].radius).toBe(SURV.RIPPLE_SPLASH);
    expect(sp[0].level).toBe('splash');
    expect(sim.player.grounded).toBe(true);
    near(sim.player.y, POOL_FLOOR, 0.01);
  });

  it('诱饵：×2、固定 11m 抛物线；落水 14m / 落干地 8m；用尽不可再投', () => {
    const sim = mk();
    sim.debugPlace(244, 8); // B1 水域，前方 11m 无平台
    sim.events.length = 0;
    sim.update(DT, { ...emptyInput(), throwRequested: true, throwDirX: 1, throwDirZ: 0 });
    expect(sim.player.decoys).toBe(1);
    expect(ev(sim, 'decoyThrow').length).toBe(1);
    expect(sim.decoyProjectiles.length).toBe(1);
    near(sim.decoyProjectiles[0].tx, 255, 0.05);
    expect(sim.decoyProjectiles[0].dur).toBe(SURV.DECOY_FLIGHT);
    run(sim, 0.65);
    const lands = ev(sim, 'decoyLand');
    expect(lands.length).toBe(1);
    expect(lands[0].radius).toBe(SURV.RIPPLE_DECOY);
    expect(lands[0].level).toBe('shallow');
    // 第二次落干地
    sim.debugPlace(5, 7);
    sim.update(DT, { ...emptyInput(), throwRequested: true, throwDirX: 0, throwDirZ: 1 });
    expect(sim.player.decoys).toBe(0);
    run(sim, 0.65);
    const lands2 = ev(sim, 'decoyLand');
    expect(lands2.length).toBe(2);
    expect(lands2[1].radius).toBe(SURV.DECOY_DRY_RADIUS);
    expect(lands2[1].level).toBeUndefined();
    // 第三次无效
    sim.update(DT, { ...emptyInput(), throwRequested: true, throwDirX: 1, throwDirZ: 0 });
    expect(sim.player.decoys).toBe(0);
    expect(sim.decoyProjectiles.length).toBe(0);
  });

  it('诱饵撞墙会在最后一个可行走采样点落地（不穿墙）', () => {
    const sim = mk();
    sim.debugPlace(8, 14); // A1 内，朝 -z 投（A1 北墙 z=4）
    sim.update(DT, { ...emptyInput(), throwRequested: true, throwDirX: 0, throwDirZ: -1 });
    const d = sim.decoyProjectiles[0];
    expect(d.tz).toBeGreaterThanOrEqual(4);
    expect(d.tz).toBeLessThan(4.5);
    expect(rawLookup(d.tx, d.tz)).not.toBeNull();
  });
});

describe('单人 AI 怪物 / 感知 / 声呐 / 扑抓 / 检查点', () => {
  it('0:10 入场；0:30 前不可攻击；出生点与巡逻启动正确', () => {
    const sim = mk();
    sim.events.length = 0;
    run(sim, 9.9);
    expect(sim.monster.state).toBe('hidden');
    run(sim, 0.25);
    expect(sim.monster.state).not.toBe('hidden');
    expect(ev(sim, 'monsterEnter').length).toBe(1);
    near(sim.monster.x, 33.0, 0.6); // v1.5：出生在地图起点旁水域 A2 西端
    near(sim.monster.z, 14.0, 0.6);
    expect(rawLookupBase(sim.monster.x, sim.monster.z)!.kind).toBe('shallow');
  });

  it('怪物视野只有 2.5m：2m 可见、3.5m 不可见', () => {
    const sim = mk();
    sim.debugSetMonster(241.6, 29.2, 'patrol');
    sim.debugPlace(243.6, 29.2); // 2.0m
    expect(sim.monsterCanSee()).toBe(true);
    sim.debugPlace(245.1, 29.2); // 3.5m
    expect(sim.monsterCanSee()).toBe(false);
  });

  it('水声（≤15m 精确追）：10m 水纹 → chase；干地脚步（9m 弱脚步）只调查', () => {
    const sim = mk();
    sim.elapsed = 20; // 未到可攻击时间，避免被扑
    sim.debugSetMonster(106, 24, 'patrol');
    sim.debugPlace(96, 24);
    runPinned(sim, 96, 24, 0.3, { dirX: 1 }); // 水纹 11m
    sim.events.length = 0;
    run(sim, 0.2, { dirX: 1 });
    expect(sim.monster.state).toBe('chase');

    // 干地步行脚步 9m：只调查
    const sim2 = mk();
    sim2.elapsed = 20;
    sim2.debugSetMonster(21, 14, 'patrol'); // v1.5：怪物只在水中（CH_start 水道西端）
    sim2.monster.sonarCd = 30; // 屏蔽驻留声呐，纯测干地脚步
    sim2.debugPlace(13, 13);
    run(sim2, 0.6, { dirX: 1 }); // A1 干地步行（9m 弱脚步）
    expect(sim2.monster.state).toBe('investigate');
  });

  it('主动声呐：15m 内无视遮挡 → 精确轮廓 2s（CD 30s）；>15m 空放', () => {
    const sim = mk();
    sim.elapsed = 20;
    sim.debugSetMonster(105, 24, 'patrol');
    sim.monster.dwellT = 1;
    sim.debugPlace(88, 24); // 17m > 15
    sim.events.length = 0;
    sim.update(DT, emptyInput());
    let s = ev(sim, 'sonar');
    expect(s.length).toBe(1);
    expect(s[0].value).toBe(0);
    expect(sim.monster.state).toBe('patrol');
    near(sim.monster.sonarCd, 30, 0.05);
    // 冷却中：再次驻留也不放
    sim.monster.dwellT = 1;
    sim.debugPlace(95, 24);
    run(sim, 0.2);
    expect(ev(sim, 'sonar').length).toBe(1);

    // 命中：14m、隔着 3m 高台无视线
    const sim2 = mk();
    sim2.elapsed = 20;
    expect(hasLineOfSight(423, 22, 423, 11)).toBe(false); // B4 高台挡视线
    sim2.debugSetMonster(423, 22, 'patrol');
    sim2.monster.dwellT = 1;
    sim2.debugPlace(423, 11); // 11m
    sim2.events.length = 0;
    sim2.update(DT, emptyInput());
    s = ev(sim2, 'sonar');
    expect(s.length).toBe(1);
    expect(s[0].value).toBe(1);
    expect(sim2.monster.state).toBe('chase');
    near(sim2.monster.lastKnownX, 423, 0.01);
    near(sim2.monster.lastKnownZ, 11, 0.01);
    expect(sim2.monster.revealT).toBeGreaterThan(1.9);
    near(sim2.monster.sonarCd, 30, 0.05);

    // 轮廓 2s 内持续跟踪（把玩家挪到别处 → 轮廓/精确位置跟着更新）
    run(sim2, 0.5);
    sim2.debugPlace(404, 22);
    sim2.update(DT, emptyInput());
    near(sim2.monster.lastKnownX, 404, 0.01);
    near(sim2.monster.lastKnownZ, 22, 0.01);
    expect(sim2.monster.state).toBe('chase');

    // 玩家远遁，2s 轮廓结束；丢失 3s 后回巡逻
    sim2.debugPlace(6, 14);
    run(sim2, 1.6);
    expect(sim2.monster.revealT).toBe(0);
    expect(sim2.monster.state).toBe('chase');
    run(sim2, 3.1);
    expect(sim2.monster.state).toBe('patrol');
  });

  it('扑抓命中只拉近身位（不造成伤害）→ 宽限后普攻命中才抓取 → 回检查点（钥匙保留、诱饵补满、计时不重置）', () => {
    const sim = mk({ keyIds: [1, 3, 5] });
    sim.debugPlace(6.4, 8.4);
    sim.update(DT, emptyInput());
    expect(sim.player.keyCount).toBe(1);
    sim.elapsed = 29.8;
    sim.timeLeft = 450;
    sim.debugSetMonster(241.6, 29.2, 'chase');
    sim.debugPlace(251.6, 29.2); // 10m 正前方（chase 状态下仍可扑），>2.5m 看不见
    sim.events.length = 0;
    run(sim, 0.15); // 仍 <30s，不能进入 windup
    expect(sim.monster.state).toBe('chase');
    expect(ev(sim, 'windup').length).toBe(0);
    run(sim, 0.85); // 过 30s 后：windup 0.35 + dash → 命中 → 只拉近身位
    expect(ev(sim, 'windup').length).toBe(1);
    expect(ev(sim, 'pounceDash').length).toBe(1);
    expect(ev(sim, 'pull').length).toBe(1);
    expect(ev(sim, 'caught').length).toBe(0);
    expect(ev(sim, 'melee').length).toBe(0);
    expect(sim.player.mode).toBe('normal');
    expect(sim.player.caughtCount).toBe(0);
    // 被拉近到怪物 1.6m 附近，且落水
    const dPull = Math.hypot(sim.player.x - sim.monster.x, sim.player.z - sim.monster.z);
    expect(dPull).toBeLessThan(2.0);
    expect(sim.player.x).toBeLessThan(251.0);
    expect(sim.monster.state).toBe('recover');
    expect(rawLookupBase(sim.player.x, sim.player.z)!.kind).toBe('shallow');

    // 普攻冷却宽限结束后：贴身普攻 → 抓取（唯一伤害来源）
    let guard = 0;
    while (!sim.player.caughtCount && guard++ < 400) sim.update(DT, emptyInput());
    expect(guard).toBeLessThan(400);
    expect(ev(sim, 'melee').length).toBe(1);
    expect(ev(sim, 'caught').length).toBe(1);
    expect(sim.player.mode).toBe('caught');
    expect(sim.player.caughtCount).toBe(1);
    expect(sim.player.keyCount).toBe(1);
    expect(sim.player.decoys).toBe(0);
    near(sim.monster.x, 33.0, 0.7); // 抓取后怪物回到起点旁出生水域
    near(sim.monster.z, 14.0, 0.7);
    expect(sim.monster.state).toBe('patrol');

    const tBefore = sim.timeLeft;
    run(sim, 1.75);
    expect(sim.player.mode).toBe('normal');
    expect(ev(sim, 'respawn').length).toBeGreaterThanOrEqual(1);
    near(sim.player.x, CHECKPOINTS[0].x, 0.05);
    near(sim.player.z, CHECKPOINTS[0].z, 0.05);
    expect(sim.player.keyCount).toBe(1);
    expect(sim.player.decoys).toBe(SURV.DECOY_MAX);
    expect(sim.player.stamina).toBe(SURV.STAMINA_MAX);
    expect(sim.player.spawnSeq).toBe(1);
    expect(tBefore - sim.timeLeft).toBeGreaterThan(1.6);
    expect(sim.player.caughtCount).toBe(1);
  });

  it('v1.5：怪物只能待在水里（无法上岸）；3m 高台上方不受扑抓/普攻', () => {
    const sim = mk();
    sim.elapsed = 20; // 未到 0:30，先测移动不越界
    sim.debugSetMonster(241.0, 11.0, 'chase'); // B1 水中，岸台 B1e-N 在 x 234–239.6, z 10–13
    sim.debugPlace(238.8, 11.0); // 玩家站在岸台上（2.2m ≤ 2.5m 可见）
    expect(sim.monsterCanSee()).toBe(true);
    let guard = 0;
    while (guard++ < 240) {
      sim.update(DT, emptyInput());
      expect(rawLookupBase(sim.monster.x, sim.monster.z)!.kind).toBe('shallow');
      expect(sim.monster.x).toBeGreaterThan(239.6); // 不上岸
    }
    expect(sim.player.caughtCount).toBe(0);

    // 3m 高台：怪物贴水，玩家在 B4 高台顶（y=3）→ 既不会被扑抓也不会被普攻
    const sim2 = mk();
    sim2.elapsed = 30.2;
    sim2.debugSetMonster(419.5, 15.4, 'chase'); // B4 池水（高台西侧水面，dist 1.3m）
    sim2.debugPlace(420.8, 15.4); // B4 高台顶 y=3（高台西缘 x=420.1475）
    expect(sim2.player.y).toBe(3);
    expect(rawLookupBase(419.5, 15.4)!.kind).toBe('shallow');
    const hp = { x: sim2.player.x, z: sim2.player.z };
    let caught = false;
    for (let i = 0; i < 240; i++) {
      sim2.update(DT, emptyInput());
      if (sim2.player.caughtCount > 0) caught = true;
      // 玩家钉在高台上（不移动）
      sim2.player.x = hp.x;
      sim2.player.z = hp.z;
    }
    expect(caught).toBe(false);
    expect(sim2.events.some((e) => e.type === 'pull')).toBe(false);
    expect(sim2.events.some((e) => e.type === 'melee')).toBe(false);
  });

  it('空扑：硬直 1.2s，冷却 5s 自硬直结束起算', () => {
    const sim = mk();
    sim.elapsed = 30.05;
    sim.debugSetMonster(241.6, 29.2, 'chase');
    sim.debugPlace(256.5, 29.2); // 14.9m：在 15m 扑抓范围内但冲刺 9.9m + 命中 4.0m 够不到
    sim.events.length = 0;
    let guard = 0;
    while (!sim.events.some((e) => e.type === 'pounceMiss') && guard++ < 400) {
      sim.update(DT, emptyInput());
    }
    expect(guard).toBeLessThan(400);
    expect(sim.monster.state).toBe('recover');
    expect(sim.player.mode).toBe('normal');
    expect(sim.player.caughtCount).toBe(0);
    expect(sim.monster.cooldown).toBe(0);
    run(sim, 1.0);
    expect(sim.monster.state).toBe('recover');
    expect(sim.monster.cooldown).toBe(0);
    run(sim, 0.25);
    expect(sim.monster.cooldown).toBeGreaterThan(4.6);
    expect(sim.monster.cooldown).toBeLessThanOrEqual(5.01);
    expect(sim.player.caughtCount).toBe(0);
  });

  it('闸门读条声全场可听 → 怪物前往调查（GATE.noisePos）', () => {
    const sim = mk();
    sim.elapsed = 30.2;
    sim.debugSetMonster(597.2, 27.2, 'patrol');
    sim.debugPickAllKeys();
    sim.debugPlace(667.0, 16.0);
    sim.events.length = 0;
    run(sim, 0.45, { interactHeld: true });
    expect(ev(sim, 'gateTick').some((e) => e.source === 'gate')).toBe(true);
    expect(sim.monster.state).toBe('investigate');
    near(sim.monster.invX, GATE.noisePos.x, 0.01);
    near(sim.monster.invZ, GATE.noisePos.z, 0.01);
  });

  it('诱饵落水 14m 内 → 怪物去调查落点（不直接追击）', () => {
    const sim = mk();
    sim.elapsed = 10.4;
    sim.debugSetMonster(105, 24, 'patrol');
    sim.debugPlace(86, 24);
    sim.monster.sonarCd = 30; // 屏蔽驻留声呐，纯测诱饵
    sim.events.length = 0;
    sim.update(DT, { ...emptyInput(), throwRequested: true, throwDirX: 1, throwDirZ: 0 });
    run(sim, 0.75);
    expect(ev(sim, 'decoyLand').length).toBe(1);
    expect(sim.monster.state).toBe('investigate');
    near(sim.monster.invX, 97, 0.3);
    near(sim.monster.invZ, 24, 0.3);
  });

  it('检查点 1 / 2 触发记录，之后被抓回到最新检查点', () => {
    const sim = mk();
    sim.debugPlace(19.0, 14.0); // v1.5：CP1 移到 A1 东缘干地（原 21.2 已在 CH_start 水道内）
    run(sim, 0.05);
    expect(sim.player.checkpoint).toBe(1);
    sim.debugPlace(238.6, 23.4); // v1.5：CP2 移到水道南侧残余岸台 B1e-S
    run(sim, 0.05);
    expect(sim.player.checkpoint).toBe(2);
    expect(rawLookup(238.6, 23.4)!.kind).toBe('dry');
    expect(ev(sim, 'checkpoint').map((e) => e.value)).toEqual([1, 2]);
    // 手工构造被抓：在 CP2 附近，怪物贴身（≤2.5m 视野）
    sim.elapsed = 30.2;
    sim.debugSetMonster(238.0, 18.0, 'chase');
    sim.debugPlace(237.0, 18.0);
    sim.events.length = 0;
    let guard = 0;
    while (!sim.player.caughtCount && guard++ < 600) sim.update(DT, emptyInput());
    expect(sim.player.caughtCount).toBe(1);
    run(sim, 1.8);
    expect(sim.player.mode).toBe('normal');
    near(sim.player.x, CHECKPOINTS[2].x, 0.05);
    near(sim.player.z, CHECKPOINTS[2].z, 0.05);
  });
});

describe('闸门 / 胜负 / 时间上限', () => {
  it('关闭的闸门拦住去路（闸门线 x=674.0）', () => {
    const sim = mk();
    sim.debugPlace(673.2, 16.4);
    run(sim, 0.5, { dirX: 1 });
    expect(sim.player.x).toBeLessThan(GATE.lineX);
    expect(sim.player.x).toBeGreaterThan(GATE.lineX - 0.5);
    expect(sim.gate.opened).toBe(false);
    expect(sim.status).toBe('playing');
  });

  it('钥匙不足时按住无效并提示；松手重置；3/3 按住 2.5s 开门（全区可听）', () => {
    const sim = mk();
    sim.debugPlace(667.0, 16.0);
    run(sim, 3.0, { interactHeld: true });
    expect(sim.gate.opened).toBe(false);
    expect(sim.gate.progress).toBe(0);
    expect(ev(sim, 'toast').some((e) => (e.text ?? '').includes('还差 3 把钥匙'))).toBe(true);

    sim.debugPickAllKeys();
    sim.events.length = 0;
    run(sim, 2.0, { interactHeld: true });
    expect(sim.gate.opened).toBe(false);
    near(sim.gate.progress, 2.0, 0.05);
    run(sim, 0.1);
    expect(sim.gate.progress).toBe(0);
    run(sim, 2.4, { interactHeld: true });
    expect(sim.gate.opened).toBe(false);
    run(sim, 0.15, { interactHeld: true });
    expect(sim.gate.opened).toBe(true);
    expect(ev(sim, 'gateOpen').length).toBe(1);
    const gateNoises = sim.events.filter((e) => e.type === 'gateTick' && e.source === 'gate');
    expect(gateNoises.length).toBeGreaterThanOrEqual(6);
    for (const g of gateNoises) expect(g.radius).toBe(999);
  });

  it('开门后只能从门洞通过；穿门 x≥675.6 即逃出', () => {
    const sim = mk();
    sim.debugPickAllKeys();
    sim.debugPlace(667.0, 16.0);
    run(sim, 2.6, { interactHeld: true });
    expect(sim.gate.opened).toBe(true);
    // 门洞外（z=10.0）依然无法越过闸门线
    sim.debugPlace(673.2, 10.0);
    run(sim, 0.4, { dirX: 1 });
    expect(sim.player.x).toBeLessThan(GATE.lineX);
    // 门洞内通过
    sim.debugPlace(673.2, 16.4);
    sim.events.length = 0;
    run(sim, 1.4, { dirX: 1 });
    expect(sim.status).toBe('escaped');
    expect(ev(sim, 'escaped').length).toBe(1);
    const res = sim.getResult();
    expect(res.win).toBe(true);
    expect(res.escaped).toBe(true);
    expect(res.keys).toBe(3);
    expect(sim.player.x).toBeGreaterThanOrEqual(GATE.exitX);
  });

  it('10:00 到点 → 未逃出判负（timeout）', () => {
    const sim = mk();
    sim.timeLeft = 0.2;
    sim.events.length = 0;
    run(sim, 0.3);
    expect(sim.status).toBe('timeout');
    expect(ev(sim, 'timeout').length).toBe(1);
    const res = sim.getResult();
    expect(res.win).toBe(false);
    expect(res.timeUsed).toBe(ROUND.DURATION);
    expect(res.timeLeft).toBe(0);
  });

  it('到点判定优先于被抓僵直：被抓期间到点也直接 timeout', () => {
    const sim = mk();
    sim.elapsed = 30.2;
    sim.debugSetMonster(241.6, 29.2, 'chase');
    sim.debugPlace(251.6, 29.2);
    let guard = 0;
    while (!sim.player.caughtCount && guard++ < 400) sim.update(DT, emptyInput());
    expect(sim.player.mode).toBe('caught');
    sim.timeLeft = 0.1;
    run(sim, 0.2);
    expect(sim.status).toBe('timeout');
  });
});

describe('数值边界核对（改版 v1.4：真实水体 / 三档移速 / 跳 1.2 / 5m 视野 / 2.5m 目击 / 15m 声呐）', () => {
  it('关键常数与 v1.4 口径一致', () => {
    expect(SURV.QUIET_SPEED).toBe(2.2);
    expect(SURV.WALK_SPEED).toBe(3.5);
    expect(SURV.RUN_SPEED).toBe(7.5);
    expect(SURV.WATER_MULT).toBe(0.5);
    expect(SURV.WATER_SINK_SPEED).toBe(2.0);
    expect(SURV.STAMINA_MAX).toBe(100);
    expect(SURV.STAMINA_DRAIN).toBe(12);
    expect(SURV.STAMINA_REGEN).toBe(16);
    expect(SURV.REGEN_DELAY).toBe(1.5);
    expect(SURV.JUMP_H).toBe(1.2);
    expect(SURV.JUMP_HORIZ).toBe(6.0);
    near(SURV.JUMP_G, 15.0, 1e-9);
    near(SURV.JUMP_V0, 6.0, 1e-9);
    expect(SURV.RIPPLE_SHALLOW).toBe(11);
    expect(SURV.RIPPLE_SPLASH).toBe(14);
    expect(SURV.RIPPLE_DECOY).toBe(14);
    expect(SURV.RIPPLE_FALL_TILE).toBe(11);
    expect(SURV.RIPPLE_INTERVAL_SHALLOW).toBe(0.5);
    expect(SURV.FOOTSTEP_RUN_RADIUS).toBe(13);
    expect(SURV.FOOTSTEP_WALK_RADIUS).toBe(9);
    expect(SURV.FOOTSTEP_RUN_INTERVAL).toBe(0.35);
    expect(SURV.FOOTSTEP_WALK_INTERVAL).toBe(0.45);
    expect(SURV.DECOY_DRY_RADIUS).toBe(8);
    expect(SURV.DECOY_MAX).toBe(2);
    expect(SURV.DECOY_RANGE).toBe(11);
    expect(SURV.GATE_HOLD).toBe(2.5);
    expect(MONSTER.SHALLOW_SPEED).toBe(8.4); // v1.5：只保留水中速（干地速度已删除）
    expect('DRY_SPEED' in MONSTER).toBe(false);
    expect(MONSTER.VISION_RANGE).toBe(2.5);
    expect(MONSTER.SONAR_RANGE).toBe(28);
    expect(MONSTER.DRAG_SOUND_RANGE).toBe(17);
    expect(MONSTER.SONAR_REVEAL_RANGE).toBe(15);
    expect(MONSTER.SONAR_REVEAL_TIME).toBe(2.0);
    expect(MONSTER.SONAR_CD).toBe(30);
    expect(MONSTER.POUNCE_RANGE).toBe(15.0);
    expect(MONSTER.POUNCE_WINDUP).toBe(0.35);
    expect(MONSTER.POUNCE_DASH).toBe(0.3);
    expect(MONSTER.POUNCE_DASH_SPEED).toBe(33.0);
    expect(MONSTER.POUNCE_HIT_RADIUS).toBe(4.0);
    expect(MONSTER.POUNCE_MISS_RECOVER).toBe(1.2);
    expect(MONSTER.POUNCE_CD).toBe(5);
    expect(MONSTER.PULL_DIST).toBe(1.6);
    expect(MONSTER.MELEE_RANGE).toBe(2.6);
    expect(MONSTER.MELEE_CD).toBe(2.0);
    expect(MONSTER.MELEE_MAX_Y).toBe(0.6);
    expect(MONSTER.PULL_GRACE).toBe(1.2);
    expect(MONSTER.NEAR_RIPPLE_CHASE).toBe(15);
    expect(OBJECTS.SLAB_SIZE).toBe(2.828);
    expect(OBJECTS.SLAB_PERIODS).toEqual([5, 4, 3]);
    expect(OBJECTS.TILE_SIZE).toBe(2.546);
    expect(OBJECTS.TILE_TRIGGER_DELAY).toBe(0.6);
    expect(OBJECTS.TILE_RESET).toBe(2.5);
    expect(OBJECTS.PAD_SIZE).toBe(2.828);
    expect(OBJECTS.PAD_SINK_TIME[1]).toBe(3.0);
    expect(OBJECTS.PAD_SINK_TIME[2]).toBe(2.0);
    expect(OBJECTS.PAD_SINK_TIME[3]).toBe(1.5);
    expect(OBJECTS.BOUNCE_SIZE).toBe(2.546);
    expect(ROUND.DURATION).toBe(600);
    expect(ROUND.MONSTER_SPAWN_AT).toBe(10);
    expect(ROUND.MONSTER_FREE_ATTACK_AT).toBe(30);
    near(MONSTER.POUNCE_DASH * MONSTER.POUNCE_DASH_SPEED, 9.9, 0.001);
    near(SURV.JUMP_HORIZ / SURV.RUN_SPEED, SURV.JUMP_T, 1e-9);
    near(SURV.JUMP_T, 0.8, 1e-9);
    near((SURV.JUMP_V0 * SURV.JUMP_V0) / (2 * SURV.JUMP_G), SURV.JUMP_H, 1e-6);
    // 水位：干面 0 / 水面 −0.20 / 池底 −1.10 → 水深 0.90、平台高出水面 0.20
    expect(WATER_LEVEL).toBe(-0.2);
    expect(POOL_FLOOR).toBe(-1.1);
    near(WATER_LEVEL - POOL_FLOOR, 0.9, 1e-9);
    near(0 - WATER_LEVEL, 0.2, 1e-9);
    // 池底到平台顶 1.10 ≤ 跳高 1.2（余量 0.10）
    near(SURV.JUMP_H - (0 - POOL_FLOOR), 0.1, 1e-9);
    // v1.5：怪物只在水里 8.4 ≫ 人水中步行 1.75；干地奔跑 7.5 可甩开（怪物不能上岸）
    near(MONSTER.SHALLOW_SPEED / (SURV.WALK_SPEED * SURV.WATER_MULT), 4.8, 0.05);
    expect(MONSTER.SONAR_REVEAL_RANGE).toBe(SURV.RIPPLE_SPLASH + 1);
    expect(MONSTER.VISION_RANGE).toBe(2.5);
  });
});
