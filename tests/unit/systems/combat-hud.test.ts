import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameEvents, GameSnapshot } from '../../../src/contracts/game';
import { EventBus } from '../../../src/contracts/runtime/event-bus';
import { createCombatHud, detectLocale, t } from '../../../src/ui';
import { FakeDocument } from './fake-dom';

function makeSnapshot(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  return {
    tick: 1,
    phase: 'playing',
    player: { x: 0, y: 0, z: 0, facing: 0, pitch: 0, hp: 100, maxHp: 100 },
    inventory: [],
    enemies: [
      { instanceId: 'e-1', enemyId: 'drone_basic', x: 5, y: 0, z: 0, radius: 0.4, hp: 30, maxHp: 30 },
      { instanceId: 'e-2', enemyId: 'drone_basic', x: 8, y: 2, z: 0, radius: 0.4, hp: 30, maxHp: 30 }
    ],
    outcome: null,
    fireCooldownMs: 0,
    ...overrides
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('i18n 文案與語系偵測', () => {
  it('支援 zh-TW 與 en，並對缺失 key 回退', () => {
    expect(detectLocale('zh-TW')).toBe('zh-TW');
    expect(detectLocale('en-US')).toBe('en');
    expect(detectLocale('ja-JP')).toBe('zh-TW');
    expect(t('zh-TW', 'hud.hp')).toBe('血量');
    expect(t('en', 'hud.hp')).toBe('HP');
    expect(t('en', 'hud.enemies_remaining')).toBe('Enemies left');
    expect(t('zh-TW', 'missing.key')).toBe('missing.key');
  });
});

describe('createCombatHud', () => {
  it('掛載準星、血量、剩餘敵人，並隨 snapshot 更新勝敗橫幅與雙語切換', () => {
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    doc.body.appendChild(container);

    const hud = createCombatHud({
      container: container as unknown as HTMLElement,
      locale: 'zh-TW'
    });

    hud.update(makeSnapshot());
    const hp = container.find((el) => el.dataset.hudHp === 'true');
    const enemies = container.find((el) => el.dataset.hudEnemies === 'true');
    const banner = container.find((el) => el.dataset.hudBanner === 'true');
    const crosshair = container.find((el) => el.dataset.hudCrosshair === 'true');

    expect(crosshair).not.toBeNull();
    expect(hp?.textContent).toBe('血量: 100 / 100');
    expect(enemies?.textContent).toBe('剩餘敵人: 2');
    expect(banner?.style.display).toBe('none');

    // 勝利
    hud.update(makeSnapshot({ phase: 'game-over', outcome: 'won', enemies: [] }));
    expect(enemies?.textContent).toBe('剩餘敵人: 0');
    expect(banner?.style.display).toBe('block');
    expect(banner?.dataset.outcome).toBe('won');
    expect(banner?.textContent).toContain('勝利！已擊敗全部敵人');

    // 切換英文立即更新
    hud.setLocale('en');
    expect(hp?.textContent).toBe('HP: 100 / 100');
    expect(enemies?.textContent).toBe('Enemies left: 0');
    expect(banner?.textContent).toContain('Victory! All enemies defeated');

    // 失敗與低血量
    hud.update(
      makeSnapshot({
        phase: 'game-over',
        outcome: 'lost',
        player: { x: 0, y: 0, z: 0, facing: 0, pitch: 0, hp: 0, maxHp: 100 }
      })
    );
    expect(hp?.dataset.lowHp).toBe('true');
    expect(banner?.dataset.outcome).toBe('lost');
    expect(banner?.textContent).toContain('Defeat. Your HP reached zero');

    hud.dispose();
  });

  it('事件觸發準星命中閃爍與玩家受傷紅邊，計時後自動淡出', () => {
    vi.useFakeTimers();
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    const bus = new EventBus<GameEvents>();

    const hud = createCombatHud({
      container: container as unknown as HTMLElement,
      events: bus,
      hitFlashMs: 100,
      damageVignetteMs: 250
    });

    const crosshair = container.find((el) => el.dataset.hudCrosshair === 'true')!;
    const damage = container.find((el) => el.dataset.hudDamage === 'true')!;

    // 未命中不閃爍
    bus.emit('player.fired', { hit: false });
    expect(crosshair.dataset.hit).toBeUndefined();

    // 命中閃爍並在 100ms 後恢復
    bus.emit('player.fired', { hit: true, instanceId: 'e-1' });
    expect(crosshair.dataset.hit).toBe('true');
    vi.advanceTimersByTime(100);
    expect(crosshair.dataset.hit).toBeUndefined();

    // enemy.damaged 也觸發命中回饋
    bus.emit('enemy.damaged', { instanceId: 'e-1', enemyId: 'drone_basic', damage: 10, hp: 20, maxHp: 30 });
    expect(crosshair.dataset.hit).toBe('true');
    vi.advanceTimersByTime(100);
    expect(crosshair.dataset.hit).toBeUndefined();

    // player.damaged 觸發紅邊並在 250ms 後淡出
    bus.emit('player.damaged', { damage: 15, hp: 85, maxHp: 100 });
    expect(damage.dataset.active).toBe('true');
    vi.advanceTimersByTime(250);
    expect(damage.dataset.active).toBeUndefined();

    // snapshot 血量下降也可觸發紅邊
    hud.update(makeSnapshot());
    hud.update(
      makeSnapshot({
        player: { x: 0, y: 0, z: 0, facing: 0, pitch: 0, hp: 70, maxHp: 100 }
      })
    );
    expect(damage.dataset.active).toBe('true');

    hud.dispose();
  });

  it('dispose 會移除所有 DOM、取消 EventBus 訂閱並忽略後續更新', () => {
    vi.useFakeTimers();
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    const bus = new EventBus<GameEvents>();

    const hud = createCombatHud({
      container: container as unknown as HTMLElement,
      events: bus
    });
    expect(container.children.length).toBe(1);

    bus.emit('player.damaged', { damage: 10, hp: 90, maxHp: 100 });
    hud.dispose();
    expect(container.children.length).toBe(0);

    // 取消訂閱後再 emit 不拋錯也不再掛回 DOM
    bus.emit('player.fired', { hit: true });
    bus.emit('player.damaged', { damage: 10, hp: 80, maxHp: 100 });
    hud.update(makeSnapshot());
    vi.advanceTimersByTime(500);
    expect(container.children.length).toBe(0);
  });
});
