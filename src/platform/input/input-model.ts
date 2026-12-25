import type { GameCommand } from '../../contracts/game';

export type MoveCommand = Extract<GameCommand, { type: 'player.move' }>;
export type LookCommand = Extract<GameCommand, { type: 'player.look' }>;
export type FireCommand = Extract<GameCommand, { type: 'player.fire' }>;

/** 移動輸入來源。每個來源各自保留狀態，互不取消。 */
export type MoveSource = 'keyboard' | 'touch';

export interface InputOptions {
  /** 滑鼠每 CSS px 的轉向弧度。 */
  mouseSensitivity?: number;
  /** 觸控每 CSS px 的轉向弧度。 */
  touchSensitivity?: number;
  /** 反轉上下望。 */
  invertY?: boolean;
}

export const DEFAULT_MOUSE_SENSITIVITY = 0.0022;
export const DEFAULT_TOUCH_SENSITIVITY = 0.0035;

const MOVE_SOURCES: readonly MoveSource[] = ['keyboard', 'touch'];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function finite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function zero(value: number): number {
  return value === 0 ? 0 : value;
}

/**
 * 純輸入狀態：把各來源的移動向量、轉向位移與開火意圖合成契約指令。
 * 不依賴 DOM，方便單元測試。
 */
export class InputModel {
  private readonly moves = new Map<MoveSource, { x: number; y: number }>();
  private pendingYaw = 0;
  private pendingPitch = 0;
  private pendingFire = false;
  private lastMove: { x: number; y: number } | null = null;
  private enabled = true;
  readonly mouseSensitivity: number;
  readonly touchSensitivity: number;
  readonly invertY: boolean;

  constructor(options: InputOptions = {}) {
    this.mouseSensitivity = options.mouseSensitivity ?? DEFAULT_MOUSE_SENSITIVITY;
    this.touchSensitivity = options.touchSensitivity ?? DEFAULT_TOUCH_SENSITIVITY;
    this.invertY = options.invertY ?? false;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /** 停用時清空所有輸入；重新啟用後第一次 drain 會補送 player.move (0, 0)。 */
  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.clearAll();
    if (!enabled) this.lastMove = null;
  }

  /** 設定某來源的移動向量（x 左右、y 前後）。長度超過 1 時正規化。 */
  setMove(source: MoveSource, x: number, y: number): void {
    if (!this.enabled) return;
    let nx = clamp(finite(x), -1, 1);
    let ny = clamp(finite(y), -1, 1);
    const length = Math.hypot(nx, ny);
    if (length > 1) {
      nx /= length;
      ny /= length;
    }
    if (nx === 0 && ny === 0) this.moves.delete(source);
    else this.moves.set(source, { x: nx, y: ny });
  }

  clearMove(source: MoveSource): void {
    this.moves.delete(source);
  }

  /** 累加指標位移（CSS px，向右、向下為正）。 */
  addLookPixels(dx: number, dy: number, sensitivity: number): void {
    if (!this.enabled) return;
    const s = Number.isFinite(sensitivity) && sensitivity > 0 ? sensitivity : 0;
    // 契約：yaw 正值向左；pitch 正值向上。畫面向右移為向右轉，向下移為向下望。
    this.pendingYaw -= finite(dx) * s;
    this.pendingPitch += (this.invertY ? 1 : -1) * finite(dy) * s;
  }

  /** 排入一次開火請求；實際冷卻與階段判定由核心負責。 */
  requestFire(): void {
    if (!this.enabled) return;
    this.pendingFire = true;
  }

  /** 清空所有來源、累積轉向與待發開火（例如失焦、切到背景、指標取消）。 */
  clearAll(): void {
    this.moves.clear();
    this.pendingYaw = 0;
    this.pendingPitch = 0;
    this.pendingFire = false;
  }

  /** 目前合成的移動向量。 */
  currentMove(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    for (const source of MOVE_SOURCES) {
      const v = this.moves.get(source);
      if (v) {
        x += v.x;
        y += v.y;
      }
    }
    const length = Math.hypot(x, y);
    if (length > 1) {
      x /= length;
      y /= length;
    }
    return { x: zero(x), y: zero(y) };
  }

  /**
   * 取出本幀要送出的指令：
   * - player.move：向量有變，或仍在移動（非零）時送出；停止後補送一次 (0, 0)。
   * - player.look：有累積轉向時送出，並清空累積。
   * - player.fire：本幀有開火請求時送出（排在 player.look 之後，確保瞄準先套用）。
   */
  drain(): GameCommand[] {
    const commands: GameCommand[] = [];
    const move = this.currentMove();
    const moving = move.x !== 0 || move.y !== 0;
    const changed =
      this.lastMove === null ||
      this.lastMove.x !== move.x ||
      this.lastMove.y !== move.y;
    if (moving || changed) {
      commands.push({ type: 'player.move', x: move.x, y: move.y });
      this.lastMove = move;
    }
    if (this.pendingYaw !== 0 || this.pendingPitch !== 0) {
      commands.push({
        type: 'player.look',
        yaw: zero(this.pendingYaw),
        pitch: zero(this.pendingPitch)
      });
      this.pendingYaw = 0;
      this.pendingPitch = 0;
    }
    if (this.pendingFire) {
      commands.push({ type: 'player.fire' });
      this.pendingFire = false;
    }
    return commands;
  }
}

const KEY_VECTORS: Readonly<Record<string, readonly [number, number]>> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0]
};

export function isMoveKey(code: string): boolean {
  return Object.hasOwn(KEY_VECTORS, code);
}

export function isFireKey(code: string): boolean {
  return code === 'Space';
}

/** 鍵盤按鍵集合 → 移動向量。 */
export class KeyboardMove {
  private readonly pressed = new Set<string>();

  /** 回傳 true 表示此鍵屬於移動鍵。 */
  press(code: string): boolean {
    if (!isMoveKey(code)) return false;
    this.pressed.add(code);
    return true;
  }

  release(code: string): boolean {
    if (!isMoveKey(code)) return false;
    this.pressed.delete(code);
    return true;
  }

  clear(): void {
    this.pressed.clear();
  }

  vector(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    for (const code of this.pressed) {
      const v = KEY_VECTORS[code];
      if (v) {
        x += v[0];
        y += v[1];
      }
    }
    const length = Math.hypot(x, y);
    if (length > 1) {
      x /= length;
      y /= length;
    }
    return { x: zero(x), y: zero(y) };
  }
}

export interface TouchSample {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
}

export interface TouchTrackerOptions {
  /** 畫面寬度中，左側作為移動搖桿區的比例。 */
  moveZoneRatio?: number;
  /** 搖桿半徑（CSS px）。 */
  stickRadius?: number;
  /** 搖桿死區比例 0..1。 */
  deadzone?: number;
}

export interface TouchTrackerResult {
  moveChanged: boolean;
  move: { x: number; y: number };
  lookDx: number;
  lookDy: number;
  /** 搖桿視覺：底座中心與目前位移；無搖桿時為 null。 */
  stick: { originX: number; originY: number; dx: number; dy: number } | null;
}

/**
 * 多點觸控分配：第一根落在左側區域的手指控制移動搖桿，
 * 其餘手指拖曳控制轉向。以 pointerId 區分，放開一根不影響另一根。
 */
export class TouchTracker {
  private movePointer: {
    id: number;
    originX: number;
    originY: number;
    dx: number;
    dy: number;
  } | null = null;
  private readonly lookPointers = new Map<number, { x: number; y: number }>();
  readonly moveZoneRatio: number;
  readonly stickRadius: number;
  readonly deadzone: number;

  constructor(options: TouchTrackerOptions = {}) {
    this.moveZoneRatio = options.moveZoneRatio ?? 0.5;
    this.stickRadius = options.stickRadius ?? 56;
    this.deadzone = options.deadzone ?? 0.12;
  }

  start(sample: TouchSample, surfaceWidth: number): TouchTrackerResult {
    const inMoveZone = sample.x <= surfaceWidth * this.moveZoneRatio;
    if (this.movePointer === null && inMoveZone) {
      this.movePointer = {
        id: sample.pointerId,
        originX: sample.x,
        originY: sample.y,
        dx: 0,
        dy: 0
      };
      return this.result(true, 0, 0);
    }
    this.lookPointers.set(sample.pointerId, { x: sample.x, y: sample.y });
    return this.result(false, 0, 0);
  }

  move(sample: TouchSample): TouchTrackerResult {
    if (this.movePointer?.id === sample.pointerId) {
      this.movePointer.dx = sample.x - this.movePointer.originX;
      this.movePointer.dy = sample.y - this.movePointer.originY;
      return this.result(true, 0, 0);
    }
    const last = this.lookPointers.get(sample.pointerId);
    if (!last) return this.result(false, 0, 0);
    const dx = sample.x - last.x;
    const dy = sample.y - last.y;
    last.x = sample.x;
    last.y = sample.y;
    return this.result(false, dx, dy);
  }

  end(pointerId: number): TouchTrackerResult {
    if (this.movePointer?.id === pointerId) {
      this.movePointer = null;
      return this.result(true, 0, 0);
    }
    this.lookPointers.delete(pointerId);
    return this.result(false, 0, 0);
  }

  clear(): TouchTrackerResult {
    const had = this.movePointer !== null;
    this.movePointer = null;
    this.lookPointers.clear();
    return this.result(had, 0, 0);
  }

  private stickVector(): { x: number; y: number } {
    if (!this.movePointer) return { x: 0, y: 0 };
    let x = this.movePointer.dx / this.stickRadius;
    let y = -this.movePointer.dy / this.stickRadius;
    const length = Math.hypot(x, y);
    if (length <= this.deadzone) return { x: 0, y: 0 };
    if (length > 1) {
      x /= length;
      y /= length;
    }
    return { x: zero(x), y: zero(y) };
  }

  private result(moveChanged: boolean, lookDx: number, lookDy: number): TouchTrackerResult {
    const stick = this.movePointer
      ? {
          originX: this.movePointer.originX,
          originY: this.movePointer.originY,
          dx: this.movePointer.dx,
          dy: this.movePointer.dy
        }
      : null;
    return { moveChanged, move: this.stickVector(), lookDx, lookDy, stick };
  }
}
