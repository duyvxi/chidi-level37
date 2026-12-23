/**
 * HUD / 提示 / 结算渲染（DOM 覆盖层）。
 * 读取 Simulation 状态：体力条、钥匙 3/3、倒计时、危险按钮切换、拖水声方向箭头、提示条、Toast。
 * v1.4：删除水纹警示环（发光水波纹只属于怪物感知，逃生者侧无 3D 环 / HUD 环，只剩音效）。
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

export class Hud {
  private hud = $('hud');
  private staminaFill = $('staminaFill');
  private staminaWrap = $('staminaWrap');
  private keySlots = Array.from(document.querySelectorAll<HTMLElement>('#keySlots .key-slot'));
  private keyCountText = $('keyCountText');
  private timer = $('timer');
  private timerBox = $('timerBox');
  private sonarArrow = $('sonarArrow');
  private dragText = $('dragText');
  private hint = $('hint');
  private btnJump = $('btnJump') as HTMLButtonElement;
  private btnGate = $('btnGate') as HTMLButtonElement;
  private btnGateLabel = $('btnGateLabel');
  private btnGateSub = $('btnGateSub');
  private btnDecoy = $('btnDecoy') as HTMLButtonElement;
  private decoyCount = $('decoyCount');
  private toasts = $('toasts');
  private vignette = $('vignette');

  private hintText = '';

  showHud(v: boolean): void {
    this.hud.classList.toggle('hidden', !v);
  }

  reset(): void {
    this.toasts.innerHTML = '';
    this.sonarArrow.classList.remove('show');
    this.dragText.classList.remove('show');
    this.hint.classList.remove('show');
    this.staminaFill.style.width = '100%';
    for (const s of this.keySlots) s.classList.remove('filled');
    this.keyCountText.textContent = '0/3';
    this.timer.textContent = fmt(ROUND.DURATION);
    this.timerBox.classList.remove('warn', 'danger');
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
        ev.type === 'monsterEnter' ||
        ev.type === 'monsterAwake'
      ) {
        this.toast(ev.text, ev.type === 'pickup' ? 2.2 : ev.type === 'checkpoint' ? 2.6 : 3.2);
      }
    }
    // v1.4 Q26-B：不再渲染水纹警示环（逃生者侧只有水声/脚步音效）
  }

  update(sim: Simulation, dt: number, yaw: number): void {
    const p = sim.player;
    // 体力
    const st = Math.max(0, Math.min(100, p.stamina));
    this.staminaFill.style.width = `${st}%`;
    this.staminaFill.classList.toggle('exhausted', p.exhausted);
    this.staminaFill.classList.toggle('low', p.stamina < 25 || p.exhausted);
    this.staminaWrap.classList.toggle('exhausted', p.exhausted);
    // 钥匙
    for (let i = 0; i < this.keySlots.length; i++) {
      this.keySlots[i].classList.toggle('filled', i < p.keyCount);
    }
    this.keyCountText.textContent = `${p.keyCount}/3`;
    // 倒计时
    this.timer.textContent = fmt(sim.timeLeft);
    this.timerBox.classList.toggle('warn', sim.timeLeft <= 180 && sim.timeLeft > 60);
    this.timerBox.classList.toggle('danger', sim.timeLeft <= 60);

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
    this.sonarArrow.classList.toggle('show', audible);
    this.dragText.classList.toggle('show', audible);
    if (audible) {
      const r = Math.min(window.innerWidth, window.innerHeight) * 0.33;
      this.sonarArrow.style.opacity = op.toFixed(2);
      this.sonarArrow.style.transform = `translate(-50%, -50%) rotate(${deg.toFixed(1)}deg) translateY(-${r.toFixed(0)}px)`;
      this.dragText.style.opacity = (op * 0.85).toFixed(2);
    }

    // 闸门按钮态
    const near = sim.isNearGate() && sim.status === 'playing';
    const showGate = near && !sim.gate.opened;
    this.btnGate.classList.toggle('hidden', !showGate);
    this.btnJump.classList.toggle('hidden', showGate);
    if (showGate) {
      const ratio = Math.max(0, Math.min(1, sim.gate.progress / SURV.GATE_HOLD));
      this.btnGate.style.setProperty('--p', ratio.toFixed(3));
      this.btnGate.classList.toggle('holding', sim.gate.holding);
      this.btnGate.classList.toggle('locked', p.keyCount < 3);
      if (p.keyCount < 3) {
        this.btnGateLabel.textContent = '还差钥匙';
        this.btnGateSub.textContent = `少 ${3 - p.keyCount} 把`;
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
      if (near && !sim.gate.opened) {
        hint =
          p.keyCount < 3
            ? `还差 ${3 - p.keyCount} 把钥匙 · 闸门读条无效`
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
    if (hint !== this.hintText) {
      this.hintText = hint;
      this.hint.textContent = hint;
    }
    this.hint.classList.toggle('show', !!hint);

    // 水体视觉罩层（v1.4：只有统一水域一档）
    this.vignette.classList.toggle('shallow', p.surface === 'shallow' && p.mode !== 'caught');
  }

  fillResult(res: ReturnType<Simulation['getResult']>): void {
    const title = $('resTitle');
    const sub = $('resSub');
    const stats = $('resStats');
    const win = res.win;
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
