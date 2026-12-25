import type { ControlMode } from '../../contracts/control-settings';

/** 單拇指追蹤結果：move 為相對原點的搖桿向量；lookDx/lookDy 為本次增量（CSS px）。 */
export interface OneHandResult {
  readonly moveChanged: boolean;
  readonly move: { x: number; y: number };
  readonly lookDx: number;
  readonly lookDy: number;
  readonly stick: { originX: number; originY: number; dx: number; dy: number } | null;
}

export interface OneHandOptions {
  stickRadius?: number;
  deadzone?: number;
}

const EMPTY: OneHandResult = {
  moveChanged: false,
  move: { x: 0, y: 0 },
  lookDx: 0,
  lookDy: 0,
  stick: null
};

function zero(v: number): number {
  return v === 0 ? 0 : v;
}

/**
 * S-008 單手模式單拇指滑動（ADR-007 §3，純邏輯，不依賴 DOM）。
 * - 只追蹤第一根落在主區域的指標；結束前其他指標忽略。
 * - 按下只記錄原點。
 * - 相對原點位移 ≤ deadzone × stickRadius 時移動為 0 且不轉向。
 * - 超出死區後：x = 水平位移／半徑，y = −垂直位移／半徑，長度截斷至 1；增量映射為轉向。
 * - 左右手模式映射相同，不反轉軸。
 */
export class OneHandTracker {
  readonly stickRadius: number;
  readonly deadzone: number;
  private pointer: { id: number; originX: number; originY: number; x: number; y: number } | null = null;
  private engaged = false;

  constructor(options: OneHandOptions = {}) {
    this.stickRadius = options.stickRadius ?? 56;
    this.deadzone = options.deadzone ?? 0.12;
  }

  get activePointerId(): number | null {
    return this.pointer?.id ?? null;
  }

  start(sample: { pointerId: number; x: number; y: number }): OneHandResult {
    if (this.pointer) return EMPTY;
    this.pointer = {
      id: sample.pointerId,
      originX: sample.x,
      originY: sample.y,
      x: sample.x,
      y: sample.y
    };
    this.engaged = false;
    return { ...EMPTY, stick: this.stick() };
  }

  move(sample: { pointerId: number; x: number; y: number }): OneHandResult {
    const p = this.pointer;
    if (!p || p.id !== sample.pointerId) return EMPTY;
    const dx = sample.x - p.x;
    const dy = sample.y - p.y;
    p.x = sample.x;
    p.y = sample.y;
    const wasEngaged = this.engaged;
    const outside = this.outsideDeadzone();
    if (outside) this.engaged = true;
    // 仍在死區內：不移動、不轉向。回到死區內：移動歸零、不轉向。
    const look = outside || (wasEngaged && outside);
    return {
      moveChanged: outside || wasEngaged,
      move: this.vector(),
      lookDx: look ? dx : 0,
      lookDy: look ? dy : 0,
      stick: this.stick()
    };
  }

  end(pointerId: number): OneHandResult {
    if (!this.pointer || this.pointer.id !== pointerId) return EMPTY;
    const had = this.engaged;
    this.pointer = null;
    this.engaged = false;
    return { ...EMPTY, moveChanged: had, stick: null };
  }

  clear(): OneHandResult {
    const had = this.pointer !== null;
    this.pointer = null;
    this.engaged = false;
    return { ...EMPTY, moveChanged: had };
  }

  private outsideDeadzone(): boolean {
    const p = this.pointer;
    if (!p) return false;
    const dist = Math.hypot(p.x - p.originX, p.y - p.originY);
    return dist / this.stickRadius > this.deadzone;
  }

  private vector(): { x: number; y: number } {
    const p = this.pointer;
    if (!p || !this.outsideDeadzone()) return { x: 0, y: 0 };
    let x = (p.x - p.originX) / this.stickRadius;
    let y = -(p.y - p.originY) / this.stickRadius;
    const length = Math.hypot(x, y);
    if (length > 1) {
      x /= length;
      y /= length;
    }
    return { x: zero(x), y: zero(y) };
  }

  private stick(): OneHandResult['stick'] {
    const p = this.pointer;
    if (!p) return null;
    return { originX: p.originX, originY: p.originY, dx: p.x - p.originX, dy: p.y - p.originY };
  }
}

export type QuickButtonSide = 'right' | 'left';

/** 側邊快捷鍵所在側：右手模式在右，左手模式鏡像到左。 */
export function quickButtonSide(mode: ControlMode): QuickButtonSide {
  return mode === 'one-hand-left' ? 'left' : 'right';
}
