import type {
  ArenaConfig,
  BossPhaseVisual,
  CoverKind,
  EnemyArchetype,
  EnemyAttackState,
  EnemyVisual,
  PickupsConfig,
  PickupKind,
  PickupSource,
  PickupVisual,
  SaveRunState,
  WavePhase,
  WavesConfig
} from './schemas';

export type {
  ArenaConfig,
  BossPhaseVisual,
  CoverKind,
  EnemyArchetype,
  EnemyAttackState,
  EnemyVisual,
  PickupKind,
  PickupSource,
  PickupVisual,
  PickupsConfig,
  WavePhase,
  WavesConfig
} from './schemas';

export type {
  AutoFireConfig,
  AutoFireState,
  AutoFireStatus,
  AutoFireStepInput,
  AutoFireStepResult,
  ControlMode,
  ControlSettings,
  CrosshairTargetSnapshot,
  S008LocaleKey
} from './control-settings';
export {
  CONTROL_MODES,
  CONTROL_SETTINGS_STORAGE_KEY,
  CONTROL_SETTINGS_VERSION,
  CONTROL_SENSITIVITY_MAX,
  CONTROL_SENSITIVITY_MIN,
  DEFAULT_AUTO_FIRE_CONFIG,
  DEFAULT_AUTO_FIRE_ENABLED,
  DEFAULT_CONTROL_MODE,
  DEFAULT_CONTROL_SENSITIVITY,
  DEFAULT_CONTROL_SETTINGS,
  EMPTY_CROSSHAIR_TARGET,
  INITIAL_AUTO_FIRE_STATE,
  S008_LOCALE_KEYS,
  S008_LOCALE_LABELS,
  clampControlSensitivity,
  isControlMode,
  isOneHandMode,
  resolveControlSettings,
  serializeControlSettings,
  stepAutoFire
} from './control-settings';
import type { CrosshairTargetSnapshot } from './control-settings';

export type GameCommand =
  | { type: 'game.start'; seed: number }
  | { type: 'game.pause' }
  | { type: 'game.resume' }
  /**
   * 從 `paused` 或 `game-over` 階段重新開始全新一局（S-003）。
   * - `seed` 可選；未提供時沿用目前 session 的 seed，若提供則須為有限整數，否則回傳 `REJECTED`。
   * - 僅在 `paused` 或 `game-over` 階段生效，其他階段回傳 `INVALID_STATE`。
   */
  | { type: 'game.restart'; seed?: number }
  /**
   * 載入已驗證的單局存檔狀態並進入 `playing` 階段（S-003）。
   * - 核心會重設移動意圖與步長累積，並依 `state` 還原 `tick`、`seed`、玩家狀態、開火冷卻與存活敵人。
   * - 若 `state` 內有未知的 `enemyId`，回傳 `NOT_FOUND`；若數值不合法，回傳 `REJECTED` 且不破壞既有狀態。
   */
  | { type: 'game.load'; state: SaveRunState }
  /**
   * 移動意圖，相對玩家朝向，不是世界座標（S-001，真 3D 第一人稱）。
   * - `x`：左右平移，-1 至 1；正值向右，負值向左。
   * - `y`：前後，-1 至 1；正值向前，負值向後。
   * - 超出範圍的值由核心截斷至 [-1, 1]；非有限數值（NaN、Infinity）以 `REJECTED` 拒絕。
   * - 只在 `playing` 階段生效，其他階段回傳 `INVALID_STATE`。
   */
  /**
   * S-004 相容式新增（可選）：
   * - `sprint`：衝刺意圖（持續狀態）。`true` 表示要求衝刺，`false` 表示停止衝刺；
   *   省略時維持上一次的衝刺意圖（既有只帶 `x`/`y` 的指令不會意外取消衝刺）。
   * - `jump`：跳躍請求（邊緣觸發）。`true` 表示本指令請求跳一次；省略或 `false` 表示不請求。
   *   只有在 `grounded` 時才會起跳，其餘情況核心忽略。
   * - 非布林值以 `REJECTED` 拒絕。
   */
  | { type: 'player.move'; x: number; y: number; sprint?: boolean; jump?: boolean }
  /**
   * 視角轉向增量，單位弧度（S-001）。
   * - `yaw`：水平轉向增量；正值向左轉（逆時針），負值向右轉。
   * - `pitch`：上下望增量；正值向上，負值向下。
   * - 非有限數值以 `REJECTED` 拒絕。只在 `playing` 階段生效，其他階段回傳 `INVALID_STATE`。
   */
  | { type: 'player.look'; yaw: number; pitch: number }
  /**
   * 第一人稱開槍（S-002）。
   * - 由核心依玩家目前位置、`facing` 與 `pitch` 判定命中，不接收外部座標。
   * - 只在 `playing` 階段生效，其他階段回傳 `INVALID_STATE`。
   * - 開火冷卻中回傳 `REJECTED`。合法開火（無論是否命中）回傳 `{ ok: true }`。
   */
  /**
   * S-004 相容式新增（可選）：
   * - `trigger`：`'press'`（預設，等同省略）表示按下扳機一次；`'hold'` 表示扳機持續按住；
   *   `'release'` 表示放開扳機。
   * - 單發（`semi`）武器只在 `'press'` 時射擊；連發（`auto`）武器在 `'press'` 射擊第一發，
   *   並在收到 `'hold'` 期間依射速持續射擊，直到 `'release'`、換彈、切槍或離開 `playing`。
   * - 既有不帶 `trigger` 的 `player.fire` 行為不變。未知的 `trigger` 值以 `REJECTED` 拒絕。
   */
  | { type: 'player.fire'; trigger?: FireTrigger }
  /**
   * 切換武器（S-004）。
   * - `weaponId`：目標武器 ID，對應 `data/configs/weapons.json` 的 `weapons[].id`。
   * - 未知 `weaponId` 回傳 `NOT_FOUND`；已是目前武器時回傳 `{ ok: true }` 且不改變狀態。
   * - 只在 `playing` 階段生效，其他階段回傳 `INVALID_STATE`。換彈中切槍會取消換彈。
   */
  | { type: 'player.switchWeapon'; weaponId: string }
  /**
   * 手動換彈（S-004），無參數。
   * - 彈匣已滿、備彈為 0 或已在換彈中時回傳 `REJECTED`。
   * - 只在 `playing` 階段生效，其他階段回傳 `INVALID_STATE`。
   */
  | { type: 'player.reload' }
  | { type: 'inventory.use'; itemId: string };

export type CommandResult =
  | { ok: true }
  | {
      ok: false;
      code: 'INVALID_STATE' | 'NOT_FOUND' | 'INSUFFICIENT' | 'REJECTED';
    };

export type GameOutcome = 'won' | 'lost';

/** 武器射擊模式（S-004）：單發或連發。 */
export type WeaponFireMode = 'semi' | 'auto';

/** 扳機狀態（S-004），用於 `player.fire`。 */
export type FireTrigger = 'press' | 'hold' | 'release';

/** 命中部位（S-004）。 */
export type HitZone = 'body' | 'head';

/** 準星命中標記種類（S-004）。 */
export type HitmarkerKind = 'hit' | 'headshot' | 'kill';

/** 單一武器欄位的彈藥摘要（S-004），供 HUD 顯示武器欄。 */
export interface WeaponSlotSnapshot {
  readonly weaponId: string;
  /** 武器欄位編號（1 起算，對應鍵盤 1/2）。 */
  readonly slot: number;
  readonly ammoInMag: number;
  readonly magazineSize: number;
  readonly reserveAmmo: number;
}

/** 目前武器狀態（S-004），HUD 與 3D 表現層只讀此結構，不接觸核心內部。 */
export interface PlayerWeaponSnapshot {
  readonly weaponId: string;
  readonly fireMode: WeaponFireMode;
  readonly ammoInMag: number;
  readonly magazineSize: number;
  readonly reserveAmmo: number;
  readonly reloading: boolean;
  /** 換彈進度，範圍 [0, 1]；未換彈時為 0。 */
  readonly reloadProgress: number;
  /** 目前準星擴散（弧度，≥ 0）。 */
  readonly spread: number;
  /** 目前後座力造成的視角上抬偏移（弧度）。 */
  readonly recoilPitch: number;
  /** 目前後座力造成的視角水平偏移（弧度）。 */
  readonly recoilYaw: number;
  /** 全部武器欄位摘要（依 `slot` 排序）。 */
  readonly loadout: ReadonlyArray<WeaponSlotSnapshot>;
}

/** 準星命中標記（S-004）。 */
export interface HitmarkerSnapshot {
  readonly kind: HitmarkerKind;
  /** 標記剩餘顯示時間（毫秒，≥ 0）。 */
  readonly remainingMs: number;
  /** 每次新命中遞增的序號，表現層可用來重新觸發動畫。 */
  readonly seq: number;
}

export interface EnemySnapshot {
  /** 場上敵人實體唯一識別碼。 */
  readonly instanceId: string;
  /** 對應 `data/configs/enemies.json` 的敵人種類 ID。 */
  readonly enemyId: string;
  /** 水平面上的位置（核心座標）。 */
  readonly x: number;
  /** 水平面上的位置（核心座標）。 */
  readonly y: number;
  /** 高度（核心座標 z，渲染層自行對應 Three.js Y 軸向上）。 */
  readonly z: number;
  /** 受擊與接觸半徑（世界單位，大於 0）。 */
  readonly radius: number;
  readonly hp: number;
  readonly maxHp: number;
  /** 可選：頭部命中區中心相對敵人底部的高度（核心 z 軸，世界單位，S-004）。 */
  readonly headHeight?: number;
  /** 可選：最近一次命中的部位（S-004）。 */
  readonly lastHitZone?: HitZone;
  /** 可選：敵人原型（S-006；未提供時視為 'infantry'）。 */
  readonly archetype?: EnemyArchetype;
  /** 可選：敵人名稱的多語系鍵（S-006）。 */
  readonly nameKey?: string;
  /** 可選：佔位視覺辨識（S-006；未提供時沿用既有外觀）。 */
  readonly visual?: EnemyVisual;
  /** 可選：目前行為狀態（S-006）。 */
  readonly attackState?: EnemyAttackState;
  /** 可選：是否為 Boss（S-007；未提供時視為 false）。 */
  readonly isBoss?: boolean;
  /** 可選：目前 Boss 階段（S-007，0 為登場階段；非 Boss 不提供）。 */
  readonly phaseIndex?: number;
  /** 可選：Boss 階段總數（S-007，= phases.length + 1；非 Boss 不提供）。 */
  readonly totalPhases?: number;
}

/** 波次進度（S-006），供 HUD 顯示波次、剩餘敵人數與整備倒數。 */
export interface WaveSnapshot {
  /** 目前波次（1 起算）。intermission 時為整備結束後即將開始的波次；cleared 時等於 totalWaves。 */
  readonly currentWave: number;
  readonly totalWaves: number;
  /** 本波剩餘敵人數（存活 + 尚未生成，≥ 0）。整備期間為 0。 */
  readonly remainingInWave: number;
  /** 本波敵人總數（≥ 0）。 */
  readonly totalInWave: number;
  readonly state: WavePhase;
  /** 整備剩餘毫秒數（≥ 0）；非 intermission 時為 0。 */
  readonly intermissionRemainingMs: number;
  /** 可選：本波標題的多語系鍵。 */
  readonly titleKey?: string;
}

/**
 * 掩體快照（S-006）。軸對齊長方體：x、y 為水平足跡中心，z 為底部高度（核心 z），
 * width 沿 x、depth 沿 y、height 沿 z。
 */
export interface CoverObstacleSnapshot {
  readonly id: string;
  readonly kind: CoverKind;
  readonly zoneId?: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly blocksMovement: boolean;
  readonly blocksLineOfSight: boolean;
  readonly blocksProjectiles: boolean;
  readonly color?: string;
  readonly accentColor?: string;
}

/** 場上補給（S-007）。座標為核心座標（x、y 水平，z 為底部高度）。 */
export interface PickupSnapshot {
  readonly instanceId: string;
  /** 對應 pickups.json 的 items[].id。 */
  readonly pickupId: string;
  readonly kind: PickupKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** 剩餘存在時間（毫秒，≥ 0）。 */
  readonly remainingLifetimeMs: number;
  readonly source: PickupSource;
  /** 可選：名稱多語系鍵。 */
  readonly nameKey?: string;
  /** 可選：佔位視覺。 */
  readonly visual?: PickupVisual;
}

/** Boss 專用血條所需的唯讀狀態（S-007）。 */
export interface BossSnapshot {
  readonly instanceId: string;
  readonly enemyId: string;
  /** Boss 名稱多語系鍵。 */
  readonly nameKey: string;
  readonly hp: number;
  readonly maxHp: number;
  /** 目前階段，0 為登場階段。由 hp / maxHp 與 phases 閾值決定。 */
  readonly phaseIndex: number;
  /** 階段總數（= phases.length + 1）。 */
  readonly totalPhases: number;
  /** 可選：目前階段名稱多語系鍵。 */
  readonly phaseNameKey?: string;
  /** 目前階段是否為狂暴階段。 */
  readonly enraged: boolean;
  /** 目前階段套用後的佔位視覺（敵人 visual 加上階段 visual 覆寫）。 */
  readonly visual?: EnemyVisual & BossPhaseVisual;
}

/**
 * 建立遊戲 session 時可注入的 S-006 資料（相容式新增）。
 * 兩者皆省略時，核心維持 S-004 的單場遭遇，且 snapshot().wave 不提供。
 * 既有的武器、敵人設定等選項仍由 Gameplay 的 session 選項承載，本介面只新增 S-006 資料。
 */
export interface GameSessionOptions {
  /** 可選：已通過 ArenaConfigSchema 驗證的戰場配置（data/configs/arena.json）。 */
  readonly arena?: ArenaConfig;
  /** 可選：已通過 WavesConfigSchema 驗證的波次配置（data/configs/waves.json）。 */
  readonly waves?: WavesConfig;
  /**
   * 可選：已通過 PickupsConfigSchema 驗證的補給配置（data/configs/pickups.json，S-007）。
   * 省略時不生成任何補給，行為與 S-006 相同。
   */
  readonly pickups?: PickupsConfig;
}

export interface GameSnapshot {
  readonly tick: number;
  readonly phase: 'title' | 'playing' | 'paused' | 'game-over';
  readonly player: Readonly<{
    /** 水平面上的位置。 */
    x: number;
    /** 水平面上的位置。核心座標以 z 為高度，渲染層自行對應 Three.js 的 Y 軸向上。 */
    y: number;
    /** 高度（S-001）。 */
    z: number;
    /** 水平朝向，單位弧度，0 指向 +x，逆時針增加，範圍 [0, 2π)（S-001）。 */
    facing: number;
    /** 上下望角度，單位弧度，正值向上，範圍由核心限制在 (-π/2, π/2) 內（S-001）。 */
    pitch: number;
    hp: number;
    maxHp: number;
    /** 可選：垂直速度（核心 z 軸，世界單位／秒；向上為正，S-004）。 */
    vz?: number;
    /** 可選：眼睛在核心世界座標的絕對高度（z 軸，公尺，S-004）。與既有 `z` 同一基準（站立時 `z = 1.6`）；渲染層直接以 `eyeHeight ?? z` 作為相機高度，不可再疊加到 `z` 上。 */
    eyeHeight?: number;
    /** 可選：是否站在地面（S-004；未提供時視為 `true`）。 */
    grounded?: boolean;
    /** 可選：是否正在衝刺（S-004；未提供時視為 `false`）。 */
    sprinting?: boolean;
    /** 可選：目前武器狀態（S-004；未提供時表示尚未啟用武器系統）。 */
    weapon?: PlayerWeaponSnapshot;
  }>;
  readonly inventory: ReadonlyArray<
    Readonly<{ itemId: string; quantity: number }>
  >;
  /** 場上存活敵人列表（S-002，相容式新增；未提供時視為空陣列）。 */
  readonly enemies?: ReadonlyArray<EnemySnapshot>;
  /** 勝敗結果（S-002，相容式新增；進行中為 `null` 或未提供，`game-over` 時為 `'won'` 或 `'lost'`）。 */
  readonly outcome?: GameOutcome | null;
  /** 距離下次可開火的剩餘冷卻毫秒數（≥ 0，S-002，相容式新增；未提供時視為 0）。 */
  readonly fireCooldownMs?: number;
  /** 可選：目前得分（≥ 0，S-004；未提供時視為 0）。 */
  readonly score?: number;
  /** 可選：目前連擊數（≥ 0，S-004；未提供時視為 0）。 */
  readonly combo?: number;
  /** 可選：連擊剩餘有效時間（毫秒，≥ 0，S-004）。 */
  readonly comboTimerMs?: number;
  /** 可選：本局最高連擊數（≥ 0，S-004）。 */
  readonly maxCombo?: number;
  /** 可選：目前準星命中標記（S-004；`null` 或未提供表示不顯示）。 */
  readonly hitmarker?: HitmarkerSnapshot | null;
  /** 可選：波次進度（S-006；未提供時表示非波次模式，HUD 不顯示波次資訊）。 */
  readonly wave?: WaveSnapshot;
  /** 可選：戰場掩體（S-006；未提供時視為沒有掩體）。 */
  readonly covers?: ReadonlyArray<CoverObstacleSnapshot>;
  /** 可選：目前戰場 ID（S-006，對應 arena.json 的 id）。 */
  readonly arenaId?: string;
  /** 可選：場上補給（S-007；未提供時視為沒有補給系統或場上沒有補給）。 */
  readonly pickups?: ReadonlyArray<PickupSnapshot>;
  /**
   * 可選：目前存活的 Boss（S-007）。`null` 或未提供表示目前沒有已登場且存活的 Boss，HUD 不顯示 Boss 血條。
   * 同時有多個 Boss 時，取 instanceId 字典序最小者。
   */
  readonly boss?: BossSnapshot | null;
  /**
   * 可選：準星目標唯讀狀態（S-008，ADR-007）。
   * 未提供或 `null` 表示核心尚未提供此查詢，輸入層須視為沒有目標，不得自動開火。
   * 純由模擬狀態推導，不修改狀態、不消耗亂數。
   */
  readonly crosshairTarget?: CrosshairTargetSnapshot | null;
}

export interface GameEvents {
  'enemy.defeated': {
    enemyId: string;
    x: number;
    y: number;
    z?: number;
    instanceId?: string;
    /** S-004 相容式新增（以下皆可選）。 */
    headshot?: boolean;
    hitZone?: HitZone;
    weaponId?: string;
    scoreAwarded?: number;
    combo?: number;
  };
  'enemy.damaged': {
    instanceId: string;
    enemyId: string;
    damage: number;
    hp: number;
    maxHp: number;
    /** S-004 相容式新增（以下皆可選）。`critical` 表示爆頭等暴擊。 */
    headshot?: boolean;
    hitZone?: HitZone;
    critical?: boolean;
    weaponId?: string;
    scoreAwarded?: number;
    combo?: number;
  };
  'player.fired': {
    hit: boolean;
    instanceId?: string;
    /** S-004 相容式新增（以下皆可選）。 */
    weaponId?: string;
    headshot?: boolean;
    hitZone?: HitZone;
  };
  'player.damaged': {
    damage: number;
    hp: number;
    maxHp: number;
    sourceInstanceId?: string;
  };
  'inventory.changed': { itemId: string; quantity: number };
  'game.ended': { result: GameOutcome };
  /** S-006：一波開始（整備結束或第 1 波開始）。 */
  'wave.started': {
    waveNumber: number;
    totalWaves: number;
    enemyCount: number;
    titleKey?: string;
  };
  /** S-006：一波的敵人全部被清除。最後一波時 nextWaveNumber 為 null。 */
  'wave.cleared': {
    waveNumber: number;
    totalWaves: number;
    nextWaveNumber: number | null;
    intermissionMs: number;
  };
  /** S-006：進入波次間整備。 */
  'wave.intermission': {
    nextWaveNumber: number;
    totalWaves: number;
    remainingMs: number;
  };
  /** S-006：一隻敵人生成到場上。座標為核心座標（x、y 水平，z 高度）。 */
  'enemy.spawned': {
    instanceId: string;
    enemyId: string;
    waveNumber: number;
    spawnPointId?: string;
    zoneId?: string;
    x: number;
    y: number;
    z?: number;
  };
  /** S-007：一個補給出現在場上。座標為核心座標。 */
  'pickup.spawned': {
    instanceId: string;
    pickupId: string;
    kind: PickupKind;
    source: PickupSource;
    x: number;
    y: number;
    z: number;
    sourceInstanceId?: string;
    supplyPointId?: string;
  };
  /** S-007：玩家拾取補給並實際獲得回復。滿血／滿彈而未拾取時不發出。 */
  'pickup.collected': {
    instanceId: string;
    pickupId: string;
    kind: PickupKind;
    nameKey?: string;
    /** medkit：實際回復的 HP（≥ 0）。 */
    hpRestored?: number;
    /** 拾取後玩家 HP。 */
    hp?: number;
    maxHp?: number;
    /** ammo_pack：實際補入目前武器彈匣的子彈數（≥ 0）。 */
    magazineAmmoAdded?: number;
    /** ammo_pack：實際補入備彈的總子彈數（所有武器合計，≥ 0）。 */
    reserveAmmoAdded?: number;
    weaponId?: string;
  };
  /** S-007：補給存在時長到期而未被拾取。 */
  'pickup.expired': {
    instanceId: string;
    pickupId: string;
    kind: PickupKind;
  };
  /** S-007：Boss 登場（生成到場上，且登場延遲已結束）。 */
  'boss.appeared': {
    instanceId: string;
    enemyId: string;
    nameKey: string;
    waveNumber: number;
    hp: number;
    maxHp: number;
    totalPhases: number;
    phaseNameKey?: string;
  };
  /** S-007：Boss 進入新階段。一次傷害跨過多個閾值時只發出一次，phaseIndex 為最終階段。 */
  'boss.phase_changed': {
    instanceId: string;
    enemyId: string;
    previousPhaseIndex: number;
    phaseIndex: number;
    totalPhases: number;
    hp: number;
    maxHp: number;
    phaseNameKey?: string;
    enraged: boolean;
  };
  /** S-007：Boss 被擊敗。 */
  'boss.defeated': {
    instanceId: string;
    enemyId: string;
    waveNumber: number;
    headshot?: boolean;
    scoreAwarded?: number;
  };
}

export interface GameSession {
  dispatch(command: GameCommand): CommandResult;
  step(deltaMs: number): void;
  snapshot(): GameSnapshot;
  /**
   * 匯出目前單局的可存檔狀態（S-003，相容式新增）。
   * 僅在 `playing` 或 `paused` 階段回傳 `SaveRunState`；`title` 或 `game-over` 回傳 `null`。
   */
  exportRunState?(): SaveRunState | null;
}
