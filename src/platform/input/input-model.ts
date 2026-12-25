import weaponsConfig from '../../../data/configs/weapons.json';
import type { FireTrigger, GameCommand } from '../../contracts/game';

export type MoveCommand = Extract<GameCommand, { type: 'player.move' }>;
export type LookCommand = Extract<GameCommand, { type: 'player.look' }>;
export type FireCommand = Extract<GameCommand, { type: 'player.fire' }>;
export type ReloadCommand = Extract<GameCommand, { type: 'player.reload' }>;
export type SwitchWeaponCommand = Extract<GameCommand, { type: 'player.switchWeapon' }>;

/** 移動與衝刺輸入來源。每個來源各自保留狀態，互不取消。 */
export type MoveSource = 'keyboard' | 'touch';

/** 開火扳機來源。滑鼠與觸控各自追蹤，避免互相卡住。 */
export type FireSource = 'mouse' | 'touch' | 'auto';

export interface InputOptions {
  /** 滑鼠每 CSS px 的轉向弧度。 */
  mouseSensitivity?: number;
  /** 觸控每 CSS px 的轉向弧度。 */
  touchSensitivity?: number;
  /** 反轉上下望。 */
  invertY?: boolean;
  /** 武器欄位清單（依序對應鍵盤 1/2/... 與切槍循環）。未提供時讀取 weapons.json。 */
  weaponSlots?: readonly string[];
  /** 初始武器 ID。未提供時讀取 weapons.json 的 defaultWeaponId。 */
  initialWeaponId?: string;
}

export const DEFAULT_MOUSE_SENSITIVITY = 0.0022;
export const DEFAULT_TOUCH_SENSITIVITY = 0.0035;

export const DEFAULT_WEAPON_SLOTS: readonly string[] = [...weaponsConfig.weapons]
  .sort((a, b) => (a.slot ?? Number.MAX_SAFE_INTEGER) - (b.slot ?? Number.MAX_SAFE_INTEGER))
  .map((w) => w.id);

export const DEFAULT_WEAPON_ID: string =
  weaponsConfig.defaultWeaponId ?? DEFAULT_WEAPON_SLOTS[0] ?? 'tactical_pistol';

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
 * 純輸入狀態：把各來源的移動向量、衝刺、跳躍、轉向、開火扳機、換彈與切槍合成契約指令。
 * 不依賴 DOM，方便單元測試。
 */
export class InputModel {
  private readonly moves = new Map<MoveSource, { x: number; y: number }>();
  private readonly sprintSources = new Set<MoveSource>();
  private readonly fireHoldSources = new Set<FireSource>();
  private readonly weaponSlots: readonly string[];
  private activeWeaponId: string;
  private pendingYaw = 0;
  private pendingPitch = 0;
  private pendingJump = false;
  private pendingReload = false;
  private pendingWeaponId: string | null = null;
  private pendingFirePress = false;
  private pendingFireRelease = false;
  /** 因停用輸入而中斷的扳機：須在下一次新 press 之前先送出的 release。 */
  private releaseBeforePress = false;
  private lastMove: { x: number; y: number } | null = null;
  private lastSprint = false;
  private enabled = true;
  readonly mouseSensitivity: number;
  readonly touchSensitivity: number;
  readonly invertY: boolean;

  constructor(options: InputOptions = {}) {
    this.mouseSensitivity = options.mouseSensitivity ?? DEFAULT_MOUSE_SENSITIVITY;
    this.touchSensitivity = options.touchSensitivity ?? DEFAULT_TOUCH_SENSITIVITY;
    this.invertY = options.invertY ?? false;
    this.weaponSlots =
      options.weaponSlots && options.weaponSlots.length > 0
        ? [...options.weaponSlots]
        : DEFAULT_WEAPON_SLOTS;
    this.activeWeaponId =
      options.initialWeaponId ?? this.weaponSlots[0] ?? DEFAULT_WEAPON_ID;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * 停用時清空所有輸入；重新啟用後第一次 drain 會補送 player.move (0, 0)。
   * 若停用時扳機仍按住（或已有尚未送出的 release），保留一次 trigger: 'release'，
   * 重新啟用不會清掉它，下一次 drain 會送出 release，避免連發武器卡住。
   */
  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    const hadHeldFire = this.fireHoldSources.size > 0;
    const hadPendingRelease = this.pendingFireRelease || this.releaseBeforePress;
    this.enabled = enabled;
    this.clearAll(false);
    if (!enabled && (hadHeldFire || hadPendingRelease)) {
      this.releaseBeforePress = true;
    } else if (enabled && hadPendingRelease) {
      this.releaseBeforePress = true;
    }
    if (!enabled) {
      this.lastMove = null;
      this.lastSprint = false;
    }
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

  /** 設定某來源的衝刺狀態（持續意圖）。 */
  setSprint(source: MoveSource, active: boolean): void {
    if (!this.enabled && active) return;
    if (active) this.sprintSources.add(source);
    else this.sprintSources.delete(source);
  }

  isSprinting(): boolean {
    return this.sprintSources.size > 0;
  }

  /** 請求跳躍一次（邊緣觸發）。即使原地不動也會送出 player.move。 */
  requestJump(): void {
    if (!this.enabled) return;
    this.pendingJump = true;
  }

  /** 累加指標位移（CSS px，向右、向下為正）。 */
  addLookPixels(dx: number, dy: number, sensitivity: number): void {
    if (!this.enabled) return;
    const s = Number.isFinite(sensitivity) && sensitivity > 0 ? sensitivity : 0;
    // 契約：yaw 正值向左；pitch 正值向上。畫面向右移為向右轉，向下移為向下望。
    this.pendingYaw -= finite(dx) * s;
    this.pendingPitch += (this.invertY ? 1 : -1) * finite(dy) * s;
  }

  /** 按下開火扳機：本幀送 press，之後持續按住送 hold。 */
  pressFire(source: FireSource = 'mouse'): void {
    if (!this.enabled) return;
    this.fireHoldSources.add(source);
    this.pendingFirePress = true;
  }

  /** 放開某來源的開火扳機；當所有來源都放開時排入 release。 */
  releaseFire(source: FireSource = 'mouse'): void {
    if (!this.fireHoldSources.delete(source)) return;
    if (this.fireHoldSources.size === 0) {
      this.pendingFireRelease = true;
    }
  }

  /** 單發開火請求（不持續按住）；實際冷卻與階段判定由核心負責。 */
  requestFire(): void {
    if (!this.enabled) return;
    this.pendingFirePress = true;
  }

  /** 請求手動換彈。 */
  requestReload(): void {
    if (!this.enabled) return;
    this.pendingReload = true;
  }

  /** 指定武器 ID 切槍。 */
  requestSwitchWeapon(weaponId: string): void {
    if (!this.enabled || !weaponId) return;
    this.activeWeaponId = weaponId;
    this.pendingWeaponId = weaponId;
  }

  /** 依 0-based 欄位索引切槍（例如 0 → 鍵盤 1、1 → 鍵盤 2）。 */
  requestSwitchWeaponSlot(slotIndex: number): void {
    if (!this.enabled) return;
    const weaponId = this.weaponSlots[slotIndex];
    if (weaponId) this.requestSwitchWeapon(weaponId);
  }

  /** 循環切換武器（Q 鍵、滑鼠滾輪或手機切槍鈕）。 */
  cycleWeapon(delta: 1 | -1 = 1): void {
    if (!this.enabled || this.weaponSlots.length === 0) return;
    const currentIndex = this.weaponSlots.indexOf(this.activeWeaponId);
    const base = currentIndex >= 0 ? currentIndex : 0;
    const nextIndex =
      (base + delta + this.weaponSlots.length) % this.weaponSlots.length;
    const nextWeaponId = this.weaponSlots[nextIndex];
    if (nextWeaponId) this.requestSwitchWeapon(nextWeaponId);
  }

  /** 由外部同步目前武器 ID（不發送指令）。 */
  setActiveWeapon(weaponId: string): void {
    if (weaponId) this.activeWeaponId = weaponId;
  }

  getActiveWeapon(): string {
    return this.activeWeaponId;
  }

  /**
   * 清空所有來源與暫存指令（例如失焦、切到背景、指標取消）。
   * 若 emitFireRelease 為 true 且原本按住開火，會排入一次 trigger: 'release' 防止連發卡住。
   */
  clearAll(emitFireRelease = false): void {
    this.moves.clear();
    this.sprintSources.clear();
    this.pendingYaw = 0;
    this.pendingPitch = 0;
    this.pendingJump = false;
    this.pendingReload = false;
    this.pendingWeaponId = null;
    this.pendingFirePress = false;
    if (emitFireRelease && this.fireHoldSources.size > 0) {
      this.fireHoldSources.clear();
      this.pendingFireRelease = true;
    } else {
      this.fireHoldSources.clear();
      // 失焦等清空不應丟掉因停用而保留的 release。
      if (!this.releaseBeforePress) this.pendingFireRelease = false;
    }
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
   * - player.move：向量有變、仍在移動、衝刺狀態有變或請求跳躍時送出（原地按跳躍／衝刺亦須送出）。
   * - player.look：有累積轉向時送出，並清空累積。
   * - player.switchWeapon / player.reload：本幀請求時送出。
   * - player.fire：支援 press / hold / release（排在 player.look 之後，確保瞄準先套用）。
   */
  drain(): GameCommand[] {
    const commands: GameCommand[] = [];
    const move = this.currentMove();
    const sprint = this.isSprinting();
    const jump = this.pendingJump;
    const moving = move.x !== 0 || move.y !== 0;
    const moveChanged =
      this.lastMove === null ||
      this.lastMove.x !== move.x ||
      this.lastMove.y !== move.y;
    const sprintChanged = this.lastSprint !== sprint;

    if (moving || moveChanged || sprintChanged || jump) {
      const moveCmd: {
        type: 'player.move';
        x: number;
        y: number;
        sprint?: boolean;
        jump?: boolean;
      } = { type: 'player.move', x: move.x, y: move.y };
      if (sprint || sprintChanged) moveCmd.sprint = sprint;
      if (jump) moveCmd.jump = true;
      commands.push(moveCmd);
      this.lastMove = move;
      this.lastSprint = sprint;
      this.pendingJump = false;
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

    if (this.pendingWeaponId !== null) {
      commands.push({
        type: 'player.switchWeapon',
        weaponId: this.pendingWeaponId
      });
      this.pendingWeaponId = null;
    }

    if (this.pendingReload) {
      commands.push({ type: 'player.reload' });
      this.pendingReload = false;
    }

    const pushFire = (trigger: FireTrigger): void => {
      commands.push({ type: 'player.fire', trigger });
    };

    // 停用期間中斷的扳機：先送 release 結束舊的連發，再處理重新啟用後的新 press。
    if (this.releaseBeforePress) {
      pushFire('release');
      this.releaseBeforePress = false;
    }

    if (this.pendingFirePress) {
      pushFire('press');
      this.pendingFirePress = false;
    } else if (this.fireHoldSources.size > 0) {
      pushFire('hold');
    }

    if (this.pendingFireRelease) {
      pushFire('release');
      this.pendingFireRelease = false;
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

/** S-004 起 Space 改為跳躍；鍵盤不再以 Space 觸發開火。 */
export function isFireKey(code: string): boolean {
  void code;
  return false;
}

export function isJumpKey(code: string): boolean {
  return code === 'Space';
}

export function isSprintKey(code: string): boolean {
  return code === 'ShiftLeft' || code === 'ShiftRight';
}

export function isReloadKey(code: string): boolean {
  return code === 'KeyR';
}

export function isCycleWeaponKey(code: string): boolean {
  return code === 'KeyQ';
}

/** 數字鍵 Digit1..Digit9 → 0-based 武器欄位索引；非武器數字鍵回傳 -1。 */
export function weaponSlotIndexFromKey(code: string): number {
  if (code.length === 6 && code.startsWith('Digit')) {
    const n = Number(code.charAt(5));
    if (n >= 1 && n <= 9) return n - 1;
  }
  return -1;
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
