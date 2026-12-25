import type { CommandResult, GameCommand, GameSnapshot } from '../contracts/game';
import {
  CURRENT_SAVE_SCHEMA_VERSION,
  type SaveStore
} from '../contracts/save';
import type { SaveRunState, SaveV1 } from '../contracts/schemas';
import type { ControlSettings } from '../contracts/control-settings';
import { detectLocale, t, type Locale } from './i18n';
import {
  CONTROL_SETTINGS_PANEL_CSS,
  createControlSettingsPanel,
  type ControlSettingsPanel
} from './control-settings-panel';

export interface GameMenuFeedback {
  kind: 'success' | 'error';
  messageKey: string;
}

export interface GameMenuOptions {
  /** 掛載選單 UI 的容器元素（通常是 #app）。 */
  container: HTMLElement;
  /** 本機 SaveStore 實作（由 src/main.ts 注入）。 */
  saveStore: SaveStore;
  /** 派發核心契約指令（game.start / pause / resume / restart / load）。 */
  onCommand: (command: GameCommand) => CommandResult;
  /** 匯出目前單局可存檔狀態（對應 session.exportRunState）。 */
  exportRunState?: () => SaveRunState | null;
  /** 可選：自訂組裝 SaveV1；未提供時由 lastSnapshot 與 exportRunState 自動組裝。 */
  buildSaveData?: () => SaveV1 | null;
  /** 開始新局的預設 seed，預設 1。 */
  defaultSeed?: number;
  /** 寫入 SaveV1.gameVersion 的版本字串，預設 '0.1.0'。 */
  gameVersion?: string;
  /** 語系，未提供時依瀏覽器語系自動判斷（預設 zh-TW）。 */
  locale?: Locale;
  /** 鍵盤 Esc 監聽目標，預設 ownerDocument.defaultView 或 window。 */
  keyboardTarget?: EventTarget;
  /** 存／讀檔提示自動消失毫秒數，預設 4000。 */
  feedbackDurationMs?: number;
  /** 時間來源（測試可注入），預設 () => new Date()。 */
  now?: () => Date;
  /** S-008：操作設定變更時呼叫（已寫入 controls 鍵）。main.ts 可轉交 input 與 HUD。 */
  onControlSettingsChange?: (settings: ControlSettings) => void;
}

export interface GameMenu {
  /** 依最新唯讀 Snapshot 更新主選單、暫停按鈕、暫停選單與結束畫面操作。 */
  update(snapshot: GameSnapshot): void;
  /** 切換語系並立即更新可見文字。 */
  setLocale(locale: Locale): void;
  getLocale(): Locale;
  /** S-008：目前操作設定面板的設定。 */
  getControlSettings?(): ControlSettings;
  /** 清除所有 DOM、樣式、事件監聽與計時器。 */
  dispose(): void;
}

const DEFAULT_SEED = 1;
const DEFAULT_GAME_VERSION = '0.1.0';
const DEFAULT_FEEDBACK_MS = 4000;

function buildMenuCss(): string {
  return [
    '[data-ui="game-menu"]{position:fixed;inset:0;pointer-events:none;z-index:15;font-family:system-ui,-apple-system,sans-serif;color:#f8fafc;}',
    '[data-ui="game-menu"] button{font-family:inherit;cursor:pointer;touch-action:manipulation;min-width:44px;min-height:48px;padding:10px 18px;border-radius:10px;border:1px solid rgba(255,255,255,0.32);background:rgba(30,41,59,0.92);color:#ffffff;font-size:clamp(0.95rem,2.6vw,1.05rem);font-weight:600;line-height:1.3;word-break:break-word;transition:background-color 120ms ease,transform 80ms ease;}',
    '[data-ui="game-menu"] button:hover:not(:disabled){background:rgba(51,65,85,0.96);}',
    '[data-ui="game-menu"] button:active:not(:disabled){transform:scale(0.98);}',
    '[data-ui="game-menu"] button:focus-visible{outline:3px solid #ff4fa3;outline-offset:2px;}',
    '[data-ui="game-menu"] button:disabled{opacity:0.5;cursor:not-allowed;}',
    '[data-ui="game-menu"] button[data-primary="true"]{background:#c2185b;border-color:rgba(255,255,255,0.75);}',
    '[data-ui="game-menu"] button[data-primary="true"]:hover:not(:disabled){background:#d81b60;}',
    '[data-ui="game-menu"] button[data-danger="true"]{background:#b91c1c;border-color:rgba(255,255,255,0.75);}',
    '[data-ui="game-menu"] button[data-danger="true"]:hover:not(:disabled){background:#dc2626;}',
    '[data-menu-pause-btn="true"]{position:fixed;top:calc(58px + env(safe-area-inset-top,0px));right:calc(12px + env(safe-area-inset-right,0px));pointer-events:auto;display:none;min-width:48px;min-height:48px;padding:8px 14px;background:rgba(15,23,42,0.82);border:1px solid rgba(255,255,255,0.45);z-index:16;}',
    '[data-menu-backdrop="true"]{position:fixed;inset:0;display:none;align-items:center;justify-content:center;padding:calc(20px + env(safe-area-inset-top,0px)) calc(16px + env(safe-area-inset-right,0px)) calc(20px + env(safe-area-inset-bottom,0px)) calc(16px + env(safe-area-inset-left,0px));pointer-events:auto;background:rgba(15,23,42,0.86);overflow-y:auto;align-items:safe center;}',
    '[data-menu-backdrop="true"][data-menu-screen="title"]{background:rgba(15,23,42,0.94);}',
    '[data-menu-card="true"]{width:min(92vw,380px);display:flex;flex-direction:column;gap:12px;padding:24px 20px;border-radius:16px;background:rgba(15,23,42,0.96);border:1px solid rgba(255,255,255,0.28);box-shadow:0 18px 40px rgba(0,0,0,0.5);text-align:center;box-sizing:border-box;max-height:calc(100vh - 32px - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px));max-height:calc(100dvh - 32px - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px));overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;}',
    '[data-menu-heading="true"]{margin:0 0 6px;font-size:clamp(1.35rem,5vw,1.75rem);font-weight:700;line-height:1.25;word-break:break-word;}',
    '[data-menu-hint="true"]{margin:0;font-size:clamp(0.85rem,2.4vw,0.95rem);color:#cbd5e1;line-height:1.4;word-break:break-word;}',
    '[data-menu-screen="game-over"]{position:fixed;left:50%;top:calc(50% + 76px);transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:10px;width:min(90vw,360px);pointer-events:auto;}',
    '[data-menu-gameover-actions="true"]{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;width:100%;}',
    '[data-menu-gameover-actions="true"] button{flex:1 1 140px;}',
    '[data-menu-feedback="true"]{position:fixed;left:50%;bottom:calc(20px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);display:none;max-width:min(92vw,460px);padding:10px 16px;border-radius:10px;background:rgba(15,23,42,0.94);border:1px solid rgba(255,255,255,0.45);color:#ffffff;font-size:clamp(0.875rem,2.4vw,0.98rem);font-weight:600;line-height:1.4;text-align:center;word-break:break-word;box-shadow:0 10px 28px rgba(0,0,0,0.45);pointer-events:none;z-index:17;}',
    '[data-menu-feedback="true"][data-kind="error"]{border-color:#ff4fa3;}',
    '[data-menu-overwrite="true"]{position:fixed;inset:0;display:none;align-items:center;justify-content:center;padding:calc(20px + env(safe-area-inset-top,0px)) calc(16px + env(safe-area-inset-right,0px)) calc(20px + env(safe-area-inset-bottom,0px)) calc(16px + env(safe-area-inset-left,0px));background:rgba(2,6,23,0.82);pointer-events:auto;z-index:18;}',
    '[data-menu-overwrite-actions="true"]{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:6px;}',
    '[data-menu-overwrite-actions="true"] button{flex:1 1 130px;}',
    '@media (prefers-reduced-motion:reduce){[data-ui="game-menu"] button{transition:none;}[data-ui="game-menu"] button:active:not(:disabled){transform:none;}}',
    CONTROL_SETTINGS_PANEL_CSS
  ].join('');
}

function stopPointerPropagation(el: HTMLElement): () => void {
  const stop = (event: Event): void => {
    event.stopPropagation();
  };
  const types = ['pointerdown', 'pointermove', 'pointerup', 'mousedown', 'touchstart'] as const;
  for (const type of types) {
    el.addEventListener(type, stop);
  }
  return () => {
    for (const type of types) {
      el.removeEventListener(type, stop);
    }
  };
}

export function createGameMenu(options: GameMenuOptions): GameMenu {
  const { container, saveStore, onCommand } = options;
  const doc = container.ownerDocument;
  const defaultSeed = options.defaultSeed ?? DEFAULT_SEED;
  const gameVersion = options.gameVersion ?? DEFAULT_GAME_VERSION;
  const feedbackDurationMs = options.feedbackDurationMs ?? DEFAULT_FEEDBACK_MS;
  const now = options.now ?? (() => new Date());
  const keyboardTarget: EventTarget | null =
    options.keyboardTarget ??
    doc.defaultView ??
    (typeof window !== 'undefined' ? window : null);

  let locale: Locale = options.locale ?? detectLocale();
  let disposed = false;
  let lastSnapshot: GameSnapshot | null = null;
  let pendingOverwriteSave: SaveV1 | null = null;
  let activeFeedback: GameMenuFeedback | null = null;
  let feedbackTimer: ReturnType<typeof setTimeout> | null = null;
  const cleanups: Array<() => void> = [];

  const root = doc.createElement('div');
  root.dataset.ui = 'game-menu';

  const styleEl = doc.createElement('style');
  styleEl.dataset.uiStyle = 'game-menu';
  styleEl.textContent = buildMenuCss();
  root.appendChild(styleEl);

  function makeButton(action: string, primary = false, danger = false): HTMLButtonElement {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.dataset.menuAction = action;
    if (primary) btn.dataset.primary = 'true';
    if (danger) btn.dataset.danger = 'true';
    return btn;
  }

  // --- Playing: mobile-friendly pause button ---
  const pauseBtn = makeButton('pause');
  pauseBtn.dataset.menuPauseBtn = 'true';
  cleanups.push(stopPointerPropagation(pauseBtn));
  root.appendChild(pauseBtn);

  // --- Title screen ---
  const titleBackdrop = doc.createElement('div');
  titleBackdrop.dataset.menuBackdrop = 'true';
  titleBackdrop.dataset.menuScreen = 'title';
  titleBackdrop.setAttribute('role', 'region');
  const titleCard = doc.createElement('div');
  titleCard.dataset.menuCard = 'true';
  const titleHeading = doc.createElement('h1');
  titleHeading.dataset.menuHeading = 'true';
  const startBtn = makeButton('start', true);
  const titleContinueBtn = makeButton('continue');
  const titleSaveHint = doc.createElement('p');
  titleSaveHint.dataset.menuHint = 'true';
  titleCard.appendChild(titleHeading);
  titleCard.appendChild(startBtn);
  titleCard.appendChild(titleContinueBtn);
  titleCard.appendChild(titleSaveHint);
  titleBackdrop.appendChild(titleCard);
  cleanups.push(stopPointerPropagation(titleBackdrop));
  root.appendChild(titleBackdrop);

  // --- Pause dialog ---
  const pauseBackdrop = doc.createElement('div');
  pauseBackdrop.dataset.menuBackdrop = 'true';
  pauseBackdrop.dataset.menuScreen = 'paused';
  const pauseCard = doc.createElement('div');
  pauseCard.dataset.menuCard = 'true';
  pauseCard.setAttribute('role', 'dialog');
  pauseCard.setAttribute('aria-modal', 'true');
  const pauseHeading = doc.createElement('h2');
  pauseHeading.dataset.menuHeading = 'true';
  const resumeBtn = makeButton('resume', true);
  const saveBtn = makeButton('save');
  const pauseLoadBtn = makeButton('load');
  const pauseRestartBtn = makeButton('restart');
  pauseCard.appendChild(pauseHeading);
  pauseCard.appendChild(resumeBtn);
  pauseCard.appendChild(saveBtn);
  pauseCard.appendChild(pauseLoadBtn);
  pauseCard.appendChild(pauseRestartBtn);
  // S-008 操作設定：模式、自動開火與觸控靈敏度，變更立即持久化並廣播。
  const controlsPanel: ControlSettingsPanel = createControlSettingsPanel({
    doc,
    locale,
    onChange: (settings) => options.onControlSettingsChange?.(settings)
  });
  pauseCard.appendChild(controlsPanel.element);
  pauseBackdrop.appendChild(pauseCard);
  cleanups.push(stopPointerPropagation(pauseBackdrop));
  root.appendChild(pauseBackdrop);

  // --- Game-over actions (positioned below combat-hud banner) ---
  const gameOverBar = doc.createElement('div');
  gameOverBar.dataset.menuScreen = 'game-over';
  const gameOverActions = doc.createElement('div');
  gameOverActions.dataset.menuGameoverActions = 'true';
  const gameOverRestartBtn = makeButton('restart', true);
  const gameOverLoadBtn = makeButton('load');
  const gameOverSaveHint = doc.createElement('p');
  gameOverSaveHint.dataset.menuHint = 'true';
  gameOverActions.appendChild(gameOverRestartBtn);
  gameOverActions.appendChild(gameOverLoadBtn);
  gameOverBar.appendChild(gameOverActions);
  gameOverBar.appendChild(gameOverSaveHint);
  cleanups.push(stopPointerPropagation(gameOverBar));
  root.appendChild(gameOverBar);

  // --- Corrupt overwrite confirmation dialog ---
  const overwriteBackdrop = doc.createElement('div');
  overwriteBackdrop.dataset.menuOverwrite = 'true';
  const overwriteCard = doc.createElement('div');
  overwriteCard.dataset.menuCard = 'true';
  overwriteCard.setAttribute('role', 'alertdialog');
  overwriteCard.setAttribute('aria-modal', 'true');
  const overwritePrompt = doc.createElement('p');
  overwritePrompt.dataset.menuHint = 'true';
  const overwriteActions = doc.createElement('div');
  overwriteActions.dataset.menuOverwriteActions = 'true';
  const overwriteConfirmBtn = makeButton('overwrite-confirm', false, true);
  const overwriteCancelBtn = makeButton('overwrite-cancel');
  overwriteActions.appendChild(overwriteCancelBtn);
  overwriteActions.appendChild(overwriteConfirmBtn);
  overwriteCard.appendChild(overwritePrompt);
  overwriteCard.appendChild(overwriteActions);
  overwriteBackdrop.appendChild(overwriteCard);
  cleanups.push(stopPointerPropagation(overwriteBackdrop));
  root.appendChild(overwriteBackdrop);

  // --- Feedback toast ---
  const feedbackEl = doc.createElement('div');
  feedbackEl.dataset.menuFeedback = 'true';
  feedbackEl.setAttribute('role', 'status');
  feedbackEl.setAttribute('aria-live', 'polite');
  root.appendChild(feedbackEl);

  container.appendChild(root);

  function clearFeedbackTimer(): void {
    if (feedbackTimer !== null) {
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
    }
  }

  function renderFeedback(): void {
    if (!activeFeedback) {
      feedbackEl.textContent = '';
      delete feedbackEl.dataset.kind;
      feedbackEl.style.display = 'none';
      return;
    }
    const prefix = activeFeedback.kind === 'success' ? '✓ ' : '⚠ ';
    feedbackEl.textContent = `${prefix}${t(locale, activeFeedback.messageKey)}`;
    feedbackEl.dataset.kind = activeFeedback.kind;
    feedbackEl.setAttribute(
      'aria-live',
      activeFeedback.kind === 'error' ? 'assertive' : 'polite'
    );
    feedbackEl.style.display = 'block';
  }

  function showFeedback(kind: 'success' | 'error', messageKey: string): void {
    if (disposed) return;
    activeFeedback = { kind, messageKey };
    renderFeedback();
    clearFeedbackTimer();
    if (feedbackDurationMs > 0) {
      feedbackTimer = setTimeout(() => {
        feedbackTimer = null;
        if (!disposed) {
          activeFeedback = null;
          renderFeedback();
        }
      }, feedbackDurationMs);
    }
  }

  function setOverwriteDialogOpen(open: boolean): void {
    overwriteBackdrop.style.display = open ? 'flex' : 'none';
    if (open) {
      overwriteBackdrop.dataset.open = 'true';
      if (typeof overwriteCancelBtn.focus === 'function') {
        overwriteCancelBtn.focus();
      }
    } else {
      delete overwriteBackdrop.dataset.open;
    }
  }

  function syncSaveAvailability(): void {
    const hasSave = saveStore.hasRawSave();
    titleContinueBtn.disabled = !hasSave;
    titleContinueBtn.setAttribute('aria-disabled', String(!hasSave));
    titleSaveHint.textContent = hasSave ? '' : t(locale, 'save.none');
    titleSaveHint.style.display = hasSave ? 'none' : 'block';

    pauseLoadBtn.disabled = !hasSave;
    pauseLoadBtn.setAttribute('aria-disabled', String(!hasSave));

    gameOverLoadBtn.disabled = !hasSave;
    gameOverLoadBtn.setAttribute('aria-disabled', String(!hasSave));
    gameOverSaveHint.textContent = hasSave ? '' : t(locale, 'save.none');
    gameOverSaveHint.style.display = hasSave ? 'none' : 'block';
  }

  function renderTexts(): void {
    pauseBtn.textContent = t(locale, 'pause.button');
    pauseBtn.setAttribute('aria-label', t(locale, 'pause.button'));

    titleHeading.textContent = t(locale, 'menu.title');
    titleBackdrop.setAttribute('aria-label', t(locale, 'menu.title'));
    startBtn.textContent = t(locale, 'menu.start');
    titleContinueBtn.textContent = t(locale, 'menu.continue');

    pauseHeading.textContent = t(locale, 'pause.title');
    pauseCard.setAttribute('aria-label', t(locale, 'pause.title'));
    resumeBtn.textContent = t(locale, 'pause.resume');
    saveBtn.textContent = t(locale, 'pause.save');
    pauseLoadBtn.textContent = t(locale, 'pause.load');
    pauseRestartBtn.textContent = t(locale, 'pause.restart');

    gameOverRestartBtn.textContent = t(locale, 'pause.restart');
    gameOverLoadBtn.textContent = t(locale, 'pause.load');

    overwritePrompt.textContent = t(locale, 'save.overwrite.prompt');
    overwriteConfirmBtn.textContent = t(locale, 'save.overwrite.confirm');
    overwriteCancelBtn.textContent = t(locale, 'save.overwrite.cancel');

    syncSaveAvailability();
    renderFeedback();
    controlsPanel.setLocale(locale);
  }

  function renderPhase(): void {
    const phase = lastSnapshot?.phase ?? 'title';
    root.dataset.phase = phase;
    titleBackdrop.style.display = phase === 'title' ? 'flex' : 'none';
    pauseBtn.style.display = phase === 'playing' ? 'inline-flex' : 'none';
    pauseBackdrop.style.display = phase === 'paused' ? 'flex' : 'none';
    gameOverBar.style.display = phase === 'game-over' ? 'flex' : 'none';
    if (phase !== 'paused' && pendingOverwriteSave !== null) {
      pendingOverwriteSave = null;
      setOverwriteDialogOpen(false);
    }
    syncSaveAvailability();
  }

  function buildCurrentSave(): SaveV1 | null {
    if (options.buildSaveData) {
      return options.buildSaveData();
    }
    const run = options.exportRunState?.() ?? null;
    if (!run) return null;
    const inventory = (lastSnapshot?.inventory ?? [])
      .filter((item) => item.quantity > 0)
      .map((item) => ({ itemId: item.itemId, quantity: item.quantity }));
    return {
      schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
      gameVersion,
      updatedAt: now().toISOString(),
      player: { level: 1, gold: 0 },
      inventory,
      run
    };
  }

  function handleSave(): void {
    if (disposed) return;
    const saveData = buildCurrentSave();
    if (!saveData) {
      showFeedback('error', 'save.error.INVALID_SCHEMA');
      return;
    }
    const result = saveStore.save(saveData);
    if (result.ok) {
      showFeedback('success', 'save.success');
      syncSaveAvailability();
      return;
    }
    if (result.code === 'CORRUPT_EXISTING_SAVE') {
      pendingOverwriteSave = saveData;
      setOverwriteDialogOpen(true);
      return;
    }
    showFeedback('error', `save.error.${result.code}`);
  }

  function handleConfirmOverwrite(): void {
    if (disposed) return;
    const saveData = pendingOverwriteSave;
    pendingOverwriteSave = null;
    setOverwriteDialogOpen(false);
    if (!saveData) return;
    const result = saveStore.save(saveData, { overwriteCorrupt: true });
    if (result.ok) {
      showFeedback('success', 'save.success');
      syncSaveAvailability();
    } else {
      showFeedback('error', `save.error.${result.code}`);
    }
  }

  function handleCancelOverwrite(): void {
    if (disposed) return;
    pendingOverwriteSave = null;
    setOverwriteDialogOpen(false);
    showFeedback('error', 'save.error.CORRUPT_EXISTING_SAVE');
  }

  function handleLoad(): void {
    if (disposed) return;
    const loaded = saveStore.load();
    if (!loaded.ok) {
      showFeedback('error', `save.error.${loaded.code}`);
      syncSaveAvailability();
      return;
    }
    if (!loaded.save.run) {
      showFeedback('error', 'save.error.INVALID_SCHEMA');
      return;
    }
    const cmdResult = onCommand({ type: 'game.load', state: loaded.save.run });
    if (cmdResult.ok) {
      showFeedback('success', 'save.load_success');
    } else {
      showFeedback('error', 'save.error.INVALID_SCHEMA');
    }
  }

  function bindClick(el: HTMLButtonElement, handler: () => void): void {
    const wrapped = (event: Event): void => {
      event.stopPropagation();
      handler();
    };
    el.addEventListener('click', wrapped);
    cleanups.push(() => el.removeEventListener('click', wrapped));
  }

  bindClick(pauseBtn, () => {
    if (lastSnapshot?.phase === 'playing') {
      onCommand({ type: 'game.pause' });
    }
  });
  bindClick(startBtn, () => {
    onCommand({ type: 'game.start', seed: defaultSeed });
  });
  bindClick(titleContinueBtn, handleLoad);
  bindClick(resumeBtn, () => {
    onCommand({ type: 'game.resume' });
  });
  bindClick(saveBtn, handleSave);
  bindClick(pauseLoadBtn, handleLoad);
  bindClick(pauseRestartBtn, () => {
    onCommand({ type: 'game.restart' });
  });
  bindClick(gameOverRestartBtn, () => {
    onCommand({ type: 'game.restart' });
  });
  bindClick(gameOverLoadBtn, handleLoad);
  bindClick(overwriteConfirmBtn, handleConfirmOverwrite);
  bindClick(overwriteCancelBtn, handleCancelOverwrite);

  function onKeyDown(event: Event): void {
    if (disposed) return;
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.repeat) return;
    if (keyEvent.key !== 'Escape' && keyEvent.code !== 'Escape') return;
    if (pendingOverwriteSave !== null) {
      keyEvent.preventDefault?.();
      handleCancelOverwrite();
      return;
    }
    if (lastSnapshot?.phase === 'playing') {
      keyEvent.preventDefault?.();
      onCommand({ type: 'game.pause' });
    } else if (lastSnapshot?.phase === 'paused') {
      keyEvent.preventDefault?.();
      onCommand({ type: 'game.resume' });
    }
  }

  if (keyboardTarget) {
    keyboardTarget.addEventListener('keydown', onKeyDown);
    cleanups.push(() => keyboardTarget.removeEventListener('keydown', onKeyDown));
  }

  renderTexts();
  renderPhase();

  return {
    update(snapshot: GameSnapshot): void {
      if (disposed) return;
      lastSnapshot = snapshot;
      renderPhase();
    },
    setLocale(next: Locale): void {
      if (disposed) return;
      locale = next;
      renderTexts();
    },
    getLocale(): Locale {
      return locale;
    },
    getControlSettings(): ControlSettings {
      return controlsPanel.getSettings();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      clearFeedbackTimer();
      pendingOverwriteSave = null;
      activeFeedback = null;
      for (const cleanup of cleanups.splice(0)) {
        cleanup();
      }
      controlsPanel.dispose();
      root.remove();
      lastSnapshot = null;
    }
  };
}
