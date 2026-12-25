import type { GameEvents, GameSnapshot, WaveSnapshot } from '../contracts/game';
import { formatMessage, S007_FALLBACK_MESSAGES, tWithFallback, type Locale } from './i18n';

export interface WaveHudOptions {
  /** 掛載波次 HUD 的容器（通常是戰鬥 HUD 的根節點）。 */
  container: HTMLElement;
  locale: Locale;
  /** 波次開始／清波提示自動隱藏時間（ms），預設 2400。 */
  promptMs?: number;
}

export interface WaveHud {
  /** 依唯讀 Snapshot 更新波次狀態列與整備倒數；snapshot.wave 缺席時隱藏。 */
  update(snapshot: GameSnapshot): void;
  /** 處理 wave.started／wave.intermission／wave.cleared 事件提示。 */
  notifyEvent<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void;
  setLocale(locale: Locale): void;
  /** 清除 DOM、樣式與計時器。 */
  dispose(): void;
}

type PromptKind = 'started' | 'intermission' | 'cleared';

interface PromptState {
  kind: PromptKind;
  wave: number;
  total: number;
  /** 清波事件：下一波編號；最後一波為 null。 */
  nextWave: number | null;
  /** 事件提供的整備剩餘毫秒（snapshot 尚未進入 intermission 時使用）。 */
  remainingMs: number;
}

const DEFAULT_PROMPT_MS = 2400;

const WAVE_CSS = [
  '[data-hud-wave="true"]{position:fixed;top:calc(56px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:2px;max-width:min(60vw,320px);padding:5px 12px;border-radius:10px;background:rgba(15,23,42,0.78);color:#FFFFFF;border:1px solid rgba(255,255,255,0.32);border-left:4px solid #38BDF8;font-size:clamp(0.8125rem,2.3vw,0.95rem);font-weight:700;line-height:1.3;text-align:center;pointer-events:none;font-variant-numeric:tabular-nums;}',
  '[data-hud-wave="true"][data-wave-state="intermission"]{border-left-color:#FBBF24;}',
  '[data-hud-wave="true"][data-wave-state="cleared"]{border-left-color:#34D399;}',
  '[data-hud-wave-line="true"]{display:flex;flex-wrap:wrap;justify-content:center;gap:2px 10px;max-width:100%;word-break:break-word;}',
  '[data-hud-wave-title="true"]{display:none;font-size:0.85em;font-weight:600;color:#CBD5E1;max-width:100%;word-break:break-word;}',
  '[data-hud-wave-countdown="true"]{display:none;color:#FDE68A;}',
  '[data-hud-wave-prompt="true"]{position:fixed;top:calc(104px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);display:none;max-width:min(84vw,440px);padding:8px 16px;border-radius:999px;background:rgba(15,23,42,0.86);color:#FFFFFF;border:1.5px solid rgba(255,255,255,0.7);font-size:clamp(0.9rem,2.8vw,1.1rem);font-weight:800;line-height:1.35;text-align:center;word-break:break-word;pointer-events:none;text-shadow:0 1px 2px rgba(0,0,0,0.8);font-variant-numeric:tabular-nums;animation:hud-wave-prompt-in 180ms ease-out;}',
  '[data-hud-wave-prompt="true"][data-prompt="started"]{border-color:#38BDF8;}',
  '[data-hud-wave-prompt="true"][data-prompt="intermission"]{border-color:#FBBF24;color:#FEF3C7;}',
  '[data-hud-wave-prompt="true"][data-prompt="cleared"]{border-color:#34D399;color:#D1FAE5;}',
'@media (max-width:720px){[data-hud-wave="true"]{top:calc(116px + env(safe-area-inset-top,0px));max-width:min(88vw,340px);}[data-hud-wave-prompt="true"]{top:calc(176px + env(safe-area-inset-top,0px));}}',
    '@keyframes hud-wave-prompt-in{from{opacity:0;transform:translate(-50%,-6px);}to{opacity:1;transform:translate(-50%,0);}}',
  '@media (prefers-reduced-motion:reduce){[data-hud-wave-prompt="true"]{animation:none;}}'
].join('\n');

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function wholeNumber(value: unknown, fallback = 0): number {
  return Math.max(0, Math.round(finiteOr(value, fallback)));
}

function secondsOf(ms: number): number {
  return Math.max(0, Math.ceil(ms / 1000));
}

export function createWaveHud(options: WaveHudOptions): WaveHud {
  const { container } = options;
  const doc = container.ownerDocument;
  const promptMs = options.promptMs ?? DEFAULT_PROMPT_MS;

  let locale: Locale = options.locale;
  let disposed = false;
  let lastSnapshot: GameSnapshot | null = null;
  let prompt: PromptState | null = null;
  /** 整備提示出現後，snapshot 是否已進入過 intermission（避免事件先於 snapshot 時被舊狀態誤收起）。 */
  let intermissionSeenInSnapshot = false;
  let promptTimer: ReturnType<typeof setTimeout> | null = null;

  const styleEl = doc.createElement('style');
  styleEl.dataset.hudStyle = 'wave';
  styleEl.textContent = WAVE_CSS;
  container.appendChild(styleEl);

  const waveEl = doc.createElement('div');
  waveEl.dataset.hudWave = 'true';
  waveEl.setAttribute('role', 'status');
  waveEl.setAttribute('aria-live', 'polite');

  const lineEl = doc.createElement('div');
  lineEl.dataset.hudWaveLine = 'true';
  const waveTextEl = doc.createElement('span');
  waveTextEl.dataset.hudWaveText = 'true';
  const remainingEl = doc.createElement('span');
  remainingEl.dataset.hudWaveRemaining = 'true';
  const countdownEl = doc.createElement('span');
  countdownEl.dataset.hudWaveCountdown = 'true';
  lineEl.appendChild(waveTextEl);
  lineEl.appendChild(remainingEl);
  lineEl.appendChild(countdownEl);

  const titleEl = doc.createElement('div');
  titleEl.dataset.hudWaveTitle = 'true';

  waveEl.appendChild(lineEl);
  waveEl.appendChild(titleEl);
  container.appendChild(waveEl);

  const promptEl = doc.createElement('div');
  promptEl.dataset.hudWavePrompt = 'true';
  promptEl.setAttribute('role', 'status');
  promptEl.setAttribute('aria-live', 'polite');
  container.appendChild(promptEl);

  function clearPromptTimer(): void {
    if (promptTimer !== null) {
      clearTimeout(promptTimer);
      promptTimer = null;
    }
  }

  function hidePrompt(): void {
    clearPromptTimer();
    prompt = null;
    intermissionSeenInSnapshot = false;
    promptEl.textContent = '';
    promptEl.style.display = 'none';
    delete promptEl.dataset.prompt;
  }

  function schedulePromptHide(): void {
    clearPromptTimer();
    promptTimer = setTimeout(() => {
      promptTimer = null;
      if (!disposed) hidePrompt();
    }, promptMs);
  }

  function intermissionSeconds(wave: WaveSnapshot | undefined): number | null {
    if (wave && wave.state === 'intermission') {
      return secondsOf(Math.max(0, finiteOr(wave.intermissionRemainingMs, 0)));
    }
    if (prompt?.kind === 'intermission') {
      return secondsOf(prompt.remainingMs);
    }
    return null;
  }

  function renderPrompt(wave: WaveSnapshot | undefined): void {
    if (!prompt) {
      promptEl.textContent = '';
      promptEl.style.display = 'none';
      delete promptEl.dataset.prompt;
      return;
    }
    // Content 的 4 個 key 都是純標籤（無佔位符），數字與倒數由 HUD 組合在標籤旁。
    // 若日後 locale 文案含 {wave}／{total}／{seconds}，仍會代入。
    const waveLabel = formatMessage(tWithFallback(locale, 'hud.wave'), {
      wave: prompt.wave,
      total: prompt.total
    });
    const waveNumbers = `${waveLabel} ${prompt.wave} / ${prompt.total}`;
    let icon = '▶ ';
    let text: string;
    if (prompt.kind === 'started') {
      text = waveNumbers;
    } else if (prompt.kind === 'intermission') {
      icon = '◷ ';
      const seconds = intermissionSeconds(wave) ?? 0;
      const label = formatMessage(tWithFallback(locale, 'hud.intermission'), {
        wave: prompt.wave,
        total: prompt.total,
        seconds
      });
      text = `${label} · ${waveNumbers} · ${seconds}s`;
    } else {
      icon = '✓ ';
      const label = formatMessage(tWithFallback(locale, 'hud.wave_cleared'), {
        wave: prompt.wave,
        total: prompt.total
      });
      text = `${label} · ${waveNumbers}`;
    }
    promptEl.textContent = icon + text;
    promptEl.dataset.prompt = prompt.kind;
    promptEl.style.display = 'block';
  }

  function render(): void {
    const snapshot = lastSnapshot;
    const wave = snapshot?.wave;
    const phase = snapshot?.phase;
    const visible = !!snapshot && !!wave && phase !== 'title';

    if (!visible || !wave) {
      waveEl.style.display = 'none';
      waveTextEl.textContent = '';
      remainingEl.textContent = '';
      countdownEl.textContent = '';
      titleEl.textContent = '';
      hidePrompt();
      return;
    }

    const current = Math.max(1, wholeNumber(wave.currentWave, 1));
    const total = Math.max(current, wholeNumber(wave.totalWaves, current));
    const state = wave.state;
    waveEl.dataset.waveState = state;
    waveEl.dataset.waveCurrent = String(current);
    waveTextEl.textContent = `${tWithFallback(locale, 'hud.wave')} ${current} / ${total}`;

    if (state === 'intermission') {
      remainingEl.textContent = '';
      remainingEl.style.display = 'none';
      countdownEl.textContent = `◷ ${tWithFallback(locale, 'hud.intermission')} ${intermissionSeconds(wave) ?? 0}s`;
      countdownEl.style.display = 'inline';
    } else {
      countdownEl.textContent = '';
      countdownEl.style.display = 'none';
      remainingEl.textContent = `${tWithFallback(locale, 'hud.wave_remaining')}: ${wholeNumber(wave.remainingInWave)}`;
      remainingEl.style.display = 'inline';
    }

    const titleKey = wave.titleKey;
    const title = typeof titleKey === 'string' && titleKey !== '' ? tWithFallback(locale, titleKey, S007_FALLBACK_MESSAGES) : '';
    if (title !== '') {
      titleEl.textContent = title;
      titleEl.style.display = 'block';
    } else {
      // 標題 key 缺字時不顯示原始 key。
      titleEl.textContent = '';
      titleEl.style.display = 'none';
    }
    waveEl.style.display = 'flex';

    if (phase === 'game-over') {
      // 結束畫面由勝敗橫幅負責，波次提示不再疊加。
      hidePrompt();
      return;
    }
    renderPrompt(wave);
  }

  function showPrompt(next: PromptState): void {
    if (disposed) return;
    const snapshot = lastSnapshot;
    if (snapshot && (!snapshot.wave || snapshot.phase === 'title' || snapshot.phase === 'game-over')) {
      return;
    }
    prompt = next;
    intermissionSeenInSnapshot =
      next.kind === 'intermission' && lastSnapshot?.wave?.state === 'intermission';
    if (next.kind === 'intermission') {
      // 整備提示持續到 snapshot 離開 intermission（或波次模式結束）。
      clearPromptTimer();
    } else {
      schedulePromptHide();
    }
    if (snapshot) render();
    else renderPrompt(undefined);
  }

  return {
    update(snapshot: GameSnapshot): void {
      if (disposed) return;
      lastSnapshot = snapshot;
      const wave = snapshot.wave;
      if (prompt?.kind === 'intermission' && wave) {
        if (wave.state === 'intermission') {
          intermissionSeenInSnapshot = true;
        } else if (intermissionSeenInSnapshot) {
          hidePrompt();
        }
      }
      render();
    },
    notifyEvent<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
      if (disposed) return;
      if (type === 'wave.started') {
        const p = payload as GameEvents['wave.started'];
        showPrompt({
          kind: 'started',
          wave: Math.max(1, wholeNumber(p.waveNumber, 1)),
          total: Math.max(1, wholeNumber(p.totalWaves, 1)),
          nextWave: null,
          remainingMs: 0
        });
        return;
      }
      if (type === 'wave.intermission') {
        const p = payload as GameEvents['wave.intermission'];
        showPrompt({
          kind: 'intermission',
          wave: Math.max(1, wholeNumber(p.nextWaveNumber, 1)),
          total: Math.max(1, wholeNumber(p.totalWaves, 1)),
          nextWave: null,
          remainingMs: Math.max(0, finiteOr(p.remainingMs, 0))
        });
        return;
      }
      if (type === 'wave.cleared') {
        const p = payload as GameEvents['wave.cleared'];
        const nextWave =
          typeof p.nextWaveNumber === 'number' && Number.isFinite(p.nextWaveNumber)
            ? p.nextWaveNumber
            : null;
        showPrompt({
          kind: 'cleared',
          wave: Math.max(1, wholeNumber(p.waveNumber, 1)),
          total: Math.max(1, wholeNumber(p.totalWaves, 1)),
          nextWave,
          remainingMs: 0
        });
      }
    },
    setLocale(next: Locale): void {
      if (disposed) return;
      locale = next;
      render();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      clearPromptTimer();
      prompt = null;
      lastSnapshot = null;
      promptEl.remove();
      waveEl.remove();
      styleEl.remove();
    }
  };
}
