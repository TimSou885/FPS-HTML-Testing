import enemiesData from '../../../data/configs/enemies.json';
import type {
  CommandResult,
  EnemySnapshot,
  FireTrigger,
  GameCommand,
  GameEvents,
  GameOutcome,
  GameSession,
  GameSnapshot,
  HitZone,
  HitmarkerKind,
  HitmarkerSnapshot,
  PlayerWeaponSnapshot,
  WeaponSlotSnapshot
} from '../../contracts/game';
import { EventBus } from '../../contracts/runtime/event-bus';
import { createRng } from '../../contracts/runtime/rng';
import type {
  Enemy,
  SaveRunState,
  WeaponsConfig
} from '../../contracts/schemas';
import {
  DEFAULT_PISTOL_COOLDOWN_MS,
  DEFAULT_PISTOL_DAMAGE,
  DEFAULT_WEAPONS_CONFIG,
  resolveWeaponsConfig,
  type ResolvedWeaponConfig,
  type WeaponAmmoState
} from './weapons';

/**
 * 固定步長 60 Hz，單次 step() 最多補算 5 步。
 */
export const FIXED_STEP_MS = 1000 / 60;
export const MAX_STEPS_PER_ADVANCE = 5;
/** 移動速度，世界單位／秒。 */
export const MOVE_SPEED = 4;
/** 衝刺速度倍率（S-004）。 */
export const SPRINT_SPEED_MULTIPLIER = 1.5;
/** 跳躍初速度（核心 z 軸，世界單位／秒，S-004）。 */
export const JUMP_VELOCITY = 5.5;
/** 重力加速度（核心 z 軸，世界單位／秒²，S-004）。 */
export const GRAVITY = 15;
/** 眼睛高度（核心 z）。 */
export const EYE_HEIGHT = 1.6;
/** 單發傷害（對齊 S-002 平衡設定）。 */
export const PLAYER_FIRE_DAMAGE = DEFAULT_PISTOL_DAMAGE;
/** 開火冷卻（毫秒，對齊 S-002 平衡設定）。 */
export const PLAYER_FIRE_COOLDOWN_MS = DEFAULT_PISTOL_COOLDOWN_MS;
/** 基礎敵人碰撞高度（核心 z，與 docs/ART_GUIDE.md 總高 1.6–1.8m 對齊）。 */
export const ENEMY_HEIGHT = 1.7;
/** 敵人頭部中心相對底部高度（核心 z，與 enemy-visuals 頭部球體對齊，S-004）。 */
export const ENEMY_HEAD_HEIGHT = 1.48;
/** 敵人頭部命中球半徑（世界單位，S-004）。 */
export const ENEMY_HEAD_RADIUS = 0.28;
/** 連擊有效時間窗（毫秒，S-004）。 */
export const COMBO_WINDOW_MS = 4000;
/** 準星命中標記顯示時間（毫秒，S-004）。 */
export const HITMARKER_DURATION_MS = 180;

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

/** 後座力與準星擴散回正參數（弧度／秒與上限）。 */
const MAX_RECOIL_PITCH = 0.25;
const MAX_RECOIL_YAW = 0.15;
const RECOIL_PITCH_RECOVERY_PER_SEC = 0.15;
const RECOIL_YAW_RECOVERY_PER_SEC = 0.12;
const SPREAD_RECOVERY_PER_SEC = 0.08;

/** 計分基準（S-004）。 */
const SCORE_BODY_HIT = 10;
const SCORE_HEADSHOT_HIT = 25;
const SCORE_KILL_BONUS = 100;
const SCORE_HEADSHOT_KILL_BONUS = 150;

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
  /** 可選：S-004 武器設定表；省略時使用內建雙武器預設。 */
  readonly weapons?: WeaponsConfig;
}

interface ActiveEnemy {
  readonly instanceId: string;
  readonly enemyId: string;
  x: number;
  y: number;
  z: number;
  readonly radius: number;
  readonly headHeight: number;
  readonly speed: number;
  readonly attack: number;
  readonly attackRange: number;
  readonly attackCooldownMs: number;
  readonly stopDistance: number;
  hp: number;
  readonly maxHp: number;
  attackCooldownRemainingMs: number;
  lastHitZone?: HitZone;
}

interface ValidatedLoadState {
  readonly seed: number;
  readonly tick: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vz: number;
  readonly grounded: boolean;
  readonly sprinting: boolean;
  readonly facing: number;
  readonly pitch: number;
  readonly playerHp: number;
  readonly playerMaxHp: number;
  readonly fireCooldownMs: number;
  readonly enemies: ActiveEnemy[];
  readonly activeWeaponId: string;
  readonly weaponAmmo: Map<string, WeaponAmmoState>;
  readonly score: number;
  readonly combo: number;
  readonly maxCombo: number;
  readonly comboTimerMs: number;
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

function isValidFireTrigger(value: unknown): value is FireTrigger {
  return value === 'press' || value === 'hold' || value === 'release';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function moveTowardZero(value: number, delta: number): number {
  if (value === 0) return 0;
  if (Math.abs(value) <= delta) return 0;
  return value > 0 ? value - delta : value + delta;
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
    headHeight: ENEMY_HEAD_HEIGHT,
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

/**
 * 射線與球體交點判定（用於敵人頭部爆頭區）。
 * 假設 (dx, dy, dz) 為單位方向向量。命中回傳最近正距離 t >= 0，未命中回傳 null。
 */
function intersectRaySphere(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  radius: number
): number | null {
  const rx = ox - cx;
  const ry = oy - cy;
  const rz = oz - cz;
  const b = 2 * (rx * dx + ry * dy + rz * dz);
  const c = rx * rx + ry * ry + rz * rz - radius * radius;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const sqrtDisc = Math.sqrt(disc);
  const t1 = (-b - sqrtDisc) / 2;
  const t2 = (-b + sqrtDisc) / 2;
  if (t2 < 0) return null;
  return Math.max(0, t1);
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
  const weaponsTable = resolveWeaponsConfig(
    options.weapons ?? DEFAULT_WEAPONS_CONFIG
  );

  let phase: GameSnapshot['phase'] = 'title';
  let outcome: GameOutcome | null = null;
  let seed = 0;
  let tick = 0;
  let accumulatorMs = 0;
  let x = 0;
  let y = 0;
  let z = EYE_HEIGHT;
  let vz = 0;
  let grounded = true;
  let sprintIntent = false;
  let sprinting = false;
  let facing = 0;
  let pitch = 0;
  let moveX = 0;
  let moveY = 0;
  let playerHp = MAX_HP;
  let playerMaxHp = MAX_HP;
  let fireCooldownMs = 0;
  let enemies: ActiveEnemy[] = [];

  // S-004 武器、換彈、後座力／擴散、計分連擊與命中標記狀態
  let activeWeaponId = weaponsTable.defaultWeaponId;
  let weaponAmmo = createDefaultWeaponAmmo();
  let reloading = false;
  let reloadRemainingMs = 0;
  let triggerHeld = false;
  let recoilPitch = 0;
  let recoilYaw = 0;
  let shotSpreadBonus = 0;
  let score = 0;
  let combo = 0;
  let maxCombo = 0;
  let comboTimerMs = 0;
  let hitmarker: HitmarkerSnapshot | null = null;
  let hitmarkerSeq = 0;

  function createDefaultWeaponAmmo(): Map<string, WeaponAmmoState> {
    const map = new Map<string, WeaponAmmoState>();
    for (const w of weaponsTable.ordered) {
      map.set(w.id, {
        ammoInMag: w.magazineSize,
        reserveAmmo: w.startingReserveAmmo
      });
    }
    return map;
  }

  function getActiveWeaponConfig(): ResolvedWeaponConfig {
    return weaponsTable.byId.get(activeWeaponId)!;
  }

  function getActiveWeaponAmmo(): WeaponAmmoState {
    return weaponAmmo.get(activeWeaponId)!;
  }

  function computeEffectiveSpread(cfg: ResolvedWeaponConfig): number {
    let mult = 1;
    if (sprinting && cfg.spreadSprintMultiplier !== undefined) {
      mult *= cfg.spreadSprintMultiplier;
    }
    if (!grounded && cfg.spreadAirborneMultiplier !== undefined) {
      mult *= cfg.spreadAirborneMultiplier;
    }
    return clamp((cfg.spreadBase + shotSpreadBonus) * mult, 0, cfg.spreadMax);
  }

  function cancelReload(): void {
    reloading = false;
    reloadRemainingMs = 0;
  }

  function startReload(cfg: ResolvedWeaponConfig): void {
    reloading = true;
    reloadRemainingMs = cfg.reloadDurationMs;
    triggerHeld = false;
  }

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
    vz = 0;
    grounded = true;
    sprintIntent = false;
    sprinting = false;
    facing = 0;
    pitch = 0;
    moveX = 0;
    moveY = 0;
    playerHp = MAX_HP;
    playerMaxHp = MAX_HP;
    fireCooldownMs = 0;
    outcome = null;
    activeWeaponId = weaponsTable.defaultWeaponId;
    weaponAmmo = createDefaultWeaponAmmo();
    cancelReload();
    triggerHeld = false;
    recoilPitch = 0;
    recoilYaw = 0;
    shotSpreadBonus = 0;
    score = 0;
    combo = 0;
    maxCombo = 0;
    comboTimerMs = 0;
    hitmarker = null;
    hitmarkerSeq = 0;
    spawnEnemies(runSeed);
  }

  function endGame(result: GameOutcome): void {
    phase = 'game-over';
    outcome = result;
    moveX = 0;
    moveY = 0;
    sprintIntent = false;
    sprinting = false;
    triggerHeld = false;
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

    // S-004 可選欄位驗證（省略時套用安全預設以 100% 相容 S-003 舊檔）
    const nextAmmo = createDefaultWeaponAmmo();
    const savedWeaponIds = new Set<string>();

    if (rawState.weapons !== undefined) {
      if (!Array.isArray(rawState.weapons)) {
        return { ok: false, result: REJECTED };
      }
      for (const rawW of rawState.weapons) {
        if (!isPlainRecord(rawW)) {
          return { ok: false, result: REJECTED };
        }
        if (typeof rawW.weaponId !== 'string' || rawW.weaponId.trim().length === 0) {
          return { ok: false, result: REJECTED };
        }
        if (savedWeaponIds.has(rawW.weaponId)) {
          return { ok: false, result: REJECTED };
        }
        const wCfg = weaponsTable.byId.get(rawW.weaponId);
        if (!wCfg) {
          return { ok: false, result: NOT_FOUND };
        }
        if (
          !isNonNegativeInteger(rawW.ammoInMag) ||
          !isNonNegativeInteger(rawW.reserveAmmo)
        ) {
          return { ok: false, result: REJECTED };
        }
        if (rawW.ammoInMag > wCfg.magazineSize) {
          return { ok: false, result: REJECTED };
        }
        if (
          wCfg.maxReserveAmmo !== undefined &&
          rawW.reserveAmmo > wCfg.maxReserveAmmo
        ) {
          return { ok: false, result: REJECTED };
        }
        savedWeaponIds.add(rawW.weaponId);
        nextAmmo.set(rawW.weaponId, {
          ammoInMag: rawW.ammoInMag,
          reserveAmmo: rawW.reserveAmmo
        });
      }
    }

    let nextActiveWeaponId = weaponsTable.defaultWeaponId;
    if (rawState.activeWeaponId !== undefined) {
      if (
        typeof rawState.activeWeaponId !== 'string' ||
        rawState.activeWeaponId.trim().length === 0
      ) {
        return { ok: false, result: REJECTED };
      }
      if (!weaponsTable.byId.has(rawState.activeWeaponId)) {
        return { ok: false, result: NOT_FOUND };
      }
      if (
        rawState.weapons !== undefined &&
        !savedWeaponIds.has(rawState.activeWeaponId)
      ) {
        return { ok: false, result: REJECTED };
      }
      nextActiveWeaponId = rawState.activeWeaponId;
    }

    let nextScore = 0;
    if (rawState.score !== undefined) {
      if (!isNonNegativeInteger(rawState.score)) {
        return { ok: false, result: REJECTED };
      }
      nextScore = rawState.score;
    }

    let nextCombo = 0;
    if (rawState.combo !== undefined) {
      if (!isNonNegativeInteger(rawState.combo)) {
        return { ok: false, result: REJECTED };
      }
      nextCombo = rawState.combo;
    }

    let nextMaxCombo = nextCombo;
    if (rawState.maxCombo !== undefined) {
      if (
        !isNonNegativeInteger(rawState.maxCombo) ||
        rawState.maxCombo < nextCombo
      ) {
        return { ok: false, result: REJECTED };
      }
      nextMaxCombo = rawState.maxCombo;
    }

    let nextComboTimerMs = 0;
    if (rawState.comboTimerMs !== undefined) {
      if (
        !isFiniteNumber(rawState.comboTimerMs) ||
        rawState.comboTimerMs < 0
      ) {
        return { ok: false, result: REJECTED };
      }
      nextComboTimerMs = rawState.comboTimerMs;
    }

    let nextVz = 0;
    if (rawState.playerVz !== undefined) {
      if (!isFiniteNumber(rawState.playerVz)) {
        return { ok: false, result: REJECTED };
      }
      nextVz = rawState.playerVz;
    }

    let nextGrounded = p.z <= EYE_HEIGHT + COOLDOWN_EPSILON;
    if (rawState.grounded !== undefined) {
      if (typeof rawState.grounded !== 'boolean') {
        return { ok: false, result: REJECTED };
      }
      nextGrounded = rawState.grounded;
    }

    let nextSprinting = false;
    if (rawState.sprinting !== undefined) {
      if (typeof rawState.sprinting !== 'boolean') {
        return { ok: false, result: REJECTED };
      }
      nextSprinting = rawState.sprinting;
    }

    return {
      ok: true,
      value: {
        seed: rawState.seed >>> 0,
        tick: rawState.tick,
        x: p.x,
        y: p.y,
        z: p.z,
        vz: nextVz,
        grounded: nextGrounded,
        sprinting: nextSprinting,
        facing: normalizeAngle(p.facing),
        pitch: clamp(p.pitch, -PITCH_LIMIT, PITCH_LIMIT),
        playerHp: p.hp,
        playerMaxHp: p.maxHp,
        fireCooldownMs: rawState.fireCooldownMs,
        enemies: nextEnemies,
        activeWeaponId: nextActiveWeaponId,
        weaponAmmo: nextAmmo,
        score: nextScore,
        combo: nextCombo,
        maxCombo: nextMaxCombo,
        comboTimerMs: nextComboTimerMs
      }
    };
  }

  function integratePlayer(): void {
    const isMoving = moveX !== 0 || moveY !== 0;
    sprinting = sprintIntent && isMoving && !reloading;

    if (isMoving) {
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
      const speed = sprinting ? moveSpeed * SPRINT_SPEED_MULTIPLIER : moveSpeed;
      x += dx * speed * fixedStepSeconds;
      y += dy * speed * fixedStepSeconds;
    }

    // 垂直跳躍與重力（核心 z 軸；地面眼睛高度為 EYE_HEIGHT）
    if (!grounded || vz !== 0 || z > EYE_HEIGHT) {
      vz -= GRAVITY * fixedStepSeconds;
      z += vz * fixedStepSeconds;
      if (z <= EYE_HEIGHT) {
        z = EYE_HEIGHT;
        vz = 0;
        grounded = true;
      } else {
        grounded = false;
      }
    }
  }

  function integrateWeaponAndHudTimers(): void {
    // 換彈倒數
    if (reloading) {
      reloadRemainingMs = decrementCooldown(reloadRemainingMs, fixedStepMs);
      if (reloadRemainingMs <= 0) {
        const cfg = getActiveWeaponConfig();
        const ammo = getActiveWeaponAmmo();
        const needed = cfg.magazineSize - ammo.ammoInMag;
        const loaded = Math.min(needed, ammo.reserveAmmo);
        ammo.ammoInMag += loaded;
        ammo.reserveAmmo -= loaded;
        cancelReload();
      }
    }

    // 後座力與擴散回正
    recoilPitch = moveTowardZero(
      recoilPitch,
      RECOIL_PITCH_RECOVERY_PER_SEC * fixedStepSeconds
    );
    recoilYaw = moveTowardZero(
      recoilYaw,
      RECOIL_YAW_RECOVERY_PER_SEC * fixedStepSeconds
    );
    shotSpreadBonus = moveTowardZero(
      shotSpreadBonus,
      SPREAD_RECOVERY_PER_SEC * fixedStepSeconds
    );

    // 連擊計時器
    if (comboTimerMs > 0) {
      comboTimerMs = decrementCooldown(comboTimerMs, fixedStepMs);
      if (comboTimerMs === 0) {
        combo = 0;
      }
    }

    // 命中標記計時器（過期時同步清除敵人瞬態 lastHitZone，確保存讀檔快照一致）
    if (hitmarker !== null) {
      const nextRem = decrementCooldown(hitmarker.remainingMs, fixedStepMs);
      if (nextRem > 0) {
        hitmarker = Object.freeze({
          kind: hitmarker.kind,
          remainingMs: nextRem,
          seq: hitmarker.seq
        });
      } else {
        hitmarker = null;
        for (const enemy of enemies) {
          enemy.lastHitZone = undefined;
        }
      }
    }

    // 連發武器持續按住扳機時依射速自動開火
    if (triggerHeld && !reloading && fireCooldownMs <= 0) {
      const cfg = getActiveWeaponConfig();
      const ammo = getActiveWeaponAmmo();
      if (cfg.fireMode === 'auto') {
        if (ammo.ammoInMag > 0) {
          executeShot(cfg, ammo);
        } else if (ammo.reserveAmmo > 0) {
          startReload(cfg);
        } else {
          triggerHeld = false;
        }
      } else {
        triggerHeld = false;
      }
    }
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
    integrateWeaponAndHudTimers();
    if (phase !== 'playing') return;
    integrateEnemies();
  }

  function executeShot(
    cfg: ResolvedWeaponConfig,
    ammo: WeaponAmmoState
  ): void {
    // 依 (seed, tick, ammoInMag) 派生決定性單發 RNG，確保存讀檔前後完全一致。
    const shotSeed =
      ((seed ^ Math.imul(tick + 1, 2654435761)) + ammo.ammoInMag * 1013904223) >>>
      0;
    const shotRng = createRng(shotSeed);

    const spread = computeEffectiveSpread(cfg);
    let spreadYaw = 0;
    let spreadPitch = 0;
    if (spread > 0) {
      const angle = shotRng.next() * TWO_PI;
      const radius = Math.sqrt(shotRng.next()) * spread;
      spreadYaw = Math.cos(angle) * radius;
      spreadPitch = Math.sin(angle) * radius;
    }

    const aimFacing = facing + recoilYaw + spreadYaw;
    const aimPitch = clamp(
      pitch + recoilPitch + spreadPitch,
      -PITCH_LIMIT,
      PITCH_LIMIT
    );

    ammo.ammoInMag -= 1;
    fireCooldownMs = cfg.fireCooldownMs;

    // 套用本發後座力與擴散增量
    const yawDir = shotRng.next() < 0.5 ? -1 : 1;
    recoilPitch = Math.min(MAX_RECOIL_PITCH, recoilPitch + cfg.recoilPitch);
    recoilYaw = clamp(
      recoilYaw + yawDir * cfg.recoilYaw,
      -MAX_RECOIL_YAW,
      MAX_RECOIL_YAW
    );
    shotSpreadBonus = Math.min(
      cfg.spreadMax - cfg.spreadBase,
      shotSpreadBonus + cfg.spreadPerShot
    );

    // 彈匣打空且有備彈時自動換彈
    if (ammo.ammoInMag === 0 && ammo.reserveAmmo > 0) {
      startReload(cfg);
    }

    const cosPitch = Math.cos(aimPitch);
    const dx = Math.cos(aimFacing) * cosPitch;
    const dy = Math.sin(aimFacing) * cosPitch;
    const dz = Math.sin(aimPitch);

    let hitEnemy: ActiveEnemy | null = null;
    let hitIndex = -1;
    let hitZone: HitZone = 'body';
    let closestT = Infinity;

    for (let i = 0; i < enemies.length; i += 1) {
      const enemy = enemies[i]!;
      const headRadius = Math.min(enemy.radius, ENEMY_HEAD_RADIUS);
      const tHead = intersectRaySphere(
        x,
        y,
        z,
        dx,
        dy,
        dz,
        enemy.x,
        enemy.y,
        enemy.z + enemy.headHeight,
        headRadius
      );
      const tBody = intersectRayVerticalCylinder(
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

      let enemyT: number | null = null;
      let zone: HitZone = 'body';
      if (tHead !== null && tHead <= cfg.range) {
        enemyT = tBody !== null ? Math.min(tHead, tBody) : tHead;
        zone = 'head';
      } else if (tBody !== null && tBody <= cfg.range) {
        enemyT = tBody;
        zone = 'body';
      }

      if (enemyT !== null && enemyT < closestT) {
        closestT = enemyT;
        hitEnemy = enemy;
        hitIndex = i;
        hitZone = zone;
      }
    }

    if (!hitEnemy) {
      events.emit('player.fired', { hit: false, weaponId: cfg.id });
      return;
    }

    const headshot = hitZone === 'head';
    hitEnemy.lastHitZone = hitZone;

    combo += 1;
    if (combo > maxCombo) maxCombo = combo;
    comboTimerMs = COMBO_WINDOW_MS;

    const damage = Math.max(
      1,
      Math.round(cfg.damage * (headshot ? cfg.headshotMultiplier : 1))
    );
    const hitScore = (headshot ? SCORE_HEADSHOT_HIT : SCORE_BODY_HIT) * combo;
    score += hitScore;

    hitEnemy.hp = Math.max(0, hitEnemy.hp - damage);
    const defeated = hitEnemy.hp === 0;
    const killScore = defeated
      ? (headshot ? SCORE_HEADSHOT_KILL_BONUS : SCORE_KILL_BONUS) * combo
      : 0;
    score += killScore;

    hitmarkerSeq += 1;
    const markerKind: HitmarkerKind = defeated
      ? 'kill'
      : headshot
        ? 'headshot'
        : 'hit';
    hitmarker = Object.freeze({
      kind: markerKind,
      remainingMs: HITMARKER_DURATION_MS,
      seq: hitmarkerSeq
    });

    events.emit('player.fired', {
      hit: true,
      instanceId: hitEnemy.instanceId,
      weaponId: cfg.id,
      headshot,
      hitZone
    });

    events.emit('enemy.damaged', {
      instanceId: hitEnemy.instanceId,
      enemyId: hitEnemy.enemyId,
      damage,
      hp: hitEnemy.hp,
      maxHp: hitEnemy.maxHp,
      headshot,
      hitZone,
      critical: headshot,
      weaponId: cfg.id,
      scoreAwarded: hitScore,
      combo
    });

    if (defeated) {
      enemies.splice(hitIndex, 1);
      events.emit('enemy.defeated', {
        enemyId: hitEnemy.enemyId,
        x: hitEnemy.x,
        y: hitEnemy.y,
        z: hitEnemy.z,
        instanceId: hitEnemy.instanceId,
        headshot,
        hitZone,
        weaponId: cfg.id,
        scoreAwarded: killScore,
        combo
      });
      if (enemies.length === 0) {
        endGame('won');
      }
    }
  }

  function handleFire(rawTrigger: unknown): CommandResult {
    if (phase !== 'playing') return INVALID_STATE;
    if (rawTrigger !== undefined && !isValidFireTrigger(rawTrigger)) {
      return REJECTED;
    }
    const trigger: FireTrigger = rawTrigger ?? 'press';

    if (trigger === 'release') {
      triggerHeld = false;
      return OK;
    }

    const cfg = getActiveWeaponConfig();
    const ammo = getActiveWeaponAmmo();

    if (trigger === 'hold') {
      if (cfg.fireMode !== 'auto') {
        triggerHeld = false;
        return REJECTED;
      }
      if (reloading) {
        triggerHeld = false;
        return REJECTED;
      }
      triggerHeld = true;
      if (fireCooldownMs > 0) {
        return OK;
      }
      if (ammo.ammoInMag <= 0) {
        if (ammo.reserveAmmo > 0) {
          startReload(cfg);
        } else {
          triggerHeld = false;
        }
        return REJECTED;
      }
      executeShot(cfg, ammo);
      return OK;
    }

    // trigger === 'press'
    if (reloading) return REJECTED;
    if (fireCooldownMs > 0) return REJECTED;
    if (ammo.ammoInMag <= 0) {
      if (ammo.reserveAmmo > 0) {
        startReload(cfg);
      }
      return REJECTED;
    }

    executeShot(cfg, ammo);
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
        triggerHeld = false;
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
        vz = next.vz;
        grounded = next.grounded;
        sprintIntent = next.sprinting;
        sprinting = next.sprinting;
        facing = next.facing;
        pitch = next.pitch;
        moveX = 0;
        moveY = 0;
        playerHp = next.playerHp;
        playerMaxHp = next.playerMaxHp;
        fireCooldownMs = next.fireCooldownMs;
        enemies = next.enemies;
        activeWeaponId = next.activeWeaponId;
        weaponAmmo = next.weaponAmmo;
        cancelReload();
        triggerHeld = false;
        recoilPitch = 0;
        recoilYaw = 0;
        shotSpreadBonus = 0;
        score = next.score;
        combo = next.combo;
        maxCombo = next.maxCombo;
        comboTimerMs = next.comboTimerMs;
        hitmarker = null;
        hitmarkerSeq = 0;
        outcome = null;
        phase = 'playing';
        return OK;
      }
      case 'player.move': {
        if (phase !== 'playing') return INVALID_STATE;
        if (!Number.isFinite(command.x) || !Number.isFinite(command.y)) {
          return REJECTED;
        }
        if (
          command.sprint !== undefined &&
          typeof command.sprint !== 'boolean'
        ) {
          return REJECTED;
        }
        if (command.jump !== undefined && typeof command.jump !== 'boolean') {
          return REJECTED;
        }
        moveX = clamp(command.x, -1, 1);
        moveY = clamp(command.y, -1, 1);
        if (command.sprint !== undefined) {
          sprintIntent = command.sprint;
        }
        sprinting = sprintIntent && (moveX !== 0 || moveY !== 0) && !reloading;
        if (command.jump === true && grounded) {
          vz = JUMP_VELOCITY;
          grounded = false;
        }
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
        return handleFire(command.trigger);
      case 'player.switchWeapon': {
        if (phase !== 'playing') return INVALID_STATE;
        if (
          typeof command.weaponId !== 'string' ||
          !weaponsTable.byId.has(command.weaponId)
        ) {
          return NOT_FOUND;
        }
        if (command.weaponId === activeWeaponId) {
          return OK;
        }
        cancelReload();
        triggerHeld = false;
        activeWeaponId = command.weaponId;
        recoilPitch = 0;
        recoilYaw = 0;
        shotSpreadBonus = 0;
        fireCooldownMs = 0;
        return OK;
      }
      case 'player.reload': {
        if (phase !== 'playing') return INVALID_STATE;
        if (reloading) return REJECTED;
        const cfg = getActiveWeaponConfig();
        const ammo = getActiveWeaponAmmo();
        if (ammo.ammoInMag >= cfg.magazineSize || ammo.reserveAmmo <= 0) {
          return REJECTED;
        }
        startReload(cfg);
        return OK;
      }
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
    while (
      phase === 'playing' &&
      accumulatorMs >= fixedStepMs &&
      steps < maxSteps
    ) {
      accumulatorMs -= fixedStepMs;
      integrate();
      steps += 1;
    }
    if (phase === 'playing' && accumulatorMs >= fixedStepMs) {
      // 超過補算上限：丟棄積壓時間，避免 spiral of death。
      accumulatorMs %= fixedStepMs;
    }
  }

  function buildWeaponSnapshot(): PlayerWeaponSnapshot {
    const cfg = getActiveWeaponConfig();
    const ammo = getActiveWeaponAmmo();
    const loadout: ReadonlyArray<WeaponSlotSnapshot> = Object.freeze(
      weaponsTable.ordered.map((w) => {
        const wAmmo = weaponAmmo.get(w.id)!;
        return Object.freeze({
          weaponId: w.id,
          slot: w.slot,
          ammoInMag: wAmmo.ammoInMag,
          magazineSize: w.magazineSize,
          reserveAmmo: wAmmo.reserveAmmo
        });
      })
    );
    const reloadProgress = reloading
      ? clamp(1 - reloadRemainingMs / cfg.reloadDurationMs, 0, 1)
      : 0;
    return Object.freeze({
      weaponId: cfg.id,
      fireMode: cfg.fireMode,
      ammoInMag: ammo.ammoInMag,
      magazineSize: cfg.magazineSize,
      reserveAmmo: ammo.reserveAmmo,
      reloading,
      reloadProgress,
      spread: computeEffectiveSpread(cfg),
      recoilPitch,
      recoilYaw,
      loadout
    });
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
          maxHp: enemy.maxHp,
          headHeight: enemy.headHeight,
          ...(enemy.lastHitZone !== undefined
            ? { lastHitZone: enemy.lastHitZone }
            : {})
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
        maxHp: playerMaxHp,
        vz,
        eyeHeight: z,
        grounded,
        sprinting,
        weapon: buildWeaponSnapshot()
      }),
      inventory: Object.freeze([]),
      enemies: frozenEnemies,
      outcome,
      fireCooldownMs,
      score,
      combo,
      comboTimerMs,
      maxCombo,
      hitmarker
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

    const exportedWeapons = weaponsTable.ordered.map((w) => {
      const wAmmo = weaponAmmo.get(w.id)!;
      return Object.freeze({
        weaponId: w.id,
        ammoInMag: wAmmo.ammoInMag,
        reserveAmmo: wAmmo.reserveAmmo
      });
    });
    Object.freeze(exportedWeapons);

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
      enemies: exportedEnemies,
      activeWeaponId,
      weapons: exportedWeapons,
      score,
      combo,
      maxCombo,
      comboTimerMs,
      playerVz: vz,
      grounded,
      sprinting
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
