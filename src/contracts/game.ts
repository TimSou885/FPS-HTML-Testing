export type GameCommand =
  | { type: 'game.start'; seed: number }
  | { type: 'game.pause' }
  | { type: 'game.resume' }
  | { type: 'player.move'; x: number; y: number }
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
    x: number;
    y: number;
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
