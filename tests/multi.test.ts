import { describe, it, expect } from 'vitest';
import { Simulation } from '../src/sim/sim';
import { emptyInput, type InputState, MONSTER } from '../src/sim/config';
import { SLABS, rawLookupBase, WATER_LEVEL as WL, POOL_FLOOR as PF } from '../src/sim/world';

const DT = 1 / 60;

type PDef = { name?: string; role?: 'survivor' | 'monster' };

function mk(players: PDef[], extra: Record<string, unknown> = {}): Simulation {
  return new Simulation({
    seed: 1234,
    keyIds: [1, 3, 5],
    slabPeriods: SLABS.map((s) => s.period),
    slabPhases: SLABS.map(() => 0),
    players,
    multiplayer: true,
    ...extra,
  });
}

function runMulti(
  sim: Simulation,
  seconds: number,
  inputs: Record<number, Partial<InputState>> = {},
  each?: () => void,
): void {
  const n = Math.ceil(seconds / DT);
  for (let i = 0; i < n; i++) {
    const frame: Record<number, InputState> = {};
    for (const k of Object.keys(inputs)) {
      frame[Number(k)] = { ...emptyInput(), ...inputs[Number(k)] };
    }
    sim.updateMulti(DT, frame);
    each?.();
    if (sim.status !== 'playing') break;
  }
}

const near = (a: number, b: number, tol: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

/** 让 M（pid=monsterPid）在 elapsed≥30 时普攻抓住 pid=survivorPid，返回模拟 */
function catchWithMelee(sim: Simulation, monsterPid: number, survivorPid: number): void {
  sim.elapsed = Math.max(sim.elapsed, 31);
  sim.debugSetMonsterAt(0, 33, 14);
  sim.debugPlacePlayer(survivorPid, 34, 14);
  runMulti(sim, 0.1, { [monsterPid]: { meleeRequested: true } });
}

describe('v1.6 联机感染局 · 构造与共享进度', () => {
  it('多玩家构造：怪物玩家对应人类怪物实体（hidden 入场）、本地玩家 getter', () => {
    const sim = mk([{ name: 'A' }, { name: 'B' }, { name: 'M', role: 'monster' }], { localPid: 0 });
    expect(sim.multiplayer).toBe(true);
    expect(sim.players.length).toBe(3);
    expect(sim.monsters.length).toBe(1);
    expect(sim.monsters[0].ownerPid).toBe(2);
    expect(sim.monsters[0].secondary).toBe(false);
    expect(sim.monsters[0].state).toBe('hidden');
    expect(sim.monsterOf(2)).toBe(sim.monsters[0]);
    expect(sim.monsterOf(0)).toBeNull();
    expect(sim.player.name).toBe('A');
  });

  it('钥匙团队共享：一人拾取，全队 keyCount 同步；任一人在闸门区按住即可开门', () => {
    const sim = mk([{ name: 'A' }, { name: 'B' }, { name: 'M', role: 'monster' }]);
    // 钥匙① (6.4, 8.4) 由玩家 0 拾取
    sim.debugPlacePlayer(0, 6.4, 8.4);
    sim.updateMulti(DT, {});
    expect(sim.teamKeys).toBe(1);
    for (const p of sim.players) expect(p.keyCount).toBe(1);

    // 共享读条：A/B 同时在场也只算一份进度；2.5s 开门
    sim.debugPickAllKeys();
    expect(sim.teamKeys).toBe(3);
    for (const p of sim.players) expect(p.keyCount).toBe(3);
    sim.debugPlacePlayer(0, 668, 16);
    runMulti(sim, 1.2, { 0: { interactHeld: true } });
    expect(sim.gate.opened).toBe(false);
    expect(sim.gate.progress).toBeGreaterThan(1.0);
    runMulti(sim, 1.5, { 0: { interactHeld: true } });
    expect(sim.gate.opened).toBe(true);
  });
});

describe('v1.6 人类怪物（初始怪 · 第三人称玩家）', () => {
  it('0:10 前 hidden，到点入场并公告昵称', () => {
    const sim = mk([{ name: 'A' }, { name: 'M', role: 'monster' }]);
    runMulti(sim, 9.4, { 1: { dirX: 1 } });
    expect(sim.monsters[0].state).toBe('hidden');
    expect(sim.monsters[0].x).toBeCloseTo(33.0, 5);
    runMulti(sim, 0.8, {});
    expect(sim.monsters[0].state).not.toBe('hidden');
    const enter = sim.events.find((e) => e.type === 'monsterEnter');
    expect(enter?.text).toContain('M');
  });

  it('输入驱动移动仅限水网：水中速度 8.4 m/s', () => {
    const sim = mk([{ name: 'A' }, { name: 'M', role: 'monster' }]);
    sim.elapsed = 31;
    sim.debugSetMonsterAt(0, 21.5, 14);
    runMulti(sim, 0.5, { 1: { dirX: 1, dirZ: 0 } });
    const m = sim.monsters[0];
    near(m.x - 21.5, MONSTER.SHALLOW_SPEED * 0.5, 0.25);
    expect(m.z).toBeCloseTo(14, 3);
    expect(m.state).toBe('chase');
    expect(rawLookupBase(m.x, m.z)!.kind).toBe('shallow');
  });

  it('扑抓：windup 0.35s → dash → 只拽入水（不抓人）→ recover 1.2s → 冷却 5s', () => {
    const sim = mk([{ name: 'A' }, { name: 'M', role: 'monster' }]);
    sim.elapsed = 31;
    sim.debugSetMonsterAt(0, 33, 14);
    sim.debugPlacePlayer(0, 25, 14);
    sim.drainEvents();

    let pulled = false;
    for (let i = 0; i < 60 && !pulled; i++) {
      const frame: Record<number, InputState> = {
        1: { ...emptyInput(), pounceRequested: i === 0, aimYaw: Math.PI / 2 },
      };
      sim.updateMulti(DT, frame);
      if (i === 0) expect(sim.monsters[0].state).toBe('windup');
      if (sim.events.some((e) => e.type === 'pull')) pulled = true;
    }
    expect(pulled).toBe(true);
    const pull = sim.events.find((e) => e.type === 'pull')!;
    expect(pull.targetPid).toBe(0);
    expect(sim.monsters[0].state).toBe('recover');
    expect(sim.players[0].mode).toBe('normal'); // 扑抓不造成抓获
    expect(sim.players[0].y).toBeCloseTo(WL, 5);
    expect(sim.players[0].grounded).toBe(false);
    const d = Math.hypot(sim.players[0].x - sim.monsters[0].x, sim.players[0].z - sim.monsters[0].z);
    near(d, MONSTER.PULL_DIST, 0.2);

    runMulti(sim, 1.3, {});
    expect(sim.monsters[0].state).toBe('patrol');
    near(sim.monsters[0].cooldown, MONSTER.POUNCE_CD, 0.1);
    expect(sim.players[0].mode).toBe('normal');
  });

  it('普攻 2.6m 内抓住：5.0s 拖入水底后变次级怪（3.0s 僵直、池底、速度 -10%）', () => {
    const sim = mk([{ name: 'A' }, { name: 'M', role: 'monster' }]);
    catchWithMelee(sim, 1, 0);
    expect(sim.players[0].mode).toBe('caught');
    near(sim.players[0].caughtTimer, 5.0, 0.2);
    expect(sim.monsters[0].meleeCd).toBeGreaterThan(1.5);
    expect(sim.status).toBe('playing');

    // 等到感染转换发生
    let converted = -1;
    for (let i = 0; i < 400; i++) {
      sim.updateMulti(DT, {});
      if (sim.players[0].infected) {
        converted = i;
        break;
      }
    }
    expect(converted).toBeGreaterThan(0);
    expect(sim.players[0].y).toBeCloseTo(PF, 5);
    expect(sim.monsters.length).toBe(2);
    const sec = sim.monsters[1];
    expect(sec.secondary).toBe(true);
    expect(sec.ownerPid).toBe(0);
    expect(sec.stunT).toBeGreaterThan(2.5); // 3.0s 僵直
    expect(sec.stunT).toBeLessThanOrEqual(3.0);
    expect(rawLookupBase(sec.x, sec.z)!.kind).toBe('shallow');

    const infEv = sim.events.filter((e) => e.type === 'caught' && e.data?.infected === true);
    expect(infEv.length).toBe(1);

    // 单人逃生者已全部感染 → 怪物方胜
    expect(sim.status).toBe('infected');
    const rA = sim.getPlayerResult(0);
    expect(rA.infected).toBe(true);
    expect(rA.isMonsterSide).toBe(true);
    expect(rA.secondaryOwner).toBe(true);
    expect(rA.win).toBe(true);
    expect(rA.teamWin).toBe('monster');
    const rM = sim.getPlayerResult(1);
    expect(rM.win).toBe(true);
    expect(rM.teamWin).toBe('monster');
  });
});

describe('v1.6 次级怪（被感染玩家）', () => {
  function infectFirst(): Simulation {
    const sim = mk([{ name: 'A' }, { name: 'M', role: 'monster' }, { name: 'B' }], { localPid: 0 });
    catchWithMelee(sim, 1, 0);
    // B 放到远处不干扰
    sim.debugPlacePlayer(2, 238.6, 23.4);
    let guard = 0;
    while (!sim.players[0].infected && guard++ < 500) sim.updateMulti(DT, { 2: emptyInput() });
    expect(sim.players[0].infected).toBe(true);
    // 等 3s 僵直结束
    runMulti(sim, 3.2, { 2: emptyInput() });
    // 把次级怪放到 CH_start 西段
    sim.debugSetMonsterAt(1, 21.5, 14);
    return sim;
  }

  it('移动速度 -10%（7.56 m/s）且持续发 10m 滴水声事件', () => {
    const sim = infectFirst();
    const sec = sim.monsters[1];
    expect(sec.stunT).toBeLessThanOrEqual(0);
    sim.drainEvents();
    const x0 = sec.x;
    runMulti(sim, 0.5, { 0: { dirX: 1, dirZ: 0 }, 2: emptyInput() });
    near(sec.x - x0, MONSTER.SHALLOW_SPEED * 0.9 * 0.5, 0.2);
    const drips = sim.events.filter((e) => e.type === 'ripple' && e.data?.drip === true);
    expect(drips.length).toBeGreaterThanOrEqual(1);
    expect(drips[0].source).toBe('monster');
    expect(drips[0].data?.secondary).toBe(true);
    expect(drips[0].radius).toBe(10);
  });

  it('无扑抓；1.8m 贴身持续 0.4s 抓取，成功后自身硬直 0.8s', () => {
    const sim = infectFirst();
    const sec = sim.monsters[1];
    // 无扑抓
    runMulti(sim, 0.05, { 0: { pounceRequested: true, aimYaw: 0 }, 2: emptyInput() });
    expect(sec.state).not.toBe('windup');

    // 把 B 放到次级怪 1.2m 处
    sim.debugSetMonsterAt(1, 24, 14);
    sim.debugPlacePlayer(2, 24, 15.2);
    sim.drainEvents();
    let caught = false;
    for (let i = 0; i < 40 && !caught; i++) {
      sim.updateMulti(DT, { 0: { ...emptyInput(), interactHeld: true }, 2: emptyInput() });
      if (sim.players[2].mode === 'caught') caught = true;
    }
    expect(caught).toBe(true);
    expect(sec.stunT).toBeGreaterThan(0.5);
    expect(sec.stunT).toBeLessThanOrEqual(0.8);
    near(sim.players[2].caughtTimer, 5.0, 0.25);
    const melee = sim.events.find((e) => e.type === 'melee');
    expect(melee?.targetPid).toBe(2);
  });
});

describe('v1.6 终局暴露 · 团队结算 · 快照', () => {
  it('开局逃生者 ≥2 且未感染存活降为 1 时，每 15s 发一次方向+距离档 hint', () => {
    const sim = mk([{ name: 'A' }, { name: 'B' }, { name: 'M', role: 'monster' }], { localPid: 2 });
    catchWithMelee(sim, 2, 0);
    sim.debugPlacePlayer(1, 30, 14); // B 留在起点附近干岸
    sim.drainEvents();
    runMulti(sim, 16.2, {});
    let hints = sim.events.filter((e) => e.type === 'hint');
    expect(hints.length).toBe(1);
    expect(hints[0].targetPid).toBe(1);
    expect(hints[0].data?.expose).toBe(true);
    expect(hints[0].text).toContain('方向');
    expect(hints[0].text).toMatch(/10m 内|10–25m|25–50m|50m 外/);
    expect(sim.status).toBe('playing');

    runMulti(sim, 15.2, {});
    hints = sim.events.filter((e) => e.type === 'hint');
    expect(hints.length).toBe(2);
  });

  it('≥1 人逃出且无存活逃生者 → 逃生方胜；个人/阵营胜负正确', () => {
    const sim = mk([{ name: 'A' }, { name: 'B' }, { name: 'M', role: 'monster' }]);
    sim.debugPickAllKeys();
    sim.debugPlacePlayer(0, 668, 16);
    runMulti(sim, 2.7, { 0: { interactHeld: true } });
    expect(sim.gate.opened).toBe(true);
    sim.debugPlacePlayer(0, 676.5, 16);
    runMulti(sim, 0.1, {});
    expect(sim.players[0].escaped).toBe(true);
    expect(sim.status).toBe('playing');

    catchWithMelee(sim, 2, 1);
    expect(sim.players[1].mode).toBe('caught');
    runMulti(sim, 5.3, {});
    expect(sim.players[1].infected).toBe(true);
    expect(sim.status).toBe('escaped');

    const rA = sim.getPlayerResult(0);
    expect(rA.win).toBe(true);
    expect(rA.escaped).toBe(true);
    expect(rA.teamWin).toBe('survivor');
    expect(rA.escapedCount).toBe(1);
    expect(rA.infectedCount).toBe(1);
    expect(rA.totalSurvivors).toBe(2);
    const rB = sim.getPlayerResult(1);
    expect(rB.win).toBe(false);
    expect(rB.infected).toBe(true);
    expect(rB.isMonsterSide).toBe(true);
    const rM = sim.getPlayerResult(2);
    expect(rM.win).toBe(false);
    expect(rM.isMonsterSide).toBe(true);
    expect(rM.teamWin).toBe('survivor');
  });

  it('快照导出/JSON 往返/应用：状态一致且可继续运行', () => {
    const players: PDef[] = [{ name: 'A' }, { name: 'B' }, { name: 'M', role: 'monster' }];
    const sim = mk(players, { localPid: 1 });
    sim.elapsed = 31;
    sim.debugSetMonsterAt(0, 21.5, 14);
    sim.debugPlacePlayer(0, 10, 14);
    sim.debugPlacePlayer(1, 15, 14);
    sim.debugPickAllKeys();
    runMulti(sim, 0.5, { 2: { dirX: 1, dirZ: 0 } });
    sim.updateMulti(DT, {});

    const wire = JSON.stringify(sim.exportSnapshot());
    expect(wire.includes('null')).toBe(false);
    const snap = JSON.parse(wire);

    const sim2 = mk(players, { localPid: 0 });
    sim2.applySnapshot(snap);
    expect(sim2.elapsed).toBeCloseTo(sim.elapsed, 6);
    expect(sim2.timeLeft).toBeCloseTo(sim.timeLeft, 6);
    expect(sim2.status).toBe('playing');
    expect(sim2.teamKeys).toBe(3);
    expect(sim2.gate.opened).toBe(false);
    expect(sim2.players.length).toBe(3);
    expect(sim2.monsters.length).toBe(1);
    for (let i = 0; i < 3; i++) {
      expect(sim2.players[i].x).toBeCloseTo(sim.players[i].x, 6);
      expect(sim2.players[i].z).toBeCloseTo(sim.players[i].z, 6);
      expect(sim2.players[i].y).toBeCloseTo(sim.players[i].y, 6);
      expect(sim2.players[i].keyCount).toBe(sim.players[i].keyCount);
    }
    const a = sim.monsters[0];
    const b = sim2.monsters[0];
    expect(b.x).toBeCloseTo(a.x, 6);
    expect(b.z).toBeCloseTo(a.z, 6);
    expect(b.yaw).toBeCloseTo(a.yaw, 6);
    expect(b.state).toBe(a.state);
    expect(b.ownerPid).toBe(2);
    expect(sim2.slabs[0].x).toBeCloseTo(sim.slabs[0].x, 6);
    expect(sim2.slabs[1].state).toBe(sim.slabs[1].state);

    // 客户端快照镜像可继续安全 updateMulti（不崩）
    runMulti(sim2, 0.2, {});
    expect(Number.isFinite(sim2.players[0].x)).toBe(true);
  });
});
