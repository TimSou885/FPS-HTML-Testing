import type { BossSnapshot, GameEvents, GameSnapshot } from '../contracts/game';
import { S007_FALLBACK_MESSAGES, tWithFallback, type Locale } from './i18n';

export interface BossHudOptions {
  /** 掛載 Boss 血條與補給／Boss 提示的容器（通常是戰鬥 HUD 的根節點）。 */
  container: HTMLElement;
  locale: Locale;
  /** Boss 登場／狂暴／擊敗橫幅自動隱藏時間（ms），預設 2600。 */
  bossBannerMs?: number;
  /** 拾取醫療包／彈藥提示條自動隱藏時間（ms），預設 2000。 */
  pickupToastMs?: number;
}

export interface BossHud {
  /** 依唯讀 Snapshot 更新頂部 Boss 專用血條；snapshot.boss 為 null 或未提供時乾淨隱藏。 */
  update(snapshot: GameSnapshot): void;
  /** 處理 pickup.collected／boss.appeared／boss.phase_changed／boss.defeated 事件提示。 */
  notifyEvent<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void;
  setLocale(locale: Locale): void;
  /** 清除 DOM、樣式與所有計時器。 */
  dispose(): void;
}

type BossBannerState =
  | { kind: 'appeared'; nameKey: string }
  | { kind: 'enraged'; phaseNameKey?: string }
  | { kind: 'phase'; phaseNameKey?: string }
  | { kind: 'defeated' };

type PickupToastState = {
  kind: 'medkit' | 'ammo_pack';
  hpRestored: number;
  ammoAdded: number;
};

const DEFAULT_BOSS_BANNER_MS = 2600;
const DEFAULT_PICKUP_TOAST_MS = 2000;

const BOSS_HUD_CSS = [
  // Boss 專用血條：預設在波次 HUD 下方；無波次時上移至波次位置。
  '[data-hud-boss="true"]{position:fixed;top:calc(56px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);display:none;flex-direction:column;gap:5px;width:min(70vw,440px);max-width:calc(100vw - 148px);padding:7px 12px 8px;border-radius:10px;background:rgba(15,23,42,0.88);color:#F8FAFC;border:1.5px solid rgba(248,113,113,0.82);box-shadow:0 6px 18px rgba(0,0,0,0.42);pointer-events:none;font-variant-numeric:tabular-nums;}',
  '[data-hud-boss="true"][data-with-wave="true"]{top:calc(114px + env(safe-area-inset-top,0px));}',
  '[data-hud-boss="true"][data-boss-enraged="true"]{border-color:#F59E0B;background:rgba(42,10,18,0.92);box-shadow:0 0 18px rgba(239,68,68,0.55),0 6px 18px rgba(0,0,0,0.5);animation:hud-boss-enrage-pulse 1.1s ease-in-out infinite;}',
  '[data-hud-boss-header="true"]{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;}',
  '[data-hud-boss-title-group="true"]{display:flex;align-items:center;gap:6px;min-width:0;flex:1 1 auto;}',
  '[data-hud-boss-name="true"]{font-size:clamp(0.82rem,2.2vw,0.96rem);font-weight:800;letter-spacing:0.02em;color:#FFFFFF;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
  '[data-hud-boss-phase="true"]{flex:0 0 auto;padding:1px 7px;border-radius:999px;font-size:0.72rem;font-weight:800;letter-spacing:0.03em;background:rgba(51,65,85,0.9);color:#E2E8F0;border:1px solid rgba(148,163,184,0.65);white-space:nowrap;}',
  '[data-hud-boss-phase="true"][data-enraged="true"]{background:rgba(180,83,9,0.92);color:#FEF3C7;border-color:#FCD34D;}',
  '[data-hud-boss-hp="true"]{flex:0 0 auto;font-size:clamp(0.78rem,2vw,0.9rem);font-weight:800;color:#FECACA;white-space:nowrap;}',
  '[data-hud-boss="true"][data-boss-enraged="true"] [data-hud-boss-hp="true"]{color:#FDE68A;}',
  '[data-hud-boss-bar-track="true"]{width:100%;height:9px;border-radius:999px;background:rgba(15,23,42,0.95);border:1px solid rgba(255,255,255,0.22);overflow:hidden;}',
  '[data-hud-boss-bar-fill="true"]{height:100%;width:100%;border-radius:999px;background:linear-gradient(90deg,#EF4444 0%,#DC2626 100%);transition:width 120ms ease-out;}',
  '[data-hud-boss="true"][data-boss-enraged="true"] [data-hud-boss-bar-fill="true"]{background:linear-gradient(90deg,#F59E0B 0%,#EF4444 55%,#B91C1C 100%);}',
  // Boss 事件橫幅（登場／狂暴／擊敗）
  '[data-hud-boss-banner="true"]{position:fixed;top:calc(182px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);display:none;max-width:min(86vw,460px);padding:7px 16px;border-radius:999px;background:rgba(15,23,42,0.9);color:#FFFFFF;border:1.5px solid #F87171;font-size:clamp(0.86rem,2.5vw,1.04rem);font-weight:800;line-height:1.3;text-align:center;word-break:break-word;pointer-events:none;text-shadow:0 1px 2px rgba(0,0,0,0.85);box-shadow:0 8px 22px rgba(0,0,0,0.45);animation:hud-s007-in 180ms ease-out;}',
  '[data-hud-boss-banner="true"][data-banner-kind="appeared"]{border-color:#F87171;color:#FEE2E2;}',
  '[data-hud-boss-banner="true"][data-banner-kind="enraged"]{border-color:#F59E0B;background:rgba(69,10,10,0.94);color:#FEF08A;}',
  '[data-hud-boss-banner="true"][data-banner-kind="defeated"]{border-color:#34D399;background:rgba(6,78,59,0.92);color:#D1FAE5;}',
  // 補給拾取回饋提示條：桌面放底部中央；手機直式放 Boss 橫幅下方；手機橫式放底部中央避開準星
  '[data-hud-pickup-toast="true"]{position:fixed;bottom:calc(24px + env(safe-area-inset-bottom,0px));left:50%;transform:translateX(-50%);display:none;max-width:min(78vw,340px);padding:6px 14px;border-radius:999px;background:rgba(15,23,42,0.88);color:#F8FAFC;border:1.5px solid rgba(148,163,184,0.7);font-size:clamp(0.82rem,2.3vw,0.95rem);font-weight:800;line-height:1.3;text-align:center;white-space:nowrap;pointer-events:none;font-variant-numeric:tabular-nums;box-shadow:0 6px 18px rgba(0,0,0,0.4);animation:hud-s007-in 160ms ease-out;}',
  '[data-hud-pickup-toast="true"][data-pickup-kind="medkit"]{border-color:#34D399;color:#D1FAE5;background:rgba(6,78,59,0.9);}',
  '[data-hud-pickup-toast="true"][data-pickup-kind="ammo_pack"]{border-color:#FBBF24;color:#FEF3C7;background:rgba(69,26,3,0.9);}',
  // 有 Boss 血條時，將波次事件提示移至 Boss 橫幅下方，避免重疊
  '[data-hud="combat"][data-has-boss="true"] [data-hud-wave-prompt="true"]{top:calc(228px + env(safe-area-inset-top,0px));}',
  // 手機直式（≤ 720px，如 390x844）
  '@media (max-width:720px){[data-hud-boss="true"]{top:calc(116px + env(safe-area-inset-top,0px));width:min(92vw,358px);max-width:calc(100vw - 24px);padding:6px 10px 7px;}[data-hud-boss="true"][data-with-wave="true"]{top:calc(180px + env(safe-area-inset-top,0px));}[data-hud-boss-banner="true"]{top:calc(244px + env(safe-area-inset-top,0px));max-width:min(90vw,356px);padding:6px 12px;}[data-hud-pickup-toast="true"]{bottom:auto;top:calc(292px + env(safe-area-inset-top,0px));max-width:min(88vw,340px);}[data-hud="combat"][data-has-boss="true"] [data-hud-wave-prompt="true"]{top:calc(336px + env(safe-area-inset-top,0px));}}',
  // 手機橫式（高度 ≤ 460px，如 844x390）：緊湊佈局，確保零重疊且不遮擋準星
  '@media (max-height:460px){[data-hud-boss="true"]{top:calc(56px + env(safe-area-inset-top,0px));width:min(58vw,380px);padding:4px 10px 5px;gap:3px;}[data-hud-boss="true"][data-with-wave="true"]{top:calc(108px + env(safe-area-inset-top,0px));}[data-hud-boss-bar-track="true"]{height:7px;}[data-hud-boss-banner="true"]{top:auto;bottom:calc(14px + env(safe-area-inset-bottom,0px));max-width:min(42vw,320px);padding:5px 12px;font-size:0.82rem;}[data-hud-pickup-toast="true"]{top:auto;bottom:calc(54px + env(safe-area-inset-bottom,0px));max-width:min(42vw,300px);padding:4px 10px;font-size:0.8rem;}[data-hud="combat"][data-has-boss="true"] [data-hud-wave-prompt="true"]{top:auto;bottom:calc(90px + env(safe-area-inset-bottom,0px));}}',
  '@keyframes hud-s007-in{from{opacity:0;transform:translate(-50%,-4px);}to{opacity:1;transform:translate(-50%,0);}}',
  '@keyframes hud-boss-enrage-pulse{0%,100%{box-shadow:0 0 14px rgba(239,68,68,0.45),0 6px 18px rgba(0,0,0,0.5);}50%{box-shadow:0 0 22px rgba(245,158,11,0.75),0 6px 18px rgba(0,0,0,0.5);}}',
  '@media (prefers-reduced-motion:reduce){[data-hud-boss="true"][data-boss-enraged="true"],[data-hud-boss-banner="true"],[data-hud-pickup-toast="true"]{animation:none;}[data-hud-boss-bar-fill="true"]{transition:none;}}'
].join('\n');

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function nonNegativeInt(value: unknown, fallback = 0): number {
  return Math.max(0, Math.round(finiteOr(value, fallback)));
}

function resolveBossName(locale: Locale, nameKey: string): string {
  const translated = tWithFallback(locale, nameKey, S007_FALLBACK_MESSAGES);
  if (translated !== '') return translated;
  return tWithFallback(locale, 'enemy.boss_juggernaut', S007_FALLBACK_MESSAGES);
}

function resolvePhaseLabel(locale: Locale, boss: BossSnapshot): string {
  if (typeof boss.phaseNameKey === 'string' && boss.phaseNameKey.trim() !== '') {
    const translated = tWithFallback(locale, boss.phaseNameKey, S007_FALLBACK_MESSAGES);
    if (translated !== '') return translated;
  }
  const key = boss.enraged ? 'boss.phase_enraged' : 'boss.phase_normal';
  return tWithFallback(locale, key, S007_FALLBACK_MESSAGES);
}

export function createBossHud(options: BossHudOptions): BossHud {
  const { container } = options;
  const doc = container.ownerDocument;
  const bossBannerMs = options.bossBannerMs ?? DEFAULT_BOSS_BANNER_MS;
  const pickupToastMs = options.pickupToastMs ?? DEFAULT_PICKUP_TOAST_MS;

  let locale: Locale = options.locale;
  let disposed = false;
  let lastSnapshot: GameSnapshot | null = null;
  let activeBanner: BossBannerState | null = null;
  let bannerTimer: ReturnType<typeof setTimeout> | null = null;
  let activeToast: PickupToastState | null = null;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  const styleEl = doc.createElement('style');
  styleEl.dataset.hudStyle = 'boss';
  styleEl.textContent = BOSS_HUD_CSS;
  container.appendChild(styleEl);

  // Boss 專用血條
  const bossBarEl = doc.createElement('div');
  bossBarEl.dataset.hudBoss = 'true';
  bossBarEl.setAttribute('role', 'region');

  const headerEl = doc.createElement('div');
  headerEl.dataset.hudBossHeader = 'true';

  const titleGroupEl = doc.createElement('div');
  titleGroupEl.dataset.hudBossTitleGroup = 'true';

  const nameEl = doc.createElement('span');
  nameEl.dataset.hudBossName = 'true';

  const phaseEl = doc.createElement('span');
  phaseEl.dataset.hudBossPhase = 'true';

  titleGroupEl.appendChild(nameEl);
  titleGroupEl.appendChild(phaseEl);

  const hpTextEl = doc.createElement('span');
  hpTextEl.dataset.hudBossHp = 'true';

  headerEl.appendChild(titleGroupEl);
  headerEl.appendChild(hpTextEl);

  const barTrackEl = doc.createElement('div');
  barTrackEl.dataset.hudBossBarTrack = 'true';
  barTrackEl.setAttribute('role', 'progressbar');
  barTrackEl.setAttribute('aria-valuemin', '0');

  const barFillEl = doc.createElement('div');
  barFillEl.dataset.hudBossBarFill = 'true';
  barTrackEl.appendChild(barFillEl);

  bossBarEl.appendChild(headerEl);
  bossBarEl.appendChild(barTrackEl);
  container.appendChild(bossBarEl);

  // Boss 事件橫幅
  const bannerEl = doc.createElement('div');
  bannerEl.dataset.hudBossBanner = 'true';
  bannerEl.setAttribute('role', 'status');
  bannerEl.setAttribute('aria-live', 'assertive');
  container.appendChild(bannerEl);

  // 補給拾取回饋提示條
  const toastEl = doc.createElement('div');
  toastEl.dataset.hudPickupToast = 'true';
  toastEl.setAttribute('role', 'status');
  toastEl.setAttribute('aria-live', 'polite');
  container.appendChild(toastEl);

  function clearBannerTimer(): void {
    if (bannerTimer !== null) {
      clearTimeout(bannerTimer);
      bannerTimer = null;
    }
  }

  function clearToastTimer(): void {
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
  }

  function hideBanner(): void {
    clearBannerTimer();
    activeBanner = null;
    bannerEl.style.display = 'none';
    bannerEl.textContent = '';
    delete bannerEl.dataset.bannerKind;
  }

  function hideToast(): void {
    clearToastTimer();
    activeToast = null;
    toastEl.style.display = 'none';
    toastEl.textContent = '';
    delete toastEl.dataset.pickupKind;
  }

  function renderBossBar(snapshot: GameSnapshot): void {
    const boss = snapshot.boss;
    if (!boss || snapshot.phase === 'title') {
      bossBarEl.style.display = 'none';
      delete bossBarEl.dataset.bossEnraged;
      delete bossBarEl.dataset.bossPhaseIndex;
      delete bossBarEl.dataset.withWave;
      delete container.dataset.hasBoss;
      return;
    }

    const maxHp = Math.max(1, nonNegativeInt(boss.maxHp, 1));
    const hp = Math.min(maxHp, nonNegativeInt(boss.hp, 0));
    const pct = Math.round((hp / maxHp) * 1000) / 10;
    const bossName = resolveBossName(locale, boss.nameKey);
    const phaseLabel = resolvePhaseLabel(locale, boss);

    bossBarEl.style.display = 'flex';
    bossBarEl.dataset.bossEnraged = boss.enraged ? 'true' : 'false';
    bossBarEl.dataset.bossPhaseIndex = String(nonNegativeInt(boss.phaseIndex, 0));
    bossBarEl.dataset.withWave = snapshot.wave ? 'true' : 'false';
    bossBarEl.setAttribute('aria-label', bossName);
    container.dataset.hasBoss = 'true';

    nameEl.textContent = bossName;
    phaseEl.textContent = boss.enraged ? `⚠ ${phaseLabel}` : phaseLabel;
    phaseEl.dataset.enraged = boss.enraged ? 'true' : 'false';
    hpTextEl.textContent = `${hp} / ${maxHp}`;

    barTrackEl.setAttribute('aria-valuemax', String(maxHp));
    barTrackEl.setAttribute('aria-valuenow', String(hp));
    barTrackEl.setAttribute('aria-label', bossName);
    barFillEl.style.width = `${pct}%`;
  }

  function renderBanner(): void {
    if (!activeBanner) {
      bannerEl.style.display = 'none';
      bannerEl.textContent = '';
      delete bannerEl.dataset.bannerKind;
      return;
    }

    if (activeBanner.kind === 'appeared') {
      const prefix = tWithFallback(locale, 'hud.boss_appeared', S007_FALLBACK_MESSAGES);
      const name = resolveBossName(locale, activeBanner.nameKey);
      bannerEl.textContent = `${prefix} · ${name}`;
      bannerEl.dataset.bannerKind = 'appeared';
    } else if (activeBanner.kind === 'enraged') {
      const label = tWithFallback(locale, 'hud.boss_enraged', S007_FALLBACK_MESSAGES);
      bannerEl.textContent = `⚠ ${label}`;
      bannerEl.dataset.bannerKind = 'enraged';
    } else if (activeBanner.kind === 'phase') {
      const label =
        activeBanner.phaseNameKey !== undefined && activeBanner.phaseNameKey.trim() !== ''
          ? tWithFallback(locale, activeBanner.phaseNameKey, S007_FALLBACK_MESSAGES)
          : '';
      const resolved =
        label !== '' ? label : tWithFallback(locale, 'boss.phase_normal', S007_FALLBACK_MESSAGES);
      bannerEl.textContent = resolved;
      bannerEl.dataset.bannerKind = 'phase';
    } else {
      const label = tWithFallback(locale, 'hud.boss_defeated', S007_FALLBACK_MESSAGES);
      bannerEl.textContent = `★ ${label}`;
      bannerEl.dataset.bannerKind = 'defeated';
    }
    bannerEl.style.display = 'block';
  }

  function renderToast(): void {
    if (!activeToast) {
      toastEl.style.display = 'none';
      toastEl.textContent = '';
      delete toastEl.dataset.pickupKind;
      return;
    }

    if (activeToast.kind === 'medkit') {
      const label = tWithFallback(locale, 'hud.pickup_medkit', S007_FALLBACK_MESSAGES);
      const suffix = activeToast.hpRestored > 0 ? ` +${activeToast.hpRestored} HP` : '';
      toastEl.textContent = `+ ${label}${suffix}`;
      toastEl.dataset.pickupKind = 'medkit';
    } else {
      const label = tWithFallback(locale, 'hud.pickup_ammo_pack', S007_FALLBACK_MESSAGES);
      const suffix = activeToast.ammoAdded > 0 ? ` +${activeToast.ammoAdded}` : '';
      toastEl.textContent = `▣ ${label}${suffix}`;
      toastEl.dataset.pickupKind = 'ammo_pack';
    }
    toastEl.style.display = 'block';
  }

  function showBanner(next: BossBannerState): void {
    clearBannerTimer();
    activeBanner = next;
    renderBanner();
    bannerTimer = setTimeout(() => {
      bannerTimer = null;
      if (!disposed) hideBanner();
    }, bossBannerMs);
  }

  function showToast(next: PickupToastState): void {
    clearToastTimer();
    activeToast = next;
    renderToast();
    toastTimer = setTimeout(() => {
      toastTimer = null;
      if (!disposed) hideToast();
    }, pickupToastMs);
  }

  return {
    update(snapshot: GameSnapshot): void {
      if (disposed) return;
      lastSnapshot = snapshot;
      if (snapshot.phase === 'title') {
        hideBanner();
        hideToast();
      }
      renderBossBar(snapshot);
    },
    notifyEvent<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
      if (disposed) return;
      if (type === 'pickup.collected') {
        const collected = payload as GameEvents['pickup.collected'];
        const hpRestored = nonNegativeInt(collected.hpRestored, 0);
        const ammoAdded =
          nonNegativeInt(collected.magazineAmmoAdded, 0) +
          nonNegativeInt(collected.reserveAmmoAdded, 0);
        showToast({
          kind: collected.kind,
          hpRestored,
          ammoAdded
        });
        return;
      }
      if (type === 'boss.appeared') {
        const appeared = payload as GameEvents['boss.appeared'];
        showBanner({
          kind: 'appeared',
          nameKey: appeared.nameKey
        });
        return;
      }
      if (type === 'boss.phase_changed') {
        const changed = payload as GameEvents['boss.phase_changed'];
        showBanner({
          kind: changed.enraged ? 'enraged' : 'phase',
          ...(changed.phaseNameKey !== undefined ? { phaseNameKey: changed.phaseNameKey } : {})
        });
        return;
      }
      if (type === 'boss.defeated') {
        showBanner({ kind: 'defeated' });
      }
    },
    setLocale(next: Locale): void {
      if (disposed) return;
      locale = next;
      if (lastSnapshot) renderBossBar(lastSnapshot);
      if (activeBanner) renderBanner();
      if (activeToast) renderToast();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      clearBannerTimer();
      clearToastTimer();
      activeBanner = null;
      activeToast = null;
      lastSnapshot = null;
      delete container.dataset.hasBoss;
      styleEl.remove();
      bossBarEl.remove();
      bannerEl.remove();
      toastEl.remove();
    }
  };
}
