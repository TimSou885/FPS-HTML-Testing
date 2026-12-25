import {
  BoxGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  Scene,
  SphereGeometry,
  TorusGeometry
} from 'three';
import type {
  EnemyArchetype,
  EnemySnapshot,
  GameSnapshot
} from '../contracts/game';
import type { EnemySilhouette } from '../contracts/schemas';
import { coreToThree } from './coords';

/**
 * S-002 / S-003 / S-004 / S-006 程序化敵人 3D 佔位視覺（依 docs/ART_GUIDE.md 與 ADR-005）。
 * - 支援 EnemySnapshot.visual（silhouette / scale / primaryColor / accentColor / eyeColor），
 *   省略時沿用 S-002 預設深洋紅 #C2185B + 亮粉紅 #FF4FA3 外觀。
 * - 四種佔位輪廓皆共用預建幾何體與顏色快取材質，兼顧手機 60fps 與顯存清理。
 * - 受擊閃白：一般命中 100 ms，爆頭命中 140 ms。
 * - 擊敗回饋：縮小並淡出 200 ms 後移除並釋放獨立克隆材質。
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

const DEFAULT_PRIMARY_COLOR = 0xc2185b;
const DEFAULT_ACCENT_COLOR = 0xff4fa3;

const ARCHETYPE_DEFAULT_SILHOUETTE: Record<EnemyArchetype, EnemySilhouette> = {
  infantry: 'humanoid',
  rusher: 'slim',
  suppressor: 'bulky'
};

function parseHexColor(hex: string | undefined, fallback: number): number {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return fallback;
  return Number.parseInt(hex.slice(1), 16);
}

interface ActiveEntry {
  readonly group: Group;
  readonly body: Mesh;
  readonly head: Mesh;
  readonly ring: Mesh;
  baseBodyMaterial: MeshStandardMaterial;
  baseHeadMaterial: MeshStandardMaterial;
  readonly silhouette: EnemySilhouette;
  visualScale: number;
  lastPhaseIndex: number;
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
  // 共用輪廓幾何體
  const humanoidGeometry = new CapsuleGeometry(1, UNIT_CAPSULE_LENGTH, 6, 12);
  const slimGeometry = new CylinderGeometry(0.65, 0.85, 1, 10);
  const bulkyGeometry = new BoxGeometry(1.75, 1, 1.5);
  const droneGeometry = new OctahedronGeometry(1, 0);

  const headGeometry = new SphereGeometry(HEAD_RADIUS, 12, 10);
  const ringGeometry = new TorusGeometry(1, RING_TUBE, 8, 24);

  const bodyMaterials = new Map<number, MeshStandardMaterial>();
  const accentMaterials = new Map<number, MeshStandardMaterial>();

  function getBodyMaterial(hex: number): MeshStandardMaterial {
    let mat = bodyMaterials.get(hex);
    if (!mat) {
      mat = new MeshStandardMaterial({ color: hex });
      bodyMaterials.set(hex, mat);
    }
    return mat;
  }

  function getAccentMaterial(hex: number): MeshStandardMaterial {
    let mat = accentMaterials.get(hex);
    if (!mat) {
      mat = new MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.35
      });
      accentMaterials.set(hex, mat);
    }
    return mat;
  }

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

  function resolveSilhouette(enemy: EnemySnapshot): EnemySilhouette {
    if (enemy.visual?.silhouette) return enemy.visual.silhouette;
    if (enemy.archetype) return ARCHETYPE_DEFAULT_SILHOUETTE[enemy.archetype];
    return 'humanoid';
  }

  function geometryForSilhouette(silhouette: EnemySilhouette) {
    switch (silhouette) {
      case 'slim':
        return slimGeometry;
      case 'bulky':
        return bulkyGeometry;
      case 'drone':
        return droneGeometry;
      case 'humanoid':
      default:
        return humanoidGeometry;
    }
  }

  function applyBodyScale(
    body: Mesh,
    silhouette: EnemySilhouette,
    radius: number,
    visualScale: number
  ): void {
    const scaledHeight = ENEMY_VISUAL_HEIGHT * visualScale;
    const scaledRadius = radius * visualScale;
    if (silhouette === 'humanoid') {
      body.scale.set(
        scaledRadius,
        scaledHeight / UNIT_CAPSULE_HEIGHT,
        scaledRadius
      );
      body.position.y = scaledHeight / 2;
    } else if (silhouette === 'drone') {
      body.scale.set(scaledRadius, scaledRadius * 1.1, scaledRadius);
      body.position.y = scaledHeight * 0.55;
    } else {
      // slim (Cylinder height=1) & bulky (Box height=1)
      body.scale.set(scaledRadius, scaledHeight, scaledRadius);
      body.position.y = scaledHeight / 2;
    }
  }

  function createEntry(enemy: EnemySnapshot): ActiveEntry {
    const group = new Group();
    const silhouette = resolveSilhouette(enemy);
    const visualScale = enemy.visual?.scale ?? 1;
    const primaryHex = parseHexColor(
      enemy.visual?.primaryColor,
      DEFAULT_PRIMARY_COLOR
    );
    const accentHex = parseHexColor(
      enemy.visual?.accentColor ?? enemy.visual?.eyeColor,
      DEFAULT_ACCENT_COLOR
    );
    const baseBodyMaterial = getBodyMaterial(primaryHex);
    const baseHeadMaterial = getAccentMaterial(accentHex);

    const body = new Mesh(geometryForSilhouette(silhouette), baseBodyMaterial);
    applyBodyScale(body, silhouette, enemy.radius, visualScale);

    const head = new Mesh(headGeometry, baseHeadMaterial);
    head.position.y = enemy.headHeight ?? HEAD_Y * visualScale;
    head.scale.setScalar(visualScale);

    const ring = new Mesh(ringGeometry, baseHeadMaterial);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = RING_TUBE;
    ring.scale.set(enemy.radius, enemy.radius, 1);

    // 維持 children 順序：[0]=body, [1]=head, [2]=ring（與既有單元測試對齊）
    group.add(body, head, ring);
    scene.add(group);

    return {
      group,
      body,
      head,
      ring,
      baseBodyMaterial,
      baseHeadMaterial,
      silhouette,
      visualScale,
      lastPhaseIndex: enemy.phaseIndex ?? 0,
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
    const nextPhaseIndex = enemy.phaseIndex ?? 0;
    const nextScale = enemy.visual?.scale ?? 1;
    if (nextPhaseIndex !== entry.lastPhaseIndex || nextScale !== entry.visualScale) {
      entry.lastPhaseIndex = nextPhaseIndex;
      entry.visualScale = nextScale;
      const primaryHex = parseHexColor(
        enemy.visual?.primaryColor,
        DEFAULT_PRIMARY_COLOR
      );
      const accentHex = parseHexColor(
        enemy.visual?.accentColor ?? enemy.visual?.eyeColor,
        DEFAULT_ACCENT_COLOR
      );
      entry.baseBodyMaterial = getBodyMaterial(primaryHex);
      entry.baseHeadMaterial = getAccentMaterial(accentHex);
      entry.head.scale.setScalar(entry.visualScale);
      entry.ring.material = entry.baseHeadMaterial;
      if (entry.flashRemainingMs <= 0) {
        entry.body.material = entry.baseBodyMaterial;
        entry.head.material = entry.baseHeadMaterial;
      }
    }
    const pos = coreToThree(enemy.x, enemy.y, enemy.z);
    entry.group.position.set(pos.x, pos.y, pos.z);
    applyBodyScale(entry.body, entry.silhouette, enemy.radius, entry.visualScale);
    entry.head.position.y = enemy.headHeight ?? HEAD_Y * entry.visualScale;
    entry.ring.scale.set(enemy.radius, enemy.radius, 1);
  }

  function setFlash(
    entry: ActiveEntry,
    flashing: boolean,
    headshot: boolean
  ): void {
    if (!flashing) {
      entry.body.material = entry.baseBodyMaterial;
      entry.head.material = entry.baseHeadMaterial;
      entry.headshotFlash = false;
      return;
    }
    entry.body.material = flashMaterial;
    entry.head.material = headshot ? headshotFlashMaterial : flashMaterial;
    entry.headshotFlash = headshot;
  }

  function startDefeat(entry: ActiveEntry): void {
    const fadeMaterial = entry.baseBodyMaterial.clone();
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
    humanoidGeometry.dispose();
    slimGeometry.dispose();
    bulkyGeometry.dispose();
    droneGeometry.dispose();
    headGeometry.dispose();
    ringGeometry.dispose();
    for (const mat of bodyMaterials.values()) mat.dispose();
    bodyMaterials.clear();
    for (const mat of accentMaterials.values()) mat.dispose();
    accentMaterials.clear();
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
      return (
        entry !== undefined && entry.flashRemainingMs > 0 && entry.headshotFlash
      );
    },
    dispose
  };
}
