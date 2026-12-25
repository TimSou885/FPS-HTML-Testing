import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BossSnapshot, GameEvents, GameSnapshot, WaveSnapshot } from '../../../src/contracts/game';
import { EventBus } from '../../../src/contracts/runtime/event-bus';
import { createCombatHud, S007_FALLBACK_MESSAGES, tWithFallback } from '../../../src/ui';
import { FakeDocument, type FakeElement } from './fake-dom';

function makeBoss(overrides: Partial<BossSnapshot> = {}): BossSnapshot {
  return {
    instanceId: 'enemy_boss_1',
    enemyId: 'boss_juggernaut',
    nameKey: 'enemy.boss_juggernaut',
    hp: 450,
    maxHp: 600,
    phaseIndex: 0,
    totalPhases: 2,
    phaseNameKey: 'boss.phase_normal',
    enraged: false,
    ...overrides
  };
}

function makeWave(overrides: Partial<WaveSnapshot> = {}): WaveSnapshot {
  return {
    currentWave: 5,
    totalWaves: 5,
    remainingInWave: 1,
    totalInWave: 1,
    state: 'active',
    intermissionRemainingMs: 0,
    titleKey: 'wave.title_5',
    ...overrides
  };
}

function makeSnapshot(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  return {
    tick: 100,
    phase: 'playing',
    player: { x: 0, y: 0, z: 1.6, facing: 0, pitch: 0, hp: 90, maxHp: 100 },
    inventory: [],
    enemies: [],
    outcome: null,
    ...overrides
  };
}

function setup(
  options: {
    events?: EventBus<GameEvents>;
    locale?: 'zh-TW' | 'en';
    bossBannerMs?: number;
    pickupToastMs?: number;
  } = {}
) {
  const doc = new FakeDocument();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const hud = createCombatHud({
    container: container as unknown as HTMLElement,
    locale: options.locale ?? 'zh-TW',
    ...(options.events ? { events: options.events } : {}),
    ...(options.bossBannerMs !== undefined ? { bossBannerMs: options.bossBannerMs } : {}),
    ...(options.pickupToastMs !== undefined ? { pickupToastMs: options.pickupToastMs } : {})
  });
  const root = container.find((el) => el.dataset.hud === 'combat') as FakeElement;
  const stack = container.find((el) => el.dataset.hudTopStack === 'true') as FakeElement;
  const bossBar = container.find((el) => el.dataset.hudBoss === 'true') as FakeElement;
  const bossName = container.find((el) => el.dataset.hudBossName === 'true') as FakeElement;
  const bossPhase = container.find((el) => el.dataset.hudBossPhase === 'true') as FakeElement;
  const bossHp = container.find((el) => el.dataset.hudBossHp === 'true') as FakeElement;
  const bossTrack = container.find((el) => el.dataset.hudBossBarTrack === 'true') as FakeElement;
  const bossFill = container.find((el) => el.dataset.hudBossBarFill === 'true') as FakeElement;
  const bossBanner = container.find((el) => el.dataset.hudBossBanner === 'true') as FakeElement;
  const pickupToast = container.find((el) => el.dataset.hudPickupToast === 'true') as FakeElement;
  const waveTitle = container.find((el) => el.dataset.hudWaveTitle === 'true') as FakeElement;
  return {
    container,
    root,
    stack,
    hud,
    bossBar,
    bossName,
    bossPhase,
    bossHp,
    bossTrack,
    bossFill,
    bossBanner,
    pickupToast,
    waveTitle
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('S-007 Boss 專用血條與補給／Boss 事件 HUD', () => {
  it('snapshot.boss 為 undefined 或 null 時乾淨隱藏，切回 title 亦隱藏', () => {
    const { hud, stack, bossBar } = setup();

    hud.update(makeSnapshot());
    expect(bossBar.style.display).toBe('none');
    expect(stack.dataset.hasBoss).toBeUndefined();

    hud.update(makeSnapshot({ boss: null }));
    expect(bossBar.style.display).toBe('none');
    expect(stack.dataset.hasBoss).toBeUndefined();

    hud.update(makeSnapshot({ boss: makeBoss() }));
    expect(bossBar.style.display).toBe('flex');
    expect(stack.dataset.hasBoss).toBe('true');

    hud.update(makeSnapshot({ phase: 'title', boss: makeBoss() }));
    expect(bossBar.style.display).toBe('none');
    expect(stack.dataset.hasBoss).toBeUndefined();

    hud.dispose();
  });

  it('顯示 Boss 名稱、HP 數值／百分比、ARIA 屬性、常態與狂暴階段樣式及波次共存狀態', () => {
    const { hud, bossBar, bossName, bossPhase, bossHp, bossTrack, bossFill, waveTitle } = setup({
      locale: 'zh-TW'
    });

    hud.update(makeSnapshot({ boss: makeBoss({ hp: 450, maxHp: 600 }), wave: makeWave() }));
    expect(bossBar.style.display).toBe('flex');
    expect(bossBar.dataset.withWave).toBe('true');
    expect(bossBar.dataset.bossEnraged).toBe('false');
    expect(bossBar.dataset.bossPhaseIndex).toBe('0');
    expect(bossName.textContent).toBe(tWithFallback('zh-TW', 'enemy.boss_juggernaut', S007_FALLBACK_MESSAGES));
    expect(bossPhase.textContent).toBe(tWithFallback('zh-TW', 'boss.phase_normal', S007_FALLBACK_MESSAGES));
    expect(bossPhase.dataset.enraged).toBe('false');
    expect(bossHp.textContent).toBe('450 / 600');
    expect(bossFill.style.width).toBe('75%');
    expect(bossTrack.getAttribute('aria-valuenow')).toBe('450');
    expect(bossTrack.getAttribute('aria-valuemax')).toBe('600');
    // wave.title_5 即使在 Content 尚未合入前也不得露出原始 key
    expect(waveTitle.style.display).toBe('block');
    expect(waveTitle.textContent).not.toBe('wave.title_5');

    // 進入狂暴階段（無 wave 時 data-with-wave 轉為 false）
    hud.update(
      makeSnapshot({
        boss: makeBoss({
          hp: 210,
          maxHp: 600,
          phaseIndex: 1,
          phaseNameKey: 'boss.phase_enraged',
          enraged: true
        })
      })
    );
    expect(bossBar.dataset.withWave).toBe('false');
    expect(bossBar.dataset.bossEnraged).toBe('true');
    expect(bossBar.dataset.bossPhaseIndex).toBe('1');
    expect(bossPhase.dataset.enraged).toBe('true');
    expect(bossPhase.textContent).toContain('⚠');
    expect(bossPhase.textContent).toContain(tWithFallback('zh-TW', 'boss.phase_enraged', S007_FALLBACK_MESSAGES));
    expect(bossHp.textContent).toBe('210 / 600');
    expect(bossFill.style.width).toBe('35%');

    hud.dispose();
  });

  it('透過 EventBus 訂閱處理 pickup.collected（醫療包與彈藥）並於計時後自動隱藏', () => {
    vi.useFakeTimers();
    const events = new EventBus<GameEvents>();
    const { hud, pickupToast } = setup({ events, locale: 'zh-TW', pickupToastMs: 1800 });

    events.emit('pickup.collected', {
      instanceId: 'pickup_1',
      pickupId: 'medkit',
      kind: 'medkit',
      nameKey: 'pickup.medkit',
      hpRestored: 35,
      hp: 95,
      maxHp: 100
    });
    expect(pickupToast.style.display).toBe('block');
    expect(pickupToast.dataset.pickupKind).toBe('medkit');
    expect(pickupToast.textContent).toContain('+35 HP');
    expect(pickupToast.textContent).not.toContain('hud.pickup_medkit');

    vi.advanceTimersByTime(1000);
    // 連續拾取彈藥包應覆寫並重設計時器
    events.emit('pickup.collected', {
      instanceId: 'pickup_2',
      pickupId: 'ammo_pack',
      kind: 'ammo_pack',
      nameKey: 'pickup.ammo_pack',
      magazineAmmoAdded: 6,
      reserveAmmoAdded: 30,
      weaponId: 'assault_rifle'
    });
    expect(pickupToast.style.display).toBe('block');
    expect(pickupToast.dataset.pickupKind).toBe('ammo_pack');
    expect(pickupToast.textContent).toContain('+36');
    expect(pickupToast.textContent).not.toContain('hud.pickup_ammo_pack');

    vi.advanceTimersByTime(1799);
    expect(pickupToast.style.display).toBe('block');

    vi.advanceTimersByTime(1);
    expect(pickupToast.style.display).toBe('none');
    expect(pickupToast.textContent).toBe('');

    hud.dispose();
  });

  it('支援 EventBus 與 notifyEvent 呈現 boss.appeared／boss.phase_changed／boss.defeated 橫幅並自動隱藏', () => {
    vi.useFakeTimers();
    const events = new EventBus<GameEvents>();
    const { hud, bossBanner } = setup({ events, locale: 'en', bossBannerMs: 2500 });

    events.emit('boss.appeared', {
      instanceId: 'enemy_boss_1',
      enemyId: 'boss_juggernaut',
      nameKey: 'enemy.boss_juggernaut',
      waveNumber: 5,
      hp: 600,
      maxHp: 600,
      totalPhases: 2,
      phaseNameKey: 'boss.phase_normal'
    });
    expect(bossBanner.style.display).toBe('block');
    expect(bossBanner.dataset.bannerKind).toBe('appeared');
    expect(bossBanner.textContent).toContain(tWithFallback('en', 'hud.boss_appeared', S007_FALLBACK_MESSAGES));
    expect(bossBanner.textContent).toContain(tWithFallback('en', 'enemy.boss_juggernaut', S007_FALLBACK_MESSAGES));

    hud.notifyEvent('boss.phase_changed', {
      instanceId: 'enemy_boss_1',
      enemyId: 'boss_juggernaut',
      previousPhaseIndex: 0,
      phaseIndex: 1,
      totalPhases: 2,
      hp: 290,
      maxHp: 600,
      phaseNameKey: 'boss.phase_enraged',
      enraged: true
    });
    expect(bossBanner.dataset.bannerKind).toBe('enraged');
    expect(bossBanner.textContent).toContain('⚠');
    expect(bossBanner.textContent).toContain(tWithFallback('en', 'hud.boss_enraged', S007_FALLBACK_MESSAGES));

    events.emit('boss.defeated', {
      instanceId: 'enemy_boss_1',
      enemyId: 'boss_juggernaut',
      waveNumber: 5,
      headshot: true,
      scoreAwarded: 1500
    });
    expect(bossBanner.dataset.bannerKind).toBe('defeated');
    expect(bossBanner.textContent).toContain('★');
    expect(bossBanner.textContent).toContain(tWithFallback('en', 'hud.boss_defeated', S007_FALLBACK_MESSAGES));

    vi.advanceTimersByTime(2500);
    expect(bossBanner.style.display).toBe('none');
    expect(bossBanner.textContent).toBe('');

    hud.dispose();
  });

  it('即時切換 zh-TW / en 語系會更新 Boss 血條、橫幅與拾取提示，且 ADR-006 全部 11 鍵皆有安全備援', () => {
    const lockedKeys = [
      'pickup.medkit',
      'pickup.ammo_pack',
      'hud.pickup_medkit',
      'hud.pickup_ammo_pack',
      'enemy.boss_juggernaut',
      'boss.phase_normal',
      'boss.phase_enraged',
      'hud.boss_appeared',
      'hud.boss_enraged',
      'hud.boss_defeated',
      'wave.title_5'
    ] as const;

    for (const key of lockedKeys) {
      const zh = tWithFallback('zh-TW', key, S007_FALLBACK_MESSAGES);
      const en = tWithFallback('en', key, S007_FALLBACK_MESSAGES);
      expect(zh.length, `zh-TW:${key}`).toBeGreaterThan(0);
      expect(en.length, `en:${key}`).toBeGreaterThan(0);
      expect(zh, `zh-TW raw:${key}`).not.toBe(key);
      expect(en, `en raw:${key}`).not.toBe(key);
    }

    const { hud, bossName, bossPhase, bossBanner, pickupToast } = setup({ locale: 'zh-TW' });
    hud.update(makeSnapshot({ boss: makeBoss({ enraged: true, phaseNameKey: 'boss.phase_enraged' }) }));
    hud.notifyEvent('boss.phase_changed', {
      instanceId: 'enemy_boss_1',
      enemyId: 'boss_juggernaut',
      previousPhaseIndex: 0,
      phaseIndex: 1,
      totalPhases: 2,
      hp: 250,
      maxHp: 600,
      phaseNameKey: 'boss.phase_enraged',
      enraged: true
    });
    hud.notifyEvent('pickup.collected', {
      instanceId: 'pickup_1',
      pickupId: 'medkit',
      kind: 'medkit',
      hpRestored: 25
    });

    hud.setLocale('en');
    expect(bossName.textContent).toBe(tWithFallback('en', 'enemy.boss_juggernaut', S007_FALLBACK_MESSAGES));
    expect(bossPhase.textContent).toContain(tWithFallback('en', 'boss.phase_enraged', S007_FALLBACK_MESSAGES));
    expect(bossBanner.textContent).toContain(tWithFallback('en', 'hud.boss_enraged', S007_FALLBACK_MESSAGES));
    expect(pickupToast.textContent).toContain(tWithFallback('en', 'hud.pickup_medkit', S007_FALLBACK_MESSAGES));

    hud.dispose();
  });

  it('dispose() 完整清理 DOM、樣式、事件訂閱與計時器', () => {
    vi.useFakeTimers();
    const events = new EventBus<GameEvents>();
    const { container, hud } = setup({ events, bossBannerMs: 2000, pickupToastMs: 1500 });

    hud.update(makeSnapshot({ boss: makeBoss() }));
    events.emit('boss.appeared', {
      instanceId: 'enemy_boss_1',
      enemyId: 'boss_juggernaut',
      nameKey: 'enemy.boss_juggernaut',
      waveNumber: 5,
      hp: 600,
      maxHp: 600,
      totalPhases: 2
    });
    events.emit('pickup.collected', {
      instanceId: 'pickup_1',
      pickupId: 'medkit',
      kind: 'medkit',
      hpRestored: 20
    });

    hud.dispose();
    expect(container.children.length).toBe(0);

    // 清理後再觸發事件與推進計時器不得重建 DOM 或拋錯
    events.emit('boss.defeated', {
      instanceId: 'enemy_boss_1',
      enemyId: 'boss_juggernaut',
      waveNumber: 5
    });
    events.emit('pickup.collected', {
      instanceId: 'pickup_2',
      pickupId: 'ammo_pack',
      kind: 'ammo_pack',
      reserveAmmoAdded: 30
    });
    vi.advanceTimersByTime(5000);
    expect(container.children.length).toBe(0);
  });
});

describe('S-007 Round 1：頂部共用堆疊與 en 未知 key', () => {
  it('createCombatHud 將波次、Boss 血條、Boss 橫幅與補給提示放入同一個直向 flex 堆疊', () => {
    const { hud, stack, container } = setup({ locale: 'en' });
    expect(stack).toBeTruthy();
    const order = stack.children
      .map((el) => {
        if (el.dataset.hudWave === 'true') return 'wave';
        if (el.dataset.hudWavePrompt === 'true') return 'wave-prompt';
        if (el.dataset.hudBoss === 'true') return 'boss';
        if (el.dataset.hudBossBanner === 'true') return 'boss-banner';
        if (el.dataset.hudPickupToast === 'true') return 'pickup';
        return null;
      })
      .filter((name) => name !== null);
    expect(order).toEqual(['wave', 'wave-prompt', 'boss', 'boss-banner', 'pickup']);

    const style = stack.children.find((el) => el.dataset.hudStyle === 'top-stack');
    expect(style?.textContent).toContain('flex-direction:column');
    expect(style?.textContent).toContain('[data-hud-top-stack="true"]>[data-hud-boss="true"]');
    expect(style?.textContent).toContain('position:relative');
    expect(style?.textContent).toContain('top:auto');

    hud.update(makeSnapshot({ boss: makeBoss(), wave: makeWave() }));
    hud.notifyEvent('boss.phase_changed', {
      instanceId: 'enemy_boss_1',
      enemyId: 'boss_juggernaut',
      previousPhaseIndex: 0,
      phaseIndex: 1,
      totalPhases: 2,
      hp: 180,
      maxHp: 600,
      phaseNameKey: 'boss.phase_enraged',
      enraged: true
    });
    hud.notifyEvent('pickup.collected', {
      instanceId: 'pickup_1',
      pickupId: 'medkit',
      kind: 'medkit',
      hpRestored: 35
    });
    const bossBar = container.find((el) => el.dataset.hudBoss === 'true') as FakeElement;
    const banner = container.find((el) => el.dataset.hudBossBanner === 'true') as FakeElement;
    const toast = container.find((el) => el.dataset.hudPickupToast === 'true') as FakeElement;
    const wave = container.find((el) => el.dataset.hudWave === 'true') as FakeElement;
    expect(wave.style.display).toBe('flex');
    expect(bossBar.style.display).toBe('flex');
    expect(banner.style.display).toBe('block');
    expect(toast.style.display).toBe('block');

    hud.update(makeSnapshot({ boss: null, wave: makeWave() }));
    expect(bossBar.style.display).toBe('none');
    hud.dispose();
  });

  it('獨立掛載 createWaveHud／createBossHud 時不依賴共用堆疊，仍可顯示與清理', async () => {
    const { createWaveHud, createBossHud } = await import('../../../src/ui');
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    doc.body.appendChild(container);
    const waveHud = createWaveHud({ container: container as unknown as HTMLElement, locale: 'en' });
    const bossHud = createBossHud({ container: container as unknown as HTMLElement, locale: 'en' });
    waveHud.update(makeSnapshot({ wave: makeWave() }));
    bossHud.update(makeSnapshot({ boss: makeBoss() }));
    const wave = container.find((el) => el.dataset.hudWave === 'true') as FakeElement;
    const boss = container.find((el) => el.dataset.hudBoss === 'true') as FakeElement;
    expect(wave.style.display).toBe('flex');
    expect(boss.style.display).toBe('flex');
    expect(container.find((el) => el.dataset.hudTopStack === 'true')).toBeNull();
    bossHud.dispose();
    waveHud.dispose();
    expect(container.children.length).toBe(0);
  });

  it('locale === en 且 key 未知時回傳原 key，不回退中文', async () => {
    const { t, tWithFallback, S007_FALLBACK_MESSAGES, WAVE_FALLBACK_MESSAGES } = await import('../../../src/ui');
    const unknown = 'hud.unknown_round1_key';
    const viaFallback = tWithFallback('en', unknown, S007_FALLBACK_MESSAGES);
    const viaWave = tWithFallback('en', unknown, WAVE_FALLBACK_MESSAGES);
    const viaT = t('en', unknown);
    expect(viaFallback).toBe(unknown);
    expect(viaWave).toBe(unknown);
    expect(viaT).toBe(unknown);
    for (const value of [viaFallback, viaWave, viaT]) {
      expect(value).not.toMatch(/[\u3400-\u9FFF]/);
    }
    // Content 已合入 data/locales/en.json，已知 key 以正式英文文案為準。
    expect(tWithFallback('en', 'hud.boss_enraged', S007_FALLBACK_MESSAGES)).toBe('Boss enraged');
    // 內建備援只在 locale 檔缺 key 時使用，且必須是英文。
    expect(S007_FALLBACK_MESSAGES.en['hud.boss_enraged']).toMatch(/^[\x20-\x7E]+$/);
    expect(S007_FALLBACK_MESSAGES.en['hud.boss_enraged']).not.toMatch(/[\u3400-\u9FFF]/);
  });
});
