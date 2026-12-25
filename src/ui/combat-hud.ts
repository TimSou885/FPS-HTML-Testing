import type { GameEvents, GameSnapshot } from '../contracts/game';
import type { EventBus } from '../contracts/runtime/event-bus';
import { detectLocale, t, type Locale } from './i18n';

export interface CombatHudOptions {
  /** 掛載 HUD 的容器元素（通常是 #app）。 */
  container: HTMLElement;
  /** 可選：直接訂閱核心 EventBus，自動處理命中與受傷回饋。 */
  events?: Pick<EventBus<GameEvents>, 'on'>;
  /** 語系，未提供時依瀏覽器語系自動判斷（預設 zh-TW）。 */
  locale?: Locale;
  /** 準星命中回饋持續時間（ms），預設 100。 */
  hitFlashMs?: number;
  /** 玩家受傷紅邊淡出時間（ms），預設 260（規格 200–300 ms）。 */
  damageVignetteMs?: number;
}

export interface CombatHud {
  /** 依最新唯讀 Snapshot 更新血量、剩餘敵人與勝敗橫幅。 */
  update(snapshot: GameSnapshot): void;
  /** 手動轉發核心事件（未傳入 EventBus 時由 main.ts 呼叫）。 */
  notifyEvent<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void;
  /** 切換語系並立即更新可見文字。 */
  setLocale(locale: Locale): void;
  getLocale(): Locale;
  /** 清除所有 DOM、樣式、計時器與事件訂閱。 */
  dispose(): void;
}

const DEFAULT_HIT_FLASH_MS = 100;
const DEFAULT_DAMAGE_VIGNETTE_MS = 260;

function buildHudCss(damageFadeMs: number): string {
  return [
    '[data-hud="combat"]{position:fixed;inset:0;pointer-events:none;z-index:12;overflow:hidden;font-family:system-ui,-apple-system,sans-serif;}',
    '[data-hud-damage="true"]{position:fixed;inset:0;pointer-events:none;opacity:0;background:radial-gradient(ellipse at center,rgba(220,20,40,0) 55%,rgba(220,20,40,0.65) 100%);box-shadow:inset 0 0 80px 30px rgba(220,20,40,0.65);transition:opacity ' +
      damageFadeMs +
      'ms ease-out;}',
    '[data-hud-damage="true"][data-active="true"]{opacity:1;transition:opacity 70ms ease-in;}',
    '[data-hud-crosshair="true"]{position:fixed;left:50%;top:50%;width:28px;height:28px;transform:translate(-50%,-50%);pointer-events:none;--xhair-color:#FFFFFF;transition:transform 80ms ease-out;}',
    '[data-hud-crosshair="true"][data-hit="true"]{--xhair-color:#FF4FA3;transform:translate(-50%,-50%) scale(1.22);}',
    '[data-hud-crosshair="true"]>span{position:absolute;background:var(--xhair-color);box-shadow:0 0 0 1px rgba(0,0,0,0.85);}',
    '[data-hud-crosshair="true"] [data-part="dot"]{left:12px;top:12px;width:4px;height:4px;border-radius:50%;}',
    '[data-hud-crosshair="true"] [data-part="top"]{left:13px;top:0;width:2px;height:8px;}',
    '[data-hud-crosshair="true"] [data-part="bottom"]{left:13px;bottom:0;width:2px;height:8px;}',
    '[data-hud-crosshair="true"] [data-part="left"]{left:0;top:13px;width:8px;height:2px;}',
    '[data-hud-crosshair="true"] [data-part="right"]{right:0;top:13px;width:8px;height:2px;}',
    '[data-hud-status="true"]{position:fixed;top:calc(12px + env(safe-area-inset-top,0px));left:calc(12px + env(safe-area-inset-left,0px));right:calc(12px + env(safe-area-inset-right,0px));display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;pointer-events:none;}',
    '[data-hud-pill="true"]{background:rgba(15,23,42,0.74);color:#FFFFFF;border:1px solid rgba(255,255,255,0.28);border-radius:8px;padding:6px 12px;font-size:clamp(0.875rem,2.4vw,1rem);font-weight:600;line-height:1.3;max-width:100%;word-break:break-word;}',
    '[data-hud-hp="true"][data-low-hp="true"]{border-color:#FF4FA3;}',
    '[data-hud-banner="true"]{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);display:none;max-width:min(90vw,480px);padding:18px 26px;border-radius:12px;background:rgba(15,23,42,0.9);color:#FFFFFF;border:2px solid rgba(255,255,255,0.85);font-size:clamp(1.125rem,4vw,1.5rem);font-weight:700;text-align:center;line-height:1.4;word-break:break-word;box-shadow:0 12px 32px rgba(0,0,0,0.45);}',
    '[data-hud-banner="true"][data-outcome="won"]{border-color:#34D399;}',
    '[data-hud-banner="true"][data-outcome="lost"]{border-color:#F87171;}',
    '@media (prefers-reduced-motion:reduce){[data-hud-damage="true"],[data-hud-crosshair="true"]{transition:none;}[data-hud-crosshair="true"][data-hit="true"]{transform:translate(-50%,-50%);}}'
  ].join('\n');
}

export function createCombatHud(options: CombatHudOptions): CombatHud {
  const { container } = options;
  const doc = container.ownerDocument;
  const hitFlashMs = options.hitFlashMs ?? DEFAULT_HIT_FLASH_MS;
  const damageVignetteMs = options.damageVignetteMs ?? DEFAULT_DAMAGE_VIGNETTE_MS;

  let locale: Locale = options.locale ?? detectLocale();
  let disposed = false;
  let lastSnapshot: GameSnapshot | null = null;
  let lastHp: number | null = null;
  let hitTimer: ReturnType<typeof setTimeout> | null = null;
  let damageTimer: ReturnType<typeof setTimeout> | null = null;
  const unsubscribes: Array<() => void> = [];

  const root = doc.createElement('div');
  root.dataset.hud = 'combat';

  const styleEl = doc.createElement('style');
  styleEl.dataset.hudStyle = 'combat';
  styleEl.textContent = buildHudCss(damageVignetteMs);
  root.appendChild(styleEl);

  const damageEl = doc.createElement('div');
  damageEl.dataset.hudDamage = 'true';
  damageEl.setAttribute('aria-hidden', 'true');
  root.appendChild(damageEl);

  const crosshairEl = doc.createElement('div');
  crosshairEl.dataset.hudCrosshair = 'true';
  crosshairEl.setAttribute('aria-hidden', 'true');
  for (const part of ['dot', 'top', 'bottom', 'left', 'right'] as const) {
    const span = doc.createElement('span');
    span.dataset.part = part;
    crosshairEl.appendChild(span);
  }
  root.appendChild(crosshairEl);

  const statusBar = doc.createElement('div');
  statusBar.dataset.hudStatus = 'true';

  const hpEl = doc.createElement('div');
  hpEl.dataset.hudPill = 'true';
  hpEl.dataset.hudHp = 'true';

  const enemiesEl = doc.createElement('div');
  enemiesEl.dataset.hudPill = 'true';
  enemiesEl.dataset.hudEnemies = 'true';

  statusBar.appendChild(hpEl);
  statusBar.appendChild(enemiesEl);
  root.appendChild(statusBar);

  const bannerEl = doc.createElement('div');
  bannerEl.dataset.hudBanner = 'true';
  bannerEl.setAttribute('role', 'status');
  bannerEl.setAttribute('aria-live', 'assertive');
  root.appendChild(bannerEl);

  container.appendChild(root);

  function triggerHitFlash(): void {
    if (disposed) return;
    crosshairEl.dataset.hit = 'true';
    if (hitTimer !== null) clearTimeout(hitTimer);
    hitTimer = setTimeout(() => {
      hitTimer = null;
      if (!disposed) delete crosshairEl.dataset.hit;
    }, hitFlashMs);
  }

  function triggerDamageVignette(): void {
    if (disposed) return;
    damageEl.dataset.active = 'true';
    if (damageTimer !== null) clearTimeout(damageTimer);
    damageTimer = setTimeout(() => {
      damageTimer = null;
      if (!disposed) delete damageEl.dataset.active;
    }, damageVignetteMs);
  }

  function renderSnapshot(snapshot: GameSnapshot): void {
    const hp = Math.max(0, Math.round(snapshot.player.hp));
    const maxHp = Math.max(0, Math.round(snapshot.player.maxHp));
    hpEl.textContent = `${t(locale, 'hud.hp')}: ${hp} / ${maxHp}`;
    if (maxHp > 0 && hp / maxHp <= 0.3) hpEl.dataset.lowHp = 'true';
    else delete hpEl.dataset.lowHp;

    const remaining = (snapshot.enemies ?? []).filter((e) => e.hp > 0).length;
    enemiesEl.textContent = `${t(locale, 'hud.enemies_remaining')}: ${remaining}`;

    if (snapshot.phase === 'game-over' && (snapshot.outcome === 'won' || snapshot.outcome === 'lost')) {
      const icon = snapshot.outcome === 'won' ? '✓ ' : '✕ ';
      const key = snapshot.outcome === 'won' ? 'hud.victory' : 'hud.defeat';
      bannerEl.textContent = `${icon}${t(locale, key)}`;
      bannerEl.dataset.outcome = snapshot.outcome;
      bannerEl.style.display = 'block';
    } else {
      bannerEl.textContent = '';
      delete bannerEl.dataset.outcome;
      bannerEl.style.display = 'none';
    }
  }

  function notifyEvent<K extends keyof GameEvents>(
    type: K,
    payload: GameEvents[K]
  ): void {
    if (disposed) return;
    if (type === 'player.fired') {
      const fired = payload as GameEvents['player.fired'];
      if (fired.hit) triggerHitFlash();
      return;
    }
    if (type === 'enemy.damaged') {
      triggerHitFlash();
      return;
    }
    if (type === 'player.damaged') {
      triggerDamageVignette();
    }
  }

  if (options.events) {
    unsubscribes.push(
      options.events.on('player.fired', (p) => notifyEvent('player.fired', p)),
      options.events.on('enemy.damaged', (p) => notifyEvent('enemy.damaged', p)),
      options.events.on('player.damaged', (p) => notifyEvent('player.damaged', p))
    );
  }

  return {
    update(snapshot: GameSnapshot): void {
      if (disposed) return;
      if (lastHp !== null && snapshot.player.hp < lastHp) {
        triggerDamageVignette();
      }
      lastHp = snapshot.player.hp;
      lastSnapshot = snapshot;
      renderSnapshot(snapshot);
    },
    notifyEvent,
    setLocale(next: Locale): void {
      if (disposed) return;
      locale = next;
      if (lastSnapshot) renderSnapshot(lastSnapshot);
    },
    getLocale(): Locale {
      return locale;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (hitTimer !== null) {
        clearTimeout(hitTimer);
        hitTimer = null;
      }
      if (damageTimer !== null) {
        clearTimeout(damageTimer);
        damageTimer = null;
      }
      for (const off of unsubscribes.splice(0)) off();
      root.remove();
      lastSnapshot = null;
      lastHp = null;
    }
  };
}
