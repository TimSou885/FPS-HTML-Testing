import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GameCommand, GameSnapshot } from '../../../src/contracts/game';
import { parseSaveJson } from '../../../src/contracts/save';
import type { SaveRunState } from '../../../src/contracts/schemas';
import {
  createLocalSaveStore,
  DEFAULT_SAVE_STORAGE_KEY,
  type StorageAdapter
} from '../../../src/platform';
import { createGameMenu } from '../../../src/ui';
import { FakeDocument, type FakeElement } from './fake-dom';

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

function findByData(root: FakeElement, key: string, value: string): FakeElement | null {
  return root.find((el) => el.dataset[key] === value);
}

describe('S-007 存檔層：run.pickups 與 run.pickupDropState 回歸與向下相容', () => {
  it('S-007 fixture（含 run.pickups、run.pickupDropState 與 Boss 敵人）可解析並經 SaveStore 往返無誤', () => {
    const raw = readFixture('v1-s007-boss-pickup-run.json');
    const parsed = parseSaveJson(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.save.schemaVersion).toBe(1);
    expect(parsed.save.run?.pickups).toEqual([
      {
        instanceId: 'pickup_3',
        pickupId: 'medkit',
        kind: 'medkit',
        x: 3.5,
        y: -2,
        z: 0,
        remainingLifetimeMs: 14500,
        source: 'enemy_drop',
        sourceInstanceId: 'enemy_12'
      },
      {
        instanceId: 'pickup_4',
        pickupId: 'ammo_pack',
        kind: 'ammo_pack',
        x: -6,
        y: 1.5,
        z: 0,
        remainingLifetimeMs: 28000,
        source: 'supply_point',
        supplyPointId: 'supply_mid_west'
      }
    ]);
    expect(parsed.save.run?.pickupDropState).toEqual({
      killsSinceLastDrop: 2,
      nextPickupSeq: 5,
      spawnedSupplyWaves: [2, 3, 4, 5]
    });

    const storage = new MemoryStorage();
    const store = createLocalSaveStore({ storage });
    expect(store.save(parsed.save)).toEqual({ ok: true });
    expect(store.load()).toEqual({ ok: true, save: parsed.save });
  });

  it('既有 S-003／S-004／S-006 合法存檔仍可完整 roundtrip 且無 pickups／pickupDropState 汙染', () => {
    for (const name of [
      'v1-legacy.json',
      'v1-s003-run.json',
      'v1-s004-run.json',
      'v1-s006-wave-run.json'
    ]) {
      const parsed = parseSaveJson(readFixture(name));
      expect(parsed.ok, name).toBe(true);
      if (!parsed.ok) continue;

      const storage = new MemoryStorage();
      const store = createLocalSaveStore({ storage });
      expect(store.save(parsed.save), name).toEqual({ ok: true });
      const loaded = store.load();
      expect(loaded, name).toEqual({ ok: true, save: parsed.save });
      if (loaded.ok) {
        expect(loaded.save.run?.pickups, name).toBeUndefined();
        expect(loaded.save.run?.pickupDropState, name).toBeUndefined();
      }
    }
  });

  it('S-007 存檔可覆蓋既有 S-006 舊檔，之後再存 S-006 亦正常往返', () => {
    const s007 = parseSaveJson(readFixture('v1-s007-boss-pickup-run.json'));
    const s006 = parseSaveJson(readFixture('v1-s006-wave-run.json'));
    expect(s007.ok && s006.ok).toBe(true);
    if (!s007.ok || !s006.ok) return;

    const storage = new MemoryStorage();
    const store = createLocalSaveStore({ storage });
    expect(store.save(s006.save)).toEqual({ ok: true });
    expect(store.save(s007.save)).toEqual({ ok: true });
    expect(store.load()).toEqual({ ok: true, save: s007.save });
    expect(store.save(s006.save)).toEqual({ ok: true });
    expect(store.load()).toEqual({ ok: true, save: s006.save });
  });

  it('非法 run.pickups（enemy_drop 帶 supplyPointId、重複 instanceId）或 enemy 帶 phaseIndex 回傳 INVALID_SCHEMA 且不覆寫原檔', () => {
    const valid = parseSaveJson(readFixture('v1-s007-boss-pickup-run.json'));
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;

    const invalidCases: Array<{ label: string; mutate: (obj: Record<string, unknown>) => void }> = [
      {
        label: 'enemy_drop with supplyPointId',
        mutate: (obj) => {
          const run = obj.run as { pickups: Array<Record<string, unknown>> };
          if (run.pickups[0]) run.pickups[0].supplyPointId = 'supply_mid_west';
        }
      },
      {
        label: 'duplicate pickup instanceId',
        mutate: (obj) => {
          const run = obj.run as { pickups: Array<Record<string, unknown>> };
          if (run.pickups[1] && run.pickups[0]) run.pickups[1].instanceId = run.pickups[0].instanceId;
        }
      },
      {
        label: 'enemy with forbidden phaseIndex',
        mutate: (obj) => {
          const run = obj.run as { enemies: Array<Record<string, unknown>> };
          if (run.enemies[0]) run.enemies[0].phaseIndex = 1;
        }
      }
    ];

    for (const tc of invalidCases) {
      const clone = JSON.parse(readFixture('v1-s007-boss-pickup-run.json')) as Record<string, unknown>;
      tc.mutate(clone);
      const raw = JSON.stringify(clone);
      expect(parseSaveJson(raw), tc.label).toMatchObject({ ok: false, code: 'INVALID_SCHEMA' });

      const storage = new MemoryStorage();
      storage.setItem(DEFAULT_SAVE_STORAGE_KEY, raw);
      const store = createLocalSaveStore({ storage });
      expect(store.load(), tc.label).toMatchObject({ ok: false, code: 'INVALID_SCHEMA' });
      expect(storage.getItem(DEFAULT_SAVE_STORAGE_KEY), tc.label).toBe(raw);
      // 未授權覆蓋時必須保護原檔
      expect(store.save(valid.save), tc.label).toMatchObject({
        ok: false,
        code: 'CORRUPT_EXISTING_SAVE'
      });
      expect(storage.getItem(DEFAULT_SAVE_STORAGE_KEY), tc.label).toBe(raw);
    }
  });

  it('game-menu 存檔保留 exportRunState 的 run.pickups 與 run.pickupDropState，讀檔原樣送出 game.load', () => {
    const parsed = parseSaveJson(readFixture('v1-s007-boss-pickup-run.json'));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || !parsed.save.run) return;
    const runState: SaveRunState = parsed.save.run;

    const doc = new FakeDocument();
    const container = doc.createElement('div');
    doc.body.appendChild(container);
    const storage = new MemoryStorage();
    const saveStore = createLocalSaveStore({ storage });
    const commands: GameCommand[] = [];

    const menu = createGameMenu({
      container: container as unknown as HTMLElement,
      saveStore,
      exportRunState: () => runState,
      onCommand: (cmd) => {
        commands.push(cmd);
        return { ok: true };
      },
      locale: 'zh-TW'
    });

    const pausedSnap: GameSnapshot = {
      tick: runState.tick,
      phase: 'paused',
      player: {
        x: runState.player.x,
        y: runState.player.y,
        z: runState.player.z,
        facing: runState.player.facing,
        pitch: runState.player.pitch,
        hp: runState.player.hp,
        maxHp: runState.player.maxHp
      },
      inventory: [{ itemId: 'medkit_small', quantity: 2 }]
    };

    menu.update(pausedSnap);
    const saveBtn = findByData(container, 'menuAction', 'save');
    expect(saveBtn).not.toBeNull();
    saveBtn?.dispatch('click', {});

    const loaded = saveStore.load();
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.save.run?.pickups).toEqual(runState.pickups);
      expect(loaded.save.run?.pickupDropState).toEqual(runState.pickupDropState);
    }

    const loadBtn = findByData(container, 'menuAction', 'load');
    expect(loadBtn).not.toBeNull();
    loadBtn?.dispatch('click', {});
    const loadCmd = commands.find((c) => c.type === 'game.load');
    expect(loadCmd).toBeDefined();
    if (loadCmd && loadCmd.type === 'game.load') {
      expect(loadCmd.state.pickups).toEqual(runState.pickups);
      expect(loadCmd.state.pickupDropState).toEqual(runState.pickupDropState);
    }

    menu.dispose();
  });
});
