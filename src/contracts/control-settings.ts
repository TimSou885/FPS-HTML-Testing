/**
 * S-008 手機單手控制模式契約（ADR-007）。
 *
 * 本檔只有型別、常數與純函式，不依賴 Zod、DOM 或儲存媒體，
 * 讓 UI／platform 在輸入熱路徑上不必載入 Zod。
 * 持久化 JSON 的嚴格驗證由 `src/contracts/schemas` 的 `ControlSettingsSchema` 負責。
 */

/** 操作模式（S-008）。`two-hand` 為既有雙手標準模式，也是預設值。 */
export const CONTROL_MODES = ['two-hand', 'one-hand-right', 'one-hand-left'] as const;

export type ControlMode = (typeof CONTROL_MODES)[number];

export const DEFAULT_CONTROL_MODE: ControlMode = 'two-hand';

/**
 * 操作設定的專用 localStorage 鍵（S-008）。
 * 與存檔鍵 `fps_html_testing.save.v1` 分開：操作偏好屬於裝置設定，不屬於單局進度，
 * 讀檔、存檔或重開新局都不會改變它。
 */
export const CONTROL_SETTINGS_STORAGE_KEY = 'fps_html_testing.controls.v1';

/** 操作設定 JSON 的版本。 */
export const CONTROL_SETTINGS_VERSION = 1 as const;

/** 觸控靈敏度倍率的安全範圍（相對於既有 `DEFAULT_TOUCH_SENSITIVITY`）。 */
export const CONTROL_SENSITIVITY_MIN = 0.5;
export const CONTROL_SENSITIVITY_MAX = 2;
export const DEFAULT_CONTROL_SENSITIVITY = 1;

/** 單手模式的自動開火開關預設值。雙手模式不論此值為何都不啟用自動開火。 */
export const DEFAULT_AUTO_FIRE_ENABLED = true;

/** 已正規化的操作設定：所有欄位都有值。 */
export interface ControlSettings {
  readonly mode: ControlMode;
  /** 觸控靈敏度倍率，範圍 [0.5, 2]，預設 1。 */
  readonly sensitivityMultiplier: number;
  /** 單手模式是否啟用自動開火，預設 true。 */
  readonly autoFireEnabled: boolean;
}

export const DEFAULT_CONTROL_SETTINGS: ControlSettings = Object.freeze({
  mode: DEFAULT_CONTROL_MODE,
  sensitivityMultiplier: DEFAULT_CONTROL_SENSITIVITY,
  autoFireEnabled: DEFAULT_AUTO_FIRE_ENABLED
});

export function isControlMode(value: unknown): value is ControlMode {
  return typeof value === 'string' && (CONTROL_MODES as readonly string[]).includes(value);
}

export function isOneHandMode(mode: ControlMode): boolean {
  return mode === 'one-hand-right' || mode === 'one-hand-left';
}

/** 將靈敏度倍率截斷到安全範圍；非有限數值回傳預設 1。 */
export function clampControlSensitivity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_CONTROL_SENSITIVITY;
  return Math.min(CONTROL_SENSITIVITY_MAX, Math.max(CONTROL_SENSITIVITY_MIN, value));
}

/**
 * 寬鬆解析持久化的操作設定（純函式，不丟例外）。
 * - 接受物件或 JSON 字串；其他輸入回傳預設值。
 * - 各欄位獨立處理：不合法的欄位回到該欄位預設值，不影響其他合法欄位。
 * - 未知欄位忽略（向前相容之後版本新增的欄位）。
 * - `version` 若存在且不是 1，整份回傳預設值。
 * - 靈敏度超出 [0.5, 2] 時截斷到邊界。
 */
export function resolveControlSettings(raw: unknown): ControlSettings {
  let value: unknown = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return { ...DEFAULT_CONTROL_SETTINGS };
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ...DEFAULT_CONTROL_SETTINGS };
  }
  const record = value as Record<string, unknown>;
  if (record.version !== undefined && record.version !== CONTROL_SETTINGS_VERSION) {
    return { ...DEFAULT_CONTROL_SETTINGS };
  }
  return {
    mode: isControlMode(record.mode) ? record.mode : DEFAULT_CONTROL_MODE,
    sensitivityMultiplier:
      record.sensitivityMultiplier === undefined
        ? DEFAULT_CONTROL_SENSITIVITY
        : clampControlSensitivity(record.sensitivityMultiplier),
    autoFireEnabled:
      typeof record.autoFireEnabled === 'boolean' ? record.autoFireEnabled : DEFAULT_AUTO_FIRE_ENABLED
  };
}

/** 序列化為寫入 `CONTROL_SETTINGS_STORAGE_KEY` 的 JSON 字串。 */
export function serializeControlSettings(settings: ControlSettings): string {
  const normalized = resolveControlSettings(settings);
  return JSON.stringify({
    version: CONTROL_SETTINGS_VERSION,
    mode: normalized.mode,
    sensitivityMultiplier: normalized.sensitivityMultiplier,
    autoFireEnabled: normalized.autoFireEnabled
  });
}

/**
 * 準星目標唯讀快照（S-008）。由 Gameplay 從模擬狀態純推導，
 * 不修改狀態、不消耗亂數，UI 只讀。
 */
export interface CrosshairTargetSnapshot {
  /** 準星瞄準容許範圍內有存活敵人，且該敵人沒有被遮擋視線的掩體擋住。 */
  readonly hasUnobstructedEnemy: boolean;
  /** 目標敵人的場上實體 ID；沒有候選敵人時為 null。 */
  readonly enemyInstanceId: string | null;
  /** 目標敵人的種類 ID；沒有候選敵人時為 null。 */
  readonly enemyId: string | null;
  /** 玩家眼睛到目標瞄準點的距離（世界單位，≥ 0）；沒有候選敵人時為 null。 */
  readonly distance: number | null;
  /** 準星範圍內有存活敵人，但玩家到該敵人的視線被 `blocksLineOfSight` 掩體擋住。 */
  readonly blockedByCover: boolean;
  /** 準星射線落在目標敵人的頭部命中區。只供顯示參考，不會改變傷害或瞄準。 */
  readonly inHeadZone: boolean;
}

/** 沒有候選目標時的準星快照。 */
export const EMPTY_CROSSHAIR_TARGET: CrosshairTargetSnapshot = Object.freeze({
  hasUnobstructedEnemy: false,
  enemyInstanceId: null,
  enemyId: null,
  distance: null,
  blockedByCover: false,
  inHeadZone: false
});

/** 自動開火的輸入層參數（S-008）。 */
export interface AutoFireConfig {
  /** 準星持續對準無遮擋敵人之後，才開始開火的延遲（毫秒，debounce）。 */
  readonly acquireDelayMs: number;
  /** 目標短暫滑出準星邊緣（非掩體遮擋）時，維持開火的寬限（毫秒，hysteresis）。 */
  readonly releaseDelayMs: number;
  /** 準星瞄準容許角度（弧度）：準星射線與敵人命中體的角距離 ≤ 此值視為對準。 */
  readonly aimConeRad: number;
}

export const DEFAULT_AUTO_FIRE_CONFIG: AutoFireConfig = Object.freeze({
  acquireDelayMs: 80,
  releaseDelayMs: 100,
  aimConeRad: 0.035
});

export type AutoFireStatus = 'idle' | 'acquiring' | 'firing' | 'releasing';

/** 自動開火狀態機的狀態。由輸入層保存，不進入模擬狀態或存檔。 */
export interface AutoFireState {
  readonly status: AutoFireStatus;
  /** 目前狀態已累積的時間（毫秒）。 */
  readonly elapsedMs: number;
  /** 自動開火目前是否按住扳機（已送 press 而尚未送 release）。 */
  readonly triggerDown: boolean;
}

export const INITIAL_AUTO_FIRE_STATE: AutoFireState = Object.freeze({
  status: 'idle',
  elapsedMs: 0,
  triggerDown: false
});

export interface AutoFireStepInput {
  /** 距離上一次步進的時間（毫秒）。非有限或負值視為 0。 */
  readonly deltaMs: number;
  readonly controlMode: ControlMode;
  readonly autoFireEnabled: boolean;
  readonly phase: 'title' | 'playing' | 'paused' | 'game-over';
  /** `snapshot.crosshairTarget`。未提供或 null 視為沒有目標。 */
  readonly target: CrosshairTargetSnapshot | null | undefined;
  readonly ammoInMag: number;
  readonly reloading: boolean;
  /** 目前武器射擊模式。省略視為 'auto'。 */
  readonly fireMode?: 'semi' | 'auto';
  /** 距離下次可開火的剩餘冷卻（毫秒）。只用於單發武器決定何時再送 press。 */
  readonly fireCooldownMs?: number;
}

export interface AutoFireStepResult {
  readonly state: AutoFireState;
  /** 本步應依序送出的 `player.fire` trigger。 */
  readonly fire: ReadonlyArray<'press' | 'hold' | 'release'>;
}

/**
 * 自動開火狀態機（純函式，ADR-007 §4）。
 * 只產生既有 `player.fire` 的 trigger，不改動射速、後座力、傷害或瞄準。
 */
export function stepAutoFire(
  state: AutoFireState,
  input: AutoFireStepInput,
  config: AutoFireConfig = DEFAULT_AUTO_FIRE_CONFIG
): AutoFireStepResult {
  const delta = Number.isFinite(input.deltaMs) && input.deltaMs > 0 ? input.deltaMs : 0;
  const target = input.target ?? null;
  const hardStop =
    !isOneHandMode(input.controlMode) ||
    !input.autoFireEnabled ||
    input.phase !== 'playing' ||
    input.reloading ||
    !(input.ammoInMag > 0) ||
    target?.blockedByCover === true;

  const releaseIfDown = (): AutoFireStepResult => ({
    state: INITIAL_AUTO_FIRE_STATE,
    fire: state.triggerDown ? ['release'] : []
  });

  if (hardStop) return releaseIfDown();

  const onTarget = target?.hasUnobstructedEnemy === true;
  const semi = input.fireMode === 'semi';
  const cooldownReady = !((input.fireCooldownMs ?? 0) > 0);

  const sustain = (): Array<'press' | 'hold'> => {
    if (semi) return cooldownReady ? ['press'] : [];
    return ['hold'];
  };

  switch (state.status) {
    case 'idle': {
      if (!onTarget) return { state: INITIAL_AUTO_FIRE_STATE, fire: [] };
      if (config.acquireDelayMs <= 0) {
        return { state: { status: 'firing', elapsedMs: 0, triggerDown: true }, fire: ['press'] };
      }
      return { state: { status: 'acquiring', elapsedMs: 0, triggerDown: false }, fire: [] };
    }
    case 'acquiring': {
      if (!onTarget) return { state: INITIAL_AUTO_FIRE_STATE, fire: [] };
      const elapsedMs = state.elapsedMs + delta;
      if (elapsedMs >= config.acquireDelayMs) {
        return { state: { status: 'firing', elapsedMs: 0, triggerDown: true }, fire: ['press'] };
      }
      return { state: { status: 'acquiring', elapsedMs, triggerDown: false }, fire: [] };
    }
    case 'firing': {
      if (!onTarget) {
        if (config.releaseDelayMs <= 0) return releaseIfDown();
        return {
          state: { status: 'releasing', elapsedMs: 0, triggerDown: true },
          fire: sustain()
        };
      }
      return { state: { status: 'firing', elapsedMs: 0, triggerDown: true }, fire: sustain() };
    }
    case 'releasing': {
      if (onTarget) {
        return { state: { status: 'firing', elapsedMs: 0, triggerDown: true }, fire: sustain() };
      }
      const elapsedMs = state.elapsedMs + delta;
      if (elapsedMs >= config.releaseDelayMs) return releaseIfDown();
      return { state: { status: 'releasing', elapsedMs, triggerDown: true }, fire: sustain() };
    }
    default:
      return releaseIfDown();
  }
}

/** S-008 鎖定的雙語純標籤鍵（ADR-007 §6）。換彈與切槍按鈕沿用既有 `hud.reload`、`hud.switch_weapon`。 */
export const S008_LOCALE_KEYS = [
  'settings.controls',
  'settings.controls.mode',
  'settings.controls.two_hand',
  'settings.controls.one_hand_right',
  'settings.controls.one_hand_left',
  'settings.controls.auto_fire',
  'settings.controls.sensitivity',
  'hud.auto_fire'
] as const;

export type S008LocaleKey = (typeof S008_LOCALE_KEYS)[number];

/** 建議文案。Content 可微調用字，但鍵名不可改。 */
export const S008_LOCALE_LABELS: Readonly<Record<S008LocaleKey, Readonly<{ 'zh-TW': string; en: string }>>> =
  Object.freeze({
    'settings.controls': { 'zh-TW': '操作設定', en: 'Controls' },
    'settings.controls.mode': { 'zh-TW': '操作模式', en: 'Control Mode' },
    'settings.controls.two_hand': { 'zh-TW': '雙手標準', en: 'Two-Hand' },
    'settings.controls.one_hand_right': { 'zh-TW': '單手（右手）', en: 'One-Hand (Right)' },
    'settings.controls.one_hand_left': { 'zh-TW': '單手（左手）', en: 'One-Hand (Left)' },
    'settings.controls.auto_fire': { 'zh-TW': '自動開火', en: 'Auto-Fire' },
    'settings.controls.sensitivity': { 'zh-TW': '觸控靈敏度', en: 'Touch Sensitivity' },
    'hud.auto_fire': { 'zh-TW': '自動開火', en: 'Auto-Fire' }
  });
