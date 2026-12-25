import type { SaveRunState } from './schemas';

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
  | { type: 'player.move'; x: number; y: number }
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
  | { type: 'player.fire' }
  | { type: 'inventory.use'; itemId: string };

export type CommandResult =
  | { ok: true }
  | {
      ok: false;
      code: 'INVALID_STATE' | 'NOT_FOUND' | 'INSUFFICIENT' | 'REJECTED';
    };

export type GameOutcome = 'won' | 'lost';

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
}

export interface GameEvents {
  'enemy.defeated': {
    enemyId: string;
    x: number;
    y: number;
    z?: number;
    instanceId?: string;
  };
  'enemy.damaged': {
    instanceId: string;
    enemyId: string;
    damage: number;
    hp: number;
    maxHp: number;
  };
  'player.fired': {
    hit: boolean;
    instanceId?: string;
  };
  'player.damaged': {
    damage: number;
    hp: number;
    maxHp: number;
    sourceInstanceId?: string;
  };
  'inventory.changed': { itemId: string; quantity: number };
  'game.ended': { result: GameOutcome };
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
