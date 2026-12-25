import { createGameSession } from './core/gameplay';
import {
  createFirstPersonView,
  type FirstPersonStatus,
  type RenderSource
} from './engine';
import { createPlayerInput, type PlayerInput } from './platform';
import { createCombatHud, detectLocale, type CombatHud } from './ui';

const DEFAULT_SEED = 1;
const UNSUPPORTED_MESSAGE =
  '無法啟動 3D 畫面：此瀏覽器或裝置不支援 WebGL 2。';
const CONTEXT_LOST_MESSAGE = '3D 畫面連線中斷，正在等待恢復…';

const appEl = document.querySelector<HTMLElement>('#app');
if (!appEl) throw new Error('Missing #app');
const app: HTMLElement = appEl;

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
const session = createGameSession();
session.dispatch({ type: 'game.start', seed: DEFAULT_SEED });

let input: PlayerInput | null = null;
let hud: CombatHud | null = null;

function syncHudAndOutcome(): void {
  const snap = session.snapshot();
  hud?.update(snap);
  if (snap.phase === 'game-over') {
    input?.setEnabled(false);
    if (document.pointerLockElement === view.canvas) {
      document.exitPointerLock?.();
    }
  }
}

const renderSource: RenderSource = {
  snapshot: () => session.snapshot(),
  step(deltaMs: number) {
    input?.drain();
    session.step(deltaMs);
    syncHudAndOutcome();
  },
  interpolationAlpha: () => session.interpolationAlpha()
};

function applyStatus(status: FirstPersonStatus): void {
  app.dataset.status = status;
  if (status === 'unsupported') {
    notice.textContent = UNSUPPORTED_MESSAGE;
    notice.style.display = 'flex';
    input?.setEnabled(false);
  } else if (status === 'context-lost') {
    notice.textContent = CONTEXT_LOST_MESSAGE;
    notice.style.display = 'flex';
    input?.setEnabled(false);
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

if (view.status() === 'unsupported') {
  view.canvas.style.display = 'none';
} else {
  hud = createCombatHud({
    container: app,
    events: session.events,
    locale
  });
  input = createPlayerInput({
    surface: view.canvas,
    controlsContainer: app,
    locale,
    onCommand: (command) => session.dispatch(command)
  });
  input.attach();
  syncHudAndOutcome();
  view.start();
}

applyStatus(view.status());
app.dataset.ready = 'true';

let cleanedUp = false;
function cleanup(): void {
  if (cleanedUp) return;
  cleanedUp = true;
  window.removeEventListener('pagehide', cleanup);
  if (document.pointerLockElement === view.canvas) {
    document.exitPointerLock?.();
  }
  input?.detach();
  input = null;
  hud?.dispose();
  hud = null;
  view.dispose();
  notice.remove();
}

window.addEventListener('pagehide', cleanup);
