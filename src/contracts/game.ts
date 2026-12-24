export type GameCommand =
  | { type: 'game.start'; seed: number }
  | { type: 'game.pause' }
  | { type: 'game.resume' }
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
  | { type: 'inventory.use'; itemId: string };

export type CommandResult =
  | { ok: true }
  | {
      ok: false;
      code: 'INVALID_STATE' | 'NOT_FOUND' | 'INSUFFICIENT' | 'REJECTED';
    };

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
}

export interface GameEvents {
  'enemy.defeated': { enemyId: string; x: number; y: number };
  'inventory.changed': { itemId: string; quantity: number };
  'game.ended': { result: 'won' | 'lost' };
}

export interface GameSession {
  dispatch(command: GameCommand): CommandResult;
  step(deltaMs: number): void;
  snapshot(): GameSnapshot;
}
