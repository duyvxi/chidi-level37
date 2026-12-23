/**
 * 自定义按键布局编辑层（v1.6）
 * 在半透明层上渲染控件代理框：拖动改位置，选中后用「－/＋」缩放 0.6×–1.8×。
 * 改动实时应用到真实控件，并持久化到 localStorage。
 */
import {
  CONTROLS,
  SCALE_MAX,
  SCALE_MIN,
  applyControlToDom,
  applyLayout,
  clampScale,
  controlBox,
  localSize,
  resetControl,
  resolveControl,
  saveLayout,
  setControlPos,
  toLocalPoint,
  type ControlId,
  type LayoutConfig,
} from './layout';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
};

export class LayoutEditor {
  private overlay = $('layoutOverlay');
  private stage = $('layoutStage');
  private selLabel = $('layoutSel');
  private scaleVal = $('layoutScaleVal');
  private btnGrow = $<HTMLButtonElement>('layoutGrow');
  private btnShrink = $<HTMLButtonElement>('layoutShrink');
  private btnResetOne = $<HTMLButtonElement>('layoutResetOne');
  private btnDone = $<HTMLButtonElement>('layoutDone');

  private cfg!: LayoutConfig;
  private selected: ControlId = 'joystick';
  private proxies = new Map<ControlId, HTMLElement>();
  private dragging: { id: ControlId; pointerId: number; startX: number; startY: number; origX: number; origY: number } | null = null;

  constructor(private onChange: (cfg: LayoutConfig) => void) {
    this.build();
    this.bind();
  }

  open(cfg: LayoutConfig): void {
    this.cfg = cfg;
    this.selected = 'joystick';
    this.overlay.classList.remove('hidden');
    this.refresh();
  }

  close(): void {
    this.overlay.classList.add('hidden');
    this.dragging = null;
  }

  isOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  /** 屏幕尺寸变化后重排代理框（由 main.ts resize 调用） */
  refreshIfOpen(): void {
    if (this.isOpen()) this.refresh();
  }

  private build(): void {
    this.stage.innerHTML = '';
    this.proxies.clear();
    // 视角区放最底层，按钮在上层
    const order: ControlId[] = ['look', 'joystick', 'pause', 'light', 'decoy', 'gate', 'jump'];
    for (const id of order) {
      const meta = CONTROLS.find((c) => c.id === id)!;
      const el = document.createElement('div');
      el.className = `layout-proxy${meta.box ? '' : ' round-proxy'}`;
      el.dataset.ctrl = id;
      el.innerHTML = `<span>${meta.label}</span><span class="lp-size"></span>`;
      el.style.zIndex = id === 'look' ? '1' : id === 'joystick' ? '2' : '5';
      this.stage.appendChild(el);
      this.proxies.set(id, el);
    }
  }

  private refresh(): void {
    const { w: W, h: H } = localSize();
    for (const meta of CONTROLS) {
      const el = this.proxies.get(meta.id);
      if (!el) continue;
      const box = controlBox(this.cfg, meta.id);
      let { cx, cy, w, h } = box;
      if (meta.id === 'joystick') {
        w = h = 150 * box.scale;
      }
      // 限制在屏幕内（视觉上）
      cx = Math.max(w / 2, Math.min(W - w / 2, cx));
      cy = Math.max(h / 2, Math.min(H - h / 2, cy));
      el.style.left = `${cx.toFixed(1)}px`;
      el.style.top = `${cy.toFixed(1)}px`;
      el.style.width = `${Math.max(44, w).toFixed(1)}px`;
      el.style.height = `${Math.max(44, h).toFixed(1)}px`;
      el.classList.toggle('selected', meta.id === this.selected);
      const sizeEl = el.querySelector('.lp-size') as HTMLElement;
      if (sizeEl) sizeEl.textContent = `${Math.round(box.scale * 100)}%`;
    }
    const cur = CONTROLS.find((c) => c.id === this.selected);
    this.selLabel.textContent = cur?.label ?? '';
    this.scaleVal.textContent = `${Math.round(resolveControl(this.cfg, this.selected).scale * 100)}%`;
  }

  private select(id: ControlId): void {
    this.selected = id;
    this.refresh();
  }

  private bind(): void {
    for (const [id, el] of this.proxies) {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.select(id);
        const p = toLocalPoint(e.clientX, e.clientY);
        const cur = resolveControl(this.cfg, id);
        this.dragging = {
          id,
          pointerId: e.pointerId,
          startX: p.x,
          startY: p.y,
          origX: cur.x,
          origY: cur.y,
        };
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* noop */
        }
      });
      el.addEventListener('pointermove', (e) => {
        const d = this.dragging;
        if (!d || d.pointerId !== e.pointerId || d.id !== id) return;
        e.preventDefault();
        const p = toLocalPoint(e.clientX, e.clientY);
        const { w: W, h: H } = localSize();
        const nx = d.origX + (p.x - d.startX) / Math.max(1, W);
        const ny = d.origY + (p.y - d.startY) / Math.max(1, H);
        this.update(setControlPos(this.cfg, id, nx, ny));
      });
      const end = (e: PointerEvent) => {
        if (this.dragging?.pointerId === e.pointerId) this.dragging = null;
      };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('lostpointercapture', end);
    }

    this.btnGrow.addEventListener('click', () => this.scaleBy(0.1));
    this.btnShrink.addEventListener('click', () => this.scaleBy(-0.1));
    this.btnResetOne.addEventListener('click', () => {
      const next = resetControl(this.cfg, this.selected);
      if (this.selected === 'joystick') {
        // 重置摇杆位置时同时恢复尺寸
        next.controls = { ...next.controls };
      }
      this.update(next);
    });
    this.btnDone.addEventListener('click', () => {
      saveLayout(this.cfg);
      this.onChange(this.cfg);
      this.close();
    });
    // 阻止点击穿透到舞台
    this.stage.addEventListener('pointerdown', (e) => {
      if (e.target === this.stage) e.preventDefault();
    });
    this.overlay.addEventListener('pointerdown', (e) => {
      if (e.target === this.overlay) e.preventDefault();
    });
    window.addEventListener('resize', () => {
      if (this.isOpen()) this.refresh();
    });
  }

  private scaleBy(delta: number): void {
    const cur = resolveControl(this.cfg, this.selected);
    const s = clampScale(Math.max(SCALE_MIN, Math.min(SCALE_MAX, cur.scale + delta)));
    this.update(setControlPos(this.cfg, this.selected, cur.x, cur.y, s));
  }

  private update(next: LayoutConfig): void {
    this.cfg = next;
    const id = this.selected;
    applyControlToDom(this.cfg, id);
    this.refresh();
    saveLayout(this.cfg);
    this.onChange(this.cfg);
  }
}

/** 恢复全部默认布局并应用 */
export function resetLayoutAll(applyCfg: (cfg: LayoutConfig) => void): void {
  const cfg: LayoutConfig = { controls: {}, joyOpacity: 1 };
  applyLayout(cfg);
  saveLayout(cfg);
  applyCfg(cfg);
}
