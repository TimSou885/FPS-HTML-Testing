import type {
  CommandResult,
  GameCommand,
  GameSession,
  GameSnapshot
} from '../../contracts/game';

/**
 * S-001 佔位數值（非正式數值資料；正式數值日後由 data/ 提供）。
 * 固定步長 60 Hz，單次 step() 最多補算 5 步。
 */
export const FIXED_STEP_MS = 1000 / 60;
export const MAX_STEPS_PER_ADVANCE = 5;
/** 移動速度，世界單位／秒。 */
export const MOVE_SPEED = 4;
/** 眼睛高度（核心 z）。 */
export const EYE_HEIGHT = 1.6;
const MAX_HP = 100;
const PITCH_EPSILON = 1e-3;
const PITCH_LIMIT = Math.PI / 2 - PITCH_EPSILON;
const TWO_PI = Math.PI * 2;

const OK: CommandResult = Object.freeze({ ok: true });
const INVALID_STATE: CommandResult = Object.freeze({
  ok: false,
  code: 'INVALID_STATE'
});
const REJECTED: CommandResult = Object.freeze({ ok: false, code: 'REJECTED' });
const NOT_FOUND: CommandResult = Object.freeze({ ok: false, code: 'NOT_FOUND' });

/** GameSession 加上渲染插值與 replay 所需的唯讀資訊；不改契約。 */
export interface GameplaySession extends GameSession {
  /** 距離下一個固定步長的進度，範圍 [0, 1)，供渲染插值。 */
  interpolationAlpha(): number;
  /** game.start 注入的 seed（未開始時為 0）。 */
  seed(): number;
}

export interface GameplaySessionOptions {
  readonly fixedStepMs?: number;
  readonly maxStepsPerAdvance?: number;
  readonly moveSpeed?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeAngle(angle: number): number {
  const wrapped = angle % TWO_PI;
  const positive = wrapped < 0 ? wrapped + TWO_PI : wrapped;
  // 浮點誤差可能令結果等於 2π；契約要求 [0, 2π)。
  return positive >= TWO_PI || positive === 0 ? 0 : positive;
}

export function createGameSession(
  options: GameplaySessionOptions = {}
): GameplaySession {
  const fixedStepMs = options.fixedStepMs ?? FIXED_STEP_MS;
  const maxSteps = options.maxStepsPerAdvance ?? MAX_STEPS_PER_ADVANCE;
  const moveSpeed = options.moveSpeed ?? MOVE_SPEED;
  if (!(fixedStepMs > 0) || !Number.isInteger(maxSteps) || maxSteps < 1) {
    throw new RangeError('Invalid fixed-step options');
  }
  const fixedStepSeconds = fixedStepMs / 1000;

  let phase: GameSnapshot['phase'] = 'title';
  let seed = 0;
  let tick = 0;
  let accumulatorMs = 0;
  let x = 0;
  let y = 0;
  const z = EYE_HEIGHT;
  let facing = 0;
  let pitch = 0;
  let moveX = 0;
  let moveY = 0;

  function resetPlayer(): void {
    tick = 0;
    accumulatorMs = 0;
    x = 0;
    y = 0;
    facing = 0;
    pitch = 0;
    moveX = 0;
    moveY = 0;
  }

  function integrate(): void {
    tick += 1;
    if (moveX === 0 && moveY === 0) return;
    let ix = moveX;
    let iy = moveY;
    const length = Math.hypot(ix, iy);
    if (length > 1) {
      ix /= length;
      iy /= length;
    }
    const cos = Math.cos(facing);
    const sin = Math.sin(facing);
    // facing 0 指向 +x；右側方向為 (sin, -cos)。
    const dx = cos * iy + sin * ix;
    const dy = sin * iy - cos * ix;
    x += dx * moveSpeed * fixedStepSeconds;
    y += dy * moveSpeed * fixedStepSeconds;
  }

  function dispatch(command: GameCommand): CommandResult {
    switch (command.type) {
      case 'game.start': {
        if (!Number.isFinite(command.seed) || !Number.isInteger(command.seed)) {
          return REJECTED;
        }
        if (phase === 'playing') return INVALID_STATE;
        seed = command.seed >>> 0;
        resetPlayer();
        phase = 'playing';
        return OK;
      }
      case 'game.pause': {
        if (phase !== 'playing') return INVALID_STATE;
        phase = 'paused';
        moveX = 0;
        moveY = 0;
        accumulatorMs = 0;
        return OK;
      }
      case 'game.resume': {
        if (phase !== 'paused') return INVALID_STATE;
        phase = 'playing';
        return OK;
      }
      case 'player.move': {
        if (phase !== 'playing') return INVALID_STATE;
        if (!Number.isFinite(command.x) || !Number.isFinite(command.y)) {
          return REJECTED;
        }
        moveX = clamp(command.x, -1, 1);
        moveY = clamp(command.y, -1, 1);
        return OK;
      }
      case 'player.look': {
        if (phase !== 'playing') return INVALID_STATE;
        if (!Number.isFinite(command.yaw) || !Number.isFinite(command.pitch)) {
          return REJECTED;
        }
        facing = normalizeAngle(facing + command.yaw);
        pitch = clamp(pitch + command.pitch, -PITCH_LIMIT, PITCH_LIMIT);
        return OK;
      }
      case 'inventory.use':
        // 背包屬 Systems／S-002 之後範圍，S-001 不處理。
        return NOT_FOUND;
      default:
        return REJECTED;
    }
  }

  function step(deltaMs: number): void {
    if (phase !== 'playing') return;
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) return;
    accumulatorMs += deltaMs;
    let steps = 0;
    while (accumulatorMs >= fixedStepMs && steps < maxSteps) {
      accumulatorMs -= fixedStepMs;
      integrate();
      steps += 1;
    }
    if (accumulatorMs >= fixedStepMs) {
      // 超過補算上限：丟棄積壓時間，避免 spiral of death。
      accumulatorMs %= fixedStepMs;
    }
  }

  function snapshot(): GameSnapshot {
    return Object.freeze({
      tick,
      phase,
      player: Object.freeze({
        x,
        y,
        z,
        facing,
        pitch,
        hp: MAX_HP,
        maxHp: MAX_HP
      }),
      inventory: Object.freeze([])
    });
  }

  return {
    dispatch,
    step,
    snapshot,
    interpolationAlpha: () =>
      phase === 'playing' ? clamp(accumulatorMs / fixedStepMs, 0, 1) : 0,
    seed: () => seed
  };
}
