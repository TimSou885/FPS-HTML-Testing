import {
  AmbientLight,
  BoxGeometry,
  Color,
  DirectionalLight,
  GridHelper,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  WebGLRenderer
} from 'three';
import type { GameSnapshot } from '../contracts/game';
import { firstPersonCameraPose, interpolateSnapshots } from './coords';
import { createCoverVisuals, type CoverVisuals } from './cover-visuals';
import { createPickupVisuals, type PickupVisuals } from './pickup-visuals';
import { createEnemyVisuals, type EnemyVisuals } from './enemy-visuals';

/**
 * 第一人稱 3D 渲染（S-001 鏡頭與場地 + S-002 程序化敵人）。
 * 只讀 Snapshot，可插值，不修改核心。
 * 佔位外觀全部使用 Three.js 內建幾何體（docs/ART_GUIDE.md），不載入素材檔。
 */

/** 渲染所需的最小核心介面；interpolationAlpha 為選用。 */
export interface RenderSource {
  snapshot(): GameSnapshot;
  step(deltaMs: number): void;
  interpolationAlpha?(): number;
}

export type FirstPersonStatus =
  | 'idle'
  | 'running'
  | 'context-lost'
  | 'unsupported'
  | 'disposed';

export interface FirstPersonViewOptions {
  /** 渲染畫布會附加到此元素。 */
  readonly container: HTMLElement;
  readonly session: RenderSource;
  /** 裝置像素比上限，手機預設 2。 */
  readonly maxPixelRatio?: number;
  /** 單幀最大時間差（毫秒），防止分頁恢復時一次補算過多。 */
  readonly maxFrameDeltaMs?: number;
  readonly onStatusChange?: (status: FirstPersonStatus) => void;
}

export interface FirstPersonView {
  readonly canvas: HTMLCanvasElement;
  status(): FirstPersonStatus;
  start(): void;
  stop(): void;
  resize(): void;
  /** 重開或讀檔後立即重置插值歷史與敵人視覺狀態，避免殘影與跨瞬移插值。 */
  reset(): void;
  dispose(): void;
}

const MAX_FRAME_DELTA_MS = 250;

function supportsWebGL2(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

interface PlaceholderScene {
  readonly scene: Scene;
  setReferenceBoxesVisible(visible: boolean): void;
  dispose(): void;
}

/** 【佔位】地面、網格、參考箱與燈光。 */
function buildPlaceholderScene(): PlaceholderScene {
  const scene = new Scene();
  scene.background = new Color(0x87a7c7);

  const groundGeometry = new PlaneGeometry(80, 80);
  const groundMaterial = new MeshStandardMaterial({ color: 0x6b8f5a });
  const ground = new Mesh(groundGeometry, groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const grid = new GridHelper(80, 80, 0x2f4f2f, 0x557755);
  grid.position.y = 0.01;
  scene.add(grid);

  const boxGeometry = new BoxGeometry(1, 1, 1);
  const boxMaterials = [
    new MeshStandardMaterial({ color: 0xc26b4a }),
    new MeshStandardMaterial({ color: 0x4a6fc2 }),
    new MeshStandardMaterial({ color: 0xc2b14a })
  ];
  // 核心座標 (x, y) → Three.js (x, -y)。放在前方與兩側作深度、轉向參照。
  const boxes: ReadonlyArray<readonly [number, number, number, number]> = [
    [6, 0, 1.5, 0],
    [4, 5, 2, 1],
    [3, -6, 1, 2],
    [-5, 2, 3, 1],
    [-3, -4, 1.2, 0]
  ];
  const boxMeshes: Mesh[] = [];
  for (const [cx, cy, size, materialIndex] of boxes) {
    const mesh = new Mesh(boxGeometry, boxMaterials[materialIndex] ?? boxMaterials[0]);
    mesh.scale.setScalar(size);
    mesh.position.set(cx, size / 2, -cy);
    scene.add(mesh);
    boxMeshes.push(mesh);
  }

  const hemi = new HemisphereLight(0xddeeff, 0x445533, 1.2);
  const sun = new DirectionalLight(0xffffff, 1.6);
  sun.position.set(5, 10, 4);
  const ambient = new AmbientLight(0xffffff, 0.2);
  scene.add(hemi, sun, ambient);

  return {
    scene,
    setReferenceBoxesVisible(visible: boolean) {
      for (const mesh of boxMeshes) {
        mesh.visible = visible;
      }
    },
    dispose() {
      scene.clear();
      groundGeometry.dispose();
      groundMaterial.dispose();
      grid.dispose();
      boxGeometry.dispose();
      for (const material of boxMaterials) material.dispose();
      hemi.dispose();
      sun.dispose();
      ambient.dispose();
    }
  };
}

export function createFirstPersonView(
  options: FirstPersonViewOptions
): FirstPersonView {
  const { container, session } = options;
  const maxPixelRatio = options.maxPixelRatio ?? 2;
  const maxFrameDeltaMs = options.maxFrameDeltaMs ?? MAX_FRAME_DELTA_MS;

  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);

  let status: FirstPersonStatus = 'idle';
  const setStatus = (next: FirstPersonStatus) => {
    if (status === next) return;
    status = next;
    options.onStatusChange?.(next);
  };

  const cleanups: Array<() => void> = [];
  const listen = <T extends EventTarget>(
    target: T,
    type: string,
    handler: EventListenerOrEventListenerObject,
    opts?: AddEventListenerOptions
  ) => {
    target.addEventListener(type, handler, opts);
    cleanups.push(() => target.removeEventListener(type, handler, opts));
  };

  let renderer: WebGLRenderer | null = null;
  let placeholder: PlaceholderScene | null = null;
  let enemyVisuals: EnemyVisuals | null = null;
  let coverVisuals: CoverVisuals | null = null;
  let pickupVisuals: PickupVisuals | null = null;
  let camera: PerspectiveCamera | null = null;
  let running = false;
  let rafId = 0;
  let lastTimeMs: number | null = null;
  let previous: GameSnapshot | null = null;
  let current: GameSnapshot = session.snapshot();

  const resize = () => {
    if (!renderer || !camera) return;
    const width = Math.max(1, container.clientWidth || canvas.clientWidth || 1);
    const height = Math.max(1, container.clientHeight || canvas.clientHeight || 1);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };

  const readAlpha = (): number => {
    const alpha = session.interpolationAlpha?.();
    return typeof alpha === 'number' && Number.isFinite(alpha) ? alpha : 1;
  };

  const draw = (frameDeltaMs: number) => {
    if (!renderer || !camera || !placeholder || status === 'context-lost') return;
    const latest = session.snapshot();
    if (
      latest.phase !== current.phase ||
      latest.tick < current.tick ||
      latest.tick > current.tick + 1
    ) {
      previous = null;
      current = latest;
    } else if (latest !== current && latest.tick !== current.tick) {
      previous = current;
      current = latest;
    } else {
      current = latest;
    }
    const view =
      previous === null
        ? current
        : interpolateSnapshots(previous, current, readAlpha());
    placeholder.setReferenceBoxesVisible(!(view.covers && view.covers.length > 0));
    coverVisuals?.sync(view);
    pickupVisuals?.sync(view.pickups, view.tick);
    enemyVisuals?.sync(view, frameDeltaMs);
    const pose = firstPersonCameraPose(view.player);
    camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    renderer.render(placeholder.scene, camera);
  };

  const frame = (nowMs: number) => {
    if (!running) return;
    rafId = requestAnimationFrame(frame);
    if (document.hidden) {
      lastTimeMs = null;
      return;
    }
    const delta = lastTimeMs === null ? 0 : Math.min(nowMs - lastTimeMs, maxFrameDeltaMs);
    lastTimeMs = nowMs;
    if (delta > 0) session.step(delta);
    draw(delta);
  };

  const stopLoop = () => {
    running = false;
    if (rafId !== 0) cancelAnimationFrame(rafId);
    rafId = 0;
    lastTimeMs = null;
  };

  const startLoop = () => {
    if (running || status === 'disposed' || status === 'unsupported') return;
    running = true;
    lastTimeMs = null;
    rafId = requestAnimationFrame(frame);
  };

  if (!supportsWebGL2()) {
    setStatus('unsupported');
  } else {
    try {
      renderer = new WebGLRenderer({ canvas, antialias: true });
      placeholder = buildPlaceholderScene();
      enemyVisuals = createEnemyVisuals(placeholder.scene);
      coverVisuals = createCoverVisuals(placeholder.scene);
      pickupVisuals = createPickupVisuals(placeholder.scene);
      camera = new PerspectiveCamera(75, 1, 0.1, 200);
      camera.rotation.order = 'YXZ';
    } catch {
      coverVisuals?.dispose();
      coverVisuals = null;
      (pickupVisuals as PickupVisuals | null)?.dispose();
      pickupVisuals = null;
      enemyVisuals?.dispose();
      enemyVisuals = null;
      renderer?.dispose();
      renderer = null;
      placeholder?.dispose();
      placeholder = null;
      setStatus('unsupported');
    }
  }

  if (renderer) {
    listen(canvas, 'webglcontextlost', (event) => {
      event.preventDefault();
      stopLoop();
      setStatus('context-lost');
    });
    listen(canvas, 'webglcontextrestored', () => {
      if (status === 'disposed') return;
      setStatus('idle');
      resize();
      startLoop();
      setStatus('running');
    });
    listen(document, 'visibilitychange', () => {
      // 分頁恢復時重設時間基準，避免一次補算大量步長。
      lastTimeMs = null;
    });
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => resize());
      observer.observe(container);
      cleanups.push(() => observer.disconnect());
    } else {
      listen(window, 'resize', () => resize());
    }
    resize();
  }

  return {
    canvas,
    status: () => status,
    start() {
      if (!renderer || status === 'disposed' || status === 'unsupported') return;
      if (status === 'context-lost') return;
      startLoop();
      setStatus('running');
    },
    stop() {
      stopLoop();
      if (status === 'running') setStatus('idle');
    },
    resize,
    reset() {
      if (status === 'disposed') return;
      previous = null;
      current = session.snapshot();
      lastTimeMs = null;
      coverVisuals?.reset();
      pickupVisuals?.reset();
      enemyVisuals?.reset();
    },
    dispose() {
      if (status === 'disposed') return;
      stopLoop();
      for (const cleanup of cleanups.splice(0)) cleanup();
      coverVisuals?.dispose();
      coverVisuals = null;
      pickupVisuals?.dispose();
      pickupVisuals = null;
      enemyVisuals?.dispose();
      enemyVisuals = null;
      placeholder?.dispose();
      placeholder = null;
      renderer?.dispose();
      renderer = null;
      camera = null;
      canvas.remove();
      previous = null;
      setStatus('disposed');
    }
  };
}
