import type { CommandResult, GameCommand } from './contracts/game';
import { WeaponsConfigSchema, type ArenaConfig, type WavesConfig } from './contracts/schemas';
import {
  createGameSession,
  resolveEnemiesConfig,
  resolvePickupsConfig
} from './core/gameplay';
import {
  createFirstPersonView,
  type FirstPersonStatus,
  type RenderSource
} from './engine';
import {
  createLocalSaveStore,
  createPlayerInput,
  type PlayerInput
} from './platform';
import {
  createCombatHud,
  createGameMenu,
  detectLocale,
  type CombatHud,
  type GameMenu
} from './ui';
import weaponsRaw from '../data/configs/weapons.json';
import enemiesData from '../data/configs/enemies.json';
import arenaData from '../data/configs/arena.json';
import wavesData from '../data/configs/waves.json';
import pickupsData from '../data/configs/pickups.json';

const DEFAULT_SEED = 1;
const UNSUPPORTED_MESSAGE =
  '無法啟動 3D 畫面：此瀏覽器或裝置不支援 WebGL 2。';
const CONTEXT_LOST_MESSAGE = '3D 畫面連線中斷，正在等待恢復…';

const appEl = document.querySelector<HTMLElement>('#app');
if (!appEl) throw new Error('Missing #app');
const app: HTMLElement = appEl;

const gameVersion = import.meta.env.VITE_COMMIT_SHA ?? '0.1.0';
document.documentElement.dataset.version =
  import.meta.env.VITE_COMMIT_SHA ?? 'development';

const notice = document.createElement('p');
notice.role = 'status';
notice.dataset.fallback = 'true';
Object.assign(notice.style, {
  position: 'fixed',
  inset: '0',
  margin: '0',
  display: 'none',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '24px',
  background: '#111827',
  color: '#f9fafb',
  fontFamily: 'system-ui, sans-serif',
  textAlign: 'center',
  zIndex: '20'
});
app.appendChild(notice);

const locale = detectLocale();
const weapons = WeaponsConfigSchema.parse(weaponsRaw);
const weaponSlots = [...weapons.weapons]
  .sort(
    (a, b) =>
      (a.slot ?? Number.MAX_SAFE_INTEGER) - (b.slot ?? Number.MAX_SAFE_INTEGER)
  )
  .map((weapon) => weapon.id);
const pickups = resolvePickupsConfig(pickupsData);
const session = createGameSession({
  weapons,
  enemyConfigs: resolveEnemiesConfig(enemiesData),
  arena: arenaData as ArenaConfig,
  waves: wavesData as WavesConfig,
  pickups
});
const saveStore = createLocalSaveStore();

let input: PlayerInput | null = null;
let hud: CombatHud | null = null;
let menu: GameMenu | null = null;

function releasePointerLock(): void {
  if (document.pointerLockElement === view.canvas) {
    document.exitPointerLock?.();
  }
}

function syncUiAndInput(deltaMs = 0): void {
  const snap = session.snapshot();
  const isPlaying = snap.phase === 'playing';
  hud?.update(snap);
  menu?.update(snap);
  const weaponId = snap.player.weapon?.weaponId;
  if (weaponId !== undefined) {
    input?.setActiveWeapon?.(weaponId);
  }
  input?.setEnabled(isPlaying && view.status() === 'running');
  // S-008：餵入最新唯讀 Snapshot 步進自動開火。影格迴圈傳入本幀 deltaMs；
  // 開始／暫停／繼續／重開等離散步進傳 0，避免暫停期間的時間被累計。
  // 離開 playing 時 setEnabled(false) 已釋放扳機，這裡再以非 playing 快照確保自動開火停止。
  input?.updateSnapshot?.(snap, deltaMs);
  if (!isPlaying) {
    releasePointerLock();
  }
}

function dispatchCommand(command: GameCommand): CommandResult {
  const result = session.dispatch(command);
  if (
    result.ok &&
    (command.type === 'game.restart' || command.type === 'game.load')
  ) {
    view.reset();
  }
  syncUiAndInput();
  return result;
}

const renderSource: RenderSource = {
  snapshot: () => session.snapshot(),
  step(deltaMs: number) {
    if (session.snapshot().phase === 'playing') {
      input?.drain();
    }
    session.step(deltaMs);
    syncUiAndInput(deltaMs);
  },
  interpolationAlpha: () => session.interpolationAlpha()
};

function applyStatus(status: FirstPersonStatus): void {
  app.dataset.status = status;
  if (status === 'unsupported') {
    notice.textContent = UNSUPPORTED_MESSAGE;
    notice.style.display = 'flex';
    input?.setEnabled(false);
    releasePointerLock();
  } else if (status === 'context-lost') {
    notice.textContent = CONTEXT_LOST_MESSAGE;
    notice.style.display = 'flex';
    input?.setEnabled(false);
    releasePointerLock();
  } else {
    notice.textContent = '';
    notice.style.display = 'none';
    if (status === 'running') {
      input?.setEnabled(session.snapshot().phase === 'playing');
    }
  }
}

const view = createFirstPersonView({
  container: app,
  session: renderSource,
  onStatusChange: applyStatus
});

function handleVisibilityChange(): void {
  if (
    document.visibilityState === 'hidden' &&
    session.snapshot().phase === 'playing'
  ) {
    dispatchCommand({ type: 'game.pause' });
  }
}

if (view.status() === 'unsupported') {
  view.canvas.style.display = 'none';
} else {
  hud = createCombatHud({
    container: app,
    events: session.events,
    locale
  });
  menu = createGameMenu({
    container: app,
    saveStore,
    onCommand: dispatchCommand,
    // S-008：設定面板已寫入 controls 鍵；轉交輸入層與 HUD（使用者操作時兩者皆已建立）。
    onControlSettingsChange: (settings) => {
      input?.setControlSettings?.(settings);
      hud?.setControlSettings?.(settings);
    },
    exportRunState: () => session.exportRunState(),
    defaultSeed: DEFAULT_SEED,
    gameVersion,
    locale
  });
  input = createPlayerInput({
    surface: view.canvas,
    controlsContainer: app,
    locale,
    weaponSlots,
    initialWeaponId: weapons.defaultWeaponId,
    onCommand: (command) => session.dispatch(command)
  });
  input.attach();
  // S-008：以選單面板讀到的持久化設定對齊輸入層與 HUD（attach 會重新讀取設定鍵）。
  const initialControlSettings = menu.getControlSettings?.();
  if (initialControlSettings) {
    input.setControlSettings?.(initialControlSettings);
    hud.setControlSettings?.(initialControlSettings);
  }
  view.start();
  syncUiAndInput();
  document.addEventListener('visibilitychange', handleVisibilityChange);
}

applyStatus(view.status());
app.dataset.ready = 'true';

let cleanedUp = false;
function cleanup(): void {
  if (cleanedUp) return;
  cleanedUp = true;
  window.removeEventListener('pagehide', cleanup);
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  releasePointerLock();
  input?.detach();
  input = null;
  menu?.dispose();
  menu = null;
  hud?.dispose();
  hud = null;
  view.dispose();
  notice.remove();
}

window.addEventListener('pagehide', cleanup);
