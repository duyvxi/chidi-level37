/**
 * 音频（v1.5）：全部水声改用 BigSoundBank CC0 真实录音（public/audio/*.mp3，裁剪压缩，约 200KB）；
 * 泵机低鸣 / 空间底噪 / 喘息 / 声呐 ping / 拾取 / 闸门低频 / 被抓爆音等非水声仍为 WebAudio 现场合成。
 * 素材来源：BigSoundBank（https://bigsoundbank.com），作者 Joseph SARDIN，CC0 公共领域。
 * 首次用户手势后 init()；素材异步加载，未就绪时水声回退为合成兜底。
 */
import type { Simulation } from '../sim/sim';
import { MONSTER, SURV } from '../sim/config';
import type { SimEvent } from '../sim/config';
import { rawLookupBase } from '../sim/world';

const AUDIO_FILES = {
  step1: 'water-step-1.mp3',
  step2: 'water-step-2.mp3',
  splashSmall: 'splash-small.mp3',
  splashBig: 'splash-big.mp3',
  surge: 'surge.mp3',
  drip: 'drip.mp3',
  wade: 'wade-loop.mp3',
  slide: 'slide-loop.mp3',
  gate: 'gate-loop.mp3',
  drag: 'drag-loop.mp3',
} as const;

type SampleName = keyof typeof AUDIO_FILES;
type LoopName = 'wade' | 'slide' | 'gate' | 'drag';

interface LoopNode {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

export class SoundManager {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noiseBuf!: AudioBuffer;
  private subGain!: GainNode;
  private breathGain!: GainNode;
  private samples: Partial<Record<SampleName, AudioBuffer>> = {};
  private loops: Partial<Record<LoopName, LoopNode>> = {};
  private dripT = 1.4;
  private muted = false;
  private failed = false;

  get ready(): boolean {
    return !!this.ctx;
  }

  init(): void {
    if (this.ctx || this.failed) {
      if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) {
        this.failed = true;
        return;
      }
      const ctx = new AC();
      this.ctx = ctx;
      void ctx.resume().catch(() => {});

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 5;
      comp.attack.value = 0.005;
      comp.release.value = 0.22;
      comp.connect(ctx.destination);

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.62;
      master.connect(comp);
      this.master = master;

      // 2s 白噪声缓冲（非水声底噪/脚步/合成兜底用）
      const len = Math.floor(ctx.sampleRate * 2);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;

      // 泵机/荧光灯低频嗡鸣
      this.drone(46, 'sine', 0.052);
      this.drone(69.2, 'sine', 0.018);
      this.drone(103, 'triangle', 0.006);
      // 空场底噪
      this.noiseLoop('lowpass', 220, 0.5, 0.13);
      this.noiseLoop('bandpass', 680, 0.6, 0.012);
      // 喘息（非水声，保留合成）
      this.breathGain = this.noiseLoop('bandpass', 880, 0.5, 0);
      // 低频水压 drone（怪物靠近）
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.value = 41;
      const sg = ctx.createGain();
      sg.gain.value = 0;
      sub.connect(sg);
      sg.connect(master);
      sub.start();
      this.subGain = sg;

      // v1.5：异步加载真实水声录音（public/audio/，相对路径兼容 GitHub Pages 子路径）
      void this.loadSamples();
    } catch {
      this.failed = true;
      this.ctx = null;
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }
  setMuted(v: boolean): void {
    this.muted = v;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.62, this.ctx.currentTime, 0.04);
    }
  }
  get isMuted(): boolean {
    return this.muted;
  }

  // ───────── 真实水声素材加载与播放 ─────────
  private async loadSamples(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    const entries = Object.entries(AUDIO_FILES) as [SampleName, string][];
    await Promise.all(
      entries.map(async ([name, file]) => {
        try {
          const res = await fetch(`audio/${file}`);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          const buf = await new Promise<AudioBuffer>((resolve, reject) => {
            ctx.decodeAudioData(arr, resolve, (e) => reject(e));
          });
          this.samples[name] = buf;
        } catch {
          /* 素材缺失/解码失败 → 该水声回退为合成兜底 */
        }
      }),
    );
  }

  /** 播放一次真实录音；素材未就绪/静音时返回 false（调用方可回退合成） */
  private playSample(name: SampleName, gain: number, rate = 1, delay = 0): boolean {
    const ctx = this.ctx;
    if (!ctx || this.muted) return false;
    const buf = this.samples[name];
    if (!buf) return false;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = Math.max(0.5, Math.min(2, rate));
    const g = ctx.createGain();
    g.gain.value = Math.max(0.0001, gain);
    src.connect(g);
    g.connect(this.master);
    src.start(t);
    return true;
  }

  /** 延迟创建循环水声节点（素材加载完成后在 update 里自动起播） */
  private ensureLoop(name: LoopName): GainNode | null {
    const ctx = this.ctx;
    const buf = this.samples[name];
    if (!ctx || !buf) return null;
    let l = this.loops[name];
    if (!l) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(this.master);
      src.start(ctx.currentTime, Math.random() * buf.duration);
      l = { src, gain: g };
      this.loops[name] = l;
    }
    return l.gain;
  }

  private drone(freq: number, type: OscillatorType, gain: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = gain;
    // 轻微缓慢起伏
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07 + Math.random() * 0.05;
    const lg = ctx.createGain();
    lg.gain.value = gain * 0.25;
    lfo.connect(lg);
    lg.connect(g.gain);
    o.connect(g);
    g.connect(this.master);
    o.start();
    lfo.start();
  }

  private noiseLoop(type: BiquadFilterType, freq: number, q: number, gain: number): GainNode {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(0, Math.random() * 1.5);
    return g;
  }

  private ramp(param: AudioParam, v: number, t: number, tc = 0.1): void {
    param.setTargetAtTime(v, t, tc);
  }

  // ───────── 基础合成原语（非水声） ─────────
  private burst(dur: number, o: { type: BiquadFilterType; f0: number; f1?: number; q?: number; gain: number; attack?: number; delay?: number; pan?: number }): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime + (o.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = o.type;
    f.frequency.setValueAtTime(o.f0, t);
    if (o.f1 !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + dur);
    f.Q.value = o.q ?? 0.8;
    const g = ctx.createGain();
    const a = Math.min(dur * 0.6, o.attack ?? 0.012);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, o.gain), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t, Math.random() * 1.2);
    src.stop(t + dur + 0.03);
  }

  private tone(f0: number, f1: number, dur: number, type: OscillatorType, gain: number, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, f0), t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  // ───────── 事件音 ─────────
  onEvent(ev: SimEvent): void {
    if (!this.ctx || this.muted) return;
    switch (ev.type) {
      case 'footstep': {
        const run = (ev.radius ?? 0) >= SURV.FOOTSTEP_RUN_RADIUS;
        this.footstep(run);
        break;
      }
      case 'ripple':
        if (ev.source === 'water') this.waterStep();
        else if (ev.source === 'collapse') {
          // 塌陷方砖：碎石闷响（合成）+ 落水（真实录音）
          this.burst(0.22, { type: 'lowpass', f0: 420, f1: 160, gain: 0.22 });
          this.waterStep();
        }
        break;
      case 'sonar': {
        // 怪物的主动声呐 → 一声水下发闷的短促 ping + 回声（合成；逃生者侧唯一提示，无发光）
        this.burst(0.3, { type: 'lowpass', f0: 640, f1: 220, gain: 0.075, attack: 0.008 });
        this.tone(392, 330, 0.32, 'sine', 0.052);
        this.tone(392, 330, 0.26, 'sine', 0.024, 0.2);
        break;
      }
      case 'splash':
        if (ev.source === 'splash' || ev.source === 'pad' || ev.source === 'slide') {
          this.splash(ev.source === 'slide');
        }
        break;
      case 'decoyThrow':
        this.burst(0.22, { type: 'bandpass', f0: 500, f1: 1500, q: 0.9, gain: 0.07, attack: 0.05 });
        break;
      case 'decoyLand':
        if (ev.level) this.splash(false, 0.6);
        else {
          this.burst(0.07, { type: 'bandpass', f0: 1700, f1: 900, q: 2, gain: 0.11 });
          this.tone(260, 150, 0.06, 'sine', 0.04);
        }
        break;
      case 'pickup':
        this.tone(1174, 1174, 0.2, 'sine', 0.13);
        this.tone(1568, 2093, 0.26, 'triangle', 0.06, 0.05);
        break;
      case 'checkpoint':
        this.tone(660, 660, 0.16, 'sine', 0.09);
        this.tone(880, 880, 0.22, 'sine', 0.07, 0.09);
        break;
      case 'windup':
        this.burst(0.36, { type: 'bandpass', f0: 260, f1: 1500, q: 1.1, gain: 0.1, attack: 0.28 });
        break;
      case 'pounceDash':
        // 扑抓冲刺的水流冲击（真实录音）+ 低频冲击（合成）
        this.surge(0.7);
        this.tone(150, 46, 0.26, 'sine', 0.2);
        break;
      case 'pounceMiss':
        this.splash(true, 0.62);
        break;
      case 'pull':
        // v1.5：扑抓命中只把玩家拉进水里（不造成伤害）→ 拽拽水声 + 闷响
        this.surge(0.6);
        this.tone(140, 52, 0.24, 'sine', 0.18);
        break;
      case 'melee':
        // v1.5：普攻命中（唯一伤害来源）→ 重水砸击 + 低频重击；随后 caught 事件播抓取演出
        this.splash(true, 0.95);
        this.tone(120, 36, 0.45, 'sine', 0.3);
        break;
      case 'caught':
        this.caughtThump();
        break;
      case 'respawn':
        this.tone(196, 110, 0.4, 'sine', 0.1);
        this.burst(0.5, { type: 'lowpass', f0: 420, f1: 180, gain: 0.07, attack: 0.15 });
        break;
      case 'gateOpen':
        if (!this.playSample('gate', 0.85)) {
          this.burst(0.75, { type: 'lowpass', f0: 240, f1: 1600, gain: 0.24, attack: 0.04 });
        }
        this.tone(62, 38, 0.8, 'sine', 0.16);
        break;
      case 'monsterEnter':
        this.burst(2.0, { type: 'lowpass', f0: 150, f1: 260, gain: 0.18, attack: 0.9 });
        this.tone(44, 34, 1.6, 'sine', 0.11);
        this.playSample('drag', 0.32, 0.78);
        break;
      case 'monsterAwake':
        this.tone(58, 36, 1.1, 'sawtooth', 0.055);
        this.burst(1.3, { type: 'lowpass', f0: 220, f1: 130, gain: 0.16, attack: 0.5 });
        break;
      case 'bounce':
        this.tone(155, 480, 0.22, 'sine', 0.15);
        this.tone(235, 640, 0.18, 'triangle', 0.07, 0.035);
        break;
      case 'escaped':
        this.tone(523, 523, 0.5, 'sine', 0.11);
        this.tone(659, 659, 0.55, 'sine', 0.09, 0.12);
        this.tone(784, 1046, 0.8, 'sine', 0.09, 0.24);
        break;
      case 'timeout':
        this.tone(130, 52, 0.9, 'sine', 0.24);
        this.burst(0.7, { type: 'lowpass', f0: 300, f1: 90, gain: 0.2 });
        break;
      default:
        break;
    }
  }

  private footstep(run: boolean): void {
    this.burst(run ? 0.085 : 0.06, {
      type: 'bandpass',
      f0: run ? 1350 : 1600,
      f1: run ? 900 : 1200,
      q: 1.8,
      gain: run ? 0.085 : 0.045,
      attack: 0.004,
    });
    this.tone(run ? 92 : 105, 62, 0.06, 'sine', run ? 0.04 : 0.024);
  }

  /** 踩水脚步：两段真实小水花录音随机切换 + 随机音高 */
  private waterStep(): void {
    const ok =
      Math.random() < 0.5
        ? this.playSample('step1', 0.62 + Math.random() * 0.16, 0.92 + Math.random() * 0.16)
        : this.playSample('step2', 0.62 + Math.random() * 0.16, 0.92 + Math.random() * 0.16);
    if (!ok) {
      // 兜底：素材未就绪时的合成踩水声
      this.burst(0.15, { type: 'bandpass', f0: 560, f1: 340, q: 0.9, gain: 0.062, attack: 0.01 });
      this.tone(190, 120, 0.09, 'sine', 0.028);
    }
  }

  /** 落水/水花：真实录音（big 走大水花，否则小水花） */
  private splash(big: boolean, k = 1): void {
    const ok = big
      ? this.playSample('splashBig', 0.82 * k, 0.94 + Math.random() * 0.12)
      : this.playSample('splashSmall', 0.74 * k, 0.94 + Math.random() * 0.12);
    if (!ok) {
      this.burst(big ? 0.55 : 0.34, {
        type: 'lowpass',
        f0: big ? 1300 : 1000,
        f1: 280,
        gain: (big ? 0.3 : 0.2) * k,
        attack: 0.012,
      });
      this.tone(big ? 170 : 200, 62, big ? 0.32 : 0.2, 'sine', (big ? 0.09 : 0.06) * k);
    }
  }

  /** 水流涌动（怪物扑抓/拉拽/滑行冲击） */
  private surge(gain: number): void {
    if (!this.playSample('surge', gain, 0.94 + Math.random() * 0.12)) {
      this.burst(0.3, { type: 'lowpass', f0: 900, f1: 1700, gain: 0.19 * gain, attack: 0.03 });
    }
  }

  private caughtThump(): void {
    // 一次短促“水下爆音”跳吓（无血腥）
    this.burst(0.09, { type: 'bandpass', f0: 1800, f1: 420, q: 1.1, gain: 0.2, attack: 0.003 });
    this.tone(112, 30, 0.95, 'sine', 0.52);
    this.tone(64, 28, 1.1, 'triangle', 0.24, 0.02);
    this.burst(0.85, { type: 'lowpass', f0: 520, f1: 110, gain: 0.34, attack: 0.01 });
  }

  private drip(): void {
    this.playSample('drip', 0.5 + Math.random() * 0.25, 0.82 + Math.random() * 0.5);
  }

  // ───────── 每帧环境混合 ─────────
  update(sim: Simulation, dt: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    const t = ctx.currentTime;
    const p = sim.player;
    const playing = sim.status === 'playing';

    // 涉水/滑行循环（真实录音）
    const speed = Math.hypot(p.vx, p.vz);
    let wadeT = 0;
    let slideT = 0;
    if (playing && p.mode === 'slide') slideT = 0.8;
    else if (playing && p.grounded && speed > 0.3 && p.surface === 'shallow') wadeT = 0.38;
    const wade = this.ensureLoop('wade');
    if (wade) this.ramp(wade.gain, this.muted ? 0 : wadeT, t, 0.12);
    const slide = this.ensureLoop('slide');
    if (slide) this.ramp(slide.gain, this.muted ? 0 : slideT, t, 0.08);

    // 闸门泄水循环
    const gateOn = playing && sim.gate.holding && !sim.gate.opened;
    const gate = this.ensureLoop('gate');
    if (gate) this.ramp(gate.gain, this.muted ? 0 : gateOn ? 0.42 : 0, t, 0.06);

    // 怪物拖水声 + 低频水压（仅 DRAG_SOUND_RANGE 内、且怪物在水中移动）
    let dgT = 0;
    let sub = 0;
    const m = sim.monster;
    if (playing && m.state !== 'hidden' && p.mode !== 'caught') {
      const dist = Math.hypot(m.x - p.x, m.z - p.z);
      const raw = rawLookupBase(m.x, m.z);
      const water = !!raw && raw.kind === 'shallow';
      if (dist <= MONSTER.DRAG_SOUND_RANGE && m.isMoving && water) {
        const k = 1 - dist / MONSTER.DRAG_SOUND_RANGE;
        dgT = 0.12 + 0.7 * k * k;
        sub = 0.07 + 0.16 * k;
      }
    }
    const drag = this.ensureLoop('drag');
    if (drag) this.ramp(drag.gain, this.muted ? 0 : dgT, t, 0.12);
    this.ramp(this.subGain.gain, this.muted ? 0 : sub, t, 0.22);

    // 体力低 → 喘息（合成）
    let bg = 0;
    if (playing && p.mode === 'normal' && (p.stamina < 25 || p.exhausted)) {
      bg = 0.075 + 0.05 * (0.5 + 0.5 * Math.sin(t * 3.4));
    }
    this.ramp(this.breathGain.gain, this.muted ? 0 : bg, t, 0.25);

    // 随机滴水（真实录音）
    this.dripT -= dt;
    if (this.dripT <= 0) {
      this.dripT = 1.5 + Math.random() * 2.6;
      this.drip();
    }
  }
}
