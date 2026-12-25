import type {
  GameEvents,
  GameSnapshot,
  HitmarkerKind,
  PlayerWeaponSnapshot
} from '../contracts/game';
import type { EventBus } from '../contracts/runtime/event-bus';
import { detectLocale, t, type Locale } from './i18n';
import { isOneHandMode, resolveControlSettings, CONTROL_SETTINGS_STORAGE_KEY, type ControlSettings } from '../contracts/control-settings';
import { tS008 } from './control-settings-panel';
import { createBossHud } from './boss-hud';
import { TOP_STACK_CSS } from './top-stack';
import { createWaveHud } from './wave-hud';

export interface CombatHudOptions {
  /** 掛載 HUD 的容器元素（通常是 #app）。 */
  container: HTMLElement;
  /** 可選：直接訂閱核心 EventBus，自動處理命中與受傷回饋。 */
  events?: Pick<EventBus<GameEvents>, 'on'>;
  /** 語系，未提供時依瀏覽器語系自動判斷（預設 zh-TW）。 */
  locale?: Locale;
  /** 準星命中回饋持續時間（ms），預設 120。 */
  hitFlashMs?: number;
  /** 玩家受傷紅邊淡出時間（ms），預設 260（規格 200–300 ms）。 */
  damageVignetteMs?: number;
  /** 波次開始／清波提示自動隱藏時間（ms），預設 2400（S-006）。 */
  wavePromptMs?: number;
  /** Boss 登場／狂暴／擊敗橫幅自動隱藏時間（ms），預設 2600（S-007）。 */
  bossBannerMs?: number;
  /** 補給拾取回饋提示自動隱藏時間（ms），預設 2000（S-007）。 */
  pickupToastMs?: number;
}

export interface CombatHud {
  /** 依最新唯讀 Snapshot 更新血量、剩餘敵人、武器、彈藥、分數連擊、準星擴散與命中標記。 */
  update(snapshot: GameSnapshot): void;
  /** 手動轉發核心事件（未傳入 EventBus 時由 main.ts 呼叫）。 */
  notifyEvent<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void;
  /** 切換語系並立即更新可見文字。 */
  setLocale(locale: Locale): void;
  getLocale(): Locale;
  /** 清除所有 DOM、樣式、計時器與事件訂閱。 */
  dispose(): void;
}

const DEFAULT_HIT_FLASH_MS = 120;
const DEFAULT_DAMAGE_VIGNETTE_MS = 260;
const SPREAD_PX_PER_RAD = 320;
const MAX_SPREAD_PX = 28;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function setCssVar(el: HTMLElement, name: string, value: string): void {
  const style = el.style as CSSStyleDeclaration & Record<string, string>;
  if (typeof style.setProperty === 'function') {
    style.setProperty(name, value);
  } else {
    style[name] = value;
  }
}

function buildHudCss(damageFadeMs: number): string {
  return [
    '[data-hud="combat"]{position:fixed;inset:0;pointer-events:none;z-index:12;overflow:hidden;font-family:system-ui,-apple-system,sans-serif;}',
    '[data-hud-damage="true"]{position:fixed;inset:0;pointer-events:none;opacity:0;background:radial-gradient(ellipse at center,rgba(220,20,40,0) 55%,rgba(220,20,40,0.65) 100%);box-shadow:inset 0 0 80px 30px rgba(220,20,40,0.65);transition:opacity ' +
      damageFadeMs +
      'ms ease-out;}',
    '[data-hud-damage="true"][data-active="true"]{opacity:1;transition:opacity 70ms ease-in;}',
    '[data-hud-crosshair="true"]{position:fixed;left:50%;top:50%;width:28px;height:28px;transform:translate(-50%,-50%);pointer-events:none;--xhair-color:#FFFFFF;--xhair-spread:0px;transition:transform 80ms ease-out;}',
    '[data-hud-crosshair="true"][data-hit="true"]{--xhair-color:#FF4FA3;transform:translate(-50%,-50%) scale(1.22);}',
    '[data-hud-crosshair="true"][data-hit-kind="headshot"]{--xhair-color:#FACC15;transform:translate(-50%,-50%) scale(1.3);}',
    '[data-hud-crosshair="true"]>span{position:absolute;background:var(--xhair-color);box-shadow:0 0 0 1px rgba(0,0,0,0.85);transition:transform 60ms ease-out;}',
    '[data-hud-crosshair="true"] [data-part="dot"]{left:12px;top:12px;width:4px;height:4px;border-radius:50%;}',
    '[data-hud-crosshair="true"] [data-part="top"]{left:13px;top:0;width:2px;height:8px;transform:translateY(calc(var(--xhair-spread) * -1));}',
    '[data-hud-crosshair="true"] [data-part="bottom"]{left:13px;bottom:0;width:2px;height:8px;transform:translateY(var(--xhair-spread));}',
    '[data-hud-crosshair="true"] [data-part="left"]{left:0;top:13px;width:8px;height:2px;transform:translateX(calc(var(--xhair-spread) * -1));}',
    '[data-hud-crosshair="true"] [data-part="right"]{right:0;top:13px;width:8px;height:2px;transform:translateX(var(--xhair-spread));}',
    '[data-hud-hitmarker="true"]{position:fixed;left:50%;top:50%;width:24px;height:24px;transform:translate(-50%,-50%) scale(0.9);opacity:0;pointer-events:none;--hm-color:#FFFFFF;transition:opacity 70ms ease-out,transform 70ms ease-out;}',
    '[data-hud-hitmarker="true"][data-active="true"]{opacity:1;transform:translate(-50%,-50%) scale(1);}',
    '[data-hud-hitmarker="true"][data-kind="kill"]{--hm-color:#FB923C;transform:translate(-50%,-50%) scale(1.15);}',
    '[data-hud-hitmarker="true"][data-kind="headshot"]{--hm-color:#FACC15;transform:translate(-50%,-50%) scale(1.35);}',
    '[data-hud-hitmarker="true"]>span{position:absolute;left:11px;top:1px;width:2px;height:9px;background:var(--hm-color);box-shadow:0 0 0 1px rgba(0,0,0,0.9);transform-origin:1px 11px;}',
    '[data-hud-hitmarker="true"] [data-hm="ne"]{transform:rotate(45deg);}',
    '[data-hud-hitmarker="true"] [data-hm="se"]{transform:rotate(135deg);}',
    '[data-hud-hitmarker="true"] [data-hm="sw"]{transform:rotate(225deg);}',
    '[data-hud-hitmarker="true"] [data-hm="nw"]{transform:rotate(315deg);}',
    '[data-hud-headshot="true"]{position:fixed;left:50%;top:calc(50% + 46px);transform:translateX(-50%);display:none;padding:3px 10px;border-radius:999px;background:rgba(127,29,29,0.92);color:#FEF08A;border:1.5px solid #FACC15;font-size:0.8125rem;font-weight:800;letter-spacing:0.04em;text-shadow:0 1px 2px rgba(0,0,0,0.85);pointer-events:none;white-space:nowrap;}',
    '[data-hud-status="true"]{position:fixed;top:calc(12px + env(safe-area-inset-top,0px));left:calc(12px + env(safe-area-inset-left,0px));right:calc(12px + env(safe-area-inset-right,0px));display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;pointer-events:none;}',
    '[data-hud-status-group="true"]{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}',
    '[data-hud-pill="true"]{background:rgba(15,23,42,0.78);color:#FFFFFF;border:1px solid rgba(255,255,255,0.28);border-radius:8px;padding:6px 12px;font-size:clamp(0.875rem,2.4vw,1rem);font-weight:600;line-height:1.3;max-width:100%;word-break:break-word;}',
    '[data-hud-hp="true"][data-low-hp="true"]{border-color:#FF4FA3;}',
    '[data-hud-score="true"]{display:none;align-items:center;gap:8px;}',
    '[data-hud-combo="true"]{display:none;padding:2px 8px;border-radius:999px;background:rgba(250,204,21,0.2);color:#FDE047;border:1px solid rgba(250,204,21,0.75);font-size:0.85em;font-weight:700;}',
    '[data-hud-weapon="true"]{position:fixed;left:calc(16px + env(safe-area-inset-left,0px));bottom:calc(18px + env(safe-area-inset-bottom,0px));display:none;flex-direction:column;gap:6px;min-width:168px;max-width:min(54vw,260px);padding:10px 14px;border-radius:10px;background:rgba(15,23,42,0.82);color:#FFFFFF;border:1px solid rgba(255,255,255,0.3);box-shadow:0 8px 20px rgba(0,0,0,0.35);pointer-events:none;}',
    '[data-hud-weapon-name="true"]{font-size:clamp(0.85rem,2.3vw,0.98rem);font-weight:700;letter-spacing:0.02em;color:#F8FAFC;word-break:break-word;}',
    '[data-hud-ammo="true"]{font-size:clamp(1rem,3vw,1.2rem);font-weight:800;font-variant-numeric:tabular-nums;color:#FFFFFF;}',
    '[data-hud-ammo="true"][data-low-ammo="true"]{color:#FCA5A5;}',
    '[data-hud-loadout="true"]{display:flex;gap:6px;flex-wrap:wrap;font-size:0.75rem;color:#CBD5E1;}',
    '[data-hud-slot="true"]{padding:2px 6px;border-radius:4px;border:1px solid rgba(255,255,255,0.22);background:rgba(30,41,59,0.7);}',
    '[data-hud-slot="true"][data-active="true"]{border-color:#38BDF8;background:rgba(14,116,144,0.45);color:#FFFFFF;font-weight:700;}',
    '[data-hud-reload="true"]{display:none;flex-direction:column;gap:4px;font-size:0.8rem;font-weight:700;color:#7DD3FC;}',
    '[data-hud-reload-track="true"]{width:100%;height:6px;border-radius:999px;background:rgba(255,255,255,0.18);overflow:hidden;}',
    '[data-hud-reload-bar="true"]{height:100%;width:0%;background:#38BDF8;transition:width 60ms linear;}',
    '[data-hud-out-of-ammo="true"]{display:none;font-size:0.8rem;font-weight:800;color:#FCA5A5;border:1px solid rgba(248,113,113,0.75);background:rgba(127,29,29,0.55);border-radius:6px;padding:3px 8px;}',
    '[data-hud-banner="true"]{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);display:none;max-width:min(90vw,480px);padding:18px 26px;border-radius:12px;background:rgba(15,23,42,0.9);color:#FFFFFF;border:2px solid rgba(255,255,255,0.85);font-size:clamp(1.125rem,4vw,1.5rem);font-weight:700;text-align:center;line-height:1.4;word-break:break-word;box-shadow:0 12px 32px rgba(0,0,0,0.45);}',
    '[data-hud-banner="true"][data-outcome="won"]{border-color:#34D399;}',
    '[data-hud-banner="true"][data-outcome="lost"]{border-color:#F87171;}',
    '@media (prefers-reduced-motion:reduce){[data-hud-damage="true"],[data-hud-crosshair="true"],[data-hud-crosshair="true"]>span,[data-hud-hitmarker="true"],[data-hud-reload-bar="true"]{transition:none;}[data-hud-crosshair="true"][data-hit="true"],[data-hud-crosshair="true"][data-hit-kind="headshot"]{transform:translate(-50%,-50%);}[data-hud-hitmarker="true"][data-active="true"],[data-hud-hitmarker="true"][data-kind="kill"],[data-hud-hitmarker="true"][data-kind="headshot"]{transform:translate(-50%,-50%);}}'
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
  let eventHitKind: HitmarkerKind | null = null;
  /**
   * 本次命中是否為爆頭。擊殺時 snapshot.hitmarker.kind 為 'kill'，
   * 準星維持擊殺標記，但爆頭提示仍須顯示，直到標記結束或下一次非爆頭命中。
   */
  let headshotBanner = false;
  /** snapshot 明確表示命中標記已結束；此時不因事件閃爍殘留而繼續顯示爆頭提示。 */
  let snapshotMarkerEnded = false;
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

  const hitmarkerEl = doc.createElement('div');
  hitmarkerEl.dataset.hudHitmarker = 'true';
  hitmarkerEl.setAttribute('aria-hidden', 'true');
  for (const part of ['ne', 'se', 'sw', 'nw'] as const) {
    const span = doc.createElement('span');
    span.dataset.hm = part;
    hitmarkerEl.appendChild(span);
  }
  root.appendChild(hitmarkerEl);

  const headshotEl = doc.createElement('div');
  headshotEl.dataset.hudHeadshot = 'true';
  headshotEl.setAttribute('role', 'status');
  headshotEl.setAttribute('aria-live', 'polite');
  root.appendChild(headshotEl);

  const statusBar = doc.createElement('div');
  statusBar.dataset.hudStatus = 'true';

  const leftGroup = doc.createElement('div');
  leftGroup.dataset.hudStatusGroup = 'true';

  const hpEl = doc.createElement('div');
  hpEl.dataset.hudPill = 'true';
  hpEl.dataset.hudHp = 'true';

  const scoreEl = doc.createElement('div');
  scoreEl.dataset.hudPill = 'true';
  scoreEl.dataset.hudScore = 'true';

  const scoreTextEl = doc.createElement('span');
  scoreTextEl.dataset.hudScoreText = 'true';

  const comboEl = doc.createElement('span');
  comboEl.dataset.hudCombo = 'true';

  scoreEl.appendChild(scoreTextEl);
  scoreEl.appendChild(comboEl);

  leftGroup.appendChild(hpEl);
  leftGroup.appendChild(scoreEl);

  const enemiesEl = doc.createElement('div');
  enemiesEl.dataset.hudPill = 'true';
  enemiesEl.dataset.hudEnemies = 'true';

  statusBar.appendChild(leftGroup);
  statusBar.appendChild(enemiesEl);
  root.appendChild(statusBar);

  // 武器與彈藥面板（僅在 snapshot.player.weapon 存在時顯示，保持向後相容）
  const weaponPanel = doc.createElement('div');
  weaponPanel.dataset.hudWeapon = 'true';

  const weaponNameEl = doc.createElement('div');
  weaponNameEl.dataset.hudWeaponName = 'true';

  const ammoEl = doc.createElement('div');
  ammoEl.dataset.hudAmmo = 'true';

  const reloadWrap = doc.createElement('div');
  reloadWrap.dataset.hudReload = 'true';
  const reloadLabelEl = doc.createElement('span');
  reloadLabelEl.dataset.hudReloadLabel = 'true';
  const reloadTrackEl = doc.createElement('div');
  reloadTrackEl.dataset.hudReloadTrack = 'true';
  const reloadBarEl = doc.createElement('div');
  reloadBarEl.dataset.hudReloadBar = 'true';
  reloadTrackEl.appendChild(reloadBarEl);
  reloadWrap.appendChild(reloadLabelEl);
  reloadWrap.appendChild(reloadTrackEl);

  const outOfAmmoEl = doc.createElement('div');
  outOfAmmoEl.dataset.hudOutOfAmmo = 'true';

  const loadoutEl = doc.createElement('div');
  loadoutEl.dataset.hudLoadout = 'true';

  weaponPanel.appendChild(weaponNameEl);
  weaponPanel.appendChild(ammoEl);
  weaponPanel.appendChild(reloadWrap);
  weaponPanel.appendChild(outOfAmmoEl);
  weaponPanel.appendChild(loadoutEl);
  root.appendChild(weaponPanel);

  const bannerEl = doc.createElement('div');
  bannerEl.dataset.hudBanner = 'true';
  bannerEl.setAttribute('role', 'status');
  bannerEl.setAttribute('aria-live', 'assertive');
  root.appendChild(bannerEl);

  container.appendChild(root);

  // 頂部中央共用直向堆疊：波次 HUD、Boss 血條、Boss 橫幅與補給提示依序排列，避免固定 top 在換行時重疊。
  const topStack = doc.createElement('div');
  topStack.dataset.hudTopStack = 'true';
  const topStackStyle = doc.createElement('style');
  topStackStyle.dataset.hudStyle = 'top-stack';
  topStackStyle.textContent = TOP_STACK_CSS;
  topStack.appendChild(topStackStyle);
  root.appendChild(topStack);

  // S-008 自動開火狀態提示：放入頂部共用堆疊，隨內容流動，不與其他 HUD 重疊。
  const autoFireEl = doc.createElement('div');
  autoFireEl.dataset.hudAutoFire = 'true';
  autoFireEl.setAttribute('role', 'status');
  autoFireEl.setAttribute('aria-live', 'polite');
  Object.assign(autoFireEl.style, {
    display: 'none',
    padding: '2px 10px',
    borderRadius: '999px',
    border: '1.5px dashed rgba(255,255,255,0.85)',
    background: 'rgba(15,23,42,0.82)',
    color: '#FFFFFF',
    fontSize: '0.78rem',
    fontWeight: '700',
    lineHeight: '1.3',
    whiteSpace: 'nowrap',
    pointerEvents: 'none'
  });
  topStack.appendChild(autoFireEl);

  const readControls = (): ControlSettings => {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return resolveControlSettings(null);
      return resolveControlSettings(window.localStorage.getItem(CONTROL_SETTINGS_STORAGE_KEY));
    } catch {
      return resolveControlSettings(null);
    }
  };
  let controlSettings: ControlSettings = readControls();
  let lastPhase: GameSnapshot['phase'] | null = null;

  function renderAutoFire(): void {
    const visible =
      isOneHandMode(controlSettings.mode) &&
      controlSettings.autoFireEnabled &&
      lastPhase === 'playing';
    if (!visible) {
      autoFireEl.style.display = 'none';
      autoFireEl.textContent = '';
      return;
    }
    autoFireEl.textContent = '◎ ' + tS008(locale, 'hud.auto_fire');
    autoFireEl.style.display = 'block';
  }

  const view = doc.defaultView;
  const onControlsEvent = (event: Event): void => {
    if (disposed) return;
    const detail = (event as CustomEvent).detail;
    controlSettings = detail ? resolveControlSettings(detail) : readControls();
    renderAutoFire();
  };
  const onControlsStorage = (event: Event): void => {
    if (disposed) return;
    const key = (event as StorageEvent).key;
    if (key === null || key === undefined || key === CONTROL_SETTINGS_STORAGE_KEY) {
      controlSettings = readControls();
      renderAutoFire();
    }
  };
  if (view) {
    view.addEventListener('fps-html-testing:control-settings', onControlsEvent);
    view.addEventListener('storage', onControlsStorage);
  }

  function publishSnapshot(snapshot: GameSnapshot): void {
    if (!view || typeof CustomEvent === 'undefined') return;
    try {
      view.dispatchEvent(new CustomEvent('fps-html-testing:snapshot', { detail: snapshot }));
    } catch {
      // 轉發失敗不影響 HUD 顯示。
    }
  }

  // S-006 波次狀態列與事件提示：隨戰鬥 HUD 一起掛載與清理，main.ts 不需另外組裝。
  const waveHud = createWaveHud({
    container: topStack,
    locale,
    ...(options.wavePromptMs !== undefined ? { promptMs: options.wavePromptMs } : {})
  });

  // S-007 Boss 專用血條與補給／Boss 事件提示：隨戰鬥 HUD 一起掛載與清理，main.ts 不需另外組裝。
  const bossHud = createBossHud({
    container: topStack,
    locale,
    ...(options.bossBannerMs !== undefined ? { bossBannerMs: options.bossBannerMs } : {}),
    ...(options.pickupToastMs !== undefined ? { pickupToastMs: options.pickupToastMs } : {})
  });

  function applyHitmarkerVisual(kind: HitmarkerKind | null): void {
    if (!kind) {
      delete crosshairEl.dataset.hit;
      delete crosshairEl.dataset.hitKind;
      delete hitmarkerEl.dataset.active;
      delete hitmarkerEl.dataset.kind;
      headshotEl.textContent = '';
      headshotEl.style.display = 'none';
      return;
    }

    crosshairEl.dataset.hit = 'true';
    crosshairEl.dataset.hitKind = kind;
    hitmarkerEl.dataset.active = 'true';
    hitmarkerEl.dataset.kind = kind;

    if ((kind === 'headshot' && !snapshotMarkerEnded) || headshotBanner) {
      headshotEl.textContent = `★ ${t(locale, 'hud.headshot')}`;
      headshotEl.style.display = 'block';
    } else {
      headshotEl.textContent = '';
      headshotEl.style.display = 'none';
    }
  }

  function resolveEffectiveHitmarker(snapshot: GameSnapshot | null): HitmarkerKind | null {
    const snapHm = snapshot?.hitmarker;
    if (snapHm && snapHm.remainingMs > 0) {
      return snapHm.kind;
    }
    return eventHitKind;
  }

  /**
   * 依 snapshot.hitmarker 同步爆頭提示狀態。
   * - 標記結束（null、remainingMs <= 0，或明確為 undefined）→ 清除。
   * - kind === 'hit' → 普通命中，清除。
   * - kind === 'headshot' → 設定。
   * - kind === 'kill' → 保留事件記錄的爆頭狀態。
   * 省略 hitmarker 欄位的舊版 snapshot 不影響事件驅動的狀態。
   */
  function syncHeadshotBanner(snapshot: GameSnapshot): void {
    if (!('hitmarker' in snapshot)) return;
    const hm = snapshot.hitmarker;
    if (!hm || !(hm.remainingMs > 0)) {
      headshotBanner = false;
      snapshotMarkerEnded = true;
      return;
    }
    snapshotMarkerEnded = false;
    if (hm.kind === 'hit') {
      headshotBanner = false;
    } else if (hm.kind === 'headshot') {
      headshotBanner = true;
    }
  }

  function triggerHitFlash(kind: HitmarkerKind = 'hit'): void {
    if (disposed) return;
    // 若同幀已有爆頭提示，不被普通命中降級
    if (eventHitKind === 'headshot' && kind === 'hit') {
      applyHitmarkerVisual('headshot');
    } else {
      eventHitKind = kind;
      applyHitmarkerVisual(kind);
    }
    if (hitTimer !== null) clearTimeout(hitTimer);
    hitTimer = setTimeout(() => {
      hitTimer = null;
      eventHitKind = null;
      if (!disposed) {
        const effective = resolveEffectiveHitmarker(lastSnapshot);
        // 事件閃爍結束且沒有仍有效的 snapshot 標記時，爆頭提示一併結束。
        if (!effective) headshotBanner = false;
        applyHitmarkerVisual(effective);
      }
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

  function renderWeapon(weapon: PlayerWeaponSnapshot | undefined): void {
    if (!weapon) {
      weaponPanel.style.display = 'none';
      setCssVar(crosshairEl, '--xhair-spread', '0px');
      crosshairEl.dataset.spread = '0';
      return;
    }

    weaponPanel.style.display = 'flex';
    const weaponName = t(locale, `weapon.${weapon.weaponId}`);
    weaponNameEl.textContent = weaponName;
    weaponPanel.dataset.weaponId = weapon.weaponId;

    const inMag = Math.max(0, Math.round(weapon.ammoInMag));
    const reserve = Math.max(0, Math.round(weapon.reserveAmmo));
    ammoEl.textContent = `${t(locale, 'hud.ammo')}: ${inMag} / ${reserve}`;
    if (inMag === 0 || (weapon.magazineSize > 0 && inMag / weapon.magazineSize <= 0.25)) {
      ammoEl.dataset.lowAmmo = 'true';
    } else {
      delete ammoEl.dataset.lowAmmo;
    }

    if (weapon.reloading) {
      const pct = Math.round(clamp(weapon.reloadProgress, 0, 1) * 100);
      reloadLabelEl.textContent = `${t(locale, 'hud.reloading')} ${pct}%`;
      reloadBarEl.style.width = `${pct}%`;
      reloadWrap.style.display = 'flex';
      reloadWrap.dataset.reloading = 'true';
    } else {
      reloadLabelEl.textContent = '';
      reloadBarEl.style.width = '0%';
      reloadWrap.style.display = 'none';
      delete reloadWrap.dataset.reloading;
    }

    if (!weapon.reloading && inMag === 0 && reserve === 0) {
      outOfAmmoEl.textContent = `! ${t(locale, 'hud.out_of_ammo')}`;
      outOfAmmoEl.style.display = 'block';
    } else {
      outOfAmmoEl.textContent = '';
      outOfAmmoEl.style.display = 'none';
    }

    while (loadoutEl.children.length > 0) {
      loadoutEl.children[0]?.remove();
    }
    for (const slot of weapon.loadout) {
      const item = doc.createElement('span');
      item.dataset.hudSlot = 'true';
      item.dataset.slotWeapon = slot.weaponId;
      if (slot.weaponId === weapon.weaponId) item.dataset.active = 'true';
      item.textContent = `[${slot.slot}] ${t(locale, `weapon.${slot.weaponId}`)}`;
      loadoutEl.appendChild(item);
    }

    const spreadRad = Number.isFinite(weapon.spread) && weapon.spread > 0 ? weapon.spread : 0;
    const spreadPx = Math.round(clamp(spreadRad * SPREAD_PX_PER_RAD, 0, MAX_SPREAD_PX));
    setCssVar(crosshairEl, '--xhair-spread', `${spreadPx}px`);
    crosshairEl.dataset.spread = String(spreadPx);
  }

  function renderScore(snapshot: GameSnapshot): void {
    const hasScoreData = snapshot.score !== undefined || snapshot.combo !== undefined;
    if (!hasScoreData) {
      scoreEl.style.display = 'none';
      comboEl.style.display = 'none';
      return;
    }
    const score = Math.max(0, Math.round(snapshot.score ?? 0));
    const combo = Math.max(0, Math.round(snapshot.combo ?? 0));
    scoreEl.style.display = 'flex';
    scoreTextEl.textContent = `${t(locale, 'hud.score')}: ${score}`;
    if (combo > 0) {
      comboEl.textContent = `${t(locale, 'hud.combo')} x${combo}`;
      comboEl.style.display = 'inline-block';
    } else {
      comboEl.textContent = '';
      comboEl.style.display = 'none';
    }
  }

  function renderSnapshot(snapshot: GameSnapshot): void {
    const hp = Math.max(0, Math.round(snapshot.player.hp));
    const maxHp = Math.max(0, Math.round(snapshot.player.maxHp));
    hpEl.textContent = `${t(locale, 'hud.hp')}: ${hp} / ${maxHp}`;
    if (maxHp > 0 && hp / maxHp <= 0.3) hpEl.dataset.lowHp = 'true';
    else delete hpEl.dataset.lowHp;

    const remaining = (snapshot.enemies ?? []).filter((e) => e.hp > 0).length;
    enemiesEl.textContent = `${t(locale, 'hud.enemies_remaining')}: ${remaining}`;

    renderScore(snapshot);
    renderWeapon(snapshot.player.weapon);
    syncHeadshotBanner(snapshot);
    applyHitmarkerVisual(resolveEffectiveHitmarker(snapshot));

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
      if (fired.hit) {
        const isHeadshot = fired.headshot === true || fired.hitZone === 'head';
        snapshotMarkerEnded = false;
        if (isHeadshot) {
          headshotBanner = true;
        } else if (fired.headshot === false || fired.hitZone === 'body') {
          // 明確的非爆頭命中才清除；未帶 headshot／hitZone 的舊版事件不覆蓋同一次射擊的爆頭事件。
          headshotBanner = false;
        }
        triggerHitFlash(isHeadshot ? 'headshot' : 'hit');
      }
      return;
    }
    if (type === 'enemy.damaged') {
      const dmg = payload as GameEvents['enemy.damaged'];
      const isHeadshot =
        dmg.headshot === true || dmg.critical === true || dmg.hitZone === 'head';
      headshotBanner = isHeadshot;
      snapshotMarkerEnded = false;
      triggerHitFlash(isHeadshot ? 'headshot' : 'hit');
      return;
    }
    if (type === 'enemy.defeated') {
      const defeated = payload as GameEvents['enemy.defeated'];
      const isHeadshot = defeated.headshot === true || defeated.hitZone === 'head';
      headshotBanner = isHeadshot;
      snapshotMarkerEnded = false;
      triggerHitFlash(isHeadshot ? 'headshot' : 'kill');
      return;
    }
    if (type === 'player.damaged') {
      triggerDamageVignette();
      return;
    }
    waveHud.notifyEvent(type, payload);
    bossHud.notifyEvent(type, payload);
  }

  if (options.events) {
    unsubscribes.push(
      options.events.on('player.fired', (p) => notifyEvent('player.fired', p)),
      options.events.on('enemy.damaged', (p) => notifyEvent('enemy.damaged', p)),
      options.events.on('enemy.defeated', (p) => notifyEvent('enemy.defeated', p)),
      options.events.on('player.damaged', (p) => notifyEvent('player.damaged', p)),
      options.events.on('wave.started', (p) => notifyEvent('wave.started', p)),
      options.events.on('wave.intermission', (p) => notifyEvent('wave.intermission', p)),
      options.events.on('wave.cleared', (p) => notifyEvent('wave.cleared', p)),
      options.events.on('pickup.collected', (p) => notifyEvent('pickup.collected', p)),
      options.events.on('boss.appeared', (p) => notifyEvent('boss.appeared', p)),
      options.events.on('boss.phase_changed', (p) => notifyEvent('boss.phase_changed', p)),
      options.events.on('boss.defeated', (p) => notifyEvent('boss.defeated', p))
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
      waveHud.update(snapshot);
      bossHud.update(snapshot);
      lastPhase = snapshot.phase;
      renderAutoFire();
      publishSnapshot(snapshot);
    },
    notifyEvent,
    setLocale(next: Locale): void {
      if (disposed) return;
      locale = next;
      if (lastSnapshot) renderSnapshot(lastSnapshot);
      waveHud.setLocale(next);
      bossHud.setLocale(next);
      renderAutoFire();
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
      eventHitKind = null;
      headshotBanner = false;
      snapshotMarkerEnded = false;
      for (const off of unsubscribes.splice(0)) off();
      if (view) {
        view.removeEventListener('fps-html-testing:control-settings', onControlsEvent);
        view.removeEventListener('storage', onControlsStorage);
      }
      bossHud.dispose();
      waveHud.dispose();
      root.remove();
      lastSnapshot = null;
      lastHp = null;
    }
  };
}
