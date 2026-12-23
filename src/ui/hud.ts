/**
 * HUD / 提示 / 结算渲染（DOM 覆盖层）。
 * 读取 Simulation 状态：体力条、钥匙 3/3、倒计时、危险按钮切换、拖水声方向箭头、提示条、Toast。
 * v1.4：删除水纹警示环（发光水波纹只属于怪物感知，逃生者侧无 3D 环 / HUD 环，只剩音效）。
 * v1.6：联机感染局——本地玩家为怪物（初始怪 / 次级怪）时切换怪物 HUD：
 *       显示剩余逃生者 / 已感染 / 身份标签，隐藏体力钥匙与手电，按钮语义改为 扑抓 / 普攻 / 声呐（含冷却环），
 *       声呐轮廓期间用边缘箭头指向目标；结算支持个人胜负 + 阵营胜负 + 身份。
 */
import { MONSTER, SURV, ROUND, VIEW } from '../sim/config';
import type { Simulation } from '../sim/sim';
import type { SimEvent } from '../sim/config';
import { rawLookup, hasLineOfSight } from '../sim/world';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
};

function fmt(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

const KBD_SURVIVOR =
  'WASD 步行 3.5m/s · Shift 疾跑 · C 静步 · Space 跳 · G 诱饵 · E 按住开门 · F 手电 · Esc 暂停';
const KBD_MONSTER = 'WASD 游动 · Space 扑抓 · E 普攻（2.6m）· G 声呐 · Esc 暂停';
const KBD_SECONDARY = 'WASD 游动（贴身 0.4s 抓人）· G 声呐 · Esc 暂停';

export class Hud {
  private hud = $('hud');
  private staminaFill = $('staminaFill');
  private staminaWrap = $('staminaWrap');
  private vital = $('vital');
  private keySlots = Array.from(document.querySelectorAll<HTMLElement>('#keySlots .key-slot'));
  private keyCountText = $('keyCountText');
  private timer = $('timer');
  private timerBox = $('timerBox');
  private sonarArrow = $('sonarArrow');
  private dragText = $('dragText');
  private hint = $('hint');
  private btnJump = $('btnJump') as HTMLButtonElement;
  private btnJumpLabel = this.btnJump.querySelector('.big-label') as HTMLElement | null;
  private btnJumpSub = this.btnJump.querySelector('.big-sub') as HTMLElement | null;
  private btnGate = $('btnGate') as HTMLButtonElement;
  private btnGateLabel = $('btnGateLabel');
  private btnGateSub = $('btnGateSub');
  private btnDecoy = $('btnDecoy') as HTMLButtonElement;
  private decoyLabel = this.btnDecoy.querySelector('.decoy-label') as HTMLElement | null;
  private decoyCount = $('decoyCount');
  private btnLight = $('btnLight') as HTMLButtonElement;
  private monsterHud = $('monsterHud');
  private monRemain = $('monRemain');
  private monInfected = $('monInfected');
  private monRoleTag = $('monRoleTag');
  private kbdHints = $('kbdHints');
  private toasts = $('toasts');
  private vignette = $('vignette');

  private hintText = '';
  private dragTextCache = '';
  private roleKey = '';

  showHud(v: boolean): void {
    this.hud.classList.toggle('hidden', !v);
  }

  reset(): void {
    this.toasts.innerHTML = '';
    this.sonarArrow.classList.remove('show');
    this.dragText.classList.remove('show');
    this.sonarArrow.style.opacity = '0';
    this.dragText.style.opacity = '0';
    this.hint.classList.remove('show');
    this.hintText = '';
    this.staminaFill.style.width = '100%';
    for (const s of this.keySlots) s.classList.remove('filled');
    this.keyCountText.textContent = '0/3';
    this.timer.textContent = fmt(ROUND.DURATION);
    this.timerBox.classList.remove('warn', 'danger');
    // v1.6：复位角色化 DOM
    this.roleKey = '';
    this.monsterHud.classList.add('hidden');
    this.vital.classList.remove('hidden');
    this.btnLight.classList.remove('hidden');
    this.btnJump.classList.remove('hidden', 'ready', 'cooling', 'mon');
    this.btnGate.classList.remove('ready', 'cooling', 'locked', 'holding', 'mon');
    this.btnGate.classList.add('hidden');
    this.btnDecoy.classList.remove('empty', 'ready', 'cooling', 'mon');
    this.btnGateLabel.textContent = '按住开门';
    this.btnGateSub.textContent = '2.5 秒';
    if (this.btnJumpLabel) this.btnJumpLabel.textContent = '跳';
    if (this.btnJumpSub) this.btnJumpSub.textContent = 'JUMP';
    if (this.decoyLabel) this.decoyLabel.textContent = '诱饵';
    this.decoyCount.textContent = String(SURV.DECOY_MAX);
    this.setDragText('拖 水 声');
    this.kbdHints.textContent = KBD_SURVIVOR;
  }

  private setDragText(t: string): void {
    if (t === this.dragTextCache) return;
    this.dragTextCache = t;
    this.dragText.textContent = t;
  }

  /** 按本地玩家角色切换 HUD 骨架（仅角色变化时执行） */
  private applyRole(isMon: boolean, secondary: boolean): void {
    const key = isMon ? (secondary ? 'sec' : 'mon') : 'surv';
    if (key === this.roleKey) return;
    this.roleKey = key;
    this.monsterHud.classList.toggle('hidden', !isMon);
    this.vital.classList.toggle('hidden', isMon);
    this.btnLight.classList.toggle('hidden', isMon);
    this.btnJump.classList.toggle('mon', isMon);
    this.btnGate.classList.toggle('mon', isMon);
    this.btnDecoy.classList.toggle('mon', isMon);
    this.btnJump.classList.remove('ready', 'cooling');
    this.btnGate.classList.remove('ready', 'cooling', 'locked', 'holding');
    this.btnDecoy.classList.remove('empty', 'ready', 'cooling');
    if (isMon) {
      if (this.btnJumpLabel) this.btnJumpLabel.textContent = secondary ? '潜行' : '扑抓';
      if (this.btnJumpSub) this.btnJumpSub.textContent = secondary ? 'GRAB' : 'POUNCE';
      if (this.decoyLabel) this.decoyLabel.textContent = '声呐';
      this.setDragText('声呐目标');
      this.kbdHints.textContent = secondary ? KBD_SECONDARY : KBD_MONSTER;
    } else {
      if (this.btnJumpLabel) this.btnJumpLabel.textContent = '跳';
      if (this.btnJumpSub) this.btnJumpSub.textContent = 'JUMP';
      if (this.decoyLabel) this.decoyLabel.textContent = '诱饵';
      this.btnGateLabel.textContent = '按住开门';
      this.btnGateSub.textContent = '2.5 秒';
      this.setDragText('拖 水 声');
      this.kbdHints.textContent = KBD_SURVIVOR;
    }
  }

  toast(text: string, ttl = 3.0): void {
    if (!text) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    this.toasts.appendChild(el);
    while (this.toasts.children.length > 3) this.toasts.removeChild(this.toasts.firstChild as Node);
    window.setTimeout(() => {
      el.classList.add('out');
      window.setTimeout(() => el.remove(), 320);
    }, ttl * 1000);
  }

  onEvent(ev: SimEvent): void {
    if (ev.text) {
      if (
        ev.type === 'toast' ||
        ev.type === 'pickup' ||
        ev.type === 'checkpoint' ||
        ev.type === 'pull' ||
        ev.type === 'caught' ||
        ev.type === 'respawn' ||
        ev.type === 'gateOpen' ||
        ev.type === 'escaped' ||
        ev.type === 'timeout' ||
        ev.type === 'hint' ||
        ev.type === 'monsterEnter' ||
        ev.type === 'monsterAwake'
      ) {
        this.toast(
          ev.text,
          ev.type === 'pickup'
            ? 2.2
            : ev.type === 'checkpoint' || ev.type === 'hint'
              ? 3.0
              : ev.type === 'pull' || ev.type === 'monsterEnter'
                ? 3.6
                : 3.2,
        );
      }
    }
    // v1.4 Q26：不再渲染水纹警示环（逃生者侧只有水声/脚步音效）
  }

  update(sim: Simulation, dt: number, yaw: number): void {
    const p = sim.player;
    const myMon = sim.monsterOf(p.pid);
    const isMonster = !!myMon;
    this.applyRole(isMonster, !!myMon?.secondary);

    // 倒计时（双方共用）
    this.timer.textContent = fmt(sim.timeLeft);
    this.timerBox.classList.toggle('warn', sim.timeLeft <= 180 && sim.timeLeft > 60);
    this.timerBox.classList.toggle('danger', sim.timeLeft <= 60);

    if (myMon) {
      this.updateMonster(sim, myMon, yaw);
      this.vignette.classList.remove('shallow');
      return;
    }

    // ───── 逃生者 HUD（单机 / 联机一致；联机钥匙与闸门为团队共享） ─────
    const keys = sim.multiplayer ? sim.teamKeys : p.keyCount;
    // 体力
    const st = Math.max(0, Math.min(100, p.stamina));
    this.staminaFill.style.width = `${st}%`;
    this.staminaFill.classList.toggle('exhausted', p.exhausted);
    this.staminaFill.classList.toggle('low', p.stamina < 25 || p.exhausted);
    this.staminaWrap.classList.toggle('exhausted', p.exhausted);
    // 钥匙（团队进度）
    for (let i = 0; i < this.keySlots.length; i++) {
      this.keySlots[i].classList.toggle('filled', i < keys);
    }
    this.keyCountText.textContent = `${keys}/3`;

    // 拖水声方向箭头（仅当不可见且 DRAG_SOUND_RANGE 内、怪物在水中移动）
    const m = sim.monster;
    let audible = false;
    let deg = 0;
    let op = 0;
    if (sim.status === 'playing' && m.state !== 'hidden' && p.mode !== 'caught') {
      const dx = m.x - p.x;
      const dz = m.z - p.z;
      const dist = Math.hypot(dx, dz);
      const raw = rawLookup(m.x, m.z);
      const inWater = !!raw && raw.kind === 'shallow';
      const visible = dist <= VIEW.VISIBLE_RANGE && hasLineOfSight(m.x, m.z, p.x, p.z);
      if (m.isMoving && inWater && dist <= MONSTER.DRAG_SOUND_RANGE && !visible) {
        const fwdX = -Math.sin(yaw);
        const fwdZ = -Math.cos(yaw);
        const rightX = Math.cos(yaw);
        const rightZ = -Math.sin(yaw);
        const rx = dx * rightX + dz * rightZ;
        const rf = dx * fwdX + dz * fwdZ;
        deg = (Math.atan2(rx, rf) * 180) / Math.PI;
        op = 0.22 + 0.72 * Math.max(0, Math.min(1, (MONSTER.DRAG_SOUND_RANGE - dist) / 4));
        audible = true;
      }
    }
    this.applyArrow(audible, deg, op);

    // 闸门按钮态
    const near = sim.isNearGate() && sim.status === 'playing';
    const showGate = near && !sim.gate.opened;
    this.btnGate.classList.toggle('hidden', !showGate);
    this.btnJump.classList.toggle('hidden', showGate);
    this.btnGate.classList.remove('ready');
    if (showGate) {
      const ratio = Math.max(0, Math.min(1, sim.gate.progress / SURV.GATE_HOLD));
      this.btnGate.style.setProperty('--p', ratio.toFixed(3));
      this.btnGate.classList.toggle('holding', sim.gate.holding);
      this.btnGate.classList.toggle('locked', keys < 3);
      if (keys < 3) {
        this.btnGateLabel.textContent = '还差钥匙';
        this.btnGateSub.textContent = `少 ${3 - keys} 把`;
      } else if (sim.gate.holding) {
        this.btnGateLabel.textContent = '开门中';
        this.btnGateSub.textContent = `${Math.max(0, SURV.GATE_HOLD - sim.gate.progress).toFixed(1)}s`;
      } else {
        this.btnGateLabel.textContent = '按住开门';
        this.btnGateSub.textContent = '2.5 秒';
      }
    }
    // 诱饵按钮
    this.decoyCount.textContent = String(p.decoys);
    this.btnDecoy.classList.toggle('empty', p.decoys <= 0);

    // 提示条
    let hint = '';
    if (sim.status === 'playing') {
      if (p.infected) hint = '已被感染 · 正在变成次级怪……';
      else if (near && !sim.gate.opened) {
        hint =
          keys < 3
            ? `还差 ${3 - keys} 把钥匙 · 闸门读条无效`
            : sim.gate.holding
              ? '泄水中……别松手（受击会打断）'
              : '按住 2.5 秒开闸门 · 泄水声全场可听';
      } else if (p.mode === 'slide') hint = `滑行中……终点冲入水中会发出 ${SURV.RIPPLE_SPLASH}m 落水声`;
      else if (p.mode === 'bounce') hint = '弹上高台！';
      else if (p.mode === 'caught') hint = '';
      else if (p.surface === 'shallow') {
        hint = p.grounded
          ? `水中：移速减半 · 不能疾跑 · 起跳可回平台 · 水纹 ${SURV.RIPPLE_SHALLOW}m`
          : '落水——正沉向池底';
      }
    }
    this.setHint(hint);

    // 水体视觉罩层（v1.4：只有统一水域一档）
    this.vignette.classList.toggle('shallow', p.surface === 'shallow' && p.mode !== 'caught');
  }

  /** 怪物玩家 HUD：第三人称追尾视角下的计数 / 技能按钮 / 声呐箭头 / 提示 */
  private updateMonster(sim: Simulation, m: NonNullable<ReturnType<Simulation['monsterOf']>>, yaw: number): void {
    // 计数
    const survivors = sim.players.filter((q) => q.role === 'survivor');
    let remain = 0;
    let infected = 0;
    for (const q of survivors) {
      if (q.infected) infected += 1;
      else if (!q.escaped) remain += 1;
    }
    this.monRemain.textContent = String(remain);
    this.monInfected.textContent = String(infected);
    this.monRoleTag.textContent = m.secondary ? '次级怪' : '怪物';

    const unlocked = sim.elapsed >= ROUND.MONSTER_FREE_ATTACK_AT;
    const lockLeft = Math.max(0, ROUND.MONSTER_FREE_ATTACK_AT - sim.elapsed);
    const secondary = m.secondary;

    // 扑抓 / 潜行 按钮（btnJump）
    if (secondary) {
      this.btnJump.classList.add('hidden');
      this.btnJump.classList.remove('ready', 'cooling');
      if (this.btnJumpSub) this.btnJumpSub.textContent = 'GRAB';
    } else {
      this.btnJump.classList.remove('hidden');
      if (m.state === 'windup') {
        if (this.btnJumpLabel) this.btnJumpLabel.textContent = '蓄力';
        if (this.btnJumpSub) this.btnJumpSub.textContent = `${Math.max(0, m.windupT).toFixed(1)}s`;
        this.btnJump.classList.remove('ready');
        this.btnJump.classList.add('cooling');
        this.btnJump.style.setProperty('--p', '0');
      } else if (m.state === 'dash') {
        if (this.btnJumpLabel) this.btnJumpLabel.textContent = '冲刺';
        if (this.btnJumpSub) this.btnJumpSub.textContent = '!';
        this.btnJump.classList.remove('ready');
        this.btnJump.classList.add('cooling');
        this.btnJump.style.setProperty('--p', '0');
      } else if (m.state === 'recover') {
        if (this.btnJumpLabel) this.btnJumpLabel.textContent = '硬直';
        if (this.btnJumpSub) this.btnJumpSub.textContent = `${Math.max(0, m.recoverT).toFixed(1)}s`;
        this.btnJump.classList.remove('ready');
        this.btnJump.classList.add('cooling');
        this.btnJump.style.setProperty('--p', '0');
      } else {
        if (this.btnJumpLabel) this.btnJumpLabel.textContent = '扑抓';
        const cd = Math.max(0, m.cooldown);
        const ratio = Math.max(0, Math.min(1, 1 - cd / MONSTER.POUNCE_CD));
        this.btnJump.style.setProperty('--p', ratio.toFixed(3));
        if (!unlocked) {
          if (this.btnJumpSub) this.btnJumpSub.textContent = `${Math.ceil(lockLeft)}s 解锁`;
          this.btnJump.classList.remove('ready');
          this.btnJump.classList.add('cooling');
        } else if (cd > 0) {
          if (this.btnJumpSub) this.btnJumpSub.textContent = `${Math.ceil(cd)}s`;
          this.btnJump.classList.remove('ready');
          this.btnJump.classList.add('cooling');
        } else {
          if (this.btnJumpSub) this.btnJumpSub.textContent = '就绪';
          this.btnJump.classList.add('ready');
          this.btnJump.classList.remove('cooling');
        }
      }
    }

    // 普攻按钮（btnGate）：初始怪常显；次级怪无普攻（隐藏）
    if (secondary) {
      this.btnGate.classList.add('hidden');
      this.btnGate.classList.remove('ready', 'cooling', 'locked', 'holding');
    } else {
      this.btnGate.classList.remove('hidden');
      this.btnGate.classList.remove('holding');
      if (!unlocked) {
        this.btnGateLabel.textContent = '普攻';
        this.btnGateSub.textContent = `${Math.ceil(lockLeft)}s 解锁`;
        this.btnGate.classList.add('locked');
        this.btnGate.classList.remove('ready', 'cooling');
        this.btnGate.style.setProperty('--p', '0');
      } else if (m.meleeCd > 0) {
        this.btnGateLabel.textContent = '普攻';
        this.btnGateSub.textContent = `${m.meleeCd.toFixed(1)}s`;
        this.btnGate.classList.add('locked');
        this.btnGate.classList.remove('ready', 'holding');
        const ratio = Math.max(0, Math.min(1, 1 - m.meleeCd / MONSTER.MELEE_CD));
        this.btnGate.style.setProperty('--p', ratio.toFixed(3));
      } else {
        this.btnGateLabel.textContent = '普攻';
        this.btnGateSub.textContent = '就绪';
        this.btnGate.classList.remove('locked', 'holding');
        this.btnGate.classList.add('ready');
        this.btnGate.style.setProperty('--p', '1');
      }
    }

    // 声呐按钮（btnDecoy）
    const scd = Math.max(0, m.sonarCd);
    const sRatio = Math.max(0, Math.min(1, 1 - scd / MONSTER.SONAR_CD));
    this.btnDecoy.style.setProperty('--p', sRatio.toFixed(3));
    this.decoyCount.textContent = scd > 0 ? `${Math.ceil(scd)}s` : m.state === 'hidden' ? '待命' : '就绪';
    this.btnDecoy.classList.toggle('empty', scd > 0 || m.state === 'hidden');
    this.btnDecoy.classList.toggle('ready', scd <= 0 && m.state !== 'hidden');
    this.btnDecoy.classList.toggle('cooling', scd > 0);

    // 声呐轮廓方向箭头（精准轮廓 2 秒内，屏幕边缘指向目标）
    let audible = false;
    let deg = 0;
    let op = 0;
    if (sim.status === 'playing' && m.revealT > 0 && m.sonarTargetPid >= 0) {
      const target = sim.players[m.sonarTargetPid];
      if (target && !target.escaped && !target.infected) {
        const dx = target.x - m.x;
        const dz = target.z - m.z;
        if (Math.hypot(dx, dz) > 0.6) {
          const fwdX = -Math.sin(yaw);
          const fwdZ = -Math.cos(yaw);
          const rightX = Math.cos(yaw);
          const rightZ = -Math.sin(yaw);
          const rx = dx * rightX + dz * rightZ;
          const rf = dx * fwdX + dz * fwdZ;
          deg = (Math.atan2(rx, rf) * 180) / Math.PI;
          op = 0.55 + 0.4 * Math.min(1, m.revealT / MONSTER.SONAR_REVEAL_TIME);
          audible = true;
        }
      }
    }
    this.applyArrow(audible, deg, op);

    // 提示条
    let hint = '';
    if (sim.status === 'playing') {
      if (m.state === 'hidden') {
        const t = Math.max(0, ROUND.MONSTER_SPAWN_AT - sim.elapsed);
        hint = `0:${String(Math.ceil(t)).padStart(2, '0')} 后入场 · 入场后 20 秒保护期（0:30 起可攻击）`;
      } else if (m.stunT > 0) {
        hint = '硬直中……';
      } else if (secondary) {
        if (m.grabT > 0.05) hint = '正在贴身抓取……保持贴近';
        else hint = '次级怪：贴近逃生者 0.4 秒即感染 · 移动时发出滴水声（可被听见）· 声呐可定位';
      } else if (m.state === 'windup') hint = '扑抓蓄力……对准前方松手冲出';
      else if (m.state === 'dash') hint = '扑抓冲刺！只能把对方拽入水';
      else if (m.state === 'recover') hint = `扑抓收招硬直 ${Math.max(0, m.recoverT).toFixed(1)}s`;
      else if (!unlocked) hint = `保护期 ${Math.ceil(lockLeft)}s · 可用声呐定位逃生者（扑抓/普攻 0:30 解锁）`;
      else if (m.revealT > 0) hint = `声呐锁定 · 轮廓 ${m.revealT.toFixed(1)}s`;
      else if (remain === 1 && survivors.length >= 2) hint = '只剩最后一名逃生者 · 每 15 秒暴露其方向与距离';
      else if (remain === 0 && survivors.length >= 2) hint = '逃生者已全部出局……';
      else hint = '扑抓拉近身位 · 2.6m 内普攻抓人 · 被抓者会变成次级怪';
    }
    this.setHint(hint);
  }

  private applyArrow(show: boolean, deg: number, op: number): void {
    this.sonarArrow.classList.toggle('show', show);
    this.dragText.classList.toggle('show', show);
    if (show) {
      const r = Math.min(window.innerWidth, window.innerHeight) * 0.33;
      this.sonarArrow.style.opacity = op.toFixed(2);
      this.sonarArrow.style.transform = `translate(-50%, -50%) rotate(${deg.toFixed(1)}deg) translateY(-${r.toFixed(0)}px)`;
      this.dragText.style.opacity = (op * 0.85).toFixed(2);
    } else {
      this.sonarArrow.style.opacity = '0';
      this.dragText.style.opacity = '0';
    }
  }

  private setHint(hint: string): void {
    if (hint !== this.hintText) {
      this.hintText = hint;
      this.hint.textContent = hint;
    }
    this.hint.classList.toggle('show', !!hint);
  }

  fillResult(res: ReturnType<Simulation['getResult']>): void {
    const title = $('resTitle');
    const sub = $('resSub');
    const stats = $('resStats');
    const win = res.win;

    if ('teamWin' in res && 'isMonsterSide' in res) {
      // ───── 联机感染局：个人胜负 + 阵营胜负 ─────
      const r = res;
      const teamStr = r.teamWin === 'survivor' ? '逃生方阵营胜' : '怪物方阵营胜';
      const roleStr = r.role === 'monster' ? '初始怪物' : r.secondaryOwner ? '次级怪（被感染）' : '逃生者';
      let titleText: string;
      if (r.isMonsterSide) {
        titleText = r.win ? (r.role === 'monster' ? '怪物方胜利' : '次级怪 · 怪物方胜利') : '逃生者逃出了 Level 37';
      } else if (r.win) {
        titleText = '逃出 Level 37';
      } else if (r.infected) {
        titleText = '被感染成了次级怪';
      } else {
        titleText = '被留在了池底';
      }
      title.textContent = titleText;
      title.className = win ? 'win' : 'lose';
      sub.textContent = `${r.win ? '个人胜' : '个人负'} · ${teamStr} · ${r.escapedCount}/${r.totalSurvivors} 逃出 · ${r.infectedCount} 人被感染`;
      const rows: [string, string][] = [
        ['身份', roleStr],
        ['阵营胜负', teamStr],
        ['逃出 / 感染', `${r.escapedCount} / ${r.infectedCount}`],
        ['用时', fmt(r.timeUsed)],
        ['剩余时间', fmt(r.timeLeft)],
        ['团队钥匙', `${r.keys} / 3`],
        ['被抓住', `${r.caught} 次`],
        ['移动距离', `${Math.round(r.distance)} m`],
      ];
      stats.innerHTML = rows
        .map(
          ([k, v]) =>
            `<div class="stat-row"><span class="stat-k">${k}</span><span class="stat-v">${v}</span></div>`,
        )
        .join('');
      return;
    }

    // ───── 单机（原有口径不变） ─────
    title.textContent = win ? '逃出 Level 37' : '被留在了池底';
    title.className = win ? 'win' : 'lose';
    sub.textContent = win
      ? '你穿过了排水闸 · 个人胜 · 逃生方阵营胜'
      : res.status === 'timeout'
        ? `${fmt(ROUND.DURATION)} 到点 · 未穿过排水闸 · 个人负 · 怪物方胜`
        : '未逃出 Level 37';
    const rows: [string, string][] = [
      ['用时', fmt(res.timeUsed)],
      ['剩余时间', fmt(res.timeLeft)],
      ['钥匙', `${res.keys} / 3`],
      ['被抓住', `${res.caught} 次`],
      ['移动距离', `${Math.round(res.distance)} m`],
      ['剩余诱饵', `${res.decoysLeft} / ${SURV.DECOY_MAX}`],
    ];
    stats.innerHTML = rows
      .map(
        ([k, v]) =>
          `<div class="stat-row"><span class="stat-k">${k}</span><span class="stat-v">${v}</span></div>`,
      )
      .join('');
  }
}
