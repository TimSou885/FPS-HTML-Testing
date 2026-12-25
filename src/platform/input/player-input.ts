import enLocale from '../../../data/locales/en.json';
import zhTwLocale from '../../../data/locales/zh-TW.json';
import type { GameCommand } from '../../contracts/game';
import {
  InputModel,
  KeyboardMove,
  TouchTracker,
  isCycleWeaponKey,
  isJumpKey,
  isReloadKey,
  isSprintKey,
  weaponSlotIndexFromKey,
  type InputOptions,
  type TouchTrackerOptions,
  type TouchTrackerResult,
  DEFAULT_TOUCH_SENSITIVITY
} from './input-model';
import {
  INITIAL_AUTO_FIRE_STATE,
  isOneHandMode,
  resolveControlSettings,
  stepAutoFire,
  CONTROL_SETTINGS_STORAGE_KEY,
  type AutoFireState,
  type ControlSettings
} from '../../contracts/control-settings';
import type { GameSnapshot } from '../../contracts/game';
import { OneHandTracker, quickButtonSide, type OneHandResult as OneHandResultLike } from './one-hand';
import { createControlSettingsStore } from '../storage/control-settings-store';

export type InputLocale = 'zh-TW' | 'en';

export interface PlayerInputOptions extends InputOptions, TouchTrackerOptions {
  /** 接收指標事件的元素，通常是遊戲 canvas 或其容器。 */
  surface: HTMLElement;
  /** 鍵盤事件監聽目標，預設 window。 */
  keyboardTarget?: Window;
  /** 觸控搖桿與戰鬥按鈕掛載容器，預設 document.body。 */
  controlsContainer?: HTMLElement;
  /** 滑鼠點擊 surface 時要求 Pointer Lock，預設 true。 */
  pointerLock?: boolean;
  /** 未鎖定時，按住滑鼠左鍵拖曳也可轉向，預設 true。 */
  dragLookWithoutLock?: boolean;
  /** 顯示觸控搖桿與戰鬥按鈕，預設 true。 */
  showTouchControls?: boolean;
  /** 觸控按鈕語系，未提供時依瀏覽器語系自動判斷（預設 zh-TW）。 */
  locale?: InputLocale;
  /**
   * 若提供，每次 drain 會把指令逐一交給此函式，並回傳核心結果。
   * 未提供時，指令只由 drain() 回傳，由 main.ts 自行 dispatch。
   */
  onCommand?: (command: GameCommand) => unknown;
}

export interface PlayerInput {
  /** 綁定事件監聽。重複呼叫無效。 */
  attach(): void;
  /** 解除監聽、移除觸控提示與按鈕並清空輸入。 */
  detach(): void;
  /** 取出自上次呼叫以來累積的契約指令。建議每幀呼叫一次。 */
  drain(): GameCommand[];
  /** 啟用或停用輸入。停用時清空輸入並隱藏觸控戰鬥按鈕（避免殘留在選單上）。 */
  setEnabled(enabled: boolean): void;
  isEnabled(): boolean;
  /** 可選：同步核心目前裝備的武器 ID（讓 Q／滾輪／切槍鈕與核心一致）。 */
  setActiveWeapon?(weaponId: string): void;
  /** 清空所有按住的輸入（例如失焦）。 */
  reset(): void;
  /**
   * S-008：餵入最新唯讀 Snapshot，步進自動開火狀態機。
   * 由 main.ts 每幀呼叫（Systems 不使用 window 事件側通道）。
   */
  updateSnapshot?(snapshot: GameSnapshot, deltaMs?: number): void;
  /** S-008：套用操作設定（模式、靈敏度、自動開火）。 */
  setControlSettings?(settings: ControlSettings): void;
  getControlSettings?(): ControlSettings;
}

const STICK_BASE_PX = 112; // 觸控熱區 ≥ 44x44 CSS px
const STICK_KNOB_PX = 48;
const FIRE_BTN_PX = 68; // 依 ART_GUIDE.md：最小 56 px，建議 64–72 px 圓形
const ACTION_BTN_PX = 52; // 觸控熱區 ≥ 44x44 CSS px
const FIRE_BG_IDLE = 'rgba(194, 24, 91, 0.55)';
const FIRE_BG_PRESSED = 'rgba(194, 24, 91, 0.88)';
const ACTION_BG_IDLE = 'rgba(15, 23, 42, 0.72)';
const ACTION_BG_PRESSED = 'rgba(51, 65, 85, 0.92)';
const SPRINT_BG_ACTIVE = 'rgba(14, 116, 144, 0.88)';

const LOCALES: Readonly<Record<InputLocale, Readonly<Record<string, string>>>> = {
  'zh-TW': zhTwLocale,
  en: enLocale
};

function resolveLocale(explicit?: InputLocale): InputLocale {
  if (explicit) return explicit;
  const lang = typeof navigator !== 'undefined' ? navigator.language : '';
  return lang.toLowerCase().startsWith('en') ? 'en' : 'zh-TW';
}

function labelFor(locale: InputLocale, key: string): string {
  return LOCALES[locale]?.[key] ?? LOCALES['zh-TW'][key] ?? key;
}

export function createPlayerInput(options: PlayerInputOptions): PlayerInput {
  const { surface } = options;
  const model = new InputModel(options);
  const keyboard = new KeyboardMove();
  const touch = new TouchTracker(options);
  const usePointerLock = options.pointerLock ?? true;
  const dragLook = options.dragLookWithoutLock ?? true;
  const showTouch = options.showTouchControls ?? true;
  const locale = resolveLocale(options.locale);

  let attached = false;
  let mouseDragging = false;
  let mouseFireActive = false;
  let touchSprintToggled = false;
  let lastMouse: { x: number; y: number } | null = null;
  const mousePointers = new Set<number>();
  const firePointers = new Set<number>();
  const controlPointers = new Set<number>();
  const sprintKeys = new Set<string>();
  let stickBase: HTMLDivElement | null = null;
  let stickKnob: HTMLDivElement | null = null;
  let controlsLayer: HTMLDivElement | null = null;
  let fireButton: HTMLButtonElement | null = null;
  let sprintButton: HTMLButtonElement | null = null;
  const actionButtons: HTMLButtonElement[] = [];
  let previousTouchAction = '';
  const cleanups: Array<() => void> = [];

  // --- S-008 單手模式與自動開火 ---
  const settingsStore = createControlSettingsStore();
  let controlSettings: ControlSettings = settingsStore.load();
  const oneHand = new OneHandTracker(options);
  let autoFireState: AutoFireState = INITIAL_AUTO_FIRE_STATE;
  /** 'auto' 扳機來源目前是否由自動開火按住。 */
  let autoFireTriggerHeld = false;
  let lastAutoFireMode: 'semi' | 'auto' | null = null;
  let lastAutoFireAt: number | null = null;
  let lastSnapshotSeen: { tick: number; phase: string; at: number } | null = null;
  let reloadButton: HTMLButtonElement | null = null;
  let switchButton: HTMLButtonElement | null = null;
  let jumpButton: HTMLButtonElement | null = null;
  const twoHandStyles = new Map<HTMLButtonElement, { left: string; right: string; bottom: string }>();
  let fireTwoHandStyle: { left: string; right: string; bottom: string } | null = null;

  const oneHandActive = (): boolean => isOneHandMode(controlSettings.mode);

  const doc = (): Document => surface.ownerDocument;
  const win = (): Window => options.keyboardTarget ?? doc().defaultView ?? window;
  const mountRoot = (): HTMLElement => options.controlsContainer ?? doc().body;

  function prefersReducedMotion(): boolean {
    return win().matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  }

  function listen<K extends keyof HTMLElementEventMap>(
    target: EventTarget,
    type: K | string,
    handler: (event: never) => void,
    opts?: AddEventListenerOptions
  ): void {
    target.addEventListener(type, handler as EventListener, opts);
    cleanups.push(() => target.removeEventListener(type, handler as EventListener, opts));
  }

  function locked(): boolean {
    return doc().pointerLockElement === surface;
  }

  function isFromControls(event: Event): boolean {
    if (!controlsLayer) return false;
    const target = event.target;
    if (target === controlsLayer) return true;
    for (const btn of actionButtons) {
      if (target === btn) return true;
    }
    return typeof Node !== 'undefined' && target instanceof Node && controlsLayer.contains(target);
  }

  function updateKeyboard(): void {
    const v = keyboard.vector();
    model.setMove('keyboard', v.x, v.y);
  }

  function updateFireVisual(): void {
    if (!fireButton) return;
    const pressed = firePointers.size > 0;
    fireButton.style.background = pressed ? FIRE_BG_PRESSED : FIRE_BG_IDLE;
    fireButton.style.transform = pressed && !prefersReducedMotion() ? 'scale(0.92)' : '';
    if (pressed) fireButton.dataset.pressed = 'true';
    else delete fireButton.dataset.pressed;
  }

  function updateSprintVisual(): void {
    if (!sprintButton) return;
    sprintButton.setAttribute('aria-pressed', touchSprintToggled ? 'true' : 'false');
    sprintButton.style.background = touchSprintToggled ? SPRINT_BG_ACTIVE : ACTION_BG_IDLE;
    sprintButton.style.borderColor = touchSprintToggled
      ? '#38BDF8'
      : 'rgba(255, 255, 255, 0.78)';
    if (touchSprintToggled) sprintButton.dataset.active = 'true';
    else delete sprintButton.dataset.active;
  }

  function syncControlsVisibility(): void {
    const enabled = model.isEnabled();
    if (controlsLayer) {
      controlsLayer.style.display = enabled ? 'block' : 'none';
      controlsLayer.setAttribute('aria-hidden', enabled ? 'false' : 'true');
    }
    for (const btn of actionButtons) {
      btn.disabled = !enabled;
      btn.style.opacity = enabled ? '1' : '0.45';
    }
  }

  function applyTouch(result: TouchTrackerResult): void {
    if (result.moveChanged) model.setMove('touch', result.move.x, result.move.y);
    if (result.lookDx !== 0 || result.lookDy !== 0) {
      model.addLookPixels(result.lookDx, result.lookDy, model.touchSensitivity);
    }
    renderStick(result);
  }

  function renderStick(result: TouchTrackerResult): void {
    if (!stickBase || !stickKnob) return;
    const rect = surface.getBoundingClientRect();
    if (!result.stick || !model.isEnabled()) {
      stickBase.style.display = 'none';
      return;
    }
    const { originX, originY, dx, dy } = result.stick;
    const length = Math.hypot(dx, dy);
    const scale = length > touch.stickRadius ? touch.stickRadius / length : 1;
    stickBase.style.display = 'block';
    stickBase.style.left = `${rect.left + originX - STICK_BASE_PX / 2}px`;
    stickBase.style.top = `${rect.top + originY - STICK_BASE_PX / 2}px`;
    stickKnob.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
  }

  function createStickVisual(): void {
    if (!showTouch) return;
    const d = doc();
    stickBase = d.createElement('div');
    stickKnob = d.createElement('div');
    Object.assign(stickBase.style, {
      position: 'fixed',
      width: `${STICK_BASE_PX}px`,
      height: `${STICK_BASE_PX}px`,
      borderRadius: '50%',
      border: '2px solid rgba(255,255,255,0.6)',
      background: 'rgba(255,255,255,0.12)',
      pointerEvents: 'none',
      display: 'none',
      zIndex: '10',
      boxSizing: 'border-box'
    });
    Object.assign(stickKnob.style, {
      position: 'absolute',
      left: `${(STICK_BASE_PX - STICK_KNOB_PX) / 2 - 2}px`,
      top: `${(STICK_BASE_PX - STICK_KNOB_PX) / 2 - 2}px`,
      width: `${STICK_KNOB_PX}px`,
      height: `${STICK_KNOB_PX}px`,
      borderRadius: '50%',
      background: 'rgba(255,255,255,0.55)'
    });
    stickBase.setAttribute('aria-hidden', 'true');
    stickBase.dataset.inputStick = 'true';
    stickBase.appendChild(stickKnob);
    mountRoot().appendChild(stickBase);
  }

  function styleTouchButton(
    btn: HTMLButtonElement,
    sizePx: number,
    position: Record<string, string>,
    bg: string
  ): void {
    Object.assign(btn.style, {
      position: 'fixed',
      ...position,
      width: `${sizePx}px`,
      height: `${sizePx}px`,
      minWidth: '48px',
      minHeight: '48px',
      borderRadius: '50%',
      border: '2px solid rgba(255, 255, 255, 0.78)',
      background: bg,
      color: '#FFFFFF',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      fontSize: sizePx >= 64 ? '14px' : '11px',
      fontWeight: '700',
      lineHeight: '1.1',
      textAlign: 'center',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '4px',
      margin: '0',
      boxSizing: 'border-box',
      userSelect: 'none',
      webkitUserSelect: 'none',
      touchAction: 'none',
      pointerEvents: 'auto',
      cursor: 'pointer',
      zIndex: '15',
      opacity: model.isEnabled() ? '1' : '0.45'
    });
  }

  function wireIsolatedActionButton(
    btn: HTMLButtonElement,
    onPress: () => void
  ): void {
    const activeIds = new Set<number>();
    const setPressedVisual = (pressed: boolean): void => {
      if (btn === sprintButton) return;
      btn.style.background = pressed ? ACTION_BG_PRESSED : ACTION_BG_IDLE;
      btn.style.transform = pressed && !prefersReducedMotion() ? 'scale(0.92)' : '';
      if (pressed) btn.dataset.pressed = 'true';
      else delete btn.dataset.pressed;
    };

    const onDown = (event: PointerEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      if (!model.isEnabled()) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      controlPointers.add(event.pointerId);
      activeIds.add(event.pointerId);
      try {
        btn.setPointerCapture?.(event.pointerId);
      } catch {
        // 忽略無法捕捉的指標。
      }
      setPressedVisual(true);
      onPress();
    };

    const onMove = (event: PointerEvent): void => {
      event.stopPropagation();
    };

    const onEnd = (event: PointerEvent): void => {
      event.stopPropagation();
      controlPointers.delete(event.pointerId);
      if (activeIds.delete(event.pointerId) && activeIds.size === 0) {
        setPressedVisual(false);
      }
    };

    const onKey = (event: KeyboardEvent): void => {
      if (event.code === 'Enter' && !event.repeat && model.isEnabled()) {
        event.preventDefault();
        event.stopPropagation();
        onPress();
      }
    };

    listen(btn, 'pointerdown', onDown as (e: never) => void);
    listen(btn, 'pointermove', onMove as (e: never) => void);
    listen(btn, 'pointerup', onEnd as (e: never) => void);
    listen(btn, 'pointercancel', onEnd as (e: never) => void);
    listen(btn, 'lostpointercapture', onEnd as (e: never) => void);
    listen(btn, 'keydown', onKey as (e: never) => void);
    listen(btn, 'click', ((e: Event) => e.stopPropagation()) as (e: never) => void);
    listen(btn, 'contextmenu', ((e: Event) => e.preventDefault()) as (e: never) => void);
  }

  function createTouchControls(): void {
    if (!showTouch) return;
    const d = doc();
    const layer = d.createElement('div');
    layer.dataset.inputTouchControls = 'true';
    Object.assign(layer.style, {
      position: 'fixed',
      inset: '0',
      pointerEvents: 'none',
      zIndex: '15',
      display: model.isEnabled() ? 'block' : 'none'
    });

    // 1. 開火按鈕（右下角，支援 press / hold / release）
    const fireBtn = d.createElement('button');
    const fireLabel = labelFor(locale, 'hud.fire');
    fireBtn.type = 'button';
    fireBtn.textContent = fireLabel;
    fireBtn.setAttribute('aria-label', fireLabel);
    fireBtn.dataset.inputFire = 'true';
    fireBtn.dataset.inputControl = 'fire';
    fireBtn.disabled = !model.isEnabled();
    styleTouchButton(
      fireBtn,
      FIRE_BTN_PX,
      {
        right: 'calc(20px + env(safe-area-inset-right, 0px))',
        bottom: 'calc(20px + env(safe-area-inset-bottom, 0px))'
      },
      FIRE_BG_IDLE
    );
    fireBtn.style.minWidth = '56px';
    fireBtn.style.minHeight = '56px';
    fireBtn.style.border = '2.5px solid rgba(255, 255, 255, 0.9)';

    const onFirePointerDown = (event: PointerEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      if (!model.isEnabled()) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      firePointers.add(event.pointerId);
      controlPointers.add(event.pointerId);
      try {
        fireBtn.setPointerCapture?.(event.pointerId);
      } catch {
        // 忽略無法捕捉的指標。
      }
      updateFireVisual();
      model.pressFire('touch');
    };

    const onFirePointerMove = (event: PointerEvent): void => {
      event.stopPropagation();
    };

    const onFirePointerEnd = (event: PointerEvent): void => {
      event.stopPropagation();
      controlPointers.delete(event.pointerId);
      if (firePointers.delete(event.pointerId)) {
        updateFireVisual();
        if (firePointers.size === 0) {
          model.releaseFire('touch');
        }
      }
    };

    const onFireKeyDown = (event: KeyboardEvent): void => {
      if (event.code === 'Enter' && !event.repeat && model.isEnabled()) {
        event.preventDefault();
        event.stopPropagation();
        model.requestFire();
      }
    };

    listen(fireBtn, 'pointerdown', onFirePointerDown as (e: never) => void);
    listen(fireBtn, 'pointermove', onFirePointerMove as (e: never) => void);
    listen(fireBtn, 'pointerup', onFirePointerEnd as (e: never) => void);
    listen(fireBtn, 'pointercancel', onFirePointerEnd as (e: never) => void);
    listen(fireBtn, 'lostpointercapture', onFirePointerEnd as (e: never) => void);
    listen(fireBtn, 'keydown', onFireKeyDown as (e: never) => void);
    listen(fireBtn, 'click', ((e: Event) => e.stopPropagation()) as (e: never) => void);
    listen(fireBtn, 'contextmenu', ((e: Event) => e.preventDefault()) as (e: never) => void);
    fireButton = fireBtn;
    fireTwoHandStyle = { left: fireBtn.style.left ?? '', right: fireBtn.style.right ?? '', bottom: fireBtn.style.bottom ?? '' };
    actionButtons.push(fireBtn);
    layer.appendChild(fireBtn);

    // 2. 跳躍按鈕（開火正上方）
    const jumpBtn = d.createElement('button');
    const jumpLabel = labelFor(locale, 'hud.jump');
    jumpBtn.type = 'button';
    jumpBtn.textContent = jumpLabel;
    jumpBtn.setAttribute('aria-label', jumpLabel);
    jumpBtn.dataset.inputControl = 'jump';
    jumpBtn.disabled = !model.isEnabled();
    styleTouchButton(
      jumpBtn,
      ACTION_BTN_PX,
      {
        right: 'calc(24px + env(safe-area-inset-right, 0px))',
        bottom: 'calc(102px + env(safe-area-inset-bottom, 0px))'
      },
      ACTION_BG_IDLE
    );
    wireIsolatedActionButton(jumpBtn, () => model.requestJump());
    jumpButton = jumpBtn;
    actionButtons.push(jumpBtn);
    layer.appendChild(jumpBtn);

    // 3. 換彈按鈕（開火左側）
    const reloadBtn = d.createElement('button');
    const reloadLabel = labelFor(locale, 'hud.reload');
    reloadBtn.type = 'button';
    reloadBtn.textContent = reloadLabel;
    reloadBtn.setAttribute('aria-label', reloadLabel);
    reloadBtn.dataset.inputControl = 'reload';
    reloadBtn.disabled = !model.isEnabled();
    styleTouchButton(
      reloadBtn,
      ACTION_BTN_PX,
      {
        right: 'calc(102px + env(safe-area-inset-right, 0px))',
        bottom: 'calc(24px + env(safe-area-inset-bottom, 0px))'
      },
      ACTION_BG_IDLE
    );
    wireIsolatedActionButton(reloadBtn, () => model.requestReload());
    reloadButton = reloadBtn;
    twoHandStyles.set(reloadBtn, { left: reloadBtn.style.left ?? '', right: reloadBtn.style.right ?? '', bottom: reloadBtn.style.bottom ?? '' });
    actionButtons.push(reloadBtn);
    layer.appendChild(reloadBtn);

    // 4. 切槍按鈕（開火左上方）
    const switchBtn = d.createElement('button');
    const switchLabel = labelFor(locale, 'hud.switch_weapon');
    switchBtn.type = 'button';
    switchBtn.textContent = switchLabel;
    switchBtn.setAttribute('aria-label', switchLabel);
    switchBtn.dataset.inputControl = 'switch-weapon';
    switchBtn.disabled = !model.isEnabled();
    styleTouchButton(
      switchBtn,
      ACTION_BTN_PX,
      {
        right: 'calc(96px + env(safe-area-inset-right, 0px))',
        bottom: 'calc(92px + env(safe-area-inset-bottom, 0px))'
      },
      ACTION_BG_IDLE
    );
    wireIsolatedActionButton(switchBtn, () => model.cycleWeapon(1));
    switchButton = switchBtn;
    twoHandStyles.set(switchBtn, { left: switchBtn.style.left ?? '', right: switchBtn.style.right ?? '', bottom: switchBtn.style.bottom ?? '' });
    actionButtons.push(switchBtn);
    layer.appendChild(switchBtn);

    // 5. 衝刺按鈕（左側搖桿上方，切換開關，方便單手拇指操作）
    const sBtn = d.createElement('button');
    const sprintLabel = labelFor(locale, 'hud.sprint');
    sBtn.type = 'button';
    sBtn.textContent = sprintLabel;
    sBtn.setAttribute('aria-label', sprintLabel);
    sBtn.setAttribute('aria-pressed', 'false');
    sBtn.dataset.inputControl = 'sprint';
    sBtn.disabled = !model.isEnabled();
    styleTouchButton(
      sBtn,
      ACTION_BTN_PX,
      {
        left: 'calc(20px + env(safe-area-inset-left, 0px))',
        bottom: 'calc(156px + env(safe-area-inset-bottom, 0px))'
      },
      ACTION_BG_IDLE
    );
    sprintButton = sBtn;
    wireIsolatedActionButton(sBtn, () => {
      touchSprintToggled = !touchSprintToggled;
      model.setSprint('touch', touchSprintToggled);
      updateSprintVisual();
    });
    actionButtons.push(sBtn);
    layer.appendChild(sBtn);

    controlsLayer = layer;
    mountRoot().appendChild(layer);
    syncControlsVisibility();
  }

  function localPoint(event: PointerEvent): { x: number; y: number } {
    const rect = surface.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function applyOneHand(result: OneHandResultLike): void {
    if (result.moveChanged) model.setMove('touch', result.move.x, result.move.y);
    if (result.lookDx !== 0 || result.lookDy !== 0) {
      const sensitivity =
        (options.touchSensitivity ?? DEFAULT_TOUCH_SENSITIVITY) * controlSettings.sensitivityMultiplier;
      model.addLookPixels(result.lookDx, result.lookDy, sensitivity);
    }
    renderStick(result);
  }

  function releaseAutoFire(): void {
    if (autoFireTriggerHeld || autoFireState.triggerDown) model.releaseFire('auto');
    autoFireTriggerHeld = false;
    autoFireState = INITIAL_AUTO_FIRE_STATE;
    lastAutoFireAt = null;
  }

  function clearOneHandPointer(): void {
    const r = oneHand.clear();
    if (r.moveChanged) model.setMove('touch', 0, 0);
  }

  function applyControlLayout(): void {
    if (!controlsLayer) return;
    const mode = controlSettings.mode;
    controlsLayer.dataset.controlMode = mode;
    const one = isOneHandMode(mode);
    const hide = (btn: HTMLButtonElement | null, hidden: boolean): void => {
      if (!btn) return;
      btn.style.display = hidden ? 'none' : 'flex';
      btn.setAttribute('aria-hidden', hidden ? 'true' : 'false');
    };
    // 單手模式且自動開火開啟時隱藏手動開火；自動開火關閉時顯示鏡像手動開火鈕。
    // 跳躍與衝刺在單手模式一併隱藏，避免與側邊快捷鍵或武器 HUD 重疊。
    const showManualFire = one && !controlSettings.autoFireEnabled;
    hide(fireButton, one && !showManualFire);
    if (fireButton) {
      if (!one && fireTwoHandStyle) {
        fireButton.style.left = fireTwoHandStyle.left;
        fireButton.style.right = fireTwoHandStyle.right;
        fireButton.style.bottom = fireTwoHandStyle.bottom;
      } else if (showManualFire) {
        if (mode === 'one-hand-left') {
          // 左手：左側直排，手動開火在切槍上方。
          fireButton.style.right = 'auto';
          fireButton.style.left = 'calc(76px + env(safe-area-inset-left, 0px))';
          fireButton.style.bottom = 'calc(192px + env(safe-area-inset-bottom, 0px))';
        } else {
          // 右手：右側直排，手動開火在切槍上方。
          fireButton.style.left = 'auto';
          fireButton.style.right = 'calc(12px + env(safe-area-inset-right, 0px))';
          fireButton.style.bottom = 'calc(144px + env(safe-area-inset-bottom, 0px))';
        }
      }
    }
    hide(jumpButton, one);
    hide(sprintButton, one);
    const side = quickButtonSide(mode);
    for (const btn of [reloadButton, switchButton]) {
      if (!btn) continue;
      const original = twoHandStyles.get(btn);
      if (!one && original) {
        btn.style.left = original.left;
        btn.style.right = original.right;
        btn.style.bottom = original.bottom;
      }
    }
    if (one && reloadButton && switchButton) {
      const edge = side === 'left' ? 'left' : 'right';
      const other = side === 'left' ? 'right' : 'left';
      // 左手模式：武器 HUD 位於左下，快捷鍵改放在武器面板上方的左側拇指可及區。
      const reloadBottom = side === 'left' ? 214 : 20;
      const switchBottom = side === 'left' ? 276 : 82;
      const reloadInset = side === 'left' ? 16 : 12;
      const switchInset = side === 'left' ? 16 : 12;
      reloadButton.style[other] = 'auto';
      reloadButton.style[edge] = `calc(${reloadInset}px + env(safe-area-inset-${edge}, 0px))`;
      reloadButton.style.bottom = `calc(${reloadBottom}px + env(safe-area-inset-bottom, 0px))`;
      switchButton.style[other] = 'auto';
      switchButton.style[edge] = `calc(${switchInset}px + env(safe-area-inset-${edge}, 0px))`;
      switchButton.style.bottom = `calc(${switchBottom}px + env(safe-area-inset-bottom, 0px))`;
    }
  }

  function setControlSettings(next: ControlSettings): void {
    const normalized = resolveControlSettings(next);
    const modeChanged = normalized.mode !== controlSettings.mode;
    const autoChanged = normalized.autoFireEnabled !== controlSettings.autoFireEnabled;
    controlSettings = normalized;
    if (modeChanged) {
      touch.clear();
      clearOneHandPointer();
      model.setMove('touch', 0, 0);
      renderStick({ moveChanged: false, move: { x: 0, y: 0 }, lookDx: 0, lookDy: 0, stick: null });
    }
    if (modeChanged || autoChanged || !isOneHandMode(normalized.mode) || !normalized.autoFireEnabled) {
      releaseAutoFire();
    }
    applyControlLayout();
  }

  function nowMs(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  function updateSnapshot(snapshot: GameSnapshot, deltaMs?: number): void {
    const now = nowMs();
    if (deltaMs === undefined && lastSnapshotSeen) {
      const dup =
        lastSnapshotSeen.tick === snapshot.tick &&
        lastSnapshotSeen.phase === snapshot.phase &&
        now - lastSnapshotSeen.at < 4;
      if (dup) return;
    }
    lastSnapshotSeen = { tick: snapshot.tick, phase: snapshot.phase, at: now };
    const delta = deltaMs ?? (lastAutoFireAt === null ? 0 : Math.max(0, now - lastAutoFireAt));
    lastAutoFireAt = now;
    const weapon = snapshot.player.weapon;
    const enabledNow = model.isEnabled();
    const fireMode: 'semi' | 'auto' = weapon?.fireMode ?? 'auto';
    // 武器射擊模式改變（semi ↔ auto）：先釋放自動開火扳機並重置狀態機，再以新武器步進。
    if (lastAutoFireMode !== null && lastAutoFireMode !== fireMode) {
      releaseAutoFire();
    }
    lastAutoFireMode = fireMode;
    const result = stepAutoFire(autoFireState, {
      deltaMs: delta,
      controlMode: controlSettings.mode,
      autoFireEnabled: controlSettings.autoFireEnabled && enabledNow,
      phase: snapshot.phase,
      target: snapshot.crosshairTarget ?? null,
      ammoInMag: weapon?.ammoInMag ?? 0,
      reloading: weapon?.reloading ?? false,
      fireMode,
      ...(snapshot.fireCooldownMs !== undefined ? { fireCooldownMs: snapshot.fireCooldownMs } : {})
    });
    autoFireState = result.state;
    for (const trigger of result.fire) {
      if (trigger === 'press') {
        if (fireMode === 'semi') {
          model.requestFire();
        } else if (enabledNow) {
          model.pressFire('auto');
          autoFireTriggerHeld = true;
        }
      } else if (trigger === 'release') {
        model.releaseFire('auto');
        autoFireTriggerHeld = false;
      }
      // 'hold'：連發武器由 drain 在扳機按住期間每幀送出 hold。
    }
    // 狀態機處於 firing / releasing 但 'auto' 扳機未按住（例如 semi → auto 或重新啟用）：補送 press。
    if (
      fireMode === 'auto' &&
      enabledNow &&
      (autoFireState.status === 'firing' || autoFireState.status === 'releasing') &&
      !autoFireTriggerHeld
    ) {
      model.pressFire('auto');
      autoFireTriggerHeld = true;
    }
    if (snapshot.phase !== 'playing') clearOneHandPointer();
  }

  function resetAll(): void {
    clearOneHandPointer();
    releaseAutoFire();
    keyboard.clear();
    sprintKeys.clear();
    touchSprintToggled = false;
    model.clearAll(model.isEnabled());
    touch.clear();
    mouseDragging = false;
    mouseFireActive = false;
    lastMouse = null;
    mousePointers.clear();
    firePointers.clear();
    controlPointers.clear();
    updateFireVisual();
    updateSprintVisual();
    renderStick({ moveChanged: false, move: { x: 0, y: 0 }, lookDx: 0, lookDy: 0, stick: null });
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!model.isEnabled()) return;

    if (isJumpKey(event.code)) {
      event.preventDefault();
      if (!event.repeat) model.requestJump();
      return;
    }

    if (isSprintKey(event.code)) {
      sprintKeys.add(event.code);
      model.setSprint('keyboard', true);
      return;
    }

    if (isReloadKey(event.code)) {
      event.preventDefault();
      if (!event.repeat) model.requestReload();
      return;
    }

    if (isCycleWeaponKey(event.code)) {
      event.preventDefault();
      if (!event.repeat) model.cycleWeapon(1);
      return;
    }

    const slotIdx = weaponSlotIndexFromKey(event.code);
    if (slotIdx >= 0) {
      event.preventDefault();
      if (!event.repeat) model.requestSwitchWeaponSlot(slotIdx);
      return;
    }

    if (keyboard.press(event.code)) {
      event.preventDefault();
      updateKeyboard();
    }
  }

  function onKeyUp(event: KeyboardEvent): void {
    if (isSprintKey(event.code)) {
      sprintKeys.delete(event.code);
      if (sprintKeys.size === 0) model.setSprint('keyboard', false);
      return;
    }
    if (keyboard.release(event.code)) updateKeyboard();
  }

  function onWheel(event: WheelEvent): void {
    if (!model.isEnabled()) return;
    if (event.deltaY === 0) return;
    event.preventDefault();
    model.cycleWeapon(event.deltaY > 0 ? 1 : -1);
  }

  function onPointerDown(event: PointerEvent): void {
    if (!model.isEnabled()) return;
    if (controlPointers.has(event.pointerId) || isFromControls(event)) return;
    if (event.pointerType === 'mouse') {
      mousePointers.add(event.pointerId);
      if (usePointerLock && !locked()) {
        try {
          const result = surface.requestPointerLock?.() as unknown;
          if (result instanceof Promise) result.catch(() => undefined);
        } catch {
          // Pointer Lock 不可用時退回拖曳轉向。
        }
      }
      if (event.button === 0) {
        mouseFireActive = true;
        model.pressFire('mouse');
        try {
          surface.setPointerCapture?.(event.pointerId);
        } catch {
          // 忽略無法捕捉的指標。
        }
        mouseDragging = true;
        lastMouse = { x: event.clientX, y: event.clientY };
      }
      return;
    }
    event.preventDefault();
    try {
      surface.setPointerCapture?.(event.pointerId);
    } catch {
      // 忽略無法捕捉的指標。
    }
    const p = localPoint(event);
    if (oneHandActive()) {
      renderStick(oneHand.start({ pointerId: event.pointerId, ...p }));
      return;
    }
    applyTouch(touch.start({ pointerId: event.pointerId, ...p }, surface.getBoundingClientRect().width));
  }

  function onPointerMove(event: PointerEvent): void {
    if (!model.isEnabled()) return;
    if (controlPointers.has(event.pointerId) || isFromControls(event)) return;
    if (event.pointerType === 'mouse') {
      if (locked()) {
        model.addLookPixels(event.movementX, event.movementY, model.mouseSensitivity);
        return;
      }
      if (dragLook && mouseDragging && lastMouse) {
        model.addLookPixels(
          event.clientX - lastMouse.x,
          event.clientY - lastMouse.y,
          model.mouseSensitivity
        );
        lastMouse = { x: event.clientX, y: event.clientY };
      }
      return;
    }
    event.preventDefault();
    if (oneHandActive()) {
      applyOneHand(oneHand.move({ pointerId: event.pointerId, ...localPoint(event) }));
      return;
    }
    applyTouch(touch.move({ pointerId: event.pointerId, ...localPoint(event) }));
  }

  function onPointerUp(event: PointerEvent): void {
    if (controlPointers.has(event.pointerId) || isFromControls(event)) return;
    if (event.pointerType === 'mouse') {
      mousePointers.delete(event.pointerId);
      if (surface.hasPointerCapture?.(event.pointerId)) {
        surface.releasePointerCapture(event.pointerId);
      }
      if (event.button === 0) {
        mouseDragging = false;
        lastMouse = null;
        if (mouseFireActive) {
          mouseFireActive = false;
          model.releaseFire('mouse');
        }
      }
      return;
    }
    if (oneHandActive() || oneHand.activePointerId === event.pointerId) {
      applyOneHand(oneHand.end(event.pointerId));
      return;
    }
    // 只結束這根手指：放開搖桿手指不影響轉向手指，反之亦然。
    applyTouch(touch.end(event.pointerId));
  }

  function onPointerCancel(event: PointerEvent): void {
    if (controlPointers.has(event.pointerId) || isFromControls(event)) return;
    // 滑鼠放開按鍵後釋放捕捉也會觸發 lostpointercapture，不能當成取消。
    if (event.type === 'lostpointercapture' && event.pointerType === 'mouse') return;
    if (event.pointerType === 'mouse') {
      mousePointers.delete(event.pointerId);
      mouseDragging = false;
      lastMouse = null;
      if (mouseFireActive) {
        mouseFireActive = false;
        model.releaseFire('mouse');
      }
      return;
    }
    if (oneHandActive() || oneHand.activePointerId === event.pointerId) {
      applyOneHand(oneHand.end(event.pointerId));
      return;
    }
    applyTouch(touch.end(event.pointerId));
  }

  function onVisibility(): void {
    if (doc().visibilityState === 'hidden') resetAll();
  }

  function onStorageEvent(event: Event): void {
    const e = event as StorageEvent;
    if (e.key === null || e.key === CONTROL_SETTINGS_STORAGE_KEY) {
      setControlSettings(settingsStore.load());
    }
  }

  return {
    attach(): void {
      if (attached) return;
      attached = true;
      const w = win();
      listen(w, 'keydown', onKeyDown as (e: never) => void);
      listen(w, 'keyup', onKeyUp as (e: never) => void);
      listen(w, 'blur', resetAll);
      listen(doc(), 'visibilitychange', onVisibility);
      listen(surface, 'pointerdown', onPointerDown as (e: never) => void);
      listen(surface, 'pointermove', onPointerMove as (e: never) => void);
      listen(surface, 'pointerup', onPointerUp as (e: never) => void);
      listen(surface, 'pointercancel', onPointerCancel as (e: never) => void);
      listen(surface, 'lostpointercapture', onPointerCancel as (e: never) => void);
      listen(surface, 'wheel', onWheel as (e: never) => void, { passive: false });
      listen(w, 'storage', onStorageEvent);
      controlSettings = settingsStore.load();
      listen(surface, 'contextmenu', ((e: Event) => e.preventDefault()) as (e: never) => void);
      previousTouchAction = surface.style.touchAction;
      surface.style.touchAction = 'none';
      createStickVisual();
      createTouchControls();
      applyControlLayout();
    },
    detach(): void {
      if (!attached) return;
      attached = false;
      for (const off of cleanups.splice(0)) off();
      keyboard.clear();
      sprintKeys.clear();
      touchSprintToggled = false;
      model.clearAll(false);
      touch.clear();
      mouseDragging = false;
      mouseFireActive = false;
      lastMouse = null;
      mousePointers.clear();
      firePointers.clear();
      controlPointers.clear();
      surface.style.touchAction = previousTouchAction;
      clearOneHandPointer();
      releaseAutoFire();
      stickBase?.remove();
      stickBase = null;
      stickKnob = null;
      controlsLayer?.remove();
      controlsLayer = null;
      fireButton = null;
      sprintButton = null;
      actionButtons.length = 0;
    },
    drain(): GameCommand[] {
      const commands = model.drain();
      if (options.onCommand) {
        for (const command of commands) options.onCommand(command);
      }
      return commands;
    },
    setEnabled(enabled: boolean): void {
      if (!enabled) {
        releaseAutoFire();
        clearOneHandPointer();
        keyboard.clear();
        sprintKeys.clear();
        touchSprintToggled = false;
        touch.clear();
        mouseDragging = false;
        mouseFireActive = false;
        lastMouse = null;
        firePointers.clear();
        controlPointers.clear();
        updateFireVisual();
        updateSprintVisual();
      }
      model.setEnabled(enabled);
      renderStick({ moveChanged: false, move: { x: 0, y: 0 }, lookDx: 0, lookDy: 0, stick: null });
      syncControlsVisibility();
    },
    isEnabled(): boolean {
      return model.isEnabled();
    },
    setActiveWeapon(weaponId: string): void {
      model.setActiveWeapon(weaponId);
    },
    reset(): void {
      resetAll();
    },
    updateSnapshot,
    setControlSettings,
    getControlSettings(): ControlSettings {
      return { ...controlSettings };
    }
  };
}
