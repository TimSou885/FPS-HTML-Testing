import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameEvents, GameSnapshot, WaveSnapshot } from '../../../src/contracts/game';
import { EventBus } from '../../../src/contracts/runtime/event-bus';
import { createCombatHud } from '../../../src/ui';
import { FakeDocument, type FakeElement } from './fake-dom';

function makeWave(overrides: Partial<WaveSnapshot> = {}): WaveSnapshot {
  return {
    currentWave: 2,
    totalWaves: 4,
    remainingInWave: 5,
    totalInWave: 8,
    state: 'active',
    intermissionRemainingMs: 0,
    ...overrides
  };
}

function makeSnapshot(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  return {
    tick: 10,
    phase: 'playing',
    player: { x: 0, y: 0, z: 1.6, facing: 0, pitch: 0, hp: 100, maxHp: 100 },
    inventory: [],
    enemies: [
      { instanceId: 'e-1', enemyId: 'drone_basic', x: 5, y: 0, z: 0, radius: 0.4, hp: 30, maxHp: 30 }
    ],
    outcome: null,
    ...overrides
  };
}

function setup(options: { events?: EventBus<GameEvents>; locale?: 'zh-TW' | 'en'; wavePromptMs?: number } = {}) {
  const doc = new FakeDocument();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const hud = createCombatHud({
    container: container as unknown as HTMLElement,
    locale: options.locale ?? 'zh-TW',
    ...(options.events ? { events: options.events } : {}),
    ...(options.wavePromptMs !== undefined ? { wavePromptMs: options.wavePromptMs } : {})
  });
  const wave = container.find((el) => el.dataset.hudWave === 'true') as FakeElement;
  const prompt = container.find((el) => el.dataset.hudWavePrompt === 'true') as FakeElement;
  const waveText = container.find((el) => el.dataset.hudWaveText === 'true') as FakeElement;
  const remaining = container.find((el) => el.dataset.hudWaveRemaining === 'true') as FakeElement;
  const countdown = container.find((el) => el.dataset.hudWaveCountdown === 'true') as FakeElement;
  return { doc, container, hud, wave, prompt, waveText, remaining, countdown };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('S-006 波次 HUD', () => {
  it('snapshot.wave 存在時顯示目前波次與本波剩餘敵人，並隨狀態更新', () => {
    const { hud, wave, waveText, remaining, countdown } = setup();
    hud.update(makeSnapshot({ wave: makeWave() }));
    expect(wave.style.display).toBe('flex');
    expect(wave.dataset.waveState).toBe('active');
    expect(waveText.textContent).toBe('波次 2 / 4');
    expect(remaining.textContent).toBe('本波剩餘敵人: 5');
    expect(countdown.style.display).toBe('none');

    hud.update(makeSnapshot({ wave: makeWave({ currentWave: 3, remainingInWave: 1 }) }));
    expect(waveText.textContent).toBe('波次 3 / 4');
    expect(remaining.textContent).toBe('本波剩餘敵人: 1');

    hud.setLocale('en');
    expect(waveText.textContent).toBe('Wave 3 / 4');
    expect(remaining.textContent).toBe('Enemies left in wave: 1');
    hud.dispose();
  });

  it('snapshot.wave 缺席時隱藏波次 HUD（S-004 相容），之後出現再顯示', () => {
    const { hud, wave, prompt } = setup();
    hud.update(makeSnapshot());
    expect(wave.style.display).toBe('none');
    expect(prompt.style.display).toBe('none');

    hud.update(makeSnapshot({ wave: makeWave() }));
    expect(wave.style.display).toBe('flex');

    hud.notifyEvent('wave.started', { waveNumber: 2, totalWaves: 4, enemyCount: 8 });
    expect(prompt.style.display).toBe('block');

    hud.update(makeSnapshot());
    expect(wave.style.display).toBe('none');
    expect(prompt.style.display).toBe('none');
    hud.dispose();
  });

  it('主選單（title）不顯示波次 HUD', () => {
    const { hud, wave } = setup();
    hud.update(makeSnapshot({ phase: 'title', wave: makeWave() }));
    expect(wave.style.display).toBe('none');
    hud.update(makeSnapshot({ phase: 'paused', wave: makeWave() }));
    expect(wave.style.display).toBe('flex');
    hud.dispose();
  });

  it('整備期間依 snapshot.wave.intermissionRemainingMs 即時更新倒數', () => {
    const { hud, wave, countdown, remaining } = setup();
    hud.update(
      makeSnapshot({
        wave: makeWave({ currentWave: 3, state: 'intermission', remainingInWave: 0, intermissionRemainingMs: 4200 })
      })
    );
    expect(wave.dataset.waveState).toBe('intermission');
    expect(countdown.style.display).toBe('inline');
    expect(countdown.textContent).toBe('◷ 整備中 5s');
    expect(remaining.style.display).toBe('none');

    hud.update(
      makeSnapshot({
        wave: makeWave({ currentWave: 3, state: 'intermission', remainingInWave: 0, intermissionRemainingMs: 1500 })
      })
    );
    expect(countdown.textContent).toBe('◷ 整備中 2s');

    hud.update(
      makeSnapshot({
        wave: makeWave({ currentWave: 3, state: 'intermission', remainingInWave: 0, intermissionRemainingMs: 0 })
      })
    );
    expect(countdown.textContent).toBe('◷ 整備中 0s');

    hud.update(makeSnapshot({ wave: makeWave({ currentWave: 3, remainingInWave: 6 }) }));
    expect(countdown.style.display).toBe('none');
    expect(remaining.textContent).toBe('本波剩餘敵人: 6');
    hud.dispose();
  });

  it('缺少 titleKey 文案時不顯示原始 key；有文案時顯示標題', () => {
    const { hud, container } = setup();
    const title = container.find((el) => el.dataset.hudWaveTitle === 'true')!;
    hud.update(makeSnapshot({ wave: makeWave({ titleKey: 'wave.title.missing' }) }));
    expect(title.style.display).toBe('none');
    expect(title.textContent).toBe('');
    hud.update(makeSnapshot({ wave: makeWave({ titleKey: 'hud.hp' }) }));
    expect(title.textContent).toBe('血量');
    hud.dispose();
  });
});

describe('S-006 波次事件提示', () => {
  it('經 EventBus 訂閱顯示 wave.started，並在計時後自動隱藏', () => {
    vi.useFakeTimers();
    const bus = new EventBus<GameEvents>();
    const { hud, prompt } = setup({ events: bus, wavePromptMs: 2000 });
    hud.update(makeSnapshot({ wave: makeWave({ currentWave: 1 }) }));

    bus.emit('wave.started', { waveNumber: 1, totalWaves: 4, enemyCount: 3 });
    expect(prompt.style.display).toBe('block');
    expect(prompt.dataset.prompt).toBe('started');
    expect(prompt.textContent).toBe('▶ 波次 1 / 4');

    vi.advanceTimersByTime(1999);
    expect(prompt.style.display).toBe('block');
    vi.advanceTimersByTime(1);
    expect(prompt.style.display).toBe('none');
    hud.dispose();
  });

  it('經 notifyEvent 顯示 wave.cleared；最後一波顯示全部清除', () => {
    vi.useFakeTimers();
    const { hud, prompt } = setup({ wavePromptMs: 1500 });
    hud.update(makeSnapshot({ wave: makeWave() }));

    hud.notifyEvent('wave.cleared', { waveNumber: 2, totalWaves: 4, nextWaveNumber: 3, intermissionMs: 5000 });
    expect(prompt.dataset.prompt).toBe('cleared');
    expect(prompt.textContent).toBe('✓ 本波肅清 · 波次 2 / 4');
    vi.advanceTimersByTime(1500);
    expect(prompt.style.display).toBe('none');

    hud.notifyEvent('wave.cleared', { waveNumber: 4, totalWaves: 4, nextWaveNumber: null, intermissionMs: 0 });
    expect(prompt.textContent).toBe('✓ 本波肅清 · 波次 4 / 4');
    hud.dispose();
  });

  it('wave.intermission 提示持續顯示，倒數跟隨 snapshot，離開整備後收起', () => {
    vi.useFakeTimers();
    const bus = new EventBus<GameEvents>();
    const { hud, prompt } = setup({ events: bus, wavePromptMs: 1000 });
    hud.update(makeSnapshot({ wave: makeWave({ currentWave: 2 }) }));

    // 事件先於 snapshot 進入 intermission
    bus.emit('wave.intermission', { nextWaveNumber: 3, totalWaves: 4, remainingMs: 5000 });
    expect(prompt.dataset.prompt).toBe('intermission');
    expect(prompt.textContent).toBe('◷ 整備中 · 波次 3 / 4 · 5s');

    hud.update(makeSnapshot({ wave: makeWave({ currentWave: 2 }) }));
    expect(prompt.style.display).toBe('block');

    hud.update(
      makeSnapshot({ wave: makeWave({ currentWave: 3, state: 'intermission', intermissionRemainingMs: 3100 }) })
    );
    expect(prompt.textContent).toContain('· 4s');
    vi.advanceTimersByTime(5000);
    expect(prompt.style.display).toBe('block');

    hud.update(
      makeSnapshot({ wave: makeWave({ currentWave: 3, state: 'intermission', intermissionRemainingMs: 900 }) })
    );
    expect(prompt.textContent).toContain('· 1s');

    hud.update(makeSnapshot({ wave: makeWave({ currentWave: 3 }) }));
    expect(prompt.style.display).toBe('none');
    hud.dispose();
  });

  it('英文語系與 locale 缺少 key 時使用內建備援，不顯示原始 key', () => {
    const en = setup({ locale: 'en' });
    en.hud.update(makeSnapshot({ wave: makeWave() }));
    en.hud.notifyEvent('wave.started', { waveNumber: 2, totalWaves: 4, enemyCount: 8 });
    expect(en.prompt.textContent).toBe('▶ Wave 2 / 4');
    en.hud.notifyEvent('wave.intermission', { nextWaveNumber: 3, totalWaves: 4, remainingMs: 3000 });
    expect(en.prompt.textContent).toBe('◷ Intermission · Wave 3 / 4 · 3s');
    en.hud.notifyEvent('wave.cleared', { waveNumber: 3, totalWaves: 4, nextWaveNumber: 4, intermissionMs: 3000 });
    expect(en.prompt.textContent).toBe('✓ Wave cleared · Wave 3 / 4');
    en.hud.dispose();

    const zh = setup();
    zh.hud.update(makeSnapshot({ wave: makeWave() }));
    zh.hud.notifyEvent('wave.cleared', { waveNumber: 2, totalWaves: 4, nextWaveNumber: 3, intermissionMs: 0 });
    const allText = [zh.wave, zh.prompt].map((el) => el.textContent + zh.remaining.textContent).join(' ');
    expect(allText).not.toContain('hud.');
    expect(zh.prompt.textContent).toBe('✓ 本波肅清 · 波次 2 / 4');
    zh.hud.dispose();

    const locales = ['zh-TW', 'en'].map((name) =>
      JSON.parse(readFileSync(resolve(process.cwd(), 'data/locales', name + '.json'), 'utf8')) as Record<string, string>
    );
    // 記錄目前 Content 是否已提供 key；無論有無，上面的顯示都不可是原始 key。
    expect(locales).toHaveLength(2);
  });

  it('game-over 時不疊加波次提示，保留勝敗橫幅', () => {
    const { hud, prompt, wave, container } = setup();
    hud.update(makeSnapshot({ wave: makeWave() }));
    hud.notifyEvent('wave.cleared', { waveNumber: 4, totalWaves: 4, nextWaveNumber: null, intermissionMs: 0 });
    hud.update(makeSnapshot({ phase: 'game-over', outcome: 'won', wave: makeWave({ currentWave: 4, state: 'cleared', remainingInWave: 0 }) }));
    expect(prompt.style.display).toBe('none');
    expect(wave.style.display).toBe('flex');
    const banner = container.find((el) => el.dataset.hudBanner === 'true')!;
    expect(banner.style.display).toBe('block');
    hud.notifyEvent('wave.started', { waveNumber: 4, totalWaves: 4, enemyCount: 1 });
    expect(prompt.style.display).toBe('none');
    hud.dispose();
  });

  it('dispose 清除波次 DOM、提示計時器與 wave 事件訂閱', () => {
    vi.useFakeTimers();
    const bus = new EventBus<GameEvents>();
    const { hud, container } = setup({ events: bus, wavePromptMs: 1000 });
    hud.update(makeSnapshot({ wave: makeWave() }));
    bus.emit('wave.started', { waveNumber: 2, totalWaves: 4, enemyCount: 8 });
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    hud.dispose();
    expect(vi.getTimerCount()).toBe(0);
    expect(container.find((el) => el.dataset.hudWave === 'true')).toBeNull();
    expect(container.find((el) => el.dataset.hudWavePrompt === 'true')).toBeNull();
    expect(container.find((el) => el.dataset.hudStyle === 'wave')).toBeNull();
    expect(container.children.length).toBe(0);

    bus.emit('wave.started', { waveNumber: 3, totalWaves: 4, enemyCount: 8 });
    hud.notifyEvent('wave.cleared', { waveNumber: 3, totalWaves: 4, nextWaveNumber: 4, intermissionMs: 0 });
    hud.update(makeSnapshot({ wave: makeWave() }));
    expect(container.children.length).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
