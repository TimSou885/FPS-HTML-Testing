import {
  CapsuleGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Scene,
  SphereGeometry,
  TorusGeometry
} from 'three';
import type { EnemySnapshot, GameSnapshot } from '../contracts/game';
import { coreToThree } from './coords';

/**
 * S-002 / S-003 / S-004 程序化敵人 3D 佔位視覺（依 docs/ART_GUIDE.md）。
 * - 軀幹：CapsuleGeometry 深洋紅 #C2185B，水平半徑嚴格對齊 EnemySnapshot.radius。
 * - 頭部標記：SphereGeometry 亮粉紅 #FF4FA3（含少量 emissive），高度對齊 EnemySnapshot.headHeight。
 * - 底座環：TorusGeometry 亮粉紅 #FF4FA3，半徑對齊 EnemySnapshot.radius。
 * - 受擊閃白：一般命中切換閃白材質（#FFFFFF / emissive #FFF36A），持續 100 ms；
 *   爆頭命中（lastHitZone === 'head'）頭部切換高明度金黃閃爍材質（#FFF36A），持續 140 ms。
 * - 擊敗回饋：縮小並淡出 200 ms 後移除並釋放獨立克隆材質。
 * - S-003：重開、讀檔或階段重置時立即清空活動與擊敗殘影並釋放資源，paused 階段凍結視覺計時。
 */

export const ENEMY_VISUAL_HEIGHT = 1.7;
export const ENEMY_HIT_FLASH_MS = 100;
export const ENEMY_HEADSHOT_FLASH_MS = 140;
export const ENEMY_DEFEAT_DURATION_MS = 200;

const UNIT_CAPSULE_LENGTH = 0.85;
const UNIT_CAPSULE_HEIGHT = UNIT_CAPSULE_LENGTH + 2;
const HEAD_RADIUS = 0.28;
const HEAD_Y = ENEMY_VISUAL_HEIGHT - HEAD_RADIUS * 0.8;
const RING_TUBE = 0.06;
/** 單幀正常補算上限為 5 步；超過此值視為讀檔或外部跳轉，直接清空重建。 */
const MAX_CONTINUOUS_TICK_JUMP = 10;

interface ActiveEntry {
  readonly group: Group;
  readonly body: Mesh;
  readonly head: Mesh;
  readonly ring: Mesh;
  lastHp: number;
  flashRemainingMs: number;
  headshotFlash: boolean;
}

interface DyingEntry {
  readonly group: Group;
  readonly fadeMaterial: MeshStandardMaterial;
  elapsedMs: number;
}

export interface EnemyVisuals {
  sync(snapshot: GameSnapshot, frameDeltaMs: number): void;
  reset(): void;
  activeCount(): number;
  dyingCount(): number;
  isFlashing(instanceId: string): boolean;
  isHeadshotFlashing(instanceId: string): boolean;
  dispose(): void;
}

export function createEnemyVisuals(scene: Scene): EnemyVisuals {
  const bodyGeometry = new CapsuleGeometry(1, UNIT_CAPSULE_LENGTH, 6, 12);
  const headGeometry = new SphereGeometry(HEAD_RADIUS, 12, 10);
  const ringGeometry = new TorusGeometry(1, RING_TUBE, 8, 24);

  const bodyMaterial = new MeshStandardMaterial({ color: 0xc2185b });
  const headMaterial = new MeshStandardMaterial({
    color: 0xff4fa3,
    emissive: 0xff4fa3,
    emissiveIntensity: 0.35
  });
  const ringMaterial = new MeshStandardMaterial({
    color: 0xff4fa3,
    emissive: 0xff4fa3,
    emissiveIntensity: 0.25
  });
  const flashMaterial = new MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff36a,
    emissiveIntensity: 0.7
  });
  const headshotFlashMaterial = new MeshStandardMaterial({
    color: 0xfff36a,
    emissive: 0xfff36a,
    emissiveIntensity: 1.0
  });

  const active = new Map<string, ActiveEntry>();
  const dying: DyingEntry[] = [];
  let lastTick = -1;
  let lastPhase: GameSnapshot['phase'] | null = null;
  let disposed = false;

  function createEntry(enemy: EnemySnapshot): ActiveEntry {
    const group = new Group();

    const body = new Mesh(bodyGeometry, bodyMaterial);
    body.scale.set(
      enemy.radius,
      ENEMY_VISUAL_HEIGHT / UNIT_CAPSULE_HEIGHT,
      enemy.radius
    );
    body.position.y = ENEMY_VISUAL_HEIGHT / 2;

    const head = new Mesh(headGeometry, headMaterial);
    head.position.y = enemy.headHeight ?? HEAD_Y;

    const ring = new Mesh(ringGeometry, ringMaterial);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = RING_TUBE;
    ring.scale.set(enemy.radius, enemy.radius, 1);

    group.add(body, head, ring);
    scene.add(group);

    return {
      group,
      body,
      head,
      ring,
      lastHp: enemy.hp,
      flashRemainingMs: 0,
      headshotFlash: false
    };
  }

  function clearDying(): void {
    for (const entry of dying.splice(0)) {
      scene.remove(entry.group);
      entry.fadeMaterial.dispose();
    }
  }

  function clearActive(): void {
    for (const entry of active.values()) {
      scene.remove(entry.group);
    }
    active.clear();
  }

  function reset(): void {
    if (disposed) return;
    clearActive();
    clearDying();
    lastTick = -1;
    lastPhase = null;
  }

  function applyPositionAndRadius(
    entry: ActiveEntry,
    enemy: EnemySnapshot
  ): void {
    const pos = coreToThree(enemy.x, enemy.y, enemy.z);
    entry.group.position.set(pos.x, pos.y, pos.z);
    entry.body.scale.set(
      enemy.radius,
      ENEMY_VISUAL_HEIGHT / UNIT_CAPSULE_HEIGHT,
      enemy.radius
    );
    entry.head.position.y = enemy.headHeight ?? HEAD_Y;
    entry.ring.scale.set(enemy.radius, enemy.radius, 1);
  }

  function setFlash(
    entry: ActiveEntry,
    flashing: boolean,
    headshot: boolean
  ): void {
    if (!flashing) {
      entry.body.material = bodyMaterial;
      entry.head.material = headMaterial;
      entry.headshotFlash = false;
      return;
    }
    entry.body.material = flashMaterial;
    entry.head.material = headshot ? headshotFlashMaterial : flashMaterial;
    entry.headshotFlash = headshot;
  }

  function startDefeat(entry: ActiveEntry): void {
    const fadeMaterial = bodyMaterial.clone();
    fadeMaterial.transparent = true;
    fadeMaterial.opacity = 1;
    entry.body.material = fadeMaterial;
    entry.head.material = fadeMaterial;
    entry.ring.material = fadeMaterial;
    dying.push({
      group: entry.group,
      fadeMaterial,
      elapsedMs: 0
    });
  }

  function updateDying(dtMs: number): void {
    for (let i = dying.length - 1; i >= 0; i -= 1) {
      const entry = dying[i]!;
      entry.elapsedMs += dtMs;
      const progress = Math.min(1, entry.elapsedMs / ENEMY_DEFEAT_DURATION_MS);
      if (progress >= 1) {
        scene.remove(entry.group);
        entry.fadeMaterial.dispose();
        dying.splice(i, 1);
      } else {
        const scale = Math.max(0.01, 1 - progress);
        entry.group.scale.setScalar(scale);
        entry.group.rotation.z = progress * 0.6;
        entry.fadeMaterial.opacity = 1 - progress;
      }
    }
  }

  function sync(snapshot: GameSnapshot, frameDeltaMs: number): void {
    if (disposed) return;
    const rawDtMs =
      Number.isFinite(frameDeltaMs) && frameDeltaMs > 0 ? frameDeltaMs : 0;
    const dtMs = snapshot.phase === 'paused' ? 0 : rawDtMs;

    const isPhaseRestartOrLoad =
      lastPhase !== null &&
      (lastPhase === 'title' || lastPhase === 'game-over') &&
      snapshot.phase === 'playing';
    const isTickDiscontinuity =
      lastTick >= 0 &&
      (snapshot.tick < lastTick ||
        snapshot.tick - lastTick > MAX_CONTINUOUS_TICK_JUMP);
    const isTitleReset =
      snapshot.phase === 'title' && (active.size > 0 || dying.length > 0);

    // 重開、讀檔或切回主選單時立即清空，不播放假擊敗殘影或殘留閃白。
    if (isPhaseRestartOrLoad || isTickDiscontinuity || isTitleReset) {
      clearActive();
      clearDying();
    }
    lastTick = snapshot.tick;
    lastPhase = snapshot.phase;

    const enemies = snapshot.enemies ?? [];
    const seen = new Set<string>();

    for (const enemy of enemies) {
      seen.add(enemy.instanceId);
      let entry = active.get(enemy.instanceId);
      if (!entry) {
        entry = createEntry(enemy);
        active.set(enemy.instanceId, entry);
      } else if (enemy.hp < entry.lastHp) {
        const isHeadshot = enemy.lastHitZone === 'head';
        entry.flashRemainingMs = isHeadshot
          ? ENEMY_HEADSHOT_FLASH_MS
          : ENEMY_HIT_FLASH_MS;
        setFlash(entry, true, isHeadshot);
      } else if (enemy.hp > entry.lastHp && entry.flashRemainingMs > 0) {
        entry.flashRemainingMs = 0;
        setFlash(entry, false, false);
      }
      entry.lastHp = enemy.hp;

      if (entry.flashRemainingMs > 0 && dtMs > 0) {
        entry.flashRemainingMs = Math.max(0, entry.flashRemainingMs - dtMs);
        if (entry.flashRemainingMs === 0) {
          setFlash(entry, false, false);
        }
      }

      applyPositionAndRadius(entry, enemy);
    }

    for (const [instanceId, entry] of active.entries()) {
      if (!seen.has(instanceId)) {
        active.delete(instanceId);
        startDefeat(entry);
      }
    }

    if (dtMs > 0) {
      updateDying(dtMs);
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    clearActive();
    clearDying();
    bodyGeometry.dispose();
    headGeometry.dispose();
    ringGeometry.dispose();
    bodyMaterial.dispose();
    headMaterial.dispose();
    ringMaterial.dispose();
    flashMaterial.dispose();
    headshotFlashMaterial.dispose();
  }

  return {
    sync,
    reset,
    activeCount: () => active.size,
    dyingCount: () => dying.length,
    isFlashing: (instanceId: string) =>
      (active.get(instanceId)?.flashRemainingMs ?? 0) > 0,
    isHeadshotFlashing: (instanceId: string) => {
      const entry = active.get(instanceId);
      return entry !== undefined && entry.flashRemainingMs > 0 && entry.headshotFlash;
    },
    dispose
  };
}
