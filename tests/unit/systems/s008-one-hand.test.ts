import { describe, expect, it } from 'vitest';
import {
  CONTROL_SETTINGS_STORAGE_KEY,
  DEFAULT_CONTROL_SETTINGS
} from '../../../src/contracts/control-settings';
import type { GameCommand, GameSnapshot } from '../../../src/contracts/game';
import { OneHandTracker, quickButtonSide } from '../../../src/platform/input/one-hand';
import { createPlayerInput } from '../../../src/platform/input/player-input';
import { DEFAULT_TOUCH_SENSITIVITY } from '../../../src/platform/input/input-model';
import {
  createControlSettingsStore
} from '../../../src/platform/storage/control-settings-store';
import { DEFAULT_SAVE_STORAGE_KEY } from '../../../src/platform/storage/local-save-store';
import { FakeDocument, type FakeElement } from './fake-dom';

class MemoryStorage {
  readonly data = new Map<string, string>();
  failWrite: Error | null = null;
  getItem(key: string): string | null {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    if (this.failWrite) throw this.failWrite;
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

const fires = (cmds: GameCommand[]) => cmds.filter((c) => c.type === 'player.fire');
const looks = (cmds: GameCommand[]) => cmds.filter((c) => c.type === 'player.look');
const moves = (cmds: GameCommand[]) => cmds.filter((c) => c.type === 'player.move');

describe('S-008 操作設定儲存', () => {
  it('roundtrip 並使用獨立鍵，不觸碰 SaveV1', () => {
    const storage = new MemoryStorage();
    storage.setItem(DEFAULT_SAVE_STORAGE_KEY, '{"schemaVersion":1}');
    const store = createControlSettingsStore({ storage });
    expect(store.load()).toEqual(DEFAULT_CONTROL_SETTINGS);
    expect(
      store.save({ mode: 'one-hand-left', sensitivityMultiplier: 1.5, autoFireEnabled: false })
    ).toEqual({ ok: true });
    expect(CONTROL_SETTINGS_STORAGE_KEY).toBe('fps_html_testing.controls.v1');
    expect(JSON.parse(storage.getItem(CONTROL_SETTINGS_STORAGE_KEY)!)).toEqual({
      version: 1,
      mode: 'one-hand-left',
      sensitivityMultiplier: 1.5,
      autoFireEnabled: false
    });
    expect(createControlSettingsStore({ storage }).load()).toEqual({
      mode: 'one-hand-left',
      sensitivityMultiplier: 1.5,
      autoFireEnabled: false
    });
    expect(storage.getItem(DEFAULT_SAVE_STORAGE_KEY)).toBe('{"schemaVersion":1}');
  });

  it('損壞 JSON、超範圍與未知版本安全回退', () => {
    const storage = new MemoryStorage();
    const store = createControlSettingsStore({ storage });
    storage.setItem(CONTROL_SETTINGS_STORAGE_KEY, '{bad json');
    expect(store.load()).toEqual(DEFAULT_CONTROL_SETTINGS);
    storage.setItem(
      CONTROL_SETTINGS_STORAGE_KEY,
      JSON.stringify({ version: 1, mode: 'nope', sensitivityMultiplier: 9, autoFireEnabled: 'x' })
    );
    expect(store.load()).toEqual({ mode: 'two-hand', sensitivityMultiplier: 2, autoFireEnabled: true });
    storage.setItem(CONTROL_SETTINGS_STORAGE_KEY, JSON.stringify({ version: 2, mode: 'one-hand-right' }));
    expect(store.load()).toEqual(DEFAULT_CONTROL_SETTINGS);
  });

  it('儲存不可用或寫入被拒時不丟例外，並保留記憶體設定', () => {
    const none = createControlSettingsStore({ storage: null });
    expect(none.load()).toEqual(DEFAULT_CONTROL_SETTINGS);
    expect(none.save({ mode: 'one-hand-right', sensitivityMultiplier: 1, autoFireEnabled: true })).toEqual({
      ok: false,
      reason: 'unavailable'
    });
    expect(none.load().mode).toBe('one-hand-right');

    const storage = new MemoryStorage();
    const quota = new Error('quota');
    quota.name = 'QuotaExceededError';
    storage.failWrite = quota;
    const store = createControlSettingsStore({ storage });
    expect(store.save({ mode: 'one-hand-left', sensitivityMultiplier: 0.5, autoFireEnabled: true })).toEqual({
      ok: false,
      reason: 'quota'
    });
    storage.failWrite = new Error('denied');
    expect(store.save({ mode: 'one-hand-left', sensitivityMultiplier: 0.5, autoFireEnabled: true }).ok).toBe(false);
  });
});

describe('S-008 單拇指映射', () => {
  it('死區內不移動也不轉向；超出後映射移動與增量轉向', () => {
    const t = new OneHandTracker();
    t.start({ pointerId: 1, x: 100, y: 100 });
    const inside = t.move({ pointerId: 1, x: 104, y: 100 });
    expect(inside.move).toEqual({ x: 0, y: 0 });
    expect(inside.lookDx).toBe(0);
    const out = t.move({ pointerId: 1, x: 128, y: 72 });
    expect(out.move.x).toBeCloseTo(28 / 56);
    expect(out.move.y).toBeCloseTo(28 / 56);
    expect(out.lookDx).toBe(24);
    expect(out.lookDy).toBe(-28);
    const other = t.start({ pointerId: 2, x: 0, y: 0 });
    expect(other.stick).toBeNull();
    expect(t.move({ pointerId: 2, x: 50, y: 50 }).lookDx).toBe(0);
    const end = t.end(1);
    expect(end.moveChanged).toBe(true);
    expect(end.move).toEqual({ x: 0, y: 0 });
  });

  it('位移長度截斷至 1，左右手側邊', () => {
    const t = new OneHandTracker();
    t.start({ pointerId: 1, x: 0, y: 0 });
    const far = t.move({ pointerId: 1, x: 300, y: 0 });
    expect(Math.hypot(far.move.x, far.move.y)).toBeCloseTo(1);
    expect(quickButtonSide('one-hand-right')).toBe('right');
    expect(quickButtonSide('one-hand-left')).toBe('left');
  });
});

function setupInput() {
  const doc = new FakeDocument();
  const surface = doc.createElement('canvas');
  doc.body.appendChild(surface);
  const input = createPlayerInput({
    surface: surface as unknown as HTMLElement,
    keyboardTarget: doc.defaultView as unknown as Window,
    controlsContainer: doc.body as unknown as HTMLElement,
    locale: 'en'
  });
  input.attach();
  const find = (pred: (el: FakeElement) => boolean) => doc.body.find(pred);
  return {
    doc,
    surface,
    input,
    fireBtn: find((el) => el.dataset.inputFire === 'true'),
    jumpBtn: find((el) => el.dataset.inputControl === 'jump'),
    reloadBtn: find((el) => el.dataset.inputControl === 'reload'),
    switchBtn: find((el) => el.dataset.inputControl === 'switch-weapon'),
    sprintBtn: find((el) => el.dataset.inputControl === 'sprint'),
    layer: find((el) => el.dataset.inputTouchControls === 'true')
  };
}

function snap(overrides: Partial<GameSnapshot> & { target?: boolean; blocked?: boolean } = {}): GameSnapshot {
  const { target = true, blocked = false, ...rest } = overrides;
  return {
    tick: 1,
    phase: 'playing',
    player: {
      x: 0,
      y: 0,
      z: 1.6,
      facing: 0,
      pitch: 0,
      hp: 100,
      maxHp: 100,
      weapon: {
        weaponId: 'assault_rifle',
        fireMode: 'auto',
        ammoInMag: 20,
        magazineSize: 30,
        reserveAmmo: 60,
        reloading: false,
        reloadProgress: 0,
        spread: 0,
        recoilPitch: 0
      }
    },
    inventory: [],
    crosshairTarget: {
      hasUnobstructedEnemy: target && !blocked,
      enemyInstanceId: target ? 'e1' : null,
      enemyId: target ? 'grunt' : null,
      distance: target ? 5 : null,
      blockedByCover: blocked,
      inHeadZone: false
    },
    ...rest
  } as GameSnapshot;
}

describe('S-008 輸入層單手模式', () => {
  it('雙手模式維持既有左半屏搖桿，不套用單手映射', () => {
    const { surface, input, fireBtn } = setupInput();
    input.drain();
    surface.dispatch('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 80, clientY: 500 });
    surface.dispatch('pointermove', { pointerType: 'touch', pointerId: 1, clientX: 80, clientY: 444 });
    const cmds = input.drain();
    expect(moves(cmds)).toEqual([{ type: 'player.move', x: 0, y: 1 }]);
    expect(looks(cmds)).toEqual([]);
    expect(fireBtn!.style.display).not.toBe('none');
  });

  it('單手滑動同時移動與轉向，靈敏度倍率生效；放開歸零', () => {
    const { surface, input } = setupInput();
    input.setControlSettings!({ mode: 'one-hand-right', sensitivityMultiplier: 2, autoFireEnabled: false });
    input.drain();
    surface.dispatch('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 200, clientY: 400 });
    surface.dispatch('pointermove', { pointerType: 'touch', pointerId: 1, clientX: 228, clientY: 372 });
    const cmds = input.drain();
    expect(moves(cmds)).toEqual([{ type: 'player.move', x: 0.5, y: 0.5 }]);
    const look = looks(cmds)[0] as Extract<GameCommand, { type: 'player.look' }>;
    expect(look.yaw).toBeCloseTo(-28 * DEFAULT_TOUCH_SENSITIVITY * 2);
    expect(look.pitch).toBeCloseTo(28 * DEFAULT_TOUCH_SENSITIVITY * 2);
    surface.dispatch('pointerup', { pointerType: 'touch', pointerId: 1, clientX: 228, clientY: 372 });
    expect(moves(input.drain())).toEqual([{ type: 'player.move', x: 0, y: 0 }]);
  });

  it('右手快捷鍵在右、左手鏡像到左，並隱藏開火／跳躍／衝刺；切回雙手還原', () => {
    const { input, fireBtn, jumpBtn, sprintBtn, reloadBtn, switchBtn, layer } = setupInput();
    const originalRight = reloadBtn!.style.right;
    input.setControlSettings!({ mode: 'one-hand-right', sensitivityMultiplier: 1, autoFireEnabled: true });
    expect(layer!.dataset.controlMode).toBe('one-hand-right');
    expect(fireBtn!.style.display).toBe('none');
    expect(jumpBtn!.style.display).toBe('none');
    expect(sprintBtn!.style.display).toBe('none');
    expect(reloadBtn!.style.right).toContain('12px');
    expect(switchBtn!.style.right).toContain('12px');

    input.setControlSettings!({ mode: 'one-hand-left', sensitivityMultiplier: 1, autoFireEnabled: true });
    expect(reloadBtn!.style.left).toContain('safe-area-inset-left');
    expect(reloadBtn!.style.right).toBe('auto');
    expect(reloadBtn!.style.bottom).toContain('214px');
    expect(switchBtn!.style.left).toContain('safe-area-inset-left');

    input.setControlSettings!({ mode: 'two-hand', sensitivityMultiplier: 1, autoFireEnabled: true });
    expect(fireBtn!.style.display).toBe('flex');
    expect(reloadBtn!.style.right).toBe(originalRight);
  });

  it('單手模式桌面滑鼠行為不變', () => {
    const { surface, input } = setupInput();
    input.setControlSettings!({ mode: 'one-hand-left', sensitivityMultiplier: 2, autoFireEnabled: true });
    input.drain();
    surface.dispatch('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 1, clientX: 50, clientY: 50 });
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'press' }]);
    surface.dispatch('pointerup', { pointerType: 'mouse', button: 0, pointerId: 1, clientX: 50, clientY: 50 });
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);
  });
});

describe('S-008 自動開火驅動', () => {
  function armed() {
    const ctx = setupInput();
    ctx.input.setControlSettings!({ mode: 'one-hand-right', sensitivityMultiplier: 1, autoFireEnabled: true });
    ctx.input.drain();
    return ctx;
  }

  it('單手 + 自動開火 + playing + 無遮擋目標：延遲後 press，之後 hold', () => {
    const { input } = armed();
    input.updateSnapshot!(snap(), 0);
    expect(fires(input.drain())).toEqual([]);
    input.updateSnapshot!(snap({ tick: 2 }), 80);
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'press' }]);
    input.updateSnapshot!(snap({ tick: 3 }), 16);
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'hold' }]);
  });

  it('雙手模式或關閉自動開火不開火', () => {
    const { input } = setupInput();
    input.drain();
    input.updateSnapshot!(snap(), 0);
    input.updateSnapshot!(snap({ tick: 2 }), 200);
    expect(fires(input.drain())).toEqual([]);
    input.setControlSettings!({ mode: 'one-hand-left', sensitivityMultiplier: 1, autoFireEnabled: false });
    input.updateSnapshot!(snap({ tick: 3 }), 200);
    input.updateSnapshot!(snap({ tick: 4 }), 200);
    expect(fires(input.drain())).toEqual([]);
  });

  it('掩體遮擋、空彈、換彈、暫停立即 release', () => {
    for (const stop of [
      snap({ tick: 9, blocked: true }),
      snap({ tick: 9, player: { ...snap().player, weapon: { ...snap().player.weapon!, ammoInMag: 0 } } }),
      snap({ tick: 9, player: { ...snap().player, weapon: { ...snap().player.weapon!, reloading: true } } }),
      snap({ tick: 9, phase: 'paused' })
    ]) {
      const { input } = armed();
      input.updateSnapshot!(snap(), 0);
      input.updateSnapshot!(snap({ tick: 2 }), 100);
      expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'press' }]);
      input.updateSnapshot!(stop, 16);
      expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);
    }
  });

  it('切回雙手或關閉自動開火立即 release', () => {
    const { input } = armed();
    input.updateSnapshot!(snap(), 0);
    input.updateSnapshot!(snap({ tick: 2 }), 100);
    input.drain();
    input.setControlSettings!({ mode: 'two-hand', sensitivityMultiplier: 1, autoFireEnabled: true });
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);

    const again = armed();
    again.input.updateSnapshot!(snap(), 0);
    again.input.updateSnapshot!(snap({ tick: 2 }), 100);
    again.input.drain();
    again.input.setControlSettings!({ mode: 'one-hand-right', sensitivityMultiplier: 1, autoFireEnabled: false });
    expect(fires(again.input.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);
  });

  it('crosshairTarget 缺少時不開火；setEnabled(false) 保留 release', () => {
    const { input } = armed();
    const missing = snap();
    delete (missing as { crosshairTarget?: unknown }).crosshairTarget;
    input.updateSnapshot!(missing, 0);
    input.updateSnapshot!({ ...missing, tick: 2 }, 200);
    expect(fires(input.drain())).toEqual([]);

    input.updateSnapshot!(snap({ tick: 3 }), 0);
    input.updateSnapshot!(snap({ tick: 4 }), 100);
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'press' }]);
    input.setEnabled(false);
    input.setEnabled(true);
    expect(fires(input.drain())).toContainEqual({ type: 'player.fire', trigger: 'release' });
  });
});
