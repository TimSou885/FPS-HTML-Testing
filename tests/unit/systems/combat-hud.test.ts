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

  it('S-004：顯示武器名稱、彈藥、換彈進度、彈藥耗盡、分數連擊與動態準星擴散（含雙語）', () => {
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    const hud = createCombatHud({ container: container as unknown as HTMLElement, locale: 'zh-TW' });

    const weaponPanel = container.find((el) => el.dataset.hudWeapon === 'true')!;
    const weaponName = container.find((el) => el.dataset.hudWeaponName === 'true')!;
    const ammo = container.find((el) => el.dataset.hudAmmo === 'true')!;
    const reloadWrap = container.find((el) => el.dataset.hudReload === 'true')!;
    const reloadLabel = container.find((el) => el.dataset.hudReloadLabel === 'true')!;
    const reloadBar = container.find((el) => el.dataset.hudReloadBar === 'true')!;
    const outOfAmmo = container.find((el) => el.dataset.hudOutOfAmmo === 'true')!;
    const scoreEl = container.find((el) => el.dataset.hudScore === 'true')!;
    const scoreText = container.find((el) => el.dataset.hudScoreText === 'true')!;
    const comboEl = container.find((el) => el.dataset.hudCombo === 'true')!;
    const crosshair = container.find((el) => el.dataset.hudCrosshair === 'true')!;

    // 向後相容：無 weapon / score / hitmarker 時不崩潰且優雅隱藏
    hud.update(makeSnapshot());
    expect(weaponPanel.style.display).toBe('none');
    expect(scoreEl.style.display).toBe('none');
    expect(crosshair.dataset.spread).toBe('0');

    // 完整 S-004 快照（突擊步槍換彈中 + 分數連擊 + 擴散）
    hud.update(
      makeSnapshot({
        score: 350,
        combo: 3,
        player: {
          x: 0,
          y: 0,
          z: 0,
          facing: 0,
          pitch: 0,
          hp: 90,
          maxHp: 100,
          weapon: {
            weaponId: 'assault_rifle',
            fireMode: 'auto',
            ammoInMag: 6,
            magazineSize: 30,
            reserveAmmo: 60,
            reloading: true,
            reloadProgress: 0.5,
            spread: 0.05,
            recoilPitch: 0.01,
            recoilYaw: 0,
            loadout: [
              { weaponId: 'tactical_pistol', slot: 1, ammoInMag: 12, magazineSize: 12, reserveAmmo: 48 },
              { weaponId: 'assault_rifle', slot: 2, ammoInMag: 6, magazineSize: 30, reserveAmmo: 60 }
            ]
          }
        }
      })
    );

    expect(weaponPanel.style.display).toBe('flex');
    expect(weaponName.textContent).toBe('突擊步槍');
    expect(ammo.textContent).toBe('彈藥: 6 / 60');
    expect(ammo.dataset.lowAmmo).toBe('true');
    expect(reloadWrap.style.display).toBe('flex');
    expect(reloadLabel.textContent).toBe('換彈中 50%');
    expect(reloadBar.style.width).toBe('50%');
    expect(outOfAmmo.style.display).toBe('none');
    expect(scoreEl.style.display).toBe('flex');
    expect(scoreText.textContent).toBe('分數: 350');
    expect(comboEl.textContent).toBe('連擊 x3');
    expect(Number(crosshair.dataset.spread)).toBeGreaterThan(0);

    // 切換語系至 en 與彈藥耗盡提示
    hud.setLocale('en');
    hud.update(
      makeSnapshot({
        score: 350,
        combo: 0,
        player: {
          x: 0,
          y: 0,
          z: 0,
          facing: 0,
          pitch: 0,
          hp: 90,
          maxHp: 100,
          weapon: {
            weaponId: 'tactical_pistol',
            fireMode: 'semi',
            ammoInMag: 0,
            magazineSize: 12,
            reserveAmmo: 0,
            reloading: false,
            reloadProgress: 0,
            spread: 0.004,
            recoilPitch: 0,
            recoilYaw: 0,
            loadout: [
              { weaponId: 'tactical_pistol', slot: 1, ammoInMag: 0, magazineSize: 12, reserveAmmo: 0 }
            ]
          }
        }
      })
    );
    expect(weaponName.textContent).toBe('Tactical Pistol');
    expect(ammo.textContent).toBe('Ammo: 0 / 0');
    expect(reloadWrap.style.display).toBe('none');
    expect(outOfAmmo.style.display).toBe('block');
    expect(outOfAmmo.textContent).toContain('Out of ammo');
    expect(scoreText.textContent).toBe('Score: 350');
    expect(comboEl.style.display).toBe('none');

    hud.dispose();
  });

  it('S-004：hitmarker 區分普通命中、擊殺與爆頭暴擊，並顯示爆頭文字提示', () => {
    vi.useFakeTimers();
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    const bus = new EventBus<GameEvents>();
    const hud = createCombatHud({
      container: container as unknown as HTMLElement,
      events: bus,
      locale: 'zh-TW',
      hitFlashMs: 100
    });

    const hitmarker = container.find((el) => el.dataset.hudHitmarker === 'true')!;
    const headshot = container.find((el) => el.dataset.hudHeadshot === 'true')!;

    // 快照驅動普通命中
    hud.update(makeSnapshot({ hitmarker: { kind: 'hit', remainingMs: 120, seq: 1 } }));
    expect(hitmarker.dataset.active).toBe('true');
    expect(hitmarker.dataset.kind).toBe('hit');
    expect(headshot.style.display).toBe('none');

    // 快照驅動爆頭暴擊
    hud.update(makeSnapshot({ hitmarker: { kind: 'headshot', remainingMs: 160, seq: 2 } }));
    expect(hitmarker.dataset.active).toBe('true');
    expect(hitmarker.dataset.kind).toBe('headshot');
    expect(headshot.style.display).toBe('block');
    expect(headshot.textContent).toContain('爆頭');

    // 清除快照 hitmarker 後隱藏
    hud.update(makeSnapshot({ hitmarker: null }));
    expect(hitmarker.dataset.active).toBeUndefined();
    expect(headshot.style.display).toBe('none');

    // 事件驅動爆頭（en 語系）
    hud.setLocale('en');
    bus.emit('enemy.damaged', {
      instanceId: 'e-1',
      enemyId: 'drone_basic',
      damage: 40,
      hp: 20,
      maxHp: 60,
      headshot: true,
      hitZone: 'head',
      critical: true
    });
    expect(hitmarker.dataset.kind).toBe('headshot');
    expect(headshot.textContent).toContain('Headshot');
    vi.advanceTimersByTime(100);
    expect(hitmarker.dataset.active).toBeUndefined();

    // 快照驅動擊殺標記
    hud.update(makeSnapshot({ hitmarker: { kind: 'kill', remainingMs: 140, seq: 3 } }));
    expect(hitmarker.dataset.active).toBe('true');
    expect(hitmarker.dataset.kind).toBe('kill');
    expect(headshot.style.display).toBe('none');
    hud.update(makeSnapshot({ hitmarker: null }));

    // 事件驅動擊殺（enemy.defeated 非爆頭）
    bus.emit('enemy.defeated', { enemyId: 'drone_basic', x: 0, y: 0, instanceId: 'e-1' });
    expect(hitmarker.dataset.active).toBe('true');
    expect(hitmarker.dataset.kind).toBe('kill');
    vi.advanceTimersByTime(100);
    expect(hitmarker.dataset.active).toBeUndefined();

    hud.dispose();
  });

  it('S-004 修正：一槍爆頭擊殺時 hitmarker 為 kill，仍顯示 ★ 爆頭！ 直到標記結束', () => {
    vi.useFakeTimers();
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    const bus = new EventBus<GameEvents>();
    const hud = createCombatHud({
      container: container as unknown as HTMLElement,
      events: bus,
      locale: 'zh-TW',
      hitFlashMs: 120
    });
    const hitmarker = container.find((el) => el.dataset.hudHitmarker === 'true')!;
    const headshot = container.find((el) => el.dataset.hudHeadshot === 'true')!;

    hud.update(makeSnapshot({ hitmarker: null }));

    // 核心事件順序：player.fired → enemy.damaged → enemy.defeated
    bus.emit('player.fired', {
      hit: true,
      instanceId: 'e-1',
      weaponId: 'tactical_pistol',
      headshot: true,
      hitZone: 'head'
    });
    bus.emit('enemy.damaged', {
      instanceId: 'e-1',
      enemyId: 'drone_basic',
      damage: 40,
      hp: 0,
      maxHp: 30,
      headshot: true,
      hitZone: 'head',
      critical: true
    });
    bus.emit('enemy.defeated', {
      enemyId: 'drone_basic',
      x: 5,
      y: 0,
      instanceId: 'e-1',
      headshot: true,
      hitZone: 'head'
    });

    // 同幀與後續幀：snapshot 標記為 kill 且 remainingMs > 0
    for (const remainingMs of [180, 160, 120, 40]) {
      hud.update(makeSnapshot({ hitmarker: { kind: 'kill', remainingMs, seq: 1 } }));
      expect(hitmarker.dataset.active).toBe('true');
      expect(hitmarker.dataset.kind).toBe('kill');
      expect(headshot.style.display).toBe('block');
      expect(headshot.textContent).toContain('爆頭');
    }

    // 事件閃爍計時結束後，snapshot 標記仍有效時繼續顯示
    vi.advanceTimersByTime(200);
    hud.update(makeSnapshot({ hitmarker: { kind: 'kill', remainingMs: 20, seq: 1 } }));
    expect(hitmarker.dataset.kind).toBe('kill');
    expect(headshot.style.display).toBe('block');

    // remainingMs 歸零 → 隱藏
    hud.update(makeSnapshot({ hitmarker: { kind: 'kill', remainingMs: 0, seq: 1 } }));
    expect(headshot.style.display).toBe('none');
  });

  it('S-004 修正：爆頭擊殺提示在 hitmarker 變為 null 或 undefined 時隱藏', () => {
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    const hud = createCombatHud({ container: container as unknown as HTMLElement, locale: 'zh-TW' });
    const headshot = container.find((el) => el.dataset.hudHeadshot === 'true')!;
    const hitmarker = container.find((el) => el.dataset.hudHitmarker === 'true')!;

    const killByHeadshot = () => {
      hud.notifyEvent('enemy.damaged', {
        instanceId: 'e-1',
        enemyId: 'drone_basic',
        damage: 30,
        hp: 0,
        maxHp: 30,
        headshot: true,
        hitZone: 'head'
      });
      hud.notifyEvent('enemy.defeated', {
        enemyId: 'drone_basic',
        x: 5,
        y: 0,
        instanceId: 'e-1',
        headshot: true,
        hitZone: 'head'
      });
      hud.update(makeSnapshot({ hitmarker: { kind: 'kill', remainingMs: 180, seq: 2 } }));
      expect(hitmarker.dataset.kind).toBe('kill');
      expect(headshot.style.display).toBe('block');
    };

    killByHeadshot();
    hud.update(makeSnapshot({ hitmarker: null }));
    expect(headshot.style.display).toBe('none');

    killByHeadshot();
    hud.update(makeSnapshot({ hitmarker: undefined }));
    expect(headshot.style.display).toBe('none');

    hud.dispose();
  });

  it('S-004 修正：爆頭擊殺後下一次普通身體命中會隱藏爆頭提示（事件與 snapshot）', () => {
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    const hud = createCombatHud({ container: container as unknown as HTMLElement, locale: 'zh-TW' });
    const headshot = container.find((el) => el.dataset.hudHeadshot === 'true')!;
    const hitmarker = container.find((el) => el.dataset.hudHitmarker === 'true')!;

    const headshotKill = () => {
      hud.notifyEvent('player.fired', { hit: true, instanceId: 'e-1', headshot: true, hitZone: 'head' });
      hud.notifyEvent('enemy.damaged', {
        instanceId: 'e-1',
        enemyId: 'drone_basic',
        damage: 40,
        hp: 0,
        maxHp: 30,
        headshot: true,
        hitZone: 'head',
        critical: true
      });
      hud.notifyEvent('enemy.defeated', {
        enemyId: 'drone_basic',
        x: 5,
        y: 0,
        instanceId: 'e-1',
        headshot: true,
        hitZone: 'head'
      });
      hud.update(makeSnapshot({ hitmarker: { kind: 'kill', remainingMs: 180, seq: 3 } }));
      expect(hitmarker.dataset.kind).toBe('kill');
      expect(headshot.style.display).toBe('block');
    };

    // 經由事件：player.fired 明確非爆頭 + enemy.damaged 身體命中
    headshotKill();
    hud.notifyEvent('player.fired', { hit: true, instanceId: 'e-2', headshot: false, hitZone: 'body' });
    hud.notifyEvent('enemy.damaged', {
      instanceId: 'e-2',
      enemyId: 'drone_basic',
      damage: 20,
      hp: 10,
      maxHp: 30,
      headshot: false,
      hitZone: 'body',
      critical: false
    });
    hud.update(makeSnapshot({ hitmarker: { kind: 'hit', remainingMs: 170, seq: 4 } }));
    expect(hitmarker.dataset.kind).toBe('hit');
    expect(headshot.style.display).toBe('none');

    // 只經由 snapshot.hitmarker.kind === 'hit'
    headshotKill();
    hud.update(makeSnapshot({ hitmarker: { kind: 'hit', remainingMs: 150, seq: 5 } }));
    expect(hitmarker.dataset.kind).toBe('hit');
    expect(headshot.style.display).toBe('none');

    // 經由非爆頭 enemy.defeated（身體擊殺）
    headshotKill();
    hud.notifyEvent('enemy.defeated', {
      enemyId: 'drone_basic',
      x: 8,
      y: 2,
      instanceId: 'e-2',
      headshot: false,
      hitZone: 'body'
    });
    hud.update(makeSnapshot({ hitmarker: { kind: 'kill', remainingMs: 170, seq: 6 } }));
    expect(hitmarker.dataset.kind).toBe('kill');
    expect(headshot.style.display).toBe('none');

    hud.dispose();
  });

  it('S-004 修正：未帶 headshot 的 player.fired 不會清掉同一次射擊的爆頭擊殺提示', () => {
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    const hud = createCombatHud({ container: container as unknown as HTMLElement, locale: 'zh-TW' });
    const headshot = container.find((el) => el.dataset.hudHeadshot === 'true')!;
    const hitmarker = container.find((el) => el.dataset.hudHitmarker === 'true')!;

    hud.notifyEvent('enemy.damaged', {
      instanceId: 'e-1',
      enemyId: 'drone_basic',
      damage: 40,
      hp: 0,
      maxHp: 30,
      headshot: true,
      hitZone: 'head'
    });
    hud.notifyEvent('enemy.defeated', {
      enemyId: 'drone_basic',
      x: 5,
      y: 0,
      instanceId: 'e-1',
      headshot: true
    });
    hud.notifyEvent('player.fired', { hit: true, instanceId: 'e-1' });
    hud.update(makeSnapshot({ hitmarker: { kind: 'kill', remainingMs: 180, seq: 7 } }));
    expect(hitmarker.dataset.kind).toBe('kill');
    expect(headshot.style.display).toBe('block');

    hud.dispose();
  });
});
