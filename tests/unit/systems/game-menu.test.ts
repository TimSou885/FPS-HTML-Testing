import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CommandResult, GameCommand, GameSnapshot } from '../../../src/contracts/game';
import type { SaveRunState, SaveV1 } from '../../../src/contracts/schemas';
import { createLocalSaveStore, DEFAULT_SAVE_STORAGE_KEY, type StorageAdapter } from '../../../src/platform';
import { createGameMenu } from '../../../src/ui';
import { FakeDocument, FakeElement, FakeEventTarget } from './fake-dom';

class MemoryStorage implements StorageAdapter {
  readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

function makeSnapshot(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  return {
    tick: 120,
    phase: 'title',
    player: {
      x: 0,
      y: 0,
      z: 1.6,
      facing: 0,
      pitch: 0,
      hp: 100,
      maxHp: 100
    },
    inventory: [],
    enemies: [],
    outcome: null,
    ...overrides
  };
}

const SAMPLE_RUN: SaveRunState = {
  seed: 7,
  tick: 120,
  player: {
    x: 1,
    y: 2,
    z: 1.6,
    facing: 0.5,
    pitch: 0,
    hp: 85,
    maxHp: 100
  },
  fireCooldownMs: 0,
  enemies: []
};

function findByDataset(
  root: FakeElement,
  key: string,
  value: string
): FakeElement | null {
  if (root.dataset[key] === value) return root;
  for (const child of root.children) {
    const found = findByDataset(child, key, value);
    if (found) return found;
  }
  return null;
}

function findAllByDataset(
  root: FakeElement,
  key: string,
  value: string,
  acc: FakeElement[] = []
): FakeElement[] {
  if (root.dataset[key] === value) acc.push(root);
  for (const child of root.children) {
    findAllByDataset(child, key, value, acc);
  }
  return acc;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createGameMenu', () => {
  it('renders title menu, disables continue with save.none when empty, and dispatches game.start', () => {
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    const storage = new MemoryStorage();
    const saveStore = createLocalSaveStore({ storage });
    const commands: GameCommand[] = [];

    const menu = createGameMenu({
      container: container as unknown as HTMLElement,
      saveStore,
      locale: 'zh-TW',
      defaultSeed: 99,
      keyboardTarget: doc.defaultView as unknown as EventTarget,
      onCommand: (cmd): CommandResult => {
        commands.push(cmd);
        return { ok: true };
      }
    });

    menu.update(makeSnapshot({ phase: 'title' }));
    const titleScreen = findByDataset(container, 'menuScreen', 'title')!;
    const startBtn = findByDataset(titleScreen, 'menuAction', 'start')!;
    const continueBtn = findByDataset(titleScreen, 'menuAction', 'continue')!;
    const hint = findByDataset(titleScreen, 'menuHint', 'true')!;

    expect(titleScreen.style.display).toBe('flex');
    expect(continueBtn.disabled).toBe(true);
    expect(hint.textContent).toBe('尚無存檔');

    startBtn.dispatch('click');
    expect(commands).toEqual([{ type: 'game.start', seed: 99 }]);

    menu.dispose();
  });

  it('shows pause button while playing, stops pointer propagation, and toggles pause with Esc', () => {
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    const keyTarget = new FakeEventTarget();
    const saveStore = createLocalSaveStore({ storage: new MemoryStorage() });
    const commands: GameCommand[] = [];

    const menu = createGameMenu({
      container: container as unknown as HTMLElement,
      saveStore,
      locale: 'zh-TW',
      keyboardTarget: keyTarget as unknown as EventTarget,
      onCommand: (cmd): CommandResult => {
        commands.push(cmd);
        return { ok: true };
      }
    });

    menu.update(makeSnapshot({ phase: 'playing' }));
    const pauseBtn = findByDataset(container, 'menuPauseBtn', 'true')!;
    expect(pauseBtn.style.display).toBe('inline-flex');

    // Pointer events on pause button must not propagate to canvas look/fire
    const pDown = pauseBtn.dispatch('pointerdown', { pointerType: 'touch', pointerId: 1 });
    expect(pDown.propagationStopped).toBe(true);

    pauseBtn.dispatch('click');
    expect(commands).toEqual([{ type: 'game.pause' }]);

    // Esc while playing -> pause; repeat ignored
    keyTarget.dispatch('keydown', { key: 'Escape', code: 'Escape', repeat: true });
    expect(commands).toHaveLength(1);
    keyTarget.dispatch('keydown', { key: 'Escape', code: 'Escape', repeat: false });
    expect(commands).toEqual([{ type: 'game.pause' }, { type: 'game.pause' }]);

    // Esc while paused -> resume
    menu.update(makeSnapshot({ phase: 'paused' }));
    keyTarget.dispatch('keydown', { key: 'Escape', code: 'Escape', repeat: false });
    expect(commands[2]).toEqual({ type: 'game.resume' });

    // Esc while title or game-over -> no-op
    menu.update(makeSnapshot({ phase: 'game-over', outcome: 'lost' }));
    keyTarget.dispatch('keydown', { key: 'Escape', code: 'Escape', repeat: false });
    expect(commands).toHaveLength(3);

    menu.dispose();
  });

  it('renders pause menu without dead main-menu button and handles save/load/restart', () => {
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    const storage = new MemoryStorage();
    const saveStore = createLocalSaveStore({ storage });
    const commands: GameCommand[] = [];

    const menu = createGameMenu({
      container: container as unknown as HTMLElement,
      saveStore,
      locale: 'zh-TW',
      keyboardTarget: doc.defaultView as unknown as EventTarget,
      exportRunState: () => SAMPLE_RUN,
      now: () => new Date('2026-12-25T06:30:00.000Z'),
      onCommand: (cmd): CommandResult => {
        commands.push(cmd);
        return { ok: true };
      }
    });

    menu.update(makeSnapshot({ phase: 'paused' }));
    const pauseScreen = findByDataset(container, 'menuScreen', 'paused')!;
    expect(pauseScreen.style.display).toBe('flex');
    expect(findByDataset(pauseScreen, 'menuAction', 'menu')).toBeNull();

    const saveBtn = findByDataset(pauseScreen, 'menuAction', 'save')!;
    const loadBtn = findByDataset(pauseScreen, 'menuAction', 'load')!;
    const restartBtn = findByDataset(pauseScreen, 'menuAction', 'restart')!;
    const feedback = findByDataset(container, 'menuFeedback', 'true')!;

    expect(loadBtn.disabled).toBe(true);
    saveBtn.dispatch('click');
    expect(feedback.textContent).toContain('存檔成功');
    expect(loadBtn.disabled).toBe(false);

    loadBtn.dispatch('click');
    expect(commands[0]).toEqual({ type: 'game.load', state: SAMPLE_RUN });
    expect(feedback.textContent).toContain('讀檔成功');

    restartBtn.dispatch('click');
    expect(commands[1]).toEqual({ type: 'game.restart' });

    menu.dispose();
  });

  it('prompts confirmation before overwriting corrupt save; cancel keeps raw data, confirm overwrites', () => {
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    const storage = new MemoryStorage();
    const corruptRaw = '{not valid json';
    storage.setItem(DEFAULT_SAVE_STORAGE_KEY, corruptRaw);
    const saveStore = createLocalSaveStore({ storage });

    const menu = createGameMenu({
      container: container as unknown as HTMLElement,
      saveStore,
      locale: 'zh-TW',
      keyboardTarget: doc.defaultView as unknown as EventTarget,
      exportRunState: () => SAMPLE_RUN,
      onCommand: () => ({ ok: true })
    });

    menu.update(makeSnapshot({ phase: 'paused' }));
    const pauseScreen = findByDataset(container, 'menuScreen', 'paused')!;
    const saveBtn = findByDataset(pauseScreen, 'menuAction', 'save')!;
    const dialog = findByDataset(container, 'menuOverwrite', 'true')!;
    const cancelBtn = findByDataset(dialog, 'menuAction', 'overwrite-cancel')!;
    const confirmBtn = findByDataset(dialog, 'menuAction', 'overwrite-confirm')!;
    const feedback = findByDataset(container, 'menuFeedback', 'true')!;

    // First attempt opens dialog without overwriting
    saveBtn.dispatch('click');
    expect(dialog.style.display).toBe('flex');
    expect(storage.getItem(DEFAULT_SAVE_STORAGE_KEY)).toBe(corruptRaw);

    // Cancel keeps corrupt raw data untouched
    cancelBtn.dispatch('click');
    expect(dialog.style.display).toBe('none');
    expect(storage.getItem(DEFAULT_SAVE_STORAGE_KEY)).toBe(corruptRaw);
    expect(feedback.textContent).toContain('現有存檔已損壞');

    // Second attempt -> Confirm overwrites with valid SaveV1
    saveBtn.dispatch('click');
    expect(dialog.style.display).toBe('flex');
    confirmBtn.dispatch('click');
    expect(dialog.style.display).toBe('none');
    expect(feedback.textContent).toContain('存檔成功');
    const loaded = saveStore.load();
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.save.run).toEqual(SAMPLE_RUN);
    }

    menu.dispose();
  });

  it('supports game-over restart/load, legacy save error feedback, bilingual switch, and dispose cleanup', () => {
    vi.useFakeTimers();
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    const keyTarget = new FakeEventTarget();
    const storage = new MemoryStorage();
    const legacySave: SaveV1 = {
      schemaVersion: 1,
      gameVersion: '0.1.0',
      updatedAt: '2026-12-25T05:00:00.000Z',
      player: { level: 1, gold: 0 },
      inventory: []
    };
    storage.setItem(DEFAULT_SAVE_STORAGE_KEY, JSON.stringify(legacySave));
    const saveStore = createLocalSaveStore({ storage });
    const commands: GameCommand[] = [];

    const menu = createGameMenu({
      container: container as unknown as HTMLElement,
      saveStore,
      locale: 'zh-TW',
      feedbackDurationMs: 2000,
      keyboardTarget: keyTarget as unknown as EventTarget,
      onCommand: (cmd): CommandResult => {
        commands.push(cmd);
        return { ok: true };
      }
    });

    menu.update(makeSnapshot({ phase: 'game-over', outcome: 'lost' }));
    const gameOverScreen = findByDataset(container, 'menuScreen', 'game-over')!;
    expect(gameOverScreen.style.display).toBe('flex');

    const loadBtns = findAllByDataset(gameOverScreen, 'menuAction', 'load');
    expect(loadBtns).toHaveLength(1);
    loadBtns[0]!.dispatch('click');
    const feedback = findByDataset(container, 'menuFeedback', 'true')!;
    expect(feedback.textContent).toContain('存檔內容不正確');

    // Switch locale to English and verify immediate update
    menu.setLocale('en');
    expect(menu.getLocale()).toBe('en');
    expect(feedback.textContent).toContain('invalid data');
    const restartBtn = findByDataset(gameOverScreen, 'menuAction', 'restart')!;
    expect(restartBtn.textContent).toBe('Restart');
    restartBtn.dispatch('click');
    expect(commands).toEqual([{ type: 'game.restart' }]);

    // Feedback auto-clears after timeout
    vi.advanceTimersByTime(2100);
    expect(feedback.style.display).toBe('none');

    // Dispose removes DOM and detaches keydown listener
    menu.dispose();
    expect(container.children).toHaveLength(0);
    keyTarget.dispatch('keydown', { key: 'Escape', code: 'Escape', repeat: false });
    expect(commands).toHaveLength(1);
  });
});
