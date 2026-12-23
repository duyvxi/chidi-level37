/**
 * 输入：触屏（左半屏浮动摇杆 / 右半屏滑动视角 / 跳跃·诱饵·按住开门按钮）+ 键鼠（WASD / Shift / Space / G / E / 鼠标视角）
 * 触屏与键鼠共用同一份 InputState 输出；相机 yaw/pitch 也在这里维护。
 */
import { emptyInput, type InputState } from './sim/config';

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export class InputController {
  yaw = -Math.PI / 2; // 初始面向 +X（主路线方向）
  pitch = 0;
  sens = 1;

  private keys = new Set<string>();
  private jumpQueued = false;
  private throwQueued = false;
  private gateHeld = false;
  private meleeQueued = false;

  private joyId: number | null = null;
  private joyOX = 0;
  private joyOY = 0;
  private joyX = 0;
  private joyY = 0;
  private joyMag = 0;

  private lookId: number | null = null;
  private lookX = 0;
  private lookY = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private lookZone: HTMLElement,
    private joyZone: HTMLElement,
    private joyBase: HTMLElement,
    private joyKnob: HTMLElement,
    private btnJump: HTMLButtonElement,
    private btnDecoy: HTMLButtonElement,
    private btnGate: HTMLButtonElement,
    private onRequestLock: () => void,
    private onPauseKey: () => void,
  ) {
    this.bindKeyboard();
    this.bindJoystick();
    this.bindLook();
    this.bindButtons();
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) e.preventDefault();
      if (e.repeat) return;
      if (code === 'Space') this.jumpQueued = true;
      if (code === 'KeyG') this.throwQueued = true;
      if (code === 'KeyE') this.meleeQueued = true;
      if (code === 'KeyP' || code === 'Escape') this.onPauseKey();
      this.keys.add(code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.gateHeld = false;
      this.resetJoystick();
    });
  }

  /**
   * 指针视口坐标 → 应用本地坐标。
   * 手机竖屏（html.rot90）时 #app 顺时针旋转 90° 且「本地宽=视口高、本地高=视口宽」：
   * 正变换 X = Wv − y_l、Y = x_l，故逆变换 x_l = clientY、y_l = 视口宽 − clientX。
   */
  private toLocal(clientX: number, clientY: number): { x: number; y: number } {
    if (!document.documentElement.classList.contains('rot90')) return { x: clientX, y: clientY };
    return { x: clientY, y: window.innerWidth - clientX };
  }

  private resetJoystick(): void {
    this.joyId = null;
    this.joyX = this.joyY = this.joyMag = 0;
    this.joyBase.classList.remove('active');
    this.joyKnob.style.transform = 'translate(-50%, -50%)';
  }

  private bindJoystick(): void {
    const zone = this.joyZone;
    zone.addEventListener('pointerdown', (e) => {
      if (this.joyId !== null) return;
      e.preventDefault();
      this.joyId = e.pointerId;
      try {
        zone.setPointerCapture(e.pointerId);
      } catch {
        /* noop */
      }
      const down = this.toLocal(e.clientX, e.clientY);
      this.joyOX = down.x;
      this.joyOY = down.y;
      this.joyX = this.joyY = this.joyMag = 0;
      this.joyBase.style.left = `${down.x}px`;
      this.joyBase.style.top = `${down.y}px`;
      this.joyBase.classList.add('active');
      this.joyKnob.style.transform = 'translate(-50%, -50%)';
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joyId) return;
      e.preventDefault();
      const cur = this.toLocal(e.clientX, e.clientY);
      const dx = cur.x - this.joyOX;
      const dy = cur.y - this.joyOY;
      const len = Math.hypot(dx, dy);
      // v1.6：半径随自定义摇杆尺寸（#joyBase 宽度）自适应
      const R = Math.max(22, (this.joyBase.offsetWidth || 116) / 2);
      const MAXK = 1.45 * R; // v1.4：摇杆球可拖出轮盘（拖出 >1.4× 半径 = 疾跑）
      const k = len > MAXK ? MAXK / len : 1;
      const kx = dx * k;
      const ky = dy * k;
      this.joyKnob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;
      this.joyX = kx / R;
      this.joyY = ky / R;
      this.joyMag = Math.min(MAXK / R, len / R);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.joyId) return;
      this.resetJoystick();
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
    zone.addEventListener('lostpointercapture', end);
  }

  private bindLook(): void {
    const lz = this.lookZone;
    lz.addEventListener('contextmenu', (e) => e.preventDefault());
    lz.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') {
        this.onRequestLock();
        return;
      }
      if (this.lookId !== null) return;
      e.preventDefault();
      this.lookId = e.pointerId;
      const down = this.toLocal(e.clientX, e.clientY);
      this.lookX = down.x;
      this.lookY = down.y;
      try {
        lz.setPointerCapture(e.pointerId);
      } catch {
        /* noop */
      }
    });
    lz.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookId) return;
      e.preventDefault();
      const cur = this.toLocal(e.clientX, e.clientY);
      const dx = cur.x - this.lookX;
      const dy = cur.y - this.lookY;
      this.lookX = cur.x;
      this.lookY = cur.y;
      this.yaw -= dx * 0.0042 * this.sens;
      this.pitch = clamp(this.pitch - dy * 0.0032 * this.sens, -1.05, 1.05);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.lookId) this.lookId = null;
    };
    lz.addEventListener('pointerup', end);
    lz.addEventListener('pointercancel', end);
    lz.addEventListener('lostpointercapture', end);
    // 桌面指针锁定的鼠标视角
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.canvas) return;
      this.yaw -= e.movementX * 0.0022 * this.sens;
      this.pitch = clamp(this.pitch - e.movementY * 0.0022 * this.sens, -1.05, 1.05);
    });
  }

  private bindButtons(): void {
    const pressFx = (btn: HTMLButtonElement, onDown: () => void, onUp?: () => void) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        btn.classList.add('pressed');
        try {
          btn.setPointerCapture(e.pointerId);
        } catch {
          /* noop */
        }
        onDown();
      });
      const up = (e: PointerEvent) => {
        e.preventDefault();
        btn.classList.remove('pressed');
        onUp?.();
      };
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('lostpointercapture', up);
    };
    pressFx(this.btnJump, () => {
      this.jumpQueued = true;
    });
    pressFx(this.btnDecoy, () => {
      this.throwQueued = true;
    });
    pressFx(
      this.btnGate,
      () => {
        this.gateHeld = true;
        this.meleeQueued = true;
      },
      () => {
        this.gateHeld = false;
      },
    );
  }

  resetForRound(): void {
    this.keys.clear();
    this.jumpQueued = this.throwQueued = this.meleeQueued = false;
    this.gateHeld = false;
    this.resetJoystick();
    this.lookId = null;
    this.yaw = -Math.PI / 2;
    this.pitch = 0;
  }

  /** 被扑抓回检查点后镜头复位 */
  resetLook(): void {
    this.yaw = -Math.PI / 2;
    this.pitch = 0;
  }

  /** 生成一帧输入（边沿请求在此消费） */
  buildInput(): InputState {
    const inp = emptyInput();
    const k = this.keys;
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    let f = 0;
    let s = 0;
    let mag = 0;
    let wantRun = false;
    let wantQuiet = false;
    if (this.joyMag > 0.05) {
      f = -this.joyY;
      s = this.joyX;
      mag = this.joyMag;
      // v1.4 移动端三档：摇杆在轮盘内（<0.95×）= 静步 2.2；盘沿/盘外至 1.4× = 步行 3.5；拖出 >1.4× = 疾跑 7.5
      if (mag > 1.4) wantRun = true;
      else if (mag < 0.95) wantQuiet = true;
    } else {
      if (k.has('KeyW') || k.has('ArrowUp')) f += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) f -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) s += 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) s -= 1;
      mag = Math.hypot(f, s);
      wantRun = k.has('ShiftLeft') || k.has('ShiftRight'); // PC 默认 WASD = 步行 3.5；Shift = 疾跑
      wantQuiet = k.has('KeyC'); // PC 按住 C = 静步 2.2
    }
    let dx = fwdX * f + rightX * s;
    let dz = fwdZ * f + rightZ * s;
    const dl = Math.hypot(dx, dz);
    if (dl > 1e-4) {
      dx /= dl;
      dz /= dl;
    } else {
      dx = dz = 0;
    }
    inp.dirX = dx;
    inp.dirZ = dz;
    inp.wantRun = wantRun;
    inp.wantQuiet = wantQuiet;
    inp.jumpRequested = this.jumpQueued;
    inp.throwRequested = this.throwQueued;
    inp.throwDirX = fwdX;
    inp.throwDirZ = fwdZ;
    inp.interactHeld = k.has('KeyE') || this.gateHeld;
    inp.pounceRequested = this.jumpQueued;
    inp.meleeRequested = this.meleeQueued;
    inp.sonarRequested = this.throwQueued;
    inp.aimYaw = this.yaw;
    this.jumpQueued = false;
    this.throwQueued = false;
    this.meleeQueued = false;
    return inp;
  }

  /** 外部（联机/怪物技能按钮）注入边沿输入 */
  queuePounce(): void {
    this.jumpQueued = true;
  }
  queueSonar(): void {
    this.throwQueued = true;
  }
  queueMelee(): void {
    this.meleeQueued = true;
  }

  requestLock(): void {
    try {
      const p = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      /* 某些浏览器无 Pointer Lock；键鼠仍可用 */
    }
  }

  isLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }
}
