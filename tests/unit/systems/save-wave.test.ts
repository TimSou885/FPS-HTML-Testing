import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CommandResult, GameCommand, GameSnapshot } from '../../../src/contracts/game';
import { parseSaveJson, serializeSave } from '../../../src/contracts/save';
import type { SaveRunState, SaveV1 } from '../../../src/contracts/schemas';
import {
  createLocalSaveStore,
  DEFAULT_SAVE_STORAGE_KEY,
  type StorageAdapter
} from '../../../src/platform';
import { createGameMenu } from '../../../src/ui';
import { FakeDocument, FakeEventTarget, type FakeElement } from './fake-dom';

const FIXTURES_DIR = resolve(process.cwd(), 'tests/fixtures/saves');

function readFixture(name: string): string {
  return readFileSync(resolve(FIXTURES_DIR, name), 'utf8');
}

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

function findByDataset(root: FakeElement, key: string, value: string): FakeElement | null {
  return root.find((el) => el.dataset[key] === value);
}

describe('S-006 存檔層：run.wave 相容', () => {
  it('S-006 fixture（含 run.wave 與 spawnPointId）可解析並經 SaveStore 往返不變', () => {
    const raw = readFixture('v1-s006-wave-run.json');
    const parsed = parseSaveJson(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.save.schemaVersion).toBe(1);
    expect(parsed.save.run?.wave).toEqual({
      currentWave: 3,
      state: 'intermission',
      intermissionRemainingMs: 4200,
      spawnedCount: 0,
      pendingSpawns: [
        { enemyId: 'drone_basic', spawnPointId: 'spawn_north_1', zoneId: 'zone_north', delayRemainingMs: 500 },
        { enemyId: 'drone_basic', delayRemainingMs: 1500 }
      ]
    });
    expect(parsed.save.run?.enemies[0]?.spawnPointId).toBe('spawn_east_1');

    const serialized = serializeSave(parsed.save);
    expect(serialized.ok).toBe(true);

    const storage = new MemoryStorage();
    const store = createLocalSaveStore({ storage });
    expect(store.save(parsed.save)).toEqual({ ok: true });
    const loaded = store.load();
    expect(loaded).toEqual({ ok: true, save: parsed.save });
    if (loaded.ok) expect(loaded.save.run?.wave).toEqual(parsed.save.run?.wave);
    expect(storage.getItem(DEFAULT_SAVE_STORAGE_KEY + '.tmp')).toBeNull();
  });

  it('S-003／S-004 舊檔（無 run.wave）仍可讀取與往返，且不會被補上 wave', () => {
    for (const name of ['v1-legacy.json', 'v1-s003-run.json', 'v1-s004-run.json']) {
      const parsed = parseSaveJson(readFixture(name));
      expect(parsed.ok, name).toBe(true);
      if (!parsed.ok) continue;
      expect(parsed.save.run?.wave, name).toBeUndefined();
      const storage = new MemoryStorage();
      const store = createLocalSaveStore({ storage });
      expect(store.save(parsed.save)).toEqual({ ok: true });
      const loaded = store.load();
      expect(loaded).toEqual({ ok: true, save: parsed.save });
      const stored = JSON.parse(storage.getItem(DEFAULT_SAVE_STORAGE_KEY) ?? '{}') as SaveV1;
      expect(stored.run?.wave, name).toBeUndefined();
    }
  });

  it('含 run.wave 的存檔可覆蓋舊檔，之後再存不含 wave 的舊格式也正常', () => {
    const s006 = parseSaveJson(readFixture('v1-s006-wave-run.json'));
    const s004 = parseSaveJson(readFixture('v1-s004-run.json'));
    expect(s006.ok && s004.ok).toBe(true);
    if (!s006.ok || !s004.ok) return;
    const storage = new MemoryStorage();
    const store = createLocalSaveStore({ storage });
    expect(store.save(s004.save)).toEqual({ ok: true });
    expect(store.save(s006.save)).toEqual({ ok: true });
    expect(store.load()).toEqual({ ok: true, save: s006.save });
    expect(storage.getItem(DEFAULT_SAVE_STORAGE_KEY + '.bak')).toBe(serializeSave(s004.save).ok ? (serializeSave(s004.save) as { raw: string }).raw : null);
    expect(store.save(s004.save)).toEqual({ ok: true });
    expect(store.load()).toEqual({ ok: true, save: s004.save });
  });

  it('run.wave 內容不合法時回傳 INVALID_SCHEMA 且不改動原始資料', () => {
    const bad = JSON.parse(readFixture('v1-s006-wave-run.json')) as { run: { wave: { state: string } } };
    bad.run.wave.state = 'unknown_state';
    const raw = JSON.stringify(bad);
    expect(parseSaveJson(raw)).toMatchObject({ ok: false, code: 'INVALID_SCHEMA' });
    const storage = new MemoryStorage();
    storage.setItem(DEFAULT_SAVE_STORAGE_KEY, raw);
    const store = createLocalSaveStore({ storage });
    expect(store.load()).toMatchObject({ ok: false, code: 'INVALID_SCHEMA' });
    expect(storage.getItem(DEFAULT_SAVE_STORAGE_KEY)).toBe(raw);
  });

  it('game-menu 存檔保留 exportRunState 的 run.wave，讀檔時原樣傳給 game.load', () => {
    const parsed = parseSaveJson(readFixture('v1-s006-wave-run.json'));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || !parsed.save.run) return;
    const runWithWave: SaveRunState = parsed.save.run;

    const doc = new FakeDocument();
    const container = doc.createElement('div');
    doc.body.appendChild(container);
    const storage = new MemoryStorage();
    const saveStore = createLocalSaveStore({ storage });
    const commands: GameCommand[] = [];
    const menu = createGameMenu({
      container: container as unknown as HTMLElement,
      saveStore,
      onCommand: (command): CommandResult => {
        commands.push(command);
        return { ok: true };
      },
      exportRunState: () => runWithWave,
      locale: 'zh-TW',
      keyboardTarget: new FakeEventTarget() as unknown as EventTarget
    });
    const snapshot = (phase: GameSnapshot['phase']): GameSnapshot => ({
      tick: 1,
      phase,
      player: { x: 0, y: 0, z: 1.6, facing: 0, pitch: 0, hp: 100, maxHp: 100 },
      inventory: []
    });

    menu.update(snapshot('paused'));
    findByDataset(container, 'menuAction', 'save')!.dispatch('click');
    const stored = saveStore.load();
    expect(stored.ok).toBe(true);
    if (stored.ok) expect(stored.save.run?.wave).toEqual(runWithWave.wave);

    findByDataset(container, 'menuAction', 'load')!.dispatch('click');
    expect(commands).toContainEqual({ type: 'game.load', state: runWithWave });
    const loadCmd = commands.find((c) => c.type === 'game.load');
    if (loadCmd && loadCmd.type === 'game.load') {
      expect(loadCmd.state.wave).toEqual(runWithWave.wave);
    }

    // 重開新局只送 game.restart，不改動存檔。
    const before = storage.getItem(DEFAULT_SAVE_STORAGE_KEY);
    findByDataset(container, 'menuAction', 'restart')!.dispatch('click');
    expect(commands).toContainEqual({ type: 'game.restart' });
    expect(storage.getItem(DEFAULT_SAVE_STORAGE_KEY)).toBe(before);
    menu.dispose();
  });
});
