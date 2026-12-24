import type { GameCommand } from '../../contracts/game';
import {
  InputModel,
  KeyboardMove,
  TouchTracker,
  type InputOptions,
  type TouchTrackerOptions,
  type TouchTrackerResult
} from './input-model';

export interface PlayerInputOptions extends InputOptions, TouchTrackerOptions {
  /** 接收指標事件的元素，通常是遊戲 canvas 或其容器。 */
  surface: HTMLElement;
  /** 鍵盤事件監聽目標，預設 window。 */
  keyboardTarget?: Window;
  /** 滑鼠點擊 surface 時要求 Pointer Lock，預設 true。 */
  pointerLock?: boolean;
  /** 未鎖定時，按住滑鼠左鍵拖曳也可轉向，預設 true。 */
  dragLookWithoutLock?: boolean;
  /** 顯示觸控搖桿提示，預設 true。 */
  showTouchControls?: boolean;
  /**
   * 若提供，每次 drain 會把指令逐一交給此函式，並回傳核心結果。
   * 未提供時，指令只由 drain() 回傳，由 main.ts 自行 dispatch。
   */
  onCommand?: (command: GameCommand) => unknown;
}

export interface PlayerInput {
  /** 綁定事件監聽。重複呼叫無效。 */
  attach(): void;
  /** 解除監聽、移除觸控提示並清空輸入。 */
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

export function createPlayerInput(options: PlayerInputOptions): PlayerInput {
  const { surface } = options;
  const model = new InputModel(options);
  const keyboard = new KeyboardMove();
  const touch = new TouchTracker(options);
  const usePointerLock = options.pointerLock ?? true;
  const dragLook = options.dragLookWithoutLock ?? true;
  const showTouch = options.showTouchControls ?? true;

  let attached = false;
  let mouseDragging = false;
  let lastMouse: { x: number; y: number } | null = null;
  const mousePointers = new Set<number>();
  let stickBase: HTMLDivElement | null = null;
  let stickKnob: HTMLDivElement | null = null;
  let previousTouchAction = '';
  const cleanups: Array<() => void> = [];

  const doc = (): Document => surface.ownerDocument;
  const win = (): Window => options.keyboardTarget ?? doc().defaultView ?? window;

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

  function updateKeyboard(): void {
    const v = keyboard.vector();
    model.setMove('keyboard', v.x, v.y);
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
    d.body.appendChild(stickBase);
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
    renderStick({ moveChanged: false, move: { x: 0, y: 0 }, lookDx: 0, lookDy: 0, stick: null });
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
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
        renderStick({ moveChanged: false, move: { x: 0, y: 0 }, lookDx: 0, lookDy: 0, stick: null });
      }
      model.setEnabled(enabled);
    },
    isEnabled(): boolean {
      return model.isEnabled();
    },
    reset(): void {
      resetAll();
    }
  };
}
