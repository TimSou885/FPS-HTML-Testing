import {
  CONTROL_MODES,
  CONTROL_SENSITIVITY_MAX,
  CONTROL_SENSITIVITY_MIN,
  type ControlMode,
  type ControlSettings
} from '../contracts/control-settings';
import {
  CONTROL_SETTINGS_STORAGE_KEY,
  DEFAULT_CONTROL_SETTINGS,
  resolveControlSettings,
  serializeControlSettings
} from '../contracts/control-settings';

/** 同分頁內設定變更事件（window）。須與 platform 的 CONTROL_SETTINGS_EVENT 一致。 */
export const CONTROL_SETTINGS_EVENT = 'fps-html-testing:control-settings';

function readStored(): ControlSettings {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return { ...DEFAULT_CONTROL_SETTINGS };
    return resolveControlSettings(window.localStorage.getItem(CONTROL_SETTINGS_STORAGE_KEY));
  } catch {
    return { ...DEFAULT_CONTROL_SETTINGS };
  }
}

function writeStored(settings: ControlSettings): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(CONTROL_SETTINGS_STORAGE_KEY, serializeControlSettings(settings));
  } catch {
    // 儲存不可用或容量不足：仍廣播記憶體中的設定，不阻止操作。
  }
}

function broadcastControlSettings(settings: ControlSettings, target?: EventTarget | null): void {
  if (!target || typeof CustomEvent === 'undefined') return;
  try {
    target.dispatchEvent(new CustomEvent(CONTROL_SETTINGS_EVENT, { detail: settings }));
  } catch {
    // 忽略廣播失敗。
  }
}
import { tWithFallback, type Locale } from './i18n';

/** S-008 鎖定語系鍵的內建備援（ADR-007 §6）。en 缺鍵時絕不回退中文。 */
export const S008_FALLBACK_MESSAGES: Readonly<Record<Locale, Readonly<Record<string, string>>>> = {
  'zh-TW': {
    'settings.controls': '操作設定',
    'settings.controls.mode': '操作模式',
    'settings.controls.two_hand': '雙手標準',
    'settings.controls.one_hand_right': '單手（右手）',
    'settings.controls.one_hand_left': '單手（左手）',
    'settings.controls.auto_fire': '自動開火',
    'settings.controls.sensitivity': '觸控靈敏度',
    'hud.auto_fire': '自動開火'
  },
  en: {
    'settings.controls': 'Controls',
    'settings.controls.mode': 'Control Mode',
    'settings.controls.two_hand': 'Two-Hand',
    'settings.controls.one_hand_right': 'One-Hand (Right)',
    'settings.controls.one_hand_left': 'One-Hand (Left)',
    'settings.controls.auto_fire': 'Auto-Fire',
    'settings.controls.sensitivity': 'Touch Sensitivity',
    'hud.auto_fire': 'Auto-Fire'
  }
};

export function tS008(locale: Locale, key: string): string {
  return tWithFallback(locale, key, S008_FALLBACK_MESSAGES);
}

const MODE_KEYS: Readonly<Record<ControlMode, string>> = {
  'two-hand': 'settings.controls.two_hand',
  'one-hand-right': 'settings.controls.one_hand_right',
  'one-hand-left': 'settings.controls.one_hand_left'
};

export const CONTROL_SETTINGS_PANEL_CSS = [
  '[data-controls-settings="true"]{display:flex;flex-direction:column;gap:8px;margin-top:4px;padding:10px;border-radius:12px;border:1px solid rgba(255,255,255,0.22);background:rgba(2,6,23,0.45);text-align:left;}',
  '[data-controls-heading="true"]{margin:0;font-size:clamp(0.95rem,2.6vw,1.05rem);font-weight:700;text-align:center;}',
  '[data-controls-label="true"]{font-size:0.85rem;font-weight:600;color:#cbd5e1;}',
  '[data-controls-modes="true"]{display:flex;flex-direction:column;gap:6px;}',
  '[data-ui="game-menu"] button[data-controls-mode]{min-height:44px;padding:8px 12px;text-align:left;display:flex;align-items:center;gap:8px;}',
  '[data-ui="game-menu"] button[data-controls-mode][aria-checked="true"]{border-color:#38bdf8;background:rgba(14,116,144,0.55);}',
  '[data-controls-mark="true"]{display:inline-block;width:1.2em;font-weight:800;}',
  '[data-ui="game-menu"] button[data-controls-auto-fire="true"]{min-height:44px;display:flex;align-items:center;gap:8px;text-align:left;}',
  '[data-ui="game-menu"] button[data-controls-auto-fire="true"][aria-checked="true"]{border-color:#38bdf8;}',
  '[data-controls-sensitivity-row="true"]{display:flex;align-items:center;gap:10px;min-height:44px;}',
  '[data-controls-sensitivity="true"]{flex:1 1 auto;min-height:44px;accent-color:#38bdf8;}',
  '[data-controls-sensitivity="true"]:focus-visible{outline:3px solid #ff4fa3;outline-offset:2px;}',
  '[data-controls-sensitivity-value="true"]{min-width:3.2em;text-align:right;font-variant-numeric:tabular-nums;font-weight:700;}'
].join('');

export interface ControlSettingsPanelOptions {
  doc: Document;
  locale: Locale;
  /** 測試可注入讀寫；預設使用 window.localStorage 的 controls 鍵。 */
  storage?: {
    load(): ControlSettings;
    save(settings: ControlSettings): void;
  };
}

export interface ControlSettingsPanel {
  readonly element: HTMLElement;
  setLocale(locale: Locale): void;
  getSettings(): ControlSettings;
  dispose(): void;
}

/**
 * 暫停選單內的操作設定面板（S-008）。
 * 變更立即寫入 fps_html_testing.controls.v1 並廣播給輸入層與 HUD。
 */
export function createControlSettingsPanel(options: ControlSettingsPanelOptions): ControlSettingsPanel {
  const { doc } = options;
  let locale = options.locale;
  const store = options.storage ?? { load: readStored, save: writeStored };
  let settings: ControlSettings = resolveControlSettings(store.load());
  const cleanups: Array<() => void> = [];

  const root = doc.createElement('section');
  root.dataset.controlsSettings = 'true';
  root.setAttribute('role', 'group');

  const heading = doc.createElement('h3');
  heading.dataset.controlsHeading = 'true';
  root.appendChild(heading);

  const modeLabel = doc.createElement('div');
  modeLabel.dataset.controlsLabel = 'true';
  modeLabel.id = 'controls-mode-label';
  root.appendChild(modeLabel);

  const modes = doc.createElement('div');
  modes.dataset.controlsModes = 'true';
  modes.setAttribute('role', 'radiogroup');
  modes.setAttribute('aria-labelledby', modeLabel.id);
  const modeButtons = new Map<ControlMode, { btn: HTMLButtonElement; mark: HTMLElement; text: HTMLElement }>();
  for (const mode of CONTROL_MODES) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.dataset.controlsMode = mode;
    btn.setAttribute('role', 'radio');
    const mark = doc.createElement('span');
    mark.dataset.controlsMark = 'true';
    mark.setAttribute('aria-hidden', 'true');
    const text = doc.createElement('span');
    text.dataset.controlsModeText = 'true';
    btn.appendChild(mark);
    btn.appendChild(text);
    btn.addEventListener('click', () => commit({ ...settings, mode }));
    modes.appendChild(btn);
    modeButtons.set(mode, { btn, mark, text });
  }
  root.appendChild(modes);

  const autoBtn = doc.createElement('button');
  autoBtn.type = 'button';
  autoBtn.dataset.controlsAutoFire = 'true';
  autoBtn.setAttribute('role', 'switch');
  const autoMark = doc.createElement('span');
  autoMark.dataset.controlsMark = 'true';
  autoMark.setAttribute('aria-hidden', 'true');
  const autoText = doc.createElement('span');
  autoBtn.appendChild(autoMark);
  autoBtn.appendChild(autoText);
  autoBtn.addEventListener('click', () =>
    commit({ ...settings, autoFireEnabled: !settings.autoFireEnabled })
  );
  root.appendChild(autoBtn);

  const sensLabel = doc.createElement('label');
  sensLabel.dataset.controlsLabel = 'true';
  sensLabel.htmlFor = 'controls-sensitivity';
  root.appendChild(sensLabel);

  const sensRow = doc.createElement('div');
  sensRow.dataset.controlsSensitivityRow = 'true';
  const slider = doc.createElement('input');
  slider.type = 'range';
  slider.id = 'controls-sensitivity';
  slider.dataset.controlsSensitivity = 'true';
  slider.min = String(CONTROL_SENSITIVITY_MIN);
  slider.max = String(CONTROL_SENSITIVITY_MAX);
  slider.step = '0.1';
  const sensValue = doc.createElement('output');
  sensValue.dataset.controlsSensitivityValue = 'true';
  sensValue.setAttribute('for', slider.id);
  const onSlide = (): void => {
    const value = Number(slider.value);
    if (!Number.isFinite(value)) return;
    commit({ ...settings, sensitivityMultiplier: Math.round(value * 10) / 10 });
  };
  slider.addEventListener('input', onSlide);
  slider.addEventListener('change', onSlide);
  sensRow.appendChild(slider);
  sensRow.appendChild(sensValue);
  root.appendChild(sensRow);

  function commit(next: ControlSettings): void {
    settings = resolveControlSettings(next);
    store.save(settings);
    broadcastControlSettings(settings, doc.defaultView ?? null);
    render();
  }

  function render(): void {
    heading.textContent = tS008(locale, 'settings.controls');
    root.setAttribute('aria-label', heading.textContent);
    modeLabel.textContent = tS008(locale, 'settings.controls.mode');
    for (const [mode, parts] of modeButtons) {
      const selected = settings.mode === mode;
      parts.btn.setAttribute('aria-checked', selected ? 'true' : 'false');
      parts.btn.tabIndex = selected ? 0 : -1;
      parts.mark.textContent = selected ? '●' : '○';
      parts.text.textContent = tS008(locale, MODE_KEYS[mode]);
    }
    autoBtn.setAttribute('aria-checked', settings.autoFireEnabled ? 'true' : 'false');
    autoMark.textContent = settings.autoFireEnabled ? '☑' : '☐';
    const stateText = settings.autoFireEnabled
      ? locale === 'en'
        ? 'On'
        : '開'
      : locale === 'en'
        ? 'Off'
        : '關';
    autoText.textContent = tS008(locale, 'settings.controls.auto_fire') + ': ' + stateText;
    sensLabel.textContent = tS008(locale, 'settings.controls.sensitivity');
    slider.value = String(settings.sensitivityMultiplier);
    slider.setAttribute('aria-valuetext', settings.sensitivityMultiplier.toFixed(1) + '×');
    sensValue.textContent = settings.sensitivityMultiplier.toFixed(1) + '×';
  }

  // 方向鍵在 radio 之間移動並選取（WAI-ARIA radio group）。
  const onModeKey = (event: Event): void => {
    const key = (event as KeyboardEvent).key;
    if (!['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(key)) return;
    event.preventDefault?.();
    const index = CONTROL_MODES.indexOf(settings.mode);
    const dir = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1;
    const next = CONTROL_MODES[(index + dir + CONTROL_MODES.length) % CONTROL_MODES.length]!;
    commit({ ...settings, mode: next });
    modeButtons.get(next)?.btn.focus?.();
  };
  modes.addEventListener('keydown', onModeKey);
  cleanups.push(() => modes.removeEventListener('keydown', onModeKey));

  render();

  return {
    element: root,
    setLocale(next: Locale): void {
      locale = next;
      render();
    },
    getSettings(): ControlSettings {
      return { ...settings };
    },
    dispose(): void {
      for (const off of cleanups.splice(0)) off();
      root.remove();
    }
  };
}
