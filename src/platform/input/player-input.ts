import enLocale from '../../../data/locales/en.json';
import zhTwLocale from '../../../data/locales/zh-TW.json';
import type { GameCommand } from '../../contracts/game';
import {
  InputModel,
  KeyboardMove,
  TouchTracker,
  isFireKey,
  type InputOptions,
  type TouchTrackerOptions,
  type TouchTrackerResult
} from './input-model';

export type InputLocale = 'zh-TW' | 'en';

export interface PlayerInputOptions extends InputOptions, TouchTrackerOptions {
  /** 接收指標事件的元素，通常是遊戲 canvas 或其容器。 */
  surface: HTMLElement;
  /** 鍵盤事件監聽目標，預設 window。 */
  keyboardTarget?: Window;
  /** 觸控搖桿與開火鈕掛載容器，預設 document.body。 */
  controlsContainer?: HTMLElement;
  /** 滑鼠點擊 surface 時要求 Pointer Lock，預設 true。 */
  pointerLock?: boolean;
  /** 未鎖定時，按住滑鼠左鍵拖曳也可轉向，預設 true。 */
  dragLookWithoutLock?: boolean;
  /** 顯示觸控搖桿與開火按鈕，預設 true。 */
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
  /** 啟用或停用輸入。停用時清空輸入。 */
  setEnabled(enabled: boolean): void;
  isEnabled(): boolean;
  /** 清空所有按住的輸入（例如失焦）。 */
  reset(): void;
}

const STICK_BASE_PX = 112; // 觸控熱區 ≥ 44x44 CSS px
const STICK_KNOB_PX = 48;
const FIRE_BTN_PX = 68; // 依 ART_GUIDE.md：最小 56 px，建議 64–72 px 圓形
const FIRE_BG_IDLE = 'rgba(194, 24, 91, 0.55)';
const FIRE_BG_PRESSED = 'rgba(194, 24, 91, 0.88)';

const FIRE_LABELS: Readonly<Record<InputLocale, string>> = {
  'zh-TW': zhTwLocale['hud.fire'] ?? 'hud.fire',
  en: enLocale['hud.fire'] ?? zhTwLocale['hud.fire'] ?? 'hud.fire'
};

function resolveLocale(explicit?: InputLocale): InputLocale {
  if (explicit) return explicit;
  const lang = typeof navigator !== 'undefined' ? navigator.language : '';
  return lang.toLowerCase().startsWith('en') ? 'en' : 'zh-TW';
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
  let lastMouse: { x: number; y: number } | null = null;
  const mousePointers = new Set<number>();
  const firePointers = new Set<number>();
  let stickBase: HTMLDivElement | null = null;
  let stickKnob: HTMLDivElement | null = null;
  let fireButton: HTMLButtonElement | null = null;
  let previousTouchAction = '';
  const cleanups: Array<() => void> = [];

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

  function isFromFireButton(event: Event): boolean {
    if (!fireButton) return false;
    const target = event.target;
    return target === fireButton || (typeof Node !== 'undefined' && target instanceof Node && fireButton.contains(target));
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
    if (!result.stick) {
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

  function createFireButton(): void {
    if (!showTouch) return;
    const d = doc();
    const label = FIRE_LABELS[locale];
    const btn = d.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.setAttribute('aria-label', label);
    btn.dataset.inputFire = 'true';
    btn.disabled = !model.isEnabled();
    Object.assign(btn.style, {
      position: 'fixed',
      right: 'calc(20px + env(safe-area-inset-right, 0px))',
      bottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
      width: `${FIRE_BTN_PX}px`,
      height: `${FIRE_BTN_PX}px`,
      minWidth: '56px',
      minHeight: '56px',
      borderRadius: '50%',
      border: '2.5px solid rgba(255, 255, 255, 0.9)',
      background: FIRE_BG_IDLE,
      color: '#FFFFFF',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      fontSize: '14px',
      fontWeight: '700',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '0',
      margin: '0',
      boxSizing: 'border-box',
      userSelect: 'none',
      webkitUserSelect: 'none',
      touchAction: 'none',
      cursor: 'pointer',
      zIndex: '15',
      opacity: model.isEnabled() ? '1' : '0.45'
    });

    const onFirePointerDown = (event: PointerEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      if (!model.isEnabled()) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      firePointers.add(event.pointerId);
      try {
        btn.setPointerCapture?.(event.pointerId);
      } catch {
        // 忽略無法捕捉的指標。
      }
      updateFireVisual();
      model.requestFire();
    };

    const onFirePointerMove = (event: PointerEvent): void => {
      event.stopPropagation();
    };

    const onFirePointerEnd = (event: PointerEvent): void => {
      event.stopPropagation();
      if (firePointers.delete(event.pointerId)) {
        updateFireVisual();
      }
    };

    const onFireKeyDown = (event: KeyboardEvent): void => {
      if (event.code === 'Enter' && !event.repeat && model.isEnabled()) {
        event.preventDefault();
        event.stopPropagation();
        model.requestFire();
      }
    };

    listen(btn, 'pointerdown', onFirePointerDown as (e: never) => void);
    listen(btn, 'pointermove', onFirePointerMove as (e: never) => void);
    listen(btn, 'pointerup', onFirePointerEnd as (e: never) => void);
    listen(btn, 'pointercancel', onFirePointerEnd as (e: never) => void);
    listen(btn, 'lostpointercapture', onFirePointerEnd as (e: never) => void);
    listen(btn, 'keydown', onFireKeyDown as (e: never) => void);
    listen(btn, 'click', ((e: Event) => e.stopPropagation()) as (e: never) => void);
    listen(btn, 'contextmenu', ((e: Event) => e.preventDefault()) as (e: never) => void);

    fireButton = btn;
    mountRoot().appendChild(btn);
  }

  function localPoint(event: PointerEvent): { x: number; y: number } {
    const rect = surface.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function resetAll(): void {
    keyboard.clear();
    model.clearAll();
    touch.clear();
    mouseDragging = false;
    lastMouse = null;
    mousePointers.clear();
    firePointers.clear();
    updateFireVisual();
    renderStick({ moveChanged: false, move: { x: 0, y: 0 }, lookDx: 0, lookDy: 0, stick: null });
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isFireKey(event.code)) {
      event.preventDefault();
      if (!event.repeat) model.requestFire();
      return;
    }
    if (keyboard.press(event.code)) {
      event.preventDefault();
      updateKeyboard();
    }
  }

  function onKeyUp(event: KeyboardEvent): void {
    if (keyboard.release(event.code)) updateKeyboard();
  }

  function onPointerDown(event: PointerEvent): void {
    if (!model.isEnabled()) return;
    if (firePointers.has(event.pointerId) || isFromFireButton(event)) return;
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
        model.requestFire();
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
    applyTouch(touch.start({ pointerId: event.pointerId, ...p }, surface.getBoundingClientRect().width));
  }

  function onPointerMove(event: PointerEvent): void {
    if (!model.isEnabled()) return;
    if (firePointers.has(event.pointerId) || isFromFireButton(event)) return;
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
    applyTouch(touch.move({ pointerId: event.pointerId, ...localPoint(event) }));
  }

  function onPointerUp(event: PointerEvent): void {
    if (firePointers.has(event.pointerId) || isFromFireButton(event)) return;
    if (event.pointerType === 'mouse') {
      mousePointers.delete(event.pointerId);
      if (surface.hasPointerCapture?.(event.pointerId)) {
        surface.releasePointerCapture(event.pointerId);
      }
      if (event.button === 0) {
        mouseDragging = false;
        lastMouse = null;
      }
      return;
    }
    // 只結束這根手指：放開搖桿手指不影響轉向手指，反之亦然。
    applyTouch(touch.end(event.pointerId));
  }

  function onPointerCancel(event: PointerEvent): void {
    if (firePointers.has(event.pointerId) || isFromFireButton(event)) return;
    // 滑鼠放開按鍵後釋放捕捉也會觸發 lostpointercapture，不能當成取消。
    if (event.type === 'lostpointercapture' && event.pointerType === 'mouse') return;
    if (event.pointerType === 'mouse') {
      mousePointers.delete(event.pointerId);
      mouseDragging = false;
      lastMouse = null;
      return;
    }
    applyTouch(touch.end(event.pointerId));
  }

  function onVisibility(): void {
    if (doc().visibilityState === 'hidden') resetAll();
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
      listen(surface, 'contextmenu', ((e: Event) => e.preventDefault()) as (e: never) => void);
      previousTouchAction = surface.style.touchAction;
      surface.style.touchAction = 'none';
      createStickVisual();
      createFireButton();
    },
    detach(): void {
      if (!attached) return;
      attached = false;
      for (const off of cleanups.splice(0)) off();
      resetAll();
      surface.style.touchAction = previousTouchAction;
      stickBase?.remove();
      stickBase = null;
      stickKnob = null;
      fireButton?.remove();
      fireButton = null;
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
        keyboard.clear();
        touch.clear();
        mouseDragging = false;
        lastMouse = null;
        firePointers.clear();
        updateFireVisual();
        renderStick({ moveChanged: false, move: { x: 0, y: 0 }, lookDx: 0, lookDy: 0, stick: null });
      }
      model.setEnabled(enabled);
      if (fireButton) {
        fireButton.disabled = !enabled;
        fireButton.style.opacity = enabled ? '1' : '0.45';
      }
    },
    isEnabled(): boolean {
      return model.isEnabled();
    },
    reset(): void {
      resetAll();
    }
  };
}
