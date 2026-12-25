import enemiesData from '../../../data/configs/enemies.json';
import type {
  CommandResult,
  EnemySnapshot,
  GameCommand,
  GameEvents,
  GameOutcome,
  GameSession,
  GameSnapshot
} from '../../contracts/game';
import { EventBus } from '../../contracts/runtime/event-bus';
import { createRng } from '../../contracts/runtime/rng';
import type { Enemy, SaveRunState } from '../../contracts/schemas';

/**
 * 固定步長 60 Hz，單次 step() 最多補算 5 步。
 */
export const FIXED_STEP_MS = 1000 / 60;
export const MAX_STEPS_PER_ADVANCE = 5;
/** 移動速度，世界單位／秒。 */
export const MOVE_SPEED = 4;
/** 眼睛高度（核心 z）。 */
export const EYE_HEIGHT = 1.6;
/** 單發傷害（對齊 S-002 平衡設定）。 */
export const PLAYER_FIRE_DAMAGE = 10;
/** 開火冷卻（毫秒，對齊 S-002 平衡設定）。 */
export const PLAYER_FIRE_COOLDOWN_MS = 250;
/** 基礎敵人碰撞高度（核心 z，與 docs/ART_GUIDE.md 總高 1.6–1.8m 對齊）。 */
export const ENEMY_HEIGHT = 1.7;

const MAX_HP = 100;
const HALF_PI = Math.PI / 2;
const PITCH_EPSILON = 1e-3;
const PITCH_LIMIT = HALF_PI - PITCH_EPSILON;
const TWO_PI = Math.PI * 2;
const COOLDOWN_EPSILON = 1e-6;
const RAY_EPSILON = 1e-12;
const DEFAULT_ENEMY_ID = 'drone_basic';
const DEFAULT_ENEMY_RADIUS = 0.6;
const DEFAULT_ATTACK_RANGE = 1.5;
const DEFAULT_ATTACK_COOLDOWN_MS = 1000;
/** 鏡頭前安全停步餘裕，避免敵人穿模進入近裁面（near = 0.1）。 */
const CAMERA_CLEARANCE = 0.6;

const DEFAULT_ENEMY_CONFIGS: ReadonlyArray<Enemy> = enemiesData;

const OK: CommandResult = Object.freeze({ ok: true });
const INVALID_STATE: CommandResult = Object.freeze({
  ok: false,
  code: 'INVALID_STATE'
});
const REJECTED: CommandResult = Object.freeze({ ok: false, code: 'REJECTED' });
const NOT_FOUND: CommandResult = Object.freeze({ ok: false, code: 'NOT_FOUND' });

export interface EnemySpawnSpec {
  readonly enemyId: string;
  readonly x: number;
  readonly y: number;
  readonly z?: number;
}

/** GameSession 加上渲染插值、事件匯流排與 replay 所需的唯讀資訊；不改契約。 */
export interface GameplaySession extends GameSession {
  /** 距離下一個固定步長的進度，範圍 [0, 1)，供渲染插值。 */
  interpolationAlpha(): number;
  /** game.start 注入的 seed（未開始時為 0）。 */
  seed(): number;
  /** 匯出目前單局的可存檔狀態（playing / paused 回傳 SaveRunState，其餘回傳 null）。 */
  exportRunState(): SaveRunState | null;
  /** 戰鬥與狀態事件匯流排。 */
  readonly events: EventBus<GameEvents>;
}

export interface GameplaySessionOptions {
  readonly fixedStepMs?: number;
  readonly maxStepsPerAdvance?: number;
  readonly moveSpeed?: number;
  readonly events?: EventBus<GameEvents>;
  readonly enemyConfigs?: ReadonlyArray<Enemy>;
  readonly initialEnemies?: ReadonlyArray<EnemySpawnSpec>;
}

interface ActiveEnemy {
  readonly instanceId: string;
  readonly enemyId: string;
  x: number;
  y: number;
  z: number;
  readonly radius: number;
  readonly speed: number;
  readonly attack: number;
  readonly attackRange: number;
  readonly attackCooldownMs: number;
  readonly stopDistance: number;
  hp: number;
  readonly maxHp: number;
  attackCooldownRemainingMs: number;
}

interface ValidatedLoadState {
  readonly seed: number;
  readonly tick: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly facing: number;
  readonly pitch: number;
  readonly playerHp: number;
  readonly playerMaxHp: number;
  readonly fireCooldownMs: number;
  readonly enemies: ActiveEnemy[];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value > 0;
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

function decrementCooldown(currentMs: number, stepMs: number): number {
  if (currentMs <= 0) return 0;
  const next = currentMs - stepMs;
  return next <= COOLDOWN_EPSILON ? 0 : next;
}

function createActiveEnemyFromConfig(
  cfg: Enemy,
  instanceId: string,
  x: number,
  y: number,
  z: number,
  hp: number,
  maxHp: number,
  attackCooldownRemainingMs: number
): ActiveEnemy {
  const radius = cfg.radius ?? DEFAULT_ENEMY_RADIUS;
  const attackRange = cfg.attackRange ?? DEFAULT_ATTACK_RANGE;
  const attackCooldownMs = cfg.attackCooldownMs ?? DEFAULT_ATTACK_COOLDOWN_MS;
  const minSafeDistance = radius + CAMERA_CLEARANCE;
  const stopDistance =
    attackRange >= minSafeDistance ? minSafeDistance : attackRange;
  return {
    instanceId,
    enemyId: cfg.id,
    x,
    y,
    z,
    radius,
    speed: cfg.speed,
    attack: cfg.attack,
    attackRange,
    attackCooldownMs,
    stopDistance,
    hp,
    maxHp,
    attackCooldownRemainingMs
  };
}

/**
 * 射線與垂直有限圓柱體交點判定（核心座標：x/y 水平面，z 高度）。
 * 命中回傳最近正距離 t >= 0，未命中回傳 null。
 */
function intersectRayVerticalCylinder(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  radius: number,
  zMin: number,
  zMax: number
): number | null {
  const rx = ox - cx;
  const ry = oy - cy;
  const a = dx * dx + dy * dy;
  let tCylMin = -Infinity;
  let tCylMax = Infinity;

  if (a > RAY_EPSILON) {
    const b = 2 * (rx * dx + ry * dy);
    const c = rx * rx + ry * ry - radius * radius;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const sqrtDisc = Math.sqrt(disc);
    tCylMin = (-b - sqrtDisc) / (2 * a);
    tCylMax = (-b + sqrtDisc) / (2 * a);
    if (tCylMax < 0) return null;
  } else {
    if (rx * rx + ry * ry > radius * radius) return null;
  }

  let tZMin = -Infinity;
  let tZMax = Infinity;
  if (Math.abs(dz) > RAY_EPSILON) {
    const tz1 = (zMin - oz) / dz;
    const tz2 = (zMax - oz) / dz;
    tZMin = Math.min(tz1, tz2);
    tZMax = Math.max(tz1, tz2);
  } else if (oz < zMin || oz > zMax) {
    return null;
  }

  const tEnter = Math.max(0, tCylMin, tZMin);
  const tExit = Math.min(tCylMax, tZMax);
  return tEnter <= tExit ? tEnter : null;
}

function buildDefaultSpawns(seed: number): EnemySpawnSpec[] {
  const rng = createRng(seed);
  // 3 隻基礎敵人置於玩家前方可見且不被 S-001 參考箱遮擋的距離與角度：
  // 1) 正前方 4.6m（位於 (6, 0) 參考箱前緣 5.25m 之前），開局即在準星視野內；
  // 2) 左前方與右前方 8.5–10m、±11°–16°，手機直向視角亦能同時看見。
  const sideDistL = 8.5 + rng.next() * 1.5;
  const sideOffsetL = 1.8 + rng.next() * 0.8;
  const sideDistR = 8.5 + rng.next() * 1.5;
  const sideOffsetR = 1.8 + rng.next() * 0.8;
  return [
    { enemyId: DEFAULT_ENEMY_ID, x: 4.6, y: 0, z: 0 },
    { enemyId: DEFAULT_ENEMY_ID, x: sideDistL, y: sideOffsetL, z: 0 },
    { enemyId: DEFAULT_ENEMY_ID, x: sideDistR, y: -sideOffsetR, z: 0 }
  ];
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
  const events = options.events ?? new EventBus<GameEvents>();
  const configList = options.enemyConfigs ?? DEFAULT_ENEMY_CONFIGS;
  const configById = new Map<string, Enemy>();
  for (const cfg of configList) {
    configById.set(cfg.id, cfg);
  }

  let phase: GameSnapshot['phase'] = 'title';
  let outcome: GameOutcome | null = null;
  let seed = 0;
  let tick = 0;
  let accumulatorMs = 0;
  let x = 0;
  let y = 0;
  let z = EYE_HEIGHT;
  let facing = 0;
  let pitch = 0;
  let moveX = 0;
  let moveY = 0;
  let playerHp = MAX_HP;
  let playerMaxHp = MAX_HP;
  let fireCooldownMs = 0;
  let enemies: ActiveEnemy[] = [];

  function spawnEnemies(runSeed: number): void {
    const specs = options.initialEnemies ?? buildDefaultSpawns(runSeed);
    enemies = specs.map((spec, index) => {
      const cfg = configById.get(spec.enemyId);
      if (!cfg) {
        throw new RangeError(`Unknown enemy config: ${spec.enemyId}`);
      }
      return createActiveEnemyFromConfig(
        cfg,
        `${cfg.id}_${index + 1}`,
        spec.x,
        spec.y,
        spec.z ?? 0,
        cfg.hp,
        cfg.hp,
        0
      );
    });
  }

  function resetState(runSeed: number): void {
    tick = 0;
    accumulatorMs = 0;
    x = 0;
    y = 0;
    z = EYE_HEIGHT;
    facing = 0;
    pitch = 0;
    moveX = 0;
    moveY = 0;
    playerHp = MAX_HP;
    playerMaxHp = MAX_HP;
    fireCooldownMs = 0;
    outcome = null;
    spawnEnemies(runSeed);
  }

  function endGame(result: GameOutcome): void {
    phase = 'game-over';
    outcome = result;
    moveX = 0;
    moveY = 0;
    accumulatorMs = 0;
    events.emit('game.ended', { result });
  }

  function validateLoadState(
    rawState: unknown
  ): { ok: true; value: ValidatedLoadState } | { ok: false; result: CommandResult } {
    if (!isPlainRecord(rawState)) {
      return { ok: false, result: REJECTED };
    }
    if (!isNonNegativeInteger(rawState.seed)) {
      return { ok: false, result: REJECTED };
    }
    if (!isNonNegativeInteger(rawState.tick)) {
      return { ok: false, result: REJECTED };
    }
    if (!isFiniteNumber(rawState.fireCooldownMs) || rawState.fireCooldownMs < 0) {
      return { ok: false, result: REJECTED };
    }
    if (!isPlainRecord(rawState.player)) {
      return { ok: false, result: REJECTED };
    }

    const p = rawState.player;
    if (
      !isFiniteNumber(p.x) ||
      !isFiniteNumber(p.y) ||
      !isFiniteNumber(p.z) ||
      !isFiniteNumber(p.facing) ||
      !isFiniteNumber(p.pitch)
    ) {
      return { ok: false, result: REJECTED };
    }
    if (p.pitch <= -HALF_PI || p.pitch >= HALF_PI) {
      return { ok: false, result: REJECTED };
    }
    if (
      !isPositiveInteger(p.hp) ||
      !isPositiveInteger(p.maxHp) ||
      p.hp > p.maxHp
    ) {
      return { ok: false, result: REJECTED };
    }

    if (!Array.isArray(rawState.enemies)) {
      return { ok: false, result: REJECTED };
    }

    const nextEnemies: ActiveEnemy[] = [];
    const seenInstanceIds = new Set<string>();

    for (const rawEnemy of rawState.enemies) {
      if (!isPlainRecord(rawEnemy)) {
        return { ok: false, result: REJECTED };
      }
      if (
        typeof rawEnemy.instanceId !== 'string' ||
        rawEnemy.instanceId.trim().length === 0
      ) {
        return { ok: false, result: REJECTED };
      }
      if (seenInstanceIds.has(rawEnemy.instanceId)) {
        return { ok: false, result: REJECTED };
      }
      seenInstanceIds.add(rawEnemy.instanceId);

      if (
        typeof rawEnemy.enemyId !== 'string' ||
        rawEnemy.enemyId.trim().length === 0
      ) {
        return { ok: false, result: REJECTED };
      }
      const cfg = configById.get(rawEnemy.enemyId);
      if (!cfg) {
        return { ok: false, result: NOT_FOUND };
      }

      if (
        !isFiniteNumber(rawEnemy.x) ||
        !isFiniteNumber(rawEnemy.y) ||
        !isFiniteNumber(rawEnemy.z) ||
        !isFiniteNumber(rawEnemy.attackCooldownRemainingMs) ||
        rawEnemy.attackCooldownRemainingMs < 0
      ) {
        return { ok: false, result: REJECTED };
      }
      if (
        !isPositiveInteger(rawEnemy.hp) ||
        !isPositiveInteger(rawEnemy.maxHp) ||
        rawEnemy.hp > rawEnemy.maxHp
      ) {
        return { ok: false, result: REJECTED };
      }

      nextEnemies.push(
        createActiveEnemyFromConfig(
          cfg,
          rawEnemy.instanceId,
          rawEnemy.x,
          rawEnemy.y,
          rawEnemy.z,
          rawEnemy.hp,
          rawEnemy.maxHp,
          rawEnemy.attackCooldownRemainingMs
        )
      );
    }

    return {
      ok: true,
      value: {
        seed: rawState.seed >>> 0,
        tick: rawState.tick,
        x: p.x,
        y: p.y,
        z: p.z,
        facing: normalizeAngle(p.facing),
        pitch: clamp(p.pitch, -PITCH_LIMIT, PITCH_LIMIT),
        playerHp: p.hp,
        playerMaxHp: p.maxHp,
        fireCooldownMs: rawState.fireCooldownMs,
        enemies: nextEnemies
      }
    };
  }

  function integratePlayer(): void {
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

  function integrateEnemies(): void {
    for (const enemy of enemies) {
      enemy.attackCooldownRemainingMs = decrementCooldown(
        enemy.attackCooldownRemainingMs,
        fixedStepMs
      );

      const toPlayerX = x - enemy.x;
      const toPlayerY = y - enemy.y;
      let dist = Math.hypot(toPlayerX, toPlayerY);

      if (dist > enemy.stopDistance && enemy.speed > 0) {
        const stepDist = Math.min(
          enemy.speed * fixedStepSeconds,
          dist - enemy.stopDistance
        );
        enemy.x += (toPlayerX / dist) * stepDist;
        enemy.y += (toPlayerY / dist) * stepDist;
        dist -= stepDist;
      }

      if (
        dist <= enemy.attackRange + COOLDOWN_EPSILON &&
        enemy.attackCooldownRemainingMs <= 0 &&
        enemy.attack > 0
      ) {
        const damage = enemy.attack;
        playerHp = Math.max(0, playerHp - damage);
        enemy.attackCooldownRemainingMs = enemy.attackCooldownMs;
        events.emit('player.damaged', {
          damage,
          hp: playerHp,
          maxHp: playerMaxHp,
          sourceInstanceId: enemy.instanceId
        });
        if (playerHp === 0) {
          endGame('lost');
          return;
        }
      }
    }
  }

  function integrate(): void {
    tick += 1;
    fireCooldownMs = decrementCooldown(fireCooldownMs, fixedStepMs);
    integratePlayer();
    integrateEnemies();
  }

  function handleFire(): CommandResult {
    if (phase !== 'playing') return INVALID_STATE;
    if (fireCooldownMs > 0) return REJECTED;

    fireCooldownMs = PLAYER_FIRE_COOLDOWN_MS;

    const cosPitch = Math.cos(pitch);
    const dx = Math.cos(facing) * cosPitch;
    const dy = Math.sin(facing) * cosPitch;
    const dz = Math.sin(pitch);

    let hitEnemy: ActiveEnemy | null = null;
    let hitIndex = -1;
    let closestT = Infinity;

    for (let i = 0; i < enemies.length; i += 1) {
      const enemy = enemies[i]!;
      const t = intersectRayVerticalCylinder(
        x,
        y,
        z,
        dx,
        dy,
        dz,
        enemy.x,
        enemy.y,
        enemy.radius,
        enemy.z,
        enemy.z + ENEMY_HEIGHT
      );
      if (t !== null && t < closestT) {
        closestT = t;
        hitEnemy = enemy;
        hitIndex = i;
      }
    }

    if (!hitEnemy) {
      events.emit('player.fired', { hit: false });
      return OK;
    }

    events.emit('player.fired', { hit: true, instanceId: hitEnemy.instanceId });

    const damage = PLAYER_FIRE_DAMAGE;
    hitEnemy.hp = Math.max(0, hitEnemy.hp - damage);
    events.emit('enemy.damaged', {
      instanceId: hitEnemy.instanceId,
      enemyId: hitEnemy.enemyId,
      damage,
      hp: hitEnemy.hp,
      maxHp: hitEnemy.maxHp
    });

    if (hitEnemy.hp === 0) {
      enemies.splice(hitIndex, 1);
      events.emit('enemy.defeated', {
        enemyId: hitEnemy.enemyId,
        x: hitEnemy.x,
        y: hitEnemy.y,
        z: hitEnemy.z,
        instanceId: hitEnemy.instanceId
      });
      if (enemies.length === 0) {
        endGame('won');
      }
    }

    return OK;
  }

  function dispatch(command: GameCommand): CommandResult {
    switch (command.type) {
      case 'game.start': {
        if (!Number.isFinite(command.seed) || !Number.isInteger(command.seed)) {
          return REJECTED;
        }
        if (phase === 'playing') return INVALID_STATE;
        seed = command.seed >>> 0;
        resetState(seed);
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
      case 'game.restart': {
        if (phase !== 'paused' && phase !== 'game-over') return INVALID_STATE;
        if (command.seed !== undefined) {
          if (
            !Number.isFinite(command.seed) ||
            !Number.isInteger(command.seed)
          ) {
            return REJECTED;
          }
          seed = command.seed >>> 0;
        }
        resetState(seed);
        phase = 'playing';
        return OK;
      }
      case 'game.load': {
        const validated = validateLoadState(command.state);
        if (!validated.ok) return validated.result;
        const next = validated.value;
        seed = next.seed;
        tick = next.tick;
        accumulatorMs = 0;
        x = next.x;
        y = next.y;
        z = next.z;
        facing = next.facing;
        pitch = next.pitch;
        moveX = 0;
        moveY = 0;
        playerHp = next.playerHp;
        playerMaxHp = next.playerMaxHp;
        fireCooldownMs = next.fireCooldownMs;
        enemies = next.enemies;
        outcome = null;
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
      case 'player.fire':
        return handleFire();
      case 'inventory.use':
        // 背包屬 Systems 範圍，Gameplay 不處理。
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
    while (phase === 'playing' && accumulatorMs >= fixedStepMs && steps < maxSteps) {
      accumulatorMs -= fixedStepMs;
      integrate();
      steps += 1;
    }
    if (phase === 'playing' && accumulatorMs >= fixedStepMs) {
      // 超過補算上限：丟棄積壓時間，避免 spiral of death。
      accumulatorMs %= fixedStepMs;
    }
  }

  function snapshot(): GameSnapshot {
    const frozenEnemies: ReadonlyArray<EnemySnapshot> = Object.freeze(
      enemies.map((enemy) =>
        Object.freeze({
          instanceId: enemy.instanceId,
          enemyId: enemy.enemyId,
          x: enemy.x,
          y: enemy.y,
          z: enemy.z,
          radius: enemy.radius,
          hp: enemy.hp,
          maxHp: enemy.maxHp
        })
      )
    );
    return Object.freeze({
      tick,
      phase,
      player: Object.freeze({
        x,
        y,
        z,
        facing,
        pitch,
        hp: playerHp,
        maxHp: playerMaxHp
      }),
      inventory: Object.freeze([]),
      enemies: frozenEnemies,
      outcome,
      fireCooldownMs
    });
  }

  function exportRunState(): SaveRunState | null {
    if (phase !== 'playing' && phase !== 'paused') return null;
    const exportedEnemies = enemies.map((enemy) =>
      Object.freeze({
        instanceId: enemy.instanceId,
        enemyId: enemy.enemyId,
        x: enemy.x,
        y: enemy.y,
        z: enemy.z,
        hp: enemy.hp,
        maxHp: enemy.maxHp,
        attackCooldownRemainingMs: enemy.attackCooldownRemainingMs
      })
    );
    Object.freeze(exportedEnemies);
    const exported: SaveRunState = {
      seed,
      tick,
      player: Object.freeze({
        x,
        y,
        z,
        facing,
        pitch,
        hp: playerHp,
        maxHp: playerMaxHp
      }),
      fireCooldownMs,
      enemies: exportedEnemies
    };
    return Object.freeze(exported);
  }

  return {
    dispatch,
    step,
    snapshot,
    exportRunState,
    interpolationAlpha: () =>
      phase === 'playing' ? clamp(accumulatorMs / fixedStepMs, 0, 1) : 0,
    seed: () => seed,
    events
  };
}
